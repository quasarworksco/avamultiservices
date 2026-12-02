/* Panel CRM — Agenda de citas: vista de mes, semana, día y lista, con los eventos de Google Calendar.
   Las reservas llegan desde avamultiservices.com/citas. Con Google conectado (Ajustes) todo se sincroniza solo en las dos direcciones. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var ZONA = 'America/Chicago';
  var EST = { solicitada: 'Solicitada', confirmada: 'Confirmada', cancelada: 'Cancelada', completada: 'Completada', no_asistio: 'No asistió' };
  var VISTAS = [['mes', 'Mes'], ['semana', 'Semana'], ['dia', 'Día'], ['lista', 'Lista']];
  var PX = 52;   // alto de una hora en la vista de semana y día
  var st = { vista: leer('ava_agenda_vista') || (window.innerWidth < 760 ? 'lista' : 'semana'), fecha: hoy(), canceladas: false };

  function leer(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* */ } }

  /* ---------- Fechas (todo en hora de Dallas) ---------- */
  function hoy() { return new Date().toLocaleDateString('en-CA', { timeZone: ZONA }); }
  function diaDe(iso) { return new Date(iso).toLocaleDateString('en-CA', { timeZone: ZONA }); }
  function sumar(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function dow(d) { return (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7; }   // 0 = lunes
  function lunes(d) { return sumar(d, -dow(d)); }
  function primeroMes(d) { return d.slice(0, 8) + '01'; }
  function sumarMes(d, n) { var x = new Date(d.slice(0, 8) + '01T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); }
  function minutos(iso) { var p = new Date(iso).toLocaleTimeString('en-GB', { timeZone: ZONA, hour12: false, hour: '2-digit', minute: '2-digit' }).split(':'); return (Number(p[0]) % 24) * 60 + Number(p[1]); }
  function hora(iso) { return new Date(iso).toLocaleTimeString('es-US', { hour: 'numeric', minute: '2-digit', timeZone: ZONA }); }
  function fmt(d, o) { return new Date(d + 'T12:00:00Z').toLocaleDateString('es-US', Object.assign({ timeZone: 'UTC' }, o)); }
  function hhmm(m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  function etiquetaHora(h) { var ap = h < 12 ? 'a. m.' : 'p. m.'; var x = h % 12 || 12; return x + ' ' + ap; }

  A.contarCitas = async function () {
    if (!A.puede('citas')) return;
    var r = await sb.from('citas').select('id', { count: 'exact', head: true }).eq('estado', 'solicitada').gte('inicio', new Date().toISOString());
    var n = document.getElementById('count-cit');
    if (n) n.textContent = r.count ? r.count : '';
  };

  function rango() {
    if (st.vista === 'mes') { var a = lunes(primeroMes(st.fecha)); return [a, sumar(a, 42)]; }
    if (st.vista === 'semana') { var l = lunes(st.fecha); return [l, sumar(l, 7)]; }
    if (st.vista === 'dia') return [st.fecha, sumar(st.fecha, 1)];
    return [st.fecha, sumar(st.fecha, 30)];
  }
  function titulo() {
    var r = rango();
    if (st.vista === 'mes') return fmt(st.fecha, { month: 'long', year: 'numeric' });
    if (st.vista === 'dia') return fmt(st.fecha, { weekday: 'long', day: 'numeric', month: 'long' });
    var fin = sumar(r[1], -1);
    return fmt(r[0], { day: 'numeric', month: 'short' }) + ' – ' + fmt(fin, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function mover(n) {
    if (st.vista === 'mes') st.fecha = sumarMes(st.fecha, n);
    else st.fecha = sumar(st.fecha, n * (st.vista === 'semana' ? 7 : st.vista === 'dia' ? 1 : 30));
  }

  /* ---------- Datos ---------- */
  async function cargar() {
    var r = rango();
    var desde = A.aChicago(r[0] + 'T00:00').toISOString(), hasta = A.aChicago(r[1] + 'T00:00').toISOString();
    var q = sb.from('citas').select('*').lt('inicio', hasta).gt('fin', desde).order('inicio');
    if (!st.canceladas) q = q.neq('estado', 'cancelada');
    var res = await Promise.all([q, sb.from('eventos_google').select('*').lt('inicio', hasta).gt('fin', desde).order('inicio'),
      A.recordar('config_citas', function () { return sb.rpc('config_citas').then(function (x) { return x.data || {}; }); })]);
    var citas = (res[0].data || []).map(function (c) { return { tipo: 'cita', id: c.id, ini: c.inicio, fin: c.fin || c.inicio, titulo: c.nombre, sub: c.servicio || '', estado: c.estado, c: c }; });
    var gs = (res[1].data || []).map(function (g) { return { tipo: 'google', id: g.google_id, ini: g.inicio, fin: g.fin, titulo: g.titulo || '(Ocupado)', sub: g.lugar || '', todoDia: g.todo_dia, libre: !g.ocupado, g: g }; });
    return { items: citas.concat(gs).sort(function (a, b) { return a.ini < b.ini ? -1 : 1; }), cfg: res[2] };
  }
  // Días (hora de Dallas) que toca un elemento
  function diasDe(it) {
    var a = diaDe(it.ini), b = diaDe(new Date(new Date(it.fin).getTime() - 1).toISOString());
    if (b < a) b = a;
    var L = [], d = a;
    for (var i = 0; i < 62 && d <= b; i++) { L.push(d); d = sumar(d, 1); }
    return L;
  }
  function porDia(items) {
    var m = {};
    items.forEach(function (it) { diasDe(it).forEach(function (d) { (m[d] = m[d] || []).push(it); }); });
    return m;
  }

  /* ---------- Estado de Google ---------- */
  async function barraGoogle(caja, alSincronizar) {
    var e = (await sb.rpc('google_estado')).data || {};
    caja.innerHTML = '';
    if (!e.conectado) {
      caja.appendChild(el('div', { class: 'ag-google off' }, [A.icon('i-calendar', 'icon-sm'),
        el('span', { text: 'Google Calendar sin conectar: tus citas no se pasan solas a Google.' }),
        A.yo() && A.yo().rol === 'admin' ? el('a', { class: 'mini-btn', href: '#/ajustes', text: 'Conectar en Ajustes' }) : null]));
      return;
    }
    var ok = e.activo && !e.ultimo_error;
    caja.appendChild(el('div', { class: 'ag-google' + (ok ? '' : ' warn') }, [
      el('span', { class: 'ag-dot' + (ok ? ' on' : '') }),
      el('span', null, [el('b', { text: 'Google Calendar' }), ' · ' + (e.email || 'conectado') + ' · ',
        el('span', { class: 'muted', text: !e.activo ? 'Se desconectó: vuelve a conectarlo en Ajustes.' : e.ultimo_error ? e.ultimo_error : ('sincronizado ' + (e.ultimo_sync ? A.hace(e.ultimo_sync) : '…') + (e.pendientes ? ' · ' + e.pendientes + ' por enviar' : '')) })]),
      e.activo ? el('button', { class: 'mini-btn', type: 'button', text: 'Sincronizar ahora', onclick: async function (ev) {
        var b = ev.currentTarget; b.disabled = true; b.textContent = 'Sincronizando…';
        var r = await sb.functions.invoke('google-calendar', { body: { tipo: 'sincronizar' } });
        var d = r.data || {};
        A.toast(d.error || d.motivo || ('Listo. ' + (d.enviadas || 0) + ' citas enviadas a Google' + (d.traidos ? ', ' + ((d.traidos.eventos || 0) + (d.traidos.movidas || 0) + (d.traidos.canceladas || 0)) + ' cambios traídos.' : '.')), d.error ? 'error' : '');
        alSincronizar();
      } }) : null
    ]));
  }

  A.vista('agenda', {
    permiso: 'citas',
    render: function (cont) {
      var cuerpo = el('div', { class: 'ag' }), gcaja = el('div');
      cont.appendChild(A.cabecera('Citas', 'Agenda', 'del negocio', [
        el('a', { class: 'btn btn-ghost btn-sm', href: '../citas/', target: '_blank', rel: 'noopener' }, [A.icon('i-external'), el('span', { text: 'Página de reservas' })]),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: googleCalendar }, [A.icon('i-calendar'), el('span', { text: 'Enlace de calendario' })]),
        el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { editar(null, pintar); } }, [A.icon('i-plus'), el('span', { text: 'Nueva cita' })])
      ]));
      cont.appendChild(gcaja);
      cont.appendChild(cuerpo);
      barraGoogle(gcaja, pintar);

      var pintando = 0;
      async function pintar() {
        var mio = ++pintando;
        var datos = await cargar();
        if (mio !== pintando) return;
        cuerpo.innerHTML = '';
        cuerpo.appendChild(barra());
        var vis = st.vista === 'mes' ? vistaMes(datos) : st.vista === 'lista' ? vistaLista(datos) : vistaHoras(datos);
        cuerpo.appendChild(vis);
        cuerpo.appendChild(leyenda());
        if (st.vista === 'semana' || st.vista === 'dia') {
          // Lleva la vista a la hora de trabajo (o a la hora actual)
          var sc = vis.querySelector('.ag-scroll');
          if (sc) sc.scrollTop = Math.max(0, (vis._inicioScroll || 0) - 8);
        }
        A.contarCitas();
      }
      function barra() {
        return el('div', { class: 'ag-barra' }, [
          el('div', { class: 'ag-nav' }, [
            el('button', { class: 'mini-btn', type: 'button', text: 'Hoy', onclick: function () { st.fecha = hoy(); pintar(); } }),
            el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Anterior', onclick: function () { mover(-1); pintar(); } }, [A.icon('i-chevron-left', 'icon-sm')]),
            el('button', { class: 'icon-btn', type: 'button', style: 'transform:scaleX(-1)', 'aria-label': 'Siguiente', onclick: function () { mover(1); pintar(); } }, [A.icon('i-chevron-left', 'icon-sm')]),
            el('h3', { class: 'cal-title ag-titulo', text: titulo() }),
            el('input', { class: 'input sm ag-ir', type: 'date', value: st.fecha, 'aria-label': 'Ir a una fecha', onchange: function () { if (this.value) { st.fecha = this.value; pintar(); } } })
          ]),
          el('div', { class: 'ag-der' }, [
            el('label', { class: 'ag-chk' }, [el('input', { type: 'checkbox', checked: st.canceladas || null, onchange: function () { st.canceladas = this.checked; pintar(); } }), el('span', { text: 'Ver canceladas' })]),
            el('div', { class: 'seg', role: 'tablist' }, VISTAS.map(function (v) {
              return el('button', { type: 'button', role: 'tab', class: st.vista === v[0] ? 'on' : '', 'aria-selected': st.vista === v[0] ? 'true' : 'false', text: v[1], onclick: function () { st.vista = v[0]; guardar('ava_agenda_vista', v[0]); pintar(); } });
            }))
          ])
        ]);
      }
      function leyenda() {
        return el('div', { class: 'ag-leyenda muted' }, [['c-solicitada', 'Solicitada'], ['c-confirmada', 'Confirmada'], ['c-completada', 'Completada'], ['c-no_asistio', 'No asistió'], ['g', 'Ocupado en Google']].map(function (x) {
          return el('span', null, [el('i', { class: 'ag-cuadro ' + x[0] }), x[1]]);
        }));
      }
      function abrir(it) { if (it.tipo === 'cita') editar(it.c, pintar); else verGoogle(it.g); }
      function chip(it, corto) {
        var cls = 'ag-ev ' + (it.tipo === 'cita' ? 'c-' + it.estado : 'g' + (it.libre ? ' libre' : ''));
        return el('button', { type: 'button', class: cls, title: (it.todoDia ? 'Todo el día' : hora(it.ini) + ' – ' + hora(it.fin)) + ' · ' + it.titulo + (it.sub ? ' · ' + it.sub : ''),
          onclick: function (e) { e.stopPropagation(); abrir(it); } }, [
          it.todoDia ? null : el('b', { text: hora(it.ini).replace(/\s?[ap]\.?\s?m\.?/i, function (x) { return /p/i.test(x) ? 'p' : 'a'; }) }),
          el('span', { text: it.titulo }), corto || !it.sub ? null : el('span', { class: 'muted', text: it.sub })
        ]);
      }

      /* ----- Mes ----- */
      function vistaMes(datos) {
        var r = rango(), m = porDia(datos.items), mes = st.fecha.slice(0, 7), h = hoy();
        var g = el('div', { class: 'ag-mes' });
        ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].forEach(function (n) { g.appendChild(el('div', { class: 'ag-mes-h', text: n })); });
        for (var i = 0; i < 42; i++) {
          (function (d) {
            var L = m[d] || [];
            var celda = el('div', { class: 'ag-mes-d' + (d.slice(0, 7) !== mes ? ' fuera' : '') + (d === h ? ' hoy' : '') + (d < h ? ' pasado' : ''), role: 'button', tabindex: '0',
              'aria-label': fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }) + (L.length ? ', ' + L.length + ' en agenda' : ''),
              onclick: function () { st.fecha = d; st.vista = 'dia'; guardar('ava_agenda_vista', 'dia'); pintar(); },
              onkeydown: function (e) { if (e.key === 'Enter') this.click(); } }, [el('span', { class: 'ag-num', text: String(Number(d.slice(8))) })]);
            L.slice(0, 3).forEach(function (it) { celda.appendChild(chip(it, true)); });
            if (L.length > 3) celda.appendChild(el('span', { class: 'ag-mas', text: '+' + (L.length - 3) + ' más' }));
            g.appendChild(celda);
          })(sumar(r[0], i));
        }
        return g;
      }

      /* ----- Semana y día (cuadrícula por horas) ----- */
      function vistaHoras(datos) {
        var r = rango(), n = st.vista === 'dia' ? 1 : 7, h = hoy(), cfg = datos.cfg || {}, hor = cfg.horario || {};
        var m = porDia(datos.items);
        // Horas visibles: el horario de atención con margen, ampliado si hay algo fuera de él
        var h0 = 24, h1 = 0;
        Object.keys(hor).forEach(function (k) { var v = hor[k]; if (v && v[0] && v[1]) { h0 = Math.min(h0, Number(v[0].slice(0, 2))); h1 = Math.max(h1, Math.ceil(minHora(v[1]) / 60)); } });
        if (h0 > h1) { h0 = 8; h1 = 18; }
        h0 = Math.max(0, h0 - 1); h1 = Math.min(24, h1 + 1);
        datos.items.forEach(function (it) { if (it.todoDia) return; h0 = Math.min(h0, Math.floor(minutos(it.ini) / 60)); var f = minutos(it.fin); if (f === 0) f = 1440; if (diaDe(it.fin) !== diaDe(it.ini)) f = 1440; h1 = Math.max(h1, Math.ceil(f / 60)); });
        var alto = (h1 - h0) * PX;
        var wrap = el('div', { class: 'ag-horas' + (n === 1 ? ' uno' : '') });
        var cab = el('div', { class: 'ag-cab', style: '--n:' + n }, [el('div', { class: 'ag-gutter' })]);
        var todo = el('div', { class: 'ag-todo', style: '--n:' + n }, [el('div', { class: 'ag-gutter muted', text: 'Todo el día' })]);
        var hayTodo = false;
        var sc = el('div', { class: 'ag-scroll' });
        var grid = el('div', { class: 'ag-grid', style: '--n:' + n + ';height:' + alto + 'px' });
        var gut = el('div', { class: 'ag-gutter ag-horas-l' });
        for (var hh = h0; hh < h1; hh++) gut.appendChild(el('span', { style: 'top:' + ((hh - h0) * PX) + 'px', text: etiquetaHora(hh) }));
        grid.appendChild(gut);
        for (var i = 0; i < n; i++) {
          (function (d) {
            var di = dow(d) + 1, hd = hor[String(di)];
            cab.appendChild(el('button', { type: 'button', class: 'ag-cab-d' + (d === h ? ' hoy' : ''), onclick: function () { st.fecha = d; st.vista = 'dia'; guardar('ava_agenda_vista', 'dia'); pintar(); } }, [
              el('span', { text: fmt(d, { weekday: 'short' }) }), el('b', { text: String(Number(d.slice(8))) })]));
            var L = m[d] || [];
            var tc = el('div', { class: 'ag-todo-d' });
            L.filter(function (it) { return it.todoDia; }).forEach(function (it) { hayTodo = true; tc.appendChild(chip(it, true)); });
            todo.appendChild(tc);
            var col = el('div', { class: 'ag-col' + (d === h ? ' hoy' : '') + (d < h ? ' pasado' : '') });
            // Fuera del horario de atención: sombreado
            var a = hd ? minHora(hd[0]) : 24 * 60, b = hd ? minHora(hd[1]) : 24 * 60;
            if (!hd) col.appendChild(el('div', { class: 'ag-cerrado', style: 'top:0;height:' + alto + 'px' }));
            else {
              if (a > h0 * 60) col.appendChild(el('div', { class: 'ag-cerrado', style: 'top:0;height:' + ((a - h0 * 60) / 60 * PX) + 'px' }));
              if (b < h1 * 60) col.appendChild(el('div', { class: 'ag-cerrado', style: 'top:' + ((b - h0 * 60) / 60 * PX) + 'px;bottom:0' }));
            }
            // Clic en un espacio vacío: nueva cita a esa hora
            col.addEventListener('click', function (e) {
              if (e.target !== col && !e.target.classList.contains('ag-cerrado')) return;
              var y = e.offsetY + (e.target === col ? 0 : e.target.offsetTop);
              var min = h0 * 60 + Math.floor(y / PX * 2) * 30;
              editar(null, pintar, d + 'T' + hhmm(Math.min(min, 23 * 60 + 30)));
            });
            // Eventos con hora, en carriles cuando se cruzan
            var T = L.filter(function (it) { return !it.todoDia; }).map(function (it) {
              var s = diaDe(it.ini) === d ? minutos(it.ini) : 0;
              var f = diaDe(it.fin) === d ? minutos(it.fin) : 1440;
              if (f <= s) f = Math.min(1440, s + 30);
              return { it: it, s: s, f: Math.max(f, s + 20) };
            }).sort(function (x, y) { return x.s - y.s || y.f - x.f; });
            var grupo = [], finGrupo = -1;
            function cerrarGrupo() {
              var carriles = [];
              grupo.forEach(function (x) {
                var k = 0; while (carriles[k] != null && carriles[k] > x.s) k++;
                carriles[k] = x.f; x.k = k;
              });
              grupo.forEach(function (x) { x.n = carriles.length; });
              grupo = []; finGrupo = -1;
            }
            T.forEach(function (x) { if (grupo.length && x.s >= finGrupo) cerrarGrupo(); grupo.push(x); finGrupo = Math.max(finGrupo, x.f); });
            if (grupo.length) cerrarGrupo();
            T.forEach(function (x) {
              var top = (x.s - h0 * 60) / 60 * PX, hgt = Math.max(22, (x.f - x.s) / 60 * PX - 2);
              var it = x.it;
              var b = el('button', { type: 'button', class: 'ag-blo ' + (it.tipo === 'cita' ? 'c-' + it.estado : 'g' + (it.libre ? ' libre' : '')),
                style: 'top:' + top + 'px;height:' + hgt + 'px;left:calc(' + (x.k / x.n * 100) + '% + 2px);width:calc(' + (100 / x.n) + '% - 4px)',
                title: hora(it.ini) + ' – ' + hora(it.fin) + ' · ' + it.titulo + (it.sub ? ' · ' + it.sub : ''),
                onclick: function (e) { e.stopPropagation(); abrir(it); } }, [
                hgt < 38 ? el('span', { class: 'ag-blo-t' }, [el('b', { text: hora(it.ini) + ' ' }), it.titulo])
                  : el('b', { text: hora(it.ini) + ' – ' + hora(it.fin) }), hgt < 38 ? null : el('span', { class: 'ag-blo-t', text: it.titulo }),
                hgt > 54 && it.sub ? el('span', { class: 'muted', text: it.sub }) : null,
                it.tipo === 'cita' && it.c.google_id ? el('i', { class: 'ag-g', title: 'Está en Google Calendar', text: 'G' }) : null
              ]);
              col.appendChild(b);
            });
            if (d === h) {
              var ahora = minutos(new Date().toISOString());
              if (ahora >= h0 * 60 && ahora <= h1 * 60) col.appendChild(el('div', { class: 'ag-ahora', style: 'top:' + ((ahora - h0 * 60) / 60 * PX) + 'px' }));
            }
            grid.appendChild(col);
          })(sumar(r[0], i));
        }
        sc.appendChild(grid);
        wrap.appendChild(cab);
        if (hayTodo) wrap.appendChild(todo);
        wrap.appendChild(sc);
        // Desplazamiento inicial: la hora actual si hoy está a la vista, si no la apertura
        var hoyVisible = h >= r[0] && h < r[1];
        var abre = Object.keys(hor).length ? Math.min.apply(null, Object.keys(hor).map(function (k) { return hor[k] && hor[k][0] ? minHora(hor[k][0]) : 1440; })) : 9 * 60;
        var foco = hoyVisible ? Math.max(abre, minutos(new Date().toISOString()) - 60) : abre;
        wrap._inicioScroll = Math.max(0, (foco - h0 * 60) / 60 * PX);
        return wrap;
      }
      function minHora(t) { var p = String(t).split(':'); return Number(p[0]) * 60 + Number(p[1] || 0); }

      /* ----- Lista (próximos 30 días) ----- */
      function vistaLista(datos) {
        var m = porDia(datos.items), r = rango(), h = hoy();
        var caja = el('div', { class: 'ag-lista' });
        var dias = 0;
        for (var i = 0; i < 30; i++) {
          var d = sumar(r[0], i), L = m[d] || [];
          if (!L.length) continue;
          dias++;
          var g = el('div', { class: 'ag-l-dia' + (d === h ? ' hoy' : '') }, [el('div', { class: 'ag-l-fecha' }, [
            el('b', { text: String(Number(d.slice(8))) }), el('span', { text: fmt(d, { weekday: 'long' }) + (d === h ? ' · hoy' : '') }), el('span', { class: 'muted', text: fmt(d, { month: 'long', year: 'numeric' }) })])]);
          var ul = el('div', { class: 'ag-l-items' });
          L.forEach(function (it) {
            ul.appendChild(el('button', { type: 'button', class: 'ag-l-it ' + (it.tipo === 'cita' ? 'c-' + it.estado : 'g' + (it.libre ? ' libre' : '')), onclick: function () { abrir(it); } }, [
              el('span', { class: 'ag-l-h', text: it.todoDia ? 'Todo el día' : hora(it.ini) + ' – ' + hora(it.fin) }),
              el('span', { class: 'ag-l-t' }, [el('b', { text: it.titulo }), it.sub ? el('span', { class: 'muted', text: ' · ' + it.sub }) : null]),
              el('span', { class: 'pill ' + (it.tipo === 'google' ? 'archivado' : { solicitada: 'pendiente', confirmada: 'activo', completada: 'completado', cancelada: 'cancelado', no_asistio: 'cancelado' }[it.estado]),
                text: it.tipo === 'google' ? (it.libre ? 'Google · libre' : 'Google') : EST[it.estado] })
            ]));
          });
          g.appendChild(ul);
          caja.appendChild(g);
        }
        if (!dias) caja.appendChild(el('div', { class: 'empty' }, [el('b', { text: 'Sin citas en estos 30 días' }), el('span', { class: 'muted', text: 'Las reservas de la página de citas y las que crees aquí aparecen en esta lista.' })]));
        return caja;
      }

      pintar();
      // Se actualiza sola cada minuto (los cambios de Google llegan solos a la base)
      var reloj = setInterval(function () {
        if (!document.body.contains(cuerpo)) { clearInterval(reloj); return; }
        if (document.hidden || document.querySelector('.modal')) return;
        pintar(); barraGoogle(gcaja, pintar);
      }, 60000);
    }
  });

  function verGoogle(g) {
    var cuando = g.todo_dia ? fmt(diaDe(g.inicio), { weekday: 'long', day: 'numeric', month: 'long' }) + ' · todo el día'
      : fmt(diaDe(g.inicio), { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + hora(g.inicio) + ' – ' + hora(g.fin);
    var caja = el('div', { class: 'ag-gver' }, [
      el('p', null, [el('b', { text: cuando })]),
      g.lugar ? el('p', { class: 'muted', text: g.lugar }) : null,
      el('p', { class: 'muted', text: g.ocupado ? 'Este horario aparece como ocupado en la página de reservas.' : 'Marcado como «disponible» en Google: no bloquea la página de reservas.' }),
      g.enlace ? el('a', { class: 'btn btn-ghost btn-sm', href: g.enlace, target: '_blank', rel: 'noopener' }, [A.icon('i-external', 'icon-sm'), el('span', { text: 'Abrir en Google Calendar' })]) : null
    ]);
    A.modal({ titulo: g.titulo || 'Evento de Google', ok: 'Cerrar', campos: [], extra: caja, guardar: function () {} });
  }

  /* Enlace privado para suscribirse a las citas desde cualquier calendario (solo lectura) */
  var FUNC = 'https://szmkcwtkorsndvmxywai.supabase.co/functions/v1/calendario?t=';
  async function googleCalendar() {
    var r = await sb.rpc('mi_calendario');
    if (r.error || !r.data) { A.toast('No se pudo crear tu enlace de calendario.', 'error'); return; }
    var caja = el('div', { class: 'gcal' });
    function pintar(token) {
      var url = FUNC + token;
      caja.innerHTML = '';
      caja.appendChild(el('div', { class: 'gcal-top' }, [
        el('span', { class: 'gcal-logo' }, [A.icon('i-calendar')]),
        el('div', null, [el('b', { text: 'Tu enlace personal de citas' }), el('div', { class: 'muted', text: 'Para que cada persona del equipo vea las citas en su propio calendario (Google, iPhone u Outlook). Si la cuenta de Google del negocio ya está conectada en Ajustes, no lo necesitas en ese calendario.' })])
      ]));
      caja.appendChild(el('label', { class: 'gcal-l', text: 'Tu enlace privado' }));
      var inp = el('input', { class: 'input sm', readonly: true, value: url, onclick: function () { this.select(); } });
      caja.appendChild(el('div', { class: 'gcal-url' }, [inp,
        el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { navigator.clipboard.writeText(url).then(function () { A.toast('Enlace copiado. Ahora pégalo en tu calendario.'); }); } }, [A.icon('i-copy', 'icon-sm'), el('span', { text: 'Copiar' })])
      ]));
      var pasos = [
        ['Copia tu enlace', 'Con el botón «Copiar» de arriba.'],
        ['Abre Google Calendar en la computadora', 'En calendar.google.com, a la izquierda, junto a «Otros calendarios», toca el signo + y elige «Desde URL».'],
        ['Pega el enlace y toca «Agregar calendario»', 'Aparece «Citas AVA». Puedes cambiarle el color en sus opciones.'],
        ['Listo en el celular también', 'En la app de Google Calendar entra a Configuración → Citas AVA y activa «Sincronizar».']
      ];
      caja.appendChild(el('ol', { class: 'gcal-pasos' }, pasos.map(function (x, i) {
        return el('li', { style: 'animation-delay:' + (i * 80) + 'ms' }, [el('span', { class: 'gcal-n', text: String(i + 1) }), el('div', null, [el('b', { text: x[0] }), el('div', { class: 'muted', text: x[1] })])]);
      })));
      caja.appendChild(el('a', { class: 'btn btn-ghost btn-sm', href: 'https://calendar.google.com/calendar/u/0/r/settings/addbyurl', target: '_blank', rel: 'noopener', style: 'margin-top:12px' }, [A.icon('i-external', 'icon-sm'), el('span', { text: 'Abrir Google Calendar' })]));
      caja.appendChild(el('p', { class: 'gcal-nota' }, [A.icon('i-lock', 'icon-sm'), el('span', { text: 'Este enlace es de solo lectura y Google lo revisa cada pocas horas. Para que todo sea al instante y en las dos direcciones, conecta Google Calendar en Ajustes. El enlace es solo tuyo: si se filtra, crea uno nuevo.' })]));
      caja.appendChild(el('button', { class: 'link-btn', type: 'button', text: 'Crear un enlace nuevo', onclick: async function () {
        if (!confirm('El enlace actual dejará de funcionar y tendrás que agregar el nuevo en tu calendario. ¿Continuar?')) return;
        var n = await sb.rpc('mi_calendario', { regenerar: true });
        if (n.error || !n.data) { A.toast('No se pudo crear el enlace.', 'error'); return; }
        A.toast('Enlace nuevo creado.'); pintar(n.data);
      } }));
    }
    pintar(r.data);
    A.modal({ titulo: 'Enlace de calendario', ok: 'Listo', campos: [], extra: caja, guardar: function () {} });
  }

  var DURACIONES = [15, 30, 45, 60, 90, 120, 180];
  async function editar(c, alGuardar, inicioLocal) {
    var nueva = !c; c = c || {};
    var cfg = await A.recordar('config_citas', function () { return sb.rpc('config_citas').then(function (r) { return r.data || {}; }); });
    var iniLocal = c.inicio ? new Date(c.inicio).toLocaleString('sv-SE', { timeZone: ZONA }).slice(0, 16).replace(' ', 'T') : (inicioLocal || '');
    var dur = c.inicio && c.fin ? Math.round((new Date(c.fin) - new Date(c.inicio)) / 60000) : (cfg.duracion || 30);
    var opDur = DURACIONES.indexOf(dur) < 0 ? DURACIONES.concat([dur]).sort(function (a, b) { return a - b; }) : DURACIONES;
    var extra = el('div');
    if (!nueva && c.google_id) extra.appendChild(el('p', { class: 'muted', style: 'font-size:12.5px;margin-top:10px', text: '✓ Esta cita está en Google Calendar. Si la cambias aquí o allá, se actualiza en los dos lados.' }));
    if (!nueva && c.telefono) extra.appendChild(el('div', { class: 'quick', style: 'margin-top:12px' }, [el('a', { href: A.wa ? A.wa(c.telefono, 'Hola ' + c.nombre.split(' ')[0] + ', te escribe AVA Multiservices sobre tu cita del ' + A.fecha(c.inicio, true) + '.') : '#', target: '_blank', rel: 'noopener' }, [A.icon('i-whatsapp'), 'Escribirle'])]));
    var m = A.modal({
      titulo: nueva ? 'Nueva cita' : 'Cita de ' + c.nombre,
      campos: [
        { k: 'nombre', label: 'Nombre', required: true, max: 120, value: c.nombre },
        { k: 'telefono', label: 'Teléfono', type: 'tel', required: true, max: 40, value: c.telefono },
        { k: 'email', label: 'Correo', type: 'email', value: c.email },
        { k: 'servicio', label: 'Servicio', type: 'select', value: c.servicio || (cfg.servicios || ['Otro'])[0], options: (cfg.servicios || ['Otro']).concat(c.servicio && (cfg.servicios || []).indexOf(c.servicio) < 0 ? [c.servicio] : []).map(function (s) { return [s, s]; }) },
        { k: 'inicio', label: 'Fecha y hora (Dallas)', type: 'datetime-local', required: true, value: iniLocal },
        { k: 'duracion', label: 'Duración', type: 'select', value: String(dur), options: opDur.map(function (x) { return [String(x), x < 60 ? x + ' minutos' : (x / 60) + (x === 60 ? ' hora' : ' horas')]; }) },
        { k: 'estado', label: 'Estado', type: 'select', value: c.estado || 'confirmada', options: Object.keys(EST).map(function (k) { return [k, EST[k]]; }) },
        { k: 'notas', label: 'Notas', type: 'textarea', full: true, max: 1000, value: c.notas }
      ],
      extra: extra.childNodes.length ? extra : null,
      guardar: async function (d, aviso) {
        var ini = aChicago(d.inicio);
        if (!ini) { A.msg(aviso, 'Revisa la fecha y hora.'); return false; }
        var minutos = Number(d.duracion) || cfg.duracion || 30;
        delete d.duracion;
        d.inicio = ini.toISOString();
        d.fin = new Date(ini.getTime() + minutos * 60000).toISOString();
        if (nueva) d.origen = 'panel';
        var r = nueva ? await sb.from('citas').insert(d) : await sb.from('citas').update(d).eq('id', c.id);
        if (r.error) { A.msg(aviso, /ocupado/i.test(r.error.message || '') ? r.error.message.replace(/^Horario ocupado: choca/, 'Ese horario choca') + '. Elige otra hora.' : 'No se pudo guardar.'); return false; }
        A.toast('Cita guardada.'); alGuardar();
      },
      borrar: nueva ? null : async function () { await sb.from('citas').delete().eq('id', c.id); alGuardar(); }
    });
    return m;
  }

  /* Convierte "AAAA-MM-DDTHH:MM" en hora de Dallas a Date */
  function aChicago(v) {
    if (!v) return null;
    var guess = new Date(v + ':00Z');
    if (isNaN(guess)) return null;
    var enChicago = new Date(guess.toLocaleString('en-US', { timeZone: ZONA }));
    var enUTC = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
    return new Date(guess.getTime() + (enUTC - enChicago));
  }
  A.aChicago = aChicago;
})();
