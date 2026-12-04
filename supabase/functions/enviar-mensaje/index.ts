// Envía mensajes de AVA por WhatsApp Business, Messenger o Instagram.
// - Desde el panel (usuario con permiso «mensajes»): { conversacion_id, texto, adjunto? } o { cola_id }.
//   adjunto = { path, nombre, tipo } de un archivo ya subido al bucket «chat» en la carpeta de la conversación.
// - Desde el cron (cabecera x-cron-secret): si el envío automático está activado, envía solo recibos y
//   recordatorios de cita (y los de los pipelines si se encienden), en horario de oficina, pocos por vez; por persona hasta 3 al día con 3 h entre uno y otro (sin límite si escribió hoy)
//   (los de los pipelines, uno cada 10 horas). De los cobros solo salen solos los recordatorios de pago (si están permitidos)
//   y siempre se revisa antes que la factura siga pendiente.
// - Reglas para cuidar el número: a quien escribió BAJA no le llega nada automático, y con WAHA los avisos automáticos solo
//   van a quien ya nos escribió alguna vez por WhatsApp (salvo recibos y recordatorios de cita).
// - { estado: true }: dice qué integraciones están conectadas (sin mostrar claves).
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const GRAPH = 'https://graph.facebook.com/' + (Deno.env.get('META_GRAPH_VERSION') || 'v23.0');
const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const VENTANA = 24 * 3600e3;
// Envío automático: tipos permitidos y cuántos por ronda (el cron corre cada 2 minutos)
// Los cobros esperan en la cola a que alguien los apruebe; solo «recordatorio_pago» puede salir solo si se permite en Automatizaciones.
const TIPOS_AUTO = ['recibo', 'recordatorio_cita'];
const COBROS = ['factura_nueva', 'recordatorio_factura', 'recordatorio_pago', 'cobro_atrasado'];
// Estos sí pueden llegarle a quien pidió BAJA o nunca nos escribió: los pidió el cliente
const TRANSACCIONALES = ['recibo', 'recordatorio_cita', 'baja'];
const POR_RONDA = 2; // el cron corre cada 2 minutos: hasta ~40 por hora, con pausas de persona

// Horario de envío (Dallas): de 9 a. m. a 7 p. m.; recibos y recordatorios de cita de 8 a. m. a 8 p. m. y también los domingos
// (una cita a las 9 a. m. recibe su recordatorio a las 8).
function horaDallas(d = new Date()) { return new Date(d.toLocaleString('en-US', { timeZone: 'America/Chicago' })); }
function abierto(d: Date, transaccional: boolean) {
  const x = horaDallas(d), h = x.getHours();
  if (x.getDay() === 0 && !transaccional) return false;
  return transaccional ? h >= 8 && h < 20 : h >= 9 && h < 19;
}
// Horas de oficina que han pasado desde «desde»: un aviso solo se vence si de verdad tuvo tiempo de salir
function horasAbiertas(desde: Date, transaccional: boolean) {
  let n = 0;
  for (let t = desde.getTime(); t < Date.now() && n < 100; t += 3600e3) if (abierto(new Date(t), transaccional)) n++;
  return n;
}

// Claves de integración: primero los secretos de Supabase, si no las guardadas desde el panel (Vault).
const NOMBRES = ['META_VERIFY_TOKEN', 'META_APP_SECRET', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'META_PAGE_ID', 'META_PAGE_TOKEN', 'WHATSAPP_TEMPLATE', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'WAHA_URL', 'WAHA_API_KEY', 'WAHA_SESSION'];
let K: Record<string, string> = {};
let kHora = 0;
async function cargarClaves(db: any) {
  if (Date.now() - kHora < 60000) return K;
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const n: Record<string, string> = {};
  NOMBRES.forEach((x) => { n[x] = Deno.env.get(x) || v[x] || ''; });
  n.WAHA_URL = n.WAHA_URL.replace(/\/+$/, '');
  if (n.WAHA_URL && !/^https?:\/\//.test(n.WAHA_URL)) n.WAHA_URL = 'https://' + n.WAHA_URL;
  n.WAHA_SESSION = n.WAHA_SESSION || 'default';
  K = n; kHora = Date.now(); pagTok = '';
  return K;
}

// WhatsApp por WAHA (servidor propio): si está configurado, los mensajes salen por ahí y no aplica la ventana de 24 h de Meta
const wahaOn = () => !!(K.WAHA_URL && K.WAHA_API_KEY);
const chatId = (to: string) => to.includes('@') ? to : ((d) => (d.length === 10 ? '1' + d : d) + '@c.us')((to || '').replace(/\D/g, ''));
async function wahaPost(path: string, body: Record<string, unknown>): Promise<Envio> {
  try {
    const r = await fetch(K.WAHA_URL + path, { method: 'POST', headers: { 'X-Api-Key': K.WAHA_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: K.WAHA_SESSION, ...body }), signal: AbortSignal.timeout(25000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: 'WhatsApp (WAHA): ' + (j.message || j.error || 'error ' + r.status), codigo: String(r.status) };
    return { ok: true, id: String(j.id?._serialized || j.id || j.key?.id || '') };
  } catch (e) {
    return { ok: false, error: (e as Error).name === 'TimeoutError' ? 'El servidor de WhatsApp (WAHA) no respondió.' : 'WhatsApp (WAHA): ' + (e as Error).message };
  }
}
const wahaTexto = (to: string, texto: string) => wahaPost('/api/sendText', { chatId: chatId(to), text: texto });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Parte el texto en la primera línea en blanco: [primer globo, resto]
function enDosPartes(t: string): [string, string | null] {
  const x = String(t || '').trim(), i = x.search(/\n[ \t]*\n/);
  if (i <= 0) return [x, null];
  const a = x.slice(0, i).trim(), b = x.slice(i).trim();
  return b ? [a, b] : [a, null];
}
// Token de la página: el guardado o, si no, se pide a Meta con el token del usuario del sistema
let pagTok = '';
async function tokenPagina(graph: string) {
  if (K.META_PAGE_TOKEN) return K.META_PAGE_TOKEN;
  if (pagTok) return pagTok;
  if (!K.META_PAGE_ID || !K.WHATSAPP_TOKEN) return '';
  const r = await fetch(`${graph}/${K.META_PAGE_ID}?fields=access_token&access_token=${encodeURIComponent(K.WHATSAPP_TOKEN)}`);
  const j = await r.json().catch(() => ({}));
  pagTok = j.access_token || '';
  return pagTok;
}

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin'
  };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const digitos = (s: string) => (s || '').replace(/\D/g, '');
const telWa = (s: string) => { const d = digitos(s); return d.length === 10 ? '1' + d : d; };

function estado() {
  const e = (k: string) => !!K[k];
  return {
    whatsapp: wahaOn() || (e('WHATSAPP_TOKEN') && e('WHATSAPP_PHONE_ID')),
    waha: wahaOn(),
    meta: e('META_PAGE_TOKEN') || (e('META_PAGE_ID') && e('WHATSAPP_TOKEN')),
    webhook_meta: e('META_APP_SECRET') && e('META_VERIFY_TOKEN'),
    pagos: e('STRIPE_SECRET_KEY'),
    webhook_pagos: e('STRIPE_WEBHOOK_SECRET'),
    plantilla: K.WHATSAPP_TEMPLATE || 'aviso_ava'
  };
}

type Envio = { ok: boolean; id?: string; error?: string; codigo?: string };

async function graph(path: string, token: string, body: unknown): Promise<Envio> {
  const r = await fetch(`${GRAPH}/${path}`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: j.error?.message || 'Error de Meta', codigo: String(j.error?.code || r.status) };
  return { ok: true, id: j.messages?.[0]?.id || j.message_id || '' };
}

function waTexto(to: string, texto: string): Promise<Envio> {
  return graph(`${K.WHATSAPP_PHONE_ID}/messages`, K.WHATSAPP_TOKEN, { messaging_product: 'whatsapp', to: telWa(to), type: 'text', text: { body: texto } });
}

// Plantilla aprobada por Meta para escribir fuera de la ventana de 24 h. Cuerpo: «Hola {{1}}, {{2}}».
function waPlantilla(to: string, nombre: string, texto: string): Promise<Envio> {
  const limpio = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 1000);
  return graph(`${K.WHATSAPP_PHONE_ID}/messages`, K.WHATSAPP_TOKEN, {
    messaging_product: 'whatsapp', to: telWa(to), type: 'template',
    template: { name: K.WHATSAPP_TEMPLATE || 'aviso_ava', language: { code: Deno.env.get('WHATSAPP_TEMPLATE_LANG') || 'es' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: limpio(nombre || 'cliente') }, { type: 'text', text: limpio(texto) }] }] }
  });
}

async function metaTexto(psid: string, texto: string): Promise<Envio> {
  return graph('me/messages', await tokenPagina(GRAPH), { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: texto.slice(0, 2000) } });
}

type Adjunto = { path: string; nombre: string; tipo: string };
const esImagen = (t: string) => /^image\/(jpeg|png|gif|webp)$/.test(t);
function tipoMeta(t: string) { return esImagen(t) ? 'image' : /^video\//.test(t) ? 'video' : /^audio\//.test(t) ? 'audio' : 'file'; }

// Meta descarga el archivo desde un enlace temporal firmado (10 min)
async function enviarAdjunto(db: SupabaseClient, c: Record<string, any>, a: Adjunto): Promise<Envio> {
  const f = await db.storage.from('chat').createSignedUrl(a.path, 600);
  if (f.error || !f.data?.signedUrl) return { ok: false, error: 'No se encontró el archivo' };
  const url = f.data.signedUrl;
  if (c.canal === 'whatsapp' && wahaOn()) {
    const file = { url, mimetype: a.tipo, filename: a.nombre };
    return esImagen(a.tipo) ? wahaPost('/api/sendImage', { chatId: chatId(c.contacto), file }) : wahaPost('/api/sendFile', { chatId: chatId(c.contacto), file });
  }
  if (c.canal === 'whatsapp') {
    const tipo = esImagen(a.tipo) ? 'image' : 'document';
    return graph(`${K.WHATSAPP_PHONE_ID}/messages`, K.WHATSAPP_TOKEN, { messaging_product: 'whatsapp', to: telWa(c.contacto), type: tipo, [tipo]: tipo === 'image' ? { link: url } : { link: url, filename: a.nombre } });
  }
  return graph('me/messages', await tokenPagina(GRAPH), { recipient: { id: c.contacto }, messaging_type: 'RESPONSE', message: { attachment: { type: tipoMeta(a.tipo), payload: { url, is_reusable: false } } } });
}

async function registrar(db: SupabaseClient, convId: string, texto: string, autor: string | null, automatico: boolean, id: string, adjuntos: Adjunto[] = []) {
  await Promise.all([
    db.from('mensajes_chat').insert({ conversacion_id: convId, direccion: 'saliente', texto: texto.slice(0, 4000), autor, automatico, estado: 'enviado', externo_id: id || null, adjuntos }),
    db.from('conversaciones').update({ ultimo_texto: texto.slice(0, 200), ultimo_at: new Date().toISOString() }).eq('id', convId)
  ]);
}

async function enviarConversacion(db: SupabaseClient, convId: string, texto: string, autor: string | null, adjunto: Adjunto | null = null): Promise<Envio> {
  const { data: c } = await db.from('conversaciones').select('*').eq('id', convId).maybeSingle();
  if (!c) return { ok: false, error: 'Conversación no encontrada' };
  if (adjunto && !adjunto.path.startsWith(c.id + '/')) return { ok: false, error: 'Archivo no válido' };
  const abierta = c.ultimo_entrante_at && Date.now() - new Date(c.ultimo_entrante_at).getTime() < VENTANA;
  let r: Envio;
  if (c.canal === 'whatsapp') {
    if (!estado().whatsapp) return { ok: false, codigo: 'no_conectado', error: 'WhatsApp no está conectado' };
    if (wahaOn()) r = texto ? await wahaTexto(c.contacto, texto) : { ok: true };
    else {
      if (!abierta) return { ok: false, codigo: 'fuera_ventana', error: 'Pasaron más de 24 h desde su último mensaje' };
      r = texto ? await waTexto(c.contacto, texto) : { ok: true };
    }
  } else if (c.canal === 'messenger' || c.canal === 'instagram') {
    if (!estado().meta) return { ok: false, codigo: 'no_conectado', error: 'Instagram y Messenger no están conectados' };
    if (!abierta) return { ok: false, codigo: 'fuera_ventana', error: 'Pasaron más de 24 h desde su último mensaje' };
    r = texto ? await metaTexto(c.contacto, texto) : { ok: true };
  } else return { ok: false, codigo: 'no_conectado', error: 'Canal sin conexión' };
  if (r.ok && adjunto) {
    if (texto) await registrar(db, c.id, texto, autor, false, r.id || '');
    const ra = await enviarAdjunto(db, c, adjunto);
    if (!ra.ok) return { ok: false, error: 'No se pudo enviar el archivo: ' + (ra.error || ''), codigo: ra.codigo };
    await registrar(db, c.id, esImagen(adjunto.tipo) ? '[Foto]' : '[Archivo] ' + adjunto.nombre, autor, false, ra.id || '', [adjunto]);
    return ra;
  }
  if (r.ok) await registrar(db, c.id, texto, autor, false, r.id || '');
  return r;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
async function cobroInvalido(db: SupabaseClient, m: Record<string, any>): Promise<string | null> {
  const id = String(m.clave_unica || '').match(UUID)?.[0];
  if (id && /^planv:/.test(m.clave_unica || '')) {
    const { data: p } = await db.from('planes').select('activo,estado_cobro').eq('id', id).maybeSingle();
    if (!p || !p.activo) return 'La mensualidad ya no está activa';
    if (p.estado_cobro === 'activo') return 'La mensualidad ya se cobra sola con tarjeta';
    return null;
  }
  if (!id || !/^(fac|facenv|facnueva|atrasado|facv):/.test(m.clave_unica || '')) return null;
  const { data: f } = await db.from('facturas').select('estado,pago_id').eq('id', id).maybeSingle();
  if (!f) return 'La factura ya no existe';
  if (f.estado !== 'pendiente' || f.pago_id) return 'La factura ya está ' + (f.estado === 'pendiente' ? 'pagada' : f.estado);
  return null;
}

// Formulario incompleto («form:<solicitud>:n») y resumen de ronda («ronda:<tarjeta>:mes»): se revisan justo antes de enviar
async function avisoInvalido(db: SupabaseClient, m: Record<string, any>): Promise<string | null> {
  const k = String(m.clave_unica || '').split(':');
  if (k[0] === 'form' && UUID.test(k[1] || '')) {
    const { data: s } = await db.from('solicitudes').select('estado,faltan').eq('id', k[1]).maybeSingle();
    if (!s) return 'La solicitud ya no existe';
    if (!['nuevo', 'en_proceso'].includes(s.estado)) return 'La solicitud ya no está abierta';
    if (Array.isArray(s.faltan) && !s.faltan.length) return 'Ya completó su formulario';
  }
  if (k[0] === 'ronda' && UUID.test(k[1] || '')) {
    const { data: o } = await db.from('oportunidades').select('estado,pipeline').eq('id', k[1]).maybeSingle();
    if (!o || o.estado !== 'abierta' || o.pipeline !== 'credito') return 'El proceso de crédito ya no está abierto';
  }
  return null;
}

// Clave «op:<id>:<etapa>:<ronda>:h<horas>»: la tarjeta tiene que seguir en esa etapa y ronda
async function pipelineInvalido(db: SupabaseClient, m: Record<string, any>): Promise<string | null> {
  const k = String(m.clave_unica || '').split(':');
  if (k[0] !== 'op' || !UUID.test(k[1] || '')) return null;
  const { data: o } = await db.from('oportunidades').select('etapa,ciclo,estado,pausada').eq('id', k[1]).maybeSingle();
  if (!o) return 'La tarjeta ya no existe';
  if (o.pausada) return 'La tarjeta está en pausa';
  if (k[2] && o.etapa !== k[2]) return 'La tarjeta cambió de etapa';
  if (k[3] && /^\d+$/.test(k[3]) && String(o.ciclo) !== k[3]) return 'La tarjeta cambió de ronda';
  if (o.estado === 'perdida') return 'La tarjeta está excluida';
  return null;
}

async function enviarCola(db: SupabaseClient, colaId: string, autor: string | null, cobroSolo = false): Promise<Envio> {
  const { data: m } = await db.from('cola_mensajes').select('*').eq('id', colaId).eq('estado', 'pendiente').maybeSingle();
  if (!m) return { ok: false, error: 'Mensaje no encontrado o ya enviado' };
  if (!estado().whatsapp) return { ok: false, codigo: 'no_conectado', error: 'WhatsApp no está conectado' };
  const tel = digitos(m.telefono || '');
  if (tel.length < 10) {
    await db.from('cola_mensajes').update({ estado: 'error', error: 'Teléfono inválido', intentos: m.intentos + 1 }).eq('id', m.id);
    return { ok: false, error: 'Teléfono inválido' };
  }
  // Pipelines: si la tarjeta ya cambió de etapa (respondió, avanzó o se excluyó), el mensaje ya no se manda
  if (m.tipo === 'pipeline') {
    const motivo = await pipelineInvalido(db, m);
    if (motivo) {
      await db.from('cola_mensajes').update({ estado: 'cancelado', error: motivo }).eq('id', m.id);
      return { ok: false, codigo: 'pipeline_invalido', error: motivo };
    }
  }
  // Recordatorio de cita: si la cita ya pasó o se canceló, ya no se manda
  if (m.tipo === 'recordatorio_cita') {
    const k = String(m.clave_unica || '').split(':');
    if (k[0] === 'cita' && UUID.test(k[1] || '')) {
      const { data: c } = await db.from('citas').select('inicio,estado').eq('id', k[1]).maybeSingle();
      // «cita:<id>:h<hora>» es el recordatorio del mismo día: si la cita se movió de hora, ya no vale
      const movida = /^h\d+$/.test(k[2] || '') && c && Math.round(new Date(c.inicio).getTime() / 1000) !== Number(k[2].slice(1));
      const motivo = !c ? 'La cita ya no existe' : /cancel/.test(String(c.estado || '')) ? 'La cita se canceló' : new Date(c.inicio).getTime() < Date.now() ? 'La cita ya pasó' : movida ? 'La cita cambió de hora' : null;
      if (motivo) { await db.from('cola_mensajes').update({ estado: 'cancelado', error: motivo }).eq('id', m.id); return { ok: false, codigo: 'cita_invalida', error: motivo }; }
    }
  }
  const motivoAviso = await avisoInvalido(db, m);
  if (motivoAviso) {
    await db.from('cola_mensajes').update({ estado: 'cancelado', error: motivoAviso }).eq('id', m.id);
    return { ok: false, codigo: 'aviso_invalido', error: motivoAviso };
  }
  // Cobros: se revisa la factura justo antes de enviar. Si ya está pagada o cancelada, el aviso se cancela.
  if (COBROS.includes(m.tipo)) {
    if (!autor && !(cobroSolo && m.tipo === 'recordatorio_pago')) return { ok: false, codigo: 'requiere_aprobacion', error: 'Los cobros no se envían solos: necesitan aprobación' };
    const motivo = await cobroInvalido(db, m);
    if (motivo) {
      await db.from('cola_mensajes').update({ estado: 'cancelado', error: motivo }).eq('id', m.id);
      await db.from('integraciones_eventos').insert({ fuente: 'cola', tipo: m.tipo, ok: false, detalle: 'No se envió el cobro a ' + (m.nombre || '') + ': ' + motivo });
      return { ok: false, codigo: 'cobro_invalido', error: motivo };
    }
  }
  const contacto = tel.length === 10 ? tel : tel.slice(-10);
  const { data: conv } = await db.from('conversaciones').select('id,ultimo_entrante_at,no_molestar').eq('canal', 'whatsapp').in('contacto', [tel, '1' + contacto, contacto]).order('ultimo_at', { ascending: false }).limit(1).maybeSingle();
  if (!TRANSACCIONALES.includes(m.tipo)) {
    // Pidió BAJA: no se le manda nada que no haya pedido
    const motivo = conv?.no_molestar ? 'Pidió no recibir mensajes automáticos (BAJA)'
      // Con WAHA (número normal) los automáticos solo van a quien ya nos escribió: escribirle en frío puede bloquear el número
      : (!autor && wahaOn() && !conv?.ultimo_entrante_at) ? 'Nunca nos ha escrito por WhatsApp: no se envía solo para cuidar el número (puedes enviarlo tú)' : null;
    if (motivo) {
      await db.from('cola_mensajes').update(autor ? { error: motivo } : { estado: 'cancelado', error: motivo }).eq('id', m.id);
      if (conv?.no_molestar || !autor) return { ok: false, codigo: 'no_molestar', error: motivo };
    }
  }
  const abierta = conv?.ultimo_entrante_at && Date.now() - new Date(conv.ultimo_entrante_at).getTime() < VENTANA;
  const primerNombre = (m.nombre || '').split(' ')[0];
  // Los mensajes automáticos con una línea en blanco salen en 2 globos seguidos (se lee más natural que un bloque)
  const partes = enDosPartes(m.texto);
  const directo = wahaOn() || abierta;
  const mandar = (t: string) => wahaOn() ? wahaTexto(tel, t) : waTexto(tel, t);
  const r = directo ? await mandar(partes[0]) : await waPlantilla(tel, primerNombre, m.texto);
  let segunda: string | null = null;
  if (r.ok && directo && partes[1]) {
    await espera(1800);
    const r2 = await mandar(partes[1]);
    if (!r2.ok) segunda = 'La segunda parte no salió: ' + (r2.error || '');
  }
  if (!r.ok) {
    const intentos = m.intentos + 1;
    await db.from('cola_mensajes').update({ intentos, error: (r.error || '').slice(0, 300), estado: intentos >= 3 ? 'error' : 'pendiente' }).eq('id', m.id);
    await db.from('integraciones_eventos').insert({ fuente: 'cola', tipo: m.tipo, ok: false, detalle: (r.error || '').slice(0, 500) });
    return r;
  }
  await db.from('cola_mensajes').update({ estado: 'enviado', enviado_at: new Date().toISOString(), error: segunda ? segunda.slice(0, 300) : null }).eq('id', m.id);
  let convId = conv?.id;
  if (!convId) {
    const up = await db.from('conversaciones').upsert({ canal: 'whatsapp', contacto: telWa(tel), nombre: m.nombre, cliente_id: m.cliente_id }, { onConflict: 'canal,contacto' }).select('id').single();
    convId = up.data?.id;
  }
  if (convId) await registrar(db, convId, m.texto, autor, true, r.id || '');
  return r;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  await cargarClaves(db);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch (_) { /* vacío */ }

  // Cron: envía la cola pendiente
  const dado = req.headers.get('x-cron-secret');
  const cron = dado ? (await db.rpc('cron_secreto')).data : null;
  if (cron && dado === cron) {
    const { data: aj } = await db.from('ajustes').select('valor').eq('clave', 'whatsapp').maybeSingle();
    const cfg = aj?.valor || {};
    if (!cfg.envio_automatico || !estado().whatsapp) return json(req, 200, { enviados: 0, motivo: 'envío automático apagado o WhatsApp sin conectar' });
    // Salen solos los tipos elegidos en Automatizaciones. De los cobros, solo el recordatorio de pago (si se permite).
    const cobroSolo = !!cfg.recordatorio_pago?.activo && cfg.recordatorio_pago?.solos !== false;
    const tipos: string[] = (Array.isArray(cfg.tipos_automaticos) ? cfg.tipos_automaticos : TIPOS_AUTO)
      .filter((t: string) => !COBROS.includes(t) || (t === 'recordatorio_pago' && cobroSolo));
    // Horario de Dallas: lunes a sábado de 9 a. m. a 7 p. m. (recibos y citas de 8 a. m. a 8 p. m., también el domingo)
    const ahoraD = new Date();
    if (!abierto(ahoraD, true)) return json(req, 200, { enviados: 0, motivo: 'fuera de horario' });
    const tiposHoy = abierto(ahoraD, false) ? tipos : tipos.filter((t) => TRANSACCIONALES.includes(t));
    // Un aviso se vence solo si tuvo 12 horas de oficina para salir y no salió (las noches y los domingos no cuentan)
    const { data: viejos } = await db.from('cola_mensajes').select('id,tipo,programado_para').eq('estado', 'pendiente').in('tipo', tipos)
      .lt('programado_para', new Date(Date.now() - 12 * 3600e3).toISOString()).limit(200);
    const vencidos = (viejos || []).filter((v: any) => horasAbiertas(new Date(v.programado_para), TRANSACCIONALES.includes(v.tipo)) >= 12).map((v: any) => v.id);
    if (vencidos.length) await db.from('cola_mensajes').update({ estado: 'cancelado', error: 'Vencido: no se envió a tiempo' }).in('id', vencidos);
    // Primero lo que el cliente espera (recibos y citas), después el resto, del más antiguo al más nuevo
    const { data: pendTodos } = await db.from('cola_mensajes').select('id,telefono,tipo,programado_para').eq('estado', 'pendiente').in('tipo', tiposHoy)
      .lte('programado_para', new Date().toISOString()).order('programado_para').limit(60);
    const pend = (pendTodos || []).sort((a: any, b: any) => (TRANSACCIONALES.includes(b.tipo) ? 1 : 0) - (TRANSACCIONALES.includes(a.tipo) ? 1 : 0));
    // Avisos automáticos por persona: hasta 3 al día y al menos 3 horas entre uno y otro; sin límite si la persona
    // escribió hoy (la conversación está viva). Las secuencias de los pipelines van aparte: uno cada 10 horas.
    const hoy = new Date(Date.now() - 20 * 3600e3).toISOString();
    const [{ data: recientes }, { data: vivos }] = await Promise.all([
      db.from('cola_mensajes').select('telefono,tipo,enviado_at').eq('estado', 'enviado').in('tipo', tipos).gte('enviado_at', hoy),
      db.from('conversaciones').select('contacto').eq('canal', 'whatsapp').gte('ultimo_entrante_at', hoy).limit(1000)
    ]);
    const hace10 = Date.now() - 10 * 3600e3;
    const conVida = new Set((vivos || []).map((c: any) => digitos(c.contacto).slice(-10)));
    const porTel: Record<string, number[]> = {};
    (recientes || []).filter((r: any) => r.tipo !== 'pipeline').forEach((r: any) => { (porTel[digitos(r.telefono).slice(-10)] ||= []).push(new Date(r.enviado_at).getTime()); });
    const ya = { has: (t: string) => !conVida.has(t) && ((porTel[t] || []).length >= 3 || (porTel[t] || []).some((x) => Date.now() - x < 3 * 3600e3)),
      add: (t: string) => { (porTel[t] ||= []).push(Date.now()); } };
    const yaPipe = new Set((recientes || []).filter((r: any) => r.tipo === 'pipeline' && new Date(r.enviado_at).getTime() > hace10).map((r: any) => digitos(r.telefono).slice(-10)));
    let enviados = 0;
    for (const p of pend || []) {
      if (enviados >= POR_RONDA) break;
      const tel = digitos(p.telefono).slice(-10);
      const grupo = p.tipo === 'pipeline' ? yaPipe : ya;
      // Recibos y citas siempre salen; lo demás respeta el límite por persona
      if (grupo.has(tel) && !TRANSACCIONALES.includes(p.tipo)) continue;
      if (enviados) await espera(15000 + Math.random() * 15000); // pausa de persona entre mensajes
      const r = await enviarCola(db, p.id, null, cobroSolo);
      if (r.ok) { enviados++; grupo.add(tel); }
      // Si el servidor de WhatsApp no contesta, se espera a la siguiente vuelta en vez de seguir intentando
      else if (/no respondió|WAHA\): (error 5|fetch|connect|network)/i.test(r.error || '')) return json(req, 200, { enviados, motivo: 'WhatsApp no respondió', error: r.error });
    }
    return json(req, 200, { enviados });
  }

  // Panel: usuario con sesión
  const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  // Sesión y permiso se revisan a la vez
  const [{ data: u }, { data: ok }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'mensajes' })]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (body.estado) return json(req, 200, estado());
  if (!ok) return json(req, 403, { error: 'Sin permiso' });

  let r: Envio;
  if (body.cola_id) r = await enviarCola(db, String(body.cola_id), u.user.id);
  else {
    const texto = String(body.texto || '').trim();
    const a = body.adjunto && typeof body.adjunto.path === 'string' ? { path: String(body.adjunto.path).slice(0, 300), nombre: String(body.adjunto.nombre || 'archivo').slice(0, 120), tipo: String(body.adjunto.tipo || 'application/octet-stream').slice(0, 100) } : null;
    if ((!texto && !a) || texto.length > 4000) return json(req, 400, { error: 'Escribe un mensaje' });
    r = await enviarConversacion(db, String(body.conversacion_id || ''), texto, u.user.id, a);
  }
  return json(req, r.ok ? 200 : 400, r);
});
