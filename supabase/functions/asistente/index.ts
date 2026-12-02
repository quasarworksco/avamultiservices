// Asistente de AVA.
// - Cron (cabecera x-cron-secret): { tipo: 'diario' | 'semanal' | 'mensual' } arma el resumen del negocio y lo envía
//   por WhatsApp (WAHA) al chat del propio número de la oficina. Nunca escribe a clientes.
// - Panel (todo el equipo activo): { pregunta, historial? } responde sobre el negocio (pendientes, casos, citas, servicios…);
//   ventas y cobros solo a quien tiene permiso de Cobros, y los pendientes de otros solo a quien tiene permiso de Tareas.
//   { resumen: 'diario' | 'semanal' | 'mensual' } devuelve el texto del resumen.
// Memoria: «recuerda que …» se guarda para siempre (asistente_memoria) y «olvida …» lo borra; cada pregunta y respuesta
//   queda en asistente_chats para retomar la conversación. También usa lo que el bot aprendió del equipo (bot_conocimiento).
// Privacidad: a la IA solo le llegan cifras y nombres cortos (nombre + inicial). Nunca teléfonos, correos, direcciones ni SSN.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const MODELOS = [Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant'];
const ZONA = 'America/Chicago';
const MARCA = '🤖 *Asistente AVA*';

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin'
  };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

let K: Record<string, string> = {};
async function cargarClaves(db: SupabaseClient) {
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const g = (x: string) => Deno.env.get(x) || v[x] || '';
  let url = g('WAHA_URL').replace(/\/+$/, '');
  if (url && !/^https?:\/\//.test(url)) url = 'https://' + url;
  K = { WAHA_URL: url, WAHA_API_KEY: g('WAHA_API_KEY'), WAHA_SESSION: g('WAHA_SESSION') || 'default', GROQ_API_KEY: g('GROQ_API_KEY') };
}

/* ---------- Fechas (hora de Dallas) ---------- */
function hoyLocal() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return new Date(p + 'T12:00:00Z');
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const masDias = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = (d: Date) => `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
function rango(tipo: string) {
  const hoy = hoyLocal();
  if (tipo === 'semanal') return { desde: masDias(hoy, -7), hasta: masDias(hoy, -1), hoy };
  if (tipo === 'mensual') {
    const ini = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, 1, 12));
    const fin = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 0, 12));
    return { desde: ini, hasta: fin, hoy };
  }
  const ayer = masDias(hoy, -1);
  return { desde: ayer, hasta: ayer, hoy };
}

/* ---------- Resumen en texto ---------- */
const $ = (n: number) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
function cambio(a: number, b: number) {
  if (!b) return '';
  const p = Math.round(((a - b) / b) * 100);
  return p === 0 ? ' (igual que el periodo anterior)' : ` (${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% vs. periodo anterior)`;
}
function textoResumen(tipo: string, d: Record<string, any>, r: { desde: Date; hasta: Date; hoy: Date }) {
  const L: string[] = [];
  const v = d.ventas || {}, pc = d.por_cobrar || {}, t = d.tareas || {}, cs = d.casos || {};
  if (tipo === 'diario') {
    L.push(`${MARCA} · Buenos días ☀️`, `_Resumen del ${fechaLarga(r.hoy)}_`, '');
    L.push(`💵 *Ayer cobraste ${$(v.total)}*${v.pagos ? ` en ${v.pagos} pago${v.pagos > 1 ? 's' : ''}` : ''}`);
    L.push(`📈 En lo que va del mes: ${$(d.ventas_mes_actual)}`);
    L.push('', `📅 *Citas de hoy: ${(d.citas_hoy || []).length}*`);
    for (const c of (d.citas_hoy || []).slice(0, 8)) L.push(`   • ${c.hora} · ${c.cliente || 'Sin nombre'}${c.servicio ? ' · ' + c.servicio : ''}`);
    if (d.citas_proximas_7_dias) L.push(`   Próximos 7 días: ${d.citas_proximas_7_dias} más`);
  } else {
    const titulo = tipo === 'semanal' ? 'Resumen de la semana' : `Resumen de ${MESES[r.desde.getUTCMonth()]}`;
    L.push(`${MARCA} · ${titulo} 📊`, `_Del ${r.desde.getUTCDate()}/${r.desde.getUTCMonth() + 1} al ${r.hasta.getUTCDate()}/${r.hasta.getUTCMonth() + 1}_`, '');
    L.push(`💵 *Ventas: ${$(v.total)}*${cambio(v.total, d.ventas_periodo_anterior)}`);
    L.push(`   ${v.pagos || 0} pagos${Object.keys(v.por_metodo || {}).length ? ' · ' + Object.entries(v.por_metodo).map(([m, x]) => `${m} ${$(x as number)}`).join(' · ') : ''}`);
    for (const s of (d.ventas_por_servicio || []).slice(0, 5)) L.push(`   • ${s.servicio}: ${$(s.total)}`);
    L.push('', `👥 Clientes nuevos: ${d.clientes_nuevos || 0} · Casos nuevos: ${d.casos_nuevos || 0}`);
    L.push(`📥 Prospectos nuevos: ${d.prospectos_nuevos?.total || 0}`);
    L.push(`📅 Citas en el periodo: ${d.citas_periodo || 0}`);
  }
  L.push('', `🧾 *Por cobrar: ${$(pc.total)}* (${pc.facturas || 0} facturas)`);
  if (pc.vencidas) L.push(`   Vencidas: ${pc.vencidas} por ${$(pc.total_vencido)}`);
  for (const f of (d.facturas_vencidas || []).slice(0, tipo === 'diario' ? 5 : 8)) L.push(`   • #${f.numero} ${f.cliente} · ${$(f.monto)} · ${f.dias_vencida} días`);
  if ((d.facturas_por_revisar || []).length) {
    L.push('', `🔎 *Revisa si ya pagaron* (tienen pagos registrados después de la factura):`);
    for (const f of d.facturas_por_revisar.slice(0, 6)) L.push(`   • #${f.numero} ${f.cliente} · factura ${$(f.monto)} · pagó ${$(f.pagado_despues)}`);
  }
  if ((d.cobros_proximos_7_dias || []).length) L.push(`🗓️ Cuotas en los próximos 7 días: ${d.cobros_proximos_7_dias.length} por ${$(d.cobros_proximos_7_dias.reduce((a: number, x: any) => a + Number(x.monto || 0), 0))}`);
  L.push('', `✅ *Pendientes*`);
  L.push(`   Tareas: ${t.para_hoy || 0} para hoy · ${t.vencidas || 0} atrasadas`);
  for (const x of (d.tareas_urgentes || []).slice(0, 5)) L.push(`   • ${x}`);
  L.push(`   Casos activos: ${cs.activos || 0}${cs.sin_movimiento_7_dias ? ` · ${cs.sin_movimiento_7_dias} sin movimiento hace +7 días` : ''}`);
  if (d.contratos_sin_firmar) L.push(`   Contratos sin firmar: ${d.contratos_sin_firmar}`);
  L.push(`   Mensajes sin leer: ${d.mensajes_sin_leer || 0} · Prospectos calientes: ${d.prospectos_calientes || 0}`);
  L.push('', '_Pregúntame lo que necesites en el panel → Asistente._');
  return L.join('\n');
}

/* ---------- WhatsApp al número propio ---------- */
async function waha(path: string, method = 'GET', body?: unknown) {
  return fetch(K.WAHA_URL + path, { method, headers: { 'X-Api-Key': K.WAHA_API_KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
}
async function enviarAMi(db: SupabaseClient, texto: string) {
  if (!K.WAHA_URL || !K.WAHA_API_KEY) return { ok: false, error: 'WhatsApp (WAHA) no está configurado' };
  const { data: aj } = await db.from('ajustes').select('valor').eq('clave', 'asistente').maybeSingle();
  let destino = String(aj?.valor?.whatsapp || '').replace(/\D/g, '');
  if (!destino) {
    const s = await (await waha('/api/sessions/' + K.WAHA_SESSION)).json().catch(() => ({}));
    destino = String(s?.me?.id || '').split('@')[0].replace(/\D/g, '');
  }
  if (!destino) return { ok: false, error: 'No se pudo saber el número de la oficina (¿WhatsApp conectado?)' };
  if (destino.length === 10) destino = '1' + destino;
  const r = await waha('/api/sendText', 'POST', { session: K.WAHA_SESSION, chatId: destino + '@c.us', text: texto });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true } : { ok: false, error: j.message || 'WAHA respondió ' + r.status };
}

/* ---------- Preguntas con IA ---------- */
const SISTEMA = `Eres el asistente interno de AVA Multiservices (oficina hispana en Dallas, Texas; dueña: Ana Vargas).
Ayudas al equipo (Ana, Adriana, Andrea y Paul) con TODO lo del negocio: pendientes y tareas de cada persona, casos y en qué etapa van,
citas, clientes, prospectos, servicios, horario, y si te los doy, ventas y cobros. Usas SOLO los datos JSON que te doy.
Reglas:
- Solo hablas del negocio AVA. Si te preguntan algo que no tiene que ver con AVA (chistes, noticias, tareas personales, temas generales),
  responde amablemente que solo ayudas con el negocio y ofrece algo útil, por ejemplo los pendientes de hoy.
- Responde en español, breve y claro. Usa viñetas para listas y agrupa por persona cuando hables de pendientes.
- Si el dato no está en el JSON, dilo con honestidad y di en qué sección del panel buscarlo (Tareas, Casos, Agenda, Clientes, Cobros, Mensajes). Nunca inventes cifras, nombres ni fechas.
- Fechas en formato «lunes 1 de diciembre». «hoy» es el campo hoy del JSON.
- Si no hay datos de ventas o cobros en el JSON, es porque esta persona no tiene ese permiso: dilo así.
- Si una factura aparece en «facturas_por_revisar», advierte que puede estar ya pagada y hay que verificarla antes de cobrar. No redactes mensajes de cobro.
- No pidas ni muestres datos sensibles (SSN, teléfonos de clientes, correos, direcciones).
- «memoria_del_equipo» son cosas que el equipo te pidió recordar: tenlas en cuenta siempre y úsalas cuando vengan al caso.
- «conocimiento_del_bot» son respuestas que el equipo dio a clientes por WhatsApp y el bot aprendió: sirven para contestar preguntas sobre precios, requisitos o cómo se hace un trámite.`;
async function preguntar(pregunta: string, historial: { rol: string; texto: string }[], datos: unknown) {
  if (!K.GROQ_API_KEY) return 'La IA no está conectada (falta la clave de Groq en Ajustes).';
  const msgs = [
    { role: 'system', content: SISTEMA },
    { role: 'system', content: 'Datos del CRM (JSON):\n' + JSON.stringify(datos) },
    ...historial.slice(-8).map((h) => ({ role: h.rol === 'asistente' ? 'assistant' : 'user', content: String(h.texto || '').slice(0, 2000) })),
    { role: 'user', content: pregunta.slice(0, 1500) }
  ];
  for (const model of MODELOS) {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + K.GROQ_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: msgs, temperature: 0.2, max_tokens: 900 }), signal: AbortSignal.timeout(40000)
      });
      if (!r.ok) continue;
      const j = await r.json();
      const t = j.choices?.[0]?.message?.content;
      if (t) return String(t).trim();
    } catch (_) { /* siguiente modelo */ }
  }
  return 'No pude responder ahora mismo. Intenta de nuevo en un momento.';
}

/* ---------- Memoria ---------- */
const RECORDAR = /^\s*(?:por favor,?\s*)?(?:recuerda(?:te)?|acu[eé]rdate(?:\s+de)?|no\s+olvides|toma\s+nota|anota|apunta|guarda\s+esto)\b[\s,:]*(?:que\s+|de\s+que\s+)?/i;
const OLVIDAR = /^\s*(?:por favor,?\s*)?(?:olvida(?:te)?(?:\s+de)?|borra\s+de\s+tu\s+memoria|ya\s+no\s+recuerdes)\b[\s,:]*(?:que\s+|lo\s+de\s+|eso\s+de\s+(?:que\s+)?)?/i;
const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
async function memoria(db: SupabaseClient) {
  const [{ data: m }, { data: k }] = await Promise.all([
    db.from('asistente_memoria').select('texto,autor,created_at').order('created_at', { ascending: false }).limit(80),
    db.from('bot_conocimiento').select('pregunta,respuesta').eq('estado', 'activo').order('updated_at', { ascending: false }).limit(40)
  ]);
  return { memoria_del_equipo: (m || []).map((x) => x.texto + (x.autor ? ` (lo pidió ${x.autor})` : '')), conocimiento_del_bot: (k || []).map((x) => ({ p: x.pregunta, r: x.respuesta })) };
}

async function datosPara(db: SupabaseClient, tipo: string) {
  const r = rango(tipo);
  const { data, error } = await db.rpc('resumen_asistente', { p_desde: iso(r.desde), p_hasta: iso(r.hasta) });
  if (error) throw new Error(error.message);
  return { r, d: data as Record<string, any> };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  await cargarClaves(db);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch (_) { /* vacío */ }

  // Cron: resumen al WhatsApp propio
  const dado = req.headers.get('x-cron-secret');
  if (dado && dado === (await db.rpc('cron_secreto')).data) {
    const tipo = ['diario', 'semanal', 'mensual'].includes(body.tipo) ? body.tipo : 'diario';
    const { data: aj } = await db.from('ajustes').select('valor').eq('clave', 'asistente').maybeSingle();
    if (aj?.valor?.[tipo] === false && !body.prueba) return json(req, 200, { enviado: false, motivo: 'apagado' });
    const { r, d } = await datosPara(db, tipo);
    const texto = textoResumen(tipo, d, r);
    const e = await enviarAMi(db, texto);
    await db.from('integraciones_eventos').insert({ fuente: 'asistente', tipo: 'resumen_' + tipo, ok: e.ok, detalle: e.ok ? 'Resumen enviado al WhatsApp de la oficina' : e.error });
    return json(req, 200, { enviado: e.ok, error: e.error });
  }

  // Panel
  const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: cobros }, { data: tareas }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'cobros' }),
    comoUsuario.rpc('puede', { modulo: 'tareas' })]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  const { data: yo } = await db.from('admins').select('nombre,activo').eq('user_id', u.user.id).maybeSingle();
  if (!yo?.activo) return json(req, 403, { error: 'Sin permiso' });
  try {
    if (body.resumen) {
      if (!cobros) return json(req, 403, { error: 'Los resúmenes de ventas necesitan el permiso de Cobros.' });
      const tipo = ['diario', 'semanal', 'mensual'].includes(body.resumen) ? body.resumen : 'diario';
      const { r, d } = await datosPara(db, tipo);
      return json(req, 200, { texto: textoResumen(tipo, d, r) });
    }
    const pregunta = String(body.pregunta || '').trim();
    if (!pregunta) return json(req, 400, { error: 'Escribe una pregunta' });
    const charla = async (respuesta: string, extra: Record<string, unknown> = {}) => {
      await db.from('asistente_chats').insert([{ user_id: u.user!.id, rol: 'yo', texto: pregunta.slice(0, 4000) }, { user_id: u.user!.id, rol: 'asistente', texto: respuesta.slice(0, 8000) }]);
      return json(req, 200, { respuesta, ...extra });
    };
    // «Recuerda que…»: se guarda para siempre
    if (RECORDAR.test(pregunta)) {
      let nota = pregunta.replace(RECORDAR, '').trim().replace(/^[\s,.:;-]+/, '');
      nota = nota.charAt(0).toUpperCase() + nota.slice(1);
      if (nota.length < 3) return charla('¿Qué quieres que recuerde? Escríbelo así: «Recuerda que los sábados cerramos a las 2».');
      if (/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b|\b(?:\d[ -]?){12,19}\b/.test(nota)) return charla('Eso parece tener un número sensible (SSN, ITIN, tarjeta o cuenta). Por seguridad no lo guardo; escríbelo sin el número.');
      await db.from('asistente_memoria').insert({ texto: nota.slice(0, 600), creado_por: u.user.id, autor: yo.nombre });
      return charla('Listo, lo recordaré siempre: _' + nota.slice(0, 600) + '_\n\nPuedes ver o borrar lo que recuerdo en el botón «Lo que recuerdo».', { recordado: true });
    }
    // «Olvida…»: borra lo que coincida
    if (OLVIDAR.test(pregunta)) {
      const busca = normal(pregunta.replace(OLVIDAR, '')).split(/[^a-z0-9ñ]+/).filter((w) => w.length > 3);
      const { data: todas } = await db.from('asistente_memoria').select('id,texto,creado_por').order('created_at', { ascending: false }).limit(200);
      const { data: admin } = await comoUsuario.rpc('is_admin');
      const coinciden = (todas || []).filter((m) => busca.length && busca.every((w) => normal(m.texto).includes(w)));
      const puedo = coinciden.filter((m) => admin || m.creado_por === u.user!.id);
      if (!coinciden.length) return charla('No encontré nada parecido en lo que recuerdo. Revisa la lista en «Lo que recuerdo».');
      if (!puedo.length) return charla('Eso lo guardó otra persona del equipo; solo ella o un administrador lo pueden borrar.');
      await db.from('asistente_memoria').delete().in('id', puedo.map((m) => m.id));
      return charla('Listo, ya lo olvidé:\n' + puedo.map((m) => '• ' + m.texto).join('\n'), { recordado: true });
    }
    const { data: negocio } = await db.rpc('contexto_negocio');
    const ctx: Record<string, any> = { quien_pregunta: yo.nombre, ...(negocio || {}), ...(await memoria(db).catch(() => ({}))) };
    // Sin permiso de Tareas, cada quien ve solo sus propios pendientes
    if (!tareas && Array.isArray(ctx.equipo)) ctx.equipo = ctx.equipo.filter((m: any) => m.nombre === yo.nombre);
    if (cobros) {
      const [mes, mesPasado] = await Promise.all([
        (async () => { const h = hoyLocal(); const { data } = await db.rpc('resumen_asistente', { p_desde: iso(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), 1, 12))), p_hasta: iso(h) }); return data; })(),
        datosPara(db, 'mensual').then((x) => x.d)
      ]);
      ctx.cobros_este_mes = { ventas: mes?.ventas, ventas_por_servicio: mes?.ventas_por_servicio, por_cobrar: mes?.por_cobrar, facturas_vencidas: mes?.facturas_vencidas,
        facturas_por_revisar: mes?.facturas_por_revisar, cobros_proximos_7_dias: mes?.cobros_proximos_7_dias, mejores_pagos: mes?.mejores_pagos };
      ctx.cobros_mes_pasado = { ventas: mesPasado?.ventas, ventas_por_servicio: mesPasado?.ventas_por_servicio, periodo: mesPasado?.periodo };
    }
    let historial = Array.isArray(body.historial) ? body.historial : null;
    if (!historial) {   // sin historial del navegador: se retoma lo último que habló con el asistente
      const { data: h } = await db.from('asistente_chats').select('rol,texto').eq('user_id', u.user.id).order('id', { ascending: false }).limit(8);
      historial = (h || []).reverse();
    }
    const respuesta = await preguntar(pregunta, historial, ctx);
    return charla(respuesta);
  } catch (e) {
    return json(req, 500, { error: 'No se pudo leer el CRM: ' + (e as Error).message });
  }
});
