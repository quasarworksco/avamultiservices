// QuickBooks Online de AVA. Los cobros del CRM pasan solos a QuickBooks, en una sola dirección (CRM → QuickBooks):
//   clientes (solo los que tienen facturas o pagos), facturas desde la fecha «desde», pagos aplicados a su factura
//   y, si el pago no tiene factura, un recibo de venta (Sales Receipt).
//   Una factura cancelada en el CRM se anula en QuickBooks. Nunca se borra nada en QuickBooks.
// - GET ?code&state&realmId: Intuit vuelve aquí después de autorizar; se guardan los tokens y se regresa al panel.
// - Panel (permiso «cobros»; conectar y desconectar solo la administradora):
//   { tipo: 'conectar', sandbox? } → enlace para autorizar · 'desconectar' · 'sincronizar' · 'reporte' (ganancias del mes en QuickBooks).
// - Cron (cabecera x-cron-secret): { tipo: 'sincronizar' } cada hora.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.8';

const ORIGENES = ['https://avamultiservices.com', 'https://www.avamultiservices.com', 'http://192.0.2.2:8080'];
const FN = (Deno.env.get('SUPABASE_URL') || '') + '/functions/v1/quickbooks';
const PANEL = 'https://avamultiservices.com/admin/';
const AUTH = 'https://appcenter.intuit.com/connect/oauth2';
const TOKENS = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const REVOCAR = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
const API = { produccion: 'https://quickbooks.api.intuit.com', sandbox: 'https://sandbox-quickbooks.api.intuit.com' };
const MINOR = 'minorversion=75';
const POR_RONDA = 30;   // operaciones por ejecución (la función tiene tiempo limitado)

function cors(req: Request) {
  const origin = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(origin) ? origin : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const volver = (params: string) => new Response(null, { status: 302, headers: { Location: PANEL + '?' + params + '#/ajustes' } });

let K: Record<string, string> = {};
async function cargarClaves(db: SupabaseClient) {
  const { data } = await db.rpc('claves_integracion');
  const v = (data || {}) as Record<string, string>;
  K = { id: Deno.env.get('QB_CLIENT_ID') || v.QB_CLIENT_ID || '', secreto: Deno.env.get('QB_CLIENT_SECRET') || v.QB_CLIENT_SECRET || '' };
}
const basic = () => 'Basic ' + btoa(K.id + ':' + K.secreto);

/* ---------- Estado firmado para el regreso de Intuit (evita que alguien conecte otra empresa) ---------- */
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function firma(texto: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(K.secreto + '|ava-qb'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto))));
}
async function crearEstado(usuario: string, entorno: string) {
  const datos = b64u(new TextEncoder().encode(JSON.stringify({ u: usuario, e: entorno, t: Date.now() })));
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
  const r = await fetch(TOKENS, { method: 'POST', headers: { Authorization: basic(), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Intuit: ' + (j.error_description || j.error || r.status));
  return { access_token: j.access_token, access_expira: new Date(Date.now() + (j.expires_in - 60) * 1000).toISOString(),
    refresh_token: j.refresh_token, refresh_expira: new Date(Date.now() + (j.x_refresh_token_expires_in || 8640000) * 1000).toISOString() };
}
async function conexion(db: SupabaseClient): Promise<Conexion | null> {
  const { data: c } = await db.from('qb_conexion').select('*').eq('id', 1).maybeSingle();
  if (!c) return null;
  if (new Date(c.access_expira).getTime() < Date.now() + 120e3) {
    const t = await pedirTokens({ grant_type: 'refresh_token', refresh_token: c.refresh_token });
    await db.from('qb_conexion').update(t).eq('id', 1);
    Object.assign(c, t);
  }
  return c;
}

/* ---------- API de QuickBooks ---------- */
async function qb(c: Conexion, metodo: string, ruta: string, cuerpo?: unknown) {
  const sep = ruta.includes('?') ? '&' : '?';
  const r = await fetch(`${API[c.entorno as 'produccion' | 'sandbox']}/v3/company/${c.realm_id}/${ruta}${sep}${MINOR}`, {
    method: metodo, headers: { Authorization: 'Bearer ' + c.access_token, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(25000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = j.Fault?.Error?.[0];
    throw Object.assign(new Error('QuickBooks: ' + (e ? `${e.Message}${e.Detail ? ' · ' + e.Detail : ''}` : 'error ' + r.status)), { codigo: e?.code, status: r.status });
  }
  return j;
}
const consulta = (c: Conexion, q: string) => qb(c, 'GET', 'query?query=' + encodeURIComponent(q));
const comillas = (s: string) => String(s || '').replace(/\\/g, '').replace(/'/g, "\\'");
const limpio = (s: string, n: number) => String(s || '').replace(/[:\t\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

async function vinculo(db: SupabaseClient, tipo: string, id: string) {
  const { data } = await db.from('qb_vinculos').select('*').eq('tipo', tipo).eq('local_id', id).maybeSingle();
  return data;
}
async function guardarVinculo(db: SupabaseClient, tipo: string, id: string, qbId: string, syncToken?: string, estado?: string) {
  await db.from('qb_vinculos').upsert({ tipo, local_id: id, qb_id: String(qbId), sync_token: syncToken ?? null, estado: estado ?? null, actualizado: new Date().toISOString() });
}

// Cliente: si ya existe en QuickBooks con el mismo nombre se usa ese (no se duplica)
async function asegurarCliente(db: SupabaseClient, c: Conexion, clienteId: string) {
  const v = await vinculo(db, 'cliente', clienteId);
  if (v) return v.qb_id;
  const { data: cl } = await db.from('clientes').select('id,nombre,apellidos,email,telefono').eq('id', clienteId).maybeSingle();
  if (!cl) throw new Error('Cliente no encontrado');
  const nombre = limpio([cl.nombre, cl.apellidos].filter(Boolean).join(' ') || 'Cliente', 100);
  const ya = await consulta(c, `select Id, SyncToken from Customer where DisplayName = '${comillas(nombre)}'`);
  let cliente = ya.QueryResponse?.Customer?.[0];
  if (!cliente) {
    const datos: Record<string, unknown> = { DisplayName: nombre, GivenName: limpio(cl.nombre, 100) || undefined, FamilyName: limpio(cl.apellidos, 100) || undefined };
    if (cl.email) datos.PrimaryEmailAddr = { Address: String(cl.email).slice(0, 100) };
    if (cl.telefono) datos.PrimaryPhone = { FreeFormNumber: String(cl.telefono).slice(0, 30) };
    try { cliente = (await qb(c, 'POST', 'customer', datos)).Customer; }
    catch (e) {
      // El nombre ya lo usa un proveedor o empleado en QuickBooks: se distingue con «(cliente)»
      if ((e as any).codigo !== '6240') throw e;
      cliente = (await qb(c, 'POST', 'customer', { ...datos, DisplayName: limpio(nombre, 88) + ' (cliente)' })).Customer;
    }
  }
  await guardarVinculo(db, 'cliente', clienteId, cliente.Id, cliente.SyncToken);
  return cliente.Id as string;
}

// Producto/servicio único «Servicios AVA» para las líneas de factura (el concepto va en la descripción)
async function asegurarItem(db: SupabaseClient, c: Conexion) {
  const v = await vinculo(db, 'item', 'servicios');
  if (v) return v.qb_id;
  const ya = await consulta(c, "select Id from Item where Name = 'Servicios AVA'");
  let item = ya.QueryResponse?.Item?.[0];
  if (!item) {
    const cuentas = await consulta(c, "select Id, Name from Account where AccountType = 'Income' and Active = true");
    const L = cuentas.QueryResponse?.Account || [];
    const cuenta = L.find((a: any) => /services|servicio/i.test(a.Name)) || L[0];
    if (!cuenta) throw new Error('QuickBooks no tiene una cuenta de ingresos');
    item = (await qb(c, 'POST', 'item', { Name: 'Servicios AVA', Type: 'Service', IncomeAccountRef: { value: cuenta.Id } })).Item;
  }
  await guardarVinculo(db, 'item', 'servicios', item.Id);
  return item.Id as string;
}

/* ---------- Sincronizar ---------- */
async function sincronizar(db: SupabaseClient) {
  const c = await conexion(db);
  if (!c) return { ok: false, motivo: 'QuickBooks no está conectado' };
  if (!c.activo) return { ok: false, motivo: 'Envío a QuickBooks en pausa' };
  let ops = 0, enviados = 0;
  const errores: string[] = [];
  const desde = c.desde;
  const hecho = async (fn: () => Promise<void>, que: string) => {
    if (ops >= POR_RONDA) return;
    ops++;
    try { await fn(); enviados++; } catch (e) { errores.push(que + ': ' + (e as Error).message); }
  };
  try {
    const { data: vinc } = await db.from('qb_vinculos').select('tipo,local_id,qb_id,sync_token,estado').in('tipo', ['factura', 'pago']);
    const V = new Map((vinc || []).map((x: any) => [x.tipo + ':' + x.local_id, x]));

    // 1) Facturas nuevas (las programadas esperan a que les toque)
    const { data: facts } = await db.from('facturas').select('id,numero,cliente_id,concepto,detalle,monto,vence,estado,cuota,created_at,enviada_at,pago_id')
      .in('estado', ['pendiente', 'pagada']).gte('created_at', desde).order('created_at').limit(200);
    for (const f of facts || []) {
      if (V.has('factura:' + f.id) || !f.cliente_id || ops >= POR_RONDA) continue;
      await hecho(async () => {
        const [cid, item] = [await asegurarCliente(db, c, f.cliente_id), await asegurarItem(db, c)];
        const fecha = String(f.enviada_at || f.created_at).slice(0, 10);
        const desc = limpio([f.concepto, f.cuota ? 'cuota ' + f.cuota : ''].filter(Boolean).join(' · '), 4000);
        const inv = (await qb(c, 'POST', 'invoice', {
          CustomerRef: { value: cid }, DocNumber: String(f.numero || '').slice(0, 21), TxnDate: fecha, DueDate: f.vence || undefined,
          PrivateNote: 'Factura del CRM AVA #' + f.numero,
          Line: [{ DetailType: 'SalesItemLineDetail', Amount: Number(f.monto), Description: desc, SalesItemLineDetail: { ItemRef: { value: item }, Qty: 1, UnitPrice: Number(f.monto) } }]
        })).Invoice;
        await guardarVinculo(db, 'factura', f.id, inv.Id, inv.SyncToken, 'abierta');
        V.set('factura:' + f.id, { qb_id: inv.Id, sync_token: inv.SyncToken, estado: 'abierta' });
      }, 'Factura #' + f.numero);
    }

    // 2) Pagos nuevos: con factura → pago aplicado a esa factura; sin factura → recibo de venta (venta y cobro a la vez).
    //    Si su factura es de antes de la fecha «desde» (no está en QuickBooks), no se envía para no dejar saldos sueltos.
    const { data: pagos } = await db.from('pagos').select('id,numero,cliente_id,monto,fecha,metodo,cuota,nota').gte('fecha', desde).order('fecha').limit(200);
    const ids = (pagos || []).map((p: any) => p.id);
    const { data: fpag } = ids.length ? await db.from('facturas').select('id,pago_id,concepto').in('pago_id', ids) : { data: [] };
    const facturaDe = new Map((fpag || []).map((x: any) => [x.pago_id, x]));
    for (const p of pagos || []) {
      if (V.has('pago:' + p.id) || !p.cliente_id || Number(p.monto) <= 0 || ops >= POR_RONDA) continue;
      const fx: any = facturaDe.get(p.id), fv: any = fx ? V.get('factura:' + fx.id) : null;
      if (fx && !fv) continue;
      await hecho(async () => {
        const cid = await asegurarCliente(db, c, p.cliente_id);
        const nota = limpio('Pago del CRM AVA #' + (p.numero || '') + (p.metodo ? ' · ' + p.metodo : '') + (p.cuota ? ' · cuota ' + p.cuota : ''), 4000);
        if (fv) {
          const pay = (await qb(c, 'POST', 'payment', { CustomerRef: { value: cid }, TotalAmt: Number(p.monto), TxnDate: p.fecha, PaymentRefNum: String(p.numero || '').slice(0, 21),
            PrivateNote: nota, Line: [{ Amount: Number(p.monto), LinkedTxn: [{ TxnId: fv.qb_id, TxnType: 'Invoice' }] }] })).Payment;
          await guardarVinculo(db, 'pago', p.id, pay.Id, pay.SyncToken, 'pago');
        } else {
          const item = await asegurarItem(db, c);
          const desc = limpio(p.nota || 'Servicios AVA', 4000);
          const sr = (await qb(c, 'POST', 'salesreceipt', { CustomerRef: { value: cid }, TxnDate: p.fecha, DocNumber: ('R' + (p.numero || '')).slice(0, 21), PrivateNote: nota,
            Line: [{ DetailType: 'SalesItemLineDetail', Amount: Number(p.monto), Description: desc, SalesItemLineDetail: { ItemRef: { value: item }, Qty: 1, UnitPrice: Number(p.monto) } }] })).SalesReceipt;
          await guardarVinculo(db, 'pago', p.id, sr.Id, sr.SyncToken, 'recibo');
        }
      }, 'Pago #' + (p.numero || ''));
    }

    // 3) Facturas canceladas en el CRM que ya estaban en QuickBooks → se anulan (void), no se borran
    const abiertas = [...V.entries()].filter(([k, x]: any) => k.startsWith('factura:') && x.estado === 'abierta').map(([k]) => k.slice(8));
    if (abiertas.length) {
      const { data: canc } = await db.from('facturas').select('id,numero').in('id', abiertas.slice(0, 300)).eq('estado', 'cancelada');
      for (const f of canc || []) {
        const x: any = V.get('factura:' + f.id);
        await hecho(async () => {
          const actual = (await qb(c, 'GET', 'invoice/' + x.qb_id)).Invoice;
          const r = (await qb(c, 'POST', 'invoice?operation=void', { Id: x.qb_id, SyncToken: actual.SyncToken })).Invoice;
          await guardarVinculo(db, 'factura', f.id, x.qb_id, r?.SyncToken, 'anulada');
        }, 'Anular factura #' + f.numero);
      }
    }
  } catch (e) { errores.push((e as Error).message); }
  await db.from('qb_conexion').update({ ultimo_sync: new Date().toISOString(), ultimo_error: errores.length ? errores.slice(0, 3).join(' | ').slice(0, 900) : null,
    enviados: (c.enviados || 0) + enviados }).eq('id', 1);
  if (enviados || errores.length) await db.from('integraciones_eventos').insert({ fuente: 'quickbooks', tipo: 'sincronizar', ok: !errores.length,
    detalle: `${enviados} enviados${errores.length ? ' · ' + errores.slice(0, 2).join(' | ') : ''}`.slice(0, 1000) });
  return { ok: !errores.length, enviados, pendientes: ops >= POR_RONDA, errores: errores.slice(0, 5) };
}

/* ---------- Reporte de ganancias del mes (lo que dice QuickBooks) ---------- */
function totalDe(filas: any[], grupo: string): number | null {
  for (const f of filas || []) {
    if (f.group === grupo) return Number(f.Summary?.ColData?.[1]?.value || 0);
    const sub = f.Rows?.Row ? totalDe(f.Rows.Row, grupo) : null;
    if (sub !== null) return sub;
  }
  return null;
}
async function reporte(db: SupabaseClient) {
  const c = await conexion(db);
  if (!c) return { conectado: false };
  const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' }));
  const ini = new Date(hoy.getFullYear(), hoy.getMonth(), 1).toISOString().slice(0, 10), fin = hoy.toISOString().slice(0, 10);
  const r = await qb(c, 'GET', `reports/ProfitAndLoss?start_date=${ini}&end_date=${fin}&summarize_column_by=Total`);
  const filas = r.Rows?.Row || [];
  return { conectado: true, desde: ini, hasta: fin, ingresos: totalDe(filas, 'Income'), gastos: totalDe(filas, 'Expenses'), ganancia: totalDe(filas, 'NetIncome') };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const url = new URL(req.url);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  await cargarClaves(db);

  // Regreso de Intuit después de autorizar
  if (req.method === 'GET') {
    if (url.searchParams.get('error')) return volver('qb=cancelado');
    const code = url.searchParams.get('code'), realm = url.searchParams.get('realmId');
    const est = await leerEstado(url.searchParams.get('state') || '');
    if (!code || !realm || !est) return volver('qb=error');
    try {
      const t = await pedirTokens({ grant_type: 'authorization_code', code, redirect_uri: FN });
      const fila: Conexion = { id: 1, realm_id: realm, entorno: est.e === 'sandbox' ? 'sandbox' : 'produccion', conectado_por: est.u, conectado_at: new Date().toISOString(), activo: true, ultimo_error: null, ...t };
      try { const info = await qb(fila, 'GET', 'companyinfo/' + realm); fila.empresa = info.CompanyInfo?.CompanyName || null; } catch (_) { /* */ }
      const { data: antes } = await db.from('qb_conexion').select('realm_id').eq('id', 1).maybeSingle();
      if (antes && antes.realm_id !== realm) await db.from('qb_vinculos').delete().neq('tipo', '');   // otra empresa: se empieza de cero
      await db.from('qb_conexion').upsert(fila);
      await db.from('integraciones_eventos').insert({ fuente: 'quickbooks', tipo: 'conectado', ok: true, detalle: (fila.empresa || realm) + ' · ' + fila.entorno });
      return volver('qb=ok');
    } catch (e) {
      await db.from('integraciones_eventos').insert({ fuente: 'quickbooks', tipo: 'conectar', ok: false, detalle: String((e as Error).message).slice(0, 500) });
      return volver('qb=error');
    }
  }
  if (req.method !== 'POST') return json(req, 405, { error: 'Método no permitido' });
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch (_) { /* */ }

  // Cron
  const dado = req.headers.get('x-cron-secret');
  if (dado && dado === (await db.rpc('cron_secreto')).data) {
    if (!K.id || !K.secreto) return json(req, 200, { ok: false, motivo: 'Faltan las claves de QuickBooks' });
    return json(req, 200, await sincronizar(db));
  }

  // Panel
  const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const [{ data: u }, { data: puede }, { data: admin }] = await Promise.all([comoUsuario.auth.getUser(), comoUsuario.rpc('puede', { modulo: 'cobros' }), comoUsuario.rpc('is_admin')]);
  if (!u?.user) return json(req, 401, { error: 'Inicia sesión' });
  if (!puede) return json(req, 403, { error: 'Sin permiso' });
  if (!K.id || !K.secreto) return json(req, 200, { error: 'Faltan el Client ID y el Client Secret de QuickBooks (Ajustes → Claves de integración).' });
  try {
    if (body.tipo === 'conectar') {
      if (!admin) return json(req, 403, { error: 'Solo la administradora puede conectar QuickBooks.' });
      const q = new URLSearchParams({ client_id: K.id, response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: FN, state: await crearEstado(u.user.id, body.sandbox ? 'sandbox' : 'produccion') });
      return json(req, 200, { url: AUTH + '?' + q });
    }
    if (body.tipo === 'desconectar') {
      if (!admin) return json(req, 403, { error: 'Solo la administradora puede desconectar QuickBooks.' });
      const { data: c } = await db.from('qb_conexion').select('refresh_token').eq('id', 1).maybeSingle();
      if (c?.refresh_token) await fetch(REVOCAR, { method: 'POST', headers: { Authorization: basic(), Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ token: c.refresh_token }) }).catch(() => null);
      await db.from('qb_conexion').delete().eq('id', 1);
      await db.from('integraciones_eventos').insert({ fuente: 'quickbooks', tipo: 'desconectado', ok: true, detalle: u.user.email || '' });
      return json(req, 200, { ok: true });
    }
    if (body.tipo === 'sincronizar') return json(req, 200, await sincronizar(db));
    if (body.tipo === 'reporte') return json(req, 200, await reporte(db));
    return json(req, 400, { error: 'Acción no válida' });
  } catch (e) {
    return json(req, 200, { error: (e as Error).message });
  }
});
