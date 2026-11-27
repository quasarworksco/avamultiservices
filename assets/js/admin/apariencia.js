/* Panel CRM — Apariencia: tema de colores (cálido de AVA o blanco y negro) y decoración de temporada
   (Navidad, Thanksgiving, Halloween…). Cada persona lo elige en su navegador desde el botón de la paleta. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el;
  var raiz = document.documentElement;
  var TEMAS = [
    ['calido', 'Cálido', 'Los colores de AVA', ['#2a2a2a', '#736251', '#f3f2ee']],
    ['mono', 'Blanco y negro', 'Limpio y profesional', ['#0a0a0a', '#ffffff', '#e7e7e7']]
  ];
  // [clave, nombre, emoji, saludo, partículas]
  var DECOS = {
    navidad: ['Navidad', '🎄', '¡Felices fiestas!', ['❄', '❅', '❆']],
    thanksgiving: ['Thanksgiving', '🦃', 'Happy Thanksgiving · Gracias por todo', ['🍂', '🍁']],
    halloween: ['Halloween', '🎃', 'Happy Halloween', ['🦇', '🍂']],
    anionuevo: ['Año Nuevo', '🎆', '¡Feliz Año Nuevo!', ['✦', '•', '✧']],
    sanvalentin: ['San Valentín', '💝', 'Feliz día del amor y la amistad', ['♥', '♡']],
    julio4: ['4 de julio', '🇺🇸', 'Happy 4th of July', ['★', '✦']]
  };
  function leer(k, d) { try { return localStorage.getItem(k) || d; } catch (_) { return d; } }
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* */ } }

  // Decoración según la fecha
  function automatica(f) {
    f = f || new Date();
    var m = f.getMonth() + 1, d = f.getDate();
    var nov1 = new Date(f.getFullYear(), 10, 1).getDay(), thanks = 1 + ((4 - nov1 + 7) % 7) + 21; // cuarto jueves de noviembre
    if (m === 10 && d >= 15) return 'halloween';
    if (m === 11 && d <= thanks) return 'thanksgiving';
    if ((m === 11 && d > thanks) || (m === 12 && d <= 26)) return 'navidad';
    if ((m === 12 && d >= 27) || (m === 1 && d <= 6)) return 'anionuevo';
    if (m === 2 && d >= 7 && d <= 14) return 'sanvalentin';
    if (m === 7 && d <= 5) return 'julio4';
    return '';
  }
  function decoActual() { var d = leer('ava_deco', 'auto'); return d === 'auto' ? automatica() : (d === 'ninguna' ? '' : d); }

  /* ---------- Aplicar ---------- */
  function aplicar() {
    raiz.setAttribute('data-tema', leer('ava_tema', 'calido'));
    var d = decoActual();
    if (d && DECOS[d]) raiz.setAttribute('data-deco', d); else raiz.removeAttribute('data-deco');
    pintarDeco(d);
  }
  function pintarDeco(d) {
    document.querySelectorAll('.deco-capa, .deco-banda').forEach(function (n) { n.remove(); });
    if (!d || !DECOS[d]) return;
    var x = DECOS[d];
    // Banda con el saludo debajo del logo
    var marca = document.querySelector('.side .brand');
    if (marca) marca.insertAdjacentElement('afterend', el('div', { class: 'deco-banda', title: x[0] }, [
      d === 'navidad' ? el('span', { class: 'deco-luces', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4, 5, 6, 7].map(function () { return el('i'); })) : null,
      el('span', { class: 'deco-txt' }, [el('span', { 'aria-hidden': 'true', text: x[1] + ' ' }), x[2]])
    ]));
    // Partículas que caen (nieve, hojas…). Se pueden apagar y no salen si la persona pidió menos movimiento
    if (leer('ava_deco_anim', '1') !== '1' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var capa = el('div', { class: 'deco-capa', 'aria-hidden': 'true' });
    for (var i = 0; i < 18; i++) {
      var s = el('span', { text: x[3][i % x[3].length] });
      s.style.left = (Math.random() * 100).toFixed(1) + '%';
      s.style.fontSize = (10 + Math.random() * 12).toFixed(0) + 'px';
      s.style.animationDuration = (9 + Math.random() * 10).toFixed(1) + 's';
      s.style.animationDelay = (-Math.random() * 18).toFixed(1) + 's';
      s.style.setProperty('--vaiven', (Math.random() * 60 - 30).toFixed(0) + 'px');
      if (d === 'anionuevo' || d === 'julio4') s.style.color = ['#d4af37', '#c0392b', '#2563eb', '#a855f7'][i % 4];
      capa.appendChild(s);
    }
    document.body.appendChild(capa);
  }

  /* ---------- Ventana de apariencia ---------- */
  function abrir(boton) {
    var viejo = document.querySelector('.ap-pop'); if (viejo) { viejo.remove(); return; }
    var pop = el('div', { class: 'ap-pop', role: 'dialog', 'aria-label': 'Apariencia' });
    function pintar() {
      pop.innerHTML = '';
      var tema = leer('ava_tema', 'calido'), deco = leer('ava_deco', 'auto'), auto = automatica();
      pop.appendChild(el('div', { class: 'ap-h', text: 'Colores' }));
      pop.appendChild(el('div', { class: 'ap-temas' }, TEMAS.map(function (t) {
        return el('button', { class: 'ap-tema' + (tema === t[0] ? ' on' : ''), type: 'button', 'aria-pressed': String(tema === t[0]), onclick: function () { guardar('ava_tema', t[0]); aplicar(); pintar(); } }, [
          el('span', { class: 'ap-mues' }, t[3].map(function (c) { var i = el('i'); i.style.background = c; return i; })),
          el('b', { text: t[1] }), el('small', { text: t[2] })]);
      })));
      pop.appendChild(el('div', { class: 'ap-h', text: 'Decoración de temporada' }));
      var ops = [['auto', '✨', 'Automática', auto ? 'Ahora: ' + DECOS[auto][0] : 'Ninguna en estas fechas'], ['ninguna', '—', 'Sin decoración', '']]
        .concat(Object.keys(DECOS).map(function (k) { return [k, DECOS[k][1], DECOS[k][0], '']; }));
      pop.appendChild(el('div', { class: 'ap-decos' }, ops.map(function (o) {
        return el('button', { class: 'ap-deco' + (deco === o[0] ? ' on' : ''), type: 'button', 'aria-pressed': String(deco === o[0]), onclick: function () { guardar('ava_deco', o[0]); aplicar(); pintar(); } }, [
          el('span', { class: 'ap-emo', text: o[1] }), el('span', null, [el('b', { text: o[2] }), o[3] ? el('small', { text: o[3] }) : null])]);
      })));
      var anim = el('input', { type: 'checkbox', checked: leer('ava_deco_anim', '1') === '1' || null });
      anim.onchange = function () { guardar('ava_deco_anim', anim.checked ? '1' : '0'); aplicar(); };
      pop.appendChild(el('label', { class: 'ap-anim' }, [anim, el('span', { text: 'Animación (nieve, hojas, confeti…)' })]));
      pop.appendChild(el('p', { class: 'ap-nota', text: 'Se guarda solo en este navegador.' }));
    }
    pintar();
    document.body.appendChild(pop);
    var r = boton.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    var izq = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    var arriba = r.top - h - 10 > 8 ? r.top - h - 10 : Math.min(r.bottom + 10, innerHeight - h - 8);
    pop.style.left = izq + 'px'; pop.style.top = Math.max(8, arriba) + 'px';
    setTimeout(function () {
      function fuera(e) { if (!pop.contains(e.target) && e.target !== boton && !boton.contains(e.target)) { pop.remove(); document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); } }
      function esc(e) { if (e.key === 'Escape') { pop.remove(); document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); } }
      document.addEventListener('mousedown', fuera); document.addEventListener('keydown', esc);
    }, 0);
  }

  document.querySelectorAll('[data-apariencia]').forEach(function (b) { b.addEventListener('click', function () { abrir(b); }); });
  aplicar();
  // Si el panel queda abierto de un día para otro, la decoración automática cambia sola
  setInterval(function () { if (leer('ava_deco', 'auto') === 'auto' && (raiz.getAttribute('data-deco') || '') !== automatica()) aplicar(); }, 3600e3);
  A.apariencia = { aplicar: aplicar, automatica: automatica };
})();
