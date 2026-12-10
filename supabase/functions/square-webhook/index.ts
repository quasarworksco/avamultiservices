// Webhook de Square para AVA: cuando un cliente paga con un enlace del CRM, el pago aparece solo en Cobros
// (y la factura se marca pagada con su recibo).
// Cobro automático mensual: subscription.created/updated activa o cancela el plan; cada mensualidad cobrada
// llega con invoice.payment_made; si la tarjeta falla (invoice.scheduled_charge_failed) se avisa con una tarea.
// Los pagos hechos en Square fuera del CRM (en la oficina) se avisan en Ajustes → Actividad reciente.
// Eventos a suscribir en Square: payment.created, payment.updated, refund.updated, subscription.created,
// subscription.updated, invoice.payment_made, invoice.scheduled_charge_failed.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

// Debe ser exactamente la URL registrada en Square → Webhooks (la firma se calcula con ella)
const URL_WEBHOOK = 'https://szmkcwtkorsndvmxywai.supabase.co/functions/v1/square-webhook';
const VERSION = '2025-01-23';
const enc = new TextEncoder();

let K: Record<string, string> = {};
let kHora = 0;
async function cargarClaves(db: SupabaseClient) {
  if (Date.now() - kHora < 60000) return K;
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  const n: Record<string, string> = {};
  ['SQUARE_WEBHOOK_SIGNATURE_KEY', 'SQUARE_ACCESS_TOKEN'].forEach((x) => { n[x] = Deno.env.get(x) || v[x] || ''; });
  K = n; kHora = Date.now();
  return K;
}

async function firmaValida(cuerpo: string, firma: string | null) {
  if (!K.SQUARE_WEBHOOK_SIGNATURE_KEY || !firma) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(K.SQUARE_WEBHOOK_SIGNATURE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(URL_WEBHOOK + cuerpo)));
  const esperada = btoa(String.fromCharCode(...mac));
  if (esperada.length !== firma.length) return false;
  let r = 0;
  for (let i = 0; i < esperada.length; i++) r |= esperada.charCodeAt(i) ^ firma.charCodeAt(i);
  return r === 0;
}

// Consultas a Square (producción o pruebas, según la clave)
let base = '';
async function square(path: string) {
  if (!K.SQUARE_ACCESS_TOKEN) return null;
  for (const b of base ? [base] : ['https://connect.squareup.com', 'https://connect.squareupsandbox.com']) {
    const r = await fetch(`${b}/v2/${path}`, { headers: { Authorization: 'Bearer ' + K.SQUARE_ACCESS_TOKEN, 'Square-Version': VERSION } });
    if (r.status === 401) continue;
    if (!r.ok) return null;
    base = b;
    return await r.json().catch(() => null);
  }
  return null;
}

const hoy = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Chicago' });
const dinero = (centavos: number) => '$' + (centavos / 100).toFixed(2);
async function log(db: SupabaseClient, tipo: string, ok: boolean, detalle?: string) {
  await db.from('integraciones_eventos').insert({ fuente: 'square', tipo, ok, detalle: detalle?.slice(0, 1000) || null });
}
const SERV: Record<string, string> = { contabilidad: 'Contabilidad mensual', plan_irs: 'Plan de pago IRS', otro: 'Mensualidad', credito: 'Mensualidad' };

// Pago con un enlace del CRM (pago único)
async function pagoCompletado(db: SupabaseClient, p: Record<string, any>) {
  const centavos = Number(p.amount_money?.amount || 0) + Number(p.tip_money?.amount || 0);
  if (!(centavos > 0)) return;
  const { data: ya } = await db.from('pagos').select('id').eq('pasarela_id', p.id).maybeSingle();
  if (ya) return;
  const { data: e } = p.order_id ? await db.from('enlaces_pago').select('*').eq('orden_id', p.order_id).maybeSingle() : { data: null };
  if (!e || e.recurrente) {
    // Mensualidades: se registran con invoice.payment_made (así no se cuentan dos veces)
    if (e?.recurrente) return;
    if (p.customer_id) {
      const { data: pl } = await db.from('planes').select('id').eq('square_cliente', p.customer_id).limit(1);
      if (pl?.length) return;
    }
    await log(db, 'pago_sin_vincular', true, dinero(centavos) + ' cobrado en Square fuera del CRM' + (p.buyer_email_address ? ' · ' + p.buyer_email_address : '') + '. Regístralo en Cobros si es de un cliente.');
    return;
  }
  if (e.estado === 'pagado') return;
  const ins = await db.from('pagos').insert({
    cliente_id: e.cliente_id, caso_id: e.caso_id, monto: centavos / 100, fecha: hoy(), metodo: 'tarjeta',
    nota: ('Pago con tarjeta (Square)' + (e.concepto ? ': ' + e.concepto : '')).slice(0, 500), pasarela_id: p.id
  }).select('id').single();
  if (ins.error) {
    if (ins.error.code === '23505') return; // Square avisó dos veces
    throw new Error(ins.error.message);
  }
  await db.from('enlaces_pago').update({ estado: 'pagado', pago_id: ins.data.id, pagado_at: new Date().toISOString() }).eq('id', e.id);
  await log(db, 'pago', true, dinero(centavos) + (e.concepto ? ' · ' + e.concepto : ''));
}

// El plan del CRM al que pertenece una suscripción de Square
async function planDeSuscripcion(db: SupabaseClient, subId: string, variacion?: string | null) {
  let { data: pl } = await db.from('planes').select('*, clientes(nombre,apellidos)').eq('square_suscripcion', subId).maybeSingle();
  if (pl) return { pl, enlace: null as Record<string, any> | null };
  if (!variacion) {
    const s = await square('subscriptions/' + subId);
    variacion = s?.subscription?.plan_variation_id || null;
  }
  if (!variacion) return null;
  const { data: e } = await db.from('enlaces_pago').select('*').eq('plan_variacion', variacion).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!e?.plan_id) return null;
  pl = (await db.from('planes').select('*, clientes(nombre,apellidos)').eq('id', e.plan_id).maybeSingle()).data;
  return pl ? { pl, enlace: e } : null;
}

async function suscripcion(db: SupabaseClient, s: Record<string, any>) {
  if (!s?.id) return;
  const x = await planDeSuscripcion(db, s.id, s.plan_variation_id);
  if (!x) return;
  const { pl, enlace } = x;
  if (s.status === 'CANCELED' || s.status === 'DEACTIVATED') {
    if (pl.square_suscripcion === s.id) {
      await db.from('planes').update({ estado_cobro: 'cancelado', square_suscripcion: null }).eq('id', pl.id);
      await log(db, 'cobro_automatico', false, 'Se canceló un cobro automático en Square. El plan vuelve a cobro manual.');
    }
    return;
  }
  if (pl.square_suscripcion === s.id && pl.estado_cobro === 'activo') return;
  const dia = Math.min(28, Number(new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', day: 'numeric' })));
  await db.from('planes').update({ square_suscripcion: s.id, square_cliente: s.customer_id || null, estado_cobro: 'activo', dia_cobro: dia }).eq('id', pl.id);
  if (enlace && enlace.estado !== 'pagado') await db.from('enlaces_pago').update({ estado: 'pagado', pagado_at: new Date().toISOString() }).eq('id', enlace.id);
  await log(db, 'cobro_automatico', true, 'Cobro automático activado' + (enlace?.concepto ? ': ' + enlace.concepto : '') + ' · ' + dinero(Math.round(Number(pl.monto) * 100)) + ' al mes.');
}

function totalFactura(inv: Record<string, any>) {
  return (inv.payment_requests || []).reduce((a: number, r: Record<string, any>) => a + Number(r.total_completed_amount_money?.amount || 0), 0);
}

async function mensualidadPagada(db: SupabaseClient, inv: Record<string, any>) {
  if (!inv?.subscription_id) return;
  const centavos = totalFactura(inv);
  if (!(centavos > 0)) return;
  const x = await planDeSuscripcion(db, inv.subscription_id);
  if (!x) { await log(db, 'pago_sin_vincular', true, dinero(centavos) + ' de una suscripción de Square que no está en el CRM. Regístralo en Cobros si es de un cliente.'); return; }
  const { pl } = x;
  if (pl.square_suscripcion !== inv.subscription_id) await suscripcion(db, { id: inv.subscription_id, status: 'ACTIVE', customer_id: inv.primary_recipient?.customer_id });
  const ins = await db.from('pagos').insert({
    cliente_id: pl.cliente_id, caso_id: null, monto: centavos / 100, fecha: hoy(), metodo: 'tarjeta',
    nota: ('Mensualidad con tarjeta (Square, cobro automático): ' + (SERV[pl.servicio] || 'Mensualidad') + (pl.descripcion ? ' · ' + pl.descripcion : '')).slice(0, 500),
    pasarela_id: 'sqinv_' + inv.id
  });
  if (ins.error && ins.error.code !== '23505') throw new Error(ins.error.message);
  await db.from('planes').update({ estado_cobro: 'activo' }).eq('id', pl.id);
  if (!ins.error) await log(db, 'pago', true, dinero(centavos) + ' · mensualidad de ' + [pl.clientes?.nombre, pl.clientes?.apellidos].filter(Boolean).join(' '));
}

async function mensualidadFallida(db: SupabaseClient, inv: Record<string, any>) {
  if (!inv?.subscription_id) return;
  const x = await planDeSuscripcion(db, inv.subscription_id);
  if (!x) return;
  const { pl } = x;
  const nombre = [pl.clientes?.nombre, pl.clientes?.apellidos].filter(Boolean).join(' ');
  const monto = dinero(Math.round(Number(pl.monto) * 100));
  await db.from('planes').update({ estado_cobro: 'fallido' }).eq('id', pl.id);
  await log(db, 'pago_fallido', false, 'No se pudo cobrar la mensualidad de ' + nombre + ' (' + monto + ').');
  await db.rpc('pipeline_suspender', { p_cliente: pl.cliente_id });
  const titulo = ('Tarjeta rechazada: ' + nombre + ' · ' + monto).slice(0, 200);
  const { data: ya } = await db.from('tareas').select('id').eq('titulo', titulo).eq('hecha', false).limit(1);
  if (ya?.length) return;
  const { data: duena } = await db.from('admins').select('user_id').eq('rol', 'admin').eq('activo', true).order('created_at').limit(1).maybeSingle();
  await db.from('tareas').insert({ titulo, detalle: 'El cobro automático de su mensualidad no pasó en Square. Escríbele para que actualice su tarjeta o pague por otro medio.',
    fecha: hoy(), asignada_a: duena?.user_id || null, cliente_id: pl.cliente_id, enlace: 'clientes/' + pl.cliente_id });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });
  const cuerpo = await req.text();
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  await cargarClaves(db);
  if (!(await firmaValida(cuerpo, req.headers.get('x-square-hmacsha256-signature')))) return new Response('Firma inválida', { status: 403 });
  let ev: Record<string, any> = {};
  try { ev = JSON.parse(cuerpo); } catch (_) { return new Response('JSON inválido', { status: 400 }); }
  const obj = ev.data?.object || {};
  try {
    if ((ev.type === 'payment.created' || ev.type === 'payment.updated') && obj.payment?.status === 'COMPLETED') await pagoCompletado(db, obj.payment);
    else if (ev.type === 'refund.updated' && obj.refund?.status === 'COMPLETED') await log(db, 'reembolso', true, dinero(Number(obj.refund.amount_money?.amount || 0)) + ' devuelto en Square. Ajusta el pago en Cobros.');
    else if (ev.type === 'subscription.created' || ev.type === 'subscription.updated') await suscripcion(db, obj.subscription);
    else if (ev.type === 'invoice.payment_made') await mensualidadPagada(db, obj.invoice);
    else if (ev.type === 'invoice.scheduled_charge_failed') await mensualidadFallida(db, obj.invoice);
  } catch (e) {
    await log(db, ev.type || 'error', false, (e as Error).message);
    return new Response('Error', { status: 500 }); // Square reintenta
  }
  return new Response(JSON.stringify({ recibido: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
