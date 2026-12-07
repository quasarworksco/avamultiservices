/* Panel CRM — Bandeja única: WhatsApp, Instagram y Messenger, mensajes por enviar, respuestas rápidas y automatizaciones.
   Con las APIs conectadas se envía desde aquí; si no, cada envío abre WhatsApp con el texto listo y queda registrado. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var CANAL = {
    whatsapp: { n: 'WhatsApp', ic: 'i-whatsapp', relleno: true },
    messenger: { n: 'Messenger', ic: 'i-messenger', relleno: true },
    instagram: { n: 'Instagram', ic: 'i-instagram' },
    sms: { n: 'SMS', ic: 'i-message' }
  };
  var TIPOS = { aviso_etapa: 'Cambio de etapa', recordatorio_documentos: 'Documentos', recordatorio_pago: 'Recordatorio de pago', recordatorio_factura: 'Factura pendiente', factura_nueva: 'Factura nueva', cobro_atrasado: 'Cobro atrasado', recibo: 'Recibo', pipeline: 'Etapa', formulario_incompleto: 'Formulario incompleto', resumen_ronda: 'Avance del mes', baja: 'Confirmación de BAJA', recordatorio_cita: 'Cita', resena: 'Reseña de Google', campana: 'Campaña', franchise_tax: 'Franchise Tax', fuera_horario: 'Fuera de horario', manual: 'Manual' };
  var st = { tab: 'chats', conv: null, canal: 'todos', etapa: 'todas', servicio: '' };
  var ui = {};

  /* ---------- Ventana aparte: solo los chats, sin el menú del panel ---------- */
  var VENTANA = /[?&]ventana=chats\b/.test(location.search);
  var LATIDO = 'ava-ventana-chats';
  // Mientras la ventana de chats está abierta, el sonido y los avisos salen solo ahí (no dos veces)
  function ventanaAbierta() { try { return Date.now() - Number(localStorage.getItem(LATIDO) || 0) < 75000; } catch (_) { return false; } }
  function abrirVentana() {
    var w = window.open(location.pathname + '?ventana=chats#/bandeja/chats' + (st.conv ? '/' + st.conv : ''), 'ava-chats', 'popup,width=1120,height=780');
    if (!w) { A.toast('El navegador bloqueó la ventana. Permite ventanas emergentes para este sitio.', 'error'); return; }
    w.focus();
  }
  // Lleva una sección (o el chat abierto) a la ventana completa del panel
  function aPanel(hash) {
    try { if (window.opener && !window.opener.closed && window.opener.location.pathname === location.pathname) { window.opener.location.hash = hash; window.opener.focus(); return true; } } catch (_) { /* */ }
    var w = window.open(location.pathname + hash, 'ava-panel');
    if (w) w.focus();
    return !!w;
  }
  if (VENTANA) {
    document.documentElement.classList.add('modo-ventana');
    var latir = function () { try { localStorage.setItem(LATIDO, String(Date.now())); } catch (_) { /* */ } };
    latir(); setInterval(latir, 4000);
    window.addEventListener('pagehide', function () { try { localStorage.removeItem(LATIDO); } catch (_) { /* */ } });
    // Los enlaces a otras secciones (ficha del cliente, casos…) se abren en el panel completo
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href^="#/"]');
      if (!a || /^#\/bandeja/.test(a.getAttribute('href'))) return;
      e.preventDefault(); aPanel(a.getAttribute('href'));
    }, true);
    window.addEventListener('hashchange', function () {
      if (/^#\/bandeja/.test(location.hash)) return;
      var h = location.hash; aPanel(h); A.ir('bandeja/chats' + (st.conv ? '/' + st.conv : ''));
    });
  }
  function pantallaCompleta() {
    if (aPanel('#/bandeja/chats' + (st.conv ? '/' + st.conv : ''))) window.close();
  }

  A.wa = function (tel, texto) {
    var d = A.soloDigitos(tel);
    if (d.length === 10) d = '1' + d;
    return 'https://wa.me/' + d + (texto ? '?text=' + encodeURIComponent(texto) : '');
  };

  // Lee el error que devuelve una función de Supabase ({ error, codigo })
  async function leerError(err) {
    try { return await err.context.json(); } catch (_) { return { error: 'No se pudo enviar.' }; }
  }
  function conectado(integ, canal) {
    return canal === 'whatsapp' ? !!integ.whatsapp : (canal === 'messenger' || canal === 'instagram') ? !!integ.meta : false;
  }

  A.contarBandeja = async function () {
    if (!A.puede('mensajes')) return;
    var r = await Promise.all([
      sb.from('conversaciones').select('no_leidos').gt('no_leidos', 0),
      sb.from('cola_mensajes').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente').lte('programado_para', new Date().toISOString()),
      sb.from('correos').select('id', { count: 'exact', head: true }).eq('direccion', 'entrante').eq('leido', false)
    ]);
    A.correosSinLeer = r[2].count || 0;
    var n = (r[0].data || []).reduce(function (a, x) { return a + x.no_leidos; }, 0) + (r[1].count || 0) + A.correosSinLeer;
    var tc = document.getElementById('tab-correos-n');
    if (tc) tc.textContent = A.correosSinLeer ? String(A.correosSinLeer) : '';
    var b = document.getElementById('count-ban');
    if (b) b.textContent = n ? n : '';
    document.title = (n ? '(' + n + ') ' : '') + document.title.replace(/^\(\d+\) /, '');
  };

  /* ---------- Avisos al instante: los mensajes nuevos llegan solos y suenan ---------- */
  var rt = null, visto = {}, audio = null;
  function sonidoActivo() { try { return localStorage.getItem('ava-sonido') !== 'no'; } catch (_) { return true; } }
  // El navegador solo deja sonar después de que la persona tocó la página una vez
  function prepararAudio() {
    if (audio || !(window.AudioContext || window.webkitAudioContext)) return;
    audio = new (window.AudioContext || window.webkitAudioContext)();
  }
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, prepararAudio, { once: true, capture: true }); });
  function sonar() {
    if (!sonidoActivo() || !audio) return;
    if (audio.state === 'suspended') audio.resume();
    var t = audio.currentTime;
    [[880, 0], [1320, 0.13]].forEach(function (n) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t + n[1]);
      g.gain.exponentialRampToValueAtTime(0.18, t + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 0.35);
      o.connect(g); g.connect(audio.destination);
      o.start(t + n[1]); o.stop(t + n[1] + 0.4);
    });
  }
  A.escucharBandeja = function () {
    if (rt || !A.puede('mensajes')) return;
    rt = sb.channel('bandeja-avisos').on('postgres_changes', { event: '*', schema: 'public', table: 'conversaciones' }, function (p) {
      var c = p.new || {};
      window.dispatchEvent(new CustomEvent('ava:conversacion', { detail: c }));
      // Solo avisa de mensajes recién llegados (no de cambios de etapa ni de marcar como leído)
      if (!c.id || !c.ultimo_entrante_at || !c.no_leidos || visto[c.id] === c.ultimo_entrante_at) return;
      visto[c.id] = c.ultimo_entrante_at;
      if (Date.now() - new Date(c.ultimo_entrante_at).getTime() > 5 * 60000) return;
      var canal = (CANAL[c.canal] || CANAL.sms).n;
      if (!VENTANA && ventanaAbierta()) { A.contarBandeja(); return; }
      sonar();
      A.contarBandeja();
      if (location.hash.indexOf('#/bandeja') !== 0 && !VENTANA) A.toast('Nuevo mensaje de ' + (c.nombre || 'un contacto') + ' por ' + canal, 'ok');
      if (document.hidden && window.Notification && Notification.permission === 'granted' && sonidoActivo()) {
        try { new Notification('Nuevo mensaje · ' + canal, { body: (c.nombre ? c.nombre + ': ' : '') + (c.ultimo_texto || ''), tag: c.id, icon: '/assets/img/favicon.svg' }); } catch (_) { /* */ }
      }
    }).subscribe();
  };
  function botonSonido(compacto) {
    var b = el('button', { type: 'button', class: compacto ? 'wa-ib' : 'btn btn-ghost btn-sm' });
    function pintar() {
      b.innerHTML = '';
      b.appendChild(A.icon(sonidoActivo() ? 'i-bell' : 'i-bell-off', 'icon-sm' + (sonidoActivo() ? ' ico-bell' : '')));
      if (!compacto) b.appendChild(el('span', { text: sonidoActivo() ? 'Sonido activado' : 'Sonido apagado' }));
      b.title = sonidoActivo() ? 'Suena cuando llega un mensaje nuevo. Toca para silenciar.' : 'Toca para que suene cuando llegue un mensaje.';
      b.setAttribute('aria-label', sonidoActivo() ? 'Sonido activado' : 'Sonido apagado');
    }
    b.addEventListener('click', function () {
      var on = !sonidoActivo();
      try { localStorage.setItem('ava-sonido', on ? 'si' : 'no'); } catch (_) { /* */ }
      prepararAudio();
      if (on) { sonar(); if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); }
      pintar();
    });
    pintar();
    return b;
  }

  A.vista('bandeja', {
    permiso: 'mensajes',
    render: function (cont, params) {
      if (params[0]) st.tab = params[0];
      if (VENTANA) { st.tab = 'chats'; document.title = 'Chats · AVA'; }
      if (params[0] === 'chats' && params[1]) { st.conv = params[1]; st.canal = 'todos'; st.etapa = 'todas'; }
      ui.body = el('div');
      // Cabecera compacta: título, pestañas y acciones en una sola franja (deja el alto para el chat)
      ui.tabs = el('div', { class: 'tabs' });
      ui.acts = el('div', { class: 'bj-acts' });
      cont.appendChild(el('div', { class: 'bj-top' }, [el('h1', null, ['Mensajes ', el('span', { class: 'serif', text: 'con tus clientes' })]), ui.tabs, ui.acts]));
      var aviso = el('div');
      cont.appendChild(aviso);
      A.integraciones().then(function (integ) {
        if (integ.whatsapp && integ.meta) return;
        var faltan = !integ.whatsapp && !integ.meta ? 'WhatsApp Business, Instagram y Messenger aún no están conectados.' : !integ.whatsapp ? 'WhatsApp Business aún no está conectado.' : 'Instagram y Messenger aún no están conectados.';
        var clave = 'ava-aviso-integ:' + faltan;
        try { if (localStorage.getItem(clave)) return; } catch (_) { /* */ }
        var detalle = (integ.whatsapp ? '' : 'Mientras tanto, cada mensaje de WhatsApp se abre en tu WhatsApp con el texto listo y queda registrado aquí. ') + 'Tú respondes personalmente: lo automático solo prepara avisos y recordatorios.';
        aviso.appendChild(el('div', { class: 'alert warn bj-aviso', title: detalle }, [A.icon('i-alert', 'icon-sm'), el('span', { text: faltan + ' ' + detalle }),
          el('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Ocultar aviso', title: 'Ocultar aviso', onclick: function () {
            try { localStorage.setItem(clave, '1'); } catch (_) { /* */ }
            aviso.innerHTML = ''; window.dispatchEvent(new Event('resize'));
          } }, [A.icon('i-x', 'icon-sm')])]));
        window.dispatchEvent(new Event('resize'));
      });
      cont.appendChild(ui.body);
      pintarTabs();
    }
  });

  function pintarTabs() {
    ui.tabs.innerHTML = '';
    [['chats', 'Conversaciones'], ['correos', 'Correos'], ['cola', 'Por enviar'], ['rapidas', 'Respuestas rápidas'], ['auto', 'Automatizaciones']].forEach(function (t) {
      if (t[0] === 'auto' && !A.puede('equipo')) return;
      ui.tabs.appendChild(el('button', { type: 'button', class: 'tab' + (st.tab === t[0] ? ' on' : ''), onclick: function () { st.tab = t[0]; history.replaceState(null, '', '#/bandeja/' + t[0]); pintarTabs(); } },
        [t[1], t[0] === 'correos' ? el('span', { class: 'n', id: 'tab-correos-n', text: A.correosSinLeer ? String(A.correosSinLeer) : '' }) : null]));
    });
    ui.body.innerHTML = ''; ui.acts.innerHTML = '';
    if (st.tab === 'correos') A.panelCorreos(ui.body, ui.acts);
    else ({ chats: chats, cola: cola, rapidas: rapidas, auto: auto })[st.tab] ? ({ chats: chats, cola: cola, rapidas: rapidas, auto: auto })[st.tab](ui.body) : chats(ui.body);
    A.contarBandeja();
  }

  /* ---------- Conversaciones ---------- */
  // Cada canal con su logo y su color para reconocerlo de un vistazo
  function logo(canal, cls) {
    var c = CANAL[canal] || CANAL.sms;
    return A.icon(c.ic, (cls || '') + (c.relleno ? ' icon-fill' : ''));
  }
  function pastilla(canal) {
    return el('span', { class: 'ch-pill ch-' + canal }, [logo(canal, 'icon-sm'), el('span', { text: (CANAL[canal] || CANAL.sms).n })]);
  }
  var ETAPAS = { nuevo: 'Nuevo', interesado: 'Interesado', cita: 'Cita agendada', cliente: 'Cliente', no_interesado: 'No interesado' };
  var FILTROS_ETAPA = [['todas', 'Todas las etapas'], ['sin_responder', 'Esperando respuesta nuestra'], ['seguimiento', 'Toca seguimiento'], ['calientes', 'Calientes (IA)'], ['prospectos', 'Prospectos activos'], ['nuevo', 'Nuevos'], ['interesado', 'Interesados'], ['cita', 'Con cita agendada'], ['cliente', 'Clientes'], ['no_interesado', 'No interesados']];
  // Escribió y nadie le ha contestado todavía
  // Qué tan interesado está, según la IA
  var TEMP = { caliente: ['i-flame', 'Caliente'], tibio: ['i-sun', 'Tibio'], frio: ['i-snow', 'Frío'] };
  function pastillaTemp(k, extra) { var t = TEMP[k] || TEMP.tibio; return el('span', Object.assign({ class: 'tp tp-' + (TEMP[k] ? k : 'tibio') }, extra || {}), [A.icon(t[0], 'icon-sm'), t[1]]); }
  function chipTemp(c) { return TEMP[c.temperatura] ? pastillaTemp(c.temperatura, { title: 'Interés según la IA' + (c.ia && c.ia.motivo ? ': ' + c.ia.motivo : '') }) : null; }
  function sinResponder(c) { return !!c.ultimo_entrante_at && (!c.ultimo_saliente_at || c.ultimo_saliente_at < c.ultimo_entrante_at); }
  function pasaEtapa(c) {
    if (st.etapa === 'todas') return true;
    if (st.etapa === 'sin_responder') return sinResponder(c) && c.etapa !== 'no_interesado';
    if (st.etapa === 'prospectos') return ['nuevo', 'interesado', 'cita'].indexOf(c.etapa) >= 0;
    if (st.etapa === 'calientes') return c.temperatura === 'caliente' && c.etapa !== 'no_interesado';
    if (st.etapa === 'seguimiento') return enSeguimiento(c);
    return c.etapa === st.etapa;
  }
  // Prospecto que no ha cerrado y ya le tocó seguimiento (día 2, 5, 7…)
  function enSeguimiento(c) { return (c.seguimientos || []).length && !c.cliente_id && ['nuevo', 'interesado', 'cita'].indexOf(c.etapa) !== -1; }
  function chipSeg(c) { return enSeguimiento(c) ? el('span', { class: 'seg-chip', title: 'Le tocó seguimiento y aún no cierra' }, [A.icon('i-clock', 'icon-sm'), 'Seguimiento día ' + Math.max.apply(null, c.seguimientos)]) : null; }
  // Lo que la IA detectó en el chat de un cliente en la última semana: pidió un servicio nuevo o pasó un referido
  function chipDet(c) {
    var d = c.detectado;
    if (!d || !d.at || Date.now() - new Date(d.at).getTime() > 7 * 864e5) return null;
    var srv = d.servicio && A.SERVICIOS[d.servicio] ? A.SERVICIOS[d.servicio].corto : '';
    var txt = d.tipo === 'servicio' ? '🆕 Pide: ' + (srv || 'servicio') : d.tipo === 'referido' ? '🤝 Referido' + (d.nombre ? ': ' + d.nombre : '') : '';
    if (!txt) return null;
    return el('span', { class: 'seg-chip', title: d.tipo === 'servicio' ? 'Ya es cliente y pidió un servicio nuevo: quedó en Pipelines y en tus tareas' : 'Recomendó a alguien: quedó como Lead en Pipelines y en tus tareas', text: txt });
  }
  function chipEtapa(etapa) { return el('span', { class: 'et et-' + etapa, text: ETAPAS[etapa] || etapa }); }
  function nombreConv(c) {
    if (c.nombre) return c.nombre;
    if (c.clientes) return A.nombreDe(c.clientes);
    return c.canal === 'whatsapp' || c.canal === 'sms' ? '+' + c.contacto : 'Contacto de ' + (CANAL[c.canal] || CANAL.sms).n;
  }
  // En Messenger e Instagram el «contacto» es un número interno de Meta: no se muestra
  function detalleConv(c) {
    if (c.canal === 'whatsapp' || c.canal === 'sms') return '+' + c.contacto;
    if (c.canal === 'instagram') return 'Mensaje directo de Instagram';
    return 'Mensaje de la página de Facebook';
  }
  // Foto de perfil de WhatsApp si la hay; si no, las iniciales. El logo del canal solo en Instagram y Messenger
  function avatarConv(c, grande) {
    var ini = el('span', { class: 'avatar ch-' + c.canal, text: A.iniciales(nombreConv(c).replace(/^[@+]/, '')) || '?' });
    var foto = c.foto ? el('img', { class: 'avatar wa-foto', src: c.foto, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null;
    if (foto) { ini.hidden = true; foto.addEventListener('error', function () { foto.remove(); ini.hidden = false; }); }
    return el('span', { class: 'conv-av' + (grande ? ' grande' : '') }, [foto, ini,
      c.canal !== 'whatsapp' ? el('span', { class: 'ch-badge ch-' + c.canal, title: (CANAL[c.canal] || CANAL.sms).n }, [logo(c.canal)]) : null
    ]);
  }

  async function chats(box) {
    var integ = await A.integraciones();
    var wrap = el('div', { class: 'inbox wa' });
    var lista = el('div', { class: 'inbox-list' });
    var panel = el('div', { class: 'inbox-chat' }, [el('div', { class: 'wa-vacio' }, [A.icon('i-whatsapp', 'icon-fill'), el('b', { text: 'Mensajes de AVA' }), el('span', { text: 'Elige un chat para leerlo y responder. Lo que escribas desde el celular también aparece aquí.' })])]);
    var filtros = el('div', { class: 'wa-chips', role: 'tablist', 'aria-label': 'Filtrar chats' });
    var items = el('div', { class: 'wa-items' });
    var busca = el('input', { class: 'wa-busca', type: 'search', placeholder: 'Buscar un chat o número', 'aria-label': 'Buscar un chat' });
    busca.value = st.busca || '';
    busca.addEventListener('input', function () { st.busca = busca.value; pintarLista(); });
    var selEtapa = el('select', { class: 'wa-etapa', 'aria-label': 'Filtrar por etapa' }, FILTROS_ETAPA.map(function (f) { return el('option', { value: f[0], text: f[1] }); }));
    selEtapa.value = st.etapa;
    selEtapa.addEventListener('change', function () { st.etapa = selEtapa.value; pintarFiltros(); pintarLista(); });
    // Filtro por servicio (la etiqueta del chat)
    var selServ = el('select', { class: 'wa-etapa', 'aria-label': 'Filtrar por servicio' }, [el('option', { value: '', text: 'Todos los servicios' })]
      .concat(A.serviciosVisibles().map(function (k) { return el('option', { value: k, text: A.SERVICIOS[k].label }); }))
      .concat([el('option', { value: '-', text: 'Sin servicio' })]));
    selServ.value = st.servicio || '';
    selServ.addEventListener('change', function () { st.servicio = selServ.value; pintarLista(); });
    // Sincronizar con el celular (WhatsApp vinculado con WAHA)
    var sinc = integ.waha ? el('button', { type: 'button', class: 'wa-ib', title: 'Sincronizar con el celular: trae los chats recientes', 'aria-label': 'Sincronizar con el celular', onclick: function () { sincronizar(true); } }, [A.icon('i-refresh', 'icon-sm')]) : null;
    var ventanaBtn = VENTANA
      ? el('button', { type: 'button', class: 'wa-ib', title: 'Abrir en la pantalla completa del panel', 'aria-label': 'Pantalla completa', onclick: pantallaCompleta }, [A.icon('i-layout', 'icon-sm')])
      : el('button', { type: 'button', class: 'wa-ib solo-pc', title: 'Abrir los chats en una ventana aparte', 'aria-label': 'Abrir en ventana aparte', onclick: abrirVentana }, [A.icon('i-external', 'icon-sm')]);
    var tituloChats = el('b', { text: 'Chats' });
    // Chats sin nombre o con emojis: abre «Ordenar nombres»
    var ordenBtn = el('button', { type: 'button', class: 'wa-ib wa-orden', hidden: true, title: 'Ordenar nombres: chats sin nombre o con emojis', 'aria-label': 'Ordenar nombres', onclick: function () { A.ordenarNombres(function () { firma = ''; cargar(false); }); } }, [A.icon('i-users', 'icon-sm'), el('span', { class: 'wa-orden-n' })]);
    lista.appendChild(el('div', { class: 'wa-lh' }, [tituloChats, el('div', { class: 'wa-lh-a' }, [ordenBtn, sinc, botonSonido(true), ventanaBtn,
      el('button', { type: 'button', class: 'wa-ib', title: 'Nueva conversación', 'aria-label': 'Nueva conversación', onclick: nuevaConv }, [A.icon('i-plus', 'icon-sm')])])]));
    var estadoSinc = el('div', { class: 'wa-sinc', hidden: true });
    lista.appendChild(estadoSinc);
    lista.appendChild(el('div', { class: 'wa-buscar' }, [A.icon('i-search', 'icon-sm'), busca]));
    lista.appendChild(el('div', { class: 'wa-fil' }, [filtros, selEtapa]));
    lista.appendChild(el('div', { class: 'wa-fil wa-fil2' }, [selServ]));
    lista.appendChild(items);
    wrap.appendChild(lista); wrap.appendChild(panel);
    box.appendChild(wrap);
    // La bandeja ocupa justo el alto que queda en pantalla
    function ajustar() {
      if (!document.body.contains(wrap)) { window.removeEventListener('resize', ajustar); return; }
      if (VENTANA) { wrap.style.height = window.innerHeight + 'px'; return; }
      var movil = window.innerWidth <= 960;
      // En computadora termina justo encima de la barra flotante de abajo (sin scroll de la página)
      var dock = document.getElementById('dock'), abajo = movil ? 92 : 18;
      if (!movil && dock && getComputedStyle(dock).display !== 'none') abajo = window.innerHeight - dock.getBoundingClientRect().top + 14;
      var arriba = wrap.getBoundingClientRect().top + window.scrollY;
      wrap.style.height = Math.max(movil ? 420 : 360, window.innerHeight - arriba - abajo) + 'px';
    }
    window.addEventListener('resize', ajustar);
    requestAnimationFrame(ajustar);
    var convs = [], firma = '';

    async function sincronizar(manual) {
      if (st.sincronizando) return;
      st.sincronizando = true;
      if (sinc) sinc.classList.add('girando');
      estadoSinc.hidden = false; estadoSinc.textContent = 'Sincronizando con el celular… puede tardar un minuto.';
      var r = await sb.functions.invoke('waha', { body: { tipo: 'sincronizar' } });
      st.sincronizando = false;
      if (sinc) sinc.classList.remove('girando');
      try { localStorage.setItem('ava-sinc-wa', String(Date.now())); } catch (_) { /* */ }
      if (r.error || (r.data && r.data.error)) {
        estadoSinc.textContent = 'No se pudo sincronizar: ' + ((r.data && r.data.error) || 'revisa en Ajustes que WhatsApp esté conectado.');
        setTimeout(function () { estadoSinc.hidden = true; }, 8000);
        return;
      }
      var d = r.data || {};
      estadoSinc.textContent = d.nuevos ? 'Listo: ' + d.nuevos + ' mensaje' + (d.nuevos === 1 ? '' : 's') + ' traído' + (d.nuevos === 1 ? '' : 's') + ' del celular.' : manual ? 'Todo al día: los chats ya estaban sincronizados.' : '';
      if (!estadoSinc.textContent) estadoSinc.hidden = true;
      else setTimeout(function () { estadoSinc.hidden = true; }, 6000);
      cargar(false);
    }

    // Filtros por icono (sin scroll): todos, no leídos y una pestaña por red social; la pantalla toma el color de la red elegida
    var CANALES = [['todos', 'Todos los chats', 'i-inbox'], ['no_leidos', 'No leídos', 'i-mail'], ['whatsapp', 'WhatsApp', 'i-whatsapp'], ['instagram', 'Instagram', 'i-instagram'], ['messenger', 'Messenger', 'i-messenger']];
    function pintarFiltros() {
      filtros.innerHTML = '';
      CANALES.forEach(function (f) {
        var n = f[0] === 'no_leidos' ? convs.filter(function (c) { return c.no_leidos; }).length
          : f[0] === 'todos' ? 0 : convs.filter(function (c) { return c.canal === f[0] && c.no_leidos; }).length;
        filtros.appendChild(el('button', { type: 'button', role: 'tab', title: f[1], 'aria-label': f[1], 'aria-selected': String(st.canal === f[0]), class: 'wa-tab t-' + f[0] + (st.canal === f[0] ? ' on' : ''), onclick: function () { st.canal = f[0]; pintarFiltros(); pintarLista(); } },
          [A.icon(f[2], 'icon-sm' + (/^i-(whatsapp|messenger)$/.test(f[2]) ? ' icon-fill' : '')), n ? el('span', { class: 'wa-chip-n', text: n > 99 ? '99+' : n }) : null]));
      });
      var actual = CANALES.find(function (f) { return f[0] === st.canal; }) || CANALES[0];
      tituloChats.textContent = st.canal === 'todos' ? 'Chats' : actual[1];
      wrap.dataset.canal = st.canal;
    }
    function pasa(c) {
      if (st.canal === 'no_leidos' ? !c.no_leidos : st.canal !== 'todos' && c.canal !== st.canal) return false;
      if (!pasaEtapa(c)) return false;
      if (st.servicio && (st.servicio === '-' ? !!c.servicio : c.servicio !== st.servicio)) return false;
      var q = (st.busca || '').trim().toLowerCase();
      if (!q) return true;
      var qd = q.replace(/\D/g, '');
      return (nombreConv(c) + ' ' + (c.ultimo_texto || '')).toLowerCase().indexOf(q) !== -1 || (qd.length >= 3 && String(c.contacto || '').indexOf(qd) !== -1);
    }
    function pintarLista() {
      items.innerHTML = '';
      var vis = convs.filter(pasa);
      if (!vis.length) {
        items.appendChild(el('div', { class: 'wa-nada', text: !convs.length ? 'Aún no hay chats. Los mensajes de WhatsApp, Instagram y Messenger llegan aquí solos.' : st.busca ? 'No hay chats que coincidan con «' + st.busca + '».' : st.etapa === 'sin_responder' ? '¡Todo respondido! Nadie espera respuesta.' : st.canal === 'instagram' && !convs.some(function (c) { return c.canal === 'instagram'; }) ? 'Aún no hay chats de Instagram. Cuando alguien escriba al Instagram de AVA, aparece aquí (Ajustes → Integraciones → Meta).' : st.canal === 'messenger' && !convs.some(function (c) { return c.canal === 'messenger'; }) ? 'Aún no hay chats de Messenger. Cuando alguien escriba a la página de Facebook de AVA, aparece aquí (Ajustes → Integraciones → Meta).' : st.canal === 'no_leidos' ? '¡Todo leído!' : 'No hay chats con este filtro.' }));
        return;
      }
      vis.forEach(function (c) {
        var mio = c.ultimo_saliente_at && (!c.ultimo_entrante_at || c.ultimo_saliente_at >= c.ultimo_entrante_at);
        var item = el('button', { type: 'button', class: 'wa-conv' + (st.conv === c.id ? ' on' : '') + (c.no_leidos ? ' nueva' : ''), 'data-id': c.id, onclick: function () {
          st.conv = c.id; items.querySelectorAll('.wa-conv').forEach(function (x) { x.classList.remove('on'); }); item.classList.add('on');
          abrir(c, panel, wrap);
          if (c.no_leidos) { c.no_leidos = 0; item.classList.remove('nueva'); var n = item.querySelector('.wa-n'); if (n) n.remove(); pintarFiltros(); }
        } }, [
          avatarConv(c),
          el('span', { class: 'wa-conv-b' }, [
            el('span', { class: 'wa-conv-1' }, [el('b', { text: nombreConv(c) }), el('span', { class: 'wa-hora', text: horaLista(c.ultimo_at) })]),
            el('span', { class: 'wa-conv-2' }, [mio ? el('span', { class: 'wa-tu', text: 'Tú: ' }) : null, el('span', { class: 'wa-prev', text: c.ultimo_texto || '' }), c.no_leidos ? el('span', { class: 'wa-n', text: c.no_leidos }) : null]),
            el('span', { class: 'wa-conv-3' }, [c.canal !== 'whatsapp' ? el('span', { class: 'wa-canal ch-' + c.canal, text: (CANAL[c.canal] || CANAL.sms).n }) : null, chipEtapa(c.etapa), chipTemp(c), chipDet(c), chipSeg(c), sinResponder(c) && c.etapa !== 'no_interesado' ? el('span', { class: 'sr', text: 'Sin responder' }) : null])
          ])
        ]);
        items.appendChild(item);
      });
    }
    async function cargar(primera) {
      var r = await sb.from('conversaciones').select('*, clientes(id,nombre,apellidos,telefono)').order('ultimo_at', { ascending: false }).limit(400);
      if (r.error) return;
      var f = (r.data || []).map(function (c) { return [c.id, c.ultimo_at, c.no_leidos, c.nombre, c.etapa, c.servicio, c.asignado_a, c.ultimo_saliente_at, c.cliente_id, c.ia_at, c.foto].join(','); }).join('|');
      if (!primera && f === firma) return;
      firma = f; convs = r.data || [];
      var malos = A.nombreMalo ? convs.filter(function (c) { return A.nombreMalo(c.nombre); }).length : 0;
      ordenBtn.hidden = !malos; ordenBtn.lastChild.textContent = malos > 99 ? '99+' : String(malos);
      pintarFiltros(); pintarLista();
      var abierta = convs.filter(function (c) { return c.id === st.conv; })[0];
      if (abierta && primera) abrir(abierta, panel, wrap);
      else if (abierta && st.alCambiarConv) st.alCambiarConv(abierta);
      A.contarBandeja();
    }
    ui.recargar = function () { cargar(false); };
    await cargar(true);
    // Una vez al día se sincroniza solo con el celular al abrir la bandeja
    if (integ.waha) {
      var ult = 0; try { ult = Number(localStorage.getItem('ava-sinc-wa')) || 0; } catch (_) { /* */ }
      if (Date.now() - ult > 20 * 3600e3) sincronizar(false);
    }
    // Las conversaciones cambian al instante (Realtime); cada 60 s se revisa por si acaso
    var espera = null;
    function alCambiar() {
      if (!document.body.contains(wrap)) { window.removeEventListener('ava:conversacion', alCambiar); return; }
      clearTimeout(espera); espera = setTimeout(function () { cargar(false); }, 250);
    }
    window.addEventListener('ava:conversacion', alCambiar);
    var t = setInterval(function () {
      if (!document.body.contains(wrap)) { clearInterval(t); return; }
      if (!document.hidden) cargar(false);
    }, 60000);
  }

  /* ---------- El chat abierto, como en WhatsApp ---------- */
  // Hora en la lista: hoy la hora, ayer «Ayer», esta semana el día y antes la fecha
  function horaLista(iso) {
    if (!iso) return '';
    var d = new Date(iso), hoy = new Date();
    var dias = Math.floor((new Date(hoy.toDateString()) - new Date(d.toDateString())) / 864e5);
    if (dias === 0) return d.toLocaleTimeString('es-US', { hour: 'numeric', minute: '2-digit' });
    if (dias === 1) return 'Ayer';
    if (dias < 7) return d.toLocaleDateString('es-US', { weekday: 'long' });
    return d.toLocaleDateString('es-US', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }
  function nombreDia(iso) {
    var d = new Date(iso), hoy = new Date();
    var dias = Math.floor((new Date(hoy.toDateString()) - new Date(d.toDateString())) / 864e5);
    if (dias === 0) return 'Hoy';
    if (dias === 1) return 'Ayer';
    if (dias < 7) { var w = d.toLocaleDateString('es-US', { weekday: 'long' }); return w.charAt(0).toUpperCase() + w.slice(1); }
    return d.toLocaleDateString('es-US', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  // Palomitas: ✓ enviado, ✓✓ entregado, ✓✓ azul leído, reloj enviando, ! no se envió
  function palomitas(estado) {
    var ns = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 16 11'); s.setAttribute('class', 'wa-tick t-' + (estado || 'enviado')); s.setAttribute('aria-label', ESTADO_TXT[estado] || 'Enviado');
    var d = estado === 'enviando' ? 'M9 1.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM9 3.5V6l1.8 1.2'
      : estado === 'error' ? 'M9 1.5v6M9 10v.5'
      : estado === 'enviado' ? 'M3.5 5.8l2.6 2.6L12 2.4'
      : 'M1 5.8l2.6 2.6L9.5 2.4M6.6 7.7l.7.7L14.9 2.4';
    var p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.appendChild(p);
    return s;
  }
  var ESTADO_TXT = { enviando: 'Enviando', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', error: 'No se envió' };
  var EMOJIS = ['😊', '😂', '🙏', '👍', '👌', '🙌', '👏', '❤️', '😍', '🥰', '😉', '😅', '🤔', '😢', '😮', '🎉', '✅', '📄', '📎', '📅', '⏰', '📞', '💵', '🏠', '🚗', '✈️', '⭐', '🔥', '💪', '🤝', '👋', '🙂'];

  async function abrir(c, panel, wrap) {
    var turno = st.turno = (st.turno || 0) + 1;
    if (st.rtChat) { sb.removeChannel(st.rtChat); st.rtChat = null; }
    clearInterval(st.respaldo);
    panel.innerHTML = '';
    if (wrap) wrap.classList.add('con-chat');
    var habiaSinLeer = c.no_leidos || 0;
    var integ0 = await A.integraciones();
    if (turno !== st.turno) return;
    if (habiaSinLeer) {
      c.no_leidos = 0;
      sb.from('conversaciones').update({ no_leidos: 0 }).eq('id', c.id).then(function () { A.contarBandeja(); });
      // También queda leído en el celular
      if (integ0.waha && c.canal === 'whatsapp') sb.functions.invoke('waha', { body: { tipo: 'visto', conversacion_id: c.id } });
    }
    var nombre = nombreConv(c);
    var enlace = c.canal === 'messenger' ? 'https://business.facebook.com/latest/inbox/messenger' : c.canal === 'instagram' ? 'https://business.facebook.com/latest/inbox/instagram_direct' : null;
    panel.className = 'inbox-chat ch-' + c.canal;
    // Panel lateral con los datos del CRM: etapa, servicio, responsable, hacer cliente e IA
    var info = el('aside', { class: 'wa-info', hidden: !st.infoAbierta || null });
    var cuerpoChat = el('div', { class: 'wa-cuerpo' });
    var botonInfo = el('button', { type: 'button', class: 'wa-ib' + (st.infoAbierta ? ' on' : ''), title: 'Datos del contacto en el CRM', 'aria-label': 'Datos del contacto', onclick: function () {
      st.infoAbierta = !st.infoAbierta; info.hidden = !st.infoAbierta; botonInfo.classList.toggle('on', st.infoAbierta);
    } }, [A.icon('i-users', 'icon-sm')]);
    panel.appendChild(el('div', { class: 'chat-h' }, [
      el('button', { type: 'button', class: 'wa-ib chat-volver', 'aria-label': 'Volver a la lista', onclick: function () { wrap.classList.remove('con-chat'); } }, [A.icon('i-chevron-left', 'icon-sm')]),
      avatarConv(c),
      el('button', { type: 'button', class: 'chat-h-b', onclick: function () { botonInfo.click(); } }, [el('b', { text: nombre }), el('span', { class: 'chat-h-s', text: (c.canal !== 'whatsapp' ? (CANAL[c.canal] || CANAL.sms).n + ' · ' : '') + detalleConv(c) + (c.cliente_id ? ' · cliente' : '') })]),
      el('div', { class: 'chat-h-a' }, [
        c.cliente_id ? el('a', { class: 'wa-ib', href: '#/clientes/' + c.cliente_id, title: 'Ver ficha del cliente', 'aria-label': 'Ver ficha del cliente' }, [A.icon('i-file', 'icon-sm')]) : null,
        enlace ? el('a', { class: 'wa-ib', href: enlace, target: '_blank', rel: 'noopener', title: 'Abrir en Meta Business Suite', 'aria-label': 'Abrir en Meta Business Suite' }, [A.icon('i-external', 'icon-sm')]) : null,
        botonInfo
      ])
    ]));
    panel.appendChild(el('div', { class: 'wa-medio' }, [cuerpoChat, info]));
    st.iaVista = c.ia_at;
    var msgs = el('div', { class: 'chat-msgs' }, [el('div', { class: 'wa-cargando', text: 'Cargando mensajes…' })]);
    var bajar = el('button', { type: 'button', class: 'wa-bajar', hidden: true, 'aria-label': 'Ir al último mensaje', onclick: function () { msgs.scrollTo({ top: msgs.scrollHeight, behavior: 'smooth' }); } }, [A.icon('i-down', 'icon-sm'), el('span', { class: 'wa-bajar-n' })]);
    cuerpoChat.appendChild(msgs); cuerpoChat.appendChild(bajar);

    var pr = await Promise.all([
      sb.from('mensajes_chat').select('*').eq('conversacion_id', c.id).order('created_at', { ascending: false }).limit(400),
      A.recordar('respuestas_rapidas', function () { return sb.from('respuestas_rapidas').select('*').order('orden').then(function (x) { return x.data || []; }); })
    ]);
    if (turno !== st.turno) return; // mientras cargaba se abrió otro chat
    var lista = (pr[0].data || []).reverse();
    var urlDe = {};
    async function firmar(ms) {
      var rutas = [];
      ms.forEach(function (m) { (m.adjuntos || []).forEach(function (a) { if (!urlDe[a.path]) rutas.push(a.path); }); });
      if (!rutas.length) return;
      var fr = await sb.storage.from('chat').createSignedUrls(rutas, 3600);
      (fr.data || []).forEach(function (x) { if (x.signedUrl) urlDe[x.path] = x.signedUrl; });
    }
    await firmar(lista);
    msgs.innerHTML = '';
    var dia = '', ultimo = null, porId = {};
    function cercaDel(m) { return ultimo && ultimo.direccion === m.direccion && new Date(m.created_at) - new Date(ultimo.created_at) < 5 * 60000; }
    function poner(m, alFinal) {
      var d = new Date(m.created_at).toDateString();
      if (d !== dia) { dia = d; msgs.appendChild(el('div', { class: 'chat-dia' }, [el('span', { text: nombreDia(m.created_at) })])); ultimo = null; }
      var b = burbuja(c, m, urlDe, cercaDel(m));
      if (m.id) { b.setAttribute('data-id', m.id); porId[m.id] = b; }
      msgs.appendChild(b); ultimo = m;
      if (alFinal) b.querySelectorAll('img').forEach(function (i) { i.addEventListener('load', function () { if (cerca()) msgs.scrollTop = msgs.scrollHeight; }, { once: true }); });
      return b;
    }
    var marcaSinLeer = null;
    lista.forEach(function (m, i) {
      // «N mensajes sin leer», como en WhatsApp
      if (habiaSinLeer && i === lista.length - habiaSinLeer && m.direccion === 'entrante') {
        marcaSinLeer = el('div', { class: 'wa-sinleer' }, [el('span', { text: habiaSinLeer + ' mensaje' + (habiaSinLeer === 1 ? '' : 's') + ' sin leer' })]);
        msgs.appendChild(marcaSinLeer); ultimo = null;
      }
      poner(m);
    });
    var vacio = lista.length ? null : el('div', { class: 'wa-cargando', text: 'Sin mensajes todavía. Escribe el primero.' });
    if (vacio) msgs.appendChild(vacio);
    function cerca() { return msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120; }
    var nuevosAbajo = 0;
    msgs.addEventListener('scroll', function () {
      var c0 = cerca(); bajar.hidden = c0;
      if (c0) { nuevosAbajo = 0; bajar.querySelector('.wa-bajar-n').textContent = ''; }
    });
    requestAnimationFrame(function () {
      msgs.scrollTop = marcaSinLeer ? Math.max(0, marcaSinLeer.offsetTop - msgs.offsetTop - 40) : msgs.scrollHeight;
    });
    msgs.querySelectorAll('img').forEach(function (i) { i.addEventListener('load', function () { if (!marcaSinLeer && cerca()) msgs.scrollTop = msgs.scrollHeight; }, { once: true }); });

    // Mensajes enviados desde aquí que esperan la confirmación del servidor
    var pendientes = [];
    function alInstante(t, adjNombre) {
      if (vacio) { vacio.remove(); vacio = null; }
      var m = { direccion: 'saliente', texto: t || (adjNombre ? '[Archivo] ' + adjNombre : ''), created_at: new Date().toISOString(), estado: 'enviando' };
      var b = poner(m, true);
      msgs.scrollTop = msgs.scrollHeight;
      var p = { texto: m.texto, b: b, id: null };
      pendientes.push(p);
      return function (estado) { cambiarEstado(b, estado); if (estado === 'error') pendientes.splice(pendientes.indexOf(p), 1); };
    }
    function cambiarEstado(b, estado) {
      if (!b) return;
      b.classList.toggle('err', estado === 'error');
      var vieja = b.querySelector('.wa-tick');
      if (vieja) vieja.replaceWith(palomitas(estado));
    }
    // Tiempo real: los mensajes nuevos y las palomitas llegan solos al chat abierto
    async function recibir(m, evento) {
      if (!document.body.contains(panel) || st.conv !== c.id) return;
      if (evento === 'UPDATE') {
        if (porId[m.id]) { cambiarEstado(porId[m.id], m.direccion === 'saliente' ? m.estado : null); if ((m.adjuntos || []).length && !porId[m.id].querySelector('.adjs')) { await firmar([m]); var nb = burbuja(c, m, urlDe, porId[m.id].classList.contains('seg')); nb.setAttribute('data-id', m.id); porId[m.id].replaceWith(nb); porId[m.id] = nb; } }
        return;
      }
      if (porId[m.id]) return;
      // Es el eco de un mensaje que se envió desde aquí: se le pone su id y su estado
      var conAdj = (m.adjuntos || []).length;
      var p = m.direccion === 'saliente' ? pendientes.filter(function (x) { return conAdj ? /^\[Archivo\]/.test(x.texto) : x.texto === m.texto; })[0] : null;
      if (p) {
        pendientes.splice(pendientes.indexOf(p), 1);
        if (conAdj) { await firmar([m]); var nb = burbuja(c, m, urlDe, p.b.classList.contains('seg')); p.b.replaceWith(nb); p.b = nb; }
        p.b.setAttribute('data-id', m.id); porId[m.id] = p.b; cambiarEstado(p.b, m.estado); return;
      }
      if (vacio) { vacio.remove(); vacio = null; }
      var abajo = cerca();
      await firmar([m]);
      poner(m, true);
      if (abajo || m.direccion === 'saliente') msgs.scrollTop = msgs.scrollHeight;
      else { nuevosAbajo++; bajar.hidden = false; bajar.querySelector('.wa-bajar-n').textContent = nuevosAbajo; }
      if (m.direccion === 'entrante' && !document.hidden) {
        sb.from('conversaciones').update({ no_leidos: 0 }).eq('id', c.id).then(function () { A.contarBandeja(); });
        if (integ0.waha && c.canal === 'whatsapp') { clearTimeout(st.vistoT); st.vistoT = setTimeout(function () { sb.functions.invoke('waha', { body: { tipo: 'visto', conversacion_id: c.id } }); }, 1500); }
      }
    }
    st.rtOk = false;
    st.rtChat = sb.channel('chat-' + c.id).on('postgres_changes', { event: '*', schema: 'public', table: 'mensajes_chat', filter: 'conversacion_id=eq.' + c.id }, function (p) {
      if (p.new && p.new.id) recibir(p.new, p.eventType);
    }).subscribe(function (s) { st.rtOk = s === 'SUBSCRIBED'; });
    // Respaldo por si el tiempo real se corta: cada 20 s se piden los mensajes nuevos
    var ultimaFecha = lista.length ? lista[lista.length - 1].created_at : new Date(0).toISOString();
    st.respaldo = setInterval(async function () {
      if (!document.body.contains(panel) || st.conv !== c.id) { clearInterval(st.respaldo); return; }
      if (document.hidden || st.rtOk) return;
      var n = await sb.from('mensajes_chat').select('*').eq('conversacion_id', c.id).gt('created_at', ultimaFecha).order('created_at').limit(50);
      (n.data || []).forEach(function (m) { ultimaFecha = m.created_at; recibir(m, 'INSERT'); });
    }, 20000);
    // Cuando cambian los datos de la conversación (IA, etapa…) se actualiza solo el panel lateral
    st.alCambiarConv = function (nc) {
      if (nc.id !== c.id) return;
      if (nc.ia_at !== st.iaVista) { Object.assign(c, nc); st.iaVista = nc.ia_at; pintarInfo(); }
    };

    var directo = conectado(integ0, c.canal);
    // Meta solo deja responder con texto libre dentro de las 24 h siguientes al último mensaje del cliente (WAHA no tiene ese límite)
    var horas = c.ultimo_entrante_at ? (Date.now() - new Date(c.ultimo_entrante_at).getTime()) / 3600e3 : null;
    var cerrada = directo && c.canal !== 'whatsapp' && horas !== null && horas > 24;
    var txt = el('textarea', { class: 'wa-txt', rows: 1, placeholder: 'Escribe un mensaje', title: 'Enter envía · Shift + Enter hace una nueva línea', maxlength: 4000 });
    txt.value = (st.borradores || {})[c.id] || '';
    function crecer() { txt.style.height = 'auto'; txt.style.height = Math.min(txt.scrollHeight, 140) + 'px'; pintarBoton(); }
    txt.addEventListener('input', function () { st.borradores = st.borradores || {}; st.borradores[c.id] = txt.value; crecer(); });
    function insertar(t) {
      var a = txt.selectionStart || txt.value.length, b = txt.selectionEnd || a;
      txt.value = txt.value.slice(0, a) + t + txt.value.slice(b); txt.focus(); txt.selectionStart = txt.selectionEnd = a + t.length; crecer();
    }
    // Emojis y respuestas rápidas en un menú, como en WhatsApp
    var rap = pr[1] || [];
    var primerNombre = (c.clientes && c.clientes.nombre) || (c.nombre && c.nombre.charAt(0) !== '@' ? c.nombre.split(' ')[0] : '');
    var menu = el('div', { class: 'wa-menu', hidden: true });
    function abrirMenu(tipo) {
      if (!menu.hidden && menu.getAttribute('data-t') === tipo) { menu.hidden = true; return; }
      menu.innerHTML = ''; menu.setAttribute('data-t', tipo); menu.hidden = false;
      if (tipo === 'emoji') EMOJIS.forEach(function (e) { menu.appendChild(el('button', { type: 'button', class: 'wa-emo', text: e, onclick: function () { insertar(e); } })); });
      else {
        if (!rap.length) menu.appendChild(el('div', { class: 'muted', style: 'padding:8px', text: 'Aún no hay respuestas rápidas. Créalas en la pestaña «Respuestas rápidas».' }));
        rap.forEach(function (q) {
          menu.appendChild(el('button', { type: 'button', class: 'wa-rap', onclick: function () { txt.value = q.texto.replace(/\{nombre\}/g, primerNombre).replace(/ ,/g, ','); menu.hidden = true; crecer(); txt.focus(); } }, [el('b', { text: q.titulo }), el('span', { text: q.texto })]));
        });
      }
    }
    document.addEventListener('mousedown', function cerrarMenu(e) {
      if (!document.body.contains(menu)) { document.removeEventListener('mousedown', cerrarMenu); return; }
      if (!menu.hidden && !menu.contains(e.target) && !e.target.closest('.wa-ib-menu')) menu.hidden = true;
    });
    // Adjuntar foto o archivo (solo con el canal conectado)
    var pendiente = null;
    var previa = el('div', { class: 'adj-prev', hidden: true });
    var archivo = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4', hidden: true });
    function pintarPrevia() {
      previa.innerHTML = ''; previa.hidden = !pendiente; pintarBoton();
      if (!pendiente) return;
      previa.appendChild(el('span', { class: 'adj-f' }, [A.icon(/^image\//.test(pendiente.type) ? 'i-image' : 'i-file', 'icon-sm'), el('b', { text: pendiente.name }), el('span', { class: 'muted', text: tam(pendiente.size) })]));
      previa.appendChild(el('button', { type: 'button', class: 'link-btn', text: 'Quitar', onclick: function () { pendiente = null; archivo.value = ''; pintarPrevia(); } }));
    }
    archivo.addEventListener('change', function () {
      var f = archivo.files[0]; if (!f) return;
      if (f.size > 25 * 1024 * 1024) { A.toast('El archivo supera 25 MB.', 'error'); archivo.value = ''; return; }
      pendiente = f; pintarPrevia(); txt.focus();
    });
    var clip = el('button', { type: 'button', class: 'wa-ib', 'aria-label': 'Adjuntar foto o archivo', title: directo ? 'Adjuntar foto o PDF' : 'Para enviar archivos desde el CRM, el canal debe estar conectado', onclick: function () {
      if (cerrada) { window.open(enlace, '_blank', 'noopener'); return; }
      if (!directo) { A.toast((CANAL[c.canal] || CANAL.sms).n + ' aún no está conectado: envía el archivo desde tu teléfono.', 'error'); return; }
      archivo.click();
    } }, [A.icon('i-clip', 'icon-sm')]);

    var enviando = false;
    var enviar = el('button', { class: 'wa-enviar', type: 'button', 'aria-label': 'Enviar', onclick: async function () {
      var t = txt.value.trim(); if (!t && !pendiente) { txt.focus(); return; }
      if (enviando) return;
      if (cerrada) { window.open(enlace, '_blank', 'noopener'); return; }
      if (directo) {
        enviando = true;
        var cuerpo = { conversacion_id: c.id, texto: t };
        var arch = pendiente;
        // El mensaje aparece en el chat enseguida; el servidor confirma después
        txt.value = ''; if (st.borradores) delete st.borradores[c.id]; pendiente = null; archivo.value = ''; pintarPrevia(); crecer();
        var marcar = alInstante(t, arch && arch.name);
        enviando = false;
        if (arch) {
          var ruta = c.id + '/' + Date.now() + '-' + limpio(arch.name);
          var up = await sb.storage.from('chat').upload(ruta, arch, { contentType: arch.type || 'application/octet-stream' });
          if (up.error) { marcar('error'); A.toast('No se pudo subir el archivo.', 'error'); if (!txt.value) txt.value = t; pendiente = arch; pintarPrevia(); return; }
          cuerpo.adjunto = { path: ruta, nombre: arch.name, tipo: arch.type || 'application/octet-stream' };
        }
        var env = await sb.functions.invoke('enviar-mensaje', { body: cuerpo });
        if (!env.error) { marcar('enviado'); c.ultimo_texto = t || '[Archivo]'; return; }
        marcar('error');
        if (!txt.value) { txt.value = t; crecer(); }
        var info = await leerError(env.error);
        if (!(info.codigo === 'fuera_ventana' && c.canal === 'whatsapp')) { A.toast(info.error || 'No se pudo enviar.', 'error'); return; }
        if (!confirm('Pasaron más de 24 horas desde su último mensaje, así que WhatsApp no deja escribirle desde el CRM con texto libre. ¿Abrir tu WhatsApp con el mensaje listo?')) return;
        txt.value = ''; crecer();
      } else {
        txt.value = ''; crecer();
        alInstante(t)('enviado');
      }
      if (c.canal === 'whatsapp' || c.canal === 'sms') window.open(A.wa(c.contacto, t), '_blank', 'noopener');
      Promise.all([
        sb.from('mensajes_chat').insert({ conversacion_id: c.id, direccion: 'saliente', texto: t }),
        sb.from('conversaciones').update({ ultimo_texto: t.slice(0, 200), ultimo_at: new Date().toISOString() }).eq('id', c.id)
      ]).then(function (x) { if (x[0].error) A.toast('No se pudo guardar el mensaje en el CRM.', 'error'); });
    }, title: cerrada ? 'Responder en Meta Business Suite' : directo ? 'Enviar (Enter)' : c.canal === 'whatsapp' ? 'Abrir tu WhatsApp con el mensaje listo' : 'Registrar la respuesta en el CRM' }, [A.icon(cerrada ? 'i-external' : 'i-send', 'icon-sm')]);
    function pintarBoton() { enviar.classList.toggle('listo', !!(txt.value.trim() || pendiente)); }
    // Como en WhatsApp: Enter envía y Shift + Enter hace un salto de línea (en el celular, Enter es salto de línea)
    txt.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey) return;
      if (!(e.ctrlKey || e.metaKey) && matchMedia('(pointer: coarse)').matches) return;
      e.preventDefault(); enviar.click();
    });
    cuerpoChat.appendChild(el('div', { class: 'chat-f' }, [
      cerrada ? el('div', { class: 'wa-aviso' }, [A.icon('i-alert', 'icon-sm'), 'Pasaron más de 24 h desde su último mensaje: Meta no deja responder desde el CRM. Contesta en Meta Business Suite.']) : null,
      !directo && c.canal === 'whatsapp' ? el('div', { class: 'wa-aviso' }, [A.icon('i-alert', 'icon-sm'), 'WhatsApp no está conectado al CRM: al enviar se abre tu WhatsApp con el mensaje listo. Conéctalo en Ajustes → Integraciones.']) : null,
      c.no_molestar ? el('div', { class: 'wa-aviso' }, [A.icon('i-alert', 'icon-sm'), el('span', { text: 'Pidió BAJA: no recibe avisos automáticos ni campañas. Tú sí puedes contestarle aquí. ' }),
        el('button', { type: 'button', class: 'link-btn', text: 'Volver a activar', onclick: async function () {
          if (!confirm('¿Volver a enviarle avisos automáticos? Hazlo solo si el cliente te lo pidió.')) return;
          var u = await sb.from('conversaciones').update({ no_molestar: false, no_molestar_at: null }).eq('id', c.id);
          if (u.error) { A.toast('No se pudo cambiar.', 'error'); return; }
          c.no_molestar = false; this.closest('.wa-aviso').remove(); A.toast('Avisos automáticos activados de nuevo.');
        } })]) : null,
      menu, previa, archivo,
      el('div', { class: 'chat-esc' }, [
        el('button', { type: 'button', class: 'wa-ib wa-ib-menu', 'aria-label': 'Emojis', title: 'Emojis', onclick: function () { abrirMenu('emoji'); } }, [el('span', { class: 'wa-emo-ic', text: '🙂' })]),
        el('button', { type: 'button', class: 'wa-ib wa-ib-menu', 'aria-label': 'Respuestas rápidas', title: 'Respuestas rápidas', onclick: function () { abrirMenu('rapidas'); } }, [A.icon('i-zap', 'icon-sm')]),
        clip, el('div', { class: 'wa-caja' }, [txt]), enviar
      ])
    ]));
    function pintarInfo() {
      info.innerHTML = '';
      info.appendChild(el('div', { class: 'wa-info-h' }, [el('b', { text: 'Datos del contacto' }), el('button', { type: 'button', class: 'wa-ib', 'aria-label': 'Cerrar', onclick: function () { botonInfo.click(); } }, [A.icon('i-x', 'icon-sm')])]));
      info.appendChild(el('div', { class: 'wa-info-p' }, [avatarConv(c, true), el('b', { text: nombre }), el('span', { class: 'muted', text: detalleConv(c) })]));
      info.appendChild(barraProspecto(c, panel, wrap));
      info.appendChild(cajaIA(c, txt, integ0, crecer));
    }
    pintarInfo();
    if (txt.value) crecer();
    if (!matchMedia('(pointer: coarse)').matches) txt.focus({ preventScroll: true });
  }

  function burbuja(c, m, urlDe, seguido) {
    var hora = new Date(m.created_at).toLocaleTimeString('es-US', { hour: 'numeric', minute: '2-digit' });
    var adj = m.adjuntos || [];
    var texto = m.texto || '';
    // «[Foto]», «[Archivo] nombre»…: con el archivo a la vista sobra la etiqueta
    if (adj.length) { texto = texto.replace(/^\[[^\]]+\]\s*/, ''); if (adj[0] && texto === adj[0].nombre) texto = ''; }
    var sale = m.direccion !== 'entrante';
    return el('div', { class: 'bub ' + (sale ? 'out' : 'in') + (seguido ? ' seg' : '') + (m.estado === 'error' ? ' err' : '') + (adj.length ? ' con-adj' : '') }, [
      adj.length ? el('div', { class: 'adjs' }, adj.map(function (a) { return verAdjunto(c, m, a, urlDe[a.path]); })) : null,
      texto ? el('p', { text: texto }) : null,
      el('span', { class: 'wa-meta' }, [m.bot ? el('em', { class: 'wa-bot', text: 'asistente' }) : (m.automatico ? el('em', { text: 'automático' }) : null), el('span', { text: hora }), sale ? palomitas(m.estado || 'enviado') : null])
    ]);
  }

  /* ---------- Fotos y archivos del chat ---------- */
  function limpio(n) { return String(n || 'archivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80); }
  function tam(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  // Texto de la nota de voz (lo escribe la IA al llegar el audio)
  function transcripcion(c, m, a) {
    if (a.transcripcion) return el('div', { class: 'adj-tr' }, [el('span', { class: 'adj-tr-k' }, [A.icon('i-sparkles', 'icon-sm'), 'Transcripción']), el('p', { text: a.transcripcion })]);
    if (a.transcripcion === '') return el('div', { class: 'adj-tr vacia', text: 'La nota de voz no tiene palabras que transcribir.' });
    var reciente = Date.now() - new Date(m.created_at).getTime() < 3 * 60000 && !a.transcripcion_error;
    if (reciente) return el('div', { class: 'adj-tr pend' }, [el('span', { class: 'adj-tr-k' }, [A.icon('i-sparkles', 'icon-sm'), 'Transcribiendo…'])]);
    var caja = el('div', { class: 'adj-tr pend' });
    var b = el('button', { type: 'button', class: 'link-btn', text: a.transcripcion_error ? 'Intentar de nuevo' : 'Transcribir a texto', onclick: async function () {
      b.disabled = true; b.textContent = 'Transcribiendo…';
      if (a.transcripcion_error) {
        await sb.from('mensajes_chat').update({ adjuntos: (m.adjuntos || []).map(function (x) { if (x.path !== a.path) return x; var y = Object.assign({}, x); delete y.transcripcion_error; return y; }) }).eq('id', m.id);
      }
      var r = await sb.functions.invoke('ia-mensajes', { body: { conversacion_id: c.id } });
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } A.toast(e.codigo === 'no_conectado' ? 'Conecta el asistente con IA en Ajustes para transcribir.' : (e.error || 'No se pudo transcribir.'), 'error'); b.disabled = false; b.textContent = 'Transcribir a texto'; return; }
      var n = await sb.from('mensajes_chat').select('adjuntos').eq('id', m.id).maybeSingle();
      var x = ((n.data && n.data.adjuntos) || []).filter(function (y) { return y.path === a.path; })[0];
      if (x) { m.adjuntos = n.data.adjuntos; caja.replaceWith(transcripcion(c, m, x)); }
    } });
    if (a.transcripcion_error) caja.appendChild(el('span', { class: 'muted', text: a.transcripcion_error + ' ' }));
    caja.appendChild(b);
    return caja;
  }
  function verAdjunto(c, m, a, url) {
    var caja = el('div', { class: 'adj' });
    if (!url) { caja.appendChild(el('span', { class: 'adj-f' }, [A.icon('i-file', 'icon-sm'), el('b', { text: a.nombre }), el('span', { class: 'muted', text: 'No disponible' })])); return caja; }
    if (/^image\//.test(a.tipo)) caja.appendChild(el('a', { class: 'adj-img', href: url, target: '_blank', rel: 'noopener', title: 'Ver en grande' }, [el('img', { src: url, alt: a.nombre })]));
    else if (/^video\//.test(a.tipo)) caja.appendChild(el('video', { src: url, controls: true, preload: 'metadata', class: 'adj-vid' }));
    else if (/^audio\//.test(a.tipo)) { caja.appendChild(el('audio', { src: url, controls: true, preload: 'none' })); caja.appendChild(transcripcion(c, m, a)); }
    else caja.appendChild(el('a', { class: 'adj-f', href: url, target: '_blank', rel: 'noopener' }, [A.icon('i-file', 'icon-sm'), el('b', { text: a.nombre }), a.tam ? el('span', { class: 'muted', text: tam(a.tam) }) : null]));
    var acc = el('div', { class: 'adj-acc' }, [
      el('button', { type: 'button', class: 'link-btn', text: 'Descargar', onclick: async function () {
        var d = await sb.storage.from('chat').createSignedUrl(a.path, 120, { download: a.nombre });
        if (d.data) location.href = d.data.signedUrl; else A.toast('No se pudo descargar.', 'error');
      } })
    ]);
    if (A.puede('documentos')) {
      var g = el('button', { type: 'button', class: 'link-btn', text: a.guardado ? 'Guardado en documentos ✓' : 'Guardar en documentos', disabled: !!a.guardado, onclick: function () { guardarEnDocs(c, m, a, g); } });
      acc.appendChild(g);
    }
    caja.appendChild(acc);
    return caja;
  }
  // Copia el archivo del chat a los Documentos del cliente
  async function guardarEnDocs(c, m, a, boton) {
    if (!c.cliente_id) { A.toast('Primero conviértelo en cliente con el botón de arriba.', 'error'); return; }
    boton.disabled = true; boton.textContent = 'Guardando…';
    var bl = await sb.storage.from('chat').download(a.path);
    if (bl.error) { boton.disabled = false; boton.textContent = 'Guardar en documentos'; A.toast('No se pudo leer el archivo.', 'error'); return; }
    var ruta = 'clientes/' + c.cliente_id + '/' + Date.now() + '-' + limpio(a.nombre);
    var up = await sb.storage.from('documentos').upload(ruta, bl.data, { contentType: a.tipo, upsert: false });
    var ins = up.error ? up : await sb.from('documentos').insert({ cliente_id: c.cliente_id, nombre: a.nombre.slice(0, 200), path: ruta, tipo: a.tipo, tamano: a.tam || bl.data.size });
    if (ins.error) { boton.disabled = false; boton.textContent = 'Guardar en documentos'; A.toast('No se pudo guardar en documentos.', 'error'); return; }
    a.guardado = true;
    await sb.from('mensajes_chat').update({ adjuntos: (m.adjuntos || []).map(function (x) { return x.path === a.path ? Object.assign({}, x, { guardado: true }) : x; }) }).eq('id', m.id);
    boton.textContent = 'Guardado en documentos ✓';
    A.toast('Guardado en los documentos del cliente.', 'ok');
  }

  /* ---------- Asistente con IA: resumen, interés y respuesta sugerida (nunca envía solo) ---------- */
  function cajaIA(c, txt, integ, crecer) {
    var caja = el('div', { class: 'ia-box' });
    if (!integ.ia && !c.ia) return caja;
    function pintar(cargando) {
      caja.innerHTML = '';
      var ia = c.ia;
      var analizar = el('button', { type: 'button', class: 'link-btn', text: cargando ? 'Pensando…' : ia ? 'Otra sugerencia' : 'Analizar con IA', disabled: !!cargando, onclick: async function () {
        pintar(true);
        var r = await sb.functions.invoke('ia-mensajes', { body: { conversacion_id: c.id } });
        if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } A.toast(e.error || 'La IA no pudo responder.', 'error'); pintar(); return; }
        if (r.data && r.data.ia) { c.ia = r.data.ia; c.temperatura = r.data.ia.temperatura; c.ia_at = r.data.ia.at; st.iaVista = c.ia_at; }
        var m = await sb.from('conversaciones').select('memoria,memoria_at').eq('id', c.id).maybeSingle();
        if (m.data) { c.memoria = m.data.memoria; c.memoria_at = m.data.memoria_at; }
        pintar();
      } });
      if (!ia) { caja.appendChild(el('div', { class: 'ia-h' }, [el('span', { class: 'ia-t' }, [A.icon('i-sparkles', 'icon-sm'), 'Asistente con IA']), analizar])); return; }
      var datos = [ia.telefono ? 'Tel. ' + ia.telefono : null, ia.email ? ia.email : null].filter(Boolean).join(' · ');
      var resumen = (ia.resumen || '') + (datos ? ' · ' + datos : '');
      // Compacta: una línea con lo esencial; la sugerencia se abre solo si se pide
      var recuerda = c.memoria ? el('button', { type: 'button', class: 'link-btn', 'aria-expanded': String(!!st.memAbierta), text: st.memAbierta ? 'Ocultar memoria' : 'Lo que recuerda', title: 'Lo que el asistente recuerda de esta persona', onclick: function () { st.memAbierta = !st.memAbierta; pintar(); } }) : null;
      var ver = ia.sugerencia ? el('button', { type: 'button', class: 'link-btn', 'aria-expanded': String(!!st.iaAbierta), text: st.iaAbierta ? 'Ocultar sugerencia' : 'Ver sugerencia', onclick: function () { st.iaAbierta = !st.iaAbierta; pintar(); } }) : null;
      caja.appendChild(el('div', { class: 'ia-h' }, [
        el('span', { class: 'ia-t' }, [A.icon('i-sparkles', 'icon-sm'), 'IA']), pastillaTemp(ia.temperatura),
        ia.servicio && A.SERVICIOS[ia.servicio] ? el('span', { class: 'muted ia-busca', text: 'Busca: ' + A.SERVICIOS[ia.servicio].corto }) : null,
        ia.idioma === 'en' ? el('span', { class: 'muted', text: 'Escribe en inglés' }) : null,
        el('span', { class: 'ia-r', title: resumen, text: resumen }), recuerda, ver, analizar
      ]));
      if (c.memoria && st.memAbierta) {
        caja.appendChild(el('div', { class: 'ia-s ia-mem' }, [
          el('small', { class: 'muted', text: 'Lo que recuerda de esta persona' + (c.memoria_at ? ' · actualizado ' + new Date(c.memoria_at).toLocaleDateString('es-US', { day: 'numeric', month: 'short' }) : '') + '. Lo usa el asistente de WhatsApp para no volver a preguntar.' }),
          el('p', { text: c.memoria }),
          el('button', { type: 'button', class: 'mini-btn', text: 'Olvidar', onclick: async function () {
            if (!confirm('¿Olvidar lo que recuerda de esta persona? Se volverá a armar con los próximos mensajes.')) return;
            if (await guardarConv(c, { memoria: null, memoria_at: null })) { st.memAbierta = false; pintar(); A.toast('Memoria borrada'); }
          } })]));
      }
      if (ia.sugerencia && st.iaAbierta) {
        caja.appendChild(el('div', { class: 'ia-s' }, [el('p', { text: ia.sugerencia }),
          el('button', { type: 'button', class: 'mini-btn', text: 'Usar esta respuesta', onclick: function () { txt.value = ia.sugerencia; if (crecer) crecer(); txt.focus(); } })]));
      }
    }
    pintar();
    return caja;
  }

  /* ---------- Prospecto: etapa, servicio, responsable y convertir en cliente ---------- */
  async function guardarConv(c, cambios) {
    var r = await sb.from('conversaciones').update(cambios).eq('id', c.id).select('*').single();
    if (r.error) { A.toast('No se pudo guardar.', 'error'); return false; }
    Object.assign(c, r.data);
    if (ui.recargar) ui.recargar();
    return true;
  }
  function barraProspecto(c, panel, wrap) {
    var barra = el('div', { class: 'chat-p' });
    // La etapa es un solo selector de color: ocupa una fila en vez de cinco botones
    var etapas = el('select', { class: 'input sm et-sel', 'aria-label': 'Etapa' }, Object.keys(ETAPAS).map(function (k) { return el('option', { value: k, text: ETAPAS[k] }); }));
    function pintarEtapas() { etapas.value = c.etapa || 'nuevo'; etapas.className = 'input sm et-sel et-' + etapas.value; }
    etapas.addEventListener('change', async function () {
      var k = etapas.value;
      if (k === 'cliente' && !c.cliente_id) { pintarEtapas(); convertir(c, panel, wrap); return; }
      var antes = c.etapa; c.etapa = k; pintarEtapas();
      if (!(await guardarConv(c, { etapa: k }))) { c.etapa = antes; pintarEtapas(); }
    });
    pintarEtapas();
    var serv = el('select', { class: 'input sm', 'aria-label': 'Servicio de interés' }, [el('option', { value: '', text: 'Servicio de interés…' })].concat(Object.keys(A.SERVICIOS).filter(function (k) { return k !== 'otro'; }).map(function (k) {
      return el('option', { value: k, text: A.SERVICIOS[k].corto === 'Otro' ? A.SERVICIOS[k].label : A.SERVICIOS[k].corto });
    })));
    serv.value = c.servicio || '';
    serv.addEventListener('change', function () { guardarConv(c, { servicio: serv.value || null }); });
    var asig = el('select', { class: 'input sm', 'aria-label': 'Responsable' }, [el('option', { value: '', text: 'Sin asignar' })]);
    A.equipo().then(function (eq) {
      eq.forEach(function (m) { asig.appendChild(el('option', { value: m.user_id, text: m.nombre || 'Equipo' })); });
      asig.value = c.asignado_a || '';
    });
    asig.addEventListener('change', function () { guardarConv(c, { asignado_a: asig.value || null }); });
    barra.appendChild(etapas);
    if (c.canal === 'whatsapp') barra.appendChild(estadoBot(c));
    barra.appendChild(el('div', { class: 'chat-p-r' }, [serv, asig,
      c.cliente_id ? null : el('button', { type: 'button', class: 'btn btn-dark btn-sm', title: 'Convertir en cliente', onclick: function () { convertir(c, panel, wrap); } }, [A.icon('i-user-plus', 'icon-sm'), el('span', { text: 'Hacer cliente' })])
    ]));
    return barra;
  }
  // Asistente virtual en este chat: encendido, en pausa (porque contestó una persona) o apagado
  var botCfg = null;
  function estadoBot(c) {
    var caja = el('div', { class: 'bot-chat' });
    async function pintar() {
      if (!botCfg) { var r = await sb.from('ajustes').select('valor').eq('clave', 'bot').maybeSingle(); botCfg = (r.data && r.data.valor) || {}; }
      caja.innerHTML = '';
      var pausa = c.bot_hasta && new Date(c.bot_hasta) > new Date();
      var cliente = c.cliente_id && !c.bot_cliente;
      var txt, cls = 'off';
      if (!botCfg.activo) txt = 'Asistente virtual apagado para todos (Automatizaciones).';
      else if (c.bot === 'apagado') txt = 'Asistente virtual apagado en este chat.';
      else if (cliente) txt = 'El asistente no contesta aquí: ya es cliente.';
      else if (pausa) { txt = 'Asistente en pausa hasta ' + new Date(c.bot_hasta).toLocaleString('es-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' porque lo atiende una persona.'; cls = 'pausa'; }
      else { txt = 'El asistente virtual contesta este chat' + (c.servicio === 'credito' ? ' (crédito: ofrece llamada).' : c.bot_cita ? ' (con cita activada).' : ' (sin ofrecer cita).'); cls = 'on'; }
      var acciones = [];
      if (botCfg.activo && !cliente) {
        if (pausa && c.bot !== 'apagado') acciones.push(el('button', { type: 'button', class: 'link-btn', text: 'Reactivar ahora', onclick: async function () { if (await guardarConv(c, { bot_hasta: null })) pintar(); } }));
        // Fuera de crédito el bot no ofrece cita, salvo que se active para esta persona
        if (c.servicio !== 'credito' && c.bot !== 'apagado') acciones.push(el('button', { type: 'button', class: 'link-btn', title: 'El bot solo ofrece cita en crédito. Actívala para esta persona si hace falta.', text: c.bot_cita ? 'Quitar cita' : 'Ofrecerle cita', onclick: async function () {
          var v = !c.bot_cita;
          if (await guardarConv(c, { bot_cita: v })) { A.toast(v ? 'El asistente le puede ofrecer cita a esta persona.' : 'El asistente ya no le ofrece cita.'); pintar(); }
        } }));
        acciones.push(el('button', { type: 'button', class: 'link-btn', text: c.bot === 'apagado' ? 'Encender aquí' : 'Apagar aquí', onclick: async function () {
          var nuevo = c.bot === 'apagado' ? 'auto' : 'apagado';
          if (await guardarConv(c, nuevo === 'auto' ? { bot: nuevo, bot_hasta: null } : { bot: nuevo })) { A.toast(nuevo === 'auto' ? 'El asistente vuelve a contestar este chat.' : 'El asistente ya no contestará este chat.'); pintar(); }
        } }));
      }
      caja.className = 'bot-chat ' + cls;
      caja.appendChild(A.icon('i-sparkles', 'icon-sm'));
      caja.appendChild(el('span', { text: txt }));
      acciones.forEach(function (b) { caja.appendChild(b); });
    }
    pintar();
    return caja;
  }

  var ORIGEN_CANAL = { whatsapp: 'whatsapp', messenger: 'facebook', instagram: 'instagram', sms: 'otro' };
  function convertir(c, panel, wrap) {
    var ia = c.ia || {};
    var partes = ((c.nombre && c.nombre.charAt(0) !== '@' ? c.nombre.replace(/\.$/, '') : '') || ia.nombre || '').trim().split(/\s+/);
    var servicios = [['', 'No por ahora']].concat(Object.keys(A.SERVICIOS).filter(function (k) { return !A.SERVICIOS[k].oculto; }).map(function (k) { return [k, A.SERVICIOS[k].label]; }));
    A.modal({
      titulo: 'Convertir en cliente', ok: 'Crear cliente',
      campos: [
        { k: 'nombre', label: 'Nombre', required: true, max: 120, value: partes[0] || '' },
        { k: 'apellidos', label: 'Apellidos', max: 120, value: partes.slice(1).join(' ') },
        { k: 'telefono', label: 'Teléfono', type: 'tel', max: 40, value: c.canal === 'whatsapp' ? c.contacto : (ia.telefono || '') },
        { k: 'email', label: 'Correo', type: 'email', max: 200, value: ia.email || '' },
        { k: 'servicio', label: 'Abrir un caso de', type: 'select', full: true, options: servicios, value: c.servicio && A.SERVICIOS[c.servicio] && !A.SERVICIOS[c.servicio].oculto ? c.servicio : '' }
      ],
      guardar: async function (d, aviso) {
        if (!d.nombre) { A.msg(aviso, 'Escribe el nombre.'); return false; }
        var r = await A.nuevoClienteBD({ nombre: d.nombre, apellidos: d.apellidos || null, telefono: d.telefono || null, email: d.email || null, origen: ORIGEN_CANAL[c.canal] || 'otro' }).select('id').single();
        if (r.error) { A.msg(aviso, 'No se pudo crear el cliente.'); return false; }
        if (d.servicio) {
          var sv = A.SERVICIOS[d.servicio];
          await sb.from('casos').insert({ cliente_id: r.data.id, servicio: d.servicio, etapa: sv.etapas[0] });
        }
        await guardarConv(c, { cliente_id: r.data.id, etapa: 'cliente', nombre: [d.nombre, d.apellidos].filter(Boolean).join(' ').slice(0, 120), servicio: d.servicio || c.servicio || null });
        A.toast('Cliente creado' + (d.servicio ? ' con su caso abierto.' : '.'), 'ok');
        abrir(c, panel, wrap, true);
      }
    });
  }

  async function nuevaConv() {
    var cl = await A.clientesBasicos();
    A.modal({
      titulo: 'Nueva conversación', ok: 'Abrir',
      campos: [
        { k: 'cliente_id', label: 'Cliente', type: 'select', full: true, options: [['', 'Otra persona (escribe el número)']].concat(cl.filter(function (c) { return c.telefono; }).map(function (c) { return [c.id, A.nombreDe(c) + ' · ' + c.telefono]; })) },
        { k: 'contacto', label: 'Teléfono (si no es cliente)', type: 'tel', max: 40 },
        { k: 'nombre', label: 'Nombre (si no es cliente)', max: 120 }
      ],
      guardar: async function (d, aviso) {
        var c = cl.filter(function (x) { return x.id === d.cliente_id; })[0];
        var tel = A.soloDigitos(c ? c.telefono : d.contacto);
        if (tel.length < 7) { A.msg(aviso, 'Escribe un teléfono válido.'); return false; }
        var r = await sb.from('conversaciones').upsert({ canal: 'whatsapp', contacto: tel, nombre: c ? A.nombreDe(c) : d.nombre, cliente_id: c ? c.id : null }, { onConflict: 'canal,contacto' }).select('id').single();
        if (r.error) { A.msg(aviso, 'No se pudo crear.'); return false; }
        st.conv = r.data.id; st.tab = 'chats'; st.canal = 'todos'; pintarTabs();
      }
    });
  }

  /* ---------- Por enviar (cola) ---------- */
  async function cola(box) {
    var r = await sb.from('cola_mensajes').select('*').eq('estado', 'pendiente').order('programado_para').limit(500);
    var lista = r.data || [];
    var ahora = new Date().toISOString();
    var integ = await A.integraciones();
    box.appendChild(el('p', { class: 'muted', style: 'margin:14px 0', text: 'Avisos y recordatorios que el sistema preparó: cambios de etapa, documentos, pagos, citas, reseñas, Franchise Tax y campañas. ' +
      (integ.whatsapp ? 'Toca «Enviar» y sale por WhatsApp Business desde el CRM. Si activas el envío automático (pestaña Automatizaciones), salen solos cada 10 minutos.' : 'Cuando conectemos la API se enviarán solos; por ahora toca «Enviar» y se abre WhatsApp con el mensaje listo.') }));
    if (!lista.length) { box.appendChild(el('div', { class: 'empty' }, [el('b', { text: 'Nada pendiente' }), 'Aquí aparecerán los mensajes automáticos listos para enviar.'])); return; }
    var card = el('div', { class: 'card' });
    lista.forEach(function (m) {
      var futuro = m.programado_para > ahora;
      card.appendChild(el('div', { class: 'qrow' + (futuro ? ' later' : '') }, [
        el('div', { class: 'qrow-b' }, [
          el('div', null, [el('span', { class: 'chip-s', text: TIPOS[m.tipo] || m.tipo }), ' ', el('b', { text: m.nombre || m.telefono }), el('span', { class: 'muted', text: ' · ' + (futuro ? 'programado ' + A.fecha(m.programado_para, true) : A.hace(m.created_at)) })]),
          el('p', { text: m.texto }),
          m.error ? el('p', { class: 'muted', style: 'color:var(--danger,#b4472f);font-size:12.5px', text: 'No se pudo enviar (' + m.intentos + ' intento' + (m.intentos === 1 ? '' : 's') + '): ' + m.error }) : null
        ]),
        el('div', { class: 'qrow-a' }, [
          el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: async function () {
            if (integ.whatsapp) {
              this.disabled = true;
              var env = await sb.functions.invoke('enviar-mensaje', { body: { cola_id: m.id } });
              if (env.error) { var info = await leerError(env.error); A.toast(info.error || 'No se pudo enviar.', 'error'); }
              else A.toast('Mensaje enviado.');
              pintarTabs();
              return;
            }
            window.open(A.wa(m.telefono, m.texto), '_blank', 'noopener');
            await sb.from('cola_mensajes').update({ estado: 'enviado', enviado_at: new Date().toISOString() }).eq('id', m.id);
            if (m.cliente_id) await registrarEnChat(m);
            pintarTabs();
          } }, [A.icon('i-send'), el('span', { text: 'Enviar' })]),
          el('button', { class: 'mini-btn', type: 'button', text: 'Descartar', onclick: async function () { await sb.from('cola_mensajes').update({ estado: 'cancelado' }).eq('id', m.id); pintarTabs(); } })
        ])
      ]));
    });
    box.appendChild(card);
  }
  async function registrarEnChat(m) {
    var tel = A.soloDigitos(m.telefono);
    var r = await sb.from('conversaciones').upsert({ canal: 'whatsapp', contacto: tel, nombre: m.nombre, cliente_id: m.cliente_id, ultimo_texto: m.texto.slice(0, 200), ultimo_at: new Date().toISOString() }, { onConflict: 'canal,contacto' }).select('id').single();
    if (r.data) await sb.from('mensajes_chat').insert({ conversacion_id: r.data.id, direccion: 'saliente', texto: m.texto, automatico: true });
  }

  /* ---------- Respuestas rápidas ---------- */
  async function rapidas(box) {
    var r = await sb.from('respuestas_rapidas').select('*').order('orden');
    var card = el('div', { class: 'card', style: 'margin-top:14px' }, [el('div', { class: 'card-h' }, [el('h3', { class: 't', text: 'Respuestas rápidas' }), el('button', { class: 'mini-btn', type: 'button', text: 'Nueva respuesta', onclick: function () { editarRapida(null); } })]),
      el('p', { class: 'muted', style: 'margin-bottom:10px', text: 'Úsalas con un clic dentro de cada conversación. Escribe {nombre} para poner el nombre del cliente.' })]);
    (r.data || []).forEach(function (q) {
      card.appendChild(el('button', { type: 'button', class: 'site-item-b', style: 'display:block;padding:12px 0;border-top:1px solid var(--line);width:100%', onclick: function () { editarRapida(q); } }, [el('b', { text: q.titulo }), el('span', { class: 'muted', text: q.texto })]));
    });
    box.appendChild(card);
  }
  function editarRapida(q) {
    var nuevo = !q; q = q || {};
    A.modal({
      titulo: nuevo ? 'Nueva respuesta rápida' : 'Respuesta rápida',
      campos: [{ k: 'titulo', label: 'Nombre corto', required: true, value: q.titulo, max: 80 }, { k: 'orden', label: 'Orden', type: 'number', value: q.orden || 10 }, { k: 'texto', label: 'Mensaje', type: 'textarea', full: true, required: true, value: q.texto, max: 2000 }],
      guardar: async function (d, aviso) {
        var r = nuevo ? await sb.from('respuestas_rapidas').insert(d) : await sb.from('respuestas_rapidas').update(d).eq('id', q.id);
        if (r.error) { A.msg(aviso, 'No se pudo guardar.'); return false; }
        A.olvidar('respuestas_rapidas'); pintarTabs();
      },
      borrar: nuevo ? null : async function () { await sb.from('respuestas_rapidas').delete().eq('id', q.id); A.olvidar('respuestas_rapidas'); pintarTabs(); }
    });
  }

  /* ---------- Automatizaciones ---------- */
  var AUTOS = [
    ['fuera_horario', 'Respuesta fuera de horario', 'Se envía sola cuando alguien escribe fuera de tu horario o cuando la activas porque no puedes contestar.', []],
    ['aviso_etapa', 'Aviso de cambio de etapa', 'Cuando mueves un caso de etapa, se prepara un aviso para el cliente.', ['nombre', 'servicio', 'etapa']],
    ['recordatorio_documentos', 'Recordatorio de documentos', 'Si a un caso le faltan documentos de su lista (o lleva más de 3 días esperando), se prepara un recordatorio semanal con lo que falta.', ['nombre', 'servicio', 'faltan', 'link_portal']],
    ['recordatorio_pago', 'Recordatorio de pago', 'Antes del día de pago y el mismo día, con el enlace para pagar. Sale para facturas pendientes y cobros mensuales que no se cobran solos con tarjeta. Antes de enviarlo se revisa que siga sin pagar.', ['nombre', 'monto', 'concepto', 'cuando', 'fecha', 'link_pago', 'numero']],
    ['formulario_incompleto', 'Formulario incompleto', 'Si alguien envía el Formulario de Inicio sin SSN, ID o licencia, comprobante de domicilio o empleo, se le pide solo lo que falta con su enlace personal y te queda una tarea. Cuando lo completa, la tarea cambia a «Revisar documentos».', ['nombre', 'faltan', 'link_completar']],
    ['resumen_ronda', 'Aviso mensual de la ronda', 'Una vez al mes, a cada cliente de reparación de crédito con el caso abierto: en qué ronda va y qué estamos haciendo. Nunca promete resultados.', ['nombre', 'ronda', 'estado', 'mes']],
    ['baja', 'Confirmación de BAJA', 'Si alguien responde BAJA, STOP o «no me escriban», deja de recibir mensajes automáticos y se le confirma con este texto. Si responde ALTA, vuelve a recibirlos. Tú siempre puedes escribirle desde el chat si él te escribe.', []],
    ['recordatorio_cita', 'Recordatorio de cita', 'Un día antes de cada cita.', ['nombre', 'fecha', 'hora']],
    ['resena', 'Pedir reseña de Google', 'Un día después de terminar un caso.', ['nombre', 'link_resena']],
    ['franchise_tax', 'Aviso de Franchise Tax', 'El 1 de abril, a los clientes con LLC.', ['nombre']],
    ['seguimiento', 'Seguimiento de prospectos', 'Si un prospecto deja de escribir o alguien llena un formulario y no se vuelve cliente, te creo una tarea esos días con este mensaje listo para copiar. Si vuelve a escribir, el conteo empieza de nuevo.', ['nombre', 'servicio']]
  ];
  // Opciones extra por automatización: [clave, etiqueta, tipo, opciones de la lista]
  var OPC = {
    recordatorio_pago: { campos: [
      ['dias_antes', 'Primer aviso', 'num', [['1', '1 día antes'], ['2', '2 días antes'], ['3', '3 días antes'], ['5', '5 días antes'], ['7', '7 días antes']]],
      ['dia_del_pago', 'El día del pago', 'bool', [['true', 'Sí, otro aviso'], ['false', 'No']]],
      ['solos', 'Se envía', 'bool', [['true', 'Solo, sin aprobar'], ['false', 'Después de que lo apruebes']]]
    ], correo: true },
    formulario_incompleto: { campos: [
      ['cada_dias', 'Volver a pedir cada', 'num', [['2', '2 días'], ['3', '3 días'], ['5', '5 días'], ['7', '7 días']]],
      ['maximo', 'Cuántas veces como máximo', 'num', [['1', '1 vez'], ['2', '2 veces'], ['3', '3 veces'], ['5', '5 veces']]]
    ], correo: true },
    resumen_ronda: { campos: [], correo: true }
  };
  function opciones(k, c) {
    var def = OPC[k];
    var fila = el('div', { class: 'bot-fila', style: 'margin-top:10px' }, def.campos.map(function (f) {
      var s2 = el('select', { class: 'input sm', 'data-o': f[0], 'data-t': f[2] }, f[3].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      var v = c[f[0]];
      if (v != null) s2.value = String(v);
      if (s2.selectedIndex < 0 || (v != null && s2.value !== String(v))) { s2.appendChild(el('option', { value: String(v), text: String(v) })); s2.value = String(v); }
      return el('label', {}, [el('span', { text: f[1] }), s2]);
    }));
    var partes = [def.campos.length ? fila : null];
    if (def.correo) {
      var on = el('input', { type: 'checkbox', 'data-o': 'correo', 'data-t': 'bool' }); on.checked = c.correo !== false;
      var asunto = el('input', { class: 'input sm', 'data-o': 'asunto', 'data-t': 'text', maxlength: 150 }); asunto.value = c.asunto || '';
      var cuerpo = el('textarea', { class: 'input', 'data-o': 'texto_correo', 'data-t': 'text', maxlength: 3000, style: 'min-height:120px' }); cuerpo.value = c.texto_correo || '';
      partes.push(el('label', { class: 'bot-op', style: 'margin-top:10px' }, [el('span', { class: 'switch' }, [on, el('span')]), el('span', {}, [el('b', { text: 'También por correo' }), el('small', { class: 'muted', text: 'Sale desde Gmail con un botón. Si no hay Gmail conectado, espera en Correos.' })])]));
      partes.push(el('details', { class: 'auto-mail' }, [el('summary', { text: 'Texto del correo' }),
        el('label', { class: 'bot-instr' }, [el('span', { text: 'Asunto' }), asunto]),
        el('label', { class: 'bot-instr' }, [el('span', { text: 'Mensaje' }), cuerpo])]));
    }
    return el('div', {}, partes);
  }

  /* ---------- Asistente virtual de WhatsApp ---------- */
  async function tarjetaBot(integ) {
    var r = await sb.from('ajustes').select('valor').eq('clave', 'bot').maybeSingle();
    var cfg = Object.assign({ activo: false, agendar: true, crear_clientes: true, estado_cita: 'confirmada', pausa_humano_horas: 24, max_dia: 25, avisarme: true, espera_seg: 9, instrucciones: '', ritmo: 'natural' }, (r.data && r.data.valor) || {});
    var duena = (A.yo() || {}).rol === 'admin';
    var listo = integ.waha;
    function sw(k) { var i = el('input', { type: 'checkbox', 'data-k': k, disabled: !duena }); i.checked = !!cfg[k]; return i; }
    function opcion(k, t, d) { return el('label', { class: 'bot-op' }, [el('span', { class: 'switch' }, [sw(k), el('span')]), el('span', {}, [el('b', { text: t }), el('small', { class: 'muted', text: d })])]); }
    function sel(k, ops) { var s2 = el('select', { class: 'input sm', 'data-k': k, disabled: !duena }, ops.map(function (o) { return el('option', { value: o[0], text: o[1] }); })); s2.value = String(cfg[k]); return s2; }
    var activo = sw('activo');
    var instr = el('textarea', { class: 'input', 'data-k': 'instrucciones', maxlength: 2000, disabled: !duena, style: 'min-height:90px', placeholder: 'Ej.: Los sábados solo atendemos taxes. Si preguntan por ITIN, diles que traigan su pasaporte. Llámame Ana, no «la licenciada».' });
    instr.value = cfg.instrucciones || '';
    var card = el('div', { class: 'card bot-card', style: 'margin-top:14px' }, [
      el('div', { class: 'card-h' }, [el('h3', { class: 't' }, [A.icon('i-sparkles', 'icon-sm'), ' Asistente virtual de WhatsApp']), el('span', { class: 'switch' }, [activo, el('span')])]),
      el('p', { class: 'muted', text: 'Contesta solo a personas nuevas y prospectos: entiende qué necesitan, resuelve dudas generales, pide su nombre y les agenda la cita en tu Agenda con los horarios libres. Los registra en Clientes y mueve su etapa. No contesta a clientes con trámites, ni a chats que estás atendiendo tú: si escribes en un chat, se calla ahí por las horas que elijas. Si piden una persona, mandan documentos o algo se complica, te pasa la conversación con una tarea y un aviso a tu WhatsApp. Recuerda lo que cada persona le contó y aprende de lo que tú contestas. No inventa precios (solo usa los que le enseñó el equipo), no da asesoría legal y dice que es un asistente virtual si se lo preguntan.' }),
      listo ? null : el('div', { class: 'wa-aviso' }, [A.icon('i-alert', 'icon-sm'), 'Necesita WhatsApp conectado con WAHA y la clave de Groq (Ajustes → Integraciones).']),
      duena ? null : el('p', { class: 'muted', style: 'font-size:12px', text: 'Solo la administradora puede cambiar estos ajustes.' }),
      el('div', { class: 'bot-ops' }, [
        opcion('agendar', 'Agendar citas', 'Ofrece horarios libres y deja la cita en la Agenda (y en Google Calendar si está conectado).'),
        opcion('crear_clientes', 'Registrar en Clientes', 'Al agendar, crea la ficha del cliente con su nombre y teléfono.'),
        opcion('avisarme', 'Avisarme por WhatsApp', 'Te escribe a tu número cuando agenda una cita o necesita una persona.')
      ]),
      el('div', { class: 'bot-fila' }, [
        el('label', {}, [el('span', { text: 'Las citas quedan' }), sel('estado_cita', [['confirmada', 'Confirmadas'], ['solicitada', 'Por confirmar']])]),
        el('label', {}, [el('span', { text: 'Se calla si contestas tú' }), sel('pausa_humano_horas', [['4', '4 horas'], ['12', '12 horas'], ['24', '24 horas'], ['72', '3 días'], ['168', '1 semana']])]),
        el('label', { title: 'Natural: la primera respuesta tarda 1–3 minutos y las siguientes 30 s–1,5 min (más fuera de horario), con «escribiendo…» y los textos largos en dos mensajes, como una persona.' }, [el('span', { text: 'Ritmo para contestar' }), sel('ritmo', [['natural', 'Natural (1–3 min)'], ['rapido', 'Rápido (10–25 s)']])]),
        el('label', {}, [el('span', { text: 'Máximo por chat al día' }), sel('max_dia', [['10', '10 mensajes'], ['25', '25 mensajes'], ['50', '50 mensajes']])])
      ]),
      el('label', { class: 'bot-instr' }, [el('span', { text: 'Indicaciones para el asistente (opcional)' }), instr]),
      simuladorBot(instr),
      conocimientoBot()
    ]);
    async function guardar() {
      var n = Object.assign({}, cfg);
      card.querySelectorAll('[data-k]').forEach(function (i) {
        var k = i.dataset.k;
        n[k] = i.type === 'checkbox' ? i.checked : (/^(pausa_humano_horas|espera_seg|max_dia)$/.test(k) ? Number(i.value) : i.value);
      });
      var u = await sb.from('ajustes').update({ valor: n }).eq('clave', 'bot');
      if (u.error) { A.toast('No se pudo guardar.', 'error'); return; }
      cfg = n; botCfg = n;
      A.toast(n.activo ? 'Asistente guardado: contesta solo.' : 'Asistente apagado.');
    }
    card.querySelectorAll('[data-k]').forEach(function (i) { i.addEventListener('change', guardar); });
    return card;
  }
  /* Lo que aprendió: cuando el asistente pasa un chat a una persona, lo que el equipo contesta ahí se convierte
     (sin datos personales) en una respuesta que el asistente usa con otros clientes. Aquí se revisa, corrige o borra. */
  function conocimientoBot() {
    var lista = el('div', { class: 'kb-l' }, [el('p', { class: 'muted', text: 'Cargando…' })]);
    var filtro = 'todo';
    function fila(k) {
      var p = el('input', { class: 'input sm', value: k.pregunta, maxlength: 600, 'aria-label': 'Pregunta' });
      var rsp = el('textarea', { class: 'input sm', maxlength: 2000, 'aria-label': 'Respuesta' }); rsp.value = k.respuesta;
      var f = el('div', { class: 'kb-i' + (k.estado === 'pausado' ? ' pausado' : '') }, [
        el('div', { class: 'kb-q' }, [el('b', { text: k.pregunta }), el('small', { class: 'muted', text: (k.origen === 'manual' ? 'Agregada a mano' : 'Aprendida de una respuesta del equipo') + ' · ' + new Date(k.updated_at).toLocaleDateString('es-US', { day: 'numeric', month: 'short' }) + (k.estado === 'pausado' ? ' · En pausa' : '') })]),
        el('p', { class: 'kb-r', text: k.respuesta }),
        el('div', { class: 'kb-acc' }, [
          el('button', { type: 'button', class: 'mini-btn', text: 'Editar', onclick: function () {
            f.innerHTML = ''; f.append(p, rsp, el('div', { class: 'kb-acc' }, [
              el('button', { type: 'button', class: 'mini-btn', text: 'Guardar', onclick: async function () {
                if (p.value.trim().length < 3 || rsp.value.trim().length < 2) { A.toast('Escribe la pregunta y la respuesta.', 'error'); return; }
                var u = await sb.from('bot_conocimiento').update({ pregunta: p.value.trim(), respuesta: rsp.value.trim() }).eq('id', k.id);
                if (u.error) A.toast('No se pudo guardar.', 'error'); else { A.toast('Guardado'); cargar(); }
              } }),
              el('button', { type: 'button', class: 'link-btn', text: 'Cancelar', onclick: cargar })]));
          } }),
          el('button', { type: 'button', class: 'mini-btn', text: k.estado === 'pausado' ? 'Activar' : 'Pausar', onclick: async function () {
            var u = await sb.from('bot_conocimiento').update({ estado: k.estado === 'pausado' ? 'activo' : 'pausado' }).eq('id', k.id);
            if (u.error) A.toast('No se pudo cambiar.', 'error'); else cargar();
          } }),
          el('button', { type: 'button', class: 'mini-btn', text: 'Borrar', onclick: async function () {
            if (!confirm('¿Borrar esta respuesta? El asistente dejará de usarla.')) return;
            var d = await sb.from('bot_conocimiento').delete().eq('id', k.id);
            if (d.error) A.toast('No se pudo borrar.', 'error'); else { A.toast('Borrada'); cargar(); }
          } })
        ])
      ]);
      return f;
    }
    async function cargar() {
      var r = await sb.from('bot_conocimiento').select('id,pregunta,respuesta,origen,estado,updated_at').neq('estado', 'procesando').order('updated_at', { ascending: false }).limit(200);
      var q = await sb.from('bot_conocimiento').select('id', { count: 'exact', head: true }).eq('estado', 'procesando');
      lista.innerHTML = '';
      if (r.error) { lista.appendChild(el('p', { class: 'muted', text: 'No se pudo leer: ' + r.error.message })); return; }
      if (q.count) lista.appendChild(el('p', { class: 'kb-nota', text: 'Aprendiendo de ' + q.count + (q.count === 1 ? ' respuesta' : ' respuestas') + ' del equipo… en unos minutos aparecen aquí.' }));
      var datos = r.data.filter(function (k) { return filtro === 'todo' || (filtro === 'pausado' ? k.estado === 'pausado' : k.estado === 'activo'); });
      if (!r.data.length) lista.appendChild(el('p', { class: 'muted', text: 'Todavía nada. Cuando el asistente te pase un chat y tú contestes, aprende de tu respuesta. También puedes agregar una a mano.' }));
      datos.forEach(function (k) { lista.appendChild(fila(k)); });
    }
    var np = el('input', { class: 'input sm', maxlength: 600, placeholder: 'Pregunta. Ej.: ¿Cuánto cuesta el ITIN?' });
    var nr = el('textarea', { class: 'input sm', maxlength: 2000, placeholder: 'Respuesta que dará el asistente. Ej.: El ITIN cuesta $150 e incluye la revisión de documentos.' });
    var nueva = el('div', { class: 'kb-nueva', hidden: true }, [np, nr, el('div', { class: 'kb-acc' }, [
      el('button', { type: 'button', class: 'mini-btn', text: 'Agregar', onclick: async function () {
        if (np.value.trim().length < 3 || nr.value.trim().length < 2) { A.toast('Escribe la pregunta y la respuesta.', 'error'); return; }
        var i = await sb.from('bot_conocimiento').insert({ pregunta: np.value.trim(), respuesta: nr.value.trim(), origen: 'manual', estado: 'activo' });
        if (i.error) { A.toast('No se pudo agregar: ' + i.error.message, 'error'); return; }
        np.value = ''; nr.value = ''; nueva.hidden = true; A.toast('Agregada: el asistente ya la usa.'); cargar();
      } }),
      el('button', { type: 'button', class: 'link-btn', text: 'Cancelar', onclick: function () { nueva.hidden = true; } })])]);
    var sel = el('select', { class: 'input sm', 'aria-label': 'Mostrar', onchange: function () { filtro = sel.value; cargar(); } }, [['todo', 'Todas'], ['activo', 'Activas'], ['pausado', 'En pausa']].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    cargar();
    return el('div', { class: 'kb' }, [
      el('div', { class: 'kb-h' }, [el('div', null, [el('b', { text: 'Lo que aprendió del equipo' }),
        el('small', { class: 'muted', text: 'Cuando te pasa un chat y tú contestas, guarda tu respuesta (sin datos del cliente) y la usa con otros clientes. Revisa que esté bien; puedes corregirla, pausarla o borrarla.' })]),
        sel, el('button', { type: 'button', class: 'mini-btn', text: '+ Agregar', onclick: function () { nueva.hidden = false; np.focus(); } })]),
      nueva, lista
    ]);
  }

  // Conversación de prueba: no envía nada ni guarda nada
  function simuladorBot(instr) {
    var hist = [];
    var lista = el('div', { class: 'bot-sim-l' }, [el('p', { class: 'muted', text: 'Escribe como si fueras un cliente nuevo para ver qué contestaría. No se envía nada ni se agenda nada.' })]);
    var inp = el('input', { class: 'input', placeholder: 'Hola, quiero hacer mis taxes…', maxlength: 500 });
    var env = el('button', { type: 'button', class: 'btn btn-dark btn-sm', text: 'Enviar' });
    var reset = el('button', { type: 'button', class: 'link-btn', text: 'Empezar de nuevo', onclick: function () { hist = []; lista.innerHTML = ''; lista.appendChild(el('p', { class: 'muted', text: 'Conversación nueva.' })); } });
    function burbujaSim(de, t, nota) {
      lista.appendChild(el('div', { class: 'bub ' + (de === 'cliente' ? 'in' : 'out') }, [el('p', { text: t }), nota ? el('span', { class: 'wa-meta' }, [el('em', { class: 'wa-bot', text: nota })]) : null]));
      lista.scrollTop = lista.scrollHeight;
    }
    var ACC = { agendar: 'agendaría la cita', reagendar: 'cambiaría la cita', cancelar_cita: 'cancelaría la cita', registrar: 'lo registraría en Clientes', humano: 'te pasaría el chat y se callaría', no_interesado: 'lo marcaría como no interesado' };
    async function mandar() {
      var t = inp.value.trim(); if (!t) return;
      if (!hist.length) lista.innerHTML = '';
      hist.push({ de: 'cliente', texto: t }); burbujaSim('cliente', t); inp.value = '';
      env.disabled = true; env.textContent = 'Pensando…';
      var r = await sb.functions.invoke('bot-whatsapp', { body: { tipo: 'probar', mensajes: hist, instrucciones: instr.value } });
      env.disabled = false; env.textContent = 'Enviar';
      var d = r.data || {};
      if (r.error || d.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } hist.pop(); A.toast(d.error || e.error || 'No se pudo probar.', 'error'); return; }
      var nota = ACC[d.accion] ? 'Aquí ' + ACC[d.accion] + (d.motivo && d.accion === 'humano' ? ': ' + d.motivo : '') : '';
      if (d.respuesta) { hist.push({ de: 'bot', texto: d.respuesta }); burbujaSim('bot', d.respuesta, nota); }
      else burbujaSim('bot', '(No contestaría nada)', nota);
      inp.focus();
    }
    env.addEventListener('click', mandar);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); mandar(); } });
    return el('div', { class: 'bot-sim' }, [el('div', { class: 'bot-sim-h' }, [el('b', { text: 'Probar el asistente' }), reset]), lista, el('div', { class: 'bot-sim-f' }, [inp, env])]);
  }

  async function auto(box) {
    var r = await sb.from('ajustes').select('valor').eq('clave', 'whatsapp').single();
    var cfg = (r.data && r.data.valor) || {};
    var integ = await A.integraciones();
    var envio = el('input', { type: 'checkbox' }); envio.checked = !!cfg.envio_automatico;
    envio.addEventListener('change', guardar);
    var envioCard = el('div', { class: 'card', style: 'margin-top:14px' }, [
      el('div', { class: 'card-h' }, [el('h3', { class: 't', text: 'Envío automático de «Por enviar»' }), el('span', { class: 'switch' }, [envio, el('span')])]),
      el('p', { class: 'muted', text: integ.whatsapp
        ? (integ.waha ? 'Encendido: cada 10 minutos el CRM envía solos los avisos pendientes por WhatsApp, pocos a la vez y con pausas para cuidar el número. Apagado: tú los revisas y tocas «Enviar».' : 'Encendido: cada 10 minutos el CRM envía solo los avisos pendientes por WhatsApp Business. Apagado: tú los revisas y tocas «Enviar». A quien no te haya escrito en 24 horas se le envía con la plantilla aprobada por Meta.')
        : 'Se podrá encender cuando conectemos WhatsApp Business. Mientras tanto los avisos esperan en «Por enviar».' })
    ]);
    if (!integ.whatsapp) envio.disabled = true;
    var grid = el('div', { class: 'auto-grid' });
    AUTOS.forEach(function (a) {
      var c = cfg[a[0]] || {};
      var on = el('input', { type: 'checkbox' }); on.checked = !!c.activo;
      var ta = el('textarea', { class: 'input', maxlength: 1000, style: 'min-height:96px' }); ta.value = c.mensaje || '';
      var extra = null;
      if (OPC[a[0]]) extra = opciones(a[0], c);
      if (a[0] === 'seguimiento') {
        extra = el('label', { class: 'seg-dias' }, [el('span', { text: 'Días después del último mensaje' }), el('input', { class: 'input sm', 'data-dias': '1', value: (c.dias || [2, 5, 7]).join(', '), placeholder: '2, 5, 7' })]);
      }
      if (a[0] === 'fuera_horario') {
        var h = c.horario || {};
        extra = el('div', { class: 'horario' }, ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(function (dn, i) {
          var k = String(i + 1), v = h[k];
          return el('label', { class: 'h-row' }, [el('span', { text: dn }), el('input', { class: 'input sm', type: 'time', 'data-d': k, 'data-p': '0', value: v ? v[0] : '' }), el('input', { class: 'input sm', type: 'time', 'data-d': k, 'data-p': '1', value: v ? v[1] : '' })]);
        }));
      }
      grid.appendChild(el('div', { class: 'card auto-card', 'data-k': a[0] }, [
        el('div', { class: 'card-h' }, [el('h3', { class: 't', text: a[1] }), el('span', { class: 'switch' }, [on, el('span')])]),
        el('p', { class: 'muted', style: 'margin-bottom:8px', text: a[2] }),
        ta,
        a[3].length ? el('p', { class: 'muted', style: 'margin-top:6px;font-size:12px', text: 'Variables: ' + a[3].map(function (v) { return '{' + v + '}'; }).join(' ') }) : null,
        extra
      ]));
      on.addEventListener('change', guardar); ta.addEventListener('change', guardar);
      if (extra) (extra.tagName === 'INPUT' ? [extra] : extra.querySelectorAll('input, select, textarea')).forEach(function (i) { i.addEventListener('change', guardar); });
    });
    async function guardar() {
      var n = Object.assign({}, cfg, { envio_automatico: envio.checked });
      grid.querySelectorAll('.auto-card').forEach(function (card) {
        var k = card.dataset.k, o = Object.assign({}, n[k] || {});
        o.activo = card.querySelector('.switch input').checked;
        o.mensaje = card.querySelector('textarea').value;
        card.querySelectorAll('[data-o]').forEach(function (i) {
          var t = i.dataset.t;
          o[i.dataset.o] = t === 'bool' ? (i.type === 'checkbox' ? i.checked : i.value === 'true') : t === 'num' ? Number(i.value) : i.value;
        });
        if (k === 'seguimiento') {
          var dd = (card.querySelector('[data-dias]').value.match(/\d+/g) || []).map(Number).filter(function (x) { return x >= 1 && x <= 60; });
          o.dias = dd.filter(function (x, i) { return dd.indexOf(x) === i; }).sort(function (x, y) { return x - y; }).slice(0, 6);
          if (!o.dias.length) o.dias = [2, 5, 7];
          card.querySelector('[data-dias]').value = o.dias.join(', ');
        }
        if (k === 'fuera_horario') {
          var h = {};
          card.querySelectorAll('.horario input').forEach(function (i) { if (i.value) { (h[i.dataset.d] = h[i.dataset.d] || ['', ''])[i.dataset.p] = i.value; } });
          Object.keys(h).forEach(function (d) { if (!h[d][0] || !h[d][1]) delete h[d]; });
          o.horario = h;
        }
        n[k] = o;
      });
      var u = await sb.from('ajustes').update({ valor: n }).eq('clave', 'whatsapp');
      A.toast(u.error ? 'No se pudo guardar.' : 'Automatizaciones guardadas.', u.error ? 'error' : '');
      if (!u.error) cfg = n;
    }
    box.appendChild(await tarjetaBot(integ));
    box.appendChild(el('p', { class: 'muted', style: 'margin:14px 0', text: 'Avisos puntuales que prepara el CRM; cada uno se puede apagar.' }));
    box.appendChild(envioCard);
    box.appendChild(grid);
  }
})();
