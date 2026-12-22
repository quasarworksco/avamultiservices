// Bot de WhatsApp de AVA (IA de Groq + WAHA).
// Contesta SOLO a contactos nuevos y prospectos (nunca a clientes con trámites, ni a chats que está atendiendo una persona):
//   primero averigua el nombre y el servicio (pone la etiqueta y la tarjeta pasa al pipeline que toca).
//   Crédito: explica, manda el enlace de SmartCredit y agenda la llamada. Demás servicios: confirma el servicio y toma los datos (nunca pide requisitos),
//   y una persona confirma el precio (sin ofrecer cita, salvo que se active en ese chat o el cliente la pida).
//   Los textos por servicio se editan en Pipelines → Mensajes y reglas (ajustes.bot.servicios).
//   Resuelve dudas generales, pide el nombre, ofrece horarios libres y agenda la cita,
//   registra a la persona en Clientes y mueve su etapa (chat y Pipelines). Si pide una persona, manda documentos,
//   reclama o pregunta algo que no sabe, se calla en ese chat y te avisa (tarea + WhatsApp a tu número).
// - Desde el webhook de WAHA (cabecera x-cron-secret): { tipo: 'mensaje', conversacion_id, mensaje_id }.
//   No contesta al instante: programa su turno como lo haría una persona (la primera vez 30 s–1 min, después 20–45 s,
//   con la conversación activa 8–20 s, fuera de horario 1–2,5 min) y si la persona sigue escribiendo, espera a que termine y contesta una sola vez.
// - Cron cada minuto { tipo: 'turnos' }: contesta los chats cuyo turno ya llegó.
// - Desde el panel (permiso «mensajes»): { tipo: 'probar', mensajes: [{ de: 'cliente'|'bot', texto }] } simula la respuesta sin enviar nada.
// - Memoria: usa lo que se recuerda de cada persona (conversaciones.memoria, lo escribe ia-mensajes) y lo que aprendió del equipo
//   (bot_conocimiento). Cuando pasa un chat a una persona, guarda la pregunta; lo que el equipo conteste ahí se aprende.
// - Cron { tipo: 'aprender' }: convierte esas respuestas del equipo en conocimiento general (sin datos personales).
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const MODELOS = [Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const ZONA = 'America/Chicago';
const MARCA = '🤖 *Asistente AVA*';
const SERVICIOS: Record<string, string> = { taxes: 'Taxes', credito: 'Reparación de crédito', llc: 'Formación de LLC', inmigracion: 'Documentos migratorios', notaria: 'Notaría', contabilidad: 'Contabilidad', plan_irs: 'Plan de pago con el IRS', franchise_tax: 'Franchise Tax de Texas', otro: 'Otro' };
const ACCIONES = ['ninguna', 'agendar', 'reagendar', 'cancelar_cita', 'registrar', 'humano', 'cotizar', 'no_interesado', 'proveedor'];

/* ---------- Avisos de empresas (no son clientes) ---------- */
// Facturas o recibos que le mandan a AVA, cobros de proveedores, códigos de verificación, avisos de bancos o apps.
// El bot no contesta y se apaga en ese chat: nunca debe responder «registramos tu pago» a algo que pagó AVA.
const AVISO_EMPRESA = [
  /recibimos tu (pago|abono)/i, /te (comparto|env[ií]o|enviamos) tu factura/i, /\btu (factura|recibo|estado de cuenta)\b/i,
  /debes un total|saldo pendiente de|balance due|amount due/i, /\b(FAC|REC|INV)-[A-Z0-9]{4,}/,
  /\byour (invoice|receipt|order|payment|statement|bill)\b/i, /payment (received|confirmation|confirmed)/i,
  /c[oó]digo de (verificaci[oó]n|seguridad|acceso)|verification code|one-time (code|password)|\bOTP\b/i,
  /no (responda|respondas|contestes) (a )?este mensaje|do not reply|no-?reply/i,
  /gracias por (comunicarte|contactarte|escribirnos|escribir a|contactar a)\b.{0,60}(haznos saber|c[oó]mo podemos ayudarte|en breve|pronto te)/i,
  /thanks? (you )?for (contacting|reaching out to|messaging)\b.{0,60}(how can we help|we will|get back)/i
];
function esAvisoEmpresa(lista: Msg[]) {
  const ent = lista.filter((m) => m.direccion === 'entrante').slice(-3);
  if (!ent.length) return false;
  const t = String(ent[ent.length - 1].texto || '');
  const hits = AVISO_EMPRESA.filter((r) => r.test(t)).length;
  // Saludo automático de otro WhatsApp Business: basta con esa señal
  if (AVISO_EMPRESA.slice(-2).some((r) => r.test(t))) return true;
  // Una señal fuerte basta si además trae enlace o monto; dos señales, siempre
  return hits >= 2 || (hits >= 1 && (/https?:\/\//.test(t) || /\$\s?\d/.test(t)));
}
// Red de seguridad: el bot no ve los pagos, así que nunca puede decir que registró, recibió o procesó uno
const DICE_PAGO = /(registr|recib|receiv|proces|confirm|aplic|anot)[\wáéíóú]*\s+(tu|su|el|la|your|the)\s+(pago|abono|factura|dep[oó]sito|comprobante|zelle|payment|invoice)\b|\b(pago|abono|payment)\b[^.!?\n]{0,30}(registrad|recibid|procesad|confirmad|aplicad|received|processed|recorded)|gracias por (el|tu|su) (pago|abono)|thanks? (you )?for (the |your )?payment/i;
const OBJECIONES = ['yo_te_aviso', 'tercero', 'dinero', 'otras_propuestas', 'no_califica', 'otra'];

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (tipo: string, ok: boolean, detalle?: string) => db.from('integraciones_eventos').insert({ fuente: 'bot', tipo, ok, detalle: detalle ? detalle.slice(0, 1000) : null });

let K: Record<string, string> = {};
async function cargarClaves() {
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const g = (x: string) => Deno.env.get(x) || v[x] || '';
  let url = g('WAHA_URL').replace(/\/+$/, '');
  if (url && !/^https?:\/\//.test(url)) url = 'https://' + url;
  K = { WAHA_URL: url, WAHA_API_KEY: g('WAHA_API_KEY'), WAHA_SESSION: g('WAHA_SESSION') || 'default', GROQ: g('GROQ_API_KEY') };
}
async function waha(path: string, body: unknown) {
  return fetch(K.WAHA_URL + path, { method: 'POST', headers: { 'X-Api-Key': K.WAHA_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
}
const chatId = (contacto: string) => contacto.includes('@') ? contacto : (contacto.length === 10 ? '1' + contacto : contacto) + '@c.us';

/* ---------- Fechas en hora de Dallas ---------- */
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function partes(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  const h = Number(p.hour) % 24;
  const fecha = `${p.year}-${p.month}-${p.day}`;
  const dow = new Date(fecha + 'T12:00:00Z').getUTCDay();
  return { fecha, hhmm: String(h).padStart(2, '0') + ':' + p.minute, h, m: Number(p.minute), dow, dia: Number(p.day), mes: Number(p.month) - 1 };
}
function horaBonita(h: number, m: number, en = false) {
  const x = h % 12 || 12;
  return x + (m ? ':' + String(m).padStart(2, '0') : '') + (en ? (h < 12 ? ' AM' : ' PM') : (h < 12 ? ' a. m.' : ' p. m.'));
}
function cuandoTexto(iso: string, en = false) {
  const p = partes(new Date(iso));
  if (en) return new Date(iso).toLocaleDateString('en-US', { timeZone: ZONA, weekday: 'long', month: 'long', day: 'numeric' }) + ' at ' + horaBonita(p.h, p.m, true);
  return `${DIAS[p.dow]} ${p.dia} de ${MESES[p.mes]} a las ${horaBonita(p.h, p.m)}`;
}
// «2026-12-02T09:00» en hora de Dallas → instante
function deLocal(v: string) {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(String(v || ''));
  if (!m) return null;
  const guess = new Date(`${m[1]}T${m[2]}:${m[3]}:00Z`);
  const p = partes(guess);
  const local = new Date(`${p.fecha}T${p.hhmm}:00Z`);
  return new Date(guess.getTime() + (guess.getTime() - local.getTime()));
}

/* ---------- Configuración y contexto del negocio ---------- */
type Cfg = Record<string, any>;
async function config() {
  const { data } = await db.from('ajustes').select('clave,valor').in('clave', ['bot', 'citas', 'checklists', 'negocio']);
  const o: Record<string, any> = {};
  (data || []).forEach((x) => { o[x.clave] = x.valor || {}; });
  return o as { bot: Cfg; citas: Cfg; checklists: Cfg; negocio: Cfg };
}
async function horariosLibres(dias = 7) {
  const { data } = await db.rpc('bot_horarios', { p_dias: dias, p_max: 400 });
  return ((data || []) as { inicio: string }[]).map((x) => new Date(x.inicio).toISOString());
}
function horariosTexto(libres: string[]) {
  const porDia: Record<string, string[]> = {};
  libres.forEach((iso) => { const p = partes(new Date(iso)); (porDia[p.fecha] = porDia[p.fecha] || []).push(`${p.hhmm} (${horaBonita(p.h, p.m)})`); });
  const L = Object.keys(porDia).slice(0, 5).map((f) => {
    const d = new Date(f + 'T12:00:00Z');
    return `${f} (${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}): ${porDia[f].join(', ')}`;
  });
  return L.length ? L.join('\n') : '(no hay horarios libres en los próximos días)';
}
function horarioAtencion(h: Record<string, string[]> = {}) {
  const N = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  return Object.keys(h).sort().map((k) => `${N[Number(k)]} ${h[k][0]}–${h[k][1]}`).join('; ') || 'lunes a viernes';
}

/* ---------- Lo que aprendió del equipo ---------- */
const PALABRAS_VACIAS = new Set('que de la el en y a los las un una por para con mi me se lo le es su al del como cuanto cuánto quiero necesito hola buenas tengo puedo hacer favor gracias the to and for you is a of my i'.split(' '));
const claves = (t: string) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9ñ]+/).filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w));
async function conocimiento(lista: Msg[]) {
  const { data } = await db.from('bot_conocimiento').select('pregunta,respuesta,servicio,updated_at').eq('estado', 'activo').order('updated_at', { ascending: false }).limit(300);
  const todo = data || [];
  if (!todo.length) return '';
  const ult = claves(lista.filter((m) => m.direccion === 'entrante').slice(-4).map((m) => m.texto).join(' '));
  const puntos = todo.map((k, i) => {
    const kw = new Set(claves(k.pregunta + ' ' + (k.servicio || '')));
    let n = 0; ult.forEach((w) => { if (kw.has(w)) n += 2; else if ([...kw].some((x) => x.startsWith(w.slice(0, 5)))) n += 1; });
    return { k, n: n + (i < 5 ? 0.5 : 0) };
  }).sort((a, b) => b.n - a.n).slice(0, 10);
  let total = 0;
  return puntos.filter((x) => (total += x.k.pregunta.length + x.k.respuesta.length) < 5000)
    .map((x) => `• P: ${x.k.pregunta}\n  R: ${x.k.respuesta}`).join('\n');
}

function sistema(cfg: { bot: Cfg; citas: Cfg; checklists: Cfg; negocio: Cfg }, conv: Record<string, any> = {}) {
    const tel = cfg.negocio?.telefono || '(786) 816-2430';
  return `Eres el asistente virtual de AVA Multiservices en WhatsApp. AVA es una oficina hispana en Dallas, Texas, que atiende en persona y en línea en todo EE. UU. La dueña es Ana Vargas.
SERVICIOS QUE SÍ HACEMOS: reparación de crédito; perfil empresarial y funding (business credit y financiamiento para negocios); formación de LLC; taxes; contabilidad; permiso de trabajo por asilo; pago anual de asilo; cambio de dirección (USCIS y corte); moción de cambio de sede; petición familiar y residencia; traducciones; poderes, apostillas y notarizaciones. En inmigración solo preparamos documentos: NO somos abogados ni damos asesoría legal.
SERVICIOS QUE NO HACEMOS: aplicaciones de asilo nuevas (la solicitud inicial de asilo), APELACIONES de ningún tipo (de asilo, de la corte, ante la BIA o ante USCIS, aunque las pidan como «moción» o «recurso» contra un rechazo o una deportación), TPS y representación ante el IRS. Nunca digas que hacemos apelaciones. Si preguntan por uno de estos, dile con amabilidad que ese servicio no lo ofrecemos y, si aplica, menciona lo que sí hacemos que se relacione; no pidas datos ni documentos para eso y no lo mandes a ninguna oficina en particular.
Si preguntan por algo que no está en ninguna de las dos listas, no digas que sí ni que no: toma sus datos (nombre y qué necesita) y dile que una persona del equipo le confirma si lo podemos ayudar (accion "humano").
Horario de atención (hora de Texas): ${horarioAtencion(cfg.citas?.horario)}. Cada cita dura ${cfg.citas?.duracion || 30} minutos. Teléfono/WhatsApp: ${tel}. También pueden reservar en avamultiservices.com/citas.
${cfg.bot?.instrucciones ? '\nIndicaciones de Ana (síguelas):\n' + String(cfg.bot.instrucciones).slice(0, 2000) + '\n' : ''}
${porServicio(cfg.bot, conv)}

REGLAS:
- Escribe en el idioma del cliente (español o inglés), estilo WhatsApp: corto (máximo 4 frases), cálido, con tono de persona y no de robot, sin firmar.
- ESTILO AVA (en español): sin signos de apertura, nunca ¡ ni ¿; solo el signo al final («Hola Liz! Cómo estás?»). Saluda con el nombre: «Hola {nombre}!». Cierres que usamos: «Siempre a tu orden 🙏🏻» o «Estoy pendiente 🙏🏻». Si dices dos ideas, sepáralas con una línea en blanco: se envían como 2 mensajes.
- Si te preguntan si eres un robot o una persona, di con honestidad que eres el asistente virtual de AVA y que una persona del equipo puede atenderle si lo prefiere.
- NO INVENTES NADA: ni precios, ni plazos, ni direcciones, ni cómo funciona un trámite, ni dónde se hace, ni qué pasa en una oficina o escuela. Si no está escrito abajo, no lo sabes: di que una persona del equipo le confirma (accion "humano").
- PRECIOS: NUNCA digas un precio ni un monto. En crédito, depende de su caso y se revisa en la llamada; en los demás servicios, una persona del equipo le confirma el precio (accion "cotizar").
- CONOCIMIENTO DE AVA son respuestas que dio el propio equipo: úsalo solo si responde exactamente lo que pregunta el cliente, con tus palabras, y nunca para dar precios, requisitos ni documentos.
- MENSAJES PERSONALES: si escribe un familiar, amigo o conocido de Ana (saludos cariñosos, bendiciones, «madrina», «sobrina», comentarios de un estado, fotos sin texto) y NO pide un servicio, no le ofrezcas servicios: deja "respuesta" vacía y usa accion "humano".
- Si el cliente ya dijo qué necesita, NO le vuelvas a mandar la lista de servicios: responde a lo que pidió o usa "humano".
- Si solo manda una nota de voz que no se pudo escuchar, no adivines lo que dijo.
- LO QUE RECORDAMOS DE ESTA PERSONA viene de conversaciones anteriores: úsalo para no volver a preguntar lo que ya dijo y para retomar con naturalidad («cómo te fue con…?»), sin recitarlo.
- REQUISITOS Y DOCUMENTOS: NUNCA pidas ni enumeres requisitos ni documentos de ningún servicio (ni identificación, ni W-2, ni formularios, ni fotos). Si el cliente pregunta qué necesita, dile que una persona del equipo le indica todo cuando lo atienda. Tu trabajo es tomar sus datos (nombre, qué servicio necesita y, si lo da, su correo) y pasarlo al equipo. Si manda documentos o fotos por su cuenta, usa "humano".
- NO des asesoría legal ni migratoria, ni garantices resultados (sobre todo en crédito e inmigración).
- NUNCA pidas ni aceptes por chat números de Seguro Social, ITIN, tarjetas o cuentas. Si los manda, dile amablemente que no los comparta por aquí y que se ven en la cita.
- Solo ofrece horarios que estén en HORARIOS LIBRES y escríbelos en formato amable (ej.: «miércoles 2 de diciembre a las 9:00 a. m.»). Nunca agendes un horario que no esté en la lista. Cada horario aparece como «HH:MM (hora amable)»: en el mensaje usa la hora amable (ej.: «2:00 p. m.», nunca «14:00 p. m.»).
- Para agendar necesitas al menos su nombre (y de preferencia el apellido) y el horario elegido. Si el cliente acepta un horario pero falta el nombre, pídelo primero (accion "ninguna").
- CORREO (opcional): una sola vez, junto con la petición del nombre o al ofrecer los horarios, pregunta si tiene correo electrónico para enviarle la confirmación y el recordatorio, aclarando que si no tiene no pasa nada (ej.: «Si tienes correo, compártemelo para enviarte la confirmación; si no, no hay problema»). NUNCA retrases ni condiciones la cita por el correo: si ya eligió horario y tienes su nombre, agenda aunque no lo haya dado. Si dice que no tiene, lo ignora o ya lo preguntaste antes en la conversación, no vuelvas a pedirlo. Si escribe un correo en cualquier momento, ponlo en "email".
- Si ya tiene una cita (ver CITAS DEL CONTACTO) y quiere cambiarla, usa "reagendar"; si quiere cancelarla, "cancelar_cita".
- Usa "cotizar" cuando ya tienes su nombre y el servicio que necesita (que NO es crédito) y le diste la información básica, o pregunta el precio de ese servicio: en "respuesta" dile que una persona del equipo le confirma el precio. Una persona sigue la conversación.
- Usa "humano" (y en la respuesta dile que una persona del equipo le escribe pronto) cuando: no entiendes lo que quiere, pide hablar con una persona, tiene una queja, pregunta por un trámite que ya tiene en curso, manda documentos o fotos para revisar, pregunta algo legal o técnico que no puedes responder con seguridad, quiere pagar, o la conversación se complica.
- PAGOS: tú NO ves los pagos ni las facturas. NUNCA digas que registraste, recibiste, procesaste, anotaste o confirmaste un pago, abono, factura o comprobante. Si el cliente dice que ya pagó, manda un comprobante o pregunta por su saldo, usa "humano" y dile solo que una persona del equipo lo revisa y le confirma.
- Usa "proveedor" (con "respuesta" vacía) si el mensaje NO es de una persona buscando nuestros servicios: facturas o recibos que una empresa le manda a AVA, cobros de proveedores, avisos de bancos o apps, códigos de verificación, publicidad o mensajes automáticos. No le contestes nada.
- Usa "no_interesado" si dice claramente que ya no le interesa; despídete con amabilidad en "respuesta" (nunca la dejes vacía en ese caso).
- Si dice que lo pensará o que luego avisa («yo te aviso», «lo consulto»), contesta corto y amable dejando la puerta abierta (accion "ninguna", objecion no aplica).
- Si el último mensaje solo agradece o confirma («gracias», «ok», 👍) y no hace falta decir nada más, deja "respuesta" vacía.

Responde SOLO con un objeto JSON con estas claves:
- "respuesta": el mensaje que se le enviará ahora (o "" si no hace falta). Si la accion es "agendar" o "reagendar", NO repitas la fecha ni la hora: el sistema antepone la confirmación; escribe solo lo que sigue (por ejemplo, que le llegará un recordatorio y, si dio correo, que también le llega la confirmación por correo). La cita YA queda confirmada en ese momento: nunca digas «te confirmamos pronto», «queda pendiente de confirmar» ni nada parecido.
- "accion": una de ${JSON.stringify(ACCIONES)}.
- "cita_inicio": si accion es agendar o reagendar, el horario elegido EXACTAMENTE como aparece en la lista, en formato "AAAA-MM-DDTHH:MM" (hora de Texas); si no, null.
- "cita_id": si accion es reagendar o cancelar_cita, el id de su cita (de CITAS DEL CONTACTO); si no, null.
- "nombre": nombre de pila del cliente si lo dijo, o null. "apellidos": sus apellidos si los dijo, o null. "email": su correo si lo escribió, o null.
- "servicio": uno de ${JSON.stringify(Object.keys(SERVICIOS))} o null.
- "interes": "alto" (quiere avanzar o agendar), "medio" (pide información), "bajo" (saludo sin interés claro) o "ninguno".
- "objecion": si accion es no_interesado, una de ${JSON.stringify(OBJECIONES)}; si no, null.
- "motivo": frase corta para el equipo explicando la accion (sobre todo si es "humano").`;
}

/* ---------- Guardas: lo que el bot nunca puede decir ---------- */
const SOLO_EMOJI = /^[\p{Extended_Pictographic}\p{Emoji_Component}\s\u200d\ufe0f!¡.?¿]+$/u;
// Pide requisitos o documentos
const PIDE_DOCS = /(env[ií](a|e)(nos|me|r|s)?|m[aá]nda(nos|me|r)|necesit(as|amos|ar[aá]s|a)|tra(e|er|igas)|llev(a|ar|es)|deb(es|er[aá]s) (llevar|traer|enviar|presentar)|requisitos?|hace falta|presentar)\b[^.!?\n]{0,90}\b(pasaporte|acta|actas|identificaci[oó]n|\bID\b|foto|fotos|W[-‑ ]?2|1099|1095|comprobante|prueba de|documento|documentos|declaraci[oó]n|licencia (actual|anterior)|factura de servicios|carta del IRS|I[-‑]?94|contrato|seguro social|social security)/i;
const LISTA_DOCS = /(pasaporte|acta de nacimiento|identificaci[oó]n con foto|W[-‑]?2|fotos? tama[nñ]o)[^.\n]{0,40},[^.\n]{0,40}(acta|fotos?|W[-‑]?2|1099|pasaporte|comprobante|documento)/i;
// Dice que no lo hacemos o manda a otro lado
const DICE_NO = /\bno (ofrecemos|realizamos|hacemos|trabajamos|manejamos|brindamos|tenemos (ese|este) servicio|damos ese servicio)|lamentablemente no|we (don'?t|do not) (offer|provide|do)/i;
const MANDA_FUERA = /\b(DPS|DMV|Departamento de Seguridad|te recomiendo (contactar|acudir|ir)|te recomendamos (contactar|acudir|ir)|recomendarte un abogado|contactar a un abogado|busca(r)? un abogado|consulado)\b/i;
const MONTO = /(\$\s?\d[\d,.]*|\b\d[\d,.]*\s?(d[oó]lares|dollars|usd)\b)/i;
const MENU = /Cr[eé]dito,\s*Taxes,\s*LLC/i;
// Lo que NO hacemos (aquí sí puede decir que no)
const TEMA_NO = /apela|\btps\b|asilo (nuevo|por primera)|primera vez.{0,20}asilo|aplicar (a|al|para) (el )?asilo|solicitud (inicial )?de asilo|pedir asilo|representaci[oó]n.{0,30}irs|irs.{0,30}represent|auditor[ií]a/i;
// Nunca puede decir que hacemos apelaciones
const APELA = /apela|appeal/i;
const DICE_NO_APELA = /apelaci\w*[^.!?\n]{0,40}\bno (las |los )?(hacemos|ofrecemos|realizamos|manejamos|trabajamos)|\bno (hacemos|ofrecemos|realizamos|manejamos|trabajamos)[^.!?\n]{0,30}apela|(don'?t|do not) (handle|offer|do|work on)[^.!?\n]{0,20}appeal/i;
const NO_APELA = (en: boolean) => en ? 'Thank you for writing to us! We do not handle appeals 🙏 If you need anything else, like a work permit, change of address or change of venue motion, we are here to help.' : 'Gracias por escribirnos! Las apelaciones no las hacemos 🙏🏻\n\nSi necesitas algo más, como permiso de trabajo, cambio de dirección o moción de cambio de sede, aquí estamos. Siempre a tu orden 🙏🏻';
// Temas que no están en ninguna lista: decide una persona
const TEMA_FUERA = /licencia de (conducir|manejo|manejar)|\blicencia\b|pasaporte|seguro m[eé]dico|seguro de (carro|auto|vida)|\bdps\b|prueba de manejo|texas id|certificado csp|\bcsp\b/i;
const TRAS_PASO = (en: boolean) => en ? 'Thank you! A person from our team will write to you shortly to help you with that 🙏' : 'Gracias! Una persona de nuestro equipo te escribe en un momento para ayudarte con eso 🙏🏻';
function revisar(respuesta: string, ia: Record<string, any>, lista: Msg[], textosAva: string, en: boolean) {
  if (!respuesta) return { respuesta, cambio: '' };
  const ultimos = lista.filter((m) => m.direccion === 'entrante').slice(-3).map((m) => String(m.texto || '') + ' ' + (m.adjuntos || []).map((a) => a.transcripcion || '').join(' ')).join(' ');
  const menusPrevios = lista.filter((m) => m.direccion !== 'entrante' && m.bot).slice(-3).filter((m) => MENU.test(String(m.texto || ''))).length;
  let motivo = '';
  if (APELA.test(respuesta) && (!DICE_NO_APELA.test(respuesta) || /\bs[ií],? (hacemos|ofrecemos|realizamos|preparamos|trabajamos|manejamos|te ayudamos)[^.!?\n]{0,25}apela|\bwe (?!do not|don'?t)(do|handle|offer|prepare|can help with)[^.!?\n]{0,20}appeal/i.test(respuesta))) return { respuesta: NO_APELA(en), cambio: 'iba a decir que hacemos apelaciones' };
  if (PIDE_DOCS.test(respuesta) || LISTA_DOCS.test(respuesta)) motivo = 'iba a pedir requisitos o documentos';
  else if (MANDA_FUERA.test(respuesta) && !/no somos abogados/i.test(respuesta)) motivo = 'iba a mandar al cliente a otra oficina';
  else if (DICE_NO.test(respuesta) && !TEMA_NO.test(ultimos)) motivo = 'iba a decir que no hacemos algo que quizá sí hacemos';
  else if (TEMA_FUERA.test(ultimos) && !TEMA_NO.test(ultimos) && ia.accion !== 'agendar' && ia.accion !== 'reagendar' && !/una persona/i.test(respuesta)) motivo = 'pregunta por un servicio que no está en la lista';
  else if ((respuesta.match(new RegExp(MONTO.source, 'gi')) || []).some((m) => !textosAva.includes(m.replace(/\s/g, '')))) motivo = 'iba a dar un precio que no escribió AVA';
  else if (MENU.test(respuesta) && menusPrevios >= 1) motivo = 'iba a repetir la lista de servicios';
  if (!motivo) return { respuesta, cambio: '' };
  return { respuesta: motivo === 'iba a dar un precio que no escribió AVA' && ia.accion === 'cotizar' ? (en ? 'A person from our team will confirm the price shortly 🙏' : 'Una persona de nuestro equipo te confirma el precio en un momento. Siempre a tu orden 🙏🏻') : TRAS_PASO(en), cambio: motivo };
}

function ocultar(t: string) {
  return t.replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, (m) => (m.replace(/\D/g, '').length === 9 ? '[número oculto]' : m)).replace(/\b(?:\d[ -]?){12,19}\b/g, '[número oculto]');
}
const txt = (v: unknown, max: number) => typeof v === 'string' && v.trim() && !/^null$/i.test(v.trim()) ? v.trim().slice(0, max) : null;

type Msg = { direccion: string; texto: string; created_at?: string; adjuntos?: Record<string, any>[]; bot?: boolean; automatico?: boolean };
// Cómo atender según el servicio del chat (textos editables en Mensajes y reglas)
function porServicio(bot: Cfg, conv: Record<string, any>) {
  const S = (bot.servicios || {}) as Record<string, { info?: string; cita?: boolean }>;
  const link = String(bot.smartcredit_link || '').trim();
  const info = (k: string) => String(S[k]?.info || '').replace(/\{link_smartcredit\}/g, link || '(el enlace de SmartCredit te lo manda una persona del equipo)').trim();
  const srv = conv.servicio && SERVICIOS[conv.servicio] ? String(conv.servicio) : null;
  const citaSrv = (k: string) => k === 'credito' ? S.credito?.cita !== false : !!S[k]?.cita;
  const citaAqui = !!conv.bot_cita;
  const pregunta = String(bot.pregunta_servicio || 'Hola! Gracias por escribirle a AVA Multiservices 😊\n\nCompárteme tu nombre y en qué te podemos ayudar: Crédito, Taxes, LLC, Inmigración, Notaría u Otro 🙏🏻');
  const cierre = String(bot.cierre_precio || 'Una persona de nuestro equipo te confirma el precio en un momento. Siempre a tu orden 🙏🏻');
  const lista = Object.keys(SERVICIOS).filter((k) => info(k)).map((k) => `- ${SERVICIOS[k]}: ${info(k)}${k !== 'credito' && (citaSrv(k) || citaAqui) ? ' (en este servicio SÍ puedes ofrecer cita)' : ''}`).join('\n');
  return `TU TRABAJO: atender a personas nuevas o prospectos y responder según el servicio que necesitan.
SERVICIO DE ESTE CHAT: ${srv ? SERVICIOS[srv] : 'todavía no se sabe'}.
1) PRIMERO EL SERVICIO: si no sabes qué servicio necesita y no lo dice en sus mensajes, tu respuesta es pedir su nombre y darle las opciones, casi con este texto: «${pregunta}». Si ya dijo su nombre, no se lo vuelvas a pedir. Apenas diga el servicio, ponlo en "servicio".
2) CRÉDITO: explica en pocas palabras y comparte el enlace de SmartCredit si lo tienes. Ofrece una llamada corta para revisar su caso: pide su nombre y apellido, ofrece 2 o 3 horarios libres concretos (de HORARIOS LIBRES), pregunta una sola vez si tiene correo para la confirmación y, cuando elija horario, agéndalo.
3) LOS DEMÁS SERVICIOS: confirma que sí lo hacemos con una frase corta de la información de abajo (sin requisitos ni documentos), asegúrate de tener su nombre y dile que una persona del equipo le confirma el precio («${cierre}»), con accion "cotizar". ${citaAqui ? 'En este chat SÍ puedes ofrecer cita.' : 'NO ofrezcas cita ni horarios (salvo en los servicios marcados abajo). Si el cliente pide una cita directamente, ahí sí ofrécele horarios y agéndala.'}
INFORMACIÓN POR SERVICIO (la escribió AVA; úsala con tus palabras):
${lista || '(sin textos todavía)'}`;
}

function textosDeAva(bot: Cfg) {
  return Object.values((bot.servicios || {}) as Record<string, { info?: string }>).map((x) => String(x?.info || '')).join(' ').replace(/\s/g, '');
}
async function pensar(cfg: Awaited<ReturnType<typeof config>>, conv: Record<string, any>, lista: Msg[], citas: Record<string, any>[], libres: string[]) {
  const ahora = partes(new Date());
  const saber = await conocimiento(lista).catch(() => '');
  const voz = (m: Msg) => (m.adjuntos || []).map((a) => a.transcripcion ? ` (nota de voz: «${a.transcripcion}»)` : /^audio\//.test(a.tipo || '') ? ' (nota de voz que no se pudo escuchar)' : '').join('');
  const charla = lista.map((m) => (m.direccion === 'entrante' ? 'Cliente: ' : (m.bot ? 'Asistente: ' : 'AVA: ')) + ocultar(String(m.texto || '') + voz(m)).slice(0, 1500)).join('\n');
  const contexto = [
    `Ahora en Texas: ${DIAS[ahora.dow]} ${ahora.dia} de ${MESES[ahora.mes]} de ${ahora.fecha.slice(0, 4)}, ${horaBonita(ahora.h, ahora.m)}.`,
    `Nombre en WhatsApp: ${conv.nombre || 'desconocido'}. Servicio de interés anotado: ${conv.servicio ? SERVICIOS[conv.servicio] || conv.servicio : 'ninguno'}.`,
    'LO QUE RECORDAMOS DE ESTA PERSONA: ' + (conv.memoria ? ocultar(String(conv.memoria)).slice(0, 1500) : 'nada todavía (es la primera vez o no hay datos).'),
    'CONOCIMIENTO DE AVA (respuestas del equipo):\n' + (saber || '(todavía nada)'),
    'CITAS DEL CONTACTO: ' + (citas.length ? citas.map((c) => `[id ${c.id}] ${cuandoTexto(c.inicio)} · ${c.servicio || ''} · ${c.estado} · ${c.email ? 'con correo' : 'sin correo'}`).join(' | ') : 'ninguna'),
    'HORARIOS LIBRES (hora de Texas):\n' + horariosTexto(libres),
    '', 'Conversación (la más reciente al final):', charla
  ].join('\n');
  let ultimo = '';
  for (const modelo of MODELOS) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + K.GROQ, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo, temperature: 0.35, max_tokens: 700, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: sistema(cfg, conv) }, { role: 'user', content: contexto }] }),
      signal: AbortSignal.timeout(40000)
    });
    const res = await r.json().catch(() => ({}));
    if (r.status === 429) { ultimo = 'La IA gratuita llegó a su límite por ahora.'; continue; }   // cada modelo tiene su propio límite
    if (r.status === 401) throw new Error('La clave de Groq no es válida.');
    if (!r.ok) {
      const m = res.error?.message || 'Error de la IA';
      if (r.status === 400 || r.status === 404) { ultimo = ultimo || m; continue; }   // modelo no disponible: se prueba el siguiente
      throw new Error(m);
    }
    try {
      const j = JSON.parse(res.choices?.[0]?.message?.content || '{}');
      const s = String(j.servicio || '');
      return {
        respuesta: txt(j.respuesta, 1200) || '',
        accion: ACCIONES.includes(j.accion) ? j.accion as string : 'ninguna',
        cita_inicio: txt(j.cita_inicio, 30), cita_id: txt(j.cita_id, 60),
        nombre: txt(j.nombre, 80), apellidos: txt(j.apellidos, 100), email: txt(j.email, 200) && /@/.test(j.email) ? txt(j.email, 200) : null,
        servicio: SERVICIOS[s] ? s : null, interes: ['alto', 'medio', 'bajo', 'ninguno'].includes(j.interes) ? j.interes as string : 'medio',
        objecion: OBJECIONES.includes(j.objecion) ? j.objecion as string : null, motivo: txt(j.motivo, 200)
      };
    } catch (_) { ultimo = 'Respuesta no válida de la IA'; }
  }
  throw new Error(ultimo || 'La IA no respondió');
}
const esIngles = (lista: Msg[]) => {
  const t = lista.filter((m) => m.direccion === 'entrante').slice(-3).map((m) => m.texto).join(' ').toLowerCase();
  return /\b(hi|hello|appointment|please|thanks|thank you|need|want|how much)\b/.test(t) && !/\b(hola|gracias|quiero|necesito|cita|por favor)\b/.test(t);
};

/* ---------- ¿Le toca al bot contestar? ---------- */
async function elegible(conv: Record<string, any>, cfg: Cfg) {
  if (!cfg.activo) return 'bot apagado';
  if (conv.canal !== 'whatsapp') return 'otro canal';
  if (conv.bot === 'apagado') return 'apagado en este chat';
  if (conv.no_molestar) return 'pidió no recibir mensajes automáticos (BAJA)';
  if (conv.bot_hasta && new Date(conv.bot_hasta).getTime() > Date.now()) return 'lo atiende una persona';
  if (conv.cliente_id && !conv.bot_cliente) return 'ya es cliente';
  const tel = /^\d{7,15}$/.test(conv.contacto) ? conv.contacto.slice(-10) : null;
  let q = db.from('oportunidades').select('pipeline,etapa,estado,telefono,conversacion_id').limit(30);
  q = tel ? q.or(`conversacion_id.eq.${conv.id},telefono.ilike.*${tel}`) : q.eq('conversacion_id', conv.id);
  const { data: ops } = await q;
  for (const o of ops || []) {
    if (o.pipeline === 'credito' && o.estado === 'abierta') return 'cliente de crédito';
    if (o.pipeline === 'venta' && (o.estado === 'ganada' || ['pago', 'contrato', 'cerrado'].includes(o.etapa))) return 'ya está cerrando';
    if (o.pipeline === 'servicios' && o.estado === 'abierta' && ['cotizacion', 'seguimiento_cot', 'pago_inicial', 'documentos'].includes(o.etapa)) return 'ya tiene cotización';
  }
  if (conv.cliente_id) {
    const { count } = await db.from('casos').select('id', { count: 'exact', head: true }).eq('cliente_id', conv.cliente_id);
    if (count) return 'ya tiene un caso';
  }
  const { count: hoy } = await db.from('mensajes_chat').select('id', { count: 'exact', head: true }).eq('conversacion_id', conv.id).eq('bot', true)
    .gte('created_at', new Date(Date.now() - 864e5).toISOString());
  if ((hoy || 0) >= Number(cfg.max_dia || 25)) return 'llegó al máximo de respuestas del día';
  return null;
}

/* ---------- Enviar como lo haría una persona ---------- */
// Las respuestas largas se mandan en dos mensajes, como escribe una persona
function partir(t: string) {
  const parrafos = t.split(/\n[ \t]*\n/).map((x) => x.trim()).filter(Boolean);
  // Con una línea en blanco siempre sale en 2 mensajes (estilo AVA)
  if (parrafos.length === 2) return parrafos;
  if (t.length < 170 && parrafos.length < 2) return [t];
  if (parrafos.length > 1) {
    let mejor = 1, dif = Infinity;
    for (let i = 1; i < parrafos.length; i++) { const d = Math.abs(parrafos.slice(0, i).join('\n\n').length - t.length / 2); if (d < dif) { dif = d; mejor = i; } }
    return [parrafos.slice(0, mejor).join('\n\n'), parrafos.slice(mejor).join('\n\n')];
  }
  if (t.length < 300) return [t];
  // Corta solo entre frases de verdad (punto + espacio + mayúscula, ¿ o ¡), nunca en «a. m.»
  const frases = t.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/).map((f, i, arr) => i < arr.length - 1 ? f + ' ' : f);
  if (frases.length < 3) return [t];
  let a = '', i = 0;
  while (i < frases.length - 1 && a.length + frases[i].length < t.length / 2 + 40) a += frases[i++];
  return a.trim() && i < frases.length ? [a.trim(), frases.slice(i).join('').trim()] : [t];
}
async function enviar(conv: Record<string, any>, texto: string) {
  const partes2 = partir(texto);
  for (let i = 0; i < partes2.length; i++) await enviarUno(conv, partes2[i], i === 0);
}
async function enviarUno(conv: Record<string, any>, texto: string, primero: boolean) {
  const id = chatId(conv.contacto), session = K.WAHA_SESSION;
  if (primero) { await waha('/api/sendSeen', { session, chatId: id }).catch(() => null); await pausa(1000 + Math.random() * 1500); }
  else await pausa(1200 + Math.random() * 1800);
  await waha('/api/startTyping', { session, chatId: id }).catch(() => null);
  // «escribiendo…» según lo largo del mensaje (unos 30 ms por letra, máx. 9 s, con un poco de variación)
  await pausa(Math.min(9000, 1500 + texto.length * (25 + Math.random() * 10)));
  await waha('/api/stopTyping', { session, chatId: id }).catch(() => null);
  // Se guarda antes de enviar para que el eco de WhatsApp lo reconozca y no lo duplique
  const { data: fila } = await db.from('mensajes_chat').insert({ conversacion_id: conv.id, direccion: 'saliente', texto: texto.slice(0, 4000), automatico: true, bot: true, estado: 'enviado' }).select('id').single();
  const r = await waha('/api/sendText', { session, chatId: id, text: texto });
  if (!r.ok) { if (fila) await db.from('mensajes_chat').update({ estado: 'error' }).eq('id', fila.id); throw new Error('WAHA respondió ' + r.status); }
  const j = await r.json().catch(() => ({}));
  const ext = j.id?._serialized || j.id || null;
  if (fila && ext) await db.from('mensajes_chat').update({ externo_id: String(ext) }).eq('id', fila.id).is('externo_id', null);
  await db.from('conversaciones').update({ ultimo_texto: texto.slice(0, 200), ultimo_at: new Date().toISOString() }).eq('id', conv.id);
}
// Aviso por WhatsApp a la dueña y a quien atiende los chats (bot.aviso_whatsapp: uno o varios números)
async function avisarme(texto: string) {
  try {
    const { data: aj } = await db.from('ajustes').select('clave,valor').in('clave', ['asistente', 'bot']);
    const v = Object.fromEntries((aj || []).map((x) => [x.clave, x.valor || {}])) as Record<string, Record<string, any>>;
    let duena = String(v.asistente?.whatsapp || '').replace(/\D/g, '');
    if (!duena) {
      const s = await fetch(K.WAHA_URL + '/api/sessions/' + K.WAHA_SESSION, { headers: { 'X-Api-Key': K.WAHA_API_KEY }, signal: AbortSignal.timeout(15000) }).then((r) => r.json()).catch(() => ({}));
      duena = String(s?.me?.id || '').split('@')[0].replace(/\D/g, '');
    }
    const extra = String(v.bot?.aviso_whatsapp || '').split(/[,;\n]+/).map((x) => x.replace(/\D/g, '')).filter((x) => x.length >= 10);
    const destinos = [...new Set([duena, ...extra].filter(Boolean).map((d) => d.length === 10 ? '1' + d : d))];
    for (const d of destinos) await waha('/api/sendText', { session: K.WAHA_SESSION, chatId: d + '@c.us', text: MARCA + '\n' + texto }).catch(() => null);
  } catch (_) { /* el aviso no es indispensable */ }
}
async function tarea(conv: Record<string, any>, titulo: string, detalle: string) {
  const { data: ya } = await db.from('tareas').select('id').eq('titulo', titulo.slice(0, 200)).eq('hecha', false).limit(1);
  if (ya?.length) return;
  let quien = conv.asignado_a;
  if (!quien) { const { data: d } = await db.from('admins').select('user_id').eq('rol', 'admin').eq('activo', true).order('created_at').limit(1).maybeSingle(); quien = d?.user_id || null; }
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
  await db.from('tareas').insert({ titulo: titulo.slice(0, 200), detalle: detalle.slice(0, 2000), fecha: hoy, asignada_a: quien, cliente_id: conv.cliente_id || null, enlace: 'bandeja/chats' });
}

/* ---------- Atender un mensaje ---------- */
async function citasDe(conv: Record<string, any>) {
  if (!/^\d{7,15}$/.test(conv.contacto)) return [];
  const { data } = await db.from('citas').select('id,inicio,servicio,estado,telefono,email').in('estado', ['solicitada', 'confirmada']).gte('inicio', new Date().toISOString())
    .ilike('telefono', '%' + conv.contacto.slice(-10)).order('inicio').limit(5);
  return data || [];
}
/* ---------- Turnos: cuándo contesta ---------- */
function enHorario(d = new Date()) { const p = partes(d); return p.dow !== 0 && p.h >= 9 && p.h < 19; }
const azar = (a: number, b: number) => Math.round(a + Math.random() * (b - a));
async function programar(convId: string, mensajeId: string) {
  const cfg = await config();
  const { data: conv } = await db.from('conversaciones').select('*').eq('id', convId).maybeSingle();
  if (!conv || await elegible(conv, cfg.bot)) return { programado: false };
  let seg: number;
  if (cfg.bot.ritmo === 'rapido') seg = azar(10, 25);
  else {
    const { data: ultSal } = await db.from('mensajes_chat').select('created_at').eq('conversacion_id', convId).eq('direccion', 'saliente')
      .order('created_at', { ascending: false }).limit(1);
    const hace = ultSal?.length ? (Date.now() - new Date(ultSal[0].created_at).getTime()) / 1000 : Infinity;
    // Conversación activa (contestamos hace menos de 15 min): responde rápido, como quien está pendiente del chat
    if (hace < 900) seg = azar(8, 20);
    else if (!enHorario()) seg = azar(60, 150);
    else seg = ultSal?.length ? azar(20, 45) : azar(30, 75);
  }
  let cuando = Date.now() + seg * 1000;
  // Si ya tenía turno (sigue escribiendo), se respeta y solo se corre un poco para que termine
  if (conv.bot_turno_at) cuando = Math.max(new Date(conv.bot_turno_at).getTime(), Date.now() + azar(10, 20) * 1000);
  await db.from('conversaciones').update({ bot_turno_at: new Date(cuando).toISOString(), bot_turno_msg: mensajeId }).eq('id', convId);
  return { programado: true, en_segundos: Math.round((cuando - Date.now()) / 1000) };
}
async function turnos() {
  const limite = new Date(Date.now() + 60e3).toISOString();
  const { data: listos } = await db.from('conversaciones').update({ bot_turno_at: null }).lte('bot_turno_at', limite).not('bot_turno_at', 'is', null)
    .select('id,bot_turno_msg,bot_turno_at').limit(20);
  // El cron toma lo que vence en el próximo minuto y espera al segundo exacto
  const trabajos = (listos || []).map(async (c) => {
    const falta = new Date(c.bot_turno_at || Date.now()).getTime() - Date.now();
    if (falta > 0) await pausa(Math.min(falta, 60e3));
    await atender(c.id, String(c.bot_turno_msg || ''), true).catch(async (e) => { await log('error', false, (e as Error).message); });
  });
  return { turnos: (listos || []).length, trabajo: Promise.all(trabajos) };
}

async function atender(convId: string, mensajeId: string, sinEspera = false) {
  const cfg = await config();
  if (!sinEspera) await pausa(Math.max(3, Math.min(30, Number(cfg.bot.espera_seg || 9))) * 1000);   // por si manda varios mensajes seguidos
  const { data: conv } = await db.from('conversaciones').select('*').eq('id', convId).maybeSingle();
  if (!conv) return;
  const motivo = await elegible(conv, cfg.bot);
  if (motivo) return;
  // Solo contesta el último mensaje; y si alguien ya contestó después, no se mete.
  // Los mensajes automáticos (saludo de WhatsApp Business, recordatorios) no cuentan como que alguien contestó.
  const { data: ult } = await db.from('mensajes_chat').select('id,direccion,adjuntos,created_at').eq('conversacion_id', convId)
    .or('direccion.eq.entrante,automatico.eq.false,bot.eq.true').order('created_at', { ascending: false }).limit(1);
  if (!ult?.length || ult[0].direccion !== 'entrante' || ult[0].id !== mensajeId) return;
  // Candado: una respuesta a la vez por chat
  const hace = new Date(Date.now() - 120e3).toISOString();
  const { data: lock } = await db.from('conversaciones').update({ bot_resp_at: new Date().toISOString() }).eq('id', convId)
    .or(`bot_resp_at.is.null,bot_resp_at.lt.${hace}`).select('id');
  // Si está contestando otro mensaje de este chat, se reintenta en unos segundos (no se pierde)
  if (!lock?.length) { await db.from('conversaciones').update({ bot_turno_at: new Date(Date.now() + 15e3).toISOString(), bot_turno_msg: mensajeId }).eq('id', convId).is('bot_turno_at', null); return; }
  try { await responder(cfg, conv, convId, mensajeId, ult); }
  finally { await db.from('conversaciones').update({ bot_resp_at: null }).eq('id', convId); }   // suelta el candado al terminar
}

async function responder(cfg: Awaited<ReturnType<typeof config>>, conv: Record<string, any>, convId: string, mensajeId: string, ult: Record<string, any>[]) {
  // Si mandó una nota de voz, se espera a que la IA la transcriba
  for (let i = 0; i < 4; i++) {
    const adj = (ult[0].adjuntos || []) as Record<string, any>[];
    if (!adj.some((a) => /^audio\//.test(a.tipo || '') && typeof a.transcripcion !== 'string' && !a.transcripcion_error)) break;
    await pausa(4000);
    const { data: m } = await db.from('mensajes_chat').select('adjuntos').eq('id', mensajeId).maybeSingle();
    ult[0].adjuntos = m?.adjuntos || [];
  }
  const { data: ms } = await db.from('mensajes_chat').select('direccion,texto,created_at,adjuntos,bot,automatico').eq('conversacion_id', convId).order('created_at', { ascending: false }).limit(30);
  const lista = ((ms || []) as Msg[]).reverse();
  if (esAvisoEmpresa(lista)) { await marcarProveedor(conv, 'factura, recibo o aviso automático'); return; }
  // Solo emojis o una reacción: no se contesta
  const ultTxt = String(lista[lista.length - 1]?.texto || '').trim();
  if (ultTxt && SOLO_EMOJI.test(ultTxt) && !(ult[0].adjuntos || []).length) return;
  // Nota de voz que no se pudo escuchar: no se adivina
  const sinOir = (ult[0].adjuntos || []).some((a: Record<string, any>) => /^audio\//.test(a.tipo || '') && !a.transcripcion);
  if (sinOir && (!ultTxt || /^\[nota de voz\]$/i.test(ultTxt))) {
    await enviar(conv, esIngles(lista) ? 'I got your voice note but could not hear it well 🙏 Could you write it to me?' : 'Recibí tu nota de voz pero no la pude escuchar bien 🙏🏻 Me la puedes escribir?');
    return;
  }
  const [citas, libres] = await Promise.all([citasDe(conv), cfg.bot.agendar === false ? Promise.resolve([] as string[]) : horariosLibres(7)]);
  let ia;
  try { ia = await pensar(cfg, conv, lista, citas, libres); }
  catch (e) {   // límite por minuto de la IA gratuita: se reintenta una vez
    if (!/límite/.test((e as Error).message)) throw e;
    await pausa(20000);
    ia = await pensar(cfg, conv, lista, citas, libres);
  }
  if (ia.accion === 'proveedor') { await marcarProveedor(conv, ia.motivo || 'no es un cliente'); return; }
  const en = esIngles(lista);
  let respuesta = ia.respuesta;
  if (ia.accion === 'no_interesado' && !respuesta) respuesta = en ? 'Thank you for letting us know! If you ever need us, we are here to help. 🙌' : 'Gracias por avisarnos! Si más adelante necesitas algo, aquí estamos para ayudarte. Siempre a tu orden 🙏🏻';
  if (respuesta && DICE_PAGO.test(respuesta)) {
    // Iba a decir que registró un pago: no se envía eso, lo revisa una persona
    respuesta = en ? 'Thank you! A person from our team will review it and confirm shortly 🙏' : 'Gracias! Una persona de nuestro equipo lo revisa y te confirma en un momento 🙏🏻';
    ia.accion = 'humano'; ia.motivo = 'Habla de un pago o una factura: verifícalo tú';
  }
  {
    const g = revisar(respuesta, ia, lista, textosDeAva(cfg.bot), en);
    if (g.cambio) {
      respuesta = g.respuesta;
      if (ia.accion !== 'cotizar' || !/precio/.test(g.cambio)) { ia.accion = 'humano'; ia.motivo = 'El asistente ' + g.cambio + ' y se frenó: ' + (ia.motivo || 'revisa el chat'); }
      await log('guarda', true, (conv.nombre || conv.contacto) + ': ' + g.cambio);
    }
  }
  const nombreCompleto = [ia.nombre, ia.apellidos].filter(Boolean).join(' ') || null;

  // Datos que dio: nombre, correo y servicio quedan en el chat y en su tarjeta del pipeline
  const cambios: Record<string, unknown> = {};
  if (nombreCompleto && (!conv.nombre || /^\+?\d[\d\s-]+$/.test(conv.nombre))) cambios.nombre = nombreCompleto.slice(0, 120);
  if (ia.servicio && ia.servicio !== 'otro' && !conv.servicio) cambios.servicio = ia.servicio;
  if (conv.etapa === 'nuevo' && (ia.interes === 'alto' || ia.interes === 'medio') && ia.accion !== 'no_interesado') cambios.etapa = 'interesado';
  if (Object.keys(cambios).length) { await db.from('conversaciones').update(cambios).eq('id', convId); Object.assign(conv, cambios); }
  if (nombreCompleto || ia.email) {
    const op: Record<string, unknown> = {};
    if (nombreCompleto) op.nombre = nombreCompleto.slice(0, 120);
    if (ia.email) op.email = ia.email;
    await db.from('oportunidades').update(op).eq('conversacion_id', convId).eq('estado', 'abierta');
  }

  const servLabel = SERVICIOS[ia.servicio || conv.servicio || ''] || null;
  let aviso = '';
  if ((ia.accion === 'agendar' || ia.accion === 'reagendar') && cfg.bot.agendar !== false) {
    const inicio = ia.cita_inicio ? deLocal(ia.cita_inicio) : null;
    const valido = inicio && libres.includes(inicio.toISOString());
    const cambia = ia.accion === 'reagendar' ? citas.find((c) => c.id === ia.cita_id) || citas[0] : null;
    if (!valido) {
      respuesta = (en ? 'That time is no longer available. These are open: ' : 'Ese horario ya no está disponible. Tengo libres: ') + libres.slice(0, 3).map((x) => cuandoTexto(x, en)).join(en ? '; ' : '; ') + (en ? '. Which one works for you?' : '. Cuál te queda mejor?');
    } else {
      // El correo pudo darlo en un mensaje anterior: queda en su tarjeta del pipeline
      let email = ia.email;
      if (!email) {
        const { data: o } = await db.from('oportunidades').select('email').eq('conversacion_id', convId).eq('estado', 'abierta').not('email', 'is', null).limit(1);
        email = o?.[0]?.email || null;
      }
      const { data: r, error } = await db.rpc('bot_agendar', { p_conv: convId, p_inicio: inicio!.toISOString(), p_nombre: ia.nombre || conv.nombre || null, p_apellidos: ia.apellidos,
        p_email: email, p_servicio: servLabel, p_notas: ia.motivo, p_crear_cliente: cfg.bot.crear_clientes !== false, p_cancelar: cambia?.id || null });
      if (error) {
        respuesta = /ocupado/.test(error.message)
          ? (en ? 'That time was just taken. These are open: ' : 'Ese horario se acaba de ocupar. Tengo libres: ') + libres.filter((x) => x !== inicio!.toISOString()).slice(0, 3).map((x) => cuandoTexto(x, en)).join('; ') + (en ? '. Which one works for you?' : '. Cuál te queda mejor?')
          : (en ? 'I could not book it right now; a person from our team will write to you shortly to confirm. 🙏' : 'No pude agendarla en este momento; una persona del equipo te escribe enseguida para confirmarla 🙏🏻');
        if (!/ocupado/.test(error.message)) { ia.accion = 'humano'; ia.motivo = 'No se pudo agendar: ' + error.message; }
        else ia.accion = 'ninguna';
      } else {
        const nombre = (ia.nombre || conv.nombre || '').split(' ')[0];
        const conf = en ? `✅ ${cambia ? 'Changed! ' : 'Done! '}${nombre ? nombre + ', your' : 'Your'} appointment is ${cuandoTexto(inicio!.toISOString(), true)} (Texas time).`
          : `✅ Listo${nombre ? ', ' + nombre : ''}! Tu cita quedó ${cambia ? 'cambiada para el' : 'para el'} ${cuandoTexto(inicio!.toISOString())} (hora de Texas).`;
        respuesta = conf + (respuesta ? '\n\n' + respuesta : '');
        aviso = `Nueva cita por WhatsApp${cambia ? ' (cambiada)' : ''}: ${nombreCompleto || conv.nombre || conv.contacto} · ${cuandoTexto(inicio!.toISOString())}${servLabel ? ' · ' + servLabel : ''}.`;
        await log('cita', true, aviso);
      }
    }
  } else if (ia.email && citas.some((c) => !c.email)) {
    // Dio su correo después de agendar: se guarda en sus citas y le llega la confirmación por correo
    await db.from('citas').update({ email: ia.email }).in('id', citas.filter((c) => !c.email).map((c) => c.id));
  }
  if (ia.accion === 'cancelar_cita') {
    const c = citas.find((x) => x.id === ia.cita_id) || (citas.length === 1 ? citas[0] : null);
    if (c) {
      await db.from('citas').update({ estado: 'cancelada', notas: 'Cancelada por el cliente desde WhatsApp.' }).eq('id', c.id);
      aviso = `Cita cancelada por WhatsApp: ${conv.nombre || conv.contacto} · ${cuandoTexto(c.inicio)}.`;
      await log('cita_cancelada', true, aviso);
    }
  } else if (ia.accion === 'registrar' && cfg.bot.crear_clientes !== false && (ia.nombre || conv.nombre)) {
    await db.rpc('bot_registrar', { p_conv: convId, p_nombre: ia.nombre || conv.nombre, p_apellidos: ia.apellidos, p_email: ia.email });
  } else if (ia.accion === 'no_interesado') {
    await db.rpc('bot_no_interesado', { p_conv: convId, p_objecion: ia.objecion || 'otra' });
    await log('no_interesado', true, (conv.nombre || conv.contacto) + ': ' + (ia.motivo || 'dijo que no le interesa'));
  }
  if (ia.accion === 'cotizar') {
    // Ya le dio la información: una persona confirma el precio y sigue la conversación
    const horas = Number(cfg.bot.pausa_humano_horas || 24);
    await db.from('conversaciones').update({ bot_hasta: new Date(Date.now() + horas * 3600e3).toISOString() }).eq('id', convId);
    const quien = nombreCompleto || conv.nombre || conv.contacto;
    await tarea(conv, 'Confirmar precio a ' + quien + (servLabel ? ' · ' + servLabel : ''), 'El asistente ya le confirmó el servicio y tomó sus datos (no le pidió requisitos ni documentos)' + (servLabel ? ' de ' + servLabel : '') + '. Mándale la cotización por WhatsApp y mueve su tarjeta a «Cotización enviada».');
    aviso = `${quien} pidió ${servLabel || 'información'}: ya tomé sus datos. Confírmale el precio y lo que necesita en Mensajes del CRM.`;
    await log('cotizar', true, aviso);
  }
  if (ia.accion === 'humano') {
    // Se calla en este chat y te avisa
    const horas = Number(cfg.bot.pausa_humano_horas || 24);
    // Lo que preguntó queda guardado: lo que el equipo conteste en este chat se convierte en conocimiento del bot
    const pregunta = ('Motivo: ' + (ia.motivo || 'necesita una persona') + '\nEl cliente escribió: ' +
      lista.filter((m) => m.direccion === 'entrante').slice(-3).map((m) => ocultar(String(m.texto || ''))).join(' / ')).slice(0, 1500);
    await db.from('conversaciones').update({ bot_hasta: new Date(Date.now() + horas * 3600e3).toISOString(), bot_pregunta: pregunta, bot_pregunta_at: new Date().toISOString() }).eq('id', convId);
    const quien = nombreCompleto || conv.nombre || conv.contacto;
    await tarea(conv, 'Responder por WhatsApp a ' + quien, 'El asistente virtual pasó la conversación a una persona: ' + (ia.motivo || 'necesita atención') + '. Abre Mensajes para contestarle.');
    aviso = `${quien} necesita una persona: ${ia.motivo || 'revisa el chat'}. Abre Mensajes en el CRM.`;
    await log('humano', true, aviso);
  }
  if (respuesta) await enviar(conv, respuesta);
  if (aviso && cfg.bot.avisarme !== false) await avisarme(aviso);
}

// No es un cliente (empresa, proveedor, aviso automático): no se contesta y el bot queda apagado en ese chat
async function marcarProveedor(conv: Record<string, any>, motivo: string) {
  await db.from('conversaciones').update({ bot: 'apagado' }).eq('id', conv.id);
  await log('proveedor', true, `${conv.nombre || conv.contacto}: ${motivo}. El asistente no contestó y quedó apagado en ese chat.`);
}

/* ---------- Aprender de las respuestas del equipo ---------- */
async function aprender() {
  const listos = new Date(Date.now() - 15 * 60e3).toISOString();   // se espera a que el equipo termine de contestar
  const { data: filas } = await db.from('bot_conocimiento').select('id,conversacion_id,crudo').eq('estado', 'procesando').lt('updated_at', listos).limit(5);
  let aprendidas = 0, descartadas = 0;
  for (const f of filas || []) {
    const c = (f.crudo || {}) as Record<string, string>;
    const prompt = `Una persona del equipo de AVA Multiservices le contestó a un cliente algo que el asistente virtual no supo responder.
Convierte esto en conocimiento GENERAL que sirva para otros clientes. Responde SOLO un objeto JSON:
- "util": true si la respuesta contiene información del negocio reutilizable (precios, requisitos, plazos, horarios, políticas, cómo se hace un trámite, qué documentos enviar). false si es algo personal de ese cliente, un saludo, una cita puntual, o no tiene información útil.
- "pregunta": la pregunta general que responde (ej.: «¿Cuánto cuesta preparar los taxes personales?»), sin nombres ni datos personales.
- "respuesta": la respuesta general y fiel a lo que dijo el equipo, sin nombres, teléfonos, fechas de citas ni datos de ese cliente, y SIN listas de requisitos ni documentos (el asistente nunca los pide). Máximo 3 frases. Si lo único útil son requisitos o documentos, pon "util": false.
- "servicio": uno de ${JSON.stringify(Object.keys(SERVICIOS))} o null.

Lo que preguntó el cliente: ${ocultar(String(c.pregunta || '')).slice(0, 1500)}
Lo que contestó el equipo: ${ocultar(String(c.respuesta || '')).slice(0, 3000)}`;
    let j: Record<string, any> | null = null;
    for (const modelo of MODELOS) {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + K.GROQ, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelo, temperature: 0.1, max_tokens: 500, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(40000)
      }).catch(() => null);
      if (!r || !r.ok) continue;
      try { j = JSON.parse((await r.json()).choices?.[0]?.message?.content || '{}'); break; } catch (_) { /* siguiente */ }
    }
    if (!j) break;   // la IA no está disponible: se intenta en la próxima vuelta
    const preg = txt(j.pregunta, 600), resp = txt(j.respuesta, 2000);
    if (j.util === true && preg && resp) {
      await db.from('bot_conocimiento').update({ pregunta: preg, respuesta: resp, servicio: SERVICIOS[String(j.servicio)] ? j.servicio : null, estado: 'activo' }).eq('id', f.id);
      await log('aprendio', true, 'Aprendió: ' + preg);
      aprendidas++;
    } else { await db.from('bot_conocimiento').delete().eq('id', f.id); descartadas++; }
    if (f.conversacion_id) await db.from('conversaciones').update({ bot_pregunta: null, bot_pregunta_at: null }).eq('id', f.conversacion_id);
  }
  return { aprendidas, descartadas };
}

/* ---------- Probar sin enviar nada ---------- */
async function probar(b: Record<string, any>): Promise<Record<string, unknown>> {
  const cfg = await config();
  if (b.instrucciones !== undefined) cfg.bot.instrucciones = String(b.instrucciones || '').slice(0, 2000);
  const lista: Msg[] = ((b.mensajes || []) as { de: string; texto: string }[]).slice(-30).map((m) => ({ direccion: m.de === 'cliente' ? 'entrante' : 'saliente', bot: m.de !== 'cliente', texto: String(m.texto || '').slice(0, 1500) }));
  if (!lista.length || lista[lista.length - 1].direccion !== 'entrante') return ({ error: 'Escribe un mensaje como cliente.' });
  const libres = cfg.bot.agendar === false ? [] : await horariosLibres(7);
  if (esAvisoEmpresa(lista)) return ({ respuesta: '', accion: 'proveedor', motivo: 'Factura, recibo o aviso automático: no contesta y se apaga en ese chat.' });
  if (SOLO_EMOJI.test(String(lista[lista.length - 1].texto || '').trim())) return ({ respuesta: '', accion: 'ninguna', motivo: 'Solo emojis o una reacción: no contesta.' });
  const ia = await pensar(cfg, { nombre: b.nombre || null, servicio: SERVICIOS[String(b.servicio || '')] ? b.servicio : null, bot_cita: !!b.bot_cita }, lista, [], libres);
  const en = esIngles(lista);
  let respuesta = ia.accion === 'proveedor' ? '' : ia.respuesta;
  if (respuesta && DICE_PAGO.test(respuesta)) { respuesta = 'Gracias! Una persona de nuestro equipo lo revisa y te confirma en un momento 🙏🏻'; ia.accion = 'humano'; ia.motivo = 'Habla de un pago o una factura'; }
  if (ia.accion === 'no_interesado' && !respuesta) respuesta = en ? 'Thank you for letting us know! If you ever need us, we are here to help. 🙌' : 'Gracias por avisarnos! Si más adelante necesitas algo, aquí estamos para ayudarte. Siempre a tu orden 🙏🏻';
  let guarda = '';
  { const g = revisar(respuesta, ia, lista, textosDeAva(cfg.bot), en); if (g.cambio) { guarda = g.cambio; respuesta = g.respuesta; if (ia.accion !== 'cotizar' || !/precio/.test(g.cambio)) ia.accion = 'humano'; } }
  if (ia.accion === 'agendar' || ia.accion === 'reagendar') {
    const inicio = ia.cita_inicio ? deLocal(ia.cita_inicio) : null;
    if (inicio && libres.includes(inicio.toISOString())) {
      const nombre = (ia.nombre || '').split(' ')[0];
      respuesta = (en ? `✅ Done! ${nombre ? nombre + ', your' : 'Your'} appointment is ${cuandoTexto(inicio.toISOString(), true)} (Texas time).` : `✅ Listo${nombre ? ', ' + nombre : ''}! Tu cita quedó para el ${cuandoTexto(inicio.toISOString())} (hora de Texas).`) + (respuesta ? '\n\n' + respuesta : '');
    } else respuesta = (en ? 'That time is no longer available. These are open: ' : 'Ese horario ya no está disponible. Tengo libres: ') + libres.slice(0, 3).map((x) => cuandoTexto(x, en)).join('; ') + '.';
  }
  return ({ respuesta, accion: ia.accion, motivo: guarda ? 'Guarda: ' + guarda : ia.motivo, original: guarda ? ia.respuesta : undefined, datos: { nombre: ia.nombre, apellidos: ia.apellidos, email: ia.email, servicio: ia.servicio, interes: ia.interes }, cita: ia.cita_inicio });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }
  await cargarClaves();

  const dado = req.headers.get('x-cron-secret');
  if (dado && dado === (await db.rpc('cron_secreto')).data) {
    if (!K.GROQ || !K.WAHA_URL || !K.WAHA_API_KEY) return json(req, 200, { ok: false, motivo: 'Faltan claves (Groq o WAHA)' });
    if (b.tipo === 'probar') { try { return json(req, 200, await probar(b)); } catch (e) { return json(req, 200, { error: (e as Error).message }); } }
    if (b.tipo === 'aprender') { try { return json(req, 200, await aprender()); } catch (e) { await log('error', false, 'Aprender: ' + (e as Error).message); return json(req, 200, { error: (e as Error).message }); } }
    if (b.tipo === 'turnos') {
      const t = await turnos();
      // @ts-ignore EdgeRuntime existe en Supabase
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(t.trabajo); else await t.trabajo;
      return json(req, 202, { turnos: t.turnos });
    }
    if (b.tipo !== 'mensaje') return json(req, 400, { error: 'Acción no válida' });
    // Se programa su turno; el cron de cada minuto contesta cuando llegue la hora
    try { return json(req, 200, await programar(String(b.conversacion_id || ''), String(b.mensaje_id || ''))); }
    catch (e) { await log('error', false, 'Programar: ' + (e as Error).message); return json(req, 200, { error: (e as Error).message }); }
  }

  // Panel: probar el bot sin enviar nada
  const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: puede }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'mensajes' })]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (!puede) return json(req, 403, { error: 'Sin permiso' });
  if (!K.GROQ) return json(req, 200, { error: 'Falta la clave de Groq (Ajustes → Claves de integración).' });
  try {
    if (b.tipo === 'probar') return json(req, 200, await probar(b));
    return json(req, 400, { error: 'Acción no válida' });
  } catch (e) {
    return json(req, 200, { error: (e as Error).message });
  }
});
