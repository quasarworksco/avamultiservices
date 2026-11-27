// Meta Ads para AVA: resultados de la cuenta publicitaria y control de campañas desde el panel.
// Solo para el equipo con permiso «campanas» (marketing). Usa la API de marketing de Meta con el token del usuario del sistema.
// - { tipo: 'cuenta' }: si está conectada y los datos de la cuenta publicitaria.
// - { tipo: 'resumen', periodo }: totales del periodo y el gasto/resultados por día.
// - { tipo: 'campanas', periodo }: campañas con su presupuesto y resultados.
// - { tipo: 'detalle', id, periodo }: conjuntos de anuncios y anuncios de una campaña.
// - { tipo: 'estado', id, estado: 'ACTIVE' | 'PAUSED' }: pausa o activa una campaña, conjunto o anuncio.
// - { tipo: 'presupuesto', id, diario? | total? }: cambia el presupuesto (en dólares) de una campaña o conjunto.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const GRAPH = 'https://graph.facebook.com/' + (Deno.env.get('META_GRAPH_VERSION') || 'v23.0');
const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];

// Claves de integración: primero los secretos de Supabase, si no las guardadas desde el panel (Vault).
const NOMBRES = ['META_AD_ACCOUNT_ID', 'META_ADS_TOKEN', 'WHATSAPP_TOKEN'];
let K: Record<string, string> = {};
let kHora = 0;
async function cargarClaves(db: SupabaseClient) {
  if (Date.now() - kHora < 60000) return K;
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const n: Record<string, string> = {};
  NOMBRES.forEach((x) => { n[x] = Deno.env.get(x) || v[x] || ''; });
  K = n; kHora = Date.now();
  return K;
}
const token = () => K.META_ADS_TOKEN || K.WHATSAPP_TOKEN;
const cuentaId = () => { const d = (K.META_AD_ACCOUNT_ID || '').replace(/\D/g, ''); return d ? 'act_' + d : ''; };

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin'
  };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

// Errores de Meta en palabras sencillas
function explicar(e: Record<string, any>) {
  const c = Number(e?.code), m = String(e?.message || 'Error de Meta');
  if (c === 190) return 'El token de Meta venció o no es válido. Genera uno nuevo en el Business Manager y pégalo en Ajustes.';
  if (c === 10 || c === 200 || c === 294) return 'El token no tiene permiso para la cuenta publicitaria. Dale al usuario del sistema acceso a la cuenta con los permisos ads_read y ads_management.';
  if (c === 100 && /act_/.test(m)) return 'No se encontró la cuenta publicitaria. Revisa el ID de la cuenta en Ajustes (son solo números).';
  if (c === 17 || c === 4 || c === 80004) return 'Meta pidió esperar un momento por demasiadas consultas. Intenta de nuevo en unos minutos.';
  return m;
}
async function graph(path: string, params: Record<string, string> = {}, method = 'GET') {
  const q = new URLSearchParams(params);
  const r = method === 'GET'
    ? await fetch(`${GRAPH}/${path}?${q}`, { headers: { Authorization: 'Bearer ' + token() } })
    : await fetch(`${GRAPH}/${path}`, { method, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/x-www-form-urlencoded' }, body: q.toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(explicar(j.error || {}));
  return j;
}

// Periodos del panel → periodos de Meta
const PERIODOS: Record<string, string> = { hoy: 'today', ayer: 'yesterday', '7d': 'last_7d', '30d': 'last_30d', mes: 'this_month', mes_pasado: 'last_month', '90d': 'last_90d' };
const periodo = (p: unknown) => PERIODOS[String(p)] || 'last_30d';

// Resultados: leads (formularios y píxel), conversaciones iniciadas por mensaje y clics al enlace
const LEADS = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead', 'leadgen_grouped'];
const MENSAJES = ['onsite_conversion.messaging_conversation_started_7d'];
function suma(acc: Array<Record<string, string>> | undefined, tipos: string[]) {
  // Meta repite el mismo lead en varios tipos: se toma el mayor, no la suma
  let n = 0;
  (acc || []).forEach((a) => { if (tipos.includes(a.action_type)) n = Math.max(n, Number(a.value || 0)); });
  return n;
}
const CAMPOS = 'spend,impressions,reach,clicks,inline_link_clicks,ctr,cpc,cpm,frequency,actions';
function metricas(i: Record<string, any> | undefined) {
  i = i || {};
  const gasto = Number(i.spend || 0), leads = suma(i.actions, LEADS), mensajes = suma(i.actions, MENSAJES);
  const resultados = leads + mensajes;
  return {
    gasto, impresiones: Number(i.impressions || 0), alcance: Number(i.reach || 0), clics: Number(i.inline_link_clicks || i.clics || i.clicks || 0),
    ctr: Number(i.ctr || 0), cpc: Number(i.cpc || 0), cpm: Number(i.cpm || 0), frecuencia: Number(i.frequency || 0),
    leads, mensajes, resultados, costo_resultado: resultados ? Math.round(gasto / resultados * 100) / 100 : null
  };
}
const presupuesto = (o: Record<string, any>) => ({
  diario: o.daily_budget ? Number(o.daily_budget) / 100 : null,
  total: o.lifetime_budget ? Number(o.lifetime_budget) / 100 : null,
  restante: o.budget_remaining ? Number(o.budget_remaining) / 100 : null
});

// Solo se tocan objetos de la cuenta de AVA
async function deLaCuenta(id: string) {
  if (!/^\d{5,25}$/.test(id)) throw new Error('Campaña no válida');
  const o = await graph(id, { fields: 'account_id,name' });
  if ('act_' + o.account_id !== cuentaId()) throw new Error('Esa campaña no es de la cuenta de AVA.');
  return o;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: ok }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'campanas' })]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (!ok) return json(req, 403, { error: 'Sin permiso' });
  await cargarClaves(db);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }
  if (!cuentaId() || !token()) return json(req, 200, { conectado: false, falta: !cuentaId() ? 'cuenta' : 'token' });
  const act = cuentaId();

  try {
    if (b.tipo === 'cuenta') {
      const c = await graph(act, { fields: 'name,currency,account_status,amount_spent,spend_cap,balance,timezone_name,business_name' });
      return json(req, 200, { conectado: true, cuenta: { id: act.slice(4), nombre: c.name, moneda: c.currency, estado: c.account_status, zona: c.timezone_name,
        gastado: Number(c.amount_spent || 0) / 100, limite: c.spend_cap ? Number(c.spend_cap) / 100 : null, saldo: Number(c.balance || 0) / 100 } });
    }

    if (b.tipo === 'resumen') {
      const dp = periodo(b.periodo);
      const [tot, dias] = await Promise.all([
        graph(act + '/insights', { fields: CAMPOS, date_preset: dp, level: 'account' }),
        graph(act + '/insights', { fields: 'spend,inline_link_clicks,actions', date_preset: dp, level: 'account', time_increment: '1', limit: '100' })
      ]);
      return json(req, 200, { total: metricas(tot.data?.[0]), dias: (dias.data || []).map((d: Record<string, any>) => ({ fecha: d.date_start, ...metricas(d) })) });
    }

    if (b.tipo === 'campanas') {
      const dp = periodo(b.periodo);
      const j = await graph(act + '/campaigns', {
        fields: `id,name,objective,status,effective_status,daily_budget,lifetime_budget,budget_remaining,start_time,stop_time,created_time,insights.date_preset(${dp}){${CAMPOS}}`,
        limit: '100', effective_status: JSON.stringify(['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'IN_PROCESS', 'WITH_ISSUES', 'PENDING_REVIEW', 'DISAPPROVED', 'ADSET_PAUSED'])
      });
      const campanas = (j.data || []).map((c: Record<string, any>) => ({
        id: c.id, nombre: c.name, objetivo: c.objective, estado: c.status, efectivo: c.effective_status,
        inicio: c.start_time, fin: c.stop_time, creada: c.created_time, ...presupuesto(c), m: metricas(c.insights?.data?.[0])
      }));
      return json(req, 200, { campanas });
    }

    if (b.tipo === 'detalle') {
      const id = String(b.id || '');
      await deLaCuenta(id);
      const dp = periodo(b.periodo);
      const [cj, an] = await Promise.all([
        graph(id + '/adsets', { fields: `id,name,status,effective_status,daily_budget,lifetime_budget,budget_remaining,optimization_goal,targeting{geo_locations,age_min,age_max},insights.date_preset(${dp}){${CAMPOS}}`, limit: '100' }),
        graph(id + '/ads', { fields: `id,name,status,effective_status,adset_id,creative{thumbnail_url,title,body},insights.date_preset(${dp}){${CAMPOS}}`, limit: '100' })
      ]);
      const lugar = (t: Record<string, any> | undefined) => {
        const g = t?.geo_locations || {};
        const l = [].concat((g.cities || []).map((x: Record<string, string>) => x.name), (g.regions || []).map((x: Record<string, string>) => x.name), (g.countries || []));
        return [l.slice(0, 4).join(', '), t?.age_min ? t.age_min + '–' + (t.age_max || '65+') + ' años' : ''].filter(Boolean).join(' · ');
      };
      return json(req, 200, {
        conjuntos: (cj.data || []).map((s: Record<string, any>) => ({ id: s.id, nombre: s.name, estado: s.status, efectivo: s.effective_status, optimiza: s.optimization_goal, publico: lugar(s.targeting), ...presupuesto(s), m: metricas(s.insights?.data?.[0]) })),
        anuncios: (an.data || []).map((a: Record<string, any>) => ({ id: a.id, nombre: a.name, estado: a.status, efectivo: a.effective_status, conjunto: a.adset_id,
          imagen: a.creative?.thumbnail_url || null, titulo: a.creative?.title || null, texto: a.creative?.body || null, m: metricas(a.insights?.data?.[0]) }))
      });
    }

    if (b.tipo === 'estado') {
      const id = String(b.id || ''), estado = String(b.estado || '');
      if (!['ACTIVE', 'PAUSED'].includes(estado)) return json(req, 400, { error: 'Estado no válido' });
      const o = await deLaCuenta(id);
      await graph(id, { status: estado }, 'POST');
      await db.from('integraciones_eventos').insert({ fuente: 'meta_ads', tipo: 'cambio', ok: true, detalle: ((estado === 'PAUSED' ? 'Pausó «' : 'Activó «') + o.name + '» · ' + (u.user.email || '')).slice(0, 1000) });
      return json(req, 200, { ok: true });
    }

    if (b.tipo === 'presupuesto') {
      const id = String(b.id || '');
      const diario = b.diario != null ? Math.round(Number(b.diario) * 100) : null;
      const total = b.total != null ? Math.round(Number(b.total) * 100) : null;
      const valor = diario ?? total;
      if (!valor || valor < 100 || valor > 10000000) return json(req, 400, { error: 'Escribe un presupuesto válido (mínimo $1).' });
      const o = await deLaCuenta(id);
      await graph(id, diario != null ? { daily_budget: String(diario) } : { lifetime_budget: String(total) }, 'POST');
      await db.from('integraciones_eventos').insert({ fuente: 'meta_ads', tipo: 'cambio', ok: true,
        detalle: ('Presupuesto ' + (diario != null ? 'diario' : 'total') + ' de «' + o.name + '» a $' + (valor / 100).toFixed(2) + ' · ' + (u.user.email || '')).slice(0, 1000) });
      return json(req, 200, { ok: true });
    }

    return json(req, 400, { error: 'Solicitud inválida' });
  } catch (e) {
    return json(req, 400, { error: (e as Error).message });
  }
});
