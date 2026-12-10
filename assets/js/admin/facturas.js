/* Panel CRM — Cobros manuales: facturas por cobrar que se envían al cliente para que pague */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;

  // Formas de pago que se pueden ofrecer en una factura
  var FORMAS = [
    ['zelle', 'Zelle', 'al Zelle del negocio'],
    ['cashapp', 'Cash App', 'al $cashtag del negocio'],
    ['tarjeta', 'Tarjeta', 'Square: tarjeta, Apple Pay, Google Pay, Cash App Pay o Afterpay'],
    ['efectivo', 'Efectivo', 'en la oficina'],
    ['transferencia', 'Transferencia', 'bancaria'],
    ['cheque', 'Cheque', 'a nombre de AVA Multiservices']
  ];
  var NOMBRE = {}; FORMAS.forEach(function (f) { NOMBRE[f[0]] = f[1]; });
  var SITIO = /avamultiservices\.com$/.test(location.hostname) ? location.origin : 'https://avamultiservices.com';
  A.urlFactura = function (f) { return (location.hostname === '192.0.2.2' ? location.origin : SITIO) + '/factura/?t=' + f.token; };
  function negocio() { return A.recordar('ajustes_negocio', function () { return sb.from('ajustes').select('valor').eq('clave', 'negocio').maybeSingle().then(function (r) { return (r.data && r.data.valor) || {}; }); }); }
  function hoyMas(d) { var x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); }
  function vencida(f) { return f.estado === 'pendiente' && f.vence && f.vence < A.hoyISO(); }
  function mensaje(f, c) {
    return 'Hola ' + ((c && c.nombre) || '') + ', te envío la factura #' + f.numero + ' por ' + A.dinero(f.monto) + ' (' + f.concepto + ')' +
      (f.vence ? ', con vencimiento el ' + A.fecha(f.vence) : '') + '. Aquí puedes verla y ver cómo pagar: ' + A.urlFactura(f);
  }
  // Cancela un enlace de pago con tarjeta: el procesador lo desactiva para que el cliente ya no pueda pagar con él
  A.cancelarEnlace = async function (id) {
    var r = await sb.functions.invoke(await A.fnPagos(), { body: { tipo: 'cancelar', id: id } });
    if (r.error) await sb.from('enlaces_pago').update({ estado: 'cancelado' }).eq('id', id);
  };
  A.enviarFactura = function (f, c) {
    if (c && c.telefono) window.open(A.wa(c.telefono, mensaje(f, c)), '_blank', 'noopener');
    else { try { navigator.clipboard.writeText(A.urlFactura(f)); } catch (_) { /* */ } A.toast('El cliente no tiene teléfono: se copió el enlace de la factura.'); }
  };

  /* ---------- Cuotas: cobros que se envían solos más adelante ---------- */
  // Bloque «Programar los siguientes cobros» para los formularios de pago y de cobro
  var CADA = [['7', 'Cada semana'], ['14', 'Cada 2 semanas'], ['21', 'Cada 3 semanas'], ['28', 'Cada 4 semanas'], ['mes', 'Cada mes']];
  A.campoCuotas = function (titulo) {
    var on = el('input', { type: 'checkbox' });
    var monto = el('input', { class: 'input sm', type: 'number', min: '1', step: '0.01', placeholder: 'Igual a este' });
    var cada = el('select', { class: 'input sm' }, CADA.map(function (c) { return el('option', { value: c[0], text: c[1] }); }));
    cada.value = '21';
    var cuantas = el('input', { class: 'input sm', type: 'number', min: '1', max: '24', step: '1', value: '1' });
    var resumen = el('div', { class: 'muted', style: 'font-size:12.5px;grid-column:1/-1' });
    var cuerpo = el('div', { class: 'grid2', style: 'margin-top:10px', hidden: true }, [
      el('div', { class: 'field' }, [el('label', { text: 'Monto de cada cuota' }), monto]),
      el('div', { class: 'field' }, [el('label', { text: '¿Cada cuánto?' }), cada]),
      el('div', { class: 'field' }, [el('label', { text: '¿Cuántas cuotas faltan?' }), cuantas]),
      resumen
    ]);
    var api = {
      nodo: el('div', { class: 'cuotas-box' }, [el('label', { class: 'check-row' }, [on, el('span', null, [el('b', { text: titulo || 'Programar los siguientes cobros' }),
        el('small', { class: 'muted', style: 'display:block', text: 'El día que toca, la factura se envía sola por WhatsApp (o te queda la tarea para cobrar).' })])]), cuerpo]),
      activo: function () { return on.checked; },
      // Fechas de cada cuota a partir de «desde»
      plan: function (desde, montoBase) {
        var n = Math.max(1, Math.min(24, parseInt(cuantas.value, 10) || 1));
        var m = Number(monto.value) > 0 ? Number(monto.value) : Number(montoBase) || 0;
        var out = [];
        for (var i = 1; i <= n; i++) {
          var d = new Date((desde || A.hoyISO()) + 'T12:00:00');
          if (cada.value === 'mes') { var dia = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + i); d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
          else d.setDate(d.getDate() + Number(cada.value) * i);
          out.push({ fecha: d.toISOString().slice(0, 10), monto: m });
        }
        return out;
      },
      pintar: function (desde, montoBase) {
        if (!on.checked) return;
        var p = api.plan(desde, montoBase);
        resumen.textContent = p.length ? 'Se enviará' + (p.length > 1 ? 'n' : '') + ': ' + p.map(function (x) { return A.dinero(x.monto) + ' el ' + A.fecha(x.fecha); }).join(' · ') : '';
      }
    };
    on.addEventListener('change', function () { cuerpo.hidden = !on.checked; if (api.alCambiar) api.alCambiar(); });
    [monto, cada, cuantas].forEach(function (x) { x.addEventListener('input', function () { if (api.alCambiar) api.alCambiar(); }); });
    return api;
  };
  // Crea las facturas programadas; «primera» es el número de la primera cuota y «total» cuántas son en total
  A.programarCuotas = async function (base, plan, primera, total) {
    var filas = plan.map(function (x, i) {
      var vence = new Date(x.fecha + 'T12:00:00'); vence.setDate(vence.getDate() + 3);
      return { cliente_id: base.cliente_id, caso_id: base.caso_id || null, concepto: base.concepto, detalle: base.detalle || null, monto: x.monto,
        metodos: base.metodos && base.metodos.length ? base.metodos : ['zelle', 'efectivo'], estado: 'programada', enviar_el: x.fecha, vence: vence.toISOString().slice(0, 10), cuota: (primera + i) + ' de ' + total, grupo: base.grupo || null };
    });
    if (!filas.length) return true;
    var r = await sb.from('facturas').insert(filas);
    return !r.error;
  };
  // Formas de pago de una cuota. Con la tarjeta conectada (Square) lleva tarjeta: el enlace se crea cuando el cliente abre su factura
  // (reparación de crédito nunca: se cobra por Zelle, transferencia o efectivo)
  A.formasCuota = async function (casoId) {
    var res = await Promise.all([negocio(), A.integraciones(), casoId ? sb.from('casos').select('servicio').eq('id', casoId).maybeSingle() : Promise.resolve({ data: null })]);
    var neg = res[0], m = [];
    if (neg.zelle) m.push('zelle');
    if (neg.cashapp) m.push('cashapp');
    if (res[1].pagos && !(res[2].data && res[2].data.servicio === 'credito')) m.push('tarjeta');
    m.push('efectivo');
    return m;
  };

  /* ---------- Crear un cobro ---------- */
  A.nuevoCobro = async function (base, alGuardar) {
    base = base || {};
    var res = await Promise.all([A.clientesBasicos(base.cliente_id), A.integraciones(), negocio()]);
    var clientes = res[0], integ = res[1], neg = res[2];
    if (!clientes.length) { A.toast('Primero crea un cliente.', 'error'); return; }
    var checks = el('div', { class: 'check-grid' });
    FORMAS.forEach(function (f) {
      var falta = f[0] === 'tarjeta' && !integ.pagos ? 'Conecta Square en Ajustes → Integraciones para usarla' : f[0] === 'zelle' && !neg.zelle ? 'Pon el Zelle del negocio en Ajustes' : f[0] === 'cashapp' && !neg.cashapp ? 'Pon el $cashtag en Ajustes' : '';
      var inp = el('input', { type: 'checkbox', value: f[0], disabled: !!falta });
      inp.checked = !falta && (f[0] === 'zelle' || f[0] === 'efectivo');
      checks.appendChild(el('label', { class: 'check' + (falta ? ' off' : '') }, [inp, el('span', null, [f[1], el('small', { class: 'muted', style: 'display:block;font-size:11.5px', text: falta || (f[0] === 'zelle' ? neg.zelle : f[0] === 'cashapp' ? neg.cashapp : f[2]) })])]));
    });
    var cuotas = A.campoCuotas('Es en cuotas: programar los siguientes cobros');
    var m = A.modal({
      titulo: 'Nuevo cobro', ok: 'Crear factura',
      campos: [
        { k: 'cliente_id', label: 'Cliente', type: 'select', full: true, required: true, value: base.cliente_id || clientes[0].id, options: clientes.map(function (c) { return [c.id, A.nombreDe(c)]; }) },
        { k: 'caso_id', label: 'Caso / servicio (opcional)', type: 'select', full: true, options: [] },
        { k: 'concepto', label: 'Concepto', full: true, required: true, max: 300, placeholder: 'Ej.: Declaración de taxes 2025', value: base.concepto },
        { k: 'detalle', label: 'Detalle (opcional)', type: 'textarea', full: true, max: 2000, placeholder: 'Lo que incluye, cuotas, aclaraciones…' },
        { k: 'monto', label: 'Monto (USD)', type: 'number', required: true, min: '1', step: '0.01', value: base.monto },
        { k: 'vence', label: 'Pagar antes del', type: 'date', value: hoyMas(7) }
      ],
      extra: el('div', null, [el('div', { class: 'field', style: 'margin-top:16px' }, [el('div', { class: 'field-legend', text: '¿Cómo puede pagar?' }), checks]), cuotas.nodo]),
      guardar: async function (d, aviso) {
        if (!(d.monto >= 1)) { A.msg(aviso, 'Escribe un monto de al menos $1.'); return false; }
        d.metodos = Array.prototype.map.call(checks.querySelectorAll('input:checked'), function (c) { return c.value; });
        if (!d.metodos.length) { A.msg(aviso, 'Elige al menos una forma de pago.'); return false; }
        // Reparación de crédito (CROA): no se cobra antes de hacer el trabajo. Debe haber al menos una ronda de cartas enviada
        if (d.caso_id) {
          var kc = await sb.from('casos').select('servicio').eq('id', d.caso_id).maybeSingle();
          if (kc.data && kc.data.servicio === 'credito') {
            // El trabajo hecho se ve por las cartas enviadas desde el CRM o por las disputas registradas (cartas hechas en Credit Repair Cloud)
            var env = await Promise.all([sb.from('cartas_disputa').select('id', { count: 'exact', head: true }).eq('caso_id', d.caso_id).eq('estado', 'enviada'),
              sb.from('disputas').select('id', { count: 'exact', head: true }).eq('caso_id', d.caso_id)]);
            if (!(env[0].count || env[1].count)) { A.msg(aviso, 'En reparación de crédito no se puede cobrar antes de hacer el trabajo (ley CROA). Registra en el caso las disputas de la primera ronda enviada y después crea el cobro.'); return false; }
          }
        }
        var plan = cuotas.activo() ? cuotas.plan(A.hoyISO(), d.monto) : [];
        // Todas las cuotas del plan comparten un grupo: así el cliente ve el plan completo en su factura y su recibo
        if (plan.length) { d.cuota = '1 de ' + (plan.length + 1); d.grupo = crypto.randomUUID(); }
        var r = await sb.from('facturas').insert(d).select('*, clientes(id,nombre,apellidos,telefono,email)').single();
        if (r.error) { A.msg(aviso, 'No se pudo crear la factura.'); return false; }
        var f = r.data;
        if (plan.length) {
          var met = d.metodos;
          var okc = await A.programarCuotas({ cliente_id: d.cliente_id, caso_id: d.caso_id, concepto: d.concepto, detalle: d.detalle, metodos: met, grupo: d.grupo }, plan, 2, plan.length + 1);
          if (!okc) A.toast('La factura se creó, pero no se pudieron programar las demás cuotas.', 'error');
        }
        // Con tarjeta se crea el enlace de Square y queda unido a la factura (al pagarlo, la factura se marca sola)
        if (d.metodos.indexOf('tarjeta') !== -1) {
          var s = await sb.functions.invoke(await A.fnPagos(), { body: { tipo: 'monto', cliente_id: d.cliente_id, caso_id: d.caso_id, monto: Number(d.monto), descripcion: 'Factura #' + f.numero + ' · ' + d.concepto, factura_token: f.token } });
          if (s.error) {
            var e = {}; try { e = await s.error.context.json(); } catch (_) { /* */ }
            A.toast((e.error || 'No se pudo crear el enlace de tarjeta.') + ' La factura se creó sin tarjeta.', 'error');
            f.metodos = d.metodos.filter(function (x) { return x !== 'tarjeta'; });
            await sb.from('facturas').update({ metodos: f.metodos.length ? f.metodos : ['efectivo'] }).eq('id', f.id);
          } else {
            await sb.from('facturas').update({ enlace_id: s.data.id }).eq('id', f.id);
          }
        }
        A.toast('Factura #' + f.numero + ' creada' + (plan.length ? ' · ' + plan.length + ' cuota' + (plan.length === 1 ? '' : 's') + ' programada' + (plan.length === 1 ? '' : 's') : '') + '.');
        if (alGuardar) alGuardar();
        setTimeout(function () { A.verCobro(f, alGuardar); }, 50);
      }
    });
    async function casosDe(cid) {
      var r = await sb.from('casos').select('id,servicio,titulo,estado').eq('cliente_id', cid).order('created_at', { ascending: false });
      m.inputs.caso_id.innerHTML = '';
      m.inputs.caso_id.appendChild(el('option', { value: '', text: 'Sin caso' }));
      (r.data || []).forEach(function (k) { m.inputs.caso_id.appendChild(el('option', { value: k.id, text: (k.titulo || A.SERVICIOS[k.servicio].label) + (k.estado !== 'activo' ? ' (' + k.estado + ')' : '') })); });
      if (base.caso_id) m.inputs.caso_id.value = base.caso_id;
    }
    m.inputs.cliente_id.addEventListener('change', function () { casosDe(this.value); });
    m.inputs.caso_id.addEventListener('change', function () {
      var t = this.options[this.selectedIndex];
      if (this.value && !m.inputs.concepto.value) m.inputs.concepto.value = t.text.replace(/ \(.*\)$/, '');
    });
    cuotas.alCambiar = function () { cuotas.pintar(A.hoyISO(), m.inputs.monto.value); };
    m.inputs.monto.addEventListener('input', cuotas.alCambiar);
    casosDe(m.inputs.cliente_id.value);
  };

  /* ---------- Ver un cobro (factura por pagar) ---------- */
  A.verCobro = async function (f0, alCambiar) {
    var hoja = el('div', { class: 'fac' }, [el('div', { class: 'muted', style: 'padding:40px 0;text-align:center', text: 'Cargando factura…' })]);
    var acciones = el('div', { class: 'fac-acc' });
    var bg = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Factura #' + f0.numero }, [
      el('div', { class: 'modal-card fac-card' }, [
        el('div', { class: 'modal-head' }, [el('h2', { text: 'Factura #' + f0.numero }), el('button', { class: 'x', type: 'button', 'aria-label': 'Cerrar', onclick: cerrar }, [A.icon('i-x', 'icon-sm')])]),
        el('div', { class: 'modal-body' }, [hoja]), acciones
      ])
    ]);
    function cerrar() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape' && !document.querySelectorAll('.modal')[1]) cerrar(); }
    document.addEventListener('keydown', esc);
    bg.addEventListener('mousedown', function (e) { if (e.target === bg) cerrar(); });
    document.body.appendChild(bg);

    var res = await Promise.all([
      sb.from('facturas').select('*, clientes(id,nombre,apellidos,telefono,email), casos(id,servicio,titulo), enlaces_pago(url,estado), pagos(id,numero,token,monto,fecha,metodo)').eq('id', f0.id).maybeSingle(),
      negocio()
    ]);
    if (res[0].error || !res[0].data) { hoja.innerHTML = ''; hoja.appendChild(el('div', { class: 'alert warn', text: 'No se pudo cargar esta factura.' })); return; }
    var f = res[0].data, neg = res[1], c = f.clientes || {};
    var servicio = f.casos ? (f.casos.titulo || A.SERVICIOS[f.casos.servicio].label) : '';
    var est = f.estado === 'pagada' ? ['fac-ok', '✓ Pagada'] : f.estado === 'cancelada' ? ['fac-can', 'Cancelada'] : f.pausada ? ['fac-pau', '⏸ En pausa · no se envía ni se recuerda'] : f.estado === 'programada' ? ['fac-pro', 'Programada · se envía el ' + A.fecha(f.enviar_el)] : vencida(f) ? ['fac-ven', 'Vencida · por pagar'] : ['fac-pen', 'Por pagar'];
    hoja.innerHTML = '';
    hoja.appendChild(el('div', { class: 'fac-top' }, [
      el('div', null, [el('img', { src: '../assets/img/logo.svg', alt: 'AVA Multiservices', width: 85, height: 40 }), el('div', { class: 'fac-de', text: 'AVA Multiservices · Dallas, Texas' + (neg.telefono ? ' · ' + neg.telefono : '') })]),
      el('div', { class: 'fac-n' }, [el('span', { text: 'Factura' }), el('b', { text: '#' + f.numero }), el('span', { text: 'Emitida ' + A.fecha(f.created_at.slice(0, 10)) }), f.vence ? el('span', { text: 'Vence ' + A.fecha(f.vence) }) : null])
    ]));
    hoja.appendChild(el('div', { class: 'fac-para' }, [el('span', { text: 'Facturado a' }), el('b', { text: A.nombreDe(c) }),
      c.telefono || c.email ? el('div', { class: 'muted', text: [c.telefono ? String(c.telefono).replace(/^\+?1?(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3') : null, c.email].filter(Boolean).join(' · ') }) : null]));
    hoja.appendChild(el('div', { class: 'fac-tabla' }, [
      el('div', { class: 'fac-fila fac-cab' }, [el('span', { text: 'Concepto' }), el('span', { text: 'Monto' })]),
      el('div', { class: 'fac-fila' }, [el('span', null, [el('b', { text: f.concepto + (f.cuota ? ' · cuota ' + f.cuota : '') }), servicio && servicio !== f.concepto ? el('small', { text: servicio }) : null, f.detalle ? el('small', { class: 'fac-det', text: f.detalle }) : null]), el('b', { text: A.dinero(f.monto) })]),
      el('div', { class: 'fac-fila fac-total' }, [el('span', { text: f.estado === 'pagada' ? 'Total pagado' : 'Total a pagar' }), el('b', { text: A.dinero(f.monto) })])
    ]));
    if (f.pausada && f.pausa_motivo && (f.estado === 'pendiente' || f.estado === 'programada')) hoja.appendChild(el('div', { class: 'alert warn', text: f.pausa_motivo }));
    hoja.appendChild(el('div', { class: 'fac-info' }, [el('span', { class: est[0], text: est[1] }),
      f.estado === 'pagada' && f.pagos ? el('span', { text: 'Pagada el ' + A.fecha(f.pagos.fecha) + ' · ' + (A.METODOS[f.pagos.metodo] || f.pagos.metodo) }) : null]));
    // Pagos en cuotas: el mismo plan que ve el cliente en su factura
    if (f.grupo && window.AVA_PLAN) {
      var cajaPlan = el('div'); hoja.appendChild(cajaPlan);
      sb.rpc('plan_cuotas', { p_grupo: f.grupo }).then(function (pr) { var n = window.AVA_PLAN.nodo(pr.data, f.cuota); if (n) cajaPlan.appendChild(n); });
    }
    if (f.estado === 'pendiente' || f.estado === 'programada') {
      var formas = el('div', { class: 'fac-formas' }, [el('div', { class: 'fac-formas-t', text: 'Cómo pagar' })]);
      f.metodos.forEach(function (k) {
        var t = k === 'zelle' ? 'Zelle a ' + (neg.zelle || '—') : k === 'cashapp' ? 'Cash App a ' + (neg.cashapp || '—') : k === 'tarjeta' ? (f.enlaces_pago && f.enlaces_pago.estado === 'pendiente' ? 'Tarjeta con el enlace de pago (Square)' : 'Tarjeta (el cliente la paga desde su factura)') : k === 'efectivo' ? 'Efectivo en la oficina' : k === 'transferencia' ? 'Transferencia bancaria' : 'Cheque a nombre de AVA Multiservices';
        formas.appendChild(el('div', { class: 'fac-forma' }, [el('b', { text: NOMBRE[k] || k }), el('span', { class: 'muted', text: t })]));
      });
      hoja.appendChild(formas);
    }

    var url = A.urlFactura(f);
    var asunto = 'Factura #' + f.numero + ' · AVA Multiservices';
    var cuerpo = 'Hola ' + (c.nombre || '') + ',\n\nTe envío la factura #' + f.numero + ' por ' + A.dinero(f.monto) + ' (' + f.concepto + ')' + (f.vence ? ', con vencimiento el ' + A.fecha(f.vence) : '') + '.\nAquí puedes verla y ver cómo pagar:\n' + url + '\n\nAVA Multiservices';
    if (f.estado === 'pendiente' || f.estado === 'programada') {
      acciones.appendChild(f.pausada
        ? el('button', { class: 'btn btn-dark btn-sm', type: 'button', title: 'Vuelve a enviarse y a recordarse sola', onclick: function () { A.pausarCobro(f, false, function () { cerrar(); if (alCambiar) alCambiar(); }); } }, [el('span', { text: '▶ Reanudar cobro' })])
        : el('button', { class: 'btn btn-ghost btn-sm', type: 'button', title: 'No se le envía ni se le recuerda hasta que lo reanudes', onclick: function () { A.pausarCobro(f, true, function () { cerrar(); if (alCambiar) alCambiar(); }); } }, [el('span', { text: '⏸ Pausar cobro' })]));
    }
    if (f.estado === 'pendiente') {
      acciones.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { A.enviarFactura(f, c); } }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: vencida(f) ? 'Recordar por WhatsApp' : 'Enviar por WhatsApp' })]));
      if (c.email) acciones.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () {
        A.correo({ para: c.email, asunto: asunto, texto: cuerpo.replace(/\n\nAVA Multiservices$/, '').replace('\n' + url, ''), cliente_id: f.cliente_id || c.id || null, clase: 'factura', boton: { texto: 'Ver mi factura y cómo pagar', url: url }, titulo: 'Enviar la factura por correo' });
      } }, [A.icon('i-mail', 'icon-sm'), el('span', { text: vencida(f) ? 'Recordar por correo' : 'Enviar por correo' })]));
      acciones.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { navigator.clipboard.writeText(url).then(function () { A.toast('Enlace de la factura copiado.'); }, function () { A.toast('No se pudo copiar.', 'error'); }); } }, [el('span', { text: 'Copiar enlace' })]));
      acciones.appendChild(el('a', { class: 'btn btn-ghost btn-sm', href: url, target: '_blank', rel: 'noopener', title: 'Así la verá el cliente' }, [el('span', { text: 'Ver como cliente' })]));
      acciones.appendChild(el('button', { class: 'btn btn-sm btn-ok', type: 'button', onclick: function () { marcarPagada(f, function () { cerrar(); if (alCambiar) alCambiar(); }); } }, [A.icon('i-check', 'icon-sm'), el('span', { text: 'Marcar como pagada' })]));
      acciones.appendChild(el('button', { class: 'link-btn danger fac-editar', type: 'button', text: 'Cancelar cobro', onclick: async function () {
        if (!confirm('¿Cancelar la factura #' + f.numero + '? El enlace dejará de funcionar para el cliente.')) return;
        var u = await sb.from('facturas').update({ estado: 'cancelada' }).eq('id', f.id);
        if (u.error) { A.toast('No se pudo cancelar.', 'error'); return; }
        var otras = await cancelarResto(f);
        cerrar(); if (alCambiar) alCambiar();
        // El enlace de pago con tarjeta se desactiva solo si nadie deshace (eso no tiene vuelta atrás)
        A.deshacible('Cobro #' + f.numero + ' cancelado', async function () {
          var r = await sb.from('facturas').update({ estado: 'pendiente' }).eq('id', f.id); if (r.error) throw r.error;
          if (otras.length) await sb.from('facturas').update({ estado: 'programada' }).in('id', otras);
          if (alCambiar) alCambiar();
        }, { segundos: 8, alTerminar: function () { if (f.enlace_id && f.enlaces_pago && f.enlaces_pago.estado === 'pendiente') A.cancelarEnlace(f.enlace_id); } });
      } }));
    } else if (f.estado === 'programada') {
      acciones.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', title: 'No esperar a la fecha: queda por cobrar y la envías ya', onclick: async function () {
        var u = await sb.from('facturas').update({ estado: 'pendiente', enviada_at: new Date().toISOString() }).eq('id', f.id).eq('estado', 'programada');
        if (u.error) { A.toast('No se pudo cambiar.', 'error'); return; }
        f.estado = 'pendiente'; A.enviarFactura(f, c); cerrar(); if (alCambiar) alCambiar();
      } }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: 'Enviar ahora' })]));
      acciones.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () {
        A.modal({ titulo: 'Cambiar la fecha de la cuota', ok: 'Guardar', campos: [{ k: 'enviar_el', label: 'Enviar la factura el', type: 'date', required: true, value: f.enviar_el }, { k: 'monto', label: 'Monto (USD)', type: 'number', required: true, min: '1', step: '0.01', value: Number(f.monto).toFixed(2) }],
          guardar: async function (d, aviso) {
            if (d.enviar_el < A.hoyISO()) { A.msg(aviso, 'Elige hoy o una fecha futura.'); return false; }
            var v = new Date(d.enviar_el + 'T12:00:00'); v.setDate(v.getDate() + 3);
            var u = await sb.from('facturas').update({ enviar_el: d.enviar_el, monto: d.monto, vence: v.toISOString().slice(0, 10) }).eq('id', f.id);
            if (u.error) { A.msg(aviso, 'No se pudo guardar.'); return false; }
            A.toast('Cuota cambiada al ' + A.fecha(d.enviar_el) + '.'); cerrar(); if (alCambiar) alCambiar();
          } });
      } }, [el('span', { text: 'Cambiar fecha o monto' })]));
      acciones.appendChild(el('button', { class: 'link-btn danger fac-editar', type: 'button', text: 'Cancelar cuota', onclick: async function () {
        if (!confirm('¿Cancelar esta cuota? No se enviará.')) return;
        var u = await sb.from('facturas').update({ estado: 'cancelada' }).eq('id', f.id);
        if (u.error) { A.toast('No se pudo cancelar.', 'error'); return; }
        var otras = await cancelarResto(f);
        cerrar(); if (alCambiar) alCambiar();
        A.deshacible('Cuota cancelada', async function () {
          var r = await sb.from('facturas').update({ estado: 'programada' }).eq('id', f.id); if (r.error) throw r.error;
          if (otras.length) await sb.from('facturas').update({ estado: 'programada' }).in('id', otras);
          if (alCambiar) alCambiar();
        });
      } }));
    } else if (f.estado === 'pagada' && f.pagos) {
      acciones.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { A.enviarRecibo(f.pagos, c); } }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: 'Enviar comprobante de pago' })]));
      acciones.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { cerrar(); A.verFactura(f.pagos); } }, [el('span', { text: 'Ver el pago' })]));
    }
  };

  /* ---------- Marcar como pagada: registra el pago con el mismo número de factura ---------- */
  function marcarPagada(f, alTerminar) {
    var opciones = Object.keys(A.METODOS).map(function (k) { return [k, A.METODOS[k]]; });
    A.modal({
      titulo: 'Registrar el pago de la factura #' + f.numero, ok: 'Registrar pago',
      campos: [
        { k: 'monto', label: 'Monto recibido (USD)', type: 'number', required: true, min: '0.01', step: '0.01', value: Number(f.monto).toFixed(2) },
        { k: 'fecha', label: 'Fecha', type: 'date', value: A.hoyISO() },
        { k: 'metodo', label: '¿Cómo pagó?', type: 'select', value: A.METODOS[f.metodos[0]] ? f.metodos[0] : 'zelle', options: opciones }
      ],
      guardar: async function (d, aviso) {
        if (!(d.monto > 0)) { A.msg(aviso, 'Escribe el monto recibido.'); return false; }
        var p = await sb.from('pagos').insert({ numero: f.numero, cliente_id: f.cliente_id, caso_id: f.caso_id, monto: d.monto, fecha: d.fecha || A.hoyISO(), metodo: d.metodo, nota: f.concepto })
          .select('id,numero,token,monto,cliente_id,fecha,metodo').single();
        if (p.error) { A.msg(aviso, 'No se pudo registrar el pago.'); return false; }
        await sb.from('facturas').update({ estado: 'pagada', pago_id: p.data.id, pagada_at: new Date().toISOString() }).eq('id', f.id);
        if (f.enlace_id && f.enlaces_pago && f.enlaces_pago.estado === 'pendiente') await A.cancelarEnlace(f.enlace_id);
        A.toast('Factura #' + f.numero + ' pagada · ' + A.dinero(d.monto) + '.', 'ok');
        var c = f.clientes || {};
        if (c.telefono && confirm('Pago registrado. ¿Enviar el comprobante a ' + (c.nombre || 'el cliente') + ' por WhatsApp?')) A.enviarRecibo(p.data, c);
        alTerminar();
      }
    });
  }

  /* Al cancelar una cuota: ofrece cancelar también las que siguen del mismo plan (si no, quedan huérfanas y se envían). */
  async function cancelarResto(f) {
    if (!f.grupo) return [];
    var r = await sb.from('facturas').select('id,numero').eq('grupo', f.grupo).eq('estado', 'programada').neq('id', f.id);
    var ids = (r.data || []).map(function (x) { return x.id; });
    if (!ids.length || !confirm('Este plan tiene ' + ids.length + ' cuota' + (ids.length === 1 ? '' : 's') + ' más programada' + (ids.length === 1 ? '' : 's') + ' (#' + (r.data || []).map(function (x) { return x.numero; }).join(', #') + '). ¿Cancelarlas también?\n\nSi no, se le seguirán enviando en sus fechas.')) return [];
    var u = await sb.from('facturas').update({ estado: 'cancelada' }).in('id', ids);
    return u.error ? [] : ids;
  }
  /* Pausar o reanudar un cobro: si es parte de un plan, también las cuotas que siguen */
  A.pausarCobro = async function (f, pausar, alTerminar) {
    var ids = [f.id];
    if (f.grupo) {
      var r = await sb.from('facturas').select('id').eq('grupo', f.grupo).in('estado', ['pendiente', 'programada']).eq('pausada', !pausar);
      ids = (r.data || []).map(function (x) { return x.id; });
      if (ids.indexOf(f.id) === -1) ids.push(f.id);
    }
    var cambios = pausar ? { pausada: true, pausa_motivo: 'Pausada a mano' } : { pausada: false };
    if (pausar) {
      var motivo = prompt('¿Por qué lo pausas? (opcional)\nEj.: dijo que paga después, no contesta…', '');
      if (motivo === null) return;
      if (motivo.trim()) cambios.pausa_motivo = motivo.trim().slice(0, 300);
    }
    var u = await sb.from('facturas').update(cambios).in('id', ids);
    if (u.error) { A.toast('No se pudo ' + (pausar ? 'pausar.' : 'reanudar.'), 'error'); return; }
    var n = ids.length;
    A.toast(pausar ? (n === 1 ? 'Cobro en pausa: no se envía ni se recuerda.' : n + ' cuotas en pausa: no se envían ni se recuerdan.')
      : (n === 1 ? 'Cobro reanudado.' : n + ' cuotas reanudadas.') + (pausar ? '' : ' Las cuotas cuya fecha ya pasó se envían en la próxima revisión.'));
    if (alTerminar) alTerminar();
  };

  /* ---------- Lista de cobros enviados que esperan pago (en Cobros) ---------- */
  A.pintarCobrosPendientes = async function (caja, alCambiar) {
    var r = await sb.from('facturas').select('*, clientes(id,nombre,apellidos,telefono)').in('estado', ['pendiente', 'programada']).order('created_at', { ascending: false }).limit(200);
    caja.innerHTML = '';
    var todas = r.data || [];
    if (r.error || !todas.length) return 0;
    var pausadas = todas.filter(function (f) { return f.pausada; });
    var lista = todas.filter(function (f) { return f.estado === 'pendiente' && !f.pausada; });
    var prog = todas.filter(function (f) { return f.estado === 'programada' && !f.pausada; }).sort(function (a, b) { return a.enviar_el < b.enviar_el ? -1 : 1; });
    var total = lista.reduce(function (a, f) { return a + Number(f.monto); }, 0);
    var nVenc = lista.filter(vencida).length;
    var card = el('div', { class: 'card cb-enlaces cb-facturas' }, [el('div', { class: 'cb-en-h' }, [
      el('h3', { class: 't cb-t' }, [A.icon('i-receipt', 'icon-sm'), 'Facturas por cobrar · ' + lista.length + ' · ' + A.dinero(total) + (nVenc ? ' · ' + nVenc + ' vencida' + (nVenc === 1 ? '' : 's') : '')])
    ])]);
    lista.forEach(function (f) {
      var c = f.clientes || {};
      card.appendChild(el('div', { class: 'cb-en' + (vencida(f) ? ' vencida' : '') }, [
        el('span', { class: 'avatar', text: A.iniciales(A.nombreDe(c)) }),
        el('button', { class: 'cb-en-t link-fila', type: 'button', title: 'Ver la factura', onclick: function () { A.verCobro(f, alCambiar); } }, [el('b', { text: A.nombreDe(c) + ' · #' + f.numero }),
          el('div', { class: 'muted', text: f.concepto + ' · ' + (f.vence ? (vencida(f) ? 'venció el ' : 'vence el ') + A.fecha(f.vence) : 'enviada ' + A.hace(f.created_at)) + ' · ' + f.metodos.map(function (k) { return NOMBRE[k] || k; }).join(', ') })]),
        el('strong', { text: A.dinero(f.monto) }),
        el('div', { class: 'cb-en-a' }, [
          el('button', { class: 'mini-btn', type: 'button', text: 'Ver', onclick: function () { A.verCobro(f, alCambiar); } }),
          el('button', { class: 'mini-btn', type: 'button', text: vencida(f) ? 'Recordar' : 'Enviar', title: 'Enviar la factura por WhatsApp', onclick: function () { A.enviarFactura(f, c); } })
        ])
      ]));
    });
    if (!lista.length) card.appendChild(el('div', { class: 'muted', style: 'padding:6px 2px;font-size:13px', text: 'No hay facturas esperando pago.' }));
    if (prog.length) {
      card.appendChild(el('div', { class: 'cb-sub', text: 'Cuotas programadas · ' + prog.length + ' · ' + A.dinero(prog.reduce(function (a, f) { return a + Number(f.monto); }, 0)) }));
      prog.forEach(function (f) {
        var c = f.clientes || {};
        card.appendChild(el('div', { class: 'cb-en programada' }, [
          el('span', { class: 'avatar', text: A.iniciales(A.nombreDe(c)) }),
          el('button', { class: 'cb-en-t link-fila', type: 'button', title: 'Ver la cuota', onclick: function () { A.verCobro(f, alCambiar); } }, [el('b', { text: A.nombreDe(c) + (f.cuota ? ' · cuota ' + f.cuota : '') }),
            el('div', { class: 'muted', text: f.concepto + ' · se envía el ' + A.fecha(f.enviar_el) })]),
          el('strong', { text: A.dinero(f.monto) }),
          el('div', { class: 'cb-en-a' }, [el('button', { class: 'mini-btn', type: 'button', text: 'Ver', onclick: function () { A.verCobro(f, alCambiar); } })])
        ]));
      });
    }
    // En pausa: no se envían ni se recuerdan (clientes que no han pagado nada o que pidieron esperar)
    if (pausadas.length) {
      var porPlan = {};
      pausadas.forEach(function (f) { var k = f.grupo || f.id; (porPlan[k] = porPlan[k] || []).push(f); });
      var planes = Object.keys(porPlan).map(function (k) { return porPlan[k].sort(function (a, b) { return a.numero - b.numero; }); });
      var det = el('details', { class: 'cb-pausa' }, [el('summary', { class: 'cb-sub', text: '⏸ En pausa · ' + planes.length + ' cobro' + (planes.length === 1 ? '' : 's') + ' · ' + A.dinero(pausadas.reduce(function (a, f) { return a + Number(f.monto); }, 0)) + ' · no se envían ni se recuerdan' })]);
      planes.forEach(function (fs) {
        var f = fs[0], c = f.clientes || {};
        det.appendChild(el('div', { class: 'cb-en pausada' }, [
          el('span', { class: 'avatar', text: A.iniciales(A.nombreDe(c)) }),
          el('button', { class: 'cb-en-t link-fila', type: 'button', title: 'Ver la factura', onclick: function () { A.verCobro(f, alCambiar); } }, [
            el('b', { text: A.nombreDe(c) + ' · #' + fs.map(function (x) { return x.numero; }).join(', #') }),
            el('div', { class: 'muted', text: f.concepto + (fs.length > 1 ? ' · ' + fs.length + ' cuotas' : '') + (f.pausa_motivo ? ' · ' + f.pausa_motivo : '') })]),
          el('strong', { text: A.dinero(fs.reduce(function (a, x) { return a + Number(x.monto); }, 0)) }),
          el('div', { class: 'cb-en-a' }, [el('button', { class: 'mini-btn', type: 'button', text: 'Reanudar', onclick: function () {
            if (confirm('¿Reanudar el cobro de ' + A.nombreDe(c) + '? Se le volverá a enviar y recordar en sus fechas.')) A.pausarCobro(f, false, alCambiar);
          } })])
        ]));
      });
      card.appendChild(det);
    }
    caja.appendChild(card);
    return total;
  };
})();
