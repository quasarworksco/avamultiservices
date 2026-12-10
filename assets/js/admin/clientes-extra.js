/* Panel CRM — Ficha del cliente: portal, contratos con firma electrónica y planes mensuales */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var BASE = 'https://avamultiservices.com/';

  /* ---------- Portal del cliente ---------- */
  A.tarjetaPortal = function (c) {
    var card = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Portal del cliente' })]);
    sb.from('portal_accesos').select('created_at,email').eq('cliente_id', c.id).maybeSingle().then(function (r) {
      if (r.data) {
        card.appendChild(el('div', { class: 'alert ok', style: 'margin-bottom:10px' }, [A.icon('i-check', 'icon-sm'), 'Tiene acceso desde el ' + A.fecha(r.data.created_at) + ' con ' + r.data.email]));
        card.appendChild(el('p', { class: 'muted', text: 'Entra en avamultiservices.com/portal con su correo: ve la etapa de sus casos, sube documentos, firma contratos y ve sus pagos.' }));
        card.appendChild(el('button', { class: 'mini-btn danger', type: 'button', style: 'margin-top:10px', text: 'Quitar acceso', onclick: async function () {
          if (!confirm('¿Quitar el acceso al portal a ' + A.nombreDe(c) + '?')) return;
          var d = await sb.from('portal_accesos').delete().eq('cliente_id', c.id);
          A.toast(d.error ? 'No se pudo quitar.' : 'Acceso quitado.', d.error ? 'error' : '');
          if (!d.error) { card.replaceWith(A.tarjetaPortal(c)); }
        } }));
      } else {
        card.appendChild(el('p', { class: 'muted', style: 'margin-bottom:10px', text: c.email ? 'Invítalo para que vea el avance de su caso, suba documentos y firme desde su celular.' : 'Agrega el correo del cliente para poder invitarlo.' }));
        if (c.email) card.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: async function () {
          this.disabled = true;
          var res = await sb.functions.invoke('portal-invitar', { body: { cliente_id: c.id } });
          this.disabled = false;
          if (res.error) { A.toast('No se pudo enviar la invitación.', 'error'); return; }
          A.toast('Invitación al portal enviada a ' + c.email + '.');
          card.replaceWith(A.tarjetaPortal(c));
        } }, [A.icon('i-mail'), el('span', { text: 'Invitar al portal' })]));
      }
    });
    return card;
  };

  /* ---------- Contratos ---------- */
  var EST = { borrador: 'Borrador', enviado: 'Enviado para firma', firmado: 'Firmado', anulado: 'Anulado' };

  A.tarjetaContratos = function (c) {
    var card = el('div', { class: 'card' });
    async function pintar() {
      var r = await sb.from('contratos').select('id,titulo,estado,token,created_at,firmado_at,firmado_nombre').eq('cliente_id', c.id).order('created_at', { ascending: false });
      card.innerHTML = '';
      card.appendChild(el('div', { class: 'card-h' }, [el('h3', { class: 't', text: 'Contratos · ' + (r.data || []).length }), el('button', { class: 'mini-btn', type: 'button', text: 'Nuevo contrato', onclick: function () { nuevoContrato(c, pintar); } })]));
      if (!(r.data || []).length) card.appendChild(el('div', { class: 'muted', text: 'Crea el contrato desde una plantilla y envíale el enlace para que lo firme desde su celular.' }));
      (r.data || []).forEach(function (k) {
        var link = BASE + 'firmar/?t=' + k.token;
        card.appendChild(el('div', { class: 'pay', style: 'align-items:center' }, [
          el('span', null, [el('b', { text: k.titulo }), el('span', { class: 'muted', style: 'display:block;font-size:12px', text: EST[k.estado] + (k.firmado_at ? ' · ' + A.fecha(k.firmado_at) + ' por ' + k.firmado_nombre : '') })]),
          el('span', { class: 'doc-a' }, [
            k.estado === 'borrador' ? el('button', { class: 'mini-btn', type: 'button', text: 'Enviar', onclick: async function () {
              var u = await sb.from('contratos').update({ estado: 'enviado', enviado_at: new Date().toISOString() }).eq('id', k.id);
              if (u.error) { A.toast('No se pudo enviar.', 'error'); return; }
              compartir(c, link); pintar();
            } }) : null,
            k.estado === 'enviado' ? el('button', { class: 'mini-btn', type: 'button', text: 'Compartir enlace', onclick: function () { compartir(c, link); } }) : null,
            k.estado !== 'borrador' ? el('a', { class: 'mini-btn', href: link, target: '_blank', rel: 'noopener', text: k.estado === 'firmado' ? 'Ver firmado' : 'Ver' }) : el('button', { class: 'mini-btn', type: 'button', text: 'Editar', onclick: function () { editarContrato(k.id, pintar); } })
          ])
        ]));
      });
    }
    pintar();
    return card;
  };

  function compartir(c, link) {
    var tel = A.soloDigitos(c.telefono);
    var msg = 'Hola ' + c.nombre + ', aquí puedes leer y firmar tu contrato con AVA Multiservices: ' + link;
    if (navigator.clipboard) navigator.clipboard.writeText(link).catch(function () {});
    if (tel.length >= 7) window.open('https://wa.me/' + (tel.length === 10 ? '1' + tel : tel) + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
    A.toast('Enlace copiado' + (tel.length >= 7 ? ' y WhatsApp abierto.' : '.'));
  }

  async function nuevoContrato(c, alGuardar) {
    var r = await Promise.all([
      sb.from('casos').select('id,servicio,titulo,precio').eq('cliente_id', c.id).neq('estado', 'cancelado'),
      sb.from('planes').select('*').eq('cliente_id', c.id).eq('activo', true),
      A.plantillasContrato()
    ]);
    var casos = r[0].data || [], planes = r[1].data || [], plantillas = r[2].filter(function (p) { return p.activo; });
    if (!plantillas.length) { A.toast('No hay plantillas de contrato. Créalas en Formularios › Contratos.', 'error'); return; }
    var porServicio = function (sv) { return plantillas.filter(function (p) { return p.servicio === sv; })[0]; };
    var sugerida = (casos.map(function (k) { return porServicio(k.servicio); }).filter(Boolean)[0] || plantillas[0]).id;
    var pago = planes[0] ? 'El Cliente pagará ' + A.dinero(planes[0].monto) + ' mensuales, los días ' + planes[0].dia_cobro + ' de cada mes.' : (casos[0] && casos[0].precio ? 'El Cliente pagará ' + A.dinero(casos[0].precio) + ' por el servicio.' : '');
    var m = A.modal({
      titulo: 'Nuevo contrato', ok: 'Crear borrador',
      campos: [
        { k: 'plantilla', label: 'Plantilla', type: 'select', full: true, value: sugerida, options: plantillas.map(function (p) { return [p.id, p.titulo]; }) },
        { k: 'caso_id', label: 'Caso relacionado', type: 'select', full: true, options: [['', 'Ninguno']].concat(casos.map(function (k) { return [k.id, k.titulo || A.SERVICIOS[k.servicio].label]; })) },
        { k: 'pago', label: A.PREGUNTAR_CONTRATO.pago, full: true, max: 500, value: pago },
        { k: 'servicio', label: A.PREGUNTAR_CONTRATO.servicio, full: true, max: 300 },
        { k: 'monto_consulta', label: A.PREGUNTAR_CONTRATO.monto_consulta, full: true, max: 200, placeholder: 'Por ejemplo: $99' },
        { k: 'esquema_pago', label: A.PREGUNTAR_CONTRATO.esquema_pago, full: true, max: 500, placeholder: 'Por ejemplo: $150 por cada ronda de disputas, al terminar cada ronda' }
      ],
      extra: el('p', { class: 'muted', style: 'margin-top:12px;font-size:12.5px', text: 'Los datos del cliente (nombre, dirección, fecha de nacimiento, teléfono y correo) se llenan solos desde su ficha. Lo que falte queda en blanco para completarlo. Revisa las plantillas con un abogado, sobre todo la de reparación de crédito.' }),
      guardar: async function (d, aviso) {
        var p = plantillas.filter(function (x) { return x.id === d.plantilla; })[0];
        var caso = casos.filter(function (k) { return k.id === d.caso_id; })[0];
        var texto = A.llenarContrato(p.contenido, c, { pago: d.pago, servicio: d.servicio || (caso ? (caso.titulo || A.SERVICIOS[caso.servicio].label) : ''), monto_consulta: d.monto_consulta, esquema_pago: d.esquema_pago });
        var ins = await sb.from('contratos').insert({ cliente_id: c.id, caso_id: d.caso_id || null, titulo: p.titulo, contenido: texto }).select('id').single();
        if (ins.error) { A.msg(aviso, 'No se pudo crear.'); return false; }
        alGuardar();
        setTimeout(function () { editarContrato(ins.data.id, alGuardar); }, 50);
      }
    });
    // Solo se preguntan los datos que usa la plantilla elegida
    function mostrar() {
      var p = plantillas.filter(function (x) { return x.id === m.inputs.plantilla.value; })[0];
      var usa = A.variablesContrato(p && p.contenido);
      ['pago', 'servicio', 'monto_consulta', 'esquema_pago'].forEach(function (k) { m.inputs[k].closest('.field').hidden = usa.indexOf(k) === -1; });
    }
    m.inputs.plantilla.addEventListener('change', mostrar);
    mostrar();
    return m;
  }

  async function editarContrato(id, alGuardar) {
    var k = (await sb.from('contratos').select('*').eq('id', id).single()).data;
    if (!k) return;
    A.modal({
      titulo: 'Revisar contrato', ok: 'Guardar borrador',
      campos: [{ k: 'titulo', label: 'Título', full: true, value: k.titulo, max: 160, required: true }, { k: 'contenido', label: 'Texto del contrato', type: 'textarea', full: true, value: k.contenido, max: 30000, required: true }],
      guardar: async function (d, aviso) {
        var u = await sb.from('contratos').update(d).eq('id', id);
        if (u.error) { A.msg(aviso, 'No se pudo guardar.'); return false; }
        A.toast('Borrador guardado. Toca «Enviar» para mandarlo a firmar.'); alGuardar();
      },
      borrar: async function () { await sb.from('contratos').delete().eq('id', id); alGuardar(); },
      borrarTexto: 'Eliminar borrador'
    });
    var ta = document.getElementById('m-contenido');
    if (ta) {
      ta.style.minHeight = '320px';
      ta.closest('.field').appendChild(el('button', { type: 'button', class: 'link-btn', style: 'margin-top:6px', text: 'Ver cómo lo verá el cliente', onclick: function () {
        A.modal({ titulo: 'Vista previa', ok: 'Cerrar', campos: [], guardar: function () { }, extra: el('div', { class: 'fx-doc fx-modal', html: window.AVA_FORMATO(ta.value) }) });
      } }));
    }
  }

  /* ---------- Planes mensuales (cobro recurrente) ---------- */
  var SERV_PLAN = { credito: 'Reparación de crédito', contabilidad: 'Contabilidad mensual', plan_irs: 'Plan de pago IRS', otro: 'Otro' };
  var COBRO = { manual: '', pendiente: 'esperando que el cliente registre su tarjeta', activo: 'se cobra solo con tarjeta', fallido: 'el último cobro con tarjeta falló', cancelado: 'cobro con tarjeta cancelado' };

  // Crea un enlace de pago con tarjeta (Square) y lo comparte por WhatsApp con el cliente (y, si tiene correo, también por correo)
  async function enlacePago(c, cuerpo, mensaje, asunto) {
    // La ventana se abre antes de esperar al procesador de pagos para que el navegador no la bloquee
    var w = c.telefono ? window.open('', '_blank') : null;
    if (w) w.opener = null;
    var r = await sb.functions.invoke(await A.fnPagos(), { body: cuerpo });
    if (r.error) {
      if (w) w.close();
      var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ }
      A.toast(e.error || 'No se pudo crear el enlace.', 'error'); return;
    }
    var texto = mensaje + ' ' + r.data.url;
    if (w) w.location.href = A.wa(c.telefono, texto);
    else if (!c.email) { try { await navigator.clipboard.writeText(r.data.url); } catch (_) { /* */ } A.toast('Enlace copiado: el cliente no tiene teléfono.'); }
    if (c.email) correoEnlace(c, texto, asunto || 'Tu enlace de pago · AVA Multiservices', !!w);
  }
  // Se abre el correo con el mensaje listo (el navegador solo lo permite con un toque, por eso es un botón)
  function correoEnlace(c, texto, asunto, porWhatsapp) {
    var cuerpo = texto + '\n\nEl pago es seguro: se hace en la página de pago de Square y tu tarjeta no se guarda en nuestro sistema.\n\nAVA Multiservices';
    var m = A.modal({ titulo: porWhatsapp ? '¿También por correo?' : 'Enviar por correo', ok: 'Listo', campos: [],
      extra: el('div', null, [
        el('p', { class: 'muted', style: 'margin-bottom:12px;font-size:13.5px', text: (porWhatsapp ? 'Ya se abrió WhatsApp. ' : 'El cliente no tiene teléfono. ') + 'Envíale el mismo enlace a ' + c.email + ':' }),
        el('button', { class: 'btn btn-dark btn-sm', type: 'button',
          onclick: function () { m.cerrar(); A.correo({ para: c.email, asunto: asunto, texto: cuerpo.replace(/\n\nAVA Multiservices$/, ''), cliente_id: c.id || null, clase: 'cobro', titulo: 'Enviar el enlace por correo' }); } }, [A.icon('i-mail', 'icon-sm'), el('span', { text: 'Escribir el correo' })])
      ]),
      guardar: function () { } });
  }
  A.enlacePago = enlacePago;
  // Cobro automático de un plan: el de Square o el del sistema anterior
  function susc(p) { return p.square_suscripcion || p.stripe_suscripcion; }
  var verificado = {};
  A.tarjetaPlanes = function (c) {
    var card = el('div', { class: 'card' });
    async function pintar() {
      var r = await sb.from('planes').select('*').eq('cliente_id', c.id).order('created_at');
      card.innerHTML = '';
      var integ = await A.integraciones();
      card.appendChild(el('div', { class: 'card-h' }, [el('h3', { class: 't', text: 'Cobros mensuales' }), el('div', { style: 'display:flex;gap:6px' }, [
        integ.pagos && A.puede('cobros') ? el('button', { class: 'mini-btn', type: 'button', text: 'Cobrar con tarjeta', onclick: function () { cobroUnico(c, pintar); } }) : null,
        el('button', { class: 'mini-btn', type: 'button', text: 'Nuevo plan', onclick: function () { editarPlan(c, null, pintar); } })])]));
      if (!(r.data || []).length) card.appendChild(el('div', { class: 'muted', text: 'Para crédito o contabilidad: registra el cobro mensual y el sistema te recordará cada pago (y a tu cliente).' }));
      (r.data || []).forEach(function (p) {
        card.appendChild(el('button', { class: 'saldo', type: 'button', onclick: function () { editarPlan(c, p, pintar); } }, [
          el('div', null, [el('b', { text: SERV_PLAN[p.servicio] + (p.descripcion ? ' · ' + p.descripcion : '') }), el('div', { class: 'muted', text: 'Día ' + p.dia_cobro + ' de cada mes' + (p.activo ? '' : ' · pausado') + (COBRO[p.estado_cobro] ? ' · ' + COBRO[p.estado_cobro] : '') + (p.servicio === 'contabilidad' && p.activo ? ' · crea el caso del mes automáticamente' : '') })]),
          el('b', { class: p.activo ? '' : 'muted', text: A.dinero(p.monto) + '/mes' })
        ]));
        // Reparación de crédito no se cobra con tarjeta
        if (integ.pagos && A.puede('cobros') && p.servicio !== 'credito' && (p.activo || susc(p))) {
          var acc = el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin:-2px 0 10px' });
          if (susc(p)) {
            // Ya se cobra solo cada mes (o se está reintentando un cobro fallido)
            acc.appendChild(el('button', { class: 'mini-btn', type: 'button', text: 'Cancelar cobro automático', onclick: function () { cancelarAuto(p); } }));
          } else {
            acc.appendChild(el('button', { class: 'mini-btn', type: 'button', text: 'Enviar enlace de pago del mes',
              onclick: async function () {
                await enlacePago(c, { tipo: 'monto', cliente_id: c.id, plan_id: p.id, monto: Number(p.monto), descripcion: (SERV_PLAN[p.servicio] + (p.descripcion ? ' · ' + p.descripcion : '')) + ' (mensualidad)' },
                  'Hola ' + (c.nombre || '') + ', aquí puedes pagar con tarjeta tu mensualidad de ' + A.dinero(p.monto) + ':', 'Pago de tu mensualidad · AVA Multiservices');
                pintar();
              } }));
            acc.appendChild(el('button', { class: 'mini-btn', type: 'button', text: p.estado_cobro === 'pendiente' ? 'Reenviar enlace del cobro automático' : 'Activar cobro automático',
              title: 'El cliente registra su tarjeta una vez y la mensualidad se le cobra sola cada mes', onclick: async function () {
                if (p.estado_cobro !== 'pendiente' && !confirm('Se le enviará a ' + (c.nombre || 'el cliente') + ' un enlace para registrar su tarjeta. Al registrarla se le cobra ' + A.dinero(p.monto) + ' ese mismo día y después cada mes en esa fecha, sin que tengas que mandarle nada. ¿Continuar?')) return;
                await enlacePago(c, { tipo: 'suscripcion', plan_id: p.id },
                  'Hola ' + (c.nombre || '') + ', para que tu mensualidad de ' + A.dinero(p.monto) + ' se pague sola cada mes con tu tarjeta, regístrala aquí (pago seguro con Square). El primer cobro se hace al registrarla y después cada mes en la misma fecha:',
                  'Activa el pago automático de tu mensualidad · AVA Multiservices');
                pintar();
              } }));
            if (p.estado_cobro === 'pendiente') acc.appendChild(el('button', { class: 'mini-btn', type: 'button', text: 'Cancelar', onclick: function () { cancelarAuto(p); } }));
          }
          card.appendChild(acc);
        } else if (integ.pagos && p.activo && p.servicio === 'credito') {
          card.appendChild(el('div', { class: 'muted', style: 'margin:-2px 0 10px;font-size:12.5px', text: 'Reparación de crédito no se cobra con tarjeta: cóbralo por Zelle, transferencia o efectivo.' }));
        }
      });
      // Enlaces de pago enviados y si ya se pagaron
      if (A.puede('cobros')) {
        var en = await sb.from('enlaces_pago').select('*').eq('cliente_id', c.id).order('created_at', { ascending: false }).limit(5);
        if ((en.data || []).length) {
          // Si hay enlaces esperando pago, se le pregunta al procesador una vez (por si su aviso no llegó)
          if (!verificado[c.id] && en.data.some(function (e) { return e.estado === 'pendiente'; })) {
            verificado[c.id] = true;
            A.fnPagos().then(function (fn) { return sb.functions.invoke(fn, { body: { tipo: 'verificar', cliente_id: c.id } }); }).then(function (v) {
              if (v.data && v.data.registrados) { A.toast('Pago con tarjeta recibido y registrado en Cobros.', 'ok'); pintar(); }
            });
          }
          card.appendChild(el('div', { class: 'muted', style: 'margin:12px 0 4px;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase', text: 'Enlaces de pago con tarjeta' }));
          en.data.forEach(function (e) {
            var EST = { pendiente: ['pendiente', 'Esperando pago'], pagado: ['completado', 'Pagado'], cancelado: ['cancelado', 'Cancelado'] }[e.estado];
            card.appendChild(el('div', { class: 'saldo', style: 'cursor:default;flex-wrap:wrap' }, [
              el('div', { style: 'flex:1 1 180px' }, [el('b', { text: (e.concepto || 'Pago') + ' · ' + A.dinero(e.monto) }), el('div', { class: 'muted', text: 'Enviado ' + A.hace(e.created_at) + (e.pagado_at ? ' · pagado ' + A.fecha(e.pagado_at) : '') })]),
              el('div', { style: 'display:flex;gap:6px;align-items:center;flex:none' }, [
                el('span', { class: 'pill ' + EST[0], text: EST[1] }),
                e.estado === 'pendiente' ? el('button', { class: 'mini-btn', type: 'button', text: 'Copiar', onclick: function () { navigator.clipboard.writeText(e.url).then(function () { A.toast('Enlace copiado.'); }); } }) : null,
                e.estado === 'pendiente' ? el('button', { class: 'mini-btn', type: 'button', text: 'Cancelar', title: 'Desactivar el enlace: el cliente ya no podrá pagar con él', onclick: async function () {
                  if (!confirm('¿Cancelar este enlace? El cliente ya no podrá pagar con él.')) return;
                  await A.cancelarEnlace(e.id); pintar();
                } }) : null
              ])
            ]));
          });
        }
      }
    }
    async function cancelarAuto(p) {
      if (!confirm(susc(p) ? '¿Cancelar el cobro automático? Ya no se le cobrará solo cada mes; el plan vuelve a cobro manual.' : '¿Cancelar el enlace para activar el cobro automático?')) return;
      var r = await sb.functions.invoke(p.stripe_suscripcion && !p.square_suscripcion ? 'stripe-pago' : await A.fnPagos(), { body: { tipo: 'cancelar_suscripcion', plan_id: p.id } });
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } A.toast(e.error || 'No se pudo cancelar.', 'error'); return; }
      A.toast(susc(p) ? 'Cobro automático cancelado.' : 'Enlace cancelado.'); pintar();
    }
    pintar();
    return card;
  };
  function cobroUnico(c, alTerminar) {
    A.modal({
      titulo: 'Cobrar con tarjeta', ok: 'Crear enlace y enviar',
      campos: [
        { k: 'monto', label: 'Monto (USD)', type: 'number', required: true, min: '1', step: '0.01' },
        { k: 'descripcion', label: 'Concepto', max: 120, placeholder: 'Preparación de taxes 2025', full: true }
      ],
      extra: el('p', { class: 'muted', style: 'margin-top:10px;font-size:12.5px', text: 'Se abre WhatsApp con el enlace de pago seguro de Square: el cliente puede pagar con tarjeta, Apple Pay, Google Pay, Cash App Pay o Afterpay (en 4 cuotas). Cuando pague, el pago aparece solo en Cobros con su recibo. No lo uses para reparación de crédito: cóbrala por Zelle, transferencia o efectivo.' }),
      guardar: async function (d) {
        await enlacePago(c, { tipo: 'monto', cliente_id: c.id, monto: Number(d.monto), descripcion: d.descripcion || 'Pago a AVA Multiservices' },
          'Hola ' + (c.nombre || '') + ', puedes pagar ' + A.dinero(d.monto) + (d.descripcion ? ' (' + d.descripcion + ')' : '') + ' con tarjeta aquí:');
        if (alTerminar) alTerminar();
      }
    });
  }
  function editarPlan(c, p, alGuardar) {
    var nuevo = !p; p = p || {};
    A.modal({
      titulo: nuevo ? 'Nuevo cobro mensual' : 'Cobro mensual', ok: nuevo ? 'Crear' : 'Guardar',
      campos: [
        { k: 'servicio', label: 'Servicio', type: 'select', value: p.servicio || 'contabilidad', options: Object.keys(SERV_PLAN).map(function (k) { return [k, SERV_PLAN[k]]; }) },
        { k: 'monto', label: 'Monto mensual (USD)', type: 'number', required: true, min: '1', step: '0.01', value: p.monto },
        { k: 'dia_cobro', label: 'Día de cobro (1-28)', type: 'number', min: '1', step: '1', value: p.dia_cobro || 1 },
        { k: 'inicio', label: 'Desde', type: 'date', value: p.inicio || A.hoyISO() },
        { k: 'fin', label: 'Hasta (opcional)', type: 'date', value: p.fin },
        { k: 'activo', label: 'Estado', type: 'select', value: p.activo === false ? 'no' : 'si', options: [['si', 'Activo'], ['no', 'Pausado']] },
        { k: 'descripcion', label: 'Descripción', full: true, value: p.descripcion, max: 200, placeholder: 'Plan crédito 6 meses' }
      ],
      extra: el('p', { class: 'muted', style: 'margin-top:10px;font-size:12.5px', text: susc(p) ? 'Este plan se cobra solo con tarjeta cada mes. Para cambiar el monto, pausarlo o eliminarlo, primero cancela el cobro automático.' :
        'El sistema te avisa 2 días antes de cada cobro. Con los pagos con tarjeta conectados puedes enviar el enlace de pago de cada mes o activar el cobro automático: el cliente registra su tarjeta una vez y se le cobra solo.' }),
      guardar: async function (d, aviso) {
        d.activo = d.activo !== 'no';
        // El cobro automático tiene el monto fijo: se cancela antes de cambiarlo o pausar el plan
        if (susc(p) && (Number(d.monto) !== Number(p.monto) || !d.activo)) { A.msg(aviso, 'Este plan se cobra solo con tarjeta. Primero toca «Cancelar cobro automático» y luego cambia el monto o páusalo.'); return false; }
        d.dia_cobro = Math.min(28, Math.max(1, Number(d.dia_cobro) || 1));
        d.cliente_id = c.id;
        var q = nuevo ? sb.from('planes').insert(d) : sb.from('planes').update(d).eq('id', p.id);
        var r = await q;
        if (r.error) { A.msg(aviso, 'No se pudo guardar.'); return false; }
        if (nuevo && d.servicio === 'contabilidad') await sb.rpc('generar_contabilidad_mes', { p_fecha: A.hoyISO() });
        A.toast(nuevo ? 'Cobro mensual creado.' : 'Guardado.'); alGuardar();
      },
      borrar: nuevo ? null : async function () {
        if (susc(p)) { A.toast('Primero cancela el cobro automático de este plan.', 'error'); return false; }
        await sb.from('planes').delete().eq('id', p.id); alGuardar();
      }
    });
  }
})();
