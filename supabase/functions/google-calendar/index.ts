// Google Calendar de AVA, en las dos direcciones:
//  CRM → Google al instante: cada cita nueva, movida, cancelada o borrada en el CRM llega aquí sola (disparador en «citas»)
//    y se crea, cambia o borra su evento en Google. Lo que no llegue se reintenta cada 15 minutos.
//  Google → CRM al instante: Google avisa aquí (notificación push) cuando cambia el calendario.
//    · Si mueves o borras en Google un evento de una cita del CRM, la cita se mueve o se cancela.
//    · Los demás eventos de Google se guardan como «ocupado»: se ven en la Agenda y bloquean la página de reservas.
//  Respaldo: el cron trae los cambios cada 15 minutos y renueva el aviso push (Google lo vence cada 7 días).
// - GET ?code&state: Google vuelve aquí después de autorizar; se guardan los tokens y se regresa al panel.
// - Panel (permiso «citas»; conectar y desconectar solo la administradora): { tipo: 'conectar' | 'desconectar' | 'sincronizar' }.
// - Cron y disparador (cabecera x-cron-secret): { tipo: 'sincronizar' } · { tipo: 'cita', id, google_id, borrada }.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const FN = (Deno.env.get('SUPABASE_URL') || '') + '/functions/v1/google-calendar';
const PANEL = 'https://avamultiservices.com/admin/';
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKENS = 'https://oauth2.googleapis.com/token';
const REVOCAR = 'https://oauth2.googleapis.com/revoke';
const API = 'https://www.googleapis.com/calendar/v3';
const ZONA = 'America/Chicago';
// Una sola conexión para Calendar y Gmail (enviar correos y leer las respuestas de los clientes)
const SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly';
const COLOR: Record<string, string> = { solicitada: '5', confirmada: '10', completada: '8', no_asistio: '11' };
const ETIQUETA: Record<string, string> = { solicitada: 'Solicitada', confirmada: 'Confirmada', completada: 'Completada', no_asistio: 'No asistió', cancelada: 'Cancelada' };

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const volver = (params: string) => new Response(null, { status: 302, headers: { Location: PANEL + '?' + params + '#/ajustes' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const log = (tipo: string, ok: boolean, detalle?: string) => db.from('integraciones_eventos').insert({ fuente: 'google', tipo, ok, detalle: detalle ? detalle.slice(0, 1000) : null });

let K: Record<string, string> = {};
async function cargarClaves() {
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  K = { id: Deno.env.get('GOOGLE_CLIENT_ID') || v.GOOGLE_CLIENT_ID || '', secreto: Deno.env.get('GOOGLE_CLIENT_SECRET') || v.GOOGLE_CLIENT_SECRET || '' };
}

/* ---------- Estado firmado para el regreso de Google ---------- */
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function firma(texto: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(K.secreto + '|ava-gc'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto))));
}
async function crearEstado(usuario: string) {
  const datos = b64u(new TextEncoder().encode(JSON.stringify({ u: usuario, t: Date.now() })));
  return datos + '.' + await firma(datos);
}
async function leerEstado(estado: string) {
  const [datos, f] = String(estado || '').split('.');
  if (!datos || !f || f !== await firma(datos)) return null;
  try {
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(datos.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
    return Date.now() - o.t < 15 * 60e3 ? o : null;
  } catch (_) { return null; }
}

/* ---------- Tokens ---------- */
type Conexion = Record<string, any>;
async function pedirTokens(cuerpo: Record<string, string>) {
  const r = await fetch(TOKENS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: K.id, client_secret: K.secreto, ...cuerpo }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Google: ' + (j.error_description || j.error || r.status)), { revocado: j.error === 'invalid_grant' });
  return j;
}
async function conexion(): Promise<Conexion | null> {
  const { data: c } = await db.from('google_conexion').select('*').eq('id', 1).maybeSingle();
  if (!c || !c.activo) return null;
  if (!c.access_token || new Date(c.access_expira || 0).getTime() < Date.now() + 120e3) {
    try {
      const j = await pedirTokens({ grant_type: 'refresh_token', refresh_token: c.refresh_token });
      const t = { access_token: j.access_token, access_expira: new Date(Date.now() + (j.expires_in - 60) * 1000).toISOString() };
      await db.from('google_conexion').update(t).eq('id', 1);
      Object.assign(c, t);
    } catch (e) {
      if ((e as any).revocado) {
        // Google retiró el permiso (contraseña cambiada, acceso quitado o app en modo «prueba»): hay que volver a conectar
        await db.from('google_conexion').update({ activo: false, ultimo_error: 'Google retiró el permiso. Vuelve a conectar Google Calendar en Ajustes.' }).eq('id', 1);
        await log('desconectado', false, 'Google retiró el permiso del calendario. Vuelve a conectarlo en Ajustes → Integraciones.');
      }
      throw e;
    }
  }
  return c;
}

async function g(c: Conexion, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(API + ruta, {
    method: metodo, headers: { Authorization: 'Bearer ' + c.access_token, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(20000)
  });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Google Calendar: ' + (j.error?.message || 'error ' + r.status)), { status: r.status });
  return j;
}
const cal = (c: Conexion) => '/calendars/' + encodeURIComponent(c.calendario_id || 'primary');

/* ---------- CRM → Google ---------- */
function eventoDe(ci: Record<string, any>) {
  const lineas = [
    ci.servicio ? 'Servicio: ' + ci.servicio : '', ci.telefono ? 'Teléfono: ' + ci.telefono : '', ci.email ? 'Email: ' + ci.email : '',
    'Estado: ' + (ETIQUETA[ci.estado] || ci.estado), ci.notas ? '\nNotas:\n' + ci.notas : '',
    '\nVer en el CRM: ' + PANEL + '#/agenda'
  ].filter(Boolean);
  return {
    summary: ('Cita AVA · ' + (ci.nombre || 'Cliente') + (ci.servicio ? ' · ' + ci.servicio : '')).slice(0, 250),
    description: lineas.join('\n').slice(0, 4000),
    start: { dateTime: new Date(ci.inicio).toISOString(), timeZone: ZONA },
    end: { dateTime: new Date(ci.fin || new Date(new Date(ci.inicio).getTime() + 30 * 60e3)).toISOString(), timeZone: ZONA },
    colorId: COLOR[ci.estado] || undefined,
    extendedProperties: { private: { ava_cita: ci.id } },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] }
  };
}
async function borrarEvento(c: Conexion, gid: string) {
  try { await g(c, 'DELETE', cal(c) + '/events/' + encodeURIComponent(gid) + '?sendUpdates=none'); }
  catch (e) { if (![404, 410].includes((e as any).status)) throw e; }
}
// Evento que ya tenga esta cita (por si se reconectó el calendario o se perdió el google_id)
async function buscarEvento(c: Conexion, citaId: string) {
  const r = await g(c, 'GET', cal(c) + '/events?privateExtendedProperty=' + encodeURIComponent('ava_cita=' + citaId) + '&maxResults=1&showDeleted=false');
  return (r.items || [])[0]?.id || null;
}
async function subirCita(c: Conexion, id: string, gidBorrada?: string | null, borrada?: boolean) {
  const { data: ci } = await db.from('citas').select('*').eq('id', id).maybeSingle();
  if (borrada || !ci) { if (gidBorrada) await borrarEvento(c, gidBorrada); return 'borrada'; }
  const marca = { google_sync: ci.google_cambio || new Date().toISOString() };
  if (ci.estado === 'cancelada') {
    const gid = ci.google_id || await buscarEvento(c, ci.id);
    if (gid) await borrarEvento(c, gid);
    await db.from('citas').update({ google_id: null, ...marca }).eq('id', ci.id);
    return 'quitada';
  }
  const ev = eventoDe(ci);
  let gid = ci.google_id || await buscarEvento(c, ci.id);
  if (gid) {
    try { await g(c, 'PATCH', cal(c) + '/events/' + encodeURIComponent(gid) + '?sendUpdates=none', ev); }
    catch (e) { if (![404, 410].includes((e as any).status)) throw e; gid = null; }
  }
  if (!gid) gid = (await g(c, 'POST', cal(c) + '/events?sendUpdates=none', ev)).id;
  await db.from('citas').update({ google_id: gid, ...marca }).eq('id', ci.id);
  return 'enviada';
}

/* ---------- Google → CRM ---------- */
function fechaDe(x: Record<string, any> | undefined) {
  if (!x) return null;
  if (x.dateTime) return { t: new Date(x.dateTime).toISOString(), dia: false };
  if (x.date) {
    // Día completo: medianoche en Dallas (se calcula el desfase de ese día, con horario de verano)
    const base = new Date(x.date + 'T12:00:00Z');
    const local = new Date(base.toLocaleString('en-US', { timeZone: ZONA }));
    const desfase = base.getTime() - local.getTime();
    return { t: new Date(new Date(x.date + 'T00:00:00Z').getTime() + desfase).toISOString(), dia: true };
  }
  return null;
}
async function traerCambios(c: Conexion) {
  const ahora = new Date();
  const p = new URLSearchParams({ singleEvents: 'true', maxResults: '250',
    timeMin: new Date(ahora.getTime() - 30 * 864e5).toISOString(), timeMax: new Date(ahora.getTime() + 400 * 864e5).toISOString() });
  const inicial = !c.ultimo_sync;
  if (!inicial) { p.set('updatedMin', new Date(new Date(c.ultimo_sync).getTime() - 3 * 60e3).toISOString()); p.set('showDeleted', 'true'); }
  const res = { eventos: 0, borrados: 0, movidas: 0, canceladas: 0 };
  const vistos: string[] = [];
  let pagina = '';
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    if (pagina) p.set('pageToken', pagina);
    const r = await g(c, 'GET', cal(c) + '/events?' + p);
    const filas: Record<string, unknown>[] = [];
    const quitar: string[] = [];
    for (const ev of r.items || []) {
      const cita = ev.extendedProperties?.private?.ava_cita;
      if (cita) {
        // Evento de una cita del CRM: si la movieron o la borraron en Google, el CRM se pone al día
        const ini = fechaDe(ev.start), fin = fechaDe(ev.end);
        const cancelar = ev.status === 'cancelled';
        if (!cancelar && (!ini || !fin)) continue;
        const { data: rr } = await db.rpc('google_aplicar_cita', { p_id: cita, p_inicio: ini?.t || null, p_fin: fin?.t || null, p_cancelar: cancelar, p_google_id: ev.id });
        if (rr === 'movida') res.movidas++;
        if (rr === 'cancelada') res.canceladas++;
        continue;
      }
      if (ev.status === 'cancelled') { quitar.push(ev.id); continue; }
      const ini = fechaDe(ev.start), fin = fechaDe(ev.end);
      if (!ini || !fin) continue;
      vistos.push(ev.id);
      filas.push({ google_id: ev.id, titulo: String(ev.summary || '(Ocupado)').slice(0, 250), inicio: ini.t, fin: fin.t, todo_dia: ini.dia,
        ocupado: ev.transparency !== 'transparent', lugar: ev.location ? String(ev.location).slice(0, 250) : null, enlace: ev.htmlLink || null,
        actualizado: new Date().toISOString() });
    }
    if (filas.length) { const { error } = await db.from('eventos_google').upsert(filas); if (error) throw new Error(error.message); res.eventos += filas.length; }
    if (quitar.length) { await db.from('eventos_google').delete().in('google_id', quitar); res.borrados += quitar.length; }
    pagina = r.nextPageToken || '';
    if (!pagina) break;
  }
  // Primera vez: lo que no vino ya no existe en Google
  if (inicial) {
    const { data: viejos } = await db.from('eventos_google').select('google_id');
    const sobran = (viejos || []).map((x) => x.google_id).filter((x) => !vistos.includes(x));
    if (sobran.length) await db.from('eventos_google').delete().in('google_id', sobran);
  }
  await db.from('eventos_google').delete().lt('fin', new Date(ahora.getTime() - 60 * 864e5).toISOString());
  await db.from('google_conexion').update({ ultimo_sync: ahora.toISOString(), ultimo_error: null }).eq('id', 1);
  return res;
}

/* ---------- Aviso push de Google (se renueva antes de que venza) ---------- */
async function pararAviso(c: Conexion) {
  if (!c.canal_id || !c.canal_recurso) return;
  await g(c, 'POST', '/channels/stop', { id: c.canal_id, resourceId: c.canal_recurso }).catch(() => null);
}
async function asegurarAviso(c: Conexion, forzar = false) {
  if (!forzar && c.canal_id && c.canal_expira && new Date(c.canal_expira).getTime() > Date.now() + 36 * 3600e3) return false;
  const nuevo = { id: crypto.randomUUID(), token: b64u(crypto.getRandomValues(new Uint8Array(24))) };
  const r = await g(c, 'POST', cal(c) + '/events/watch', { id: nuevo.id, type: 'web_hook', address: FN, token: nuevo.token, params: { ttl: '604800' } });
  await pararAviso(c);
  const fila = { canal_id: nuevo.id, canal_token: nuevo.token, canal_recurso: r.resourceId, canal_expira: r.expiration ? new Date(Number(r.expiration)).toISOString() : new Date(Date.now() + 6 * 864e5).toISOString() };
  await db.from('google_conexion').update(fila).eq('id', 1);
  Object.assign(c, fila);
  return true;
}

/* ---------- Sincronización completa ---------- */
async function sincronizar() {
  const c = await conexion();
  if (!c) return { ok: false, motivo: 'Google Calendar no está conectado' };
  const out: Record<string, unknown> = {};
  try {
    out.aviso = await asegurarAviso(c).catch(async (e) => { await log('aviso', false, 'No se pudo activar el aviso inmediato de Google: ' + (e as Error).message); return false; });
    out.traidos = await traerCambios(c);
    // Citas que aún no están en Google o cuyo último cambio no llegó
    const { data: pend } = await db.from('citas').select('id,google_id,google_cambio,google_sync,estado')
      .gte('inicio', new Date(Date.now() - 864e5).toISOString()).order('inicio').limit(400);
    const L = (pend || []).filter((x) => (x.estado === 'solicitada' || x.estado === 'confirmada') ? (!x.google_id || (x.google_cambio && (!x.google_sync || x.google_cambio > x.google_sync)))
      : (x.google_id && x.google_cambio && (!x.google_sync || x.google_cambio > x.google_sync))).slice(0, 40);
    let enviadas = 0;
    for (const x of L) { try { await subirCita(c, x.id); enviadas++; } catch (e) { await log('cita', false, (e as Error).message); } }
    out.enviadas = enviadas;
    return { ok: true, ...out };
  } catch (e) {
    await db.from('google_conexion').update({ ultimo_error: String((e as Error).message).slice(0, 500) }).eq('id', 1);
    throw e;
  }
}

// Varias notificaciones de Google juntas: una sola lectura a la vez por instancia
let enCurso: Promise<unknown> | null = null;
function traerAhora() {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    const c = await conexion();
    if (c) await traerCambios(c);
  })().catch(async (e) => { await db.from('google_conexion').update({ ultimo_error: String((e as Error).message).slice(0, 500) }).eq('id', 1); })
    .finally(() => { enCurso = null; });
  return enCurso;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const url = new URL(req.url);
  await cargarClaves();

  // Regreso de Google después de autorizar
  if (req.method === 'GET') {
    if (url.searchParams.get('error')) return volver('gc=cancelado');
    const code = url.searchParams.get('code');
    const est = await leerEstado(url.searchParams.get('state') || '');
    if (!code || !est) return volver('gc=error');
    try {
      const t = await pedirTokens({ grant_type: 'authorization_code', code, redirect_uri: FN });
      if (!t.refresh_token) throw new Error('Google no entregó el permiso permanente. Quita el acceso de «AVA» en myaccount.google.com/permissions y vuelve a conectar.');
      if (!String(t.scope || '').includes('calendar.events')) throw new Error('No se marcó el permiso del calendario al autorizar. Vuelve a conectar y deja marcada la casilla del calendario.');
      let email: string | null = null;
      try {
        const u = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + t.access_token } }).then((r) => r.json());
        email = u.email || null;
      } catch (_) { /* */ }
      const { data: antes } = await db.from('google_conexion').select('*').eq('id', 1).maybeSingle();
      if (antes?.access_token) await pararAviso(antes).catch(() => null);
      if (antes && antes.email !== email) {
        // Otra cuenta: los eventos de la anterior ya no aplican y las citas se suben de nuevo
        await db.from('eventos_google').delete().neq('google_id', '');
        await db.from('citas').update({ google_id: null, google_sync: null }).not('google_id', 'is', null);
      }
      const fila: Conexion = { id: 1, email, calendario_id: 'primary', refresh_token: t.refresh_token, access_token: t.access_token,
        access_expira: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(), canal_id: null, canal_recurso: null, canal_token: null, canal_expira: null,
        ultimo_sync: null, ultimo_error: null, activo: true, conectado_por: est.u, conectado_at: new Date().toISOString(),
        permisos: String(t.scope || ''), gmail_historia: antes && antes.email === email ? antes.gmail_historia : null, gmail_error: null };
      await db.from('google_conexion').upsert(fila);
      const conGmail = String(t.scope || '').includes('gmail.send');
      await log('conectado', true, (email || 'Google') + ' conectado: Calendar' + (conGmail ? ' y Gmail.' : '. Gmail no se autorizó.'));
      // La primera sincronización sigue en segundo plano mientras el panel carga
      const trabajo = sincronizar().catch(async (e) => { await log('sincronizar', false, (e as Error).message); });
      // @ts-ignore EdgeRuntime existe en Supabase
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(trabajo); else await trabajo;
      return volver('gc=ok');
    } catch (e) {
      await log('conectar', false, String((e as Error).message));
      return volver('gc=error');
    }
  }
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });

  // Notificación push de Google (no trae cuerpo; se valida el canal y su token)
  const canal = req.headers.get('x-goog-channel-id');
  if (canal) {
    const { data: c } = await db.from('google_conexion').select('canal_id,canal_token,activo').eq('id', 1).maybeSingle();
    if (!c || !c.activo || c.canal_id !== canal || c.canal_token !== req.headers.get('x-goog-channel-token')) return new Response('ok', { status: 200 });
    if (req.headers.get('x-goog-resource-state') === 'sync') return new Response('ok', { status: 200 });
    await db.from('google_conexion').update({ ultimo_aviso: new Date().toISOString() }).eq('id', 1);
    const trabajo = traerAhora();
    // @ts-ignore EdgeRuntime existe en Supabase
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(trabajo); else await trabajo;
    return new Response('ok', { status: 200 });
  }

  let body: Record<string, any> = {};
  try { body = await req.json(); } catch (_) { /* */ }

  // Cron y disparador de citas
  const dado = req.headers.get('x-cron-secret');
  if (dado && dado === (await db.rpc('cron_secreto')).data) {
    if (!K.id || !K.secreto) return json(req, 200, { ok: false, motivo: 'Faltan las claves de Google' });
    try {
      if (body.tipo === 'cita') {
        const c = await conexion();
        if (!c) return json(req, 200, { ok: false });
        return json(req, 200, { ok: true, r: await subirCita(c, String(body.id), body.google_id, !!body.borrada) });
      }
      return json(req, 200, await sincronizar());
    } catch (e) {
      await log(body.tipo === 'cita' ? 'cita' : 'sincronizar', false, (e as Error).message);
      return json(req, 200, { ok: false, error: (e as Error).message });
    }
  }

  // Panel
  const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: puede }, { data: admin }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'citas' }), comoUsuario.rpc('is_admin')]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (!puede && !admin) return json(req, 403, { error: 'Sin permiso' });
  if (!K.id || !K.secreto) return json(req, 200, { error: 'Faltan el Client ID y el Client Secret de Google (Ajustes → Claves de integración).' });
  try {
    if (body.tipo === 'conectar') {
      if (!admin) return json(req, 403, { error: 'Solo la administradora puede conectar Google Calendar.' });
      const q = new URLSearchParams({ client_id: K.id, response_type: 'code', scope: SCOPE, redirect_uri: FN, access_type: 'offline', prompt: 'consent',
        include_granted_scopes: 'true', state: await crearEstado(u.user.id) });
      return json(req, 200, { url: AUTH + '?' + q });
    }
    if (body.tipo === 'desconectar') {
      if (!admin) return json(req, 403, { error: 'Solo la administradora puede desconectar Google Calendar.' });
      const { data: c } = await db.from('google_conexion').select('*').eq('id', 1).maybeSingle();
      if (c) {
        try { const cc = await conexion(); if (cc) await pararAviso(cc); } catch (_) { /* */ }
        await fetch(REVOCAR + '?token=' + encodeURIComponent(c.refresh_token), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).catch(() => null);
      }
      await db.from('google_conexion').delete().eq('id', 1);
      await db.from('eventos_google').delete().neq('google_id', '');
      await db.from('citas').update({ google_id: null, google_sync: null }).not('google_id', 'is', null);
      await log('desconectado', true, u.user.email || '');
      return json(req, 200, { ok: true });
    }
    if (body.tipo === 'sincronizar') return json(req, 200, await sincronizar());
    return json(req, 400, { error: 'Acción no válida' });
  } catch (e) {
    return json(req, 200, { error: (e as Error).message });
  }
});
