/* Panel CRM — Barra flotante de abajo (computadora) y menú lateral (celular).
   La barra se arma sola con el menú lateral: respeta los permisos de cada persona y los contadores.
   Lo más usado va suelto; lo demás queda en su categoría y se abre hacia arriba. */
(function () {
  'use strict';
  var dock = document.getElementById('dock'), pop = document.getElementById('dock-pop');
  var side = document.getElementById('menu-lateral'), fondo = document.querySelector('[data-menu-cerrar]');
  if (!dock || !side) return;

  var PRIM = ['inicio', 'bandeja', 'llamadas', 'solicitudes', 'clientes', 'pipelines', 'agenda', 'tareas', 'cobros'];
  var CORTO = { bandeja: 'Mensajes', tareas: 'Pendientes', solicitudes: 'Solicitudes' };
  var GRUPOS = [
    { g: 'trabajo', t: 'Trabajo', ic: 'i-grid', r: ['formularios', 'casos', 'paginas-credito', 'documentos'] },
    { g: 'marca', t: 'Marca', ic: 'i-sparkles', r: ['anuncios', 'sitio', 'contenido'] },
    { g: 'ajustes', t: 'Ajustes', ic: 'i-gear', r: ['equipo', 'ajustes'] }
  ];
  var esc = function (t) { return String(t || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  function items() {
    var o = {};
    side.querySelectorAll('.nav-item[data-route]').forEach(function (a) {
      if (a.hidden) return;
      var c = a.querySelector('.count');
      o[a.dataset.route] = { a: a, r: a.dataset.route, t: (a.querySelector('span:not(.count)') || {}).textContent || a.dataset.route,
        ic: (a.querySelector('svg use') || { getAttribute: function () { return ''; } }).getAttribute('href'), n: c ? c.textContent.trim() : '', on: a.classList.contains('on') };
    });
    return o;
  }
  function ico(h) { return '<svg class="icon" aria-hidden="true"><use href="' + esc(h) + '"/></svg>'; }

  var firma = '';
  function pintar() {
    var o = items();
    var prim = PRIM.filter(function (r) { return o[r]; }).map(function (r) { return o[r]; });
    var grupos = GRUPOS.map(function (g) { return { g: g.g, t: g.t, ic: g.ic, its: g.r.filter(function (r) { return o[r]; }).map(function (r) { return o[r]; }) }; }).filter(function (g) { return g.its.length; });
    var nueva = JSON.stringify([prim.map(function (x) { return [x.r, x.n, x.on]; }), grupos.map(function (g) { return [g.g, g.its.map(function (x) { return [x.r, x.n, x.on]; })]; })]);
    if (nueva === firma) return;
    firma = nueva;
    var h = prim.map(function (x) {
      return '<a class="dk-i' + (x.on ? ' on' : '') + '" href="#/' + x.r + '" data-r="' + x.r + '" title="' + esc(x.t) + '"' + (x.on ? ' aria-current="page"' : '') + '>' + ico(x.ic) + '<span>' + esc(CORTO[x.r] || x.t) + '</span>' + (x.n ? '<em>' + esc(x.n) + '</em>' : '') + '</a>';
    }).join('');
    if (grupos.length) h += '<span class="dk-sep" aria-hidden="true"></span>';
    h += grupos.map(function (g) {
      var on = g.its.some(function (x) { return x.on; }), punto = g.its.some(function (x) { return x.n; });
      return '<button type="button" class="dk-i dk-g' + (on ? ' on' : '') + '" data-g="' + g.g + '" aria-haspopup="menu" aria-expanded="false">' + ico('#' + g.ic) + '<span>' + esc(g.t) + '</span>' + (punto ? '<em class="dot"></em>' : '') + '</button>';
    }).join('');
    var prev = dock.querySelector('.dk-ind'), px = prev ? prev.style.transform : '', pw = prev ? prev.style.width : '';
    dock.innerHTML = '<span class="dk-ind" aria-hidden="true"></span>' + h;
    dock._grupos = grupos;
    var ind = dock.querySelector('.dk-ind'), on = dock.querySelector('.dk-i.on');
    dock.classList.toggle('con-ind', !!on);
    if (on) {
      if (px) { ind.style.transition = 'none'; ind.style.transform = px; ind.style.width = pw; void ind.offsetWidth; ind.style.transition = ''; }
      ind.style.transform = 'translateX(' + on.offsetLeft + 'px)'; ind.style.width = on.offsetWidth + 'px';
    }
  }
  function abrirGrupo(btn) {
    var g = (dock._grupos || []).filter(function (x) { return x.g === btn.dataset.g; })[0];
    if (!g) return;
    if (!pop.hidden && pop.dataset.g === g.g) return cerrar();
    pop.innerHTML = '<div class="dk-h">' + esc(g.t) + '</div>' + g.its.map(function (x) {
      return '<a role="menuitem" class="dk-o' + (x.on ? ' on' : '') + '" href="#/' + x.r + '">' + ico(x.ic) + '<span>' + esc(x.t) + '</span>' + (x.n ? '<em>' + esc(x.n) + '</em>' : '') + '</a>';
    }).join('');
    pop.dataset.g = g.g;
    pop.hidden = false;
    var r = btn.getBoundingClientRect();
    pop.style.left = Math.max(12, Math.min(innerWidth - pop.offsetWidth - 12, r.left + r.width / 2 - pop.offsetWidth / 2)) + 'px';
    requestAnimationFrame(function () { pop.classList.add('open'); });
    btn.setAttribute('aria-expanded', 'true');
    var primero = pop.querySelector('.dk-o'); if (primero && btn.matches(':focus-visible')) primero.focus();
  }
  function cerrar() {
    pop.classList.remove('open'); pop.dataset.g = '';
    dock.querySelectorAll('.dk-g').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    setTimeout(function () { if (!pop.classList.contains('open')) pop.hidden = true; }, 160);
  }
  dock.addEventListener('click', function (e) {
    var b = e.target.closest('.dk-g'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); abrirGrupo(b);
  });
  pop.addEventListener('click', function (e) { if (e.target.closest('.dk-o')) cerrar(); });
  document.addEventListener('click', function (e) { if (!pop.hidden && !e.target.closest('#dock-pop')) cerrar(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { cerrar(); cerrarMenu(); } });
  // Efecto lupa: los íconos crecen un poco al pasar el mouse
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    dock.addEventListener('mousemove', function (e) {
      dock.querySelectorAll('.dk-i').forEach(function (b) { var r = b.getBoundingClientRect(), d = Math.abs(e.clientX - (r.left + r.width / 2)); b.style.setProperty('--lupa', Math.max(0, 1 - d / 120).toFixed(3)); });
    });
    dock.addEventListener('mouseleave', function () { dock.querySelectorAll('.dk-i').forEach(function (b) { b.style.setProperty('--lupa', 0); }); });
  }
  var pend = false;
  function rep() { if (pend) return; pend = true; requestAnimationFrame(function () { pend = false; pintar(); }); }
  new MutationObserver(rep).observe(side.querySelector('.side-nav'), { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'], childList: true, characterData: true });
  addEventListener('resize', function () { firma = ''; rep(); });
  pintar();

  /* ---------- Celular: menú lateral que se desliza ---------- */
  var botones = document.querySelectorAll('[data-menu]');
  function abrirMenu() {
    document.documentElement.classList.add('menu-abierto'); fondo.hidden = false;
    botones.forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
    var on = side.querySelector('.nav-item.on') || side.querySelector('.nav-item:not([hidden])'); if (on) on.focus({ preventScroll: true });
  }
  function cerrarMenu() {
    if (!document.documentElement.classList.contains('menu-abierto')) return;
    document.documentElement.classList.remove('menu-abierto');
    botones.forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    setTimeout(function () { fondo.hidden = true; }, 250);
  }
  botones.forEach(function (b) { b.addEventListener('click', abrirMenu); });
  fondo.addEventListener('click', cerrarMenu);
  side.addEventListener('click', function (e) { if (e.target.closest('.nav-item, [data-buscar], [data-apariencia]')) cerrarMenu(); });
  addEventListener('hashchange', cerrarMenu);
  window.AVA = window.AVA || {}; window.AVA.dock = { pintar: function () { firma = ''; pintar(); } };
})();
