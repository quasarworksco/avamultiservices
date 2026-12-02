/* Panel CRM — Asistente: chat del equipo para preguntar todo lo del negocio (pendientes de cada persona, casos, citas,
   servicios, prospectos…) y, con permiso de Cobros, ventas, cobros y los resúmenes diario, semanal y mensual.
   Solo habla del negocio. A la IA solo le llegan cifras y nombres cortos.
   Memoria: la conversación se guarda (asistente_chats) y se retoma al abrir; «recuerda que…» queda para siempre
   (asistente_memoria) y se ve o se borra en «Lo que recuerdo». */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var historial = [], panel = null, lista = null, caja = null, ocupado = false, cargado = false;
  function rapidas() {
    var L = [['i-check', 'Pendientes de hoy', null, '¿Qué pendientes hay para hoy y cuáles están vencidos? Agrúpalos por persona.'],
      ['i-users', 'Pendientes del equipo', null, '¿Cuántos pendientes tiene cada persona del equipo y qué es lo más urgente?'],
      ['i-calendar', 'Citas de la semana', null, '¿Qué citas hay en los próximos 7 días?'],
      ['i-kanban', 'Casos detenidos', null, '¿Qué casos llevan más de 7 días sin movimiento y quién los lleva?']];
    if (A.puede('cobros')) L.unshift(['i-sun', 'Resumen de hoy', { resumen: 'diario' }], ['i-trending', 'Semana', { resumen: 'semanal' }], ['i-calendar', 'Mes pasado', { resumen: 'mensual' }]);
    if (A.puede('cobros')) L.push(['i-dollar', 'Ventas del mes', null, '¿Cuánto vendimos este mes y cómo vamos contra el mes pasado?']);
    return L;
  }

  // Texto de WhatsApp (*negrita*, _cursiva_) a HTML seguro
  function formato(t) {
    var x = String(t || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '').replace(/^[ \t]+/gm, '').replace(/[ \t]{2,}/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
      if (d.recordado && memPanel) verMemoria();
    }).catch(function (e) {
      espera.classList.remove('cargando'); espera.classList.add('error'); espera.textContent = e.message;
    }).then(function () { ocupado = false; lista.scrollTop = lista.scrollHeight; caja && caja.focus(); });
  }

  /* ---------- Memoria ---------- */
  var memPanel = null;
  function saludo() {
    burbuja('ia', '¡Hola, ' + ((A.yo() && A.yo().nombre) || '').split(' ')[0] + '! Soy el asistente de AVA. Pregúntame lo que necesites del negocio: pendientes de cada persona, casos, citas, servicios o prospectos' + (A.puede('cobros') ? ', y también ventas y cobros.' : '.') +
      '\n\nSi quieres que recuerde algo para siempre, escríbeme «Recuerda que…».' + (A.puede('cobros') ? '\n\n_Antes de cobrarle a alguien, verifica en Cobros que no haya pagado ya._' : ''));
  }
  async function cargarChat() {
    cargado = true;
    var r = await sb.from('asistente_chats').select('rol,texto').order('id', { ascending: false }).limit(20);
    if (r.error || !r.data || !r.data.length || historial.length) return;
    historial = r.data.reverse();
    if (!lista) return;
    lista.innerHTML = '';
    burbuja('ia', '_Conversación anterior:_');
    historial.forEach(function (h) { burbuja(h.rol === 'yo' ? 'yo' : 'ia', h.texto); });
  }
  async function borrarChat() {
    if (!confirm('¿Borrar tu conversación con el asistente? Lo que le pediste recordar no se borra.')) return;
    var me = A.yo() || {};
    var r = await sb.from('asistente_chats').delete().eq('user_id', me.user_id || (await sb.auth.getUser()).data.user.id);
    if (r.error) { A.toast('No se pudo borrar: ' + r.error.message, 'error'); return; }
    historial = []; lista.innerHTML = ''; saludo(); A.toast('Conversación borrada');
  }
  async function verMemoria() {
    if (!panel) return;
    if (!memPanel) { memPanel = el('div', { class: 'as-mem' }); lista.parentNode.insertBefore(memPanel, lista); }
    memPanel.innerHTML = '';
    memPanel.appendChild(el('div', { class: 'as-mem-h' }, [el('b', { text: 'Lo que recuerdo' }),
      el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: function () { memPanel.remove(); memPanel = null; }, html: '<svg class="icon icon-sm"><use href="#i-x"/></svg>' })]));
    var r = await sb.from('asistente_memoria').select('id,texto,autor,created_at,creado_por').order('created_at', { ascending: false });
    if (!memPanel) return;
    var me = (await sb.auth.getUser()).data.user, admin = !!(A.yo() && A.yo().rol === 'admin');
    if (r.error) { memPanel.appendChild(el('p', { class: 'muted', text: 'No se pudo leer: ' + r.error.message })); return; }
    if (!r.data.length) { memPanel.appendChild(el('p', { class: 'muted', text: 'Todavía nada. Escribe «Recuerda que…» y lo guardo para siempre.' })); return; }
    r.data.forEach(function (m) {
      var f = el('div', { class: 'as-mem-i' }, [el('div', null, [el('span', { text: m.texto }),
        el('small', { text: (m.autor ? m.autor + ' · ' : '') + new Date(m.created_at).toLocaleDateString('es-US', { day: 'numeric', month: 'short', year: 'numeric' }) })])]);
      if (admin || (me && m.creado_por === me.id)) f.appendChild(el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Olvidar', title: 'Olvidar',
        onclick: async function () {
          var d = await sb.from('asistente_memoria').delete().eq('id', m.id);
          if (d.error) A.toast('No se pudo borrar: ' + d.error.message, 'error'); else { f.remove(); A.toast('Olvidado'); }
        }, html: '<svg class="icon icon-sm"><use href="#i-trash"/></svg>' }));
      memPanel.appendChild(f);
    });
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
        el('span', { class: 'as-avatar' }, [A.icon('i-sparkles', 'icon-sm')]),
        el('div', null, [el('b', { text: 'Asistente AVA' }), el('small', { text: 'Todo lo del negocio AVA' })]),
        el('button', { class: 'as-hbtn', type: 'button', title: 'Lo que el asistente recuerda', onclick: function () { if (memPanel) { memPanel.remove(); memPanel = null; } else verMemoria(); } }, [A.icon('i-sparkles', 'icon-sm'), el('span', { text: 'Lo que recuerdo' })]),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Borrar conversación', title: 'Borrar conversación', onclick: borrarChat, html: '<svg class="icon icon-sm"><use href="#i-trash"/></svg>' }),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar', onclick: cerrar, html: '<svg class="icon icon-sm"><use href="#i-x"/></svg>' })
      ]),
      lista,
      el('div', { class: 'as-rapidas' }, rapidas().map(function (q) {
        return el('button', { type: 'button', class: 'as-chip', onclick: function () { preguntar(q[3] || q[1], q[2]); } }, [A.icon(q[0], 'icon-sm'), el('span', { text: q[1] })]);
      })),
      el('div', { class: 'as-pie' }, [caja, enviar])
    ]);
    document.body.appendChild(panel);
    if (!historial.length) { saludo(); if (!cargado) cargarChat(); }
    else historial.forEach(function (h) { burbuja(h.rol === 'yo' ? 'yo' : 'ia', h.texto); });
    document.addEventListener('keydown', esc);
    setTimeout(function () { caja.focus(); }, 50);
  }
  function cerrar() { if (panel) panel.remove(); panel = null; memPanel = null; document.removeEventListener('keydown', esc); }
  function esc(e) { if (e.key === 'Escape') cerrar(); }

  // El botón aparece cuando se sabe quién entró y si tiene permiso de Cobros
  var boton = el('button', { class: 'as-fab', type: 'button', hidden: true, 'aria-label': 'Abrir el asistente', title: 'Asistente AVA', onclick: abrir }, [el('img', { class: 'as-logo', src: '../assets/img/dgp-blanco.png', alt: '', width: '28', height: '28', decoding: 'async' }), el('b', { text: 'Asistente' })]);
  document.body.appendChild(boton);
  var intentos = 0, t = setInterval(function () {
    intentos++;
    var yo = A.yo && A.yo();
    if (yo) { boton.hidden = false; clearInterval(t); }
    else if (intentos > 120) clearInterval(t);
  }, 500);
  A.asistente = { abrir: abrir };
})();
