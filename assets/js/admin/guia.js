/* Panel CRM — Guía paso a paso (recorridos dentro de la pantalla).
   Ilumina una parte del CRM y explica qué es y cómo se usa, con Atrás / Siguiente / Saltar.
   - La primera vez que alguien entra se le ofrece la bienvenida; la primera vez que abre una sección con guía, el recorrido de esa sección.
   - Lo que cada persona ya vio se guarda en su usuario (admins.guias), así no se repite en otra computadora ni en el celular.
   - El botón «?» de arriba abre la lista para repetir cualquier guía.
   Para agregar o cambiar pasos solo se edita RECORRIDOS. Si un paso apunta a algo que ya no está en la pantalla, se salta solo. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  if (/[?&]ventana=chats\b/.test(location.search)) return; // la ventana aparte de chats no lleva guía

  var movil = function () { return window.innerWidth <= 960; };
  var primerNombre = function () { var y = A.yo() || {}; return String(y.nombre || '').split(' ')[0] || ''; };

  /* ---------- Recorridos ----------
     Paso: { t: título, x: texto, xm: texto en celular (opcional), sel: selector o lista (se usa el primero visible),
             texto: el elemento debe contener este texto, perm: permiso necesario,
             haz: { espera: función que devuelve true cuando la persona ya lo hizo, aviso: qué tiene que hacer } } */
  var RECORRIDOS = {
    general: {
      nombre: 'Bienvenida al CRM', desc: 'Dónde está cada cosa: menú, buscador, Inicio y el asistente.', ruta: 'inicio',
      pasos: [
        { t: function () { return 'Hola' + (primerNombre() ? ', ' + primerNombre() : '') + ' 👋'; }, x: 'Este es el CRM de AVA: aquí están tus clientes, mensajes, citas y cobros. Te muestro en 2 minutos dónde está cada cosa. Puedes salir cuando quieras con «Saltar».' },
        { sel: ['#dock', '.mtop-menu'], t: 'Las secciones', x: 'Con esta barra cambias de sección: Mensajes, Clientes, Agenda, Cobros… Los botones con cuadritos (Trabajo, Marca) abren más opciones.', xm: 'Toca este botón para abrir el menú con todas las secciones: Mensajes, Clientes, Agenda, Cobros…' },
        { sel: ['#dock .dk-i[data-r="bandeja"]'], perm: 'mensajes', t: 'Los números rojos', x: 'El numerito rojo te dice cuántas cosas nuevas hay; por ejemplo, mensajes de clientes que aún no lees.' },
        { sel: ['.mtop-search', '.mtop-lupa'], t: 'Buscar cualquier cosa', x: 'Escribe un nombre, teléfono, caso o recibo y lo encuentras al instante. Atajo: Ctrl + K.', xm: 'Con la lupa buscas un cliente, teléfono, caso o recibo.' },
        { sel: '.stats.kpis', t: 'Tus números', x: 'El resumen del negocio: clientes, casos en curso, ingresos y lo que falta cobrar. Toca cualquiera para ver la lista.' },
        { sel: '.card', texto: 'Para hoy', t: 'Lo de hoy', x: 'Las tareas, citas y vencimientos del día. Cuando termines algo, márcalo y desaparece de aquí.' },
        { sel: '.as-fab', t: 'Tu asistente', x: 'Escríbele con palabras normales lo que necesitas —por ejemplo «¿qué tengo pendiente hoy?»— y te ayuda a encontrarlo o hacerlo.' },
        { sel: '[data-apariencia]', t: 'Colores', x: 'Aquí cambias los colores y la decoración del CRM a tu gusto. Solo cambia en tu pantalla.' },
        { sel: ['.mtop-yo', '.mtop [data-mi-clave]'], t: 'Tu cuenta', x: 'Tu nombre. Con el candado cambias tu contraseña y con la flecha cierras sesión.' },
        { sel: '[data-guia]', t: '¿Dudas? Aquí está la guía', x: 'Toca este botón cuando quieras repetir esta guía o ver la de otra sección. Cuando entres por primera vez a Mensajes o Clientes te mostraré cómo se usan.' }
      ]
    },
    bandeja: {
      nombre: 'Mensajes', desc: 'Contestar a los clientes, el bot y los avisos por enviar.', ruta: 'bandeja/chats', perm: 'mensajes',
      pasos: [
        { t: 'Mensajes con tus clientes', x: 'Aquí llegan los WhatsApp (y también Instagram, Messenger y correos) de todos los clientes. Lo que contestes desde el celular también aparece aquí.' },
        { sel: '.bj-top .tabs', t: 'Las pestañas', x: 'Conversaciones son los chats. «Por enviar» son los avisos y cobros que el CRM preparó solo. «Respuestas rápidas» son textos que usas seguido.' },
        { sel: '.wa-buscar', t: 'Buscar un chat', x: 'Escribe un nombre o número para encontrar la conversación.' },
        { sel: '.wa-fil', t: 'Filtros', x: 'Filtra por canal (WhatsApp, Instagram…) o por etapa: «Sin responder» te muestra a quién le debes contestar y «Calientes» los que la IA ve con más ganas de contratar.' },
        { sel: '.wa-lh-a', t: 'Botones de la lista', x: 'Las flechas en círculo sincronizan con el celular (traen los chats recientes). También puedes silenciar el sonido, abrir los chats en otra ventana o empezar una conversación nueva con «+».' },
        { sel: '.wa-conv', t: 'Abre un chat', x: 'Los chats con mensajes sin leer salen marcados. Toca uno para abrirlo.',
          haz: { aviso: 'Toca un chat para seguir', espera: function () { return !!visible(document.querySelector('.chat-esc')); } } },
        { sel: '.chat-esc', t: 'Escribir y enviar', x: 'Escribe aquí y pulsa Enter (o la flecha) para enviar. Con 🙂 pones emojis, con ⚡ eliges una respuesta rápida y con el clip mandas fotos o documentos.' },
        { sel: '.chat-h-b', t: 'Datos del contacto', x: 'Toca el nombre para abrir su información: la etapa en que va, el servicio que le interesa, lo que la IA recuerda de esa persona y el botón «Hacer cliente».' },
        { sel: '.bj-top .tab', texto: 'Por enviar', t: 'Por enviar', x: 'Los recordatorios de pago, facturas y avisos de etapa que el CRM prepara. Revisa aquí los que esperan tu aprobación antes de salir.' }
      ]
    },
    clientes: {
      nombre: 'Clientes', desc: 'Crear clientes, buscarlos y entender su ficha.', ruta: 'clientes', perm: 'clientes|taxes',
      pasos: [
        { sel: '.ph .btn-dark', texto: 'Nuevo cliente', perm: 'clientes', t: 'Agregar un cliente', x: 'Crea un cliente nuevo con su nombre, teléfono y correo. Los que llegan por la página web o por WhatsApp también se pueden pasar a cliente desde ahí.' },
        { sel: '.ph .btn', texto: 'Exportar', t: 'Exportar', x: 'Descarga la lista de clientes en un archivo para Excel.' },
        { sel: '.ph + .tabs, .view > .tabs', t: 'Clientes y Contactos', x: '«Contactos» es tu agenda de personas que aún no son clientes; sirve para reconocer quién llama o escribe. Cuando contratan, los pasas a cliente.' },
        { sel: '.stats', t: 'El resumen', x: 'Cuántos clientes tienes, cuántos llegaron este mes y cuántos tienen casos activos. Toca un número para filtrar.' },
        { sel: '.tools', t: 'Buscar y filtrar', x: 'Busca por nombre, correo, teléfono o etiqueta, y filtra por servicio (crédito, taxes, LLC…).' },
        { sel: '.row.cli:not(.head)', t: 'Abre un cliente', x: 'Toca un cliente para ver su ficha.',
          haz: { aviso: 'Toca un cliente para seguir', espera: function () { return /^#\/clientes\/[^/]+/.test(location.hash) && !!visible(document.querySelector('.profile')); } } },
        { sel: '.ph .acts', t: 'Acciones del cliente', x: 'Edita sus datos o crea un caso nuevo (el servicio que contrató, con sus etapas).' },
        { sel: '.quick', t: 'Contacto rápido', x: 'Escríbele por WhatsApp, llámalo o mándale un correo con un toque.' },
        { sel: '.card', texto: 'Casos ·', t: 'Sus casos', x: 'Cada servicio del cliente con la etapa en la que va. Toca uno para ver el detalle y moverlo de etapa.' },
        { sel: '.card', texto: 'Notas', t: 'Notas', x: 'Anota llamadas, acuerdos y pendientes. No olvides tocar «Guardar notas».' },
        { sel: '.card', texto: 'Cobros', perm: 'cobros', t: 'Cobros del cliente', x: 'Cuánto cuestan sus servicios, cuánto ha pagado y cuánto debe. Con «Registrar pago» anotas un pago.' }
      ]
    }
  };

  /* ---------- Utilidades ---------- */
  function visible(n) {
    if (!n || !n.isConnected) return null;
    var r = n.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    var cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
    return n;
  }
  function buscar(p) {
    if (!p.sel) return null;
    var sels = Array.isArray(p.sel) ? p.sel : [p.sel];
    for (var i = 0; i < sels.length; i++) {
      var ns = document.querySelectorAll(sels[i]);
      for (var j = 0; j < ns.length; j++) {
        if (p.texto && (ns[j].textContent || '').indexOf(p.texto) === -1) continue;
        if (visible(ns[j])) return ns[j];
      }
    }
    return null;
  }
  // Espera a que aparezca (la pantalla carga datos); si no aparece, el paso se salta
  function esperar(p, ms) {
    return new Promise(function (ok) {
      var t0 = Date.now();
      (function mirar() {
        var n = buscar(p);
        if (n || !p.sel) return ok(n);
        if (Date.now() - t0 > ms) return ok(null);
        setTimeout(mirar, 120);
      })();
    });
  }
  function texto(v) { return typeof v === 'function' ? v() : v; }
  function vistas() { var y = A.yo(); return (y && y.guias) || {}; }
  async function marcar(clave, vista) {
    var y = A.yo(); if (!y) return;
    y.guias = y.guias || {};
    if (vista === false) delete y.guias[clave]; else y.guias[clave] = new Date().toISOString();
    try { await sb.rpc('guia_vista', { clave: clave, vista: vista !== false }); } catch (_) { /* si falla, igual no se repite en esta sesión */ }
  }
  function disponibles() {
    return Object.keys(RECORRIDOS).filter(function (k) { return !RECORRIDOS[k].perm || A.puede(RECORRIDOS[k].perm); });
  }
  function rutaActual() { return (location.hash.slice(2).split('/')[0]) || ''; }
  var reducido = function () { return matchMedia('(prefers-reduced-motion: reduce)').matches; };

  /* ---------- Motor del recorrido ---------- */
  var act = null; // recorrido en curso

  function cerrar(completo) {
    if (!act) return;
    var a = act; act = null;
    window.removeEventListener('resize', a.recolocar); window.removeEventListener('scroll', a.recolocar, true);
    document.removeEventListener('keydown', a.teclas, true);
    clearInterval(a.vigia);
    a.capa.classList.add('fuera');
    setTimeout(function () { a.capa.remove(); }, reducido() ? 0 : 220);
    marcar(a.clave);
    if (a.volver && a.volver.focus) try { a.volver.focus(); } catch (_) { /* */ }
    if (completo) A.toast('¡Listo! Cuando quieras repetirla, toca «?» arriba.');
  }

  async function iniciar(clave) {
    var R = RECORRIDOS[clave]; if (!R) return;
    if (act) cerrar();
    cerrarMenu();
    var pasos = R.pasos.filter(function (p) { return !p.perm || A.puede(p.perm); });
    // Cada recorrido empieza en su pantalla
    var ruta = R.ruta.split('/')[0];
    if (rutaActual() !== ruta || (clave === 'clientes' && /^#\/clientes\/./.test(location.hash))) { A.ir(R.ruta); await new Promise(function (r) { setTimeout(r, 500); }); }

    var spot = el('div', { class: 'gu-spot', 'aria-hidden': 'true' });
    var tapa = el('div', { class: 'gu-tapa' });
    var cuenta = el('span', { class: 'gu-n' });
    var titulo = el('h3', { class: 'gu-t', id: 'gu-t' });
    var cuerpo = el('p', { class: 'gu-x', id: 'gu-x' });
    var haz = el('div', { class: 'gu-haz', hidden: true });
    var atras = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Atrás' });
    var sig = el('button', { type: 'button', class: 'btn btn-dark btn-sm' });
    var saltar = el('button', { type: 'button', class: 'gu-saltar', text: 'Saltar guía' });
    var puntos = el('div', { class: 'gu-puntos', 'aria-hidden': 'true' });
    var globo = el('div', { class: 'gu-globo', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'gu-t', 'aria-describedby': 'gu-x', tabindex: '-1' }, [
      el('div', { class: 'gu-top' }, [cuenta, saltar]), titulo, cuerpo, haz,
      el('div', { class: 'gu-pie' }, [puntos, el('div', { class: 'gu-bts' }, [atras, sig])])
    ]);
    var capa = el('div', { class: 'gu-capa' }, [tapa, spot, globo]);
    document.body.appendChild(capa);

    var a = act = { clave: clave, capa: capa, i: -1, n: null, volver: document.activeElement };
    pasos.forEach(function () { puntos.appendChild(el('i')); });

    function colocar() {
      if (act !== a) return;
      var n = a.n && a.n.isConnected ? a.n : null;
      var W = window.innerWidth, H = window.innerHeight, m = 8;
      if (!n) {
        spot.classList.add('nada');
        capa.classList.add('centro');
        globo.style.left = globo.style.top = '';
        return;
      }
      capa.classList.remove('centro');
      spot.classList.remove('nada');
      var r = n.getBoundingClientRect();
      var x = Math.max(4, r.left - m), y = Math.max(4, r.top - m), w = Math.min(W - 8, r.width + m * 2), h = Math.min(H - 8, r.height + m * 2);
      spot.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      spot.style.width = w + 'px'; spot.style.height = h + 'px';
      if (W <= 600) { // celular: el globo va abajo, o arriba si lo iluminado está abajo
        globo.style.left = ''; globo.style.top = '';
        capa.classList.toggle('arriba', r.top + r.height / 2 > H * 0.55);
        capa.classList.add('hoja');
        return;
      }
      capa.classList.remove('hoja', 'arriba');
      var gw = globo.offsetWidth, gh = globo.offsetHeight, top, left;
      if (y + h + 14 + gh < H) top = y + h + 14; // debajo
      else if (y - 14 - gh > 0) top = y - 14 - gh; // encima
      else { // al lado
        top = Math.min(Math.max(12, r.top + r.height / 2 - gh / 2), H - gh - 12);
        left = r.right + 18 + gw < W ? r.right + 18 : Math.max(12, r.left - 18 - gw);
      }
      if (left == null) left = Math.min(Math.max(12, r.left + r.width / 2 - gw / 2), W - gw - 12);
      globo.style.left = left + 'px'; globo.style.top = Math.max(12, top) + 'px';
    }
    a.recolocar = function () { cancelAnimationFrame(a.raf); a.raf = requestAnimationFrame(colocar); };

    async function ir(i, dir) {
      if (act !== a) return;
      if (i < 0) i = 0;
      if (i >= pasos.length) { cerrar(true); return; }
      var p = pasos[i];
      capa.classList.add('cambiando');
      var n = p.sel ? await esperar(p, 2200) : null;
      if (act !== a) return;
      if (p.sel && !n) { ir(i + (dir || 1), dir || 1); return; } // ya no está en la pantalla: se salta
      a.i = i; a.n = n;
      if (n) {
        var r = n.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 90) {
          n.scrollIntoView({ block: 'center', behavior: reducido() ? 'auto' : 'smooth' });
          await new Promise(function (ok) { setTimeout(ok, reducido() ? 30 : 380); });
        }
      }
      cuenta.textContent = 'Paso ' + (i + 1) + ' de ' + pasos.length;
      titulo.textContent = texto(p.t);
      cuerpo.textContent = movil() && p.xm ? p.xm : texto(p.x);
      Array.prototype.forEach.call(puntos.children, function (d, k) { d.className = k === i ? 'on' : (k < i ? 'ya' : ''); });
      atras.hidden = i === 0;
      clearInterval(a.vigia);
      // Paso de «hazlo tú»: se deja tocar la pantalla y se avanza cuando lo hace
      var esperando = p.haz && !p.haz.espera();
      capa.classList.toggle('libre', !!esperando);
      haz.hidden = !esperando;
      if (esperando) {
        haz.textContent = '👆 ' + p.haz.aviso;
        sig.textContent = 'Seguir sin hacerlo';
        a.vigia = setInterval(function () { if (act === a && a.i === i && p.haz.espera()) { clearInterval(a.vigia); setTimeout(function () { ir(i + 1, 1); }, 450); } }, 250);
      } else sig.textContent = i === pasos.length - 1 ? 'Terminar' : 'Siguiente';
      colocar();
      requestAnimationFrame(function () { capa.classList.remove('cambiando'); colocar(); });
      try { globo.focus({ preventScroll: true }); } catch (_) { /* */ }
    }

    sig.onclick = function () { ir(a.i + 1, 1); };
    atras.onclick = function () { ir(a.i - 1, -1); };
    saltar.onclick = function () { cerrar(false); };
    tapa.onclick = function () { globo.classList.remove('llama'); void globo.offsetWidth; globo.classList.add('llama'); };
    a.teclas = function (e) {
      if (act !== a) return;
      if (e.key === 'Escape') { e.preventDefault(); cerrar(false); }
      else if (e.key === 'ArrowRight' && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) { e.preventDefault(); sig.click(); }
      else if (e.key === 'ArrowLeft' && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) { e.preventDefault(); if (!atras.hidden) atras.click(); }
    };
    window.addEventListener('resize', a.recolocar);
    window.addEventListener('scroll', a.recolocar, true);
    document.addEventListener('keydown', a.teclas, true);
    ir(0, 1);
  }

  /* ---------- Invitaciones ---------- */
  var invitacion = null;
  function quitarInvitacion() { if (invitacion) { invitacion.remove(); invitacion = null; } }
  function invitar(clave, bienvenida) {
    quitarInvitacion();
    var R = RECORRIDOS[clave];
    var no = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: bienvenida ? 'Ahora no' : 'No, gracias' });
    var si = el('button', { type: 'button', class: 'btn btn-dark btn-sm', text: bienvenida ? 'Empezar el recorrido' : 'Ver la guía' });
    var caja = el('div', { class: 'gu-inv' + (bienvenida ? ' grande' : ''), role: 'dialog', 'aria-labelledby': 'gu-inv-t' }, [
      el('span', { class: 'gu-inv-ic', 'aria-hidden': 'true', text: bienvenida ? '👋' : '💡' }),
      el('div', { class: 'gu-inv-c' }, [
        el('b', { id: 'gu-inv-t', text: bienvenida ? '¡Bienvenido a tu nuevo panel' + (primerNombre() ? ', ' + primerNombre() : '') + '!' : '¿Te muestro cómo funciona ' + R.nombre + '?' }),
        el('span', { text: bienvenida ? 'Todo está renovado. ¿Te muestro en 2 minutos dónde está cada cosa y cómo se usa?' : R.desc + ' Son unos pocos pasos.' }),
        el('div', { class: 'gu-inv-b' }, [no, si])
      ])
    ]);
    no.onclick = function () {
      quitarInvitacion(); marcar(clave);
      if (bienvenida) A.toast('Cuando quieras verla, toca «?» arriba.');
    };
    si.onclick = function () { quitarInvitacion(); iniciar(clave); };
    invitacion = caja;
    document.body.appendChild(caja);
  }
  // Se revisa al entrar y al cambiar de sección
  var tRevisar = null;
  function revisar() {
    clearTimeout(tRevisar);
    tRevisar = setTimeout(function () {
      var y = A.yo();
      if (!y || act || document.getElementById('view-panel').hidden) return;
      if (document.querySelector('.pin-wrap') || !document.getElementById('drawer').hidden || document.querySelector('.modal-bg:not([hidden]), .modal:not([hidden])')) return;
      var v = vistas();
      if (!v.general) { invitar('general', true); return; }
      var ruta = rutaActual(), clave = ruta === 'bandeja' ? (/^#\/bandeja(\/chats)?\/?$/.test(location.hash) || location.hash === '#/bandeja' ? 'bandeja' : null) : (ruta === 'clientes' && !/^#\/clientes\/./.test(location.hash) ? 'clientes' : null);
      if (clave && disponibles().indexOf(clave) !== -1 && !v[clave]) invitar(clave, false);
      else if (invitacion && !invitacion.classList.contains('grande')) quitarInvitacion();
    }, 1200);
  }
  window.addEventListener('hashchange', revisar);
  var empezar = A.start;
  A.start = async function () { await empezar.apply(this, arguments); revisar(); };

  /* ---------- Botón «?» y su menú ---------- */
  var menu = null;
  function cerrarMenu() { if (menu) { menu.remove(); menu = null; document.querySelectorAll('[data-guia]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); }); } }
  function abrirMenu(boton) {
    if (menu) { cerrarMenu(); return; }
    quitarInvitacion();
    var v = vistas(), aqui = rutaActual();
    var lista = disponibles().sort(function (a, b) { return (RECORRIDOS[b].ruta.split('/')[0] === aqui) - (RECORRIDOS[a].ruta.split('/')[0] === aqui); });
    menu = el('div', { class: 'gu-menu', role: 'menu', 'aria-label': 'Guías' }, [
      el('div', { class: 'gu-menu-h' }, [el('b', { text: 'Guía paso a paso' }), el('span', { text: 'Elige qué quieres aprender' })])
    ].concat(lista.map(function (k) {
      var R = RECORRIDOS[k];
      return el('button', { type: 'button', role: 'menuitem', class: 'gu-op', onclick: function () { iniciar(k); } }, [
        el('span', { class: 'gu-op-c' }, [el('b', { text: R.nombre + (R.ruta.split('/')[0] === aqui ? ' · esta pantalla' : '') }), el('span', { text: R.desc })]),
        v[k] ? el('span', { class: 'gu-op-ok', title: 'Ya la viste', 'aria-label': 'Ya la viste' }, [A.icon('i-check', 'icon-sm')]) : el('span', { class: 'gu-op-nueva', text: 'Nueva' })
      ]);
    })).concat([
      el('button', { type: 'button', class: 'gu-reset', role: 'menuitem', text: 'Volver a mostrar las guías al entrar a cada sección', onclick: async function () {
        cerrarMenu();
        var y = A.yo(); if (y) y.guias = { general: new Date().toISOString() };
        try { await sb.rpc('guias_reiniciar'); await sb.rpc('guia_vista', { clave: 'general', vista: true }); } catch (_) { /* */ }
        A.toast('Listo: te las ofreceré otra vez al entrar a cada sección.');
      } })
    ]));
    document.body.appendChild(menu);
    boton.setAttribute('aria-expanded', 'true');
    var r = boton.getBoundingClientRect(), mw = Math.min(340, window.innerWidth - 24);
    menu.style.width = mw + 'px';
    menu.style.top = (r.bottom + 8) + 'px';
    menu.style.left = Math.max(12, Math.min(r.right - mw, window.innerWidth - mw - 12)) + 'px';
    var primero = menu.querySelector('.gu-op'); if (primero) primero.focus();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-guia]');
    if (b) { e.preventDefault(); abrirMenu(b); return; }
    if (menu && !e.target.closest('.gu-menu')) cerrarMenu();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu) { cerrarMenu(); } });

  A.guia = { iniciar: iniciar, recorridos: RECORRIDOS };
})();
