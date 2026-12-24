/* Panel CRM — Pipelines: I · Ventas Crédito (del lead al cliente que paga y firma), II · Ventas Servicios (taxes, LLC, inmigración, notaría…)
   y III · Crédito (de la primera disputa al graduado). Los servicios ganados siguen su avance en Casos.
   Todo lead nuevo entra a «Servicios · Lead nuevo»; al saber el servicio, crédito pasa a Ventas Crédito y lo demás sigue en Servicios.
   Las tarjetas avanzan solas con lo que pasa en el CRM (chats, citas, propuestas, pagos, contratos, disputas y reportes);
   aquí también se arrastran o se mueven con los botones de cada etapa. Si el lead responde, la secuencia automática se detiene. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;

  // [clave, nombre, qué pasa, ícono, 'auto' | 'manual']
  var PIPES = {
    venta: { n: 'I · Ventas Crédito', sub: 'Reparación de crédito, del lead al cliente que paga y firma (con llamada)', etapas: [
      ['lead', 'Lead nuevo', 'Llegó por la web, Instagram, WhatsApp o lo creaste tú. Sin mensajes.', 'i-inbox', 'manual'],
      ['conversando', 'En conversación', 'Respondió: la conversación sigue a mano', 'i-message', 'manual'],
      ['sin_respuesta', 'Nunca contestó', 'Ruta A · mensajes a las 12, 24 y 36 h', 'i-phone-off', 'auto'],
      ['info_sin_respuesta', 'Pidió info y no responde', 'Ruta B · mensajes a las 12, 24 y 36 h', 'i-file', 'auto'],
      ['seguimiento', 'Seguimiento', 'Días 2, 3, 7 y 30. Si no responde, pasa a Excluido', 'i-refresh', 'auto'],
      ['llamada', 'Llamada agendada', 'Eligió fecha y hora', 'i-phone', 'auto'],
      ['no_show', 'No llegó a la llamada', 'Ruta C · al momento, 12 h y 24 h con enlace para reagendar', 'i-clock', 'auto'],
      ['analisis', 'Análisis y propuesta', 'Revisar su caso y enviar la propuesta', 'i-gauge', 'manual'],
      ['propuesta', 'Seguimiento a la propuesta', 'Mensajes los días 2, 5 y 10; si no decide, llamada NPS', 'i-send', 'auto'],
      ['pago', 'Pago', 'Factura enviada; al pagar pasa solo a contrato', 'i-dollar', 'manual'],
      ['contrato', 'Formulario y contrato', 'Llena el formulario, sube documentos y firma', 'i-edit', 'auto'],
      ['cerrado', 'Cerrado', 'Pagó y firmó: pasa solo a III · Crédito (Disputa, ronda 1)', 'i-check', 'manual'],
      ['excluido', 'Excluido', 'No respondió o no quiere el servicio. Recibe la promoción mensual si está activa', 'i-x', 'manual']
    ] },
    servicios: { n: 'II · Ventas Servicios', sub: 'LLC, inmigración, notaría y los demás servicios (taxes tiene su propio pipeline), del lead al caso abierto', etapas: [
      ['lead', 'Lead nuevo', 'Todo lead entra aquí. Falta saber su nombre y el servicio', 'i-inbox', 'manual'],
      ['conversando', 'En conversación', 'Ya sabemos el servicio: la conversación sigue a mano', 'i-message', 'manual'],
      ['cotizacion', 'Cotización enviada', 'Le mandamos el precio. Si no contesta en 24 h pasa solo a seguimiento', 'i-send', 'manual'],
      ['seguimiento_cot', 'Seguimiento a cotización', 'Días 2, 5 y 10. Si responde vuelve a «Cotización enviada»; 5 días sin respuesta → Perdido', 'i-refresh', 'auto'],
      ['pago_inicial', 'Pago inicial', 'Aceptó: recordatorios del pago inicial (días 2 y 5)', 'i-dollar', 'auto'],
      ['documentos', 'Documentos', 'Pagó: formulario y documentos', 'i-file', 'auto'],
      ['ganado', 'Ganado', 'Se abre solo su caso en Casos', 'i-check', 'manual'],
      ['perdido', 'Perdido', 'Con motivo: precio, no respondió, lo hizo con otro, no califica u otro', 'i-x', 'manual']
    ] },
    taxes: { n: 'IV · Taxes', sub: 'Declaraciones de impuestos, del lead a la declaración aceptada por el IRS', etapas: [
      ['lead', 'Lead nuevo', 'Falta el nombre y saber qué tipo de declaración es', 'i-inbox', 'manual'],
      ['conversando', 'En conversación', 'Ya sabemos si es W-2, 1099 o negocio, y si es individual o con familia', 'i-message', 'manual'],
      ['docs_solicitados', 'Documentos solicitados', 'Ya se le mandó la lista de lo que tiene que enviar', 'i-file', 'manual'],
      ['docs_recibidos', 'Documentos recibidos', 'Todo completo para preparar. Aquí se abre solo su caso de taxes', 'i-check', 'manual'],
      ['cotizacion_pago', 'Cotización y pago', 'Precio confirmado y depósito o pago acordado. Al enviarle la factura pasa sola aquí', 'i-dollar', 'manual'],
      ['preparacion', 'En preparación', 'Estamos preparando la declaración. Al pagar pasa sola aquí', 'i-edit', 'manual'],
      ['revision_firma', 'Revisión y firma', 'El cliente revisa y firma la autorización (8879)', 'i-send', 'manual'],
      ['enviada_irs', 'Enviada al IRS', 'Esperando que el IRS la acepte', 'i-clock', 'manual'],
      ['ganado', 'Aceptada / Ganado', 'El IRS la aceptó: su caso queda completado', 'i-party', 'manual'],
      ['perdido', 'Perdido', 'Con motivo: precio, no respondió, lo hizo con otro, no califica u otro', 'i-x', 'manual']
    ] },
    credito: { n: 'III · Crédito', sub: 'Reparación de crédito, de la primera disputa al graduado', etapas: [
      ['disputa', 'Disputa', 'Preparar y enviar las cartas de la ronda', 'i-edit', 'manual'],
      ['espera', 'Período de espera', '30 días · mensajes el día 10 y el 25', 'i-clock', 'auto'],
      ['reporte3b', 'Actualización 3B', 'Comparar el reporte de los 3 burós y decidir', 'i-trending', 'auto'],
      ['estrategia', 'Revisión de estrategia', 'Interno · varias rondas sin cambios', 'i-gauge', 'manual'],
      ['monitor', 'Monitor vencido', 'Recordatorios días 2, 3, 7 y 30', 'i-refresh', 'auto'],
      ['suspendido', 'Suspendido', 'Pago fallido · vuelve solo a su etapa al pagar', 'i-x', 'auto'],
      ['graduado', 'Graduado', 'Felicitación, reseña y referidos', 'i-party', 'auto']
    ] }
  };
  // Igual que servicio_texto() de la base: cómo se nombra el servicio dentro de los mensajes
  var SRV_TXT = { taxes: 'taxes', credito: 'reparación de crédito', llc: 'LLC', inmigracion: 'trámite de inmigración', notaria: 'trámite de notaría', contabilidad: 'contabilidad', plan_irs: 'plan de pago con el IRS', franchise_tax: 'Franchise Tax' };
  var CERRADAS = ['cerrado', 'excluido', 'graduado', 'ganado', 'perdido'];
  var OBJECIONES = { precio: 'Precio', no_respondio: 'No respondió', con_otro: 'Lo hizo con otro', yo_te_aviso: 'Yo te aviso', tercero: 'Depende de un tercero', dinero: 'Tema dinero', otras_propuestas: 'Otras propuestas', no_califica: 'No califica', otra: 'Otro' };
  // Motivos de «Perdido» en Ventas Servicios (obligatorio)
  var MOTIVOS_SRV = ['precio', 'no_respondio', 'con_otro', 'no_califica', 'otra'];
  // Etapa a la que se pierde cada pipeline
  var FIN_MAL = { venta: 'excluido', servicios: 'perdido', taxes: 'perdido' };
  function serviciosNoCredito() { return A.serviciosVisibles().filter(function (k) { return k !== 'credito'; }); }
  var TIPO_ALIADO = { realtor: 'Realtor', loan_officer: 'Loan officer', otro: 'Otro aliado' };
  function leer(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function guardarPref(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
  var st = { tab: 'venta', buscar: '', servicio: '', historial: false, mes: A.hoyISO().slice(0, 7),
    vista: leer('ava_pl_vista', innerWidth <= 960 ? 'lista' : 'tablero'), compacto: leer('ava_pl_compacto', '1') === '1' };
  var ui = {};
  function etapaDe(p, e) { return PIPES[p].etapas.filter(function (y) { return y[0] === e; })[0]; }
  function nombreEtapa(p, e) { var x = etapaDe(p, e); return x ? x[1] : e; }
  function aliadosCache() { return A.recordar('aliados', function () { return sb.from('aliados').select('*').order('nombre').then(function (r) { return r.data || []; }); }); }
  function cfgPipelines() { return sb.from('ajustes').select('valor').eq('clave', 'pipelines').maybeSingle().then(function (r) { return (r.data && r.data.valor) || {}; }); }
  // «12 h», «Día 2», «Al entrar»
  /* Antes de mover una tarjeta: si la etapa nueva le manda mensajes, se pregunta en el momento.
     Responde con los cambios (con pausar: true si se mueve sin mensajes) o null si se cancela. */
  function horarioAbierto() {
    var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    var h = Number(p.hour) % 24; return p.weekday !== 'Sun' && h >= 9 && h < 19;
  }
  function preguntarEnvio(o, cambios, cfg) {
    return new Promise(function (listo) {
      var pipe = cambios.pipeline || o.pipeline, et = cambios.etapa || o.etapa, ciclo = Number(cambios.ciclo || o.ciclo || 1);
      if (et === o.etapa && pipe === o.pipeline && ciclo === Number(o.ciclo || 1)) return listo(cambios);
      var e = cfg && cfg.activo && cfg[pipe] && cfg[pipe][et];
      var pasos = e && e.auto ? (e.pasos || []).filter(function (x) { return x && (x.texto || x.texto_n || x.textos); }).sort(function (a, b) { return a.h - b.h; }) : [];
      if (!pasos.length || FIN_MAL[pipe] === et) return listo(cambios);
      var nom = (cambios.nombre || o.nombre || '').trim(), srv = cambios.servicio || o.servicio || 'credito';
      var p0 = pasos[0];
      var t = (et === 'espera' && ciclo > 1 && p0.texto_n) || (p0.textos && p0.textos[srv]) || p0.texto || '';
      t = t.replace(/\{nombre\}/g, nom.split(' ')[0] || '{nombre}').replace(/\{ronda\}/g, String(ciclo)).replace(/\{servicio\}/g, SRV_TXT[srv] || 'trámite');
      var ahora = Number(p0.h) === 0;
      var extra = el('div', { class: 'pl-preg' }, [
        el('p', { text: 'Al pasar a «' + nombreEtapa(pipe, et) + '» ' + (pasos.length === 1 ? 'le sale este mensaje' : 'le salen ' + pasos.length + ' mensajes automáticos. El primero') + (ahora ? ' ahora:' : ' en ' + cuando(p0.h).toLowerCase() + ':') }),
        el('div', { class: 'pl-agr-burbuja' }, [el('p', { text: t })]),
        ahora && !horarioAbierto() ? el('p', { class: 'muted', text: '🌙 Ahora es fuera de horario: saldría a las 9 a. m. del siguiente día hábil (lunes a sábado).' }) : null,
        el('p', { class: 'muted', text: 'Si lo mueves sin mensajes, la tarjeta queda en ⏸ pausa y no le sale nada hasta que pulses «Activar mensajes».' }),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Mover sin mensajes', onclick: function () { fin(Object.assign({}, cambios, { pausar: true })); quitar(); } })
      ]);
      var hecho = false;
      function fin(v) { if (hecho) return; hecho = true; obs.disconnect(); listo(v); }
      function quitar() { var m = extra.closest('.modal'); if (m) m.remove(); }
      A.modal({ titulo: (nom || 'Tarjeta') + ' → ' + nombreEtapa(pipe, et), ok: 'Mover y enviar', campos: [], extra: extra, guardar: function () { fin(cambios); } });
      var obs = new MutationObserver(function () { if (!document.body.contains(extra)) fin(null); });
      obs.observe(document.body, { childList: true, subtree: true });
    });
  }
  function cuando(h) { h = Number(h) || 0; return h === 0 ? 'Al entrar' : h % 24 === 0 && h >= 48 ? 'Día ' + h / 24 : h + ' h'; }
  function enTexto(ms) { var h = Math.round(ms / 36e5); return h < 1 ? 'menos de 1 h' : h < 48 ? h + ' h' : Math.round(h / 24) + ' días'; }

  A.vista('pipelines', {
    permiso: 'clientes|casos|mensajes',
    render: function (cont, partes) {
      if (partes[0] && (PIPES[partes[0]] || ['reporte', 'aliados', 'auto'].indexOf(partes[0]) !== -1)) st.tab = partes[0];
      ui.acts = el('div', { class: 'acts' });
      cont.appendChild(A.cabecera('Ventas', 'Pipelines', 'de ventas', [ui.acts]));
      ui.tabs = el('div', { class: 'tabs' });
      ui.body = el('div');
      cont.appendChild(ui.tabs); cont.appendChild(ui.body);
      pintarTabs();
    }
  });

  function pintarTabs() {
    ui.tabs.innerHTML = ''; ui.acts.innerHTML = '';
    [['venta', 'I · Ventas Crédito'], ['servicios', 'II · Ventas Servicios'], ['taxes', 'IV · Taxes'], ['credito', 'III · Crédito'], ['reporte', 'Reporte'], ['aliados', 'Aliados'], ['auto', 'Mensajes y reglas']].forEach(function (t) {
      ui.tabs.appendChild(el('button', { type: 'button', class: 'tab' + (st.tab === t[0] ? ' on' : ''), onclick: function () { st.tab = t[0]; history.replaceState(null, '', '#/pipelines/' + t[0]); pintarTabs(); } }, [t[1]]));
    });
    ui.body.innerHTML = '';
    if (PIPES[st.tab]) tablero(ui.body, st.tab);
    else ({ reporte: reporte, aliados: aliados, auto: automatizaciones })[st.tab](ui.body);
  }

  // Próximo mensaje automático de la tarjeta según la configuración
  function proximo(o, cfg) {
    var e = cfg && cfg[o.pipeline] && cfg[o.pipeline][o.etapa];
    if (!cfg || !cfg.activo || !e || !e.auto || o.estado !== 'abierta' || o.pausada) return null;
    var hechos = o.seguimientos || [], base = new Date(o.etapa_at).getTime(), desde = o.mensajes_desde ? new Date(o.mensajes_desde).getTime() : 0;
    // Los mensajes que tocaban antes de colocarla o activarla ya no salen
    var pasos = (e.pasos || []).filter(function (p) { return Number(p.h) > 0 && hechos.indexOf(Number(p.h)) === -1 && base + Number(p.h) * 36e5 > desde; }).sort(function (a, b) { return a.h - b.h; });
    if (!pasos.length) return null;
    var falta = base + pasos[0].h * 36e5 - Date.now();
    return falta > 0 ? 'Próximo mensaje en ' + enTexto(falta) + ' (' + cuando(pasos[0].h) + ')' : 'Mensaje ' + cuando(pasos[0].h) + ' en camino';
  }

  /* ---------- Tablero ---------- */
  async function tablero(box, pipe) {
    var P = PIPES[pipe];
    var buscar = el('input', { class: 'input sm search', type: 'search', placeholder: 'Buscar por nombre o teléfono…', value: st.buscar, 'aria-label': 'Buscar' });
    var hist = el('input', { type: 'checkbox' }); hist.checked = st.historial;
    var resumen = el('div', { class: 'pl-resumen' });
    // Ventas Servicios: ver todos los servicios o solo uno
    var filtroSrv = el('select', { class: 'input sm pl-srv', 'aria-label': 'Servicio' }, [el('option', { value: '', text: 'Todos los servicios' })]
      .concat(serviciosNoCredito().map(function (k) { return el('option', { value: k, text: A.SERVICIOS[k].label }); }))
      .concat([el('option', { value: '-', text: 'Sin servicio definido' })]));
    if (st.servicio && st.servicio !== '-' && !A.SERVICIOS[st.servicio]) st.servicio = '';
    filtroSrv.value = st.servicio;
    filtroSrv.addEventListener('change', function () { st.servicio = filtroSrv.value; pintar(); });
    box.appendChild(el('div', { class: 'tools pl-tools' }, [buscar, el('label', { class: 'pl-toggle' }, [hist, el('span', { text: 'Ver todo el historial (no solo los últimos 30 días de ' + (pipe === 'venta' ? 'cerrados y excluidos' : pipe === 'servicios' ? 'ganados y perdidos' : 'graduados') + ')' })]),
      pipe === 'servicios' ? filtroSrv : null,
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { colocarEnFase({ pipe: pipe }, cargar); } }, [A.icon('i-user-plus'), el('span', { text: 'Agregar cliente del CRM' })]),
      pipe !== 'credito' ? el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { nuevoLead(pipe, cargar); } }, [A.icon('i-plus'), el('span', { text: 'Nuevo lead' })]) : null]));
    box.appendChild(el('p', { class: 'muted pl-sub' }, [P.n + ' · ' + P.sub + '. ', el('span', { class: 'pl-tag auto', text: 'Automático' }), ' manda sus mensajes solo; ', el('span', { class: 'pl-tag', text: 'Manual' }), ' lo llevas tú. Las tarjetas avanzan solas y también puedes arrastrarlas. Si el lead responde, su secuencia se detiene.']));
    box.appendChild(resumen);
    // Cambiar entre tablero y lista, y encoger las etapas vacías
    var bVista = {}, compacto = el('input', { type: 'checkbox' }); compacto.checked = st.compacto;
    var lCompacto = el('label', { class: 'pl-toggle' }, [compacto, el('span', { text: 'Encoger etapas vacías' })]);
    var vistaSel = el('div', { class: 'pl-vistas', role: 'group', 'aria-label': 'Vista' }, [['tablero', 'Tablero', 'i-grid'], ['lista', 'Lista', 'i-list']].map(function (v) {
      return (bVista[v[0]] = el('button', { type: 'button', class: 'pl-vista', 'data-v': v[0], onclick: function () { st.vista = v[0]; guardarPref('ava_pl_vista', v[0]); tab.scrollLeft = 0; pintar(); } }, [A.icon(v[2]), el('span', { text: v[1] })]));
    }));
    compacto.addEventListener('change', function () { st.compacto = compacto.checked; guardarPref('ava_pl_compacto', compacto.checked ? '1' : '0'); pintar(); });
    box.appendChild(el('div', { class: 'pl-barra' }, [vistaSel, lCompacto]));
    // Mapa de etapas: saltar a una etapa o soltar ahí una tarjeta para moverla sin desplazarse
    var flechaI = el('button', { type: 'button', class: 'pl-flecha', 'aria-label': 'Etapas anteriores', onclick: function () { tab.scrollBy({ left: -tab.clientWidth * 0.8, behavior: 'smooth' }); } }, [A.icon('i-chevron-left')]);
    var flechaD = el('button', { type: 'button', class: 'pl-flecha', 'aria-label': 'Etapas siguientes', onclick: function () { tab.scrollBy({ left: tab.clientWidth * 0.8, behavior: 'smooth' }); } }, [A.icon('i-chevron-right')]);
    var mapa = el('div', { class: 'pl-mapa' });
    var nav = el('div', { class: 'pl-nav' }, [flechaI, mapa, flechaD]);
    box.appendChild(nav);
    var tab = el('div', { class: 'pl-board' });
    box.appendChild(tab);
    // Al arrastrar cerca de un borde, el tablero se desplaza solo
    tab.addEventListener('dragover', function (ev) {
      var r = tab.getBoundingClientRect(), z = 80;
      if (ev.clientX < r.left + z) tab.scrollLeft -= 22; else if (ev.clientX > r.right - z) tab.scrollLeft += 22;
    });
    var marcar = null;
    tab.addEventListener('scroll', function () { cancelAnimationFrame(marcar); marcar = requestAnimationFrame(marcarVisibles); }, { passive: true });
    function marcarVisibles() {
      if (st.vista !== 'tablero') return;
      var l = tab.scrollLeft, r = l + tab.clientWidth;
      tab.querySelectorAll('.pl-col').forEach(function (c) {
        var chip = mapa.querySelector('[data-etapa="' + c.dataset.etapa + '"]'); if (!chip) return;
        chip.classList.toggle('vis', c.offsetLeft + c.offsetWidth - 30 > l && c.offsetLeft + 30 < r);
      });
      var v = mapa.querySelector('.pl-chipe.vis');
      if (v && (v.offsetLeft < mapa.scrollLeft || v.offsetLeft > mapa.scrollLeft + mapa.clientWidth - 60)) mapa.scrollTo({ left: v.offsetLeft - 6, behavior: 'smooth' });
      flechaI.disabled = l <= 2; flechaD.disabled = r >= tab.scrollWidth - 2;
    }
    function irA(etapa) {
      var c = tab.querySelector('[data-etapa="' + etapa + '"]'); if (!c) return;
      if (st.vista === 'lista') { c.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      c.classList.add('abierta');
      tab.scrollTo({ left: Math.max(0, c.offsetLeft - 8), behavior: 'smooth' });
      c.classList.remove('brilla'); void c.offsetWidth; c.classList.add('brilla');
    }
    var lista = [], cfg = {}, equipo = await A.equipo();
    var eqNom = {}; equipo.forEach(function (m) { eqNom[m.user_id] = m.nombre || m.email; });

    async function cargar() {
      var q = sb.from('oportunidades').select('*').eq('pipeline', pipe).order('etapa_at', { ascending: false }).limit(1500);
      if (!st.historial) q = q.or('estado.eq.abierta,cerrada_at.gte.' + new Date(Date.now() - 30 * 864e5).toISOString());
      var r = await Promise.all([q, cfgPipelines()]);
      lista = r[0].data || []; cfg = r[1];
      pintar();
    }
    function pintar() {
      var t = st.buscar.trim().toLowerCase(), dig = t.replace(/\D/g, '');
      var vis = lista.filter(function (o) { return pipe !== 'servicios' || !st.servicio || (st.servicio === '-' ? !o.servicio : o.servicio === st.servicio); }).filter(function (o) { return !t || (o.nombre || '').toLowerCase().indexOf(t) !== -1 || (dig.length >= 3 && (o.telefono || '').replace(/\D/g, '').indexOf(dig) !== -1); });
      var sl = tab.scrollLeft;
      tab.innerHTML = ''; mapa.innerHTML = '';
      tab.className = st.vista === 'lista' ? 'pl-lista' : 'pl-board';
      Object.keys(bVista).forEach(function (k) { bVista[k].classList.toggle('on', st.vista === k); bVista[k].setAttribute('aria-pressed', st.vista === k ? 'true' : 'false'); });
      lCompacto.hidden = st.vista !== 'tablero';
      var abiertas = vis.filter(function (o) { return o.estado === 'abierta'; });
      var total = abiertas.reduce(function (a, o) { return a + Number(o.valor || 0); }, 0);
      resumen.innerHTML = '';
      resumen.appendChild(el('span', null, [el('b', { text: abiertas.length }), ' abiertas']));
      if (total) resumen.appendChild(el('span', null, [el('b', { text: A.dinero(total) }), ' en juego']));
      var auto = abiertas.filter(function (o) { return proximo(o, cfg); }).length;
      if (auto) resumen.appendChild(el('span', null, [el('b', { text: auto }), ' con mensajes programados']));
      if (cfg && cfg.activo === false) resumen.appendChild(el('span', { class: 'pl-apagado', text: 'Automatizaciones apagadas' }));
      P.etapas.forEach(function (e, i) {
        var deEtapa = vis.filter(function (o) { return o.etapa === e[0]; });
        var suma = deEtapa.filter(function (o) { return o.estado === 'abierta'; }).reduce(function (a, o) { return a + Number(o.valor || 0); }, 0);
        var ce = cfg && cfg[pipe] && cfg[pipe][e[0]];
        var esAuto = !!(ce && ce.auto && (ce.pasos || []).length);
        var chip = el('button', { type: 'button', class: 'pl-chipe' + (deEtapa.length ? '' : ' cero'), 'data-etapa': e[0], title: e[1] + ' · ' + e[2], onclick: function () { irA(e[0]); } },
          [el('i', { text: i + 1 }), el('span', { text: e[1] }), el('b', { text: deEtapa.length })]);
        soltable(chip, e[0]);
        mapa.appendChild(chip);
        if (st.vista === 'lista') { tab.appendChild(grupo(e, i, deEtapa, esAuto, suma)); return; }
        var col = el('div', { class: 'pl-col' + (CERRADAS.indexOf(e[0]) !== -1 ? ' fin' : '') + (st.compacto && !deEtapa.length ? ' vacia' : ''), 'data-etapa': e[0] }, [
          el('button', { type: 'button', class: 'pl-col-mini', title: e[1] + ' · sin tarjetas', onclick: function () { col.classList.add('abierta'); } }, [el('span', { class: 'pl-n', text: i + 1 }), el('span', { class: 'pl-mini-t', text: e[1] }), el('span', { class: 'pl-cnt', text: '0' })]),
          el('div', { class: 'pl-col-h' }, [el('span', { class: 'pl-n', text: i + 1 }), el('div', null, [el('b', { text: e[1] }), el('small', { text: e[2] }),
            el('span', { class: 'pl-tag' + (esAuto ? ' auto' : ''), text: esAuto ? 'Automático' : 'Manual' })]),
            el('span', { class: 'pl-cnt', text: deEtapa.length })]),
          suma ? el('div', { class: 'pl-suma', text: A.dinero(suma) }) : null
        ]);
        var cuerpo = el('div', { class: 'pl-cards' });
        deEtapa.forEach(function (o) { cuerpo.appendChild(tarjeta(o)); });
        if (!deEtapa.length) cuerpo.appendChild(el('div', { class: 'pl-vacio', text: 'Sin tarjetas' }));
        col.appendChild(cuerpo);
        soltable(col, e[0]);
        tab.appendChild(col);
      });
      if (st.vista === 'tablero') { tab.scrollLeft = sl; marcarVisibles(); }
      nav.classList.toggle('lista', st.vista === 'lista');
    }
    function soltable(nodo, etapa) {
      nodo.addEventListener('dragover', function (ev) { ev.preventDefault(); nodo.classList.add('sobre'); });
      nodo.addEventListener('dragleave', function () { nodo.classList.remove('sobre'); });
      nodo.addEventListener('drop', function (ev) {
        ev.preventDefault(); nodo.classList.remove('sobre');
        var id = ev.dataTransfer.getData('text/plain'), o = lista.filter(function (x) { return x.id === id; })[0];
        if (o && o.etapa !== etapa) mover(o, etapa);
      });
    }
    // Vista de lista: cada etapa con sus tarjetas y un selector para cambiar de etapa sin arrastrar
    function grupo(e, i, deEtapa, esAuto, suma) {
      var g = el('section', { class: 'pl-grupo' + (deEtapa.length ? '' : ' vacio'), 'data-etapa': e[0] }, [
        el('div', { class: 'pl-grupo-h' }, [el('span', { class: 'pl-n', text: i + 1 }), el('b', { text: e[1] }), el('small', { class: 'muted', text: e[2] }),
          el('span', { class: 'pl-tag' + (esAuto ? ' auto' : ''), text: esAuto ? 'Automático' : 'Manual' }),
          suma ? el('span', { class: 'pl-valor', text: A.dinero(suma) }) : null, el('span', { class: 'pl-cnt', text: deEtapa.length })])
      ]);
      deEtapa.forEach(function (o) {
        var dias = Math.floor((Date.now() - new Date(o.etapa_at).getTime()) / 864e5);
        var s = el('select', { class: 'input sm pl-mover', 'aria-label': 'Mover a otra etapa' }, PIPES[pipe].etapas.map(function (x, j) { return el('option', { value: x[0], text: (j + 1) + '. ' + x[1] }); }));
        s.value = o.etapa;
        s.addEventListener('click', function (ev) { ev.stopPropagation(); });
        s.addEventListener('change', function () { if (s.value !== o.etapa) mover(o, s.value); });
        var fila = el('div', { class: 'pl-fila' + (o.estado !== 'abierta' ? ' cerrada' : ''), role: 'button', tabindex: '0', onclick: function () { detalle(o, cargar); } }, [
          el('div', { class: 'pl-fila-n' }, [el('b', { text: o.nombre || 'Sin nombre' }), el('small', { class: 'muted', text: [o.telefono, o.servicio && A.SERVICIOS[o.servicio] ? A.SERVICIOS[o.servicio].corto : '', dias === 0 ? 'hoy en esta etapa' : dias + (dias === 1 ? ' día' : ' días') + ' aquí'].filter(Boolean).join(' · ') })]),
          o.valor ? el('span', { class: 'pl-valor', text: A.dinero(o.valor) }) : null,
          s]);
        fila.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target === fila) detalle(o, cargar); });
        g.appendChild(fila);
      });
      return g;
    }
    function tarjeta(o) {
      var dias = Math.floor((Date.now() - new Date(o.etapa_at).getTime()) / 864e5);
      var prox = proximo(o, cfg);
      var c = el('button', { type: 'button', class: 'pl-card' + (o.estado !== 'abierta' ? ' cerrada ' + o.estado : '') + (o.pausada && o.estado === 'abierta' ? ' pausada' : ''), draggable: 'true', onclick: function () { detalle(o, cargar); } }, [
        el('div', { class: 'pl-card-h' }, [el('b', { text: o.nombre || 'Sin nombre' }), o.valor ? el('span', { class: 'pl-valor', text: A.dinero(o.valor) }) : null]),
        el('div', { class: 'pl-chips' }, [
          o.pausada && o.estado === 'abierta' ? el('span', { class: 'pl-chip pausa', title: 'Sin mensajes automáticos hasta que la actives', text: '⏸ En pausa' }) : null,
          o.servicio && A.SERVICIOS[o.servicio] && pipe === 'servicios' ? el('span', { class: 'chip-s', 'data-svc': o.servicio }, [el('i'), A.SERVICIOS[o.servicio].corto]) : null,
          o.origen ? el('span', { class: 'pl-chip', text: A.ORIGENES[o.origen] || o.origen }) : null,
          o.objecion ? el('span', { class: 'pl-chip obj', text: OBJECIONES[o.objecion] }) : null,
          pipe === 'credito' ? el('span', { class: 'pl-chip', text: 'Ronda ' + (o.ciclo || 1) }) : null,
          pipe === 'credito' && o.sin_cambios ? el('span', { class: 'pl-chip obj', text: o.sin_cambios + ' sin cambios' }) : null,
          o.etapa === 'espera' && o.estado === 'abierta' ? el('span', { class: 'pl-chip', text: 'Día ' + Math.min(dias + 1, 30) + ' de ' + (cfg.espera_dias || 30) }) : null,
          o.estado === 'ganada' ? el('span', { class: 'pl-chip ok', text: o.pipeline === 'credito' ? 'Graduado' : 'Ganado' }) : o.estado === 'perdida' ? el('span', { class: 'pl-chip mal', text: o.pipeline === 'venta' ? 'Excluido' : o.pipeline === 'servicios' ? 'Perdido' : 'Cancelado' }) : null
        ]),
        prox ? el('div', { class: 'pl-prox', text: prox }) : null,
        el('div', { class: 'pl-card-f muted' }, [el('span', { text: dias === 0 ? 'Hoy en esta etapa' : dias + (dias === 1 ? ' día' : ' días') + ' en esta etapa' }),
          el('span', { class: 'pl-resp' + (o.asignado_a ? '' : ' sin'), title: 'Responsable', text: o.asignado_a && eqNom[o.asignado_a] ? '👤 ' + eqNom[o.asignado_a].split(' ')[0] : 'Sin responsable' })])
      ]);
      // En rojo: lleva demasiados días en la misma etapa sin mensajes por salir
      if (dias >= (Number(cfg.quieta_dias) || 7) && o.estado === 'abierta' && !prox && ['espera', 'graduado', 'cerrado', 'ganado'].indexOf(o.etapa) === -1) { c.classList.add('quieta'); c.title = 'Lleva ' + dias + ' días en esta etapa'; }
      c.addEventListener('dragstart', function (ev) { ev.dataTransfer.setData('text/plain', o.id); c.classList.add('arrastrando'); });
      c.addEventListener('dragend', function () { c.classList.remove('arrastrando'); });
      return c;
    }
    async function mover(o, etapa) {
      if (FIN_MAL[pipe] === etapa) { perder(o, o.objecion, cargar); return; }
      if (o.etapa === 'lead' && etapa !== 'lead' && !(o.nombre || '').trim()) { A.toast('Primero escribe el nombre del cliente (abre la tarjeta).', 'error'); pintar(); return; }
      var camb = await preguntarEnvio(o, { etapa: etapa }, cfg);
      if (!camb) { pintar(); return; }
      var antes = { etapa: o.etapa, estado: o.estado, pausada: !!o.pausada };
      o.etapa = etapa; o.etapa_at = new Date().toISOString(); o.seguimientos = []; pintar();
      var u = await sb.from('oportunidades').update(camb).eq('id', o.id).select('*').single();
      if (u.error) { o.etapa = antes.etapa; pintar(); A.toast(errorTarjeta(u.error), 'error'); return; }
      Object.assign(o, u.data); pintar();
      if ((etapa === 'ganado' || etapa === 'cerrado') && A.sorpresaVenta) A.sorpresaVenta(o.nombre);
      A.deshacible((o.nombre || 'Tarjeta') + ' → ' + nombreEtapa(pipe, etapa), async function () {
        // Vuelve como estaba (en pausa si lo estaba). Los mensajes que ya le salieron de esa etapa no se repiten.
        var r = await sb.from('oportunidades').update({ etapa: antes.etapa, estado: antes.estado, pausar: antes.pausada }).eq('id', o.id); if (r.error) throw r.error;
        cargar();
      });
    }
    var espera = null;
    buscar.addEventListener('input', function () { clearTimeout(espera); espera = setTimeout(function () { st.buscar = buscar.value; pintar(); }, 150); });
    hist.addEventListener('change', function () { st.historial = hist.checked; cargar(); });
    await cargar();
    var canal = sb.channel('pl-' + pipe + '-' + Date.now()).on('postgres_changes', { event: '*', schema: 'public', table: 'oportunidades' }, function () {
      if (!document.body.contains(tab)) { sb.removeChannel(canal); return; }
      clearTimeout(espera); espera = setTimeout(cargar, 400);
    }).subscribe();
  }

  function errorTarjeta(e) {
    var m = (e && e.message) || '';
    return /Falta el nombre/.test(m) ? 'Primero escribe el nombre del cliente.' : /duplicate|oportunidades_conv_uidx/.test(m) ? 'Ese chat ya tiene una tarjeta abierta en ese pipeline.' : 'No se pudo mover la tarjeta.';
  }

  /* ---------- Botones de cada etapa ---------- */
  // [texto, cambios a guardar (o función que los calcula), mensaje]
  function accionesDe(o, cfg) {
    var sc = Number(cfg.estrategia_sin_cambios) || 3;
    if (o.pipeline === 'taxes') {
      var T = {
        lead: [['Ya sé qué declaración es → en conversación', { etapa: 'conversando' }]],
        conversando: [['Le mandé la lista → documentos solicitados', { etapa: 'docs_solicitados' }]],
        docs_solicitados: [['Mandó todo → documentos recibidos', { etapa: 'docs_recibidos' }]],
        docs_recibidos: [['Precio confirmado → cotización y pago', { etapa: 'cotizacion_pago' }]],
        cotizacion_pago: [['Pagó o dejó depósito → en preparación', { etapa: 'preparacion' }]],
        preparacion: [['Lista → revisión y firma (8879)', { etapa: 'revision_firma' }]],
        revision_firma: [['Firmó → enviada al IRS', { etapa: 'enviada_irs' }]],
        enviada_irs: [['El IRS la aceptó → Ganado', { etapa: 'ganado' }]],
        perdido: [['Retomar conversación', { etapa: 'conversando' }]]
      };
      return o.estado === 'abierta' || o.etapa === 'perdido' ? (T[o.etapa] || []) : [];
    }
    if (o.pipeline === 'servicios') {
      var S = {
        lead: [['Ya sé el servicio → en conversación', { etapa: 'conversando' }]],
        conversando: [['Cotización enviada', { etapa: 'cotizacion' }]],
        cotizacion: [['No contesta → seguimiento (días 2, 5 y 10)', { etapa: 'seguimiento_cot' }], ['Aceptó → pago inicial', { etapa: 'pago_inicial' }]],
        seguimiento_cot: [['Respondió → cotización', { etapa: 'cotizacion' }], ['Aceptó → pago inicial', { etapa: 'pago_inicial' }]],
        pago_inicial: [['Pagó → documentos', { etapa: 'documentos' }]],
        documentos: [['Todo listo → Ganado (abre el caso)', { etapa: 'ganado' }]],
        perdido: [['Retomar conversación', { etapa: 'conversando' }]]
      };
      return o.estado === 'abierta' || o.etapa === 'perdido' ? (S[o.etapa] || []) : [];
    }
    var M = {
      lead: [['Nunca contestó → Ruta A', { etapa: 'sin_respuesta' }], ['Ya respondió', { etapa: 'conversando' }]],
      conversando: [['Pidió info y no responde → Ruta B', { etapa: 'info_sin_respuesta' }], ['Agendó llamada', { etapa: 'llamada' }], ['Pasar a análisis', { etapa: 'analisis' }]],
      sin_respuesta: [['Respondió', { etapa: 'conversando' }]],
      info_sin_respuesta: [['Respondió', { etapa: 'conversando' }]],
      seguimiento: [['Respondió', { etapa: 'conversando' }]],
      llamada: [['No llegó → Ruta C', { etapa: 'no_show' }], ['Llamada hecha → análisis', { etapa: 'analisis' }]],
      no_show: [['Reagendó', { etapa: 'llamada' }], ['Respondió', { etapa: 'conversando' }]],
      analisis: [['Propuesta enviada', { etapa: 'propuesta' }]],
      propuesta: [['Aceptó → pago', { etapa: 'pago' }]],
      pago: [['Pagó → formulario y contrato', { etapa: 'contrato' }]],
      contrato: [['Firmó y completó todo → cerrar', { etapa: 'cerrado' }]],
      excluido: [['Retomar conversación', { etapa: 'conversando' }]],
      disputa: [['Ronda ' + (o.ciclo || 1) + ' enviada → espera', { etapa: 'espera' }]],
      espera: [['Llegó el reporte → actualización 3B', { etapa: 'reporte3b' }]],
      reporte3b: [
        ['Quedan cuentas · hubo cambios → ronda ' + ((o.ciclo || 1) + 1), { etapa: 'disputa', ciclo: (o.ciclo || 1) + 1, sin_cambios: 0 }],
        ['Quedan cuentas · sin cambios', (o.sin_cambios || 0) + 1 >= sc ? { etapa: 'estrategia', ciclo: (o.ciclo || 1) + 1, sin_cambios: (o.sin_cambios || 0) + 1 } : { etapa: 'disputa', ciclo: (o.ciclo || 1) + 1, sin_cambios: (o.sin_cambios || 0) + 1 }],
        ['No se pudo actualizar → monitor', { etapa: 'monitor' }],
        ['No quedan cuentas → graduar', { etapa: 'graduado' }]],
      estrategia: [['Estrategia lista → volver a disputa', { etapa: 'disputa', sin_cambios: 0 }]],
      monitor: [['Monitor activo → actualización 3B', { etapa: 'reporte3b' }]],
      suspendido: [['Reactivar → ' + nombreEtapa('credito', o.etapa_previa || 'espera'), { etapa: o.etapa_previa || 'espera' }]]
    };
    return o.estado === 'abierta' || o.etapa === 'excluido' ? (M[o.etapa] || []) : [];
  }

  /* ---------- Detalle de una tarjeta ---------- */
  async function detalle(o, alCambiar) {
    var res = await Promise.all([A.equipo(), aliadosCache(), sb.from('cola_mensajes').select('texto,estado,created_at,enviado_at,error').like('clave_unica', 'op:' + o.id + '%').order('created_at', { ascending: false }).limit(20), cfgPipelines()]);
    var equipo = res[0], aliados = res[1], mensajes = res[2].data || [], cfg = res[3];
    var P = PIPES[o.pipeline], et = etapaDe(o.pipeline, o.etapa);
    var f = {};
    function campo(k, label, nodo) { f[k] = nodo; return el('label', { class: 'fi-campo' }, [el('span', { text: label }), nodo]); }
    function inp(k, tipo) { var i = el('input', { class: 'input sm', type: tipo || 'text', maxlength: 200 }); i.value = o[k] != null ? o[k] : ''; return i; }
    function sel(k, ops, vacio) { var s = el('select', { class: 'input sm' }, (vacio ? [el('option', { value: '', text: vacio })] : []).concat(ops.map(function (x) { return el('option', { value: x[0], text: x[1] }); }))); s.value = o[k] || ''; return s; }
    var etapa = sel('etapa', P.etapas.map(function (e, i) { return [e[0], (i + 1) + '. ' + e[1]]; }));
    var cuerpo = [];
    // Dónde está y qué sigue
    var prox = proximo(o, cfg);
    var acciones = accionesDe(o, cfg);
    cuerpo.push(el('div', { class: 'pl-estado' }, [
      el('div', null, [el('b', { text: (et ? et[1] : o.etapa) }), el('span', { class: 'muted', text: ' · ' + (et ? et[2] : '') })]),
      o.pipeline === 'credito' ? el('div', { class: 'muted', text: 'Ronda ' + (o.ciclo || 1) + (o.sin_cambios ? ' · ' + o.sin_cambios + ' ronda(s) seguidas sin cambios' : '') }) : null,
      prox && !o.pausada ? el('div', { class: 'pl-prox', text: prox }) : null,
      o.pausada && o.estado === 'abierta' ? el('div', { class: 'pl-pausa' }, [el('div', null, [el('b', { text: '⏸ En pausa' }), el('span', { class: 'muted', text: ' · no le sale ningún mensaje automático. Al activarla sigue desde el día en que va, sin mandarle mensajes atrasados.' })]),
        el('button', { class: 'btn btn-dark btn-sm', type: 'button', text: 'Activar mensajes', onclick: async function () {
          var r = await sb.rpc('pipeline_activar', { p_id: o.id });
          if (r.error) { A.toast('No se pudo activar.', 'error'); return; }
          A.cerrarDrawer(); A.toast('Mensajes activados para ' + (o.nombre || 'la tarjeta') + '.', 'ok'); alCambiar();
        } })]) : null,
      acciones.length ? el('div', { class: 'pl-acciones' }, acciones.map(function (a) {
        return el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: a[0], onclick: async function () {
          if (o.etapa === 'lead' && a[1].etapa !== 'lead' && !(f.nombre.value || '').trim()) { A.toast('Primero escribe el nombre del cliente.', 'error'); f.nombre.focus(); return; }
          var camb = await preguntarEnvio(o, a[1], cfg);
          if (!camb) return;
          var u = await sb.from('oportunidades').update(camb).eq('id', o.id);
          if (u.error) { A.toast(errorTarjeta(u.error), 'error'); return; }
          A.cerrarDrawer(); A.toast((o.nombre || 'Tarjeta') + ' → ' + nombreEtapa(o.pipeline, a[1].etapa) + '.', 'ok'); alCambiar();
        } });
      })) : null
    ]));
    var links = el('div', { class: 'pl-links' }, [
      o.conversacion_id ? el('a', { class: 'mini-btn', href: '#/bandeja/chats/' + o.conversacion_id, text: 'Abrir chat' }) : null,
      o.cliente_id ? el('a', { class: 'mini-btn', href: '#/clientes/' + o.cliente_id, text: 'Ficha del cliente' }) : null,
      o.caso_id ? el('button', { class: 'mini-btn', type: 'button', text: 'Abrir caso', onclick: function () { A.verCaso(o.caso_id); } }) : null,
      o.caso_id ? el('a', { class: 'mini-btn', href: '#/ficha/' + o.caso_id, text: 'Ficha del caso' }) : null,
      o.telefono ? el('a', { class: 'mini-btn', href: A.wa(o.telefono, ''), target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null
    ]);
    cuerpo.push(links);
    if (o.caso_id) {
      var enCaso = el('div', { class: 'pl-encaso muted' });
      cuerpo.push(enCaso);
      sb.from('casos').select('etapa,estado,servicio').eq('id', o.caso_id).maybeSingle().then(function (r) {
        if (!r.data) return;
        var s = A.SERVICIOS[r.data.servicio] || { corto: r.data.servicio, etapas: [] };
        var i = s.etapas.indexOf(r.data.etapa);
        enCaso.textContent = '📁 En Casos: ' + s.corto + ' › ' + r.data.etapa + (i >= 0 ? ' (' + (i + 1) + ' de ' + s.etapas.length + ')' : '') + (r.data.estado !== 'activo' ? ' · ' + r.data.estado : '') +
          (r.data.servicio === 'credito' ? ' · se mueven juntos' : '');
      });
    }
    cuerpo.push(el('div', { class: 'fi-grid pl-det' }, [
      campo('etapa', 'Etapa', etapa),
      campo('nombre', 'Nombre', inp('nombre')), campo('telefono', 'Teléfono', inp('telefono', 'tel')), campo('email', 'Email', inp('email', 'email')),
      o.pipeline === 'credito' ? campo('ciclo', 'Ronda', sel('ciclo', Array.apply(null, Array(Math.max(12, o.ciclo || 1))).map(function (x, i) { return [String(i + 1), 'Ronda ' + (i + 1)]; })))
        : o.pipeline === 'servicios' ? campo('servicio', 'Servicio', sel('servicio', serviciosNoCredito().map(function (k) { return [k, A.SERVICIOS[k].label]; })
          .concat(['lead', 'conversando'].indexOf(o.etapa) !== -1 ? [['credito', 'Crédito → pasa a I · Ventas Crédito']] : []), 'Sin definir'))
        : o.pipeline === 'taxes' ? el('label', { class: 'fi-campo' }, [el('span', { text: 'Servicio' }), el('input', { class: 'input sm', value: 'Taxes', disabled: true })]) : null,
      campo('origen', 'Origen del lead', sel('origen', Object.keys(A.ORIGENES).map(function (k) { return [k, A.ORIGENES[k]]; }), 'Sin definir')),
      campo('aliado_id', 'Referido por (aliado)', sel('aliado_id', aliados.map(function (a) { return [a.id, a.nombre + ' · ' + TIPO_ALIADO[a.tipo]]; }), 'Ninguno')),
      campo('valor', 'Valor de la propuesta (USD)', inp('valor', 'number')),
      campo('objecion', o.pipeline === 'servicios' || o.pipeline === 'taxes' ? 'Motivo / objeción' : 'Objeción', sel('objecion', Object.keys(OBJECIONES).map(function (k) { return [k, OBJECIONES[k]]; }), 'Ninguna')),
      campo('asignado_a', 'Responsable', sel('asignado_a', equipo.map(function (m) { return [m.user_id, m.nombre || m.email]; }), 'Sin asignar'))
    ]));
    cuerpo.push(el('label', { class: 'fi-campo', style: 'margin-top:12px' }, [el('span', { text: 'Notas' }), (f.notas = el('textarea', { class: 'input', rows: 3, maxlength: 4000 }))]));
    f.notas.value = o.notas || '';
    f.valor.min = '0'; f.valor.step = '0.01';
    if (o.pipeline === 'credito' && o.etapa === 'graduado') {
      var sig = el('select', { class: 'input sm' }, [el('option', { value: '', text: 'Elegir servicio…' })].concat(A.serviciosVisibles().filter(function (k) { return k !== 'credito'; }).map(function (k) { return el('option', { value: k, text: A.SERVICIOS[k].label }); })));
      sig.value = o.siguiente_servicio || '';
      cuerpo.push(el('div', { class: 'pl-sig' }, [el('b', { text: 'Siguiente servicio de AVA' }), el('p', { class: 'muted', text: 'Le pone la etiqueta del servicio al cliente y abre una tarjeta en II · Ventas Servicios para ofrecérselo.' }),
        el('div', { style: 'display:flex;gap:8px' }, [sig, el('button', { class: 'btn btn-dark btn-sm', type: 'button', text: 'Ofrecer', onclick: function () { siguienteServicio(o, sig.value, alCambiar); } })])]));
    }
    if (mensajes.length) {
      cuerpo.push(el('div', { class: 'pl-msgs' }, [el('b', { text: 'Mensajes automáticos de esta tarjeta' })].concat(mensajes.map(function (m) {
        return el('div', { class: 'pl-msg' }, [el('span', { class: 'pill ' + (m.estado === 'enviado' ? 'completado' : m.estado === 'pendiente' ? 'pendiente' : 'cancelado'), text: m.estado === 'enviado' ? 'Enviado' : m.estado === 'pendiente' ? 'Por enviar' : m.estado === 'cancelado' ? 'Cancelado' : m.estado }),
          el('p', { text: m.texto }), el('small', { class: 'muted', text: A.hace(m.created_at) + (m.estado === 'cancelado' && m.error ? ' · ' + m.error : '') })]);
      })).concat([el('a', { class: 'link-btn', href: '#/bandeja/cola', text: 'Ver «Por enviar»' })])));
    }
    var pie = [];
    if (o.estado === 'abierta') {
      if (!o.cliente_id) pie.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: function () { convertir(o, alCambiar); } }, [A.icon('i-user-plus'), el('span', { text: 'Convertir en cliente' })]));
      pie.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: async function () {
        var r = o.pausada ? await sb.rpc('pipeline_activar', { p_id: o.id }) : await sb.from('oportunidades').update({ pausada: true }).eq('id', o.id);
        if (r.error) { A.toast('No se pudo cambiar.', 'error'); return; }
        A.cerrarDrawer(); A.toast(o.pausada ? 'Mensajes activados.' : 'Tarjeta en pausa: no le saldrán mensajes automáticos.'); alCambiar();
      } }, [A.icon(o.pausada ? 'i-send' : 'i-clock'), el('span', { text: o.pausada ? 'Activar mensajes' : 'Pausar mensajes' })]));
      if (o.pipeline === 'venta' || o.pipeline === 'servicios' || o.pipeline === 'taxes') pie.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: function () { transferir(o, cfg, alCambiar); } }, [A.icon('i-refresh'), el('span', { text: 'Pasar a otro pipeline' })]));
      pie.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: function () { perder(o, f.objecion.value, alCambiar); } }, [A.icon('i-x'), el('span', { text: o.pipeline === 'venta' ? 'Excluir' : o.pipeline === 'servicios' || o.pipeline === 'taxes' ? 'Perdido' : 'Cancelar servicio' })]));
    } else if (o.pipeline === 'credito' && o.estado === 'perdida') {
      pie.push(el('button', { class: 'btn btn-ghost', type: 'button', onclick: async function () { await sb.from('oportunidades').update({ estado: 'abierta' }).eq('id', o.id); A.cerrarDrawer(); A.toast('Tarjeta reabierta.'); alCambiar(); } }, [A.icon('i-refresh'), el('span', { text: 'Reabrir' })]));
    }
    pie.push(el('button', { class: 'btn btn-ghost danger', type: 'button', onclick: function () { eliminarTarjeta(o, alCambiar); } }, [A.icon('i-trash'), el('span', { text: 'Eliminar tarjeta' })]));
    pie.push(el('button', { class: 'btn btn-dark', type: 'button', onclick: async function () {
      var d = {};
      ['etapa', 'nombre', 'telefono', 'email', 'servicio', 'origen', 'aliado_id', 'objecion', 'asignado_a', 'notas'].forEach(function (k) { if (f[k]) d[k] = f[k].value.trim() || null; });
      d.etapa = d.etapa || o.etapa;
      if (FIN_MAL[o.pipeline] === d.etapa && o.etapa !== d.etapa) { perder(o, d.objecion, alCambiar); return; }
      if (d.etapa !== 'lead' && !d.nombre) { A.toast('Escribe el nombre del cliente.', 'error'); f.nombre.focus(); return; }
      if (f.ciclo) d.ciclo = Number(f.ciclo.value) || o.ciclo || 1;
      d.valor = f.valor.value === '' ? null : Number(f.valor.value);
      if (d.valor != null && !(d.valor >= 0)) { A.toast('Revisa el valor de la propuesta.', 'error'); return; }
      d = await preguntarEnvio(o, d, cfg);
      if (!d) return;
      var u = await sb.from('oportunidades').update(d).eq('id', o.id);
      if (u.error) { A.toast(/Falta el nombre/.test(u.error.message || '') ? 'Escribe el nombre del cliente.' : 'No se pudo guardar.', 'error'); return; }
      if (o.cliente_id && (d.origen || d.aliado_id)) {
        var cu = {}; if (d.aliado_id) cu.aliado_id = d.aliado_id; if (d.origen) cu.origen = d.origen;
        await sb.from('clientes').update(cu).eq('id', o.cliente_id);
      }
      A.cerrarDrawer(); A.toast('Guardado.'); alCambiar();
    } }, [el('span', { text: 'Guardar' })]));
    A.drawer({ titulo: o.nombre || 'Oportunidad', meta: P.n + ' · ' + nombreEtapa(o.pipeline, o.etapa) + (o.pausada && o.estado === 'abierta' ? ' · en pausa' : ''), cuerpo: cuerpo, pie: [el('div', { class: 'row2 pl-pie' }, pie)] });
  }

  /* Pasar una tarjeta al otro pipeline de ventas (cuando el lead entró en el que no le toca).
     Se lleva su historia y se coloca en la etapa equivalente; antes de mover se pregunta por los mensajes. */
  var A_SERVICIOS = { lead: 'lead', conversando: 'conversando', sin_respuesta: 'conversando', info_sin_respuesta: 'conversando', seguimiento: 'conversando', llamada: 'conversando', no_show: 'conversando', analisis: 'cotizacion', propuesta: 'cotizacion', pago: 'pago_inicial', contrato: 'documentos' };
  var A_VENTA = { lead: 'lead', conversando: 'conversando', cotizacion: 'propuesta', seguimiento_cot: 'propuesta', pago_inicial: 'pago', documentos: 'contrato', docs_solicitados: 'conversando', docs_recibidos: 'analisis', cotizacion_pago: 'propuesta' };
  var A_TAXES = { lead: 'lead', conversando: 'conversando', cotizacion: 'cotizacion_pago', seguimiento_cot: 'cotizacion_pago', pago_inicial: 'cotizacion_pago', documentos: 'docs_solicitados', analisis: 'conversando', propuesta: 'cotizacion_pago', pago: 'cotizacion_pago', contrato: 'docs_solicitados' };
  var A_SERV2 = { docs_solicitados: 'documentos', docs_recibidos: 'documentos', cotizacion_pago: 'cotizacion', preparacion: 'documentos', revision_firma: 'documentos', enviada_irs: 'documentos' };
  // Primero se elige a qué pipeline va; luego la etapa (y el servicio si va a Ventas Servicios)
  function transferir(o, cfg, alCambiar) {
    var otros = ['venta', 'servicios', 'taxes'].filter(function (p) { return p !== o.pipeline; });
    var destino = o.pipeline === 'servicios' ? (o.servicio === 'taxes' ? 'taxes' : 'venta') : 'servicios';
    A.modal({ titulo: 'Pasar a otro pipeline', ok: 'Continuar',
      campos: [{ k: 'destino', label: '¿A qué pipeline?', type: 'select', value: destino, full: true, options: otros.map(function (p) { return [p, PIPES[p].n]; }) }],
      guardar: function (d) { setTimeout(function () { transferirA(o, d.destino, cfg, alCambiar); }, 50); return true; } });
  }
  function transferirA(o, destino, cfg, alCambiar) {
    var fin = { venta: ['cerrado', 'excluido'], servicios: ['ganado', 'perdido'], taxes: ['ganado', 'perdido'] }[destino];
    var etapas = PIPES[destino].etapas.filter(function (e) { return fin.indexOf(e[0]) === -1; });
    var def = (destino === 'servicios' ? Object.assign({}, A_SERVICIOS, A_SERV2) : destino === 'taxes' ? A_TAXES : A_VENTA)[o.etapa] || 'conversando';
    var campos = [{ k: 'etapa', label: 'Etapa en ' + PIPES[destino].n, type: 'select', value: def, options: etapas.map(function (e, i) { return [e[0], (i + 1) + '. ' + e[1]]; }) }];
    if (destino === 'servicios') campos.push({ k: 'servicio', label: '¿Qué servicio necesita?', type: 'select', value: o.servicio && o.servicio !== 'credito' ? o.servicio : '',
      options: [['', 'Elige el servicio…']].concat(serviciosNoCredito().filter(function (k) { return k !== 'taxes'; }).map(function (k) { return [k, A.SERVICIOS[k].label]; })) });
    A.modal({
      titulo: 'Pasar a ' + PIPES[destino].n, ok: 'Continuar', campos: campos,
      extra: el('p', { class: 'muted', text: (o.nombre || 'La tarjeta') + ' sale de ' + PIPES[o.pipeline].n + ' (' + nombreEtapa(o.pipeline, o.etapa) + ') y se lleva sus notas, chat y responsable. Los mensajes pendientes de la etapa anterior se cancelan.' }),
      guardar: function (d, aviso) {
        if (destino === 'servicios' && !d.servicio) { A.msg(aviso, 'Elige el servicio.'); return false; }
        if (d.etapa !== 'lead' && !(o.nombre || '').trim()) { A.msg(aviso, 'Primero escribe el nombre del cliente en la tarjeta.'); return false; }
        setTimeout(async function () {
          var camb = { pipeline: destino, etapa: d.etapa, servicio: destino === 'venta' ? 'credito' : destino === 'taxes' ? 'taxes' : d.servicio,
            notas: left((o.notas ? o.notas + '\n' : '') + 'Pasada desde ' + PIPES[o.pipeline].n + ' (' + nombreEtapa(o.pipeline, o.etapa) + ') el ' + new Date().toLocaleDateString('es-US') + '.', 4000) };
          camb = await preguntarEnvio(o, camb, cfg);
          if (!camb) return;
          var u = await sb.from('oportunidades').update(camb).eq('id', o.id).select('pipeline,etapa').single();
          if (u.error) { A.toast(errorTarjeta(u.error), 'error'); return; }
          if (o.conversacion_id && camb.servicio) await sb.from('conversaciones').update({ servicio: camb.servicio }).eq('id', o.conversacion_id);
          A.cerrarDrawer();
          A.toast((o.nombre || 'Tarjeta') + ' → ' + PIPES[u.data.pipeline].n + ' · ' + nombreEtapa(u.data.pipeline, u.data.etapa) + '.', 'ok');
          alCambiar();
        }, 0);
      }
    });
  }
  function left(t, n) { return String(t).slice(0, n); }

  function eliminarTarjeta(o, alCambiar) {
    A.modal({
      titulo: 'Eliminar la tarjeta de ' + (o.nombre || o.telefono || 'este contacto'), ok: 'Eliminar',
      campos: [{ k: 'motivo', label: '¿Por qué?', type: 'select', full: true, value: 'duplicada', options: [
        ['duplicada', 'Está repetida o se creó por error'],
        ['no_cliente', 'No es cliente (familia, equipo, proveedor…): no volver a crear tarjetas de este número']] }],
      extra: el('p', { class: 'muted', text: 'La tarjeta se borra y se cancelan sus mensajes pendientes. El cliente, sus casos, pagos y documentos no se tocan. Si eliges «No es cliente», su chat deja de crear tarjetas y no recibe promociones ni mensajes automáticos.' }),
      guardar: async function (d, aviso) {
        var r = await sb.rpc('eliminar_tarjeta', { tarjeta: o.id, no_es_cliente: d.motivo === 'no_cliente' });
        if (r.error) { A.msg(aviso, 'No se pudo eliminar la tarjeta.'); return false; }
        A.cerrarDrawer(); A.toast('Tarjeta eliminada.'); alCambiar();
      }
    });
  }

  async function convertir(o, alCambiar) {
    var partes = String(o.nombre || '').trim().split(/\s+/);
    var d = { nombre: partes[0] || 'Cliente', apellidos: partes.slice(1).join(' ') || null, telefono: o.telefono, email: o.email, origen: o.origen && A.ORIGENES[o.origen] ? o.origen : 'otro', aliado_id: o.aliado_id };
    var r = await sb.from('clientes').insert(d).select('id').single();
    if (r.error) { A.toast('No se pudo crear el cliente.', 'error'); return; }
    await sb.from('oportunidades').update({ cliente_id: r.data.id }).eq('id', o.id);
    if (o.conversacion_id) await sb.from('conversaciones').update({ cliente_id: r.data.id, etapa: 'cliente' }).eq('id', o.conversacion_id);
    A.limpiarClientes(); A.cerrarDrawer(); A.toast('Cliente creado.', 'ok'); alCambiar();
  }
  function perder(o, objecion, alCambiar) {
    var venta = o.pipeline === 'venta', srv = o.pipeline === 'servicios' || o.pipeline === 'taxes';
    var motivos = srv ? MOTIVOS_SRV : Object.keys(OBJECIONES);
    A.modal({
      titulo: venta ? 'Pasar a Excluido' : srv ? 'Pasar a Perdido' : 'Cancelar el servicio', ok: venta ? 'Excluir' : srv ? 'Marcar perdido' : 'Cancelar servicio',
      campos: [{ k: 'objecion', label: venta ? '¿Por qué no arrancó?' : srv ? 'Motivo (obligatorio)' : '¿Por qué se fue?', type: 'select', value: motivos.indexOf(objecion) !== -1 ? objecion : '', options: [['', 'Elige el motivo…']].concat(motivos.map(function (k) { return [k, OBJECIONES[k]]; })) }, { k: 'notas', label: 'Nota (opcional)', max: 300 }],
      guardar: async function (d, aviso) {
        if (!d.objecion) { A.msg(aviso, 'Elige el motivo.'); return false; }
        var u = await sb.from('oportunidades').update({ estado: 'perdida', objecion: d.objecion, notas: d.notas ? ((o.notas ? o.notas + '\n' : '') + d.notas) : o.notas }).eq('id', o.id);
        if (u.error) { A.toast('No se pudo guardar.', 'error'); return false; }
        A.cerrarDrawer(); A.toast((venta ? 'Excluido: ' : srv ? 'Perdido: ' : 'Servicio cancelado: ') + OBJECIONES[d.objecion] + '.'); alCambiar();
      }
    });
  }
  async function siguienteServicio(o, srv, alCambiar) {
    if (!srv) { A.toast('Elige el servicio.', 'error'); return; }
    var etiqueta = A.SERVICIOS[srv].corto;
    if (o.cliente_id) {
      var c = await sb.from('clientes').select('etiquetas').eq('id', o.cliente_id).single();
      var et = (c.data && c.data.etiquetas) || [];
      if (et.indexOf(etiqueta) === -1 && et.length < 20) await sb.from('clientes').update({ etiquetas: et.concat([etiqueta]) }).eq('id', o.cliente_id);
    }
    await sb.from('oportunidades').update({ siguiente_servicio: srv }).eq('id', o.id);
    await sb.from('oportunidades').insert({ pipeline: 'servicios', etapa: 'conversando', nombre: o.nombre, telefono: o.telefono, email: o.email, cliente_id: o.cliente_id, servicio: srv, origen: 'referido', aliado_id: o.aliado_id, asignado_a: o.asignado_a, notas: 'Cliente de crédito interesado en ' + A.SERVICIOS[srv].label + '.' });
    A.cerrarDrawer(); A.toast('Etiqueta «' + etiqueta + '» puesta y tarjeta nueva en II · Ventas Servicios.', 'ok'); alCambiar();
  }

  /* Colocar en fase: poner a clientes que ya están en el CRM en el pipeline, etapa, ronda y día en que van
     (p. ej. día 18 de 30 de la espera). Por defecto quedan en pausa (sin mensajes) hasta que se activen;
     al activarlas siguen desde ese día y nunca mandan mensajes atrasados. opts: { pipe, clienteId } */
  async function colocarEnFase(opts, alGuardar) {
    opts = opts || {};
    var res = await Promise.all([A.clientesBasicos(opts.clienteId), cfgPipelines(),
      sb.from('casos').select('cliente_id').eq('servicio', 'credito').eq('estado', 'activo').limit(5000),
      sb.from('oportunidades').select('cliente_id,pipeline,etapa').eq('estado', 'abierta').not('cliente_id', 'is', null).limit(5000)]);
    var clientes = res[0] || [], cfg = res[1] || {};
    var conCredito = {}; ((res[2] && res[2].data) || []).forEach(function (c) { conCredito[c.cliente_id] = true; });
    var yaEn = {}; ((res[3] && res[3].data) || []).forEach(function (o) { yaEn[o.cliente_id + ':' + o.pipeline] = o.etapa; });
    if (!clientes.length) { A.toast('Todavía no hay clientes en el CRM.', 'error'); return; }
    var fijo = opts.clienteId ? clientes.filter(function (c) { return c.id === opts.clienteId; })[0] : null;
    if (opts.clienteId && !fijo) { A.toast('No se encontró el cliente.', 'error'); return; }
    // Clientes con crédito activo primero
    clientes = clientes.slice().sort(function (a, b) { return (conCredito[b.id] ? 1 : 0) - (conCredito[a.id] ? 1 : 0); });
    var pipe0 = opts.pipe || (fijo && !conCredito[fijo.id] ? 'servicios' : 'credito');
    var elegidos = {}; if (fijo) elegidos[fijo.id] = true;

    var pausa = el('input', { type: 'checkbox' }); pausa.checked = true;
    var vista = el('div', { class: 'pl-agr-msg' });
    var extra = el('div', { class: 'pl-agr' }, [el('label', { class: 'pl-toggle' }, [pausa, el('span', { text: 'Sin mensajes por ahora (queda en pausa con la marca ⏸)' })]), vista,
      el('small', { class: 'muted', text: 'Nunca se le mandan los mensajes que ya pasaron. Si la tarjeta ya estaba en ese pipeline, se mueve a la etapa que elijas.' })]);
    var m = A.modal({
      titulo: fijo ? 'Colocar en fase · ' + A.nombreDe(fijo) : 'Agregar clientes del CRM', ok: 'Colocar',
      campos: [
        { k: 'pipeline', label: 'Pipeline', type: 'select', value: pipe0, options: [['venta', PIPES.venta.n], ['servicios', PIPES.servicios.n], ['taxes', PIPES.taxes.n], ['credito', PIPES.credito.n]] },
        { k: 'etapa', label: 'Etapa en la que va', type: 'select', options: [] },
        { k: 'ciclo', label: 'Ronda', type: 'select', value: '1', options: Array.apply(null, Array(12)).map(function (x, i) { return [String(i + 1), 'Ronda ' + (i + 1)]; }) },
        { k: 'servicio', label: 'Servicio', type: 'select', options: serviciosNoCredito().filter(function (k) { return k !== 'taxes'; }).map(function (k) { return [k, A.SERVICIOS[k].label]; }) },
        { k: 'dia', label: 'Día dentro de la etapa', type: 'number', value: '1', min: '1', step: '1' },
        { k: 'valor', label: 'Valor (USD, opcional)', type: 'number', min: '0', step: '0.01' }
      ],
      extra: extra,
      guardar: async function (d, aviso) {
        var ids = Object.keys(elegidos);
        if (!ids.length) { A.msg(aviso, 'Elige al menos un cliente.'); return false; }
        var dia = Math.round(Number(d.dia) || 1);
        if (dia < 1 || dia > 120) { A.msg(aviso, 'El día va de 1 a 120.'); return false; }
        if (d.valor != null && !(d.valor >= 0)) { A.msg(aviso, 'Revisa el valor.'); return false; }
        var p = d.pipeline, fallos = [];
        for (var i = 0; i < ids.length; i++) {
          var r = await sb.rpc('pipeline_colocar', { p_cliente: ids[i], p_pipeline: p, p_etapa: d.etapa, p_ciclo: p === 'credito' ? Number(d.ciclo) || 1 : 1,
            p_servicio: p === 'servicios' ? d.servicio : p === 'taxes' ? 'taxes' : 'credito', p_valor: p === 'credito' ? null : d.valor, p_pausada: pausa.checked, p_dia: dia });
          if (r.error) { var c = clientes.filter(function (x) { return x.id === ids[i]; })[0]; fallos.push(c ? A.nombreDe(c) : ids[i]); }
        }
        if (fallos.length === ids.length) { A.msg(aviso, 'No se pudo colocar' + (fallos.length > 1 ? ' a ninguno.' : '.')); return false; }
        A.toast((ids.length - fallos.length) + (ids.length - fallos.length === 1 ? ' cliente colocado' : ' clientes colocados') + ' en «' + nombreEtapa(p, d.etapa) + '», día ' + dia + (pausa.checked ? ' · en pausa' : '') + '.' + (fallos.length ? ' No se pudo con: ' + fallos.join(', ') + '.' : ''), fallos.length ? 'error' : 'ok');
        if (alGuardar) alGuardar();
      }
    });
    var I = m.inputs;
    function caja(k) { return I[k].closest('.field'); }
    function etapasDe(p) {
      I.etapa.innerHTML = '';
      PIPES[p].etapas.filter(function (e) { return e[0] !== FIN_MAL[p]; }).forEach(function (e, i) { I.etapa.appendChild(el('option', { value: e[0], text: (i + 1) + '. ' + e[1] })); });
      I.etapa.value = p === 'credito' ? 'espera' : 'conversando';
      caja('ciclo').hidden = p !== 'credito'; caja('servicio').hidden = p !== 'servicios'; caja('valor').hidden = p === 'credito';
    }
    // Selector de clientes (uno o varios)
    var picker = el('div', { class: 'pl-pick' });
    if (fijo) picker.appendChild(el('p', { class: 'muted', text: A.nombreDe(fijo) + (fijo.telefono ? ' · ' + fijo.telefono : '') }));
    else {
      var buscar = el('input', { class: 'input sm', type: 'search', placeholder: 'Buscar por nombre, teléfono o email…', 'aria-label': 'Buscar cliente', autocomplete: 'off' });
      var soloCred = el('input', { type: 'checkbox' }); soloCred.checked = pipe0 === 'credito' && Object.keys(conCredito).length > 0;
      var cuenta = el('b', { text: '0 elegidos' });
      var listaCli = el('div', { class: 'pl-pick-l', role: 'group', 'aria-label': 'Clientes' });
      var todos = el('button', { class: 'link-btn', type: 'button', text: 'Elegir todos los de la lista' });
      picker.appendChild(el('div', { class: 'field full' }, [el('label', { text: 'Clientes *' }), buscar]));
      picker.appendChild(el('div', { class: 'pl-pick-b' }, [el('label', { class: 'pl-toggle' }, [soloCred, el('span', { text: 'Solo con crédito activo' })]), todos, cuenta]));
      picker.appendChild(listaCli);
      var visibles = [];
      var pintarLista = function () {
        var t = buscar.value.trim().toLowerCase(), dig = t.replace(/\D/g, ''), p = I.pipeline.value;
        visibles = clientes.filter(function (c) {
          if (soloCred.checked && !conCredito[c.id]) return false;
          return !t || A.nombreDe(c).toLowerCase().indexOf(t) !== -1 || (c.email || '').toLowerCase().indexOf(t) !== -1 || (dig.length >= 3 && (c.telefono || '').replace(/\D/g, '').indexOf(dig) !== -1);
        });
        listaCli.innerHTML = '';
        if (!visibles.length) listaCli.appendChild(el('p', { class: 'muted', text: 'Nadie coincide.' }));
        visibles.slice(0, 200).forEach(function (c) {
          var ch = el('input', { type: 'checkbox' }); ch.checked = !!elegidos[c.id];
          ch.addEventListener('change', function () { if (ch.checked) elegidos[c.id] = true; else delete elegidos[c.id]; contar(); previa(); });
          var ya = yaEn[c.id + ':' + p];
          listaCli.appendChild(el('label', { class: 'pl-pick-i' }, [ch, el('span', { text: A.nombreDe(c) }),
            conCredito[c.id] ? el('span', { class: 'pl-chip', text: 'Crédito' }) : null,
            ya ? el('span', { class: 'pl-chip obj', title: 'Ya tiene tarjeta en este pipeline: se moverá', text: 'Ya en ' + nombreEtapa(p, ya) }) : null,
            c.telefono ? el('small', { class: 'muted', text: c.telefono }) : null]));
        });
        if (visibles.length > 200) listaCli.appendChild(el('p', { class: 'muted', text: 'Mostrando 200 de ' + visibles.length + '. Busca para acotar.' }));
      };
      var contar = function () { var n = Object.keys(elegidos).length; cuenta.textContent = n + (n === 1 ? ' elegido' : ' elegidos'); };
      todos.addEventListener('click', function () { visibles.slice(0, 200).forEach(function (c) { elegidos[c.id] = true; }); pintarLista(); contar(); previa(); });
      buscar.addEventListener('input', pintarLista); soloCred.addEventListener('change', pintarLista);
      I.pipeline.addEventListener('change', pintarLista);
      pintarLista();
      if (innerWidth > 760) setTimeout(function () { buscar.focus(); }, 30);
    }
    var grid = I.pipeline.closest('.grid2'); grid.parentNode.insertBefore(picker, grid);
    // Qué le pasará: el siguiente mensaje desde el día elegido
    function previa() {
      vista.innerHTML = '';
      var p = I.pipeline.value, e = cfg[p] && cfg[p][I.etapa.value], dia = Math.max(1, Math.round(Number(I.dia.value) || 1));
      var dur = p === 'credito' && I.etapa.value === 'espera' ? ' de ' + (cfg.espera_dias || 30) : '';
      var txt;
      if (pausa.checked) txt = 'Queda en el día ' + dia + dur + ' con la marca ⏸ En pausa. No le sale nada hasta que pulses «Activar mensajes» en su tarjeta.';
      else if (!cfg.activo) txt = 'Las automatizaciones de los pipelines están apagadas (Mensajes y reglas).';
      else if (!e || !e.auto || !(e.pasos || []).length) txt = 'Esta etapa no manda mensajes automáticos.';
      else {
        var ya = (dia - 1) * 24;
        var sig = (e.pasos || []).filter(function (x) { return dia === 1 ? Number(x.h) >= 0 : Number(x.h) > ya; }).sort(function (a, b) { return a.h - b.h; })[0];
        if (!sig) txt = 'En el día ' + dia + ' ya pasaron todos los mensajes de esta etapa: no le sale ninguno.';
        else {
          var srv = p === 'servicios' ? I.servicio.value : p === 'taxes' ? 'taxes' : 'credito', ronda = p === 'credito' ? Number(I.ciclo.value) || 1 : 1;
          var t = (I.etapa.value === 'espera' && ronda > 1 && sig.texto_n) || (sig.textos && sig.textos[srv]) || sig.texto || '';
          var uno = Object.keys(elegidos).length === 1 ? clientes.filter(function (c) { return elegidos[c.id]; })[0] : null;
          t = t.replace(/\{nombre\}/g, uno ? (uno.nombre || '').split(' ')[0] : '{nombre}').replace(/\{ronda\}/g, String(ronda)).replace(/\{servicio\}/g, SRV_TXT[srv] || 'trámite');
          vista.appendChild(el('div', { class: 'pl-agr-burbuja' }, [el('small', { class: 'muted', text: (Number(sig.h) === 0 ? 'Le llega ahora' : 'Siguiente mensaje: ' + cuando(sig.h)) + (dia > 1 ? ' (los anteriores no se mandan)' : '') + ':' }), el('p', { text: t })]));
          return;
        }
      }
      vista.appendChild(el('p', { class: 'muted', text: txt }));
    }
    etapasDe(pipe0);
    I.pipeline.addEventListener('change', function () { etapasDe(I.pipeline.value); previa(); });
    ['etapa', 'ciclo', 'servicio'].forEach(function (k) { I[k].addEventListener('change', previa); });
    I.dia.addEventListener('input', previa); pausa.addEventListener('change', previa);
    previa();
  }
  A.colocarEnFase = colocarEnFase;

  /* ---------- Casos ↔ Pipelines: avanzan juntos ----------
     Reparación de crédito: «Ronda N» = III · Crédito, Disputa de la ronda N; «Finalizado» = Graduado;
     «Análisis» / «Contrato» = su etapa en I · Ventas Crédito. La base mueve el otro lado sola (mismo mapa que caso_etapa_de_op).
     Antes de mover un caso se pregunta en el momento si le sale mensaje al cliente.
     Responde { sin_aviso: true|false } para guardar con el caso, o null si se cancela. */
  function casoDeTarjeta(o) {
    if (o.pipeline === 'credito') return o.etapa === 'graduado' ? 'Finalizado' : 'Ronda ' + Math.min(Math.max(Number(o.ciclo) || 1, 1), 5);
    if (o.pipeline === 'venta') return ['analisis', 'propuesta'].indexOf(o.etapa) !== -1 ? 'Análisis' : ['pago', 'contrato', 'cerrado'].indexOf(o.etapa) !== -1 ? 'Contrato' : null;
    return null;
  }
  A.etapaPipelineTexto = function (o) {
    var P = PIPES[o.pipeline]; if (!P) return '';
    return P.n + ' › ' + nombreEtapa(o.pipeline, o.etapa) + (o.pipeline === 'credito' ? ' (ronda ' + (o.ciclo || 1) + ')' : '') + (o.pausada && o.estado === 'abierta' ? ' · ⏸ en pausa' : '');
  };
  A.tarjetaDeCaso = async function (k) {
    if (!k || k.servicio !== 'credito') return null;
    var r = await sb.from('oportunidades').select('*').in('pipeline', ['credito', 'venta']).or('caso_id.eq.' + k.id + ',cliente_id.eq.' + k.cliente_id).order('created_at', { ascending: false }).limit(10);
    var ops = (r.data || []).filter(function (o) { return (o.servicio || 'credito') === 'credito'; });
    function mejor(pipe) { return ops.filter(function (o) { return o.pipeline === pipe && o.estado === 'abierta'; })[0] || ops.filter(function (o) { return o.pipeline === pipe; })[0] || null; }
    return mejor('credito') || mejor('venta');
  };
  // Igual que servicio_nombre() de la base (el {servicio} del aviso de etapa)
  var SRV_NOMBRE = { taxes: 'taxes', llc: 'LLC', inmigracion: 'trámite migratorio', otro: 'trámite', notaria: 'notaría', plan_irs: 'plan de pago con el IRS', franchise_tax: 'Franchise Tax', credito: 'reparación de crédito', contabilidad: 'contabilidad' };
  A.preguntarCaso = async function (k, etapa) {
    if (!k || k.etapa === etapa) return {};
    if (k.servicio === 'credito') {
      var cfg = await cfgPipelines();
      var o = await A.tarjetaDeCaso(k);
      var m = /^Ronda (\d+)$/.exec(etapa), camb = null;
      if (m || etapa === 'Finalizado') {
        if (!o || o.pipeline !== 'credito') return { sin_aviso: true }; // se crea en Disputa / Graduado en pausa
        if (etapa === 'Finalizado') camb = o.etapa === 'graduado' ? null : { etapa: 'graduado' };
        else if (Number(o.ciclo) !== Number(m[1]) || o.estado !== 'abierta') camb = { etapa: 'disputa', ciclo: Number(m[1]) };
      } else if (etapa === 'Contrato' || etapa === 'Análisis') {
        if (!o || o.pipeline !== 'venta' || o.estado !== 'abierta') return { sin_aviso: true };
        if (casoDeTarjeta(o) !== etapa) camb = { etapa: etapa === 'Contrato' ? 'contrato' : 'analisis' };
      }
      if (!camb) return { sin_aviso: false };
      var r = await preguntarEnvio(o, camb, cfg);
      return r ? { sin_aviso: !!r.pausar } : null;
    }
    // Demás servicios: el aviso de etapa por WhatsApp (Ajustes → Mensajes)
    var w = await A.recordar('ajuste-whatsapp', function () { return sb.from('ajustes').select('valor').eq('clave', 'whatsapp').maybeSingle().then(function (x) { return (x.data && x.data.valor) || {}; }); }, 60000);
    var av = w.aviso_etapa || {};
    var deuda = k.servicio === 'taxes' && etapa === 'Quedó con deuda';
    if (!av.activo || !av.mensaje || k.servicio === 'contabilidad' || deuda) return { sin_aviso: false };
    var nom = ((k.clientes && k.clientes.nombre) || '').trim().split(' ')[0];
    var texto = String(av.mensaje).replace(/\{nombre\}/g, nom || '{nombre}').replace(/\{servicio\}/g, SRV_NOMBRE[k.servicio] || 'trámite').replace(/\{etapa\}/g, etapa);
    var final = A.esFinal(k.servicio, etapa) && (w.resena || {}).activo && ['franchise_tax'].indexOf(k.servicio) === -1;
    return new Promise(function (listo) {
      var hecho = false;
      function fin(v) { if (hecho) return; hecho = true; obs.disconnect(); listo(v); }
      var extra = el('div', { class: 'pl-preg' }, [
        el('p', { text: 'Al pasar a «' + etapa + '» le sale este WhatsApp:' }),
        el('div', { class: 'pl-agr-burbuja' }, [el('p', { text: texto })]),
        final ? el('p', { class: 'muted', text: 'Como termina el trámite, al día siguiente también se le pide una reseña.' }) : null,
        !horarioAbierto() ? el('p', { class: 'muted', text: '🌙 Ahora es fuera de horario: saldría a las 9 a. m. del siguiente día hábil (lunes a sábado).' }) : null,
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Mover sin mensaje', onclick: function () { fin({ sin_aviso: true }); var md = extra.closest('.modal'); if (md) md.remove(); } })
      ]);
      A.modal({ titulo: (nom || 'Caso') + ' → ' + etapa, ok: 'Mover y enviar', campos: [], extra: extra, guardar: function () { fin({ sin_aviso: false }); } });
      var obs = new MutationObserver(function () { if (!document.body.contains(extra)) fin(null); });
      obs.observe(document.body, { childList: true, subtree: true });
    });
  };

  function nuevoLead(pipe, alGuardar) {
    var srvs = pipe === 'venta' ? ['credito'] : serviciosNoCredito().filter(function (k) { return k !== 'taxes'; });
    aliadosCache().then(function (aliados) {
      A.modal({
        titulo: 'Nuevo lead · ' + PIPES[pipe].n, ok: 'Crear',
        campos: [
          { k: 'nombre', label: 'Nombre', required: true, max: 160, full: true },
          { k: 'telefono', label: 'Teléfono', type: 'tel', max: 40 }, { k: 'email', label: 'Email', type: 'email' },
          pipe === 'servicios' ? { k: 'servicio', label: 'Servicio', type: 'select', value: '', options: [['', 'Todavía no sé']].concat(srvs.map(function (k) { return [k, A.SERVICIOS[k].label]; })) } : null,
          { k: 'origen', label: 'Origen', type: 'select', value: 'whatsapp', options: Object.keys(A.ORIGENES).map(function (k) { return [k, A.ORIGENES[k]]; }) },
          { k: 'aliado_id', label: 'Referido por (aliado)', type: 'select', value: '', options: [['', 'Ninguno']].concat(aliados.map(function (a) { return [a.id, a.nombre]; })) },
          { k: 'valor', label: 'Valor estimado (USD)', type: 'number', min: '0', step: '0.01' }
        ].filter(Boolean),
        guardar: async function (d, aviso) {
          if (!d.telefono && !d.email) { A.msg(aviso, 'Escribe al menos el teléfono o el email.'); return false; }
          if (!d.aliado_id) d.aliado_id = null;
          // Crédito entra a Ventas Crédito; con servicio va a «En conversación»; sin servicio, a «Lead nuevo»
          if (pipe === 'venta') { d.pipeline = 'venta'; d.servicio = 'credito'; d.etapa = 'conversando'; }
          else if (pipe === 'taxes') { d.pipeline = 'taxes'; d.servicio = 'taxes'; d.etapa = 'conversando'; }
          else { d.pipeline = 'servicios'; d.etapa = d.servicio ? 'conversando' : 'lead'; }
          var r = await sb.from('oportunidades').insert(d);
          if (r.error) { A.msg(aviso, /^Ya existe/.test(r.error.message || '') ? r.error.message : 'No se pudo crear el lead.'); return false; }
          A.toast('Lead creado en «' + nombreEtapa(d.pipeline, d.etapa) + '».'); alGuardar();
        }
      });
    });
  }

  /* ---------- Reporte: por origen, por objeción y por aliado ---------- */
  async function reporte(box) {
    var mes = el('input', { class: 'input sm', type: 'month', value: st.mes, 'aria-label': 'Mes', style: 'flex:0 0 200px' });
    var cual = el('select', { class: 'input sm', 'aria-label': 'Pipeline', style: 'flex:0 0 220px' }, [['', 'Ventas: crédito, servicios y taxes'], ['venta', PIPES.venta.n], ['servicios', PIPES.servicios.n], ['taxes', PIPES.taxes.n]].map(function (x) { return el('option', { value: x[0], text: x[1] }); }));
    cual.value = st.repPipe || '';
    cual.addEventListener('change', function () { st.repPipe = cual.value; cargar(); });
    var cuerpo = el('div');
    box.appendChild(el('div', { class: 'tools' }, [mes, cual, el('span', { class: 'muted', style: 'align-self:center', text: 'Leads que entraron en el mes y qué pasó con ellos.' })]));
    box.appendChild(cuerpo);
    mes.addEventListener('change', function () { st.mes = mes.value || A.hoyISO().slice(0, 7); cargar(); });
    async function cargar() {
      cuerpo.innerHTML = '';
      var ini = st.mes + '-01', fin = new Date(ini + 'T12:00:00'); fin.setMonth(fin.getMonth() + 1);
      var r = await Promise.all([sb.from('oportunidades').select('*').in('pipeline', st.repPipe ? [st.repPipe] : ['venta', 'servicios', 'taxes']).gte('created_at', ini).lt('created_at', fin.toISOString().slice(0, 10)).limit(5000), aliadosCache()]);
      var ops = r[0].data || [], ali = {}; (r[1] || []).forEach(function (a) { ali[a.id] = a; });
      var cerro = function (o) { return o.estado === 'ganada' || ['contrato', 'cerrado', 'documentos', 'ganado', 'preparacion', 'revision_firma', 'enviada_irs'].indexOf(o.etapa) !== -1; };
      function tablaPor(clave, nombreDe, titulo) {
        var g = {};
        ops.forEach(function (o) { var k = o[clave] || '—'; var x = g[k] = g[k] || { n: 0, cerro: 0, perdida: 0, valor: 0, ganado: 0 }; x.n++; if (cerro(o)) { x.cerro++; x.ganado += Number(o.valor || 0); } if (o.estado === 'perdida') x.perdida++; x.valor += Number(o.valor || 0); });
        var filas = Object.keys(g).sort(function (a, b) { return g[b].n - g[a].n; });
        return el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: titulo }), filas.length ? el('div', { class: 'tbl-wrap' }, [el('table', { class: 'tbl' }, [
          el('thead', null, [el('tr', null, ['', 'Leads', 'Cerraron', '% cierre', 'Perdidos', 'Cotizado', 'Ganado'].map(function (h) { return el('th', { text: h }); }))]),
          el('tbody', null, filas.map(function (k) { var x = g[k]; return el('tr', null, [el('td', { text: k === '—' ? 'Sin dato' : nombreDe(k) }), el('td', { text: x.n }), el('td', { text: x.cerro }), el('td', { text: Math.round(x.cerro / x.n * 100) + '%' }), el('td', { text: x.perdida }), el('td', { text: A.dinero(x.valor) || '$0' }), el('td', { text: A.dinero(x.ganado) || '$0' })]); }))
        ])]) : el('div', { class: 'muted', text: 'Sin leads en este mes.' })]);
      }
      var total = ops.length, cerraron = ops.filter(cerro).length;
      cuerpo.appendChild(el('div', { class: 'cb-kpis', style: 'margin-top:14px' }, [
        ['azul', 'i-inbox', String(total), 'Leads del mes'], ['verde', 'i-check', String(cerraron), 'Ganados (pagaron)'], ['ambar', 'i-gauge', total ? Math.round(cerraron / total * 100) + '%' : '—', 'Cierre'],
        ['morado', 'i-dollar', A.dinero(ops.filter(cerro).reduce(function (a, o) { return a + Number(o.valor || 0); }, 0)) || '$0', 'Valor cerrado']
      ].map(function (s) { return el('div', { class: 'cb-kpi ' + s[0] }, [el('span', { class: 'cb-ico' }, [A.icon(s[1])]), el('div', { class: 'k', text: s[2] }), el('div', { class: 'l', text: s[3] })]); })));
      cuerpo.appendChild(tablaPor('origen', function (k) { return A.ORIGENES[k] || k; }, 'Por origen del lead'));
      if (st.repPipe !== 'venta') cuerpo.appendChild(tablaPor('servicio', function (k) { return A.SERVICIOS[k] ? A.SERVICIOS[k].label : k; }, 'Por servicio'));
      // Perdidos por motivo
      var perd = ops.filter(function (o) { return o.estado === 'perdida'; }), gP = {};
      perd.forEach(function (o) { var k = o.objecion || '-'; var x = gP[k] = gP[k] || { n: 0, valor: 0 }; x.n++; x.valor += Number(o.valor || 0); });
      cuerpo.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: 'Perdidos por motivo · ' + perd.length + (perd.length === 1 ? ' lead' : ' leads') }),
        perd.length ? el('div', { class: 'pl-obj' }, Object.keys(gP).sort(function (a, b) { return gP[b].n - gP[a].n; }).map(function (k) {
          return el('div', { class: 'pl-obj-i' }, [el('b', { text: k === '-' ? 'Sin motivo' : OBJECIONES[k] || k }), el('span', { text: gP[k].n + ' · ' + Math.round(gP[k].n / perd.length * 100) + '%' }), el('strong', { text: A.dinero(gP[k].valor) || '$0' })]);
        })) : el('div', { class: 'muted', text: 'Ningún lead de este mes se marcó perdido.' })]));
      var perdidas = ops.filter(function (o) { return o.objecion && o.estado === 'abierta'; });
      var gObj = {}; perdidas.forEach(function (o) { var x = gObj[o.objecion] = gObj[o.objecion] || { n: 0, valor: 0, abiertas: 0 }; x.n++; x.valor += Number(o.valor || 0); if (o.estado === 'abierta') x.abiertas++; });
      cuerpo.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: 'Objeciones de los que siguen abiertos' }),
        Object.keys(gObj).length ? el('div', { class: 'pl-obj' }, Object.keys(gObj).sort(function (a, b) { return gObj[b].n - gObj[a].n; }).map(function (k) {
          return el('div', { class: 'pl-obj-i' }, [el('b', { text: OBJECIONES[k] }), el('span', { text: gObj[k].n + (gObj[k].n === 1 ? ' lead' : ' leads') }), el('strong', { text: A.dinero(gObj[k].valor) || '$0' })]);
        })) : el('div', { class: 'muted', text: 'Ningún lead abierto tiene objeción anotada. Anótala en la tarjeta para ver aquí qué frena las ventas.' })]));
      cuerpo.appendChild(tablaPor('aliado_id', function (k) { return ali[k] ? ali[k].nombre : 'Aliado'; }, 'Por aliado que refirió'));
    }
    cargar();
  }

  /* ---------- Aliados: realtors y loan officers ---------- */
  async function aliados(box) {
    ui.acts.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { editarAliado(null, recargar); } }, [A.icon('i-plus'), el('span', { text: 'Nuevo aliado' })]));
    var lista = el('div', { class: 'pl-aliados' });
    box.appendChild(el('p', { class: 'muted pl-sub', text: 'Los realtors y loan officers que te mandan clientes. Elige el aliado en cada lead para medir cuántos cierran y mandarles el avance.' }));
    box.appendChild(lista);
    function recargar() { A.olvidar('aliados'); pintar(); }
    async function pintar() {
      var r = await Promise.all([aliadosCache(), sb.from('oportunidades').select('id,nombre,etapa,estado,pipeline,aliado_id').not('aliado_id', 'is', null).limit(5000)]);
      var als = r[0], ops = r[1].data || [];
      lista.innerHTML = '';
      if (!als.length) { lista.appendChild(el('div', { class: 'empty' }, [el('b', { text: 'Aún no hay aliados' }), 'Agrega a los realtors y loan officers con los que trabajas.'])); return; }
      als.forEach(function (a) {
        var suyos = ops.filter(function (o) { return o.aliado_id === a.id; });
        var activos = suyos.filter(function (o) { return o.pipeline === 'credito' || o.estado === 'ganada' || ['contrato', 'cerrado', 'documentos', 'ganado', 'preparacion', 'revision_firma', 'enviada_irs'].indexOf(o.etapa) !== -1; });
        lista.appendChild(el('div', { class: 'card pl-aliado' }, [
          el('div', { class: 'card-h' }, [el('div', null, [el('h3', { class: 't', text: a.nombre }), el('div', { class: 'muted', text: [TIPO_ALIADO[a.tipo], a.empresa].filter(Boolean).join(' · ') })]),
            el('button', { class: 'mini-btn', type: 'button', text: 'Editar', onclick: function () { editarAliado(a, recargar); } })]),
          el('div', { class: 'pl-al-n' }, [el('span', null, [el('b', { text: suyos.length }), ' referidos']), el('span', null, [el('b', { text: activos.length }), ' ya son clientes'])]),
          suyos.length ? el('ul', { class: 'pl-al-l' }, suyos.slice(0, 8).map(function (o) { return el('li', null, [o.nombre || 'Sin nombre', el('span', { class: 'muted', text: ' · ' + nombreEtapa(o.pipeline, o.etapa) })]); })) : null,
          a.telefono && suyos.length ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () {
            var txt = 'Hola ' + a.nombre.split(' ')[0] + '! Te comparto el avance de los clientes que nos referiste en AVA Multiservices:\n' + suyos.map(function (o) { return '• ' + (o.nombre || 'Cliente') + ': ' + nombreEtapa(o.pipeline, o.etapa); }).join('\n') + '\nGracias por tu confianza 🙏🏻';
            window.open(A.wa(a.telefono, txt), '_blank', 'noopener');
          } }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: 'Enviar avance por WhatsApp' })]) : null
        ]));
      });
    }
    pintar();
  }
  function editarAliado(a, alGuardar) {
    A.modal({
      titulo: a ? 'Editar aliado' : 'Nuevo aliado', ok: 'Guardar',
      campos: [
        { k: 'nombre', label: 'Nombre', required: true, max: 120, full: true, value: a && a.nombre },
        { k: 'tipo', label: 'Tipo', type: 'select', value: a ? a.tipo : 'realtor', options: Object.keys(TIPO_ALIADO).map(function (k) { return [k, TIPO_ALIADO[k]]; }) },
        { k: 'empresa', label: 'Empresa', max: 120, value: a && a.empresa },
        { k: 'telefono', label: 'Teléfono', type: 'tel', max: 40, value: a && a.telefono }, { k: 'email', label: 'Email', type: 'email', value: a && a.email },
        { k: 'notas', label: 'Notas', type: 'textarea', full: true, max: 2000, value: a && a.notas }
      ],
      guardar: async function (d, aviso) {
        var r = a ? await sb.from('aliados').update(d).eq('id', a.id) : await sb.from('aliados').insert(d);
        if (r.error) { A.msg(aviso, 'No se pudo guardar.'); return false; }
        A.toast('Aliado guardado.'); alGuardar();
      },
      borrar: a ? async function () { var x = await sb.from('aliados').delete().eq('id', a.id); if (x.error) { A.toast('No se pudo eliminar.', 'error'); return false; } alGuardar(); } : null,
      borrarTexto: 'Eliminar aliado', borrarConfirm: '¿Eliminar este aliado? Sus referidos se quedan, sin aliado.'
    });
  }


  /* ---------- Mensajes y reglas: los pasos de cada etapa ---------- */
  async function automatizaciones(box) {
    var r = await Promise.all([sb.from('ajustes').select('valor').eq('clave', 'pipelines').maybeSingle(), sb.from('ajustes').select('valor').eq('clave', 'whatsapp').maybeSingle(), A.integraciones()]);
    // Si no carga la configuración no se muestra nada editable (así nunca se guarda encima vacía)
    if (r[0].error || !r[0].data || !r[0].data.valor) { box.appendChild(el('div', { class: 'alert warn', style: 'margin-top:14px', text: 'No se pudo cargar la configuración de las automatizaciones. Recarga la página.' })); return; }
    var cfg = r[0].data.valor, wa = (r[1].data && r[1].data.valor) || null, integ = r[2];
    var puede = A.puede('equipo');
    var guardando = el('span', { class: 'muted fi-estado', text: '' });
    var espera = null;
    function guardar() {
      if (!puede) return;
      clearTimeout(espera); guardando.textContent = 'Guardando…';
      espera = setTimeout(async function () {
        var u = await sb.from('ajustes').update({ valor: cfg }).eq('clave', 'pipelines');
        guardando.textContent = u.error ? 'No se pudo guardar' : 'Guardado ✓';
      }, 700);
    }
    function sw(on, alCambiar) {
      var i = el('input', { type: 'checkbox', disabled: !puede }); i.checked = !!on;
      i.addEventListener('change', function () { alCambiar(i.checked); });
      return el('span', { class: 'switch' }, [i, el('span')]);
    }
    // ¿Salen solos? Depende del envío automático de la Bandeja y de que «pipeline» esté entre los tipos automáticos
    var tipos = wa && Array.isArray(wa.tipos_automaticos) ? wa.tipos_automaticos : [];
    var solos = tipos.indexOf('pipeline') !== -1;
    var swSolos = sw(solos, async function (v) {
      var x = await sb.from('ajustes').select('valor').eq('clave', 'whatsapp').single();
      if (x.error || !x.data) { A.toast('No se pudo guardar.', 'error'); return; }
      var t = (x.data.valor.tipos_automaticos || ['recibo', 'recordatorio_cita']).filter(function (k) { return k !== 'pipeline'; });
      if (v) t.push('pipeline');
      var u = await sb.from('ajustes').update({ valor: Object.assign({}, x.data.valor, { tipos_automaticos: t }) }).eq('clave', 'whatsapp');
      A.toast(u.error ? 'No se pudo guardar.' : v ? 'Los mensajes de los pipelines saldrán solos.' : 'Los mensajes de los pipelines esperarán en «Por enviar».', u.error ? 'error' : 'ok');
    });
    box.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [
      el('div', { class: 'card-h' }, [el('h3', { class: 't', text: 'Automatizaciones de los pipelines' }), sw(cfg.activo, function (v) { cfg.activo = v; guardar(); })]),
      el('p', { class: 'muted', text: 'Cada etapa automática manda sus mensajes según las horas desde que la tarjeta llegó a esa etapa («Al entrar», «12 h», «Día 2»…). Si el lead responde, la secuencia se detiene y la tarjeta pasa a «En conversación». Si la tarjeta cambia de etapa, sus mensajes pendientes se cancelan. Los mensajes atrasados más de un día no se mandan.' }),
      el('div', { class: 'pl-solos' }, [swSolos, el('div', null, [el('b', { text: 'Enviarlos solos por WhatsApp' }),
        el('p', { class: 'muted', text: !integ.whatsapp ? 'Cuando WhatsApp esté conectado se podrán enviar solos. Mientras tanto esperan en «Por enviar».'
          : wa && wa.envio_automatico ? 'Apagado: esperan en «Por enviar» para que tú los apruebes. Encendido: salen solos de lunes a sábado de 9 a 7, con pausas, y como máximo uno cada 10 horas por persona.'
          : 'Además hay que encender «Envío automático» en Bandeja → Automáticos. Mientras esté apagado, todo espera en «Por enviar».' })])]),
      el('p', { class: 'muted', style: 'font-size:12px', text: 'Variables: {nombre} {servicio} {link_citas} {link_portal} {link_resena} {ronda}. Estilo AVA: sin ¡ ni ¿ al inicio, «Hola {nombre}!» y cierre con 🙏🏻. Deja una línea en blanco para que salga en 2 mensajes de WhatsApp. En II · Ventas Servicios cada mensaje tiene un texto general y, si quieres, una versión por servicio (taxes, LLC…).' }),
      puede ? guardando : el('div', { class: 'alert warn', text: 'Solo la administradora puede cambiar estos mensajes.' })
    ]));
    if (!puede) swSolos.querySelector('input').disabled = true;

    function editorPasos(c, etapa, pipe) {
      var lista = el('div', { class: 'pl-pasos' });
      function pintar() {
        lista.innerHTML = '';
        c.pasos.sort(function (a, b) { return (Number(a.h) || 0) - (Number(b.h) || 0); });
        c.pasos.forEach(function (p, i) {
          var dias = Number(p.h) >= 48 && Number(p.h) % 24 === 0;
          var num = el('input', { class: 'input sm', type: 'number', min: '0', max: dias ? '60' : '720', disabled: !puede, style: 'max-width:76px', 'aria-label': 'Cuándo' });
          num.value = dias ? p.h / 24 : p.h;
          var uni = el('select', { class: 'input sm', disabled: !puede, style: 'max-width:96px', 'aria-label': 'Unidad' }, [el('option', { value: 'h', text: 'horas' }), el('option', { value: 'd', text: 'días' })]);
          uni.value = dias ? 'd' : 'h';
          function leer() {
            var n = Math.max(0, Math.round(Number(num.value) || 0));
            p.h = uni.value === 'd' ? Math.min(n, 60) * 24 : Math.min(n, 720);
            etiqueta.textContent = cuando(p.h); guardar();
          }
          var etiqueta = el('b', { class: 'pl-paso-cuando', text: cuando(p.h) });
          num.addEventListener('change', function () { leer(); pintar(); }); uni.addEventListener('change', function () { leer(); pintar(); });
          var txt = el('textarea', { class: 'input', rows: 3, maxlength: 1000, disabled: !puede }); txt.value = p.texto || '';
          txt.addEventListener('input', function () { p.texto = txt.value; guardar(); });
          var hijos = [el('div', { class: 'pl-paso-h' }, [etiqueta, el('span', { class: 'muted', text: 'a las' }), num, uni,
            puede ? el('button', { class: 'mini-btn', type: 'button', text: 'Quitar', onclick: function () { c.pasos.splice(i, 1); guardar(); pintar(); } }) : null]), txt];
          if (etapa === 'espera' && Number(p.h) === 0) {
            txt.setAttribute('aria-label', 'Ronda 1');
            var tn = el('textarea', { class: 'input', rows: 3, maxlength: 1000, disabled: !puede }); tn.value = p.texto_n || '';
            tn.addEventListener('input', function () { p.texto_n = tn.value; guardar(); });
            hijos.splice(1, 0, el('small', { class: 'muted', text: 'Ronda 1:' }));
            hijos.push(el('small', { class: 'muted', text: 'Ronda 2 en adelante:' }), tn);
          }
          // Ventas Servicios: texto distinto según el servicio del lead (si no hay, va el texto general)
          if (pipe === 'servicios') {
            var srvSel = el('select', { class: 'input sm', 'aria-label': 'Servicio' }, serviciosNoCredito().map(function (k) { return el('option', { value: k, text: A.SERVICIOS[k].label }); }));
            var srvTxt = el('textarea', { class: 'input', rows: 3, maxlength: 1000, disabled: !puede, placeholder: 'Vacío = usa el texto general' });
            var srvRes = el('span');
            var conVar = function () { return Object.keys(p.textos || {}).filter(function (k) { return (p.textos[k] || '').trim() && A.SERVICIOS[k]; }); };
            var resumirSrv = function () { var v = conVar(); srvRes.textContent = v.length ? 'Versión por servicio: ' + v.map(function (k) { return A.SERVICIOS[k].corto; }).join(', ') + ' ✓' : 'Versión por servicio (opcional)'; };
            var verSrv = function () { srvTxt.value = (p.textos && p.textos[srvSel.value]) || ''; };
            var vs = conVar(); if (vs.length) srvSel.value = vs[0];
            srvSel.addEventListener('change', verSrv);
            srvTxt.addEventListener('input', function () {
              p.textos = p.textos || {};
              if (srvTxt.value.trim()) p.textos[srvSel.value] = srvTxt.value; else delete p.textos[srvSel.value];
              if (!Object.keys(p.textos).length) delete p.textos;
              resumirSrv(); guardar();
            });
            verSrv(); resumirSrv();
            txt.placeholder = 'Texto general: para los servicios que no tengan su propia versión';
            hijos.push(el('details', { class: 'pl-correo' }, [el('summary', null, [A.icon('i-message', 'icon-sm'), srvRes]),
              el('small', { class: 'muted', text: 'Si el lead es de este servicio, recibe este texto en vez del general.' }), srvSel, srvTxt]));
          }
          // Versión por correo (opcional): sale por Gmail a la vez que el WhatsApp, o sola si no tiene teléfono
          var asu = el('input', { class: 'input sm', maxlength: 200, disabled: !puede, placeholder: 'Asunto del correo', 'aria-label': 'Asunto del correo' }); asu.value = p.asunto || '';
          var cor = el('textarea', { class: 'input', rows: 4, maxlength: 5000, disabled: !puede, placeholder: 'Mensaje del correo (puedes usar {nombre}, {link_portal}, {link_resena}, {link_citas}, {ronda})', 'aria-label': 'Mensaje del correo' }); cor.value = p.correo || '';
          asu.addEventListener('input', function () { p.asunto = asu.value; guardar(); });
          cor.addEventListener('input', function () { p.correo = cor.value; guardar(); resumenCorreo.textContent = cor.value.trim() ? 'También por correo ✓' : 'También por correo (opcional)'; });
          var resumenCorreo = el('span', { text: (p.correo || '').trim() ? 'También por correo ✓' : 'También por correo (opcional)' });
          var det = el('details', { class: 'pl-correo' }, [el('summary', null, [A.icon('i-mail', 'icon-sm'), resumenCorreo]), asu, cor,
            el('small', { class: 'muted', text: 'Sale desde Gmail con el diseño de AVA y tu firma. Si la persona no tiene correo, solo va el WhatsApp.' })]);
          if ((p.correo || '').trim() && !puede) det.open = true;
          hijos.push(det);
          lista.appendChild(el('div', { class: 'pl-paso' }, hijos));
        });
        if (puede && c.pasos.length < 8) lista.appendChild(el('button', { class: 'link-btn', type: 'button', text: '+ Agregar mensaje', onclick: function () {
          var ult = c.pasos.length ? Number(c.pasos[c.pasos.length - 1].h) || 0 : -12;
          c.pasos.push({ h: ult + 12, texto: '' }); guardar(); pintar();
        } }));
      }
      pintar();
      return lista;
    }

    // Elegir qué pipeline editar
    var tabsP = el('div', { class: 'pl-vistas', role: 'group', 'aria-label': 'Pipeline', style: 'margin-top:14px' });
    var cajaP = el('div');
    box.appendChild(tabsP); box.appendChild(cajaP);
    var tarjetasP = {};
    st.autoPipe = st.autoPipe || 'servicios';
    function verP(p) {
      st.autoPipe = p;
      Object.keys(tarjetasP).forEach(function (k) { tarjetasP[k].hidden = k !== p; });
      tabsP.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-p') === p); b.setAttribute('aria-pressed', b.getAttribute('data-p') === p ? 'true' : 'false'); });
    }
    ['venta', 'servicios', 'taxes', 'credito'].forEach(function (p) {
      tabsP.appendChild(el('button', { type: 'button', class: 'pl-vista', 'data-p': p, onclick: function () { verP(p); } }, [el('span', { text: PIPES[p].n })]));
      var cfgP = cfg[p] = cfg[p] || {};
      var card = el('div', { class: 'card', style: 'margin-top:10px' }, [el('h3', { class: 't', text: PIPES[p].n + ' · ' + PIPES[p].sub })]);
      tarjetasP[p] = card;
      PIPES[p].etapas.forEach(function (e, i) {
        var c = cfgP[e[0]] = cfgP[e[0]] || { auto: false, pasos: [] };
        c.pasos = Array.isArray(c.pasos) ? c.pasos : [];
        var cuerpoEt = el('div', { class: 'pl-auto-cuerpo' });
        var modo = el('span', { text: c.auto ? 'Automático' : 'Manual' });
        function pintarCuerpo() {
          cuerpoEt.innerHTML = '';
          if (c.auto) cuerpoEt.appendChild(editorPasos(c, e[0], p));
        }
        card.appendChild(el('div', { class: 'pl-auto' }, [
          el('div', { class: 'pl-auto-h' }, [el('span', { class: 'pl-n', text: i + 1 }), el('div', { style: 'flex:1;min-width:0' }, [el('b', { text: e[1] }), el('small', { class: 'muted', style: 'display:block', text: e[2] })]),
            el('label', { class: 'pl-auto-t' }, [modo, sw(c.auto, function (v) { c.auto = v; modo.textContent = v ? 'Automático' : 'Manual'; guardar(); pintarCuerpo(); })])]),
          cuerpoEt
        ]));
        pintarCuerpo();
      });
      cajaP.appendChild(card);
    });
    verP(st.autoPipe);


    /* Bot de WhatsApp por servicio: qué contesta según el servicio y a quién avisa */
    var botR = await sb.from('ajustes').select('valor').eq('clave', 'bot').maybeSingle();
    if (!botR.error && botR.data && botR.data.valor) {
      var bv = botR.data.valor, bs = bv.servicios = bv.servicios || {};
      var bEstado = el('span', { class: 'muted fi-estado', text: '' }), bEspera = null;
      var guardarBot = function () {
        if (!puede) return;
        clearTimeout(bEspera); bEstado.textContent = 'Guardando…';
        bEspera = setTimeout(async function () {
          // Se lee de nuevo y solo se cambian estos campos (los demás ajustes del bot se editan en la Bandeja)
          var x = await sb.from('ajustes').select('valor').eq('clave', 'bot').single();
          if (x.error || !x.data) { bEstado.textContent = 'No se pudo guardar'; return; }
          var nuevo = Object.assign({}, x.data.valor, { servicios: bs, pregunta_servicio: bv.pregunta_servicio, cierre_precio: bv.cierre_precio, smartcredit_link: bv.smartcredit_link, aviso_whatsapp: bv.aviso_whatsapp });
          var u = await sb.from('ajustes').update({ valor: nuevo }).eq('clave', 'bot');
          bEstado.textContent = u.error ? 'No se pudo guardar' : 'Guardado ✓';
        }, 700);
      };
      var campoBot = function (clave, label, tipo, ph) {
        var i = tipo === 'textarea' ? el('textarea', { class: 'input', rows: 3, maxlength: 1000, disabled: !puede, placeholder: ph || '' }) : el('input', { class: 'input sm', type: tipo || 'text', maxlength: 300, disabled: !puede, placeholder: ph || '' });
        i.value = bv[clave] || '';
        i.addEventListener('input', function () { bv[clave] = i.value; guardarBot(); });
        return el('label', { class: 'fi-campo' }, [el('span', { text: label }), i]);
      };
      var filasSrv = A.serviciosVisibles().concat(A.serviciosVisibles().indexOf('otro') === -1 ? ['otro'] : []).map(function (k) {
        var x = bs[k] = bs[k] || { info: '', cita: k === 'credito' };
        var t = el('textarea', { class: 'input', rows: 2, maxlength: 1000, disabled: !puede, placeholder: 'Qué es el servicio, en 1 o 2 frases (los documentos salen de Ajustes → Listas de documentos)' }); t.value = x.info || '';
        t.addEventListener('input', function () { x.info = t.value; guardarBot(); });
        var ch = el('input', { type: 'checkbox', disabled: !puede || k === 'credito' }); ch.checked = k === 'credito' ? true : !!x.cita;
        ch.addEventListener('change', function () { x.cita = ch.checked; guardarBot(); });
        return el('div', { class: 'pl-paso' }, [el('div', { class: 'pl-paso-h' }, [el('b', { text: A.SERVICIOS[k] ? A.SERVICIOS[k].label : 'Otro' }),
          el('label', { class: 'pl-toggle', style: 'margin-left:auto' }, [ch, el('span', { text: k === 'credito' ? 'Ofrece llamada (siempre)' : 'Ofrecer cita' })])]), t]);
      });
      box.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [
        el('div', { class: 'card-h' }, [el('h3', { class: 't', text: 'Bot de WhatsApp por servicio' }), puede ? bEstado : null]),
        el('p', { class: 'muted', text: 'Si el cliente no dice qué necesita, el bot le pide su nombre y el servicio; con su respuesta pone la etiqueta y mueve la tarjeta. En crédito comparte el enlace de SmartCredit y agenda la llamada. En los demás servicios da la información y los requisitos y avisa que una persona confirma el precio (te llega una tarea y un WhatsApp). Solo ofrece cita donde la actives, o si el cliente la pide. En cada chat de Mensajes puedes activar la cita solo para esa persona.' }),
        el('div', { class: 'fi-grid' }, [
          campoBot('pregunta_servicio', 'Primer mensaje cuando no se sabe el servicio', 'textarea'),
          campoBot('cierre_precio', 'Cuando una persona confirma el precio'),
          campoBot('smartcredit_link', 'Enlace de SmartCredit (para crédito)', 'url', 'https://…'),
          campoBot('aviso_whatsapp', 'Avisar también a (WhatsApp de Adri u otra persona)', 'text', '214 555 0000, …')
        ]),
        el('div', { class: 'pl-pasos', style: 'margin-top:12px' }, filasSrv),
        el('small', { class: 'muted', text: 'Puedes usar {link_smartcredit} en el texto de crédito. Estilo AVA: sin ¡ ni ¿ al inicio, tono de persona y mensajes cortos.' })
      ]));
    }

    // Reglas
    function numero(clave, label, def, max) {
      var i = el('input', { class: 'input sm', type: 'number', min: '1', max: String(max || 900), disabled: !puede, style: 'max-width:90px' }); i.value = cfg[clave] || def;
      i.addEventListener('input', function () { cfg[clave] = Math.min(Number(i.value) || def, max || 900); guardar(); });
      return el('label', { class: 'pl-auto-d' }, [el('span', { text: label }), i]);
    }
    var exT = el('input', { type: 'checkbox', disabled: !puede }); exT.checked = cfg.excluir_auto !== false;
    exT.addEventListener('change', function () { cfg.excluir_auto = exT.checked; guardar(); });
    cfg.facturas = cfg.facturas || { activo: false, dias: [2, 3, 7, 30], mensaje: '' };
    var fT = el('input', { type: 'checkbox', disabled: !puede }); fT.checked = !!cfg.facturas.activo;
    fT.addEventListener('change', function () { cfg.facturas.activo = fT.checked; guardar(); });
    var fD = el('input', { class: 'input sm', disabled: !puede, style: 'max-width:160px' }); fD.value = (cfg.facturas.dias || []).join(', ');
    fD.addEventListener('input', function () { cfg.facturas.dias = fD.value.split(/[^\d]+/).filter(Boolean).map(Number).filter(function (n) { return n >= 1 && n <= 60; }); guardar(); });
    var fM = el('textarea', { class: 'input', rows: 2, maxlength: 1000, disabled: !puede }); fM.value = cfg.facturas.mensaje || '';
    fM.addEventListener('input', function () { cfg.facturas.mensaje = fM.value; guardar(); });
    box.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: 'Reglas de avance' }),
      el('div', { class: 'pl-reglas' }, [
        numero('reactivar_dias', 'Rutas A, B y C: días después del último mensaje sin respuesta para pasar a «Seguimiento» (al día siguiente se marca frío)', 10, 60),
        el('label', { class: 'pl-auto-t' }, [exT, el('span', { text: 'Pasar solo a «Excluido» cuando termina el seguimiento sin respuesta' })]),
        numero('excluir_dias', 'Días después del último mensaje de seguimiento para excluirlo', 3, 30),
        numero('espera_dias', 'Días del período de espera antes de pasar a «Actualización 3B»', 30, 60),
        numero('servicios_perder_dias', 'Ventas Servicios: días sin respuesta después del mensaje del día 10 para pasar a «Perdido · No respondió»', 5, 30),
        numero('quieta_dias', 'Días en la misma etapa (sin mensajes por salir) para marcar la tarjeta en rojo', 7, 60),
        numero('estrategia_sin_cambios', 'Rondas seguidas sin cambios para pasar a «Revisión de estrategia»', 3, 10),
        numero('nps_dias', 'Días en «Seguimiento a la propuesta» sin decidir para crear la tarea de llamada NPS', 7, 60),
        numero('meta_puntaje', 'Puntaje meta si la ficha no tiene otro (crea una tarea para revisar si se gradúa)', 720, 850)
      ])]));
    // Limpieza: leads viejos sin respuesta → Perdido «No respondió»
    var limpiarB = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: !puede, text: 'Revisar leads sin respuesta de más de 30 días', onclick: async function () {
      limpiarB.disabled = true;
      var c = await sb.rpc('pipeline_limpiar_leads', { p_dias: 30, p_aplicar: false });
      limpiarB.disabled = false;
      if (c.error) { A.toast('No se pudo revisar.', 'error'); return; }
      if (!c.data) { A.toast('No hay leads de más de 30 días sin respuesta.'); return; }
      if (!confirm(c.data + (c.data === 1 ? ' lead lleva' : ' leads llevan') + ' más de 30 días sin responder. ¿Pasarlos a Perdido (Excluido en Ventas Crédito) con el motivo «No respondió»? No se les manda ningún mensaje.')) return;
      var a = await sb.rpc('pipeline_limpiar_leads', { p_dias: 30, p_aplicar: true });
      A.toast(a.error ? 'No se pudo limpiar.' : a.data + ' leads archivados como «No respondió».', a.error ? 'error' : 'ok');
    } });
    box.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: 'Limpieza' }),
      el('p', { class: 'muted', text: 'Archiva los leads que entraron hace más de 30 días y nunca contestaron (o llevan más de 30 días sin contestar). Quedan en Perdido con el motivo «No respondió» y se pueden retomar.' }), limpiarB]));
    box.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: 'Cobros' }),
      el('div', { class: 'pl-auto-b' }, [el('label', { class: 'pl-auto-t' }, [fT, el('span', { text: 'Recordatorios de facturas sin pagar' })]), el('label', { class: 'pl-auto-d' }, [el('span', { class: 'muted', text: 'Días:' }), fD]), fM,
        el('small', { class: 'muted', text: 'Variables: {nombre} {numero} {monto} {concepto} {link}. Los cobros nunca salen solos: siempre esperan tu aprobación en «Por enviar».' })])
    ]));

    // Promo mensual a excluidos y perdidos
    var pr = cfg.excluidos_promo = cfg.excluidos_promo || { activo: false, cada_dias: 30, max: 6, por_hora: 8, mensajes: { venta: [], servicios: [] } };
    pr.mensajes = pr.mensajes || { venta: [], servicios: [] };
    var prT = el('input', { type: 'checkbox', disabled: !puede }); prT.checked = !!pr.activo;
    prT.addEventListener('change', function () { pr.activo = prT.checked; guardar(); });
    function numPromo(k, label, def, min, max) {
      var i = el('input', { class: 'input sm', type: 'number', min: String(min), max: String(max), disabled: !puede, style: 'max-width:90px' }); i.value = pr[k] || def;
      i.addEventListener('input', function () { pr[k] = Math.max(min, Math.min(Number(i.value) || def, max)); guardar(); });
      return el('label', { class: 'pl-auto-d' }, [el('span', { text: label }), i]);
    }
    function textosPromo(pipe, titulo) {
      var lista = pr.mensajes[pipe] = pr.mensajes[pipe] || [];
      var cajas = el('div', { class: 'pl-pasos' });
      function pintarCajas() {
        cajas.innerHTML = '';
        lista.forEach(function (t, i) {
          var ta = el('textarea', { class: 'input', rows: 3, maxlength: 1000, disabled: !puede }); ta.value = t;
          ta.addEventListener('input', function () { lista[i] = ta.value; guardar(); });
          cajas.appendChild(el('div', { class: 'pl-paso' }, [el('b', { text: 'Mes ' + (i + 1) + (lista.length > 1 ? ' (y se repite en orden)' : '') }), ta,
            puede ? el('button', { class: 'link-btn danger', type: 'button', text: 'Quitar', onclick: function () { lista.splice(i, 1); guardar(); pintarCajas(); } }) : null]));
        });
        if (puede && lista.length < 12) cajas.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '+ Agregar mensaje', onclick: function () { lista.push('Hola {nombre}! \n\nSi prefieres no recibir estos mensajes, responde BAJA.'); guardar(); pintarCajas(); } }));
      }
      pintarCajas();
      return el('div', { style: 'margin-top:10px' }, [el('b', { text: titulo }), cajas]);
    }
    box.appendChild(el('div', { class: 'card', style: 'margin-top:14px' }, [el('h3', { class: 't', text: 'Promoción mensual a excluidos y perdidos' }),
      el('p', { class: 'muted', text: 'Una vez al mes les manda una promoción a los leads de «Excluido» (Ventas Crédito) y «Perdido» (Ventas Servicios). Sale de lunes a sábado entre 10 a. m. y 6 p. m., pocos por hora para cuidar el WhatsApp. No se le manda a quien pidió BAJA, dijo que no le interesa, no califica, ya tiene otra tarjeta abierta o un caso activo. Si responde, su tarjeta vuelve sola a «En conversación».' }),
      el('div', { class: 'pl-auto-b' }, [el('label', { class: 'pl-auto-t' }, [prT, el('span', { text: 'Mandar la promoción mensual' })])]),
      el('div', { class: 'pl-reglas' }, [numPromo('cada_dias', 'Cada cuántos días', 30, 7, 120), numPromo('max', 'Máximo de promociones por persona', 6, 1, 24), numPromo('por_hora', 'Máximo de mensajes por hora', 8, 1, 30)]),
      textosPromo('venta', 'Mensajes para excluidos de Ventas Crédito'),
      textosPromo('servicios', 'Mensajes para perdidos de Ventas Servicios'),
      el('small', { class: 'muted', text: 'Variables: {nombre}. Cada mes usa el siguiente mensaje de la lista. Deja siempre la línea de BAJA. Salen como «Campaña» y esperan tu aprobación en «Por enviar», así revisas cada mes a quién le llega.' })
    ]));
  }
})();
