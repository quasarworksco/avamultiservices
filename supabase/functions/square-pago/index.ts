// Enlaces de pago con tarjeta de Square para AVA (Square Online Checkout).
// El cliente paga con tarjeta, Apple Pay, Google Pay, Cash App Pay o Afterpay (4 cuotas), según lo que Square le ofrezca.
// - Portal del cliente: { tipo: 'saldo' } paga su saldo pendiente.
// - Página pública de la factura: { tipo: 'factura', token } crea (o reutiliza) el enlace de esa factura;
//   al pagar, el cliente vuelve a su factura.
// - Panel (permiso «cobros»): { tipo: 'monto', cliente_id, monto, descripcion, caso_id?, plan_id?, factura_token? }.
// - Panel: { tipo: 'suscripcion', plan_id } enlace para que el cliente registre su tarjeta y la mensualidad se cobre sola;
//   { tipo: 'cancelar_suscripcion', plan_id } la cancela en Square.
// - { tipo: 'cancelar', id }: borra en Square el enlace y lo marca cancelado.
// - { tipo: 'verificar', cliente_id? }: pregunta a Square por los enlaces pendientes y registra los pagados
//   (respaldo por si el webhook no llega). El cron lo llama cada 10 minutos con x-cron-secret.
// Reparación de crédito NUNCA se cobra por aquí (Square no lo permite): se cobra por Zelle, transferencia o efectivo.
// Cuando el cliente paga, square-webhook registra el pago en Cobros.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const SITIO = 'https://avamultiservices.com';
const VERSION = '2025-01-23';

// Claves de integración: primero los secretos de Supabase, si no las guardadas desde el panel (Vault).
const NOMBRES = ['SQUARE_ACCESS_TOKEN', 'SQUARE_LOCATION_ID'];
let K: Record<string, string> = {};
let kHora = 0;
async function cargarClaves(db: SupabaseClient) {
  if (Date.now() - kHora < 60000) return K;
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const n: Record<string, string> = {};
  NOMBRES.forEach((x) => { n[x] = Deno.env.get(x) || v[x] || ''; });
  if (n.SQUARE_ACCESS_TOKEN !== K.SQUARE_ACCESS_TOKEN) { base = ''; ubic = ''; }
  K = n; kHora = Date.now();
  return K;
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

// La misma función sirve con la clave de producción o la de pruebas (sandbox): se detecta sola la primera vez
let base = '';
async function square(path: string, method = 'GET', body?: unknown) {
  const bases = base ? [base] : ['https://connect.squareup.com', 'https://connect.squareupsandbox.com'];
  for (const b of bases) {
    const r = await fetch(`${b}/v2/${path}`, { method, headers: { Authorization: 'Bearer ' + K.SQUARE_ACCESS_TOKEN, 'Content-Type': 'application/json', 'Square-Version': VERSION },
      body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && !base) continue;
    if (r.status === 401) throw new Error('La clave de Square no es válida.');
    if (!r.ok) throw new Error(j.errors?.[0]?.detail || 'Error de Square');
    base = b;
    return j;
  }
  throw new Error('La clave de Square no es válida.');
}

// Sucursal (location) de Square donde entra el dinero: la guardada o la primera activa de la cuenta
let ubic = '';
async function ubicacion() {
  if (K.SQUARE_LOCATION_ID) return K.SQUARE_LOCATION_ID;
  if (ubic) return ubic;
  const j = await square('locations');
  const l = (j.locations || []).find((x: Record<string, string>) => x.status === 'ACTIVE') || (j.locations || [])[0];
  if (!l) throw new Error('Tu cuenta de Square no tiene una sucursal activa.');
  ubic = l.id;
  return ubic;
}

function e164(tel: string | null) {
  const d = (tel || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return null;
}

// Métodos que se ofrecen en la página de pago de Square (cada uno sale solo si la cuenta lo tiene activo y el monto aplica)
const METODOS = { apple_pay: true, google_pay: true, cash_app_pay: true, afterpay_clearpay: true };

// El saldo con tarjeta deja fuera los casos de reparación de crédito y sus pagos
async function saldo(db: SupabaseClient, clienteId: string) {
  const [casos, pagos] = await Promise.all([
    db.from('casos').select('id,precio,servicio').eq('cliente_id', clienteId).neq('estado', 'cancelado'),
    db.from('pagos').select('monto,caso_id').eq('cliente_id', clienteId)
  ]);
  const credito = new Set((casos.data || []).filter((k) => k.servicio === 'credito').map((k) => k.id));
  const total = (casos.data || []).filter((k) => k.servicio !== 'credito').reduce((a, k) => a + Number(k.precio || 0), 0);
  const pagado = (pagos.data || []).filter((p) => !credito.has(p.caso_id)).reduce((a, p) => a + Number(p.monto), 0);
  return Math.round(Math.max(0, total - pagado) * 100) / 100;
}

// Square no acepta reparación de crédito, alivio de deudas ni asesoría de crédito: tampoco por el concepto del cobro
const PROHIBIDO = /cr[eé]dit|reducci[oó]n de deud|alivio de deud|consolidaci[oó]n de deud|debt (relief|reduction|settlement)/i;
const MSG_CREDITO = 'La reparación de crédito no se cobra con tarjeta. Cóbrala por Zelle, transferencia o efectivo.';

type Cobro = { cliente_id: string; caso_id?: string | null; plan_id?: string | null; monto: number; concepto: string; origen: 'panel' | 'portal'; autor: string | null;
  retorno?: string; recurrente?: boolean };
async function crearEnlace(db: SupabaseClient, p: Cobro) {
  const { data: c } = await db.from('clientes').select('id,nombre,apellidos,email,telefono').eq('id', p.cliente_id).maybeSingle();
  if (!c) throw new Error('Cliente no encontrado');
  const nombre = [c.nombre, c.apellidos].filter(Boolean).join(' ');
  const centavos = Math.round(p.monto * 100);
  const pre: Record<string, string> = {};
  if (c.email && /@/.test(c.email)) pre.buyer_email = c.email;
  const tel = e164(c.telefono);
  if (tel) pre.buyer_phone_number = tel;
  const loc = await ubicacion();
  const opciones: Record<string, unknown> = {
    redirect_url: p.retorno || (p.origen === 'portal' ? SITIO + '/portal/?pago=ok' : SITIO + '/pago/'),
    ask_for_shipping_address: false, allow_tipping: false, accepted_payment_methods: METODOS
  };
  let variacion: string | null = null;
  let cuerpo: Record<string, unknown>;
  if (p.recurrente) {
    // Mensualidad: un plan de suscripción propio con el monto fijo; Square cobra solo cada mes
    const plan = await square('catalog/object', 'POST', {
      idempotency_key: crypto.randomUUID(),
      object: { type: 'SUBSCRIPTION_PLAN', id: '#plan', subscription_plan_data: {
        name: p.concepto.slice(0, 200),
        subscription_plan_variations: [{ type: 'SUBSCRIPTION_PLAN_VARIATION', id: '#mensual', subscription_plan_variation_data: {
          name: ('Mensual · ' + nombre).slice(0, 200),
          phases: [{ cadence: 'MONTHLY', ordinal: 0, pricing: { type: 'STATIC', price_money: { amount: centavos, currency: 'USD' } } }]
        } }]
      } }
    });
    variacion = (plan.id_mappings || []).find((m: Record<string, string>) => m.client_object_id === '#mensual')?.object_id
      || plan.catalog_object?.subscription_plan_data?.subscription_plan_variations?.[0]?.id || null;
    if (!variacion) throw new Error('Square no creó el plan mensual.');
    opciones.subscription_plan_id = variacion;
    // Afterpay y Cash App Pay no sirven para cobros recurrentes
    opciones.accepted_payment_methods = { apple_pay: true, google_pay: true, cash_app_pay: false, afterpay_clearpay: false };
    cuerpo = { quick_pay: { name: p.concepto.slice(0, 200), price_money: { amount: centavos, currency: 'USD' }, location_id: loc } };
  } else {
    const meta: Record<string, string> = { cliente_id: c.id, origen: 'ava_crm' };
    if (p.caso_id) meta.caso_id = p.caso_id;
    if (p.plan_id) meta.plan_id = p.plan_id;
    cuerpo = { order: { location_id: loc, reference_id: c.id.slice(0, 40), metadata: meta,
      line_items: [{ name: p.concepto.slice(0, 200), quantity: '1', base_price_money: { amount: centavos, currency: 'USD' } }] } };
  }
  const pedir = (conDatos: boolean) => square('online-checkout/payment-links', 'POST', {
    idempotency_key: crypto.randomUUID(), ...cuerpo, checkout_options: opciones,
    pre_populated_data: conDatos && Object.keys(pre).length ? pre : undefined,
    payment_note: (p.concepto + (nombre ? ' · ' + nombre : '')).slice(0, 500)
  });
  let j: Record<string, any>;
  try { j = await pedir(true); } catch (e) {
    // Square rechaza un teléfono o correo que no le parece válido: el enlace se crea sin llenar esos datos
    if (!Object.keys(pre).length || /clave/.test((e as Error).message)) throw e;
    j = await pedir(false);
  }
  const l = j.payment_link || {};
  if (!l.url) throw new Error('Square no devolvió el enlace de pago.');
  const ins = await db.from('enlaces_pago').insert({ cliente_id: c.id, caso_id: p.caso_id || null, plan_id: p.plan_id || null, monto: p.monto, concepto: p.concepto.slice(0, 200),
    proveedor: 'square', orden_id: l.order_id || null, enlace_id: l.id, url: l.url, origen: p.origen, creado_por: p.origen === 'panel' ? p.autor : null,
    recurrente: !!p.recurrente, plan_variacion: variacion }).select('id').single();
  // Sin el registro, el pago no se podría unir a su cliente: se borra el enlace en Square
  if (ins.error) { await borrarEnlace(l.id); throw new Error('No se pudo guardar el enlace de pago.'); }
  return { url: l.url as string, id: ins.data.id as string };
}
async function borrarEnlace(id: string | null) {
  if (!id) return;
  try { await square('online-checkout/payment-links/' + id, 'DELETE'); } catch (_) { /* ya no existe */ }
}
// Desactiva un enlace pendiente (de Square o del sistema anterior) y lo marca cancelado
async function anular(db: SupabaseClient, e: Record<string, any>) {
  if (e.proveedor === 'square') await borrarEnlace(e.enlace_id);
  await db.from('enlaces_pago').update({ estado: 'cancelado' }).eq('id', e.id);
}

// Enlace de una factura, desde su página pública. Reutiliza el que ya tiene si sigue vigente, es de Square y es del mismo monto.
async function enlaceFactura(db: SupabaseClient, token: string) {
  const { data: f } = await db.from('facturas').select('id,numero,token,cliente_id,caso_id,concepto,monto,metodos,estado,enlace_id,casos(servicio)').eq('token', token).maybeSingle();
  if (!f || f.estado !== 'pendiente' || !(f.metodos || []).includes('tarjeta')) throw new Error('Esta factura no se puede pagar con tarjeta.');
  if ((f.casos as { servicio?: string } | null)?.servicio === 'credito' || PROHIBIDO.test(f.concepto || '')) throw new Error('Este servicio no se puede pagar con tarjeta. Paga por Zelle o en la oficina.');
  if (f.enlace_id) {
    const { data: e } = await db.from('enlaces_pago').select('id,url,monto,estado,enlace_id,proveedor').eq('id', f.enlace_id).maybeSingle();
    if (e?.estado === 'pagado') throw new Error('Esta factura ya se pagó.');
    if (e?.estado === 'pendiente' && e.proveedor === 'square' && Number(e.monto) === Number(f.monto)) return e.url;
    if (e?.estado === 'pendiente') await anular(db, e);
  }
  const n = await crearEnlace(db, { cliente_id: f.cliente_id, caso_id: f.caso_id, monto: Number(f.monto), concepto: 'Factura #' + f.numero + ' · ' + f.concepto, origen: 'portal', autor: null,
    retorno: SITIO + '/factura/?t=' + f.token + '&pago=ok' });
  await db.from('facturas').update({ enlace_id: n.id }).eq('id', f.id);
  return n.url;
}

// Mismo registro que hace square-webhook: pago en Cobros (con recibo) y enlace marcado como pagado
const hoy = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Chicago' });
async function registrarPago(db: SupabaseClient, e: Record<string, any>, p: Record<string, any>) {
  const centavos = Number(p.amount_money?.amount || 0) + Number(p.tip_money?.amount || 0);
  if (!(centavos > 0)) return false;
  const { data: ya } = await db.from('pagos').select('id').eq('pasarela_id', p.id).maybeSingle();
  let pagoId = ya?.id;
  if (!pagoId) {
    const ins = await db.from('pagos').insert({
      cliente_id: e.cliente_id, caso_id: e.caso_id, monto: centavos / 100, fecha: hoy(), metodo: 'tarjeta',
      nota: ('Pago con tarjeta (Square)' + (e.concepto ? ': ' + e.concepto : '')).slice(0, 500), pasarela_id: p.id
    }).select('id').single();
    if (ins.error && ins.error.code !== '23505') throw new Error(ins.error.message);
    pagoId = ins.data?.id || (await db.from('pagos').select('id').eq('pasarela_id', p.id).maybeSingle()).data?.id;
    await db.from('integraciones_eventos').insert({ fuente: 'square', tipo: 'pago', ok: true, detalle: ('$' + (centavos / 100).toFixed(2) + (e.concepto ? ' · ' + e.concepto : '') + ' (verificado con Square)').slice(0, 1000) });
  }
  await db.from('enlaces_pago').update({ estado: 'pagado', pago_id: pagoId || null, pagado_at: new Date().toISOString() }).eq('id', e.id);
  return true;
}
async function verificarPendientes(db: SupabaseClient, clienteId?: string) {
  let q = db.from('enlaces_pago').select('*').eq('estado', 'pendiente').eq('proveedor', 'square').eq('recurrente', false).not('orden_id', 'is', null)
    .gte('created_at', new Date(Date.now() - 45 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(100);
  if (clienteId) q = q.eq('cliente_id', clienteId);
  const { data: pend } = await q;
  if (!(pend || []).length) return 0;
  const porOrden: Record<string, Record<string, any>> = {};
  pend!.forEach((e) => { porOrden[e.orden_id] = e; });
  let registrados = 0;
  const ids = Object.keys(porOrden);
  for (let i = 0; i < ids.length; i += 100) {
    const j = await square('orders/batch-retrieve', 'POST', { location_id: await ubicacion(), order_ids: ids.slice(i, i + 100) });
    for (const o of j.orders || []) {
      for (const t of o.tenders || []) {
        if (!t.payment_id) continue;
        const pj = await square('payments/' + t.payment_id);
        if (pj.payment?.status === 'COMPLETED' && await registrarPago(db, porOrden[o.id], pj.payment)) registrados++;
      }
    }
  }
  return registrados;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  await cargarClaves(db);
  if (!K.SQUARE_ACCESS_TOKEN) return json(req, 400, { error: 'Los pagos con tarjeta todavía no están conectados.', codigo: 'no_conectado' });
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { /* */ }
  // Cron: verifica todos los enlaces pendientes
  const dado = req.headers.get('x-cron-secret');
  if (dado && dado === (await db.rpc('cron_secreto')).data) {
    try { return json(req, 200, { registrados: await verificarPendientes(db) }); } catch (e) { return json(req, 400, { error: (e as Error).message }); }
  }
  if (b.tipo === 'factura') {
    if (!/^[0-9a-f-]{36}$/i.test(String(b.token || ''))) return json(req, 400, { error: 'Factura no válida' });
    try { return json(req, 200, { url: await enlaceFactura(db, String(b.token)) }); } catch (e) { return json(req, 400, { error: (e as Error).message }); }
  }
  const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const { data: u } = await comoUsuario.auth.getUser();
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });

  try {
    if (b.tipo === 'saldo') {
      const { data: id } = await comoUsuario.rpc('mi_cliente');
      if (!id) return json(req, 403, { error: 'Sin acceso' });
      const monto = await saldo(db, id);
      if (monto < 1) return json(req, 400, { error: 'No tienes saldo pendiente para pagar con tarjeta. Los pagos de reparación de crédito se hacen por Zelle o en la oficina.' });
      return json(req, 200, { url: (await crearEnlace(db, { cliente_id: id, monto, concepto: 'Pago a AVA Multiservices', origen: 'portal', autor: u.user.id })).url });
    }

    const { data: ok } = await comoUsuario.rpc('puede', { modulo: 'cobros' });
    if (!ok) return json(req, 403, { error: 'Sin permiso' });
    if (b.tipo === 'probar') {
      const j = await square('locations');
      const ls = (j.locations || []).map((l: Record<string, any>) => ({ id: l.id, nombre: l.name, activa: l.status === 'ACTIVE', moneda: l.currency }));
      return json(req, 200, { ok: true, pruebas: base.includes('sandbox'), sucursales: ls, usada: await ubicacion() });
    }
    if (b.tipo === 'verificar') return json(req, 200, { registrados: await verificarPendientes(db, b.cliente_id ? String(b.cliente_id) : undefined) });
    if (b.tipo === 'cancelar') {
      const { data: e } = await db.from('enlaces_pago').select('id,estado,proveedor,enlace_id').eq('id', String(b.id)).maybeSingle();
      if (!e) return json(req, 404, { error: 'Enlace no encontrado' });
      if (e.estado === 'pendiente') await anular(db, e);
      return json(req, 200, { ok: true });
    }
    if (b.tipo === 'monto') {
      if (b.caso_id) {
        const { data: k } = await db.from('casos').select('servicio').eq('id', String(b.caso_id)).maybeSingle();
        if (k?.servicio === 'credito') return json(req, 400, { error: MSG_CREDITO });
      }
      if (b.plan_id) {
        const { data: pl } = await db.from('planes').select('servicio').eq('id', String(b.plan_id)).maybeSingle();
        if (pl?.servicio === 'credito') return json(req, 400, { error: MSG_CREDITO });
      }
      const monto = Math.round(Number(b.monto) * 100) / 100;
      if (!(monto >= 1 && monto <= 50000)) return json(req, 400, { error: 'Monto inválido' });
      const concepto = String(b.descripcion || 'Pago a AVA Multiservices').trim() || 'Pago a AVA Multiservices';
      if (PROHIBIDO.test(concepto)) return json(req, 400, { error: MSG_CREDITO });
      // Desde una factura: al pagar, el cliente vuelve a su factura y la ve pagada
      const ft = /^[0-9a-f-]{36}$/i.test(String(b.factura_token || '')) ? String(b.factura_token) : '';
      const n = await crearEnlace(db, { cliente_id: String(b.cliente_id), caso_id: b.caso_id ? String(b.caso_id) : null, plan_id: b.plan_id ? String(b.plan_id) : null, monto, concepto, origen: 'panel', autor: u.user.id,
        retorno: ft ? SITIO + '/factura/?t=' + ft + '&pago=ok' : undefined });
      return json(req, 200, { url: n.url, id: n.id });
    }
    if (b.tipo === 'suscripcion' || b.tipo === 'cancelar_suscripcion') {
      const { data: pl } = await db.from('planes').select('*').eq('id', String(b.plan_id)).maybeSingle();
      if (!pl) return json(req, 404, { error: 'Plan no encontrado' });
      // Enlaces para activar que nadie usó (al reenviar o cancelar dejan de funcionar; así no se suscribe dos veces)
      const pendientes = async () => {
        const { data: pend } = await db.from('enlaces_pago').select('id,enlace_id,proveedor,estado').eq('plan_id', pl.id).eq('recurrente', true).eq('estado', 'pendiente');
        for (const e of pend || []) await anular(db, e);
      };
      if (b.tipo === 'cancelar_suscripcion') {
        if (pl.square_suscripcion) {
          try { await square('subscriptions/' + pl.square_suscripcion + '/cancel', 'POST', {}); } catch (e) { if (!/cancel|not found|deactivated/i.test((e as Error).message)) throw e; }
        }
        await pendientes();
        await db.from('planes').update({ estado_cobro: 'cancelado', square_suscripcion: null }).eq('id', pl.id);
        return json(req, 200, { ok: true });
      }
      if (pl.servicio === 'credito') return json(req, 400, { error: MSG_CREDITO });
      if (!pl.activo) return json(req, 400, { error: 'El plan está pausado.' });
      if (pl.estado_cobro === 'activo' && (pl.square_suscripcion || pl.stripe_suscripcion)) return json(req, 400, { error: 'Este plan ya se cobra solo con tarjeta.' });
      await pendientes();
      const SERV: Record<string, string> = { contabilidad: 'Contabilidad mensual', plan_irs: 'Plan de pago IRS', otro: 'Mensualidad' };
      const concepto = ((SERV[pl.servicio] || 'Mensualidad') + (pl.descripcion ? ' · ' + pl.descripcion : '')).slice(0, 200);
      const n = await crearEnlace(db, { cliente_id: pl.cliente_id, plan_id: pl.id, monto: Number(pl.monto), concepto, origen: 'panel', autor: u.user.id, recurrente: true,
        retorno: SITIO + '/pago/?mensual=1' });
      await db.from('planes').update({ estado_cobro: 'pendiente' }).eq('id', pl.id);
      return json(req, 200, { url: n.url });
    }
    return json(req, 400, { error: 'Solicitud inválida' });
  } catch (e) {
    return json(req, 400, { error: (e as Error).message });
  }
});
