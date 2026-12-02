// Gmail de AVA: los correos salen desde la cuenta de Google del negocio y las respuestas de los clientes vuelven al CRM.
// Usa la misma conexión de Google que la Agenda (Ajustes → Google): permisos gmail.send y gmail.readonly.
// - Panel (permiso «mensajes» o «clientes»):
//     { tipo: 'enviar', para, asunto, texto, cliente_id?, oportunidad_id?, responde_a?, adjuntos?: [{ bucket, path, nombre, tipo }], boton?: { texto, url }, clase? }
//     { tipo: 'reintentar', id } · { tipo: 'adjunto', id, indice } · { tipo: 'sincronizar' }
// - Cron cada 5 minutos (cabecera x-cron-secret): { tipo: 'ciclo' } envía los correos pendientes y trae las respuestas nuevas.
import { createClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const TOKENS = 'https://oauth2.googleapis.com/token';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SITIO = 'https://avamultiservices.com';
const MAX_ADJ = 18 * 1024 * 1024;
const EMAIL = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const log = (tipo: string, ok: boolean, detalle?: string) => db.from('integraciones_eventos').insert({ fuente: 'gmail', tipo, ok, detalle: detalle ? detalle.slice(0, 1000) : null });
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

let K: Record<string, string> = {};
async function cargarClaves() {
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  K = { id: Deno.env.get('GOOGLE_CLIENT_ID') || v.GOOGLE_CLIENT_ID || '', secreto: Deno.env.get('GOOGLE_CLIENT_SECRET') || v.GOOGLE_CLIENT_SECRET || '' };
}

/* ---------- Conexión con Google ---------- */
type Conexion = Record<string, any>;
async function conexion(): Promise<Conexion | null> {
  const { data: c } = await db.from('google_conexion').select('*').eq('id', 1).maybeSingle();
  if (!c || !c.activo || !String(c.permisos || '').includes('gmail.send')) return null;
  if (!c.access_token || new Date(c.access_expira || 0).getTime() < Date.now() + 120e3) {
    const r = await fetch(TOKENS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: K.id, client_secret: K.secreto, grant_type: 'refresh_token', refresh_token: c.refresh_token }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (j.error === 'invalid_grant') {
        await db.from('google_conexion').update({ activo: false, ultimo_error: 'Google retiró el permiso. Vuelve a conectar Google en Ajustes.' }).eq('id', 1);
        await log('desconectado', false, 'Google retiró el permiso. Vuelve a conectar Google en Ajustes → Integraciones.');
      }
      throw new Error('Google: ' + (j.error_description || j.error || r.status));
    }
    const t = { access_token: j.access_token, access_expira: new Date(Date.now() + (j.expires_in - 60) * 1000).toISOString() };
    await db.from('google_conexion').update(t).eq('id', 1);
    Object.assign(c, t);
  }
  return c;
}
async function g(c: Conexion, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(API + ruta, {
    method: metodo, headers: { Authorization: 'Bearer ' + c.access_token, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(30000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Gmail: ' + (j.error?.message || 'error ' + r.status)), { status: r.status });
  return j;
}

/* ---------- Armar el correo ---------- */
const enc = new TextEncoder();
function b64(bytes: Uint8Array) {
  let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function deB64url(s: string) {
  const bin = atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const cabecera = (t: string) => /^[\x20-\x7e]*$/.test(t) ? t : '=?UTF-8?B?' + b64(enc.encode(t)) + '?=';
const lineas76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n');
const esc = (t: string) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function textoAHtml(t: string) {
  return esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" style="color:#736251;text-decoration:underline">$1</a>').replace(/\r?\n/g, '<br>');
}
// Avisos automáticos: llevan pie para darse de baja (Gmail y Outlook lo premian)
const AUTOMATICOS = ['pipeline', 'cobro', 'formulario', 'ronda'];
const KICKER: Record<string, string> = { cobro: 'Recordatorio de pago', formulario: 'Tu formulario', ronda: 'Avance de tu proceso', factura: 'Factura', cita: 'Tu cita', recibo: 'Recibo de pago', propuesta: 'Propuesta' };
const LOGO = SITIO + '/assets/img/correo/logo-correo.png';
const F_TXT = "font-family:Arial,Helvetica,sans-serif";
const F_SERIF = "font-family:Georgia,'Times New Roman',serif";
// Párrafos (línea en blanco), listas con «•» o «-» y saltos de línea simples
function cuerpoHtml(t: string) {
  return String(t || '').replace(/\r/g, '').trim().split(/\n{2,}/).map((bloque) => {
    const L = bloque.split('\n');
    if (L.every((l) => /^\s*[•\-–]\s+/.test(l))) {
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px">${L.map((l) => `<tr><td valign="top" style="padding:3px 10px 3px 0;color:#736251;font-size:15px;line-height:1.6">&#9679;</td><td style="padding:3px 0;${F_TXT};font-size:15.5px;line-height:1.6;color:#45433f">${textoAHtml(l.replace(/^\s*[•\-–]\s+/, ''))}</td></tr>`).join('')}</table>`;
    }
    return `<p style="margin:0 0 18px;${F_TXT};font-size:15.5px;line-height:1.65;color:#45433f">${textoAHtml(bloque)}</p>`;
  }).join('');
}
// Texto de vista previa en la bandeja (lo que se ve junto al asunto)
function vistaPrevia(t: string) {
  const L = String(t || '').replace(/\r/g, '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (L.length > 1 && /^(hola|buen[oa]s|estimad[oa])\b/i.test(L[0])) L.shift();
  return L.join(' ').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').slice(0, 120);
}
function firmaHtml(firma: string) {
  const L = String(firma || 'AVA Multiservices').replace(/\r/g, '').split('\n').filter((x) => x.trim());
  const [nombre, ...resto] = L;
  return `<p style="margin:0;${F_SERIF};font-size:19px;color:#2a2a2a">${esc(nombre)}</p>` +
    (resto.length ? `<p style="margin:4px 0 0;${F_TXT};font-size:13px;line-height:1.6;color:#6e6a63">${resto.map(textoAHtml).join('<br>')}</p>` : '');
}
function pieTexto(tipo?: string) {
  return AUTOMATICOS.includes(String(tipo)) ? '\n\n—\nRecibes este aviso porque tienes un trámite con AVA Multiservices. Si prefieres no recibir estos avisos por correo, responde a este mensaje con la palabra BAJA.' : '';
}
// Diseño de AVA: el mismo de los correos del portal. Legible en el celular, en modo oscuro y en cualquier programa de correo
function plantillaHtml(cuerpo: string, firma: string, boton?: { texto: string; url: string } | null, tipo?: string) {
  const kicker = KICKER[String(tipo)] || '';
  const auto = AUTOMATICOS.includes(String(tipo));
  const btn = boton && /^https:\/\//.test(boton.url) ? `<tr><td style="padding:4px 36px 8px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#2a2a2a" style="border-radius:999px">
<a href="${esc(boton.url)}" style="display:inline-block;padding:15px 30px;${F_TXT};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px">${esc(boton.texto)} &rarr;</a></td></tr></table>
<p style="margin:14px 0 0;${F_TXT};font-size:12px;line-height:1.55;color:#8a847c">Si el botón no abre, copia este enlace en tu navegador:<br><a href="${esc(boton.url)}" style="color:#736251;word-break:break-all">${esc(boton.url)}</a></p></td></tr>` : '';
  const pre = esc(vistaPrevia(cuerpo));
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>AVA Multiservices</title></head>
<body style="margin:0;padding:0;background:#f3f2ee;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f3f2ee;font-size:1px;line-height:1px">${pre}${'&#8199;&#847; '.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f2ee" style="background:#f3f2ee"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e2dc;border-radius:20px;overflow:hidden">
<tr><td bgcolor="#2a2a2a" style="background:#2a2a2a;padding:26px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle"><img src="${LOGO}" alt="AVA Multiservices" width="96" style="display:block;border:0;height:auto;${F_SERIF};font-size:24px;color:#ebe6df"></td>
<td valign="middle" align="right" style="${F_TXT};font-size:9.5px;letter-spacing:3px;text-transform:uppercase;color:#a4a294">Multiservices</td>
</tr></table></td></tr>
<tr><td style="padding:34px 36px 8px">
${kicker ? `<p style="margin:0 0 16px;${F_TXT};font-size:11px;letter-spacing:3px;text-transform:uppercase;font-weight:bold;color:#736251">${esc(kicker)}</p>` : ''}
${cuerpoHtml(cuerpo)}
</td></tr>
${btn}
<tr><td style="padding:20px 36px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid #ebeae6;padding-top:20px">${firmaHtml(firma)}</td></tr></table></td></tr>
<tr><td bgcolor="#f3efea" style="background:#f3efea;padding:20px 36px">
<p style="margin:0;${F_TXT};font-size:12.5px;line-height:1.6;color:#736251"><b>AVA Multiservices</b> · Dallas, Texas<br>WhatsApp <a href="https://wa.me/17868162430" style="color:#736251">(786) 816-2430</a> · <a href="${SITIO}" style="color:#736251">avamultiservices.com</a></p>
${auto ? `<p style="margin:10px 0 0;${F_TXT};font-size:11.5px;line-height:1.55;color:#9a8f84">Recibes este aviso porque tienes un trámite con nosotros. Si prefieres no recibir estos avisos por correo, responde a este mensaje con la palabra BAJA.</p>` : ''}
</td></tr>
</table></td></tr></table></body></html>`;
}
type Adjunto = { nombre: string; tipo: string; bytes: Uint8Array };
function mime(o: { de: string; para: string; cc?: string | null; asunto: string; texto: string; html: string; enRespuesta?: string | null; adjuntos: Adjunto[]; baja?: string | null }) {
  const corte = 'ava' + crypto.randomUUID().replace(/-/g, '');
  const alt = 'alt' + crypto.randomUUID().replace(/-/g, '');
  const h = [`From: ${o.de}`, `To: ${o.para}`, o.cc ? `Cc: ${o.cc}` : '', `Subject: ${cabecera(o.asunto)}`, 'MIME-Version: 1.0',
    o.enRespuesta ? `In-Reply-To: ${o.enRespuesta}` : '', o.enRespuesta ? `References: ${o.enRespuesta}` : '',
    o.baja ? `List-Unsubscribe: <mailto:${o.baja}?subject=BAJA>` : ''].filter(Boolean);
  const partesAlt = [`--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', lineas76(b64(enc.encode(o.texto))),
    `--${alt}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', lineas76(b64(enc.encode(o.html))), `--${alt}--`].join('\r\n');
  let cuerpo: string;
  if (!o.adjuntos.length) cuerpo = [...h, `Content-Type: multipart/alternative; boundary="${alt}"`, '', partesAlt].join('\r\n');
  else {
    const adj = o.adjuntos.map((a) => [`--${corte}`, `Content-Type: ${a.tipo || 'application/octet-stream'}; name="${cabecera(a.nombre)}"`, 'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${cabecera(a.nombre)}"`, '', lineas76(b64(a.bytes))].join('\r\n')).join('\r\n');
    cuerpo = [...h, `Content-Type: multipart/mixed; boundary="${corte}"`, '', `--${corte}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '', partesAlt, adj, `--${corte}--`].join('\r\n');
  }
  return b64url(enc.encode(cuerpo));
}

async function ajustesCorreo() {
  const { data } = await db.from('ajustes').select('clave,valor').in('clave', ['correo', 'negocio']);
  const o: Record<string, any> = {};
  (data || []).forEach((x) => { o[x.clave] = x.valor || {}; });
  return { correo: o.correo || {}, negocio: o.negocio || {} };
}
function variables(texto: string, v: Record<string, string>) {
  return String(texto || '').replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
}

/* ---------- Enviar un correo ya guardado ---------- */
const UUIDRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function avisoInvalido(m: Record<string, any>): Promise<string | null> {
  const k = String(m.clave_unica || '').split(':');
  if (!UUIDRE.test(k[1] || '')) return null;
  if (k[0] === 'facv') {
    const { data: f } = await db.from('facturas').select('estado,pago_id').eq('id', k[1]).maybeSingle();
    if (!f) return 'La factura ya no existe';
    if (f.estado !== 'pendiente' || f.pago_id) return 'La factura ya está ' + (f.estado === 'pendiente' ? 'pagada' : f.estado);
  }
  if (k[0] === 'planv') {
    const { data: p } = await db.from('planes').select('activo,estado_cobro').eq('id', k[1]).maybeSingle();
    if (!p || !p.activo) return 'La mensualidad ya no está activa';
    if (p.estado_cobro === 'activo') return 'La mensualidad ya se cobra sola con tarjeta';
  }
  if (k[0] === 'form') {
    const { data: s } = await db.from('solicitudes').select('estado,faltan').eq('id', k[1]).maybeSingle();
    if (!s || !['nuevo', 'en_proceso'].includes(s.estado)) return 'La solicitud ya no está abierta';
    if (Array.isArray(s.faltan) && !s.faltan.length) return 'Ya completó su formulario';
  }
  if (k[0] === 'citac') {
    const { data: ci } = await db.from('citas').select('estado,inicio,email').eq('id', k[1]).maybeSingle();
    if (!ci || !['solicitada', 'confirmada'].includes(ci.estado)) return 'La cita ya no está activa';
    if (new Date(ci.inicio).getTime() < Date.now() + 15 * 60e3) return 'La cita ya pasó o está por empezar';
    if (/^h\d+$/.test(k[2] || '') && Math.round(new Date(ci.inicio).getTime() / 1000) !== Number(k[2].slice(1))) return 'La cita cambió de hora';
    if (String(ci.email || '').trim().toLowerCase() !== String(m.para || '').trim().toLowerCase()) return 'Cambió el correo de la cita';
  }
  if (k[0] === 'ronda') {
    const { data: o } = await db.from('oportunidades').select('estado').eq('id', k[1]).maybeSingle();
    if (!o || o.estado !== 'abierta') return 'El proceso de crédito ya no está abierto';
  }
  return null;
}

async function enviarFila(c: Conexion, id: string) {
  const { data: m } = await db.from('correos').select('*').eq('id', id).maybeSingle();
  if (!m) return { ok: false, error: 'Correo no encontrado' };
  if (m.estado === 'enviado') return { ok: true, id: m.id };
  // Pipelines: si la tarjeta ya no está en esa etapa, el correo no sale
  if (m.tipo === 'pipeline' && m.oportunidad_id) {
    const k = String(m.clave_unica || '').split(':');
    const { data: o } = await db.from('oportunidades').select('etapa,ciclo,estado').eq('id', m.oportunidad_id).maybeSingle();
    if (!o || o.estado === 'perdida' || (k[2] && o.etapa !== k[2]) || (k[3] && String(o.ciclo) !== k[3])) {
      await db.from('correos').update({ estado: 'cancelado', error: 'La tarjeta cambió de etapa' }).eq('id', m.id);
      return { ok: false, error: 'La tarjeta cambió de etapa' };
    }
  }
  // Avisos automáticos: se revisa justo antes de enviar que sigan valiendo
  const motivo = await avisoInvalido(m);
  if (motivo) {
    await db.from('correos').update({ estado: 'cancelado', error: motivo }).eq('id', m.id);
    return { ok: false, error: motivo };
  }
  // Pidió BAJA por correo: los avisos automáticos ya no le salen
  const auto = AUTOMATICOS.includes(String(m.tipo));
  if (auto) {
    const { data: bj } = await db.from('correo_bajas').select('email').eq('email', String(m.para || '').trim().toLowerCase()).maybeSingle();
    if (bj) { await db.from('correos').update({ estado: 'cancelado', error: 'Pidió no recibir avisos por correo (BAJA)' }).eq('id', m.id); return { ok: false, error: 'Pidió BAJA' }; }
  }
  const aj = await ajustesCorreo();
  const firma = String(aj.correo.firma || 'AVA Multiservices');
  const remitente = `${cabecera(String(aj.correo.remitente || 'AVA Multiservices'))} <${c.email}>`;
  // Adjuntos de los documentos del CRM
  const adjuntos: Adjunto[] = [];
  let total = 0;
  for (const a of (m.adjuntos || []) as Record<string, any>[]) {
    if (!a.bucket || !a.path) continue;
    const d = await db.storage.from(a.bucket).download(a.path);
    if (d.error || !d.data) { await db.from('correos').update({ estado: 'error', error: 'No se pudo leer el adjunto ' + (a.nombre || '') }).eq('id', m.id); return { ok: false, error: 'No se pudo leer el adjunto ' + (a.nombre || '') }; }
    const bytes = new Uint8Array(await d.data.arrayBuffer());
    total += bytes.length;
    if (total > MAX_ADJ) { await db.from('correos').update({ estado: 'error', error: 'Los adjuntos pasan de 18 MB' }).eq('id', m.id); return { ok: false, error: 'Los adjuntos pasan de 18 MB' }; }
    adjuntos.push({ nombre: String(a.nombre || 'archivo'), tipo: String(a.tipo || d.data.type || 'application/octet-stream'), bytes });
  }
  // Si responde a un correo, va en la misma conversación de Gmail
  let hilo: string | null = m.thread_id, enRespuesta: string | null = null;
  if (m.responde_a) {
    const { data: o } = await db.from('correos').select('thread_id,mensaje_id').eq('id', m.responde_a).maybeSingle();
    hilo = hilo || o?.thread_id || null; enRespuesta = o?.mensaje_id || null;
  }
  const boton = m.boton && typeof m.boton.url === 'string' ? { texto: String(m.boton.texto || 'Abrir'), url: String(m.boton.url) } : null;
  // En la versión de texto plano el botón va como enlace
  const texto = String(m.texto || '') + (boton && !String(m.texto || '').includes(boton.url) ? '\n\n' + boton.texto + ': ' + boton.url : '') + '\n\n' + firma + pieTexto(m.tipo);
  const html = m.html || plantillaHtml(String(m.texto || ''), firma, boton, m.tipo);
  const raw = mime({ de: remitente, para: m.para, cc: m.cc, asunto: m.asunto, texto, html, enRespuesta, adjuntos, baja: auto ? c.email : null });
  try {
    const r = await g(c, 'POST', '/messages/send', hilo ? { raw, threadId: hilo } : { raw });
    let mid: string | null = null;
    try { const meta = await g(c, 'GET', `/messages/${r.id}?format=metadata&metadataHeaders=Message-ID`); mid = (meta.payload?.headers || []).find((x: any) => /^message-id$/i.test(x.name))?.value || null; } catch (_) { /* */ }
    await db.from('correos').update({ estado: 'enviado', enviado_at: new Date().toISOString(), gmail_id: r.id, thread_id: r.threadId, mensaje_id: mid, de: c.email, error: null, html }).eq('id', m.id);
    return { ok: true, id: m.id };
  } catch (e) {
    const intentos = (m.intentos || 0) + 1;
    const err = (e as Error).message;
    await db.from('correos').update({ intentos, error: err.slice(0, 300), estado: intentos >= 3 || (e as any).status === 400 ? 'error' : 'pendiente' }).eq('id', m.id);
    await log('enviar', false, 'No salió el correo a ' + m.para + ': ' + err);
    return { ok: false, error: err };
  }
}

/* ---------- Respuestas que llegan a Gmail ---------- */
const hdr = (p: any, n: string) => (p?.headers || []).find((x: any) => x.name.toLowerCase() === n.toLowerCase())?.value || '';
const correoDe = (v: string) => (/<([^>]+)>/.exec(v)?.[1] || v).trim().toLowerCase();
function cuerpos(p: any, out: { texto: string; html: string; adjuntos: Record<string, unknown>[] }) {
  if (!p) return out;
  if (p.filename && p.body?.attachmentId) out.adjuntos.push({ nombre: p.filename, tipo: p.mimeType, tam: p.body.size || 0, gmail: p.body.attachmentId });
  else if (p.mimeType === 'text/plain' && p.body?.data && !out.texto) out.texto = new TextDecoder().decode(deB64url(p.body.data));
  else if (p.mimeType === 'text/html' && p.body?.data && !out.html) out.html = new TextDecoder().decode(deB64url(p.body.data));
  for (const x of p.parts || []) cuerpos(x, out);
  return out;
}
// Quita la parte citada del correo anterior («El ... escribió:» / «On ... wrote:»)
function sinCita(t: string) {
  const L = t.replace(/\r/g, '').split('\n');
  const i = L.findIndex((l, k) => k > 0 && (/^(El|On) .{6,200}(escribió|wrote):?\s*$/.test(l.trim()) || /^-{2,}\s*(Original Message|Mensaje original)/i.test(l.trim())));
  const cuerpo = (i > 0 ? L.slice(0, i) : L).filter((l) => !/^>/.test(l)).join('\n').trim();
  return cuerpo || t.trim();
}
async function guardarEntrante(c: Conexion, id: string) {
  const { data: ya } = await db.from('correos').select('id').eq('gmail_id', id).maybeSingle();
  if (ya) return false;
  const m = await g(c, 'GET', `/messages/${id}?format=full`);
  const labels: string[] = m.labelIds || [];
  if (labels.includes('SENT') || labels.includes('DRAFT') || labels.includes('SPAM') || labels.includes('TRASH')) return false;
  const de = correoDe(hdr(m.payload, 'From'));
  if (!de || de === String(c.email || '').toLowerCase()) return false;
  // «BAJA» por correo (o el botón «Cancelar suscripción» de Gmail): deja de recibir avisos automáticos
  const asuntoIn = hdr(m.payload, 'Subject').trim(), previa = String(m.snippet || '').trim();
  if (/^((re|rv|fw|fwd):\s*)*(baja|unsubscribe|stop)\s*$/i.test(asuntoIn) || /^(baja|unsubscribe|stop)[\s.!]*($|(el|on)\s)/i.test(previa)) {
    const { data: nueva } = await db.from('correo_bajas').upsert({ email: de, origen: 'correo' }, { onConflict: 'email', ignoreDuplicates: true }).select('email');
    await db.from('correos').update({ estado: 'cancelado', error: 'Pidió no recibir avisos por correo (BAJA)' }).eq('para', de).eq('estado', 'pendiente').in('tipo', AUTOMATICOS);
    if (nueva?.length) await log('baja', true, de + ' pidió no recibir avisos automáticos por correo.');
  }
  const deLike = de.replace(/[%_\\]/g, '\\$&');
  // Solo entra al CRM si es parte de una conversación iniciada desde el CRM o si lo manda un cliente o prospecto
  const { data: hilo } = await db.from('correos').select('id,cliente_id,oportunidad_id').eq('thread_id', m.threadId).order('created_at', { ascending: false }).limit(1);
  let clienteId = hilo?.[0]?.cliente_id || null, opId = hilo?.[0]?.oportunidad_id || null;
  if (!clienteId) { const { data: cl } = await db.from('clientes').select('id').ilike('email', deLike).limit(1); clienteId = cl?.[0]?.id || null; }
  if (!opId) { const { data: op } = await db.from('oportunidades').select('id,cliente_id').ilike('email', deLike).eq('estado', 'abierta').order('created_at', { ascending: false }).limit(1); opId = op?.[0]?.id || null; clienteId = clienteId || op?.[0]?.cliente_id || null; }
  if (!hilo?.length && !clienteId && !opId) return false;
  const b = cuerpos(m.payload, { texto: '', html: '', adjuntos: [] });
  const texto = sinCita(b.texto || b.html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'));
  const fecha = new Date(Number(m.internalDate || Date.now())).toISOString();
  const ins = await db.from('correos').insert({ cliente_id: clienteId, oportunidad_id: opId, direccion: 'entrante', de, para: String(c.email), cc: hdr(m.payload, 'Cc') || null,
    asunto: hdr(m.payload, 'Subject').slice(0, 300), texto: texto.slice(0, 20000), html: b.html ? b.html.slice(0, 200000) : null, estado: 'recibido', tipo: 'respuesta',
    gmail_id: m.id, thread_id: m.threadId, mensaje_id: hdr(m.payload, 'Message-ID') || null, adjuntos: b.adjuntos, leido: false, created_at: fecha, enviado_at: fecha });
  if (ins.error) { if (ins.error.code === '23505') return false; throw new Error(ins.error.message); }
  return true;
}
async function traerRespuestas(c: Conexion) {
  if (!String(c.permisos || '').includes('gmail.readonly')) return 0;
  if (!c.gmail_historia) {
    const p = await g(c, 'GET', '/profile');
    await db.from('google_conexion').update({ gmail_historia: String(p.historyId), gmail_sync: new Date().toISOString(), gmail_error: null }).eq('id', 1);
    return 0;
  }
  let nuevos = 0, token: string | undefined, ultima = String(c.gmail_historia);
  const ids = new Set<string>();
  try {
    do {
      const q = new URLSearchParams({ startHistoryId: String(c.gmail_historia), historyTypes: 'messageAdded', labelId: 'INBOX', maxResults: '200' });
      if (token) q.set('pageToken', token);
      const r = await g(c, 'GET', '/history?' + q);
      for (const h of r.history || []) for (const x of h.messagesAdded || []) if (x.message?.id) ids.add(x.message.id);
      if (r.historyId) ultima = String(r.historyId);
      token = r.nextPageToken;
    } while (token && ids.size < 400);
  } catch (e) {
    // El punto de partida es muy viejo: se vuelve a empezar desde ahora
    if ((e as any).status === 404) { const p = await g(c, 'GET', '/profile'); ultima = String(p.historyId); }
    else throw e;
  }
  for (const id of ids) { try { if (await guardarEntrante(c, id)) nuevos++; } catch (e) { await log('recibir', false, (e as Error).message); } }
  await db.from('google_conexion').update({ gmail_historia: ultima, gmail_sync: new Date().toISOString(), gmail_error: null }).eq('id', 1);
  if (nuevos) await log('recibir', true, nuevos === 1 ? 'Llegó 1 correo de un cliente.' : `Llegaron ${nuevos} correos de clientes.`);
  return nuevos;
}

/* ---------- Ciclo del cron ---------- */
async function ciclo() {
  const c = await conexion();
  if (!c) return { ok: false, motivo: 'Gmail no está conectado' };
  const out: Record<string, unknown> = {};
  try { out.recibidos = await traerRespuestas(c); }
  catch (e) { out.error = (e as Error).message; await db.from('google_conexion').update({ gmail_error: (e as Error).message.slice(0, 300) }).eq('id', 1); }
  const aj = await ajustesCorreo();
  if (aj.correo.envio_automatico === false) { out.enviados = 0; return out; }
  // Lo que se quedó más de 2 días sin enviar ya no se manda
  await db.from('correos').update({ estado: 'cancelado', error: 'Vencido: no se envió a tiempo' }).eq('estado', 'pendiente').lt('programado_para', new Date(Date.now() - 2 * 864e5).toISOString());
  const { data: pend } = await db.from('correos').select('id').eq('estado', 'pendiente').lte('programado_para', new Date().toISOString()).order('programado_para').limit(15);
  let enviados = 0;
  for (const p of pend || []) {
    if (enviados) await pausa(1500);
    const r = await enviarFila(c, p.id);
    if (r.ok) enviados++;
  }
  out.enviados = enviados;
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  await cargarClaves();
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }

  const dado = req.headers.get('x-cron-secret');
  if (dado && dado === (await db.rpc('cron_secreto')).data) {
    if (!K.id || !K.secreto) return json(req, 200, { ok: false, motivo: 'Faltan las claves de Google' });
    try { return json(req, 200, await ciclo()); }
    catch (e) { await log('ciclo', false, (e as Error).message); return json(req, 200, { ok: false, error: (e as Error).message }); }
  }

  // Panel
  const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: p1 }, { data: p2 }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'mensajes' }), comoUsuario.rpc('puede', { modulo: 'clientes' })]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (!p1 && !p2) return json(req, 403, { error: 'Sin permiso' });
  if (!K.id || !K.secreto) return json(req, 200, { codigo: 'no_conectado', error: 'Gmail no está conectado (Ajustes → Google).' });
  try {
    const c = await conexion();
    if (!c) return json(req, 200, { codigo: 'no_conectado', error: 'Gmail no está conectado. Conéctalo en Ajustes → Google y deja marcados los permisos de Gmail.' });

    if (b.tipo === 'enviar') {
      const para = String(b.para || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      const cc = String(b.cc || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (!para.length || para.concat(cc).some((x) => !EMAIL.test(x))) return json(req, 200, { error: 'Revisa el correo del destinatario.' });
      if (para.length + cc.length > 10) return json(req, 200, { error: 'Máximo 10 destinatarios.' });
      const asunto = String(b.asunto || '').trim().slice(0, 200);
      const cuerpo = String(b.texto || '').trim().slice(0, 20000);
      if (!asunto || !cuerpo) return json(req, 200, { error: 'Escribe el asunto y el mensaje.' });
      // Adjuntos: solo documentos del CRM que no sean sensibles (identificaciones, SSN) y con permiso de «documentos»
      const pedidos = (Array.isArray(b.adjuntos) ? b.adjuntos : []).slice(0, 10).filter((a: any) => typeof a?.path === 'string').map((a: any) => String(a.path));
      let adjuntos: Record<string, string>[] = [];
      if (pedidos.length) {
        const { data: pDocs } = await comoUsuario.rpc('puede', { modulo: 'documentos' });
        if (!pDocs) return json(req, 200, { error: 'No tienes permiso para enviar documentos.' });
        let qd = db.from('documentos').select('nombre,path,tipo,sensible').in('path', pedidos);
        if (b.cliente_id) qd = qd.eq('cliente_id', b.cliente_id);
        const { data: ds } = await qd;
        if ((ds || []).some((d) => d.sensible)) return json(req, 200, { error: 'Los documentos sensibles no se pueden enviar por correo.' });
        adjuntos = (ds || []).map((d) => ({ bucket: 'documentos', path: d.path, nombre: String(d.nombre || 'archivo').slice(0, 150), tipo: String(d.tipo || '') }));
      }
      const aj = await ajustesCorreo();
      let v: Record<string, string> = { empresa: 'AVA Multiservices', link_portal: aj.negocio.link_portal || SITIO + '/portal/', link_citas: SITIO + '/citas/', link_resena: aj.negocio.link_resena || '' };
      if (b.cliente_id) {
        const { data: cl } = await db.from('clientes').select('nombre').eq('id', b.cliente_id).maybeSingle();
        v = { ...v, nombre: String(cl?.nombre || '').split(' ')[0] };
      }
      // Sin cliente ligado, {nombre} queda vacío («Hola {nombre},» → «Hola,»)
      v.nombre = v.nombre || '';
      const limpio = (t: string) => t.replace(/ +([,.!?])/g, '$1').replace(/ {2,}/g, ' ');
      const texto = limpio(variables(cuerpo, v)), asuntoF = limpio(variables(asunto, v)).replace(/^[,\s]+|[,\s]+$/g, '');
      const boton = b.boton && /^https:\/\//.test(String(b.boton.url || '')) ? { texto: String(b.boton.texto || 'Abrir').slice(0, 60), url: String(b.boton.url).slice(0, 500) } : null;
      const ins = await db.from('correos').insert({ cliente_id: b.cliente_id || null, oportunidad_id: b.oportunidad_id || null, direccion: 'saliente', para: para.join(', '), cc: cc.join(', ') || null,
        asunto: asuntoF, texto: texto + (boton && !texto.includes(boton.url) ? '\n\n' + boton.texto + ': ' + boton.url : ''), html: plantillaHtml(texto, String(aj.correo.firma || 'AVA Multiservices'), boton, String(b.clase || 'manual')),
        tipo: String(b.clase || 'manual').slice(0, 30), enviado_por: u.user.id, responde_a: b.responde_a || null, adjuntos, estado: 'pendiente' }).select('id').single();
      if (ins.error) return json(req, 200, { error: 'No se pudo guardar el correo.' });
      const r = await enviarFila(c, ins.data.id);
      if (r.ok && b.responde_a) await db.from('correos').update({ leido: true }).eq('thread_id', (await db.from('correos').select('thread_id').eq('id', b.responde_a).maybeSingle()).data?.thread_id || '-');
      return json(req, 200, r.ok ? { ok: true, id: ins.data.id } : { error: r.error, id: ins.data.id });
    }
    if (b.tipo === 'reintentar') {
      await db.from('correos').update({ estado: 'pendiente', intentos: 0, error: null }).eq('id', String(b.id || '')).in('estado', ['error', 'pendiente']);
      const r = await enviarFila(c, String(b.id || ''));
      return json(req, 200, r.ok ? { ok: true } : { error: r.error });
    }
    if (b.tipo === 'adjunto') {
      const { data: m } = await db.from('correos').select('gmail_id,adjuntos').eq('id', String(b.id || '')).maybeSingle();
      const a = (m?.adjuntos || [])[Number(b.indice) || 0];
      if (!m?.gmail_id || !a?.gmail) return json(req, 200, { error: 'Adjunto no encontrado' });
      if ((a.tam || 0) > 15 * 1024 * 1024) return json(req, 200, { error: 'El archivo es muy grande; ábrelo en Gmail.' });
      const r = await g(c, 'GET', `/messages/${m.gmail_id}/attachments/${a.gmail}`);
      return json(req, 200, { nombre: a.nombre, tipo: a.tipo, data: String(r.data || '').replace(/-/g, '+').replace(/_/g, '/') });
    }
    if (b.tipo === 'sincronizar') return json(req, 200, await ciclo());
    return json(req, 200, { error: 'Acción no válida' });
  } catch (e) {
    return json(req, 200, { error: (e as Error).message });
  }
});
