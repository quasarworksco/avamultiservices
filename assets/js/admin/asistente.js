/* Panel CRM — Asistente: chat para preguntar por ventas, cobros, citas y pendientes con los datos del CRM,
   y ver los resúmenes diario, semanal y mensual (los mismos que llegan al WhatsApp de la oficina).
   Solo para quien tiene permiso de Cobros. A la IA solo le llegan cifras y nombres cortos. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var historial = [], panel = null, lista = null, caja = null, ocupado = false;
  var RAPIDAS = [
    ['☀️ Resumen de hoy', { resumen: 'diario' }],
    ['📊 Semana', { resumen: 'semanal' }],
    ['🗓️ Mes pasado', { resumen: 'mensual' }],
    ['¿Cuánto vendimos este mes?'],
    ['¿Qué facturas están vencidas?'],
    ['¿Qué pendientes hay para hoy?']
  ];

  // Texto de WhatsApp (*negrita*, _cursiva_) a HTML seguro
  function formato(t) {
    var x = String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    x = x.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|\s)_([^_\n]+)_/g, '$1<i>$2</i>');
    return x.replace(/\n/g, '<br>');
  }
  function burbuja(quien, texto, cargando) {
    var b = el('div', { class: 'as-msg ' + quien + (cargando ? ' cargando' : '') });
    if (cargando) b.appendChild(el('span', { class: 'as-puntos', 'aria-label': 'Pensando' }, [el('i'), el('i'), el('i')]));
    else b.innerHTML = formato(texto);
    lista.appendChild(b);
    lista.scrollTop = lista.scrollHeight;
    return b;
  }

  function preguntar(texto, cuerpo) {
    if (ocupado) return;
    texto = (texto || '').trim();
    if (!texto) return;
    ocupado = true;
    burbuja('yo', texto);
    var espera = burbuja('ia', '', true);
    var body = cuerpo || { pregunta: texto, historial: historial.slice(-8) };
    sb.functions.invoke('asistente', { body: body }).then(async function (r) {
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } throw new Error(e.error || 'No pude responder.'); }
      return r.data;
    }).then(function (d) {
      var resp = d.respuesta || d.texto || 'Sin respuesta.';
      espera.classList.remove('cargando'); espera.innerHTML = formato(resp);
      historial.push({ rol: 'yo', texto: texto }, { rol: 'asistente', texto: resp });
    }).catch(function (e) {
      espera.classList.remove('cargando'); espera.classList.add('error'); espera.textContent = e.message;
    }).then(function () { ocupado = false; lista.scrollTop = lista.scrollHeight; caja && caja.focus(); });
  }

  function abrir() {
    if (panel) { cerrar(); return; }
    caja = el('textarea', { class: 'as-caja', rows: 1, placeholder: 'Pregúntame algo…', maxlength: 1500, 'aria-label': 'Pregunta para el asistente' });
    var enviar = el('button', { class: 'as-enviar', type: 'button', 'aria-label': 'Enviar', html: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>' });
    function mandar() { var t = caja.value; caja.value = ''; caja.style.height = ''; preguntar(t); }
    enviar.onclick = mandar;
    caja.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); mandar(); } });
    caja.addEventListener('input', function () { caja.style.height = ''; caja.style.height = Math.min(caja.scrollHeight, 120) + 'px'; });
    lista = el('div', { class: 'as-lista', 'aria-live': 'polite' });
    panel = el('section', { class: 'as-panel', role: 'dialog', 'aria-label': 'Asistente AVA' }, [
      el('header', { class: 'as-head' }, [
        el('span', { class: 'as-avatar', text: '✨' }),
        el('div', null, [el('b', { text: 'Asistente AVA' }), el('small', { text: 'Ventas, cobros, citas y pendientes' })]),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar', onclick: cerrar, html: '<svg class="icon icon-sm"><use href="#i-x"/></svg>' })
      ]),
      lista,
      el('div', { class: 'as-rapidas' }, RAPIDAS.map(function (q) {
        return el('button', { type: 'button', class: 'as-chip', text: q[0], onclick: function () { preguntar(q[0], q[1]); } });
      })),
      el('div', { class: 'as-pie' }, [caja, enviar])
    ]);
    document.body.appendChild(panel);
    if (!historial.length) burbuja('ia', '¡Hola! Soy el asistente de AVA. Pregúntame por ventas, facturas por cobrar, citas o pendientes. Los resúmenes también te llegan al WhatsApp de la oficina cada mañana.\n\n_Antes de cobrarle a alguien, verifica en Cobros que no haya pagado ya._');
    else historial.forEach(function (h) { burbuja(h.rol === 'yo' ? 'yo' : 'ia', h.texto); });
    document.addEventListener('keydown', esc);
    setTimeout(function () { caja.focus(); }, 50);
  }
  function cerrar() { if (panel) panel.remove(); panel = null; document.removeEventListener('keydown', esc); }
  function esc(e) { if (e.key === 'Escape') cerrar(); }

  // El botón aparece cuando se sabe quién entró y si tiene permiso de Cobros
  var boton = el('button', { class: 'as-fab', type: 'button', hidden: true, 'aria-label': 'Abrir el asistente', title: 'Asistente AVA', onclick: abrir }, [el('span', { text: '✨' }), el('b', { text: 'Asistente' })]);
  document.body.appendChild(boton);
  var intentos = 0, t = setInterval(function () {
    intentos++;
    var yo = A.yo && A.yo();
    if (yo) { boton.hidden = !A.puede('cobros'); clearInterval(t); }
    else if (intentos > 120) clearInterval(t);
  }, 500);
  A.asistente = { abrir: abrir };
})();
