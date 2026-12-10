/* Panel CRM — Sorpresas (easter eggs) para el equipo. Nunca las ve el cliente.
   Se apagan en Ajustes → Sorpresas del equipo. Ahí también se prueban una por una. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var COLORES = ['#736251', '#D2D1CD', '#2A2A2A', '#B89B7A', '#E8DCCB', '#15803d'];
  var cfg = null;
  async function config() {
    if (cfg) return cfg;
    var r = await sb.from('ajustes').select('valor').eq('clave', 'sorpresas').maybeSingle();
    cfg = Object.assign({ activo: true, sonido: true, frase: '', fundada: '' }, (r.data && r.data.valor) || {});
    return cfg;
  }
  A.olvidarSorpresas = function () { cfg = null; };
  function guardado(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } }
  var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function hoyClave() { return A.hoyISO(); }
  function dia() { var d = new Date(); return Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5); }
  function num(n) { return Number(n || 0).toLocaleString('en-US'); }

  /* ---------- Confeti con los colores de AVA ---------- */
  A.confeti = function () {
    if (quieto) return;
    var c = el('canvas', { class: 'sp-confeti', 'aria-hidden': 'true' });
    document.body.appendChild(c);
    var x = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight;
    var ps = [];
    for (var i = 0; i < 160; i++) ps.push({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: COLORES[i % COLORES.length] });
    var t0 = performance.now();
    (function cuadro(t) {
      x.clearRect(0, 0, W, H);
      ps.forEach(function (p) { p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); });
      if (t - t0 < 3200) requestAnimationFrame(cuadro); else c.remove();
    })(t0);
  };

  /* ---------- Campanita (sonido sintetizado, sin archivos) ---------- */
  A.campanita = function () {
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var ctx = new C(), t = ctx.currentTime;
      [[1318.5, 0], [1760, 0.12]].forEach(function (n) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t + n[1]); g.gain.exponentialRampToValueAtTime(0.18, t + n[1] + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 1.2);
        o.connect(g); g.connect(ctx.destination); o.start(t + n[1]); o.stop(t + n[1] + 1.3);
      });
      setTimeout(function () { ctx.close(); }, 1800);
    } catch (_) { /* sin sonido */ }
  };

  /* ---------- Aviso flotante y tarjeta ---------- */
  function aviso(icono, titulo, texto, ms) {
    var a = el('div', { class: 'sp-aviso', role: 'status' }, [el('span', { class: 'sp-ico', text: icono }), el('div', null, [el('b', { text: titulo }), texto ? el('span', { text: texto }) : null]),
      el('button', { type: 'button', class: 'sp-x', 'aria-label': 'Cerrar', text: '×', onclick: function () { a.remove(); } })]);
    document.body.appendChild(a);
    setTimeout(function () { a.classList.add('fuera'); setTimeout(function () { a.remove(); }, 400); }, ms || 6000);
  }
  function tarjeta(kicker, titulo, hijos) {
    var bg = el('div', { class: 'sp-fondo', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo });
    function cerrar() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') cerrar(); }
    bg.appendChild(el('div', { class: 'sp-card' }, [el('span', { class: 'sp-k', text: kicker }), el('h2', { text: titulo })].concat(hijos).concat([
      el('button', { type: 'button', class: 'btn btn-dark btn-sm', style: 'margin-top:16px', text: 'Cerrar', onclick: cerrar })])));
    bg.addEventListener('mousedown', function (e) { if (e.target === bg) cerrar(); });
    document.addEventListener('keydown', esc);
    document.body.appendChild(bg);
  }
  async function datos() { var r = await sb.rpc('sorpresas_datos'); return r.data || {}; }

  /* 2 · Logo 7 veces: «Hecho con cariño por el equipo AVA» */
  async function creditos() {
    var res = await Promise.all([A.equipo(), datos()]), eq = res[0] || [], d = res[1];
    var curiosos = [];
    if (d.elim_mes) curiosos.push('Este mes eliminamos ' + num(d.elim_mes) + ' registros negativos.');
    if (d.pts_mes) curiosos.push('Este mes les subimos ' + num(d.pts_mes) + ' puntos a nuestros clientes.');
    if (d.ventas_mes) curiosos.push('Este mes cerramos ' + num(d.ventas_mes) + (d.ventas_mes === 1 ? ' venta.' : ' ventas.'));
    if (d.elim_total) curiosos.push('En total llevamos ' + num(d.elim_total) + ' registros negativos eliminados.');
    if (d.clientes) curiosos.push('Ya son ' + num(d.clientes) + ' clientes en el CRM.');
    if (!curiosos.length) curiosos.push('Cada cliente que atendemos es una familia que confía en AVA.');
    tarjeta('Hecho con cariño', 'Por el equipo AVA 🤎', [
      el('div', { class: 'sp-equipo' }, eq.map(function (m) { return el('span', null, [el('i', { text: A.iniciales(m.nombre || '') }), String(m.nombre || '').split(' ').slice(0, 2).join(' ')]); })),
      el('div', { class: 'sp-dato' }, [el('span', { class: 'sp-k', text: 'Dato curioso' }), el('p', { text: curiosos[Math.floor(Math.random() * curiosos.length)] })])
    ]);
    A.confeti();
  }
  var toques = [];
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.brand-logo, .mtop-brand img')) return;
    var t = Date.now(); toques = toques.filter(function (x) { return t - x < 4000; }); toques.push(t);
    if (toques.length >= 7) { toques = []; config().then(function (c) { if (c.activo) creditos(); }); }
  }, true);

  /* 3 · Ronda perfecta */
  A.sorpresaRonda = async function (nombre) {
    if (!(await config()).activo) return;
    A.confeti();
    aviso('🎉', 'Ronda perfecta' + (nombre ? ' para ' + nombre : ''), 'Quedó con 0 cuentas negativas. ¡Gran trabajo, equipo!', 8000);
  };

  /* 7 · Venta ganada */
  A.sorpresaVenta = async function (nombre) {
    var c = await config(); if (!c.activo) return;
    if (c.sonido) A.campanita();
    aviso('🔔', '¡Venta cerrada!', nombre ? nombre + ' ya es cliente de AVA.' : '', 6000);
  };

  /* 8 · Pendientes en cero */
  var CAFE = ['Todo al día. Tómate un cafecito ☕', 'Pendientes en cero. Te ganaste un cafecito ☕', 'Nada pendiente por hoy. Respira y disfruta ☕', 'Día impecable. El cafecito va por cuenta de la casa ☕', 'Cero pendientes: así se trabaja ☕', 'Terminaste todo. Un cafecito y a seguir brillando ☕', 'Bandeja limpia. Hoy te luciste ☕'];
  A.revisarCero = async function (forzar) {
    var c = await config(); if (!c.activo) return;
    if (!forzar) {
      if (guardado('ava_cero') === hoyClave()) return;
      var r = await sb.from('tareas').select('id', { count: 'exact', head: true }).eq('hecha', false).eq('asignada_a', A.yo().user_id).lte('fecha', A.hoyISO());
      if (r.error || r.count) return;
      guardado('ava_cero', hoyClave());
    }
    aviso('☕', CAFE[dia() % CAFE.length], 'Terminaste todos tus pendientes de hoy.', 7000);
  };

  /* 9 · Récord del mes (en Inicio) */
  A.medallaRecord = async function (antesDe, forzar) {
    if (!(await config()).activo) return;
    var d = await datos(), recs = [];
    if (forzar) { d = { elim_mes: d.elim_mes || 214, elim_ant: 0, ventas_mes: d.ventas_mes || 12, ventas_ant: 0 }; }
    if (d.elim_mes > d.elim_ant && (d.elim_ant > 0 || forzar)) recs.push(num(d.elim_mes) + ' registros negativos eliminados (el mes pasado: ' + num(d.elim_ant) + ')');
    if (d.ventas_mes > d.ventas_ant && (d.ventas_ant > 0 || forzar)) recs.push(num(d.ventas_mes) + ' ventas cerradas (el mes pasado: ' + num(d.ventas_ant) + ')');
    if (!recs.length || !antesDe || !antesDe.parentNode) return;
    antesDe.parentNode.insertBefore(el('div', { class: 'sp-record' }, [el('span', { class: 'sp-ico', text: '🏆' }), el('div', null, [el('b', { text: 'Nuevo récord del mes' }), el('span', { text: recs.join(' · ') })])]), antesDe);
  };

  /* 10 · Aniversario del cliente (en su ficha) */
  A.aniversarioCliente = async function (c, antesDe, forzar) {
    if (!(await config()).activo || !c || !c.created_at || !antesDe || !antesDe.parentNode) return;
    var f = new Date(c.created_at), hoy = new Date(), anios = hoy.getFullYear() - f.getFullYear();
    if (!forzar) {
      if (anios < 1 || f.getMonth() !== hoy.getMonth() || f.getDate() !== hoy.getDate()) return;
      // Los clientes que se cargaron juntos al CRM (importación) no cuentan como aniversario
      var d0 = c.created_at.slice(0, 10);
      var r = await sb.from('clientes').select('id', { count: 'exact', head: true }).gte('created_at', d0).lt('created_at', d0 + 'T23:59:59.999');
      if (!r.error && r.count > 8) return;
    }
    anios = Math.max(1, anios);
    var nom = String(c.nombre || '').split(' ')[0];
    var texto = 'Hola ' + nom + '! Hoy cumples ' + (anios === 1 ? '1 año' : anios + ' años') + ' con nosotros y queríamos darte las gracias por confiar en AVA Multiservices 🤎';
    antesDe.parentNode.insertBefore(el('div', { class: 'sp-record sp-aniv' }, [el('span', { class: 'sp-ico', text: '🎂' }),
      el('div', null, [el('b', { text: 'Hoy hace ' + (anios === 1 ? '1 año' : anios + ' años') + ' que ' + nom + ' confió en AVA' }), el('span', { text: 'Buen momento para mandarle un saludo o pedirle una reseña.' })]),
      c.telefono ? el('a', { class: 'btn btn-ghost btn-sm', href: A.wa(c.telefono, texto), target: '_blank', rel: 'noopener', text: 'Mandarle un saludo' }) : null]), antesDe);
  };

  /* 11 y 12 · Secretos del buscador: «AVA» o «850» y Enter */
  A.secretoBusqueda = function (q) {
    q = String(q || '').trim();
    if (q !== 'AVA' && q !== '850') return false;
    config().then(function (c) { if (!c.activo) return; if (q === '850') perfecto(); else historia(); });
    return true;
  };
  function perfecto() {
    A.confeti(); setTimeout(A.confeti, 700);
    aviso('⭐', 'Puntaje perfecto: 850', 'Así vamos a dejar a cada cliente.', 7000);
  }
  async function historia() {
    var c = await config(), d = await datos();
    var desde = c.fundada ? 'AVA Multiservices nació en ' + c.fundada + '.' : 'AVA Multiservices: documentos, taxes, LLC y crédito para la comunidad hispana.';
    tarjeta('Nuestra historia', 'AVA en números', [
      el('p', { class: 'sp-p', text: desde }),
      el('div', { class: 'sp-nums' }, [
        [num(d.clientes), 'clientes atendidos'], [num(d.casos_completados), 'casos completados'], [num(d.elim_total), 'registros negativos eliminados'], ['+' + num(d.pts_total), 'puntos subidos']
      ].map(function (x) { return el('div', null, [el('b', { text: x[0] }), el('span', { text: x[1] })]); })),
      d.desde ? el('p', { class: 'muted', style: 'margin-top:10px;font-size:12.5px', text: 'Datos del CRM desde el ' + A.fecha(d.desde) + '.' }) : null
    ]);
  }

  /* 13 · Medianoche */
  function noche(forzar) {
    var h = new Date().getHours();
    if (!forzar && (h >= 5 || sessionStorage.getItem('ava_noche') === hoyClave())) return;
    try { sessionStorage.setItem('ava_noche', hoyClave()); } catch (_) { /* */ }
    aviso('🌙', 'Ya es tarde', 'El crédito de los clientes puede esperar a mañana. Descansa.', 9000);
  }
  window.addEventListener('hashchange', function () { if (A.yo && A.yo()) config().then(function (c) { if (c.activo) noche(); }); });

  /* 14 · Frase del día (en el saludo de Inicio) */
  var FRASES = ['Cada documento bien hecho es una familia más tranquila.', 'El crédito se construye un pago a la vez. Igual que la confianza.', 'Hoy alguien va a dormir mejor gracias a nuestro trabajo.', 'Lo pequeño, hecho con cuidado, se vuelve grande.', 'Un cliente bien atendido trae a tres más.', 'Paciencia y constancia: así suben los puntajes y así crece AVA.', 'Detrás de cada caso hay un sueño: una casa, un negocio, un futuro.', 'Lo que hacemos hoy cambia la vida de alguien mañana.', 'Escuchar bien es la mitad del trabajo.', 'Somos el equipo que la comunidad necesita.'];
  A.fraseDelDia = async function () {
    var c = await config(); if (!c.activo) return '';
    return (c.frase || '').trim() || FRASES[dia() % FRASES.length];
  };

  /* Ajustes: activar, sonido, frase propia, año de fundación y botones para probar cada sorpresa */
  A.tarjetaSorpresas = function () {
    var card = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Sorpresas del equipo' }), el('p', { class: 'muted', text: 'Detalles divertidos que solo ve el equipo dentro del CRM. El cliente nunca los ve.' })]);
    config().then(function (c) {
      var act = el('input', { type: 'checkbox' }); act.checked = c.activo !== false;
      var son = el('input', { type: 'checkbox' }); son.checked = c.sonido !== false;
      var frase = el('textarea', { class: 'input', rows: 2, maxlength: 240, placeholder: 'Vacío = una frase distinta cada día' }); frase.value = c.frase || '';
      var fund = el('input', { class: 'input sm', maxlength: 40, placeholder: 'Ej.: 2018' }); fund.value = c.fundada || '';
      card.appendChild(el('label', { class: 'pc-chk' }, [act, el('span', { text: 'Sorpresas activas' })]));
      card.appendChild(el('label', { class: 'pc-chk' }, [son, el('span', { text: 'Sonido de la campanita al cerrar una venta' })]));
      card.appendChild(el('div', { class: 'field', style: 'margin-top:10px' }, [el('label', { text: 'Frase del día (opcional, la ve todo el equipo en Inicio)' }), frase]));
      card.appendChild(el('div', { class: 'field', style: 'margin-top:10px' }, [el('label', { text: 'Año en que nació AVA (para «AVA en números»)' }), fund]));
      card.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', style: 'margin-top:12px', text: 'Guardar', onclick: async function () {
        var n = Object.assign({}, c, { activo: act.checked, sonido: son.checked, frase: frase.value.trim(), fundada: fund.value.trim() });
        var u = await sb.from('ajustes').update({ valor: n }).eq('clave', 'sorpresas');
        cfg = null;
        A.toast(u.error ? 'No se pudo guardar.' : 'Guardado.', u.error ? 'error' : '');
      } }));
      var pruebas = [['Logo 7 veces', creditos], ['Ronda perfecta', function () { A.sorpresaRonda('Israel'); }], ['Venta cerrada', function () { A.sorpresaVenta('María López'); }],
        ['Pendientes en cero', function () { A.revisarCero(true); }], ['AVA en números', historia], ['850', perfecto], ['Medianoche', function () { noche(true); }],
        ['Récord del mes', function () { sessionStorage.setItem('ava_probar_record', '1'); location.hash = '#/inicio'; }],
        ['Aniversario', function () { sessionStorage.setItem('ava_probar_aniv', '1'); A.toast('Ahora abre cualquier cliente: verás el aviso de aniversario de prueba.'); }],
        ['Frase del día', function () { A.fraseDelDia().then(function (f) { aviso('✨', 'Frase del día', f || 'Las sorpresas están apagadas.', 7000); }); }]];
      card.appendChild(el('div', { class: 'field', style: 'margin-top:14px' }, [el('label', { text: 'Probar (con datos de ejemplo cuando hace falta)' }),
        el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, pruebas.map(function (p) { return el('button', { class: 'mini-btn', type: 'button', text: p[0], onclick: p[1] }); }))]));
    });
    return card;
  };
})();
