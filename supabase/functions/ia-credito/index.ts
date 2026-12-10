// Redactar con IA (Groq) los textos de las páginas de crédito para el cliente.
// Recibe del generador los datos ya leídos de los PDF (sin números de cuenta), el brief interno
// y los textos actuales. Devuelve solo textos nuevos: los números y listas no los toca.
// Permiso: «casos» o «clientes». Nunca guarda ni envía nada.
import { createClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const MODELOS = [Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b'];

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin'
  };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const corto = (v: unknown, n: number) => String(v ?? '').slice(0, n);

const SISTEMA = `Eres la redactora de AVA Multiservices, una oficina hispana en Dallas, Texas, que hace reparación de crédito.
Escribes los textos de una página personalizada que el cliente abre en su celular para ver su análisis, los resultados de su ronda de disputas o su estrategia de tradelines.

REGLAS (obligatorias):
- Escribe en español natural de EE. UU., claro y cálido, con tono que convence y da confianza. Frases cortas. Sin tecnicismos innecesarios.
- Usa SOLO los hechos que te doy. No inventes cifras, fechas, puntajes, cuentas, burós, plazos ni resultados. Si mencionas un número, debe estar en los hechos.
- Nunca escribas "no se garantiza", "no garantizamos", "no se disputa", "no podemos borrar" ni nada que suene a que algo no se puede lograr. Tampoco prometas resultados exactos.
- Nunca escribas números de cuenta, SSN ni datos sensibles.
- Usa el nombre del cliente con naturalidad.
- Aprovecha el brief (meta del cliente, notas, lo que hay que destacar) para que el texto se sienta escrito para esa persona. Lo que el brief pida evitar, no lo menciones.
- Respeta la persona gramatical indicada para cada campo (tú o usted).
- Respeta la extensión aproximada del texto actual de cada campo (puede ser un poco más corto o más largo, nunca el doble).
- Si un campo tiene un formato especial (por ejemplo «Título: texto» por línea), conserva ese formato y la misma cantidad de líneas.
- No uses emojis salvo que el texto actual ya los tenga. No uses ¡ ni ¿ al inicio salvo en preguntas o exclamaciones reales.

Responde SOLO con un objeto JSON cuyas claves sean exactamente las de los campos pedidos y cuyos valores sean el texto nuevo.`;

function numeros(s: string) { return (s.match(/\d[\d,.]*/g) || []).map((x) => x.replace(/[,.]+$/, '').replace(/,/g, '')).filter((x) => x.length >= 2); }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const { data: u } = await comoUsuario.auth.getUser();
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  const [p1, p2] = await Promise.all([comoUsuario.rpc('puede', { modulo: 'casos' }), comoUsuario.rpc('puede', { modulo: 'clientes' })]);
  if (!p1.data && !p2.data) return json(req, 403, { error: 'Sin permiso' });

  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }
  const campos = (b.campos || {}) as Record<string, { actual?: string; que?: string; persona?: string }>;
  const claves = Object.keys(campos).filter((k) => /^[a-z_]{2,30}$/.test(k)).slice(0, 20);
  if (!claves.length) return json(req, 400, { error: 'No hay textos para redactar.' });
  const brief = (b.brief || {}) as Record<string, string>;
  const hechos = corto(b.hechos, 6000);

  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: k } = await db.rpc('claves_integracion');
  const clave = Deno.env.get('GROQ_API_KEY') || (k || {}).GROQ_API_KEY || '';
  if (!clave) return json(req, 400, { error: 'La IA todavía no está conectada (Ajustes → Integraciones → Groq).' });

  const pedido = `TIPO DE PÁGINA: ${corto(b.tipo, 40)}

HECHOS (leídos de los documentos del cliente; es lo único que puedes afirmar):
${hechos}

BRIEF INTERNO DE AVA (no lo cites textual, úsalo para personalizar):
- Meta del cliente: ${corto(brief.meta, 400) || '(no indicada)'}
- Notas: ${corto(brief.notas, 1500) || '(ninguna)'}
- Destacar: ${corto(brief.destacar, 600) || '(nada en especial)'}
- Evitar: ${corto(brief.evitar, 600) || '(nada en especial)'}

CAMPOS A REDACTAR:
${claves.map((c) => `«${c}» — ${corto(campos[c].que, 300)}. Persona: ${campos[c].persona === 'usted' ? 'usted' : 'tú'}.\nTexto actual:\n${corto(campos[c].actual, 2500)}`).join('\n\n')}`;

  let j: Record<string, any> | null = null, ultimo = '';
  for (const modelo of MODELOS) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo, temperature: 0.5, max_tokens: 3500, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SISTEMA }, { role: 'user', content: pedido }] })
    });
    const res = await r.json().catch(() => ({}));
    if (r.status === 429) return json(req, 400, { error: 'La IA llegó a su límite por ahora. Intenta de nuevo en unos minutos.' });
    if (r.status === 401) return json(req, 400, { error: 'La clave de Groq no es válida.' });
    if (!r.ok) { ultimo = res.error?.message || 'Error de la IA'; continue; }
    try { j = JSON.parse(res.choices?.[0]?.message?.content || '{}'); break; } catch (_) { ultimo = 'Respuesta no válida de la IA'; }
  }
  if (!j) return json(req, 400, { error: ultimo || 'La IA no respondió. Intenta de nuevo.' });

  // Revisión: frases prohibidas, números que no están en los hechos y datos sensibles
  const permitidos = new Set(numeros(hechos + ' ' + claves.map((c) => campos[c].actual || '').join(' ') + ' ' + Object.values(brief).join(' ')).concat(['24', '36', '30', '60', '90', '10', '100']));
  const textos: Record<string, string> = {}, avisos: string[] = [];
  for (const c of claves) {
    let t = typeof j[c] === 'string' ? j[c].trim() : '';
    if (!t) continue;
    if (/garantiz|no se disputa|no podemos (borrar|eliminar)/i.test(t)) { avisos.push(`«${campos[c].que || c}»: la IA usó una frase que no se permite; dejé el texto anterior.`); continue; }
    t = t.replace(/\b\d{6,}\b/g, '••••');
    const raros = numeros(t).filter((n) => !permitidos.has(n));
    if (raros.length) avisos.push(`«${campos[c].que || c}»: revisa ${raros.slice(0, 4).join(', ')}, no lo encontré en los datos.`);
    textos[c] = t.slice(0, 3000);
  }
  return json(req, 200, { textos, avisos });
});
