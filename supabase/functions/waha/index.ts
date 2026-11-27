// WhatsApp por WAHA (servidor propio de AVA) para el CRM.
// - Webhook: WAHA llama a esta URL con ?k=<token> cuando llega o sale un mensaje; se guarda en la Bandeja como WhatsApp.
//   Los mensajes que Ana manda desde el celular también quedan registrados.
// - Panel (permiso «mensajes» o «equipo»): { tipo: 'estado' | 'conectar' | 'qr' | 'desconectar' } para vincular el número con el QR.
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

// WhatsApp a veces identifica a la persona con un «LID» en vez del número: se le pide a WAHA el número real
async function numeroDe(chat: string) {
  if (chat.endsWith('@c.us') || chat.endsWith('@s.whatsapp.net')) return digitos(chat.split('@')[0]);
  if (chat.endsWith('@lid')) {
    try { const j = await wahaJson(`/api/${K.WAHA_SESSION}/lids/${encodeURIComponent(chat)}`); if (j?.pn) return digitos(String(j.pn).split('@')[0]); } catch (_) { /* */ }
    return chat; // se guarda tal cual y se le puede responder igual
  }
  return '';
}

async function guardar(db: SupabaseClient, p: Record<string, any>) {
  const fromMe = !!p.fromMe;
  const chat = String(fromMe ? p.to : p.from || '');
  if (!chat || /@(g\.us|broadcast|newsletter)$/.test(chat) || chat === 'status@broadcast') return; // grupos y estados no van al CRM
  const contacto = await numeroDe(chat);
  if (!contacto) return;
  const externo = String(p.id || '');
  if (!externo) return;
  const { data: ya } = await db.from('mensajes_chat').select('id').eq('externo_id', externo).maybeSingle();
  if (ya) return;
  const fecha = new Date(p.timestamp ? Number(p.timestamp) * 1000 : Date.now());
  const archivos: Archivo[] = [];
  if (p.hasMedia && p.media?.url) {
    const a = await descargar(p.media.url, p.media.filename || 'whatsapp-' + externo.slice(-8), p.media.mimetype);
    if (a) archivos.push(a);
  }
  const texto = String(p.body || '').trim() || (p.hasMedia ? etiqueta(p.media?.mimetype || '') : '[Mensaje]');

  // Conversación: se reutiliza la que ya existe con o sin el 1 de EE. UU.
  const posibles = contacto.includes('@') ? [contacto] : [contacto, ultimos10(contacto), '1' + ultimos10(contacto)];
  const { data: prevs } = await db.from('conversaciones').select('id,contacto,no_leidos,cliente_id,nombre').eq('canal', 'whatsapp').in('contacto', posibles).limit(1);
  const prev = prevs?.[0];
  let clienteId = prev?.cliente_id || null, nombreCliente: string | null = null;
  if (!clienteId && !contacto.includes('@')) {
    const c = await clientePorTelefono(db, contacto);
    if (c) { clienteId = c.id; nombreCliente = [c.nombre, c.apellidos].filter(Boolean).join(' '); }
  }
  const nombre = fromMe ? null : (p._data?.notifyName || p._data?.Info?.PushName || p.notifyName || null);
  const fila: Record<string, unknown> = {
    canal: 'whatsapp', contacto: prev?.contacto || (contacto.includes('@') ? contacto : (contacto.length === 10 ? '1' + contacto : contacto)),
    nombre: (prev?.nombre || nombreCliente || nombre || null)?.slice(0, 120) || null, cliente_id: clienteId,
    ultimo_texto: texto.slice(0, 200), ultimo_at: fecha.toISOString(), estado: 'abierta'
  };
  if (!fromMe) { fila.ultimo_entrante_at = fecha.toISOString(); fila.no_leidos = (prev?.no_leidos || 0) + 1; }
  // Lo que el CRM mismo envió también vuelve por aquí: si ya está guardado (mismo texto hace un momento), no se repite
  if (fromMe && prev) {
    const { data: eco } = await db.from('mensajes_chat').select('id,externo_id').eq('conversacion_id', prev.id).eq('direccion', 'saliente').eq('texto', texto.slice(0, 4000))
      .gte('created_at', new Date(Date.now() - 5 * 60e3).toISOString()).limit(1);
    if (eco?.length) { if (!eco[0].externo_id) await db.from('mensajes_chat').update({ externo_id: externo }).eq('id', eco[0].id); return; }
  }
  const { data: conv, error } = await db.from('conversaciones').upsert(fila, { onConflict: 'canal,contacto' }).select('id,auto_fuera_at').single();
  if (error || !conv) throw new Error('conversación: ' + (error?.message || ''));
  const adjuntos: Record<string, unknown>[] = [];
  for (const a of archivos) {
    const path = `${conv.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${a.nombre}`;
    const up = await db.storage.from('chat').upload(path, a.bytes, { contentType: a.tipo, upsert: false });
    if (!up.error) adjuntos.push({ path, nombre: a.nombre, tipo: a.tipo, tam: a.bytes.length });
  }
  const ins = await db.from('mensajes_chat').insert({ conversacion_id: conv.id, direccion: fromMe ? 'saliente' : 'entrante', texto: texto.slice(0, 4000),
    estado: fromMe ? 'enviado' : 'entregado', externo_id: externo, created_at: fecha.toISOString(), adjuntos });
  if (ins.error) { if (ins.error.code === '23505') return; throw new Error('mensaje: ' + ins.error.message); }
  if (!fromMe) {
    await respuestaFueraDeHorario(db, conv, contacto);
    await pedirAnalisis(db, conv.id);
  }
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
async function respuestaFueraDeHorario(db: SupabaseClient, conv: { id: string; auto_fuera_at: string | null }, contacto: string) {
  const { data: aj } = await db.from('ajustes').select('valor').eq('clave', 'whatsapp').maybeSingle();
  const cfg = aj?.valor?.fuera_horario;
  if (!cfg?.activo || !cfg.mensaje || !fueraDeHorario(cfg.horario)) return;
  if (conv.auto_fuera_at && Date.now() - new Date(conv.auto_fuera_at).getTime() < 12 * 3600e3) return;
  const chatId = contacto.includes('@') ? contacto : (contacto.length === 10 ? '1' + contacto : contacto) + '@c.us';
  const r = await waha('/api/sendText', 'POST', { session: K.WAHA_SESSION, chatId, text: cfg.mensaje });
  if (!r.ok) return;
  const j = await r.json().catch(() => ({}));
  await db.from('mensajes_chat').insert({ conversacion_id: conv.id, direccion: 'saliente', texto: String(cfg.mensaje).slice(0, 4000), automatico: true, estado: 'enviado', externo_id: j.id?._serialized || j.id || null });
  await db.from('conversaciones').update({ auto_fuera_at: new Date().toISOString() }).eq('id', conv.id);
}

/* ---------- Sesión: conectar con QR ---------- */
async function configurar() {
  const config = { webhooks: [{ url: FN + '?k=' + await tokenWebhook(), events: ['message.any', 'message.ack', 'session.status'] }] };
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
    try {
      if (ev.event === 'message' || ev.event === 'message.any') await guardar(db, ev.payload || {});
      else if (ev.event === 'message.ack') {
        const estadoAck = ({ 1: 'enviado', 2: 'entregado', 3: 'leido', 4: 'leido', '-1': 'error' } as Record<string, string>)[String(ev.payload?.ack)];
        if (estadoAck && ev.payload?.id) await db.from('mensajes_chat').update({ estado: estadoAck }).eq('externo_id', String(ev.payload.id));
      } else if (ev.event === 'session.status') {
        const s = String(ev.payload?.status || '');
        if (['FAILED', 'STOPPED', 'SCAN_QR_CODE'].includes(s)) await log(db, 'waha_sesion', false, 'WhatsApp (WAHA) quedó «' + s + '»: entra a Ajustes y vuelve a conectar.');
        if (s === 'WORKING') await log(db, 'waha_sesion', true, 'WhatsApp (WAHA) conectado.');
      }
    } catch (e) {
      await log(db, 'error', false, 'WAHA: ' + String((e as Error).message || e));
    }
    return new Response('ok', { status: 200 });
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
