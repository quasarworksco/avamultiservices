/* Correos de AVA (Gmail): bandeja de correos con los clientes y redactor que se usa en todo el CRM.
   Si Gmail está conectado, el correo sale desde la cuenta del negocio y la respuesta vuelve aquí.
   Si no, se abre el programa de correo de la computadora con el mensaje listo (como antes). */
(function () {
  var A = window.AVA, sb = A.sb, el = A.el;

  function estado(fresco) {
    if (fresco) A.olvidar('gmail-estado');
    return A.recordar('gmail-estado', function () { return sb.rpc('gmail_estado').then(function (r) { return r.data || {}; }, function () { return {}; }); }, 60000);
  }
  function ajustes() {
    return A.recordar('ajustes-correo', function () { return sb.rpc('correo_config').then(function (r) { return r.data || {}; }); }, 120000);
  }
  function mailto(para, asunto, texto) {
    return 'mailto:' + encodeURIComponent(para || '') + '?subject=' + encodeURIComponent(asunto || '') + '&body=' + encodeURIComponent(texto || '');
  }
  function enviar(body) {
    return sb.functions.invoke('gmail', { body: Object.assign({ tipo: 'enviar' }, body) }).then(function (r) {
      if (r.error) return { error: 'No se pudo conectar con Gmail. Intenta de nuevo.' };
      return r.data || {};
    });
  }

  /* ---------- Redactor ----------
     o: { para, asunto, texto, cliente_id, oportunidad_id, boton: { texto, url }, clase, responde_a, titulo, alEnviar } */
  A.correo = async function (o) {
    o = o || {};
    var est = await estado();
    var cfg = await ajustes().catch(function () { return {}; });
    var conectado = !!est.conectado;
    var plantillas = (cfg.plantillas || []).filter(function (p) { return p && p.nombre; });
    var docs = [];
    if (conectado && o.cliente_id && A.puede('documentos')) {
      var rd = await sb.from('documentos').select('id,nombre,path,tipo,tamano,sensible').eq('cliente_id', o.cliente_id).order('created_at', { ascending: false }).limit(40);
      docs = (rd.data || []).filter(function (d) { return !d.sensible && d.path; });
    }
    var extra = el('div', { class: 'ml-comp' });
    var elegidos = {};
    if (!conectado) {
      extra.appendChild(el('div', { class: 'alert warn', style: 'margin-top:10px' }, [A.icon('i-alert', 'icon-sm'),
        el('span', { text: 'Gmail aún no está conectado: al enviar se abre tu programa de correo con el mensaje listo y no queda registrado en el CRM. Conéctalo en Ajustes → Integraciones → Google.' })]));
    }
    if (o.boton && o.boton.url) {
      extra.appendChild(el('p', { class: 'ml-nota' }, [A.icon('i-external', 'icon-sm'), el('span', { text: conectado ? 'El correo lleva el botón «' + o.boton.texto + '».' : 'El enlace va dentro del mensaje.' })]));
    }
    if (docs.length) {
      var lista = el('div', { class: 'ml-adj-l' });
      docs.forEach(function (d) {
        var cb = el('input', { type: 'checkbox', onchange: function () { if (cb.checked) elegidos[d.id] = d; else delete elegidos[d.id]; } });
        lista.appendChild(el('label', { class: 'ml-adj-i' }, [cb, A.icon('i-file', 'icon-sm'), el('span', { text: d.nombre })]));
      });
      extra.appendChild(el('details', { class: 'ml-adj' }, [el('summary', null, [A.icon('i-clip', 'icon-sm'), el('span', { text: 'Adjuntar documentos del cliente' })]), lista,
        el('p', { class: 'muted', style: 'font-size:12px;margin-top:6px', text: 'Los documentos marcados como sensibles (identificaciones, SSN) no se pueden enviar por correo.' })]));
    }
    var campos = [
      { k: 'para', label: 'Para', type: 'email', value: o.para || '', required: true, max: 300, full: true, placeholder: 'correo@ejemplo.com' },
      { k: 'asunto', label: 'Asunto', value: o.asunto || '', required: true, max: 200, full: true },
      { k: 'texto', label: 'Mensaje', type: 'textarea', value: o.texto || '', required: true, full: true, max: 20000 }
    ];
    if (plantillas.length && !o.texto) campos.splice(1, 0, { k: 'plantilla', label: 'Usar una plantilla', type: 'select', full: true, options: [['', 'Escribir desde cero']].concat(plantillas.map(function (p, i) { return [String(i), p.nombre]; })) });
    if (conectado && cfg.firma) extra.appendChild(el('p', { class: 'ml-firma' }, [el('span', { class: 'muted', text: 'Firma: ' }), el('span', { text: String(cfg.firma).split('\n').join(' · ') })]));
    var m = A.modal({
      titulo: o.titulo || 'Enviar correo', ok: conectado ? 'Enviar' : 'Abrir en mi correo', campos: campos, extra: extra,
      guardar: async function (d, aviso) {
        if (!conectado) {
          var cuerpo = d.texto + (o.boton && o.boton.url && d.texto.indexOf(o.boton.url) < 0 ? '\n\n' + o.boton.texto + ': ' + o.boton.url : '');
          location.href = mailto(d.para, d.asunto, cuerpo + '\n\nAVA Multiservices');
          return true;
        }
        var cliId = o.cliente_id || null;
        if (!cliId) {
          var p1 = String(d.para || '').split(/[,;\s]+/)[0].toLowerCase();
          var hit = (await A.clientesBasicos().catch(function () { return []; })).filter(function (c) { return c.email && String(c.email).toLowerCase() === p1; })[0];
          if (hit) cliId = hit.id;
        }
        var adj = Object.keys(elegidos).map(function (k) { var x = elegidos[k]; return { bucket: 'documentos', path: x.path, nombre: x.nombre, tipo: x.tipo || '', id: x.id }; });
        var r = await enviar({ para: d.para, asunto: d.asunto, texto: d.texto, cliente_id: cliId, oportunidad_id: o.oportunidad_id || null,
          boton: o.boton || null, clase: o.clase || 'manual', responde_a: o.responde_a || null, adjuntos: adj });
        if (!r.ok) { A.msg(aviso, r.error || 'No se pudo enviar el correo.'); return false; }
        A.toast('Correo enviado.', 'ok');
        estado(true);
        if (o.alEnviar) o.alEnviar(r);
        return true;
      }
    });
    if (m && m.inputs.plantilla) m.inputs.plantilla.addEventListener('change', function () {
      var p = plantillas[Number(m.inputs.plantilla.value)];
      if (!p) return;
      if (p.asunto) m.inputs.asunto.value = p.asunto;
      m.inputs.texto.value = p.cuerpo || '';
    });
    if (m && m.inputs.texto) m.inputs.texto.rows = 9;
    return m;
  };

  // Envío directo (sin ventana), por ejemplo la propuesta junto con WhatsApp. Devuelve { ok } o { error, codigo }
  A.correoDirecto = function (o) { return enviar(o); };
  A.gmailEstado = estado;

  /* ---------- Pestaña «Correos» de Mensajes ---------- */
  var FILTROS = [['todos', 'Todos'], ['sin_leer', 'Sin leer'], ['enviados', 'Enviados'], ['pendientes', 'Por salir'], ['error', 'Con error']];
  var st = { filtro: 'todos', hilo: null, busca: '' };
  var TIPO = { pipeline: 'Automático', propuesta: 'Propuesta', factura: 'Factura', recibo: 'Recibo', cobro: 'Cobro', formulario: 'Formulario', ronda: 'Avance del mes', manual: '', respuesta: '' };

  A.panelCorreos = async function (cont, acts) {
    var est = await estado(true);
    var clientes = {};
    (await A.clientesBasicos().catch(function () { return []; })).forEach(function (c) { clientes[c.id] = c; });
    var lista = el('div', { class: 'ml-lista' }), lector = el('div', { class: 'ml-lector' });
    var chips = el('div', { class: 'wa-chips', role: 'tablist', 'aria-label': 'Filtrar correos' });
    var busca = el('input', { class: 'wa-busca', type: 'search', placeholder: 'Buscar por nombre, correo o asunto', 'aria-label': 'Buscar correos' });
    var items = el('div', { class: 'ml-items' });
    var correos = [];

    acts.appendChild(el('button', { type: 'button', class: 'btn btn-dark btn-sm', onclick: function () { A.correo({ alEnviar: cargar }); } }, [A.icon('i-edit', 'icon-sm'), el('span', { text: 'Redactar' })]));
    if (est.conectado) acts.appendChild(el('button', { type: 'button', class: 'btn btn-ghost btn-sm', title: 'Trae ahora las respuestas nuevas de Gmail (se hace solo cada 5 minutos)', onclick: async function (e) {
      var b = e.currentTarget; b.disabled = true;
      var r = await sb.functions.invoke('gmail', { body: { tipo: 'sincronizar' } });
      b.disabled = false;
      var d = r.data || {};
      if (d.error) A.toast(d.error, 'error'); else A.toast(d.recibidos ? 'Llegaron ' + d.recibidos + ' correos nuevos.' : 'Todo al día.', 'ok');
      cargar();
    } }, [A.icon('i-refresh', 'icon-sm'), el('span', { text: 'Actualizar' })]));

    if (!est.conectado) {
      cont.appendChild(el('div', { class: 'alert warn', style: 'margin-bottom:12px' }, [A.icon('i-mail', 'icon-sm'), el('span', { text: est.google
        ? 'Google está conectado solo para la Agenda. Para enviar y recibir correos desde aquí, vuelve a conectar Google en Ajustes → Integraciones y deja marcadas las casillas de Gmail.'
        : 'Gmail aún no está conectado. Cuando lo conectes (Ajustes → Integraciones → Google), los correos saldrán desde la cuenta del negocio y las respuestas de los clientes llegarán aquí.' })]));
    } else if (est.ultimo_error) {
      cont.appendChild(el('div', { class: 'alert warn', style: 'margin-bottom:12px' }, [A.icon('i-alert', 'icon-sm'), el('span', { text: 'Último problema con Gmail: ' + est.ultimo_error })]));
    }
    lista.appendChild(el('div', { class: 'ml-lh' }, [el('b', { text: est.conectado ? est.email : 'Correos' }), est.conectado && est.ultimo_sync ? el('span', { class: 'muted', text: 'Revisado ' + A.hace(est.ultimo_sync) }) : null]));
    lista.appendChild(el('div', { class: 'wa-fil' }, [chips]));
    lista.appendChild(el('div', { class: 'ml-bus' }, [busca]));
    lista.appendChild(items);
    lector.appendChild(vacio());
    cont.appendChild(el('div', { class: 'ml' + (st.hilo ? ' abierto' : '') }, [lista, lector]));
    busca.addEventListener('input', function () { st.busca = busca.value.trim().toLowerCase(); pintarLista(); });

    function vacio() {
      return el('div', { class: 'wa-vacio' }, [A.icon('i-mail'), el('b', { text: 'Correos con tus clientes' }),
        el('span', { text: 'Elige un correo para leerlo y responder. Aquí también ves los correos automáticos, las propuestas y las facturas que se enviaron.' })]);
    }
    function quien(x) {
      var c = x.cliente_id && clientes[x.cliente_id];
      if (c) return A.nombreDe(c);
      return x.direccion === 'entrante' ? x.de : String(x.para || '').split(',')[0];
    }
    function hilos() {
      var g = {}, orden = [];
      correos.forEach(function (x) {
        var k = x.thread_id || x.id;
        if (!g[k]) { g[k] = { k: k, msgs: [] }; orden.push(g[k]); }
        g[k].msgs.push(x);
      });
      return orden.map(function (h) {
        h.ultimo = h.msgs[0];
        h.sinLeer = h.msgs.filter(function (x) { return x.direccion === 'entrante' && !x.leido; }).length;
        h.error = h.msgs.some(function (x) { return x.estado === 'error'; });
        h.pendiente = h.msgs.some(function (x) { return x.estado === 'pendiente'; });
        h.enviado = h.msgs.some(function (x) { return x.direccion === 'saliente' && x.estado === 'enviado'; });
        h.nombre = quien(h.msgs.filter(function (x) { return x.cliente_id; })[0] || h.ultimo);
        h.asunto = (h.msgs[h.msgs.length - 1].asunto || '(Sin asunto)');
        return h;
      });
    }
    function pinta(chipsN) {
      chips.innerHTML = '';
      FILTROS.forEach(function (f) {
        var n = chipsN[f[0]];
        chips.appendChild(el('button', { type: 'button', role: 'tab', 'aria-selected': String(st.filtro === f[0]), class: 'wa-chip' + (st.filtro === f[0] ? ' on' : ''), onclick: function () { st.filtro = f[0]; pintarLista(); } },
          [el('span', { text: f[1] }), n && f[0] !== 'todos' && f[0] !== 'enviados' ? el('span', { class: 'wa-chip-n', text: String(n) }) : null]));
      });
    }
    function pintarLista() {
      var H = hilos();
      pinta({ sin_leer: H.filter(function (h) { return h.sinLeer; }).length, pendientes: H.filter(function (h) { return h.pendiente; }).length, error: H.filter(function (h) { return h.error; }).length });
      var L = H.filter(function (h) {
        if (st.filtro === 'sin_leer' && !h.sinLeer) return false;
        if (st.filtro === 'enviados' && !h.enviado) return false;
        if (st.filtro === 'pendientes' && !h.pendiente) return false;
        if (st.filtro === 'error' && !h.error) return false;
        if (st.busca) return (h.nombre + ' ' + h.asunto + ' ' + h.msgs.map(function (x) { return x.de + ' ' + x.para; }).join(' ')).toLowerCase().indexOf(st.busca) >= 0;
        return true;
      });
      items.innerHTML = '';
      if (!L.length) { items.appendChild(el('div', { class: 'wa-nada', text: !correos.length ? 'Aún no hay correos. Los que envíes desde el CRM y las respuestas de los clientes aparecen aquí.' : 'No hay correos con este filtro.' })); return; }
      L.forEach(function (h) {
        var u = h.ultimo;
        var marca = h.error ? el('span', { class: 'ml-est err', text: 'Error' }) : h.pendiente ? el('span', { class: 'ml-est pen', text: 'Por salir' }) : TIPO[u.tipo] ? el('span', { class: 'ml-est', text: TIPO[u.tipo] }) : null;
        items.appendChild(el('button', { type: 'button', class: 'ml-item' + (st.hilo === h.k ? ' on' : '') + (h.sinLeer ? ' nuevo' : ''), onclick: function () { abrir(h.k); } }, [
          el('div', { class: 'ml-i1' }, [el('b', { text: h.nombre }), el('span', { class: 'ml-f', text: A.hace(u.created_at) })]),
          el('div', { class: 'ml-i2' }, [el('span', { class: 'ml-as', text: h.asunto }), h.msgs.length > 1 ? el('span', { class: 'ml-n', text: String(h.msgs.length) }) : null]),
          el('div', { class: 'ml-i3' }, [u.direccion === 'saliente' ? el('span', { class: 'muted', text: 'Tú: ' }) : null, el('span', { text: String(u.texto || '').replace(/\s+/g, ' ').slice(0, 90) }), marca, h.sinLeer ? el('span', { class: 'wa-chip-n', text: String(h.sinLeer) }) : null])
        ]));
      });
    }
    async function cargar() {
      var r = await sb.from('correos').select('id,created_at,cliente_id,oportunidad_id,direccion,de,para,cc,asunto,texto,estado,tipo,error,thread_id,leido,adjuntos,programado_para,enviado_at')
        .order('created_at', { ascending: false }).limit(400);
      if (r.error) { items.innerHTML = ''; items.appendChild(el('div', { class: 'wa-nada', text: 'No se pudieron cargar los correos.' })); return; }
      correos = r.data || [];
      pintarLista();
      if (st.hilo) abrir(st.hilo, true);
    }
    async function abrir(k, recarga) {
      st.hilo = k;
      cont.querySelector('.ml').classList.add('abierto');
      var msgs = correos.filter(function (x) { return (x.thread_id || x.id) === k; }).slice().reverse();
      if (!msgs.length) { lector.innerHTML = ''; lector.appendChild(vacio()); return; }
      var y = recarga ? (lector.querySelector('.ml-msgs') || {}).scrollTop : null;
      lector.innerHTML = '';
      var con = msgs.filter(function (x) { return x.cliente_id; })[0];
      var ultEntrante = msgs.filter(function (x) { return x.direccion === 'entrante'; }).pop();
      var otro = ultEntrante ? ultEntrante.de : String(msgs[msgs.length - 1].para || '');
      lector.appendChild(el('div', { class: 'ml-cab' }, [
        el('button', { type: 'button', class: 'wa-ib ml-atras', 'aria-label': 'Volver a la lista', onclick: function () { st.hilo = null; cont.querySelector('.ml').classList.remove('abierto'); } }, [A.icon('i-chevron-left', 'icon-sm')]),
        el('div', { class: 'ml-cab-t' }, [el('b', { text: msgs[0].asunto || '(Sin asunto)' }), el('span', { class: 'muted', text: quien(con || msgs[0]) + (con ? ' · ' + otro : '') })]),
        con ? el('a', { class: 'wa-ib', href: '#/clientes/' + con.cliente_id, title: 'Ver ficha del cliente', 'aria-label': 'Ver ficha del cliente' }, [A.icon('i-file', 'icon-sm')]) : null
      ]));
      var cuerpo = el('div', { class: 'ml-msgs' });
      msgs.forEach(function (x) { cuerpo.appendChild(mensaje(x)); });
      lector.appendChild(cuerpo);
      if (est.conectado && otro) lector.appendChild(respuesta(msgs, otro, con));
      cuerpo.scrollTop = y != null ? y : cuerpo.scrollHeight;
      // Al abrirlo queda leído
      var porLeer = msgs.filter(function (x) { return x.direccion === 'entrante' && !x.leido; }).map(function (x) { return x.id; });
      if (porLeer.length) {
        await sb.from('correos').update({ leido: true }).in('id', porLeer);
        correos.forEach(function (x) { if (porLeer.indexOf(x.id) >= 0) x.leido = true; });
        estado(true); if (A.contarBandeja) A.contarBandeja();
      }
      pintarLista();
    }
    function mensaje(x) {
      var sale = x.direccion === 'saliente';
      var pie = [];
      if (x.estado === 'pendiente') {
        pie.push(el('span', { class: 'ml-est pen', text: new Date(x.programado_para) > new Date() ? 'Sale el ' + A.fecha(x.programado_para) + ' a las ' + hora(x.programado_para) : 'Por salir (sale en los próximos minutos)' }));
        pie.push(el('button', { type: 'button', class: 'link-btn danger', text: 'No enviar', onclick: async function () {
          if (!confirm('¿Cancelar este correo? No se enviará.')) return;
          var r = await sb.from('correos').update({ estado: 'cancelado', error: 'Cancelado a mano' }).eq('id', x.id).eq('estado', 'pendiente');
          if (r.error) A.toast('No se pudo cancelar.', 'error'); else { A.toast('No se enviará.'); cargar(); }
        } }));
      }
      if (x.estado === 'error') {
        pie.push(el('span', { class: 'ml-est err', text: 'No salió: ' + (x.error || 'error') }));
        if (est.conectado) pie.push(el('button', { type: 'button', class: 'link-btn', text: 'Reintentar', onclick: async function (e) {
          e.currentTarget.disabled = true;
          var r = await sb.functions.invoke('gmail', { body: { tipo: 'reintentar', id: x.id } });
          var d = r.data || {};
          if (d.ok) A.toast('Correo enviado.', 'ok'); else A.toast(d.error || 'No se pudo enviar.', 'error');
          cargar();
        } }));
      }
      if (x.estado === 'cancelado') pie.push(el('span', { class: 'ml-est', text: 'No se envió' + (x.error ? ': ' + x.error : '') }));
      var adj = (x.adjuntos || []).map(function (a, i) {
        if (!sale && a.gmail) return el('button', { type: 'button', class: 'ml-adj-b', onclick: function () { bajar(x, i, a); } }, [A.icon('i-clip', 'icon-sm'), el('span', { text: a.nombre })]);
        return el('span', { class: 'ml-adj-b', title: 'Adjunto enviado' }, [A.icon('i-clip', 'icon-sm'), el('span', { text: a.nombre || 'archivo' })]);
      });
      return el('div', { class: 'ml-m' + (sale ? ' sale' : '') }, [
        el('div', { class: 'ml-m-h' }, [el('b', { text: sale ? 'AVA' + (TIPO[x.tipo] ? ' · ' + TIPO[x.tipo] : '') : (x.de || '') }), el('span', { class: 'muted', text: (sale ? 'Para ' + x.para + ' · ' : '') + A.fecha(x.enviado_at || x.created_at) + ' ' + hora(x.enviado_at || x.created_at) })]),
        el('div', { class: 'ml-m-t', text: x.texto || '' }),
        adj.length ? el('div', { class: 'ml-m-a' }, adj) : null,
        pie.length ? el('div', { class: 'ml-m-p' }, pie) : null
      ]);
    }
    function hora(v) { return new Date(v).toLocaleTimeString('es-US', { hour: 'numeric', minute: '2-digit' }); }
    async function bajar(x, i, a) {
      A.toast('Descargando ' + a.nombre + '…');
      var r = await sb.functions.invoke('gmail', { body: { tipo: 'adjunto', id: x.id, indice: i } });
      var d = r.data || {};
      if (!d.data) { A.toast(d.error || 'No se pudo descargar.', 'error'); return; }
      var bin = atob(d.data), u8 = new Uint8Array(bin.length);
      for (var k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
      var url = URL.createObjectURL(new Blob([u8], { type: d.tipo || 'application/octet-stream' }));
      var link = el('a', { href: url, download: d.nombre || 'archivo' });
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    function respuesta(msgs, otro, con) {
      var ta = el('textarea', { class: 'input ml-resp-t', rows: 3, placeholder: 'Escribe tu respuesta…', maxlength: 20000, 'aria-label': 'Respuesta' });
      var btn = el('button', { type: 'button', class: 'btn btn-dark btn-sm' }, [A.icon('i-send', 'icon-sm'), el('span', { text: 'Responder' })]);
      var ref = msgs.filter(function (x) { return x.estado === 'enviado' || x.estado === 'recibido'; }).pop() || msgs[msgs.length - 1];
      btn.addEventListener('click', async function () {
        var t = ta.value.trim();
        if (!t) { ta.focus(); return; }
        btn.disabled = true;
        var asunto = msgs[0].asunto || '';
        var r = await enviar({ para: otro, asunto: /^re:/i.test(asunto) ? asunto : 'Re: ' + asunto, texto: t, cliente_id: con ? con.cliente_id : null,
          oportunidad_id: (msgs.filter(function (x) { return x.oportunidad_id; })[0] || {}).oportunidad_id || null, responde_a: ref.id });
        btn.disabled = false;
        if (!r.ok) { A.toast(r.error || 'No se pudo enviar.', 'error'); return; }
        ta.value = ''; A.toast('Respuesta enviada.', 'ok');
        cargar();
      });
      ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) btn.click(); });
      return el('div', { class: 'ml-resp' }, [ta, el('div', { class: 'ml-resp-a' }, [el('span', { class: 'muted', text: 'Para ' + otro + ' · Ctrl + Enter para enviar' }), btn])]);
    }
    await cargar();
  };
})();
