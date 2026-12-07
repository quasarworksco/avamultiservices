// WhatsApp por WAHA (servidor propio de AVA) para el CRM.
// - Webhook: WAHA llama a esta URL con ?k=<token> cuando llega o sale un mensaje; se guarda en la Bandeja como WhatsApp.
//   Los mensajes que Ana manda desde el celular también quedan registrados.
// - Panel (permiso «mensajes» o «equipo»): { tipo: 'estado' | 'conectar' | 'qr' | 'desconectar' } para vincular el número con el QR.
// - { tipo: 'sincronizar' }: trae a la Bandeja los chats recientes del celular con sus últimos mensajes (sin avisos ni respuestas automáticas).
// - { tipo: 'visto', conversacion_id }: al abrir el chat en el CRM, también queda leído en el celular.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const FN = (Deno.env.get('SUPABASE_URL') || '') + '/functions/v1/waha';

// Claves de integración: primero los secretos de Supabase, si no las guardadas desde el panel (Vault).
const NOMBRES = ['WAHA_URL', 'WAHA_API_KEY', 'WAHA_SESSION'];
let K: Record<string, string> = {};
let kHora = 0;
async function cargarClaves(db: SupabaseClient) {
  if (Date.now() - kHora < 60000) return K;
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const n: Record<string, string> = {};
  NOMBRES.forEach((x) => { n[x] = Deno.env.get(x) || v[x] || ''; });
  n.WAHA_URL = n.WAHA_URL.replace(/\/+$/, '');
  if (n.WAHA_URL && !/^https?:\/\//.test(n.WAHA_URL)) n.WAHA_URL = 'https://' + n.WAHA_URL;
  n.WAHA_SESSION = n.WAHA_SESSION || 'default';
  K = n; kHora = Date.now(); tokenCache = '';
  return K;
}
const conectado = () => !!(K.WAHA_URL && K.WAHA_API_KEY);

// Token del webhook: sale de la clave API, así nadie más puede meter mensajes falsos al CRM
let tokenCache = '';
async function tokenWebhook() {
  if (tokenCache) return tokenCache;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ava-waha|' + K.WAHA_API_KEY)));
  tokenCache = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
  return tokenCache;
}
function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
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

async function waha(path: string, method = 'GET', body?: unknown, accept = 'application/json') {
  const r = await fetch(K.WAHA_URL + path, {
    method, headers: { 'X-Api-Key': K.WAHA_API_KEY, 'Content-Type': 'application/json', Accept: accept },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000)
  });
  return r;
}
async function wahaJson(path: string, method = 'GET', body?: unknown) {
  const r = await waha(path, method, body);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('La clave API de WAHA no es correcta.');
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || 'WAHA respondió con error ' + r.status), { status: r.status });
  return j;
}

/* ---------- Guardar mensajes en la Bandeja ---------- */
const digitos = (s: string) => (s || '').replace(/\D/g, '');
const ultimos10 = (s: string) => digitos(s).slice(-10);
async function log(db: SupabaseClient, tipo: string, ok: boolean, detalle?: string) {
  await db.from('integraciones_eventos').insert({ fuente: 'whatsapp', tipo, ok, detalle: detalle ? detalle.slice(0, 1000) : null });
}
// Quita emojis y adornos del nombre de perfil de WhatsApp («Juancho😎» → «Juancho»; «✨» → nada)
function sinEmojis(s: string | null): string {
  let t = String(s || '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/gu, '');
  t = t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/\s+/g, ' ').trim();
  if (t && (t === t.toUpperCase() || t === t.toLowerCase())) t = t.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
  // Frases de perfil que no son un nombre («Dios es amor», «Bendecida»…)
  if (/(^|\s)(dios|jes[uú]s|cristo|amor|bendecid[ao]|bendiciones|familia)(\s|$)/i.test(t)) return '';
  return t;
}
async function nombreAgenda(db: SupabaseClient, tel: string): Promise<string | null> {
  const d = ultimos10(tel);
  if (d.length !== 10) return null;
  const { data } = await db.from('contactos').select('nombre').eq('tel_digitos', d).limit(1).maybeSingle();
  const n = data?.nombre ? String(data.nombre).trim() : '';
  return n && !/^prospecto\b/i.test(n) ? n : null;
}
async function clientePorTelefono(db: SupabaseClient, tel: string) {
  const d = ultimos10(tel);
  if (d.length < 7) return null;
  const { data } = await db.from('clientes').select('id,nombre,apellidos,telefono').ilike('telefono', '%' + d.slice(-4)).limit(50);
  return (data || []).find((c) => ultimos10(c.telefono || '') === d) || null;
}
type Archivo = { bytes: Uint8Array; tipo: string; nombre: string };
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' };
const limpio = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-80) || 'archivo';
async function descargar(url: string, nombre: string, tipo?: string): Promise<Archivo | null> {
  try {
    // WAHA devuelve el archivo en su propio servidor (a veces con la dirección interna): se pide con la clave
    const u = new URL(url);
    const r = await fetch(K.WAHA_URL + u.pathname + u.search, { headers: { 'X-Api-Key': K.WAHA_API_KEY }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) return null;
    const t = tipo || (r.headers.get('content-type') || 'application/octet-stream').split(';')[0];
    let n = limpio(nombre);
    if (!/\.[a-z0-9]{2,5}$/i.test(n) && EXT[t]) n += '.' + EXT[t];
    return { bytes, tipo: t, nombre: n };
  } catch (_) { return null; }
}
const etiqueta = (t: string) => /^image\//.test(t) ? '[Foto]' : /^audio\//.test(t) ? '[Nota de voz]' : /^video\//.test(t) ? '[Video]' : '[Archivo]';

// WhatsApp a veces identifica a la persona con un «LID» (código interno) en vez del número.
// El número real viene en _data.key.remoteJidAlt; si no, se le pregunta a WAHA.
const esTel = (j: string) => /@(c\.us|s\.whatsapp\.net)$/.test(j || '');
async function numeroDe(chat: string, p: Record<string, any> = {}) {
  if (esTel(chat)) return digitos(chat.split('@')[0]);
  const k = p._data?.key || {};
  for (const alt of [k.remoteJidAlt, k.senderPn, k.participantAlt, p._data?.senderPn]) if (esTel(String(alt || ''))) return digitos(String(alt).split('@')[0]);
  if (chat.endsWith('@lid')) {
    try { const j = await wahaJson(`/api/${K.WAHA_SESSION}/lids/${encodeURIComponent(chat)}`); if (j?.pn) return digitos(String(j.pn).split('@')[0]); } catch (_) { /* */ }
    return chat; // se guarda tal cual y se le puede responder igual
  }
  return '';
}

// historial: mensajes viejos traídos al sincronizar; no cuentan como no leídos ni disparan la IA o la respuesta automática
type Opciones = { historial?: boolean; nombreChat?: string | null };
async function guardar(db: SupabaseClient, p: Record<string, any>, op: Opciones = {}): Promise<boolean> {
  const fromMe = !!p.fromMe;
  const chat = String(fromMe ? p.to : p.from || '');
  if (!chat || /@(g\.us|broadcast|newsletter)$/.test(chat) || chat === 'status@broadcast') return false; // grupos y estados no van al CRM
  const contacto = await numeroDe(chat, p);
  if (!contacto) return false;
  // Si antes llegó con el código interno, esa conversación pasa al número real
  if (chat.endsWith('@lid') && !contacto.includes('@')) await unirLid(db, chat, contacto);
  const externo = String(p.id?._serialized || p.id || '');
  if (!externo) return false;
  const { data: ya } = await db.from('mensajes_chat').select('id').eq('externo_id', externo).maybeSingle();
  if (ya) return false;
  const fecha = new Date(p.timestamp ? Number(p.timestamp) * 1000 : Date.now());
  const archivos: Archivo[] = [];
  if (p.hasMedia && p.media?.url) {
    const a = await descargar(p.media.url, p.media.filename || 'whatsapp-' + externo.slice(-8), p.media.mimetype);
    if (a) archivos.push(a);
  }
  const texto = String(p.body || '').trim() || (p.hasMedia ? etiqueta(p.media?.mimetype || '') : '[Mensaje]');
  // Los resúmenes del asistente van al chat propio: no son conversaciones de clientes
  if (fromMe && texto.startsWith('🤖 *Asistente AVA*')) return false;

  // Conversación: se reutiliza la que ya existe con o sin el 1 de EE. UU.
  const posibles = contacto.includes('@') ? [contacto] : [contacto, ultimos10(contacto), '1' + ultimos10(contacto)];
  const { data: prevs } = await db.from('conversaciones').select('id,contacto,no_leidos,cliente_id,nombre,ultimo_at,ultimo_entrante_at').eq('canal', 'whatsapp').in('contacto', posibles).limit(1);
  const prev = prevs?.[0];
  let clienteId = prev?.cliente_id || null, nombreCliente: string | null = null;
  if (!clienteId && !contacto.includes('@')) {
    const c = await clientePorTelefono(db, contacto);
    if (c) { clienteId = c.id; nombreCliente = [c.nombre, c.apellidos].filter(Boolean).join(' '); }
  }
  const perfil = (fromMe ? null : (p._data?.pushName || p._data?.notifyName || p._data?.Info?.PushName || p.notifyName || null)) || op.nombreChat || null;
  // Chat nuevo sin cliente: primero el nombre de la agenda de contactos; si no, el del perfil sin emojis
  let nombre: string | null = null;
  if (!prev?.nombre && !nombreCliente) {
    nombre = await nombreAgenda(db, contacto) || sinEmojis(perfil) || null;
  }
  // Un mensaje viejo del historial no reemplaza al último de la conversación
  const masNuevo = !prev?.ultimo_at || fecha.getTime() >= new Date(prev.ultimo_at).getTime();
  const fila: Record<string, unknown> = {
    canal: 'whatsapp', contacto: prev?.contacto || (contacto.includes('@') ? contacto : (contacto.length === 10 ? '1' + contacto : contacto)),
    nombre: (prev?.nombre || nombreCliente || nombre || null)?.slice(0, 120) || null, cliente_id: clienteId, estado: 'abierta'
  };
  if (!op.historial || masNuevo) { fila.ultimo_texto = texto.slice(0, 200); fila.ultimo_at = fecha.toISOString(); }
  if (!fromMe && (!op.historial || !prev?.ultimo_entrante_at || fecha.getTime() > new Date(prev.ultimo_entrante_at).getTime())) fila.ultimo_entrante_at = fecha.toISOString();
  if (!fromMe && !op.historial) fila.no_leidos = (prev?.no_leidos || 0) + 1;
  // Lo que el CRM mismo envió también vuelve por aquí: si ya está guardado (mismo texto hace un momento), no se repite
  if (fromMe && prev) {
    const { data: eco } = await db.from('mensajes_chat').select('id,externo_id').eq('conversacion_id', prev.id).eq('direccion', 'saliente').eq('texto', texto.slice(0, 4000))
      .gte('created_at', new Date(Date.now() - 5 * 60e3).toISOString()).limit(1);
    if (eco?.length) { if (!eco[0].externo_id) await db.from('mensajes_chat').update({ externo_id: externo }).eq('id', eco[0].id); return false; }
  }
  const { data: conv, error } = await db.from('conversaciones').upsert(fila, { onConflict: 'canal,contacto' }).select('id,auto_fuera_at,cliente_id,bot,bot_cliente,bot_hasta').single();
  if (error || !conv) throw new Error('conversación: ' + (error?.message || ''));
  const adjuntos: Record<string, unknown>[] = [];
  for (const a of archivos) {
    const path = `${conv.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${a.nombre}`;
    const up = await db.storage.from('chat').upload(path, a.bytes, { contentType: a.tipo, upsert: false });
    if (!up.error) adjuntos.push({ path, nombre: a.nombre, tipo: a.tipo, tam: a.bytes.length });
  }
  // Respuesta automática de la app WhatsApp Business (saludo o ausencia): sale del celular segundos después de que escribe
  // el cliente. Nadie escribe un texto largo tan rápido, así que no es una persona: no debe pausar al bot.
  const segs = prev?.ultimo_entrante_at ? (fecha.getTime() - new Date(prev.ultimo_entrante_at).getTime()) / 1000 : -1;
  const autoApp = fromMe && !op.historial && segs >= 0 && segs <= 12 && texto.length >= 40;
  const ins = await db.from('mensajes_chat').insert({ conversacion_id: conv.id, direccion: fromMe ? 'saliente' : 'entrante', texto: texto.slice(0, 4000),
    estado: fromMe ? 'enviado' : 'entregado', externo_id: externo, created_at: fecha.toISOString(), adjuntos, automatico: autoApp }).select('id').single();
  if (ins.error) { if (ins.error.code === '23505') return false; throw new Error('mensaje: ' + ins.error.message); }
  // Mensajes atrasados (WhatsApp los entrega tarde tras una desconexión): se guardan y cuentan como no leídos,
  // pero el bot, la IA y la respuesta automática no se disparan por ellos
  const atrasado = Date.now() - fecha.getTime() > 10 * 60e3;
  if (!fromMe && !op.historial && !atrasado) {
    // Contactos nuevos y prospectos: los atiende el bot (si está encendido); a los demás, la respuesta fuera de horario
    const bot = await pasarAlBot(db, conv, ins.data.id);
    // La respuesta automática se envía en segundo plano para no demorar el webhook
    const auto = bot ? Promise.resolve(null) : respuestaFueraDeHorario(db, conv, contacto).catch(() => null);
    // @ts-ignore EdgeRuntime existe en Supabase
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(auto); else await auto;
    await pedirAnalisis(db, conv.id);
  }
  return true;
}

/* ---------- Sincronizar con el celular ---------- */
const idDe = (x: unknown) => String((x as { _serialized?: string })?._serialized || x || '');
async function actualizarFoto(db: SupabaseClient, chat: string, foto: string | null) {
  if (!foto || !/^https:\/\//.test(foto)) return;
  const contacto = await numeroDe(chat);
  if (!contacto) return;
  const posibles = contacto.includes('@') ? [contacto] : [contacto, ultimos10(contacto), '1' + ultimos10(contacto)];
  await db.from('conversaciones').update({ foto: foto.slice(0, 1500), foto_at: new Date().toISOString() }).eq('canal', 'whatsapp').in('contacto', posibles);
}
// Trae los chats recientes del celular (sin grupos) con sus últimos mensajes. Lo que ya está en el CRM no se repite.
async function sincronizar(db: SupabaseClient) {
  const t0 = Date.now(), S = K.WAHA_SESSION;
  let chats: Record<string, any>[] = [];
  try { chats = await wahaJson(`/api/${S}/chats/overview?limit=60`); } catch (_) {
    try { chats = await wahaJson(`/api/${S}/chats?limit=60&sortBy=conversationTimestamp&sortOrder=desc`); } catch (e) {
      // Sin «store» WAHA no guarda chats: se activa solo y la sesión se reinicia (no hace falta escanear el QR)
      if (/store/i.test((e as Error).message)) {
        await configurar();
        await log(db, 'sincronizar', true, 'Se activó el historial de chats de WhatsApp (store de NOWEB).');
        return { error: 'Activé el historial de chats de WhatsApp. La conexión se reinicia; en 1 o 2 minutos vuelve a tocar Sincronizar. Los chats que lleguen desde ahora siempre se podrán traer.' };
      }
      throw e;
    }
  }
  let revisados = 0, nuevos = 0;
  for (const ch of chats || []) {
    if (Date.now() - t0 > 100000) break; // se deja margen antes del límite de la función
    const chat = idDe(ch.id);
    if (!chat || /@(g\.us|broadcast|newsletter)$/.test(chat)) continue;
    revisados++;
    let ms: Record<string, any>[] = [];
    try { ms = await wahaJson(`/api/${S}/chats/${encodeURIComponent(chat)}/messages?limit=30&downloadMedia=false`); } catch (_) { continue; }
    ms.sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
    for (const m of ms) {
      try { if (await guardar(db, m, { historial: true, nombreChat: ch.name || null })) nuevos++; } catch (_) { /* sigue */ }
    }
    await actualizarFoto(db, chat, ch.picture || null).catch(() => null);
  }
  await log(db, 'sincronizar', true, `Sincronización con el celular: ${revisados} chats revisados, ${nuevos} mensajes nuevos.`);
  return { revisados, nuevos, completo: Date.now() - t0 <= 100000 };
}
// Marca el chat como leído en el celular (las palomitas azules del cliente)
async function marcarVisto(db: SupabaseClient, convId: string) {
  const { data: c } = await db.from('conversaciones').select('canal,contacto').eq('id', convId).maybeSingle();
  if (!c || c.canal !== 'whatsapp') return false;
  const chatId = c.contacto.includes('@') ? c.contacto : (c.contacto.length === 10 ? '1' + c.contacto : c.contacto) + '@c.us';
  const r = await waha('/api/sendSeen', 'POST', { session: K.WAHA_SESSION, chatId });
  return r.ok;
}

// Une la conversación guardada con el código interno (LID) a la del número real
const telContacto = (t: string) => t.length === 10 ? '1' + t : t;
async function unirLid(db: SupabaseClient, lid: string, tel: string) {
  const { data: vieja } = await db.from('conversaciones').select('id,nombre,cliente_id,no_leidos').eq('canal', 'whatsapp').eq('contacto', lid).maybeSingle();
  if (!vieja) return;
  const posibles = [tel, ultimos10(tel), '1' + ultimos10(tel)];
  const { data: buena } = await db.from('conversaciones').select('id,nombre,cliente_id,no_leidos').eq('canal', 'whatsapp').in('contacto', posibles).limit(1).maybeSingle();
  if (buena) {
    await db.from('mensajes_chat').update({ conversacion_id: buena.id }).eq('conversacion_id', vieja.id);
    await db.from('conversaciones').update({ nombre: buena.nombre || vieja.nombre, cliente_id: buena.cliente_id || vieja.cliente_id, no_leidos: (buena.no_leidos || 0) + (vieja.no_leidos || 0) }).eq('id', buena.id);
    await db.from('conversaciones').delete().eq('id', vieja.id);
  } else {
    const c = vieja.cliente_id ? null : await clientePorTelefono(db, tel);
    await db.from('conversaciones').update({ contacto: telContacto(tel), cliente_id: vieja.cliente_id || c?.id || null,
      nombre: vieja.nombre || (c ? [c.nombre, c.apellidos].filter(Boolean).join(' ') : null) }).eq('id', vieja.id);
  }
}
// Repara las conversaciones que entraron con código interno: busca su número y nombre en el último mensaje
async function repararLids(db: SupabaseClient) {
  const { data: lids } = await db.from('conversaciones').select('id,contacto,nombre').eq('canal', 'whatsapp').like('contacto', '%@lid').limit(200);
  let hechos = 0;
  for (const c of lids || []) {
    try {
      const ms = await wahaJson(`/api/${K.WAHA_SESSION}/chats/${encodeURIComponent(c.contacto)}/messages?limit=10&downloadMedia=false`);
      let tel = '', nombre = '';
      for (const m of ms || []) {
        const k = m._data?.key || {};
        if (!tel) for (const alt of [k.remoteJidAlt, k.senderPn]) if (esTel(String(alt || ''))) { tel = digitos(String(alt).split('@')[0]); break; }
        if (!nombre && !m.fromMe && m._data?.pushName) nombre = m._data.pushName;
      }
      if (nombre && !c.nombre) await db.from('conversaciones').update({ nombre: String(nombre).slice(0, 120) }).eq('id', c.id);
      if (tel) { await unirLid(db, c.contacto, tel); hechos++; }
    } catch (_) { /* sigue con la siguiente */ }
  }
  return hechos;
}

// Bot de WhatsApp: decide él mismo si le toca contestar (aquí solo el primer filtro rápido)
async function pasarAlBot(db: SupabaseClient, conv: Record<string, any>, mensajeId: string) {
  if (conv.bot === 'apagado' || (conv.cliente_id && !conv.bot_cliente)) return false;
  const { data: aj } = await db.from('ajustes').select('valor').eq('clave', 'bot').maybeSingle();
  if (!aj?.valor?.activo) return false;
  if (!cronSec) cronSec = (await db.rpc('cron_secreto')).data || '';
  if (!cronSec) return false;
  const p = fetch(Deno.env.get('SUPABASE_URL') + '/functions/v1/bot-whatsapp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': cronSec }, body: JSON.stringify({ tipo: 'mensaje', conversacion_id: conv.id, mensaje_id: mensajeId })
  }).catch(() => null);
  // @ts-ignore EdgeRuntime existe en Supabase
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(p); else await p;
  // Si una persona lo está atendiendo, el bot no contesta: queda la respuesta fuera de horario normal
  return !(conv.bot_hasta && new Date(conv.bot_hasta).getTime() > Date.now());
}

// La IA (si está conectada) analiza la conversación en segundo plano
let cronSec = '';
async function pedirAnalisis(db: SupabaseClient, convId: string) {
  if (!cronSec) cronSec = (await db.rpc('cron_secreto')).data || '';
  if (!cronSec) return;
  const p = fetch(Deno.env.get('SUPABASE_URL') + '/functions/v1/ia-mensajes', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': cronSec }, body: JSON.stringify({ conversacion_id: convId })
  }).catch(() => null);
  // @ts-ignore EdgeRuntime existe en Supabase
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(p); else await p;
}

// Respuesta automática fuera de horario (la misma configuración de la Bandeja)
function fueraDeHorario(horario: Record<string, string[]> | undefined) {
  if (!horario || !Object.keys(horario).length) return false;
  const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' }));
  const h = horario[String(((ahora.getDay() + 6) % 7) + 1)];
  if (!h) return true;
  const min = ahora.getHours() * 60 + ahora.getMinutes();
  const [a, b] = h.map((x) => { const [hh, mm] = x.split(':').map(Number); return hh * 60 + mm; });
  return min < a || min >= b;
}
// Solo a números que no son clientes ni han hablado antes con la oficina, una vez cada 12 h,
// y con una pausa de persona: marca como leído, «escribiendo…» unos segundos y luego responde.
async function respuestaFueraDeHorario(db: SupabaseClient, conv: { id: string; auto_fuera_at: string | null; cliente_id: string | null }, contacto: string) {
  const { data: aj } = await db.from('ajustes').select('valor').eq('clave', 'whatsapp').maybeSingle();
  const cfg = aj?.valor?.fuera_horario;
  if (!cfg?.activo || !cfg.mensaje || !fueraDeHorario(cfg.horario)) return;
  if (conv.auto_fuera_at && Date.now() - new Date(conv.auto_fuera_at).getTime() < 12 * 3600e3) return;
  if (cfg.solo_desconocidos !== false) {
    if (conv.cliente_id) return;
    const { count } = await db.from('mensajes_chat').select('id', { count: 'exact', head: true }).eq('conversacion_id', conv.id).eq('direccion', 'saliente').eq('automatico', false);
    if (count) return;
  }
  // Se marca ya para que dos mensajes seguidos no disparen dos respuestas
  await db.from('conversaciones').update({ auto_fuera_at: new Date().toISOString() }).eq('id', conv.id);
  const chatId = contacto.includes('@') ? contacto : (contacto.length === 10 ? '1' + contacto : contacto) + '@c.us';
  const session = K.WAHA_SESSION;
  await pausa(1500 + Math.random() * 2000);
  await waha('/api/sendSeen', 'POST', { session, chatId }).catch(() => null);
  await waha('/api/startTyping', 'POST', { session, chatId }).catch(() => null);
  await pausa(3000 + Math.random() * 4000);
  await waha('/api/stopTyping', 'POST', { session, chatId }).catch(() => null);
  // Se guarda antes de enviar para que el eco de WhatsApp lo reconozca y no lo duplique
  const texto = String(cfg.mensaje).slice(0, 4000);
  const { data: fila } = await db.from('mensajes_chat').insert({ conversacion_id: conv.id, direccion: 'saliente', texto, automatico: true, estado: 'enviado' }).select('id').single();
  const r = await waha('/api/sendText', 'POST', { session, chatId, text: cfg.mensaje });
  if (!r.ok) {
    if (fila) await db.from('mensajes_chat').delete().eq('id', fila.id);
    await db.from('conversaciones').update({ auto_fuera_at: conv.auto_fuera_at }).eq('id', conv.id);
    return;
  }
  const j = await r.json().catch(() => ({}));
  const ext = j.id?._serialized || j.id || null;
  if (fila && ext) await db.from('mensajes_chat').update({ externo_id: ext }).eq('id', fila.id).is('externo_id', null);
}
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- Salud de la sesión ---------- */
// Se guarda el último estado para avisar solo cuando cambia (antes se registraba cada reconexión)
async function salud(db: SupabaseClient) {
  const { data } = await db.from('ajustes').select('valor').eq('clave', 'waha_salud').maybeSingle();
  return (data?.valor || {}) as Record<string, any>;
}
async function guardarSalud(db: SupabaseClient, v: Record<string, any>) {
  await db.from('ajustes').upsert({ clave: 'waha_salud', valor: v }, { onConflict: 'clave' });
}
async function cambioSesion(db: SupabaseClient, s: string) {
  if (!s) return;
  const h = await salud(db);
  const ahora = new Date().toISOString();
  const caidas = (h.caidas || []).filter((t: string) => Date.now() - new Date(t).getTime() < 24 * 3600e3);
  if (s !== 'WORKING' && h.estado === 'WORKING') caidas.push(ahora);
  await guardarSalud(db, { ...h, estado: s, desde: h.estado === s ? h.desde : ahora, caidas, revisado: ahora });
  if (h.estado === s) return;
  if (['FAILED', 'STOPPED', 'SCAN_QR_CODE'].includes(s)) await log(db, 'waha_sesion', false, 'WhatsApp (WAHA) quedó «' + s + '»' + (s === 'SCAN_QR_CODE' ? ': hay que volver a escanear el QR en Ajustes.' : '. El CRM intentará reiniciarlo solo.'));
  if (s === 'WORKING' && h.estado && h.estado !== 'STARTING') await log(db, 'waha_sesion', true, 'WhatsApp (WAHA) conectado de nuevo.');
}
// Cron cada 5 minutos: si la sesión se detuvo o falló, se vuelve a arrancar; si el servidor no contesta, queda registrado
async function vigilar(db: SupabaseClient) {
  const h = await salud(db);
  let e: Record<string, any>;
  try { e = await estado(); } catch (x) { e = { estado: 'SIN_CONEXION', error: (x as Error).message }; }
  let accion = '';
  if (['STOPPED', 'FAILED'].includes(e.estado)) {
    const r = await waha('/api/sessions/' + K.WAHA_SESSION + '/' + (e.estado === 'FAILED' ? 'restart' : 'start'), 'POST').catch(() => null);
    accion = r && r.ok ? 'reiniciada' : 'no se pudo reiniciar';
  }
  // Historial de chats (store de NOWEB): si está apagado, se activa una sola vez
  if (e.estado === 'WORKING') {
    const ses = await wahaJson('/api/sessions/' + K.WAHA_SESSION).catch(() => null);
    const motor = String(ses?.engine?.engine || ses?.engine || '').toUpperCase();
    if (ses && !ses.config?.noweb?.store?.enabled && (!motor || motor.includes('NOWEB')) && !h.store_intentado) {
      await guardarSalud(db, { ...(await salud(db)), store_intentado: new Date().toISOString() });   // se intenta una sola vez
      await configurar().catch(() => null);
      await log(db, 'waha_sesion', true, 'Se activó el historial de chats de WhatsApp (store de NOWEB) para poder sincronizar.');
      accion = accion || 'historial activado';
    }
  }
  // ¿Se reinició el servidor de WAHA? (cambia su hora de arranque)
  let arranque = h.arranque || null;
  try { const r = await waha('/api/server/status'); if (r.ok) { const j = await r.json(); arranque = j.startTimestamp || arranque; } } catch (_) { /* versiones viejas no lo tienen */ }
  const reinicios = (h.reinicios || []).filter((t: string) => Date.now() - new Date(t).getTime() < 24 * 3600e3);
  if (arranque && h.arranque && arranque !== h.arranque) reinicios.push(new Date().toISOString());
  const nuevo = e.estado === 'SIN_CONEXION' ? 'SIN_CONEXION' : e.estado;
  await cambioSesion(db, nuevo);
  const h2 = await salud(db);
  await guardarSalud(db, { ...h2, arranque, reinicios, ultima_revision: new Date().toISOString() });
  if (nuevo === 'SIN_CONEXION' && h.estado !== 'SIN_CONEXION') await log(db, 'waha_sesion', false, 'El servidor de WhatsApp (WAHA) no responde: ' + (e.error || 'sin respuesta'));
  if (accion && accion !== 'historial activado') await log(db, 'waha_sesion', accion === 'reiniciada', 'Sesión de WhatsApp ' + accion + ' automáticamente (estaba «' + e.estado + '»).');
  return { ...e, accion, reinicios_24h: reinicios.length, caidas_24h: (h2.caidas || []).length };
}

/* ---------- Sesión: conectar con QR ---------- */
async function configurar() {
  // NOWEB necesita su «store» para poder listar chats (Sincronizar). Sin «fullSync»: bajar todo el historial
  // satura un servidor pequeño (1 GB) y hace que se caiga la conexión; los chats recientes alcanzan.
  const config = { webhooks: [{ url: FN + '?k=' + await tokenWebhook(), events: ['message.any', 'message.ack', 'session.status'] }], noweb: { store: { enabled: true, fullSync: false } } };
  const s = K.WAHA_SESSION;
  const ex = await waha('/api/sessions/' + s);
  if (ex.status === 404) {
    await wahaJson('/api/sessions', 'POST', { name: s, start: true, config });
  } else {
    await wahaJson('/api/sessions/' + s, 'PUT', { name: s, config });
    const st = await wahaJson('/api/sessions/' + s).catch(() => ({}));
    if (['STOPPED', 'FAILED'].includes(st.status)) await wahaJson('/api/sessions/' + s + '/start', 'POST').catch(() => null);
  }
}
// Diagnóstico sin claves: estado, motor, webhooks y lo último que WAHA tiene guardado
async function diagnostico() {
  const tok = await tokenWebhook();
  const ses = await wahaJson('/api/sessions/' + K.WAHA_SESSION).catch((e) => ({ error: (e as Error).message }));
  const hooks = (ses.config?.webhooks || []).map((h: any) => ({ nuestro: String(h.url || '').startsWith(FN + '?k='), token_ok: String(h.url || '').endsWith(tok), events: h.events }));
  let chats: any[] = [];
  try { chats = await wahaJson(`/api/${K.WAHA_SESSION}/chats/overview?limit=5`); } catch (e) { chats = [{ error: (e as Error).message }]; }
  const ultimos = chats.slice(0, 5).map((c: any) => ({ chat: String(idDe(c.id)).replace(/\d(?=\d{4})/g, '•'), ultimo: c.lastMessage ? { fromMe: c.lastMessage.fromMe, ts: c.lastMessage.timestamp ? new Date(c.lastMessage.timestamp * 1000).toISOString() : null } : null, error: c.error }));
  return { status: ses.status, engine: ses.engine, error: ses.error, store: ses.config?.noweb, hooks, ultimos };
}
async function estado() {
  const r = await waha('/api/sessions/' + K.WAHA_SESSION);
  if (r.status === 404) return { estado: 'SIN_SESION' };
  if (r.status === 401) throw new Error('La clave API de WAHA no es correcta.');
  const j = await r.json().catch(() => ({}));
  const id = String(j.me?.id || '');
  return { estado: j.status || 'DESCONOCIDO', numero: id ? digitos(id.split('@')[0]) : null, nombre: j.me?.pushName || null };
}
async function qr() {
  const r = await waha(`/api/${K.WAHA_SESSION}/auth/qr?format=image`, 'GET', undefined, 'image/png');
  if (!r.ok) return null;
  const tipo = r.headers.get('content-type') || '';
  if (tipo.includes('json')) { const j = await r.json(); return j.data ? 'data:' + (j.mimetype || 'image/png') + ';base64,' + j.data : null; }
  const b = new Uint8Array(await r.arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return 'data:image/png;base64,' + btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });
  const url = new URL(req.url);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  await cargarClaves(db);

  // Webhook de WAHA
  const k = url.searchParams.get('k');
  if (k !== null) {
    if (!conectado() || !iguales(k, await tokenWebhook())) return new Response('Prohibido', { status: 403 });
    let ev: Record<string, any> = {};
    try { ev = await req.json(); } catch (_) { return new Response('JSON inválido', { status: 400 }); }
    // Se contesta a WAHA al instante y el mensaje se procesa después: si WAHA espera, se le acumulan los avisos y todo se atrasa
    const trabajo = (async () => {
      try {
        if (ev.event === 'message' || ev.event === 'message.any') await guardar(db, ev.payload || {});
        else if (ev.event === 'message.ack') {
          const estadoAck = ({ 1: 'enviado', 2: 'entregado', 3: 'leido', 4: 'leido', '-1': 'error' } as Record<string, string>)[String(ev.payload?.ack)];
          if (estadoAck && ev.payload?.id) await db.from('mensajes_chat').update({ estado: estadoAck }).eq('externo_id', String(ev.payload.id));
        } else if (ev.event === 'session.status') await cambioSesion(db, String(ev.payload?.status || ''));
      } catch (e) {
        await log(db, 'error', false, 'WAHA: ' + String((e as Error).message || e));
      }
    })();
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(trabajo); else await trabajo;
    return new Response('ok', { status: 200 });
  }

  // Mantenimiento con la clave del cron
  const dado = req.headers.get('x-cron-secret');
  if (dado && conectado() && dado === (await db.rpc('cron_secreto')).data) {
    let b0: Record<string, any> = {};
    try { b0 = await req.json(); } catch (_) { /* */ }
    if (b0.tipo === 'reparar') return json(req, 200, { reparados: await repararLids(db) });
    if (b0.tipo === 'vigilar') return json(req, 200, await vigilar(db));
    if (b0.tipo === 'diag') return json(req, 200, await diagnostico());
    if (b0.tipo === 'reconfigurar') { await configurar(); return json(req, 200, await diagnostico()); }
    return json(req, 200, await estado());
  }

  // Panel
  const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: p1 }, { data: p2 }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'equipo' }), comoUsuario.rpc('puede', { modulo: 'mensajes' })]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (!p1 && !p2) return json(req, 403, { error: 'Sin permiso' });
  if (!conectado()) return json(req, 200, { configurado: false });
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }
  try {
    if (b.tipo === 'reparar') return json(req, 200, { reparados: await repararLids(db) });
    if (b.tipo === 'sincronizar') return json(req, 200, await sincronizar(db));
    if (b.tipo === 'visto') return json(req, 200, { ok: await marcarVisto(db, String(b.conversacion_id || '')) });
    if (b.tipo === 'conectar') { await configurar(); return json(req, 200, { configurado: true, ...(await estado()) }); }
    if (b.tipo === 'qr') { const e = await estado(); return json(req, 200, { configurado: true, ...e, qr: e.estado === 'SCAN_QR_CODE' ? await qr() : null }); }
    if (b.tipo === 'desconectar') {
      if (!p1) return json(req, 403, { error: 'Solo la administradora puede desconectar el número.' });
      await waha('/api/sessions/' + K.WAHA_SESSION + '/logout', 'POST');
      await log(db, 'waha_sesion', true, 'WhatsApp (WAHA) desconectado desde el CRM · ' + (u.user.email || ''));
      return json(req, 200, { configurado: true, ...(await estado()) });
    }
    return json(req, 200, { configurado: true, ...(await estado()) });
  } catch (e) {
    const m = (e as Error).name === 'TimeoutError' ? 'El servidor de WAHA no respondió. Revisa que la máquina esté encendida.' : (e as Error).message;
    return json(req, 200, { configurado: true, estado: 'SIN_CONEXION', error: m });
  }
});
