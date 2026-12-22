// Asistente con IA (Groq) para la Bandeja: lee la conversación y guarda el servicio que busca,
// qué tan interesado está, sus datos de contacto y una respuesta sugerida. Nunca envía nada solo.
// Antes de analizar, convierte a texto las notas de voz que llegaron (Whisper en Groq).
// - Desde el webhook de Meta (cabecera x-cron-secret) cuando llega un mensaje.
// - Desde el panel (permiso «mensajes»): { conversacion_id } para analizar de nuevo u otra sugerencia.
// - Clientes que ya tienen trámites (el bot no conversa con ellos): si piden un servicio nuevo o pasan un referido,
//   crea la oportunidad en Ventas Crédito o Ventas Servicios, una tarea, te avisa por WhatsApp y le contesta al cliente con un acuse corto.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
// Si Groq retira un modelo se prueba el siguiente
const MODELOS = [Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant'];
const SERVICIOS = ['taxes', 'credito', 'llc', 'inmigracion', 'notaria', 'contabilidad', 'plan_irs', 'franchise_tax', 'otro'];
const TEMPERATURAS = ['caliente', 'tibio', 'frio'];

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin'
  };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

const SISTEMA = `Eres el asistente interno de AVA Multiservices, una oficina hispana en Dallas, Texas, que atiende en persona y en línea en todo EE. UU. La dueña es Ana Vargas.
Servicios: documentos migratorios (prepara y revisa formularios de USCIS; no es abogada ni da asesoría legal), taxes (personales, familiares, self-employed y 1099, ITIN, envío electrónico), formación de LLC en Texas (Certificate of Formation, EIN, Operating Agreement), notaría pública (poderes, affidavits, permisos de viaje), reparación de crédito (análisis de reportes, disputas de errores ante los burós, plan de crédito; los resultados varían), contabilidad mensual, planes de pago con el IRS y Franchise Tax de Texas.
AVA NO hace apelaciones de ningún tipo (de asilo, de corte, BIA o USCIS), ni aplicaciones de asilo nuevas, ni TPS, ni representación ante el IRS: si lo piden, la sugerencia dice con amabilidad que eso no lo hacemos, y "pide_servicio" va en null.
Contacto: WhatsApp (786) 816-2430. Citas en línea: avamultiservices.com/citas.

Analiza la conversación y responde SOLO con un objeto JSON con estas claves:
- "servicio": uno de ${JSON.stringify(SERVICIOS)} según lo que busca, o null si no está claro.
- "idioma": "es" o "en", el idioma en que escribe el cliente.
- "temperatura": "caliente" si quiere el servicio pronto (pide precio, cita, requisitos o manda documentos), "tibio" si solo pide información, "frio" si es un saludo sin interés claro, spam o dice que no le interesa.
- "motivo": frase corta (máx. 12 palabras) que explique la temperatura.
- "resumen": 1 o 2 frases con lo que necesita el cliente.
- "nombre": su nombre si lo dijo, o null.
- "telefono": su teléfono si lo escribió, o null.
- "email": su correo si lo escribió, o null.
- "sugerencia": la respuesta que AVA le enviaría ahora mismo.
- "pide_servicio": SOLO si ya es cliente y en sus ÚLTIMOS mensajes pide claramente un servicio que NO tiene ya con AVA (ver SERVICIOS QUE YA TIENE): uno de ${JSON.stringify(SERVICIOS)}. Si solo pregunta por su trámite actual, saluda, agradece o no pide nada nuevo: null.
- "referido": SOLO si en sus ÚLTIMOS mensajes recomienda a OTRA persona (familiar, amigo, conocido) que necesita un servicio de AVA o pasa sus datos: {"nombre": su nombre o null, "telefono": su teléfono si lo escribió o null, "servicio": uno de ${JSON.stringify(SERVICIOS)} o null}. Si no, null. Nunca pongas aquí los datos del propio cliente.
- "memoria": lo que conviene recordar de esta persona para la próxima vez, en viñetas cortas («- …»), máximo 6. Parte de LO QUE YA RECORDÁBAMOS y actualízalo con lo nuevo (lo viejo que siga siendo cierto se queda; lo que cambió se corrige). Incluye: qué servicio busca o ya hizo, su situación, dudas o preocupaciones, preferencias (idioma, horario, cómo contactarlo) y lo que se le prometió. NUNCA pongas números de SSN, ITIN, tarjetas, cuentas, contraseñas ni montos de deudas personales.

Reglas para "sugerencia":
- En el idioma del cliente, corta (máximo 4 frases), cálida y profesional, estilo WhatsApp.
- Estilo AVA en español: sin signos de apertura (nunca ¡ ni ¿, solo el signo final), saludo «Hola {su nombre}!» si sabes el nombre, y cierre como «Siempre a tu orden 🙏🏻» o «Estoy pendiente 🙏🏻».
- Responde a lo último que preguntó el cliente y propone un siguiente paso concreto (agendar cita, enviar documentos o llamar).
- NO inventes precios, plazos ni requisitos. Si pregunta el precio, explica que depende de su caso y ofrece revisarlo o agendar una cita.
- Los documentos (reporte de crédito, identificación, W-2, etc.) se envían por WhatsApp como foto o PDF; nunca le pidas que los traiga en persona.
- NO des asesoría legal ni garantices resultados.
- No firmes con ningún nombre.`;

// Antes de enviar a la IA se ocultan números sensibles (SSN, ITIN, tarjetas, cuentas)
function ocultar(t: string) {
  return t
    .replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, (m) => (m.replace(/\D/g, '').length === 9 ? '[número oculto]' : m))
    .replace(/\b(?:\d[ -]?){12,19}\b/g, '[número oculto]');
}

// Notas de voz → texto. Se guarda en el adjunto (transcripcion) para mostrarla en el chat.
const WHISPER = ['whisper-large-v3-turbo', 'whisper-large-v3'];
async function transcribir(db: SupabaseClient, convId: string, clave: string) {
  const { data: ms } = await db.from('mensajes_chat').select('id,adjuntos').eq('conversacion_id', convId).eq('direccion', 'entrante')
    .order('created_at', { ascending: false }).limit(20);
  for (const m of ms || []) {
    const adj = (m.adjuntos || []) as Record<string, any>[];
    let cambio = false;
    for (const a of adj) {
      if (!/^audio\//.test(a.tipo || '') || typeof a.transcripcion === 'string' || a.transcripcion_error) continue;
      if ((a.tam || 0) > 24 * 1024 * 1024) { a.transcripcion_error = 'El audio es muy largo para transcribirlo.'; cambio = true; continue; }
      const { data: blob, error } = await db.storage.from('chat').download(a.path);
      if (error || !blob) { a.transcripcion_error = 'No se encontró el audio.'; cambio = true; continue; }
      let hecho = false, detalle = '';
      for (const modelo of WHISPER) {
        const fd = new FormData();
        const tipo = String(a.tipo || 'audio/ogg').split(';')[0].trim();
        const ext = ({ 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/flac': 'flac', 'audio/amr': 'ogg' } as Record<string, string>)[tipo] || 'ogg';
        const base = String(a.nombre || 'nota-de-voz').replace(/\.[a-z0-9]{2,4}$/i, '');
        fd.append('file', new File([blob], base + '.' + ext, { type: tipo }));
        fd.append('model', modelo); fd.append('response_format', 'json'); fd.append('temperature', '0');
        const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + clave }, body: fd });
        if (r.status === 429) { // límite gratuito: se reintenta en el próximo mensaje
          if (cambio) await db.from('mensajes_chat').update({ adjuntos: adj }).eq('id', m.id);
          await db.from('integraciones_eventos').insert({ fuente: 'bot', tipo: 'transcribir', ok: false, detalle: 'Notas de voz: la IA gratuita llegó a su límite; se reintenta con el próximo mensaje.' });
          return;
        }
        if (r.ok) { const j = await r.json().catch(() => ({})); a.transcripcion = String(j.text || '').trim(); hecho = true; break; }
        detalle = r.status + ' ' + String((await r.json().catch(() => ({}))).error?.message || '').slice(0, 160);
        if (r.status !== 400 && r.status !== 404) break;
      }
      if (!hecho) { a.transcripcion_error = 'No se pudo transcribir.'; await db.from('integraciones_eventos').insert({ fuente: 'bot', tipo: 'transcribir', ok: false, detalle: 'Nota de voz: ' + detalle }); }
      cambio = true;
    }
    if (cambio) await db.from('mensajes_chat').update({ adjuntos: adj }).eq('id', m.id);
  }
}

function texto(v: unknown, max: number) {
  return typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, max) : null;
}

async function analizar(db: SupabaseClient, convId: string, clave: string) {
  const { data: c } = await db.from('conversaciones').select('id,canal,contacto,nombre,etapa,servicio,cliente_id,memoria,asignado_a,no_molestar,detectado').eq('id', convId).maybeSingle();
  if (!c) throw new Error('Conversación no encontrada');
  const { data: ms } = await db.from('mensajes_chat').select('direccion,texto,created_at,adjuntos').eq('conversacion_id', convId).order('created_at', { ascending: false }).limit(20);
  const lista = (ms || []).reverse();
  if (!lista.some((m) => m.direccion === 'entrante')) return null;
  const canal = ({ whatsapp: 'WhatsApp', messenger: 'Facebook Messenger', instagram: 'Instagram' } as Record<string, string>)[c.canal] || c.canal;
  const voz = (m: Record<string, any>) => ((m.adjuntos || []) as Record<string, any>[]).filter((a) => a.transcripcion).map((a) => ' (nota de voz: «' + a.transcripcion + '»)').join('');
  const charla = lista.map((m) => (m.direccion === 'entrante' ? 'Cliente: ' : 'AVA: ') + ocultar(String(m.texto || '') + voz(m)).slice(0, 2400)).join('\n');
  const tiene = await serviciosDe(db, c);
  const contexto = `Canal: ${canal}. Nombre en el chat: ${c.nombre || 'desconocido'}. ${c.cliente_id ? 'Ya es cliente de AVA.' : 'Todavía no es cliente.'}\nSERVICIOS QUE YA TIENE CON AVA: ${tiene.length ? tiene.join(', ') : 'ninguno'}.\n\nLO QUE YA RECORDÁBAMOS DE ESTA PERSONA:\n${c.memoria ? ocultar(String(c.memoria)) : '(nada todavía)'}\n\nConversación (la más reciente al final):\n${charla}`;

  let j: Record<string, any> | null = null;
  let ultimoError = '';
  for (const modelo of MODELOS) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo, temperature: 0.3, max_tokens: 1200, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SISTEMA }, { role: 'user', content: contexto }] })
    });
    const res = await r.json().catch(() => ({}));
    if (r.status === 429) throw new Error('La IA gratuita llegó a su límite por ahora. Intenta de nuevo en unos minutos.');
    if (r.status === 401) throw new Error('La clave de Groq no es válida.');
    if (!r.ok) { ultimoError = res.error?.message || 'Error de la IA'; if (r.status === 400 || r.status === 404) continue; throw new Error(ultimoError); }
    try { j = JSON.parse(res.choices?.[0]?.message?.content || '{}'); break; } catch (_) { ultimoError = 'Respuesta no válida de la IA'; }
  }
  if (!j) throw new Error(ultimoError || 'La IA no respondió');

  const ia = {
    servicio: SERVICIOS.includes(j.servicio) ? j.servicio : null,
    idioma: j.idioma === 'en' ? 'en' : 'es',
    temperatura: TEMPERATURAS.includes(j.temperatura) ? j.temperatura : 'tibio',
    motivo: texto(j.motivo, 140),
    resumen: texto(j.resumen, 400),
    nombre: texto(j.nombre, 120),
    telefono: texto(j.telefono, 40),
    email: texto(j.email, 200) && /@/.test(j.email) ? texto(j.email, 200) : null,
    sugerencia: texto(j.sugerencia, 1200),
    at: new Date().toISOString()
  };
  const cambios: Record<string, unknown> = { ia, temperatura: ia.temperatura, ia_at: ia.at };
  const memoria = ocultar(texto(Array.isArray(j.memoria) ? j.memoria.map((x: unknown) => '- ' + String(x).replace(/^[-•]\s*/, '')).join('\n') : j.memoria, 1500) || '');
  if (memoria) { cambios.memoria = memoria; cambios.memoria_at = ia.at; }
  if (!c.servicio && ia.servicio && ia.servicio !== 'otro') cambios.servicio = ia.servicio;
  await db.from('conversaciones').update(cambios).eq('id', convId);
  return { ia, c, j, tiene, lista };
}

/* ---------- Clientes que piden un servicio nuevo o pasan un referido ---------- */
const NOMBRES: Record<string, string> = { taxes: 'Taxes', credito: 'Reparación de crédito', llc: 'Formación de LLC', inmigracion: 'Documentos migratorios', notaria: 'Notaría', contabilidad: 'Contabilidad', plan_irs: 'Plan de pago con el IRS', franchise_tax: 'Franchise Tax de Texas', otro: 'Otro servicio' };
const NOMBRES_EN: Record<string, string> = { taxes: 'taxes', credito: 'credit repair', llc: 'LLC formation', inmigracion: 'immigration paperwork', notaria: 'notary', contabilidad: 'bookkeeping', plan_irs: 'IRS payment plan', franchise_tax: 'Texas Franchise Tax', otro: 'service' };
const digitos = (t: unknown) => String(t || '').replace(/\D/g, '');
// Servicios que ya tiene: casos que no se cancelaron y oportunidades abiertas o ganadas
async function serviciosDe(db: SupabaseClient, c: Record<string, any>) {
  const tel = /^\d{7,15}$/.test(c.contacto || '') ? c.contacto.slice(-10) : null;
  const [cs, ops] = await Promise.all([
    c.cliente_id ? db.from('casos').select('servicio').eq('cliente_id', c.cliente_id).neq('estado', 'cancelado') : Promise.resolve({ data: [] }),
    db.from('oportunidades').select('servicio,pipeline').neq('estado', 'perdida').or([c.cliente_id ? 'cliente_id.eq.' + c.cliente_id : '', 'conversacion_id.eq.' + c.id, tel ? 'telefono.ilike.*' + tel : ''].filter(Boolean).join(','))
  ]);
  const s = new Set<string>();
  (cs.data || []).forEach((x: Record<string, any>) => x.servicio && s.add(x.servicio));
  (ops.data || []).forEach((x: Record<string, any>) => { if (x.pipeline === 'credito') s.add('credito'); else if (x.servicio) s.add(x.servicio); });
  return [...s];
}
async function detectar(db: SupabaseClient, r: { ia: Record<string, any>; c: Record<string, any>; j: Record<string, any>; tiene: string[]; lista: Record<string, any>[] }) {
  const { ia, c, j, tiene, lista } = r;
  // Solo cuando el último mensaje es del cliente y es reciente (no al volver a analizar un chat viejo)
  const ult = lista[lista.length - 1];
  if (!ult || ult.direccion !== 'entrante' || Date.now() - new Date(ult.created_at).getTime() > 15 * 60e3) return;
  const previo = (c.detectado || {}) as Record<string, any>;
  // Lo que ya se detectó en este chat no se vuelve a registrar (se reclama en la base para que dos mensajes seguidos no lo dupliquen)
  const vistos: string[] = Array.isArray(previo.vistos) ? previo.vistos : [];
  const reclamar = async (clave: string) => !vistos.includes(clave) && !!(await db.rpc('detectado_reclamar', { p_conv: c.id, p_clave: clave })).data;
  let quien = c.nombre || c.contacto, cliNombre = '';
  if (c.cliente_id) {
    const { data: cli } = await db.from('clientes').select('nombre,apellidos').eq('id', c.cliente_id).maybeSingle();
    if (cli) cliNombre = [cli.nombre, cli.apellidos].filter(Boolean).join(' '), quien = cliNombre || quien;
  }
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  let asignado = c.asignado_a;
  if (!asignado) { const { data: d } = await db.from('admins').select('user_id').eq('rol', 'admin').eq('activo', true).order('created_at').limit(1).maybeSingle(); asignado = d?.user_id || null; }
  const en = ia.idioma === 'en';
  const primer = String(cliNombre || (/^\+?\d[\d\s-]+$/.test(c.nombre || '') ? '' : c.nombre || '')).split(' ')[0];
  const hechos: { tipo: string; aviso: string; acuse: string; det: Record<string, unknown> }[] = [];

  // 1) Cliente que pide un servicio que todavía no tiene
  const recientes = lista.filter((m: Record<string, any>) => m.direccion === 'entrante').slice(-3)
    .map((m: Record<string, any>) => String(m.texto || '').replace(/^\[(nota de voz|foto|archivo|mensaje)\]$/i, '') + ' ' + ((m.adjuntos || []) as Record<string, any>[]).map((a) => a.transcripcion || '').join(' ')).join(' ');
  const PALABRAS: Record<string, RegExp> = { taxes: /tax|impuesto|declaraci|w-?2|1099|itin|irs/i, credito: /cr[eé]dit|score|puntaje|colecci|bur[oó]|smartcredit/i, llc: /\bllc\b|compa[nñ][ií]a|empresa|negocio|\bein\b|corporaci/i,
    inmigracion: /migra|asilo|permiso de trabajo|residencia|green ?card|ciudadan|uscis|corte|moci[oó]n|sede|petici[oó]n|direcci[oó]n/i, notaria: /notar|poder|apostill|firma|carta/i, contabilidad: /contab|bookkeep|libros|p&l/i,
    plan_irs: /irs|plan de pago/i, franchise_tax: /franchise/i, otro: /traduc|funding|financiamiento/i };
  const dicho = (k: string) => !!PALABRAS[k]?.test(recientes);
  const noHacemos = /apela|appeal|\btps\b|asilo (nuevo|por primera)|representaci[oó]n.{0,30}irs/i.test(recientes);
  const pide = !noHacemos && SERVICIOS.includes(j.pide_servicio) && dicho(String(j.pide_servicio)) ? String(j.pide_servicio) : null;
  if (c.cliente_id && pide && !tiene.includes(pide) && !vistos.includes('srv:' + pide) && await reclamar('srv:' + pide)) {
    const { data: op } = await db.from('oportunidades').insert({ pipeline: pide === 'credito' ? 'venta' : 'servicios', etapa: 'conversando', nombre: (cliNombre || c.nombre || '').slice(0, 160) || null, telefono: /^\d{7,15}$/.test(c.contacto) ? c.contacto : null,
      cliente_id: c.cliente_id, conversacion_id: c.id, servicio: pide, origen: 'whatsapp', asignado_a: asignado,
      notas: ('Cliente existente que pidió ' + NOMBRES[pide] + ' por WhatsApp (detectado por la IA).' + (ia.resumen ? '\n' + ia.resumen : '')).slice(0, 4000) }).select('id').single();
    await db.from('tareas').insert({ titulo: ('Cliente ' + quien + ' pide ' + NOMBRES[pide]).slice(0, 200), detalle: ('Lo pidió por WhatsApp. ' + (ia.resumen || '') + ' Ya quedó en Pipelines («En conversación»).').slice(0, 2000),
      fecha: hoy, asignada_a: asignado, cliente_id: c.cliente_id, enlace: 'bandeja/chats' });
    hechos.push({ tipo: 'servicio', det: { tipo: 'servicio', servicio: pide, oportunidad_id: op?.id || null },
      aviso: `🆕 ${quien} (ya es cliente) pide ${NOMBRES[pide]} por WhatsApp.${ia.resumen ? ' ' + ia.resumen : ''} Quedó en Pipelines y en tus tareas.`,
      acuse: en ? `Thank you${primer ? ', ' + primer : ''}! 🙌 I've passed your ${NOMBRES_EN[pide]} request to Ana; we'll write to you very soon.`
        : `Gracias${primer ? ', ' + primer : ''}! 🙌 Ya le pasé a Ana tu solicitud de ${NOMBRES[pide].toLowerCase()}; te escribimos muy pronto 🙏🏻` });
  }

  // 2) Referido: otra persona que necesita un servicio
  const ref = j.referido && typeof j.referido === 'object' ? j.referido as Record<string, any> : null;
  const refNombre = ref ? texto(ref.nombre, 120) : null;
  let refTel = ref ? digitos(ref.telefono) : '';
  if (refTel.length === 11 && refTel[0] === '1') refTel = refTel.slice(1);
  if (refTel.length < 10 || refTel.length > 15 || refTel.slice(-10) === digitos(c.contacto).slice(-10)) refTel = '';
  const refServ = ref && SERVICIOS.includes(ref.servicio) ? String(ref.servicio) : null;
  const refClave = 'ref:' + (refTel ? refTel.slice(-10) : String(refNombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim());
  const mismo = vistos.includes(refClave);
  if (ref && (refNombre || refTel) && !mismo && await reclamar(refClave)) {
    let ya = false;
    if (refTel) {
      const [o, k] = await Promise.all([
        db.from('oportunidades').select('id').ilike('telefono', '%' + refTel.slice(-10)).limit(1),
        db.from('clientes').select('id').ilike('tel_digitos', '%' + refTel.slice(-10)).limit(1)
      ]);
      ya = !!(o.data?.length || k.data?.length);
    }
    const etiqueta = refNombre || refTel;
    let opId: string | null = null;
    if (!ya) {
      const { data: op } = await db.from('oportunidades').insert({ pipeline: refServ === 'credito' ? 'venta' : 'servicios', etapa: 'lead', nombre: (refNombre || 'Referido de ' + quien).slice(0, 160), telefono: refTel || null,
        servicio: refServ, origen: 'referido', asignado_a: asignado,
        notas: ('Referido por ' + quien + ' por WhatsApp (detectado por la IA).' + (refTel ? '' : ' No dejó el número: pídeselo a ' + quien + '.') + (ia.resumen ? '\n' + ia.resumen : '')).slice(0, 4000) }).select('id').single();
      opId = op?.id || null;
    }
    await db.from('tareas').insert({ titulo: ('Contactar a ' + etiqueta + ' (referido de ' + quien + ')').slice(0, 200),
      detalle: ((ya ? 'Ese número ya estaba en el CRM. ' : 'Quedó como Lead nuevo en Pipelines. ') + (refServ ? 'Le interesa: ' + NOMBRES[refServ] + '. ' : '') + (refTel ? '' : 'No dejó el número: pídeselo a ' + quien + '. ') + 'Si se vuelve cliente, anota en su ficha «¿Quién lo refirió?».').slice(0, 2000),
      fecha: hoy, asignada_a: asignado, cliente_id: c.cliente_id || null, enlace: 'bandeja/chats' });
    hechos.push({ tipo: 'referido', det: { tipo: 'referido', nombre: refNombre, telefono: refTel || null, servicio: refServ, oportunidad_id: opId },
      aviso: `🤝 ${quien} refirió a ${etiqueta}${refTel && refNombre ? ' (' + refTel + ')' : ''}${refServ ? ' para ' + NOMBRES[refServ] : ''}.${ya ? ' Ese número ya estaba en el CRM.' : ' Quedó como Lead nuevo en Pipelines.'}${refTel ? '' : ' No dejó el número.'}`,
      acuse: en ? `Thank you so much for recommending us${refNombre ? ' to ' + refNombre : ''}! 🙌 I've passed it on to Ana so we can reach out.`
        : `Muchas gracias por recomendarnos${refNombre ? ' con ' + refNombre : ''}! 🙌 Ya se lo pasé a Ana para que le contactemos 🙏🏻` });
  }
  if (!hechos.length) return;
  const at = new Date().toISOString();
  const { data: ahora } = await db.from('conversaciones').select('detectado').eq('id', c.id).maybeSingle();
  await db.from('conversaciones').update({ detectado: { ...hechos[hechos.length - 1].det, at, vistos: (ahora?.detectado?.vistos || []).slice(-40) } }).eq('id', c.id);
  await db.from('integraciones_eventos').insert({ fuente: 'bot', tipo: 'detectado', ok: true, detalle: hechos.map((h) => h.aviso).join(' | ').slice(0, 1000) });

  const { data: aj } = await db.from('ajustes').select('clave,valor').in('clave', ['bot', 'asistente']);
  const cfg = Object.fromEntries((aj || []).map((x) => [x.clave, x.valor || {}])) as Record<string, Record<string, any>>;
  const { data: k } = await db.rpc('claves_integracion');
  const v = (k || {}) as Record<string, string>;
  let url = (Deno.env.get('WAHA_URL') || v.WAHA_URL || '').replace(/\/+$/, '');
  if (url && !/^https?:\/\//.test(url)) url = 'https://' + url;
  const key = Deno.env.get('WAHA_API_KEY') || v.WAHA_API_KEY || '', session = Deno.env.get('WAHA_SESSION') || v.WAHA_SESSION || 'default';
  if (!url || !key) return;
  const waha = (path: string, body: unknown) => fetch(url + path, { method: 'POST', headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });

  // Aviso a tu WhatsApp
  if (cfg.bot?.avisarme !== false) {
    let destino = digitos(cfg.asistente?.whatsapp);
    if (!destino) {
      const s = await fetch(url + '/api/sessions/' + session, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(15000) }).then((x) => x.json()).catch(() => ({}));
      destino = digitos(String(s?.me?.id || '').split('@')[0]);
    }
    if (destino) {
      if (destino.length === 10) destino = '1' + destino;
      await waha('/api/sendText', { session, chatId: destino + '@c.us', text: '🤖 *Asistente AVA*\n' + hechos.map((h) => h.aviso).join('\n\n') + '\nÁbrelo en Mensajes del CRM.' }).catch(() => null);
    }
  }

  // Acuse corto al cliente: solo por WhatsApp, si no pidió BAJA y nadie del equipo le está escribiendo ahora
  // (a quien no es cliente lo atiende el bot o el equipo en la conversación normal)
  if (!c.cliente_id || cfg.bot?.detectar_acuse === false || c.canal !== 'whatsapp' || c.no_molestar || !/^\d{7,15}$/.test(c.contacto)) return;
  const { count: equipo } = await db.from('mensajes_chat').select('id', { count: 'exact', head: true }).eq('conversacion_id', c.id).eq('direccion', 'saliente')
    .eq('automatico', false).eq('bot', false).gte('created_at', new Date(Date.now() - 3 * 3600e3).toISOString());
  if (equipo) return;
  const texto2 = hechos.map((h) => h.acuse).join('\n\n');
  const chatId = (c.contacto.length === 10 ? '1' + c.contacto : c.contacto) + '@c.us';
  const pausa = (ms: number) => new Promise((x) => setTimeout(x, ms));
  await pausa(4000 + Math.random() * 4000);
  await waha('/api/sendSeen', { session, chatId }).catch(() => null);
  await pausa(1000 + Math.random() * 1500);
  await waha('/api/startTyping', { session, chatId }).catch(() => null);
  await pausa(Math.min(8000, 1500 + texto2.length * 30));
  await waha('/api/stopTyping', { session, chatId }).catch(() => null);
  // Se guarda antes de enviar para que el eco de WhatsApp lo reconozca y no lo duplique
  const { data: fila } = await db.from('mensajes_chat').insert({ conversacion_id: c.id, direccion: 'saliente', texto: texto2, automatico: true, bot: true, estado: 'enviado' }).select('id').single();
  const res = await waha('/api/sendText', { session, chatId, text: texto2 }).catch(() => null);
  if (!res || !res.ok) { if (fila) await db.from('mensajes_chat').update({ estado: 'error' }).eq('id', fila.id); return; }
  const jj = await res.json().catch(() => ({}));
  const ext = jj.id?._serialized || jj.id || null;
  if (fila && ext) await db.from('mensajes_chat').update({ externo_id: String(ext) }).eq('id', fila.id).is('externo_id', null);
  await db.from('conversaciones').update({ ultimo_texto: texto2.slice(0, 200), ultimo_at: new Date().toISOString() }).eq('id', c.id);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }

  // Quién llama: el webhook (secreto del cron) o alguien del equipo con permiso «mensajes»
  const dado = req.headers.get('x-cron-secret');
  const interno = !!dado && dado === (await db.rpc('cron_secreto')).data;
  if (!interno) {
    const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
    const { data: u } = await comoUsuario.auth.getUser();
    if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
    const { data: ok } = await comoUsuario.rpc('puede', { modulo: 'mensajes' });
    if (!ok) return json(req, 403, { error: 'Sin permiso' });
  }

  const { data: k } = await db.rpc('claves_integracion');
  const clave = Deno.env.get('GROQ_API_KEY') || (k || {}).GROQ_API_KEY || '';
  if (!clave) return json(req, 400, { error: 'El asistente con IA todavía no está conectado.', codigo: 'no_conectado' });
  try {
    await transcribir(db, String(b.conversacion_id || ''), clave).catch(async (e) => { await db.from('integraciones_eventos').insert({ fuente: 'bot', tipo: 'transcribir', ok: false, detalle: 'Notas de voz: ' + (e as Error).message }); });
    const r = await analizar(db, String(b.conversacion_id || ''), clave);
    // Detección de servicios nuevos y referidos: solo con mensajes que acaban de llegar (webhook), en segundo plano
    if (r && interno) {
      const p = detectar(db, r).catch(async (e) => { await db.from('integraciones_eventos').insert({ fuente: 'bot', tipo: 'error', ok: false, detalle: ('Detectar: ' + (e as Error).message).slice(0, 1000) }); });
      // @ts-ignore EdgeRuntime existe en Supabase
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(p); else await p;
    }
    return json(req, 200, { ia: r ? r.ia : null });
  } catch (e) {
    return json(req, 400, { error: (e as Error).message });
  }
});
