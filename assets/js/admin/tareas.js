/* Panel CRM — Tareas y vencimientos */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var st = { quien: 'yo', hechas: false };
  var ui = {};

  A.contarTareas = async function () {
    var r = await sb.from('tareas').select('id', { count: 'exact', head: true }).eq('hecha', false).eq('asignada_a', A.yo().user_id).lte('fecha', A.hoyISO());
    var n = document.getElementById('count-tar');
    if (n) n.textContent = r.count ? r.count : '';
  };

  /* Fila de tarea con casilla para completarla */
  A.filaTarea = function (t, alCambiar, opciones) {
    var hoy = A.hoyISO();
    var chk = el('input', { type: 'checkbox', 'aria-label': 'Marcar como hecha' });
    chk.checked = t.hecha;
    chk.addEventListener('change', async function () {
      var u = await sb.from('tareas').update({ hecha: chk.checked, hecha_at: chk.checked ? new Date().toISOString() : null }).eq('id', t.id);
      if (u.error) { chk.checked = !chk.checked; A.toast('No se pudo actualizar.', 'error'); return; }
      t.hecha = chk.checked;
      fila.classList.toggle('done', chk.checked);
      A.contarTareas();
      if (chk.checked && A.revisarCero) A.revisarCero();
      if (chk.checked) A.deshacible('Tarea completada', async function () {
        var r = await sb.from('tareas').update({ hecha: false, hecha_at: null }).eq('id', t.id); if (r.error) throw r.error;
        t.hecha = false; A.contarTareas(); if (alCambiar) alCambiar();
      });
      if (alCambiar) setTimeout(alCambiar, 350);
    });
    var tarde = !t.hecha && t.fecha && t.fecha < hoy;
    var meta = [];
    if (t.fecha) meta.push(el('span', { class: tarde ? 'late-txt' : '', text: t.fecha === hoy ? 'Hoy' : (tarde ? 'Venció ' : '') + A.fecha(t.fecha) }));
    if (opciones && opciones.cliente && t.clientes) meta.push(el('a', { href: '#/clientes/' + t.cliente_id, text: A.nombreDe(t.clientes) }));
    if (opciones && opciones.equipo && t.asignada_a && opciones.equipo[t.asignada_a]) meta.push(el('span', { text: opciones.equipo[t.asignada_a] }));
    // Tareas automáticas: enlace a donde se atiende y mensaje sugerido listo para copiar
    if (t.enlace) meta.push(el('a', { class: 'task-link', href: '#/' + t.enlace, text: /^bandeja/.test(t.enlace) ? 'Abrir chat' : /^respuestas/.test(t.enlace) ? 'Ver respuestas' : /^llamadas/.test(t.enlace) ? 'Ver llamada' : 'Ver solicitud' }));
    var sugerido = (t.detalle || '').split('Mensaje sugerido:\n')[1];
    if (sugerido && !t.hecha) meta.push(el('button', { type: 'button', class: 'task-link', text: 'Copiar mensaje', title: sugerido, onclick: function () { navigator.clipboard.writeText(sugerido.trim()).then(function () { A.toast('Mensaje copiado. Pégalo en el chat del cliente.'); }); } }));
    var fila = el('div', { class: 'task' + (t.hecha ? ' done' : '') }, [
      el('label', { class: 'tick-box' }, [chk, el('span')]),
      el('div', { class: 'task-b' }, [
        el('button', { type: 'button', class: 'task-t', text: t.titulo, onclick: function () { A.editarTarea(t, alCambiar); } }),
        meta.length ? el('div', { class: 'task-m' }, meta) : null
      ])
    ]);
    return fila;
  };

  A.editarTarea = async function (t, alGuardar, base) {
    var nueva = !t;
    t = t || {};
    base = base || {};
    if (!A.puede('tareas') && nueva) return;
    var equipo = await A.equipo();
    var campos = [
      { k: 'titulo', label: 'Tarea', required: true, full: true, value: t.titulo, max: 200 },
      { k: 'fecha', label: 'Fecha límite', type: 'date', value: t.fecha || base.fecha },
      { k: 'asignada_a', label: 'Asignada a', type: 'select', value: t.asignada_a || base.asignada_a || A.yo().user_id, options: [['', 'Sin asignar']].concat(equipo.map(function (m) { return [m.user_id, m.nombre]; })) }
    ];
    if (A.puede('clientes') || A.puede('casos')) {
      var r = { data: await A.clientesBasicos(t.cliente_id || base.cliente_id) };
      campos.push({ k: 'cliente_id', label: 'Cliente (opcional)', type: 'select', full: true, value: t.cliente_id || base.cliente_id || '', options: [['', 'Ninguno']].concat((r.data || []).map(function (c) { return [c.id, A.nombreDe(c)]; })) });
    }
    campos.push({ k: 'detalle', label: 'Detalle', type: 'textarea', full: true, value: t.detalle, max: 2000 });
    var m = A.modal({
      titulo: nueva ? 'Nueva tarea' : 'Editar tarea', ok: nueva ? 'Crear tarea' : 'Guardar', campos: campos,
      guardar: async function (d, aviso) {
        if (!A.puede('tareas')) { delete d.asignada_a; delete d.cliente_id; }
        // Creada a mano: se queda con quien se eligió (el reparto automático no la cambia)
        var q = nueva ? sb.from('tareas').insert(Object.assign({ caso_id: base.caso_id || null, manual: true }, d)) : sb.from('tareas').update(d).eq('id', t.id);
        var res = await q;
        if (res.error) { A.msg(aviso, 'No se pudo guardar la tarea.'); return false; }
        A.toast(nueva ? 'Tarea creada.' : 'Tarea guardada.');
        A.contarTareas();
        if (alGuardar) alGuardar();
      },
      borrar: nueva || !A.puede('tareas') ? null : async function () {
        var res = await sb.from('tareas').delete().eq('id', t.id);
        if (res.error) { A.toast('No se pudo eliminar.', 'error'); return false; }
        A.contarTareas();
        if (alGuardar) alGuardar();
        var copia = Object.assign({}, t); delete copia.clientes;
        A.deshacible('Tarea eliminada', async function () {
          var r = await sb.from('tareas').insert(copia); if (r.error) throw r.error;
          A.contarTareas(); if (alGuardar) alGuardar();
        });
      },
      borrarTexto: 'Eliminar tarea'
    });
    // Tarea nueva: según lo que dice, se sugiere a quien le toca ese tipo (Equipo → Reparto de tareas)
    if (nueva && !base.asignada_a && m && m.inputs.asignada_a) {
      var tocado = false;
      m.inputs.asignada_a.addEventListener('change', function () { tocado = true; });
      A.repartoTareas().then(function (cfg) {
        if (!cfg || !cfg.activo) return;
        m.inputs.titulo.addEventListener('input', function () {
          if (tocado) return;
          var quien = (cfg.reglas || {})[A.tipoTarea(m.inputs.titulo.value, '')];
          if (quien && equipo.some(function (x) { return x.user_id === quien; })) m.inputs.asignada_a.value = quien;
        });
      });
    }
  };

  // Igual que tarea_tipo() de la base
  A.TIPOS_TAREA = [
    ['llamadas', 'Llamadas, citas y seguimientos', 'Llamar, agendar o reagendar citas, seguimientos de prospectos, responder chats, NPS y referidos'],
    ['cobros', 'Cobros y pagos', 'Cobrar facturas y cuotas, cobros en pausa, tarjetas rechazadas'],
    ['documentos', 'Formularios, documentos y contratos', 'Formularios incompletos, documentos por subir, firmas, monitor de crédito'],
    ['credito', 'Crédito (reportes y disputas)', 'Revisar reporte 3B, disputas, estrategia, graduados'],
    ['tramites', 'Trámites', 'Taxes, LLC, Franchise Tax, contabilidad, inmigración, notaría, licencias'],
    ['otro', 'Otras', 'Todo lo que no encaja en los tipos de arriba']
  ];
  A.tipoTarea = function (titulo, detalle) {
    var t = (titulo || '') + ' ' + String(detalle || '').slice(0, 300);
    if (/(llam|agend|cita|reagend|seguimiento|contactar|responder a|nps|no contest|prospecto|referid|escrib[ei]rle)/i.test(t)) return 'llamadas';
    if (/(cobr|factura|pago|cuota|abono|mensualidad|tarjeta rechaz|stripe)/i.test(t)) return 'cobros';
    if (/(formulario|documento|contrato|firma|subir|portal|smartcredit|identityiq|monitor)/i.test(t)) return 'documentos';
    if (/(reporte|disputa|estrategia|ronda|bur[oó]|graduad|cr[eé]dito|credit)/i.test(t)) return 'credito';
    if (/(tax|irs|llc|franchise|contabilidad|inmigra|notar|apostill|licencia|ein\b|osha|certificado)/i.test(t)) return 'tramites';
    return 'otro';
  };
  A.repartoTareas = function () {
    return A.recordar('tareas_reparto', function () { return sb.from('ajustes').select('valor').eq('clave', 'tareas_reparto').maybeSingle().then(function (r) { return (r.data && r.data.valor) || null; }); }, 60000);
  };

  /* ---------- Pendientes del equipo: por persona, por semana o en lista ---------- */
  var COLORES = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626'];
  var VISTAS = [['equipo', 'Por persona'], ['semana', 'Semana'], ['lista', 'Lista']];
  function leerVista() { try { return localStorage.getItem('ava_tar_vista'); } catch (_) { return null; } }
  function iniciales(n) { return String(n || '?').split(' ').filter(Boolean).slice(0, 2).map(function (x) { return x[0]; }).join('').toUpperCase(); }
  function isoDe(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function lunesDe(iso) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDe(d); }
  function masDias(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDe(d); }
  var tactil = function () { return matchMedia('(pointer: coarse)').matches; };
  var DIAS_C = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  A.vista('tareas', {
    permiso: null,
    render: async function (cont) {
      var equipo = await A.equipo();
      ui.eq = {}; ui.color = {};
      equipo.forEach(function (m, i) { ui.eq[m.user_id] = m.nombre; ui.color[m.user_id] = COLORES[i % COLORES.length]; });
      ui.equipo = equipo;
      if (!st.vista) st.vista = leerVista() || (A.puede('tareas') ? 'equipo' : 'lista');
      if (!st.semana) st.semana = lunesDe(A.hoyISO());
      cont.appendChild(A.cabecera('Organización', 'Pendientes', 'del equipo', [
        A.puede('tareas') ? el('button', { class: 'btn btn-dark btn-sm', onclick: function () { A.editarTarea(null, cargar); } }, [A.icon('i-plus'), el('span', { text: 'Nueva tarea' })]) : null
      ]));
      ui.tools = el('div', { class: 'tools tb-tools' });
      ui.list = el('div', { class: 'task-groups' });
      cont.appendChild(ui.tools);
      cont.appendChild(ui.list);
      cargar();
    }
  });

  function pintarTools() {
    ui.tools.innerHTML = '';
    var seg = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Cómo ver los pendientes' }, VISTAS.map(function (v) {
      return el('button', { type: 'button', role: 'tab', class: st.vista === v[0] ? 'on' : '', 'aria-selected': String(st.vista === v[0]), text: v[1], onclick: function () {
        st.vista = v[0]; try { localStorage.setItem('ava_tar_vista', v[0]); } catch (_) { /* */ } cargar();
      } });
    }));
    ui.tools.appendChild(seg);
    if (st.vista === 'lista') {
      var quien = el('select', { class: 'input', 'aria-label': 'De quién', onchange: function () { st.quien = this.value; cargar(); } },
        [el('option', { value: 'yo', text: 'Mis tareas' }), el('option', { value: '', text: 'Todo el equipo' })].concat(ui.equipo.map(function (m) { return el('option', { value: m.user_id, text: m.nombre }); })));
      quien.value = st.quien;
      if (!A.puede('tareas')) quien.disabled = true;
      var hechas = el('input', { type: 'checkbox', onchange: function () { st.hechas = this.checked; cargar(); } });
      hechas.checked = st.hechas;
      ui.tools.append(quien, el('label', { class: 'check', style: 'height:44px' }, [hechas, 'Mostrar completadas']));
    }
    if (st.vista === 'semana') {
      var fin = masDias(st.semana, 6);
      ui.tools.append(
        el('div', { class: 'tw-nav' }, [
          el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Semana anterior', onclick: function () { st.semana = masDias(st.semana, -7); cargar(); }, html: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2"/></svg>' }),
          el('b', { text: A.fecha(st.semana) + ' – ' + A.fecha(fin) }),
          el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Semana siguiente', onclick: function () { st.semana = masDias(st.semana, 7); cargar(); }, html: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2"/></svg>' }),
          el('button', { class: 'mini-btn', type: 'button', text: 'Hoy', onclick: function () { st.semana = lunesDe(A.hoyISO()); cargar(); } })
        ]));
      if (A.puede('tareas')) {
        ui.tools.appendChild(el('div', { class: 'tw-personas' }, [{ user_id: '', nombre: 'Todos' }].concat(ui.equipo).map(function (m) {
          var on = (st.persona || '') === m.user_id;
          var b = el('button', { type: 'button', class: 'tw-chip' + (on ? ' on' : ''), onclick: function () { st.persona = m.user_id; cargar(); } }, [
            m.user_id ? el('i', { style: 'background:' + ui.color[m.user_id] }) : null, el('span', { text: m.user_id ? m.nombre.split(' ')[0] : 'Todos' })]);
          return b;
        })));
      }
    }
  }

  function cargar() {
    pintarTools();
    if (st.vista === 'equipo') return cargarEquipo();
    if (st.vista === 'semana') return cargarSemana();
    return cargarLista();
  }

  // Tarjeta arrastrable (se puede pasar a otra persona o a otro día)
  function tarjeta(t, opc) {
    var hoy = A.hoyISO(), tarde = !t.hecha && t.fecha && t.fecha < hoy;
    var chk = el('input', { type: 'checkbox', 'aria-label': 'Marcar como hecha' });
    chk.checked = t.hecha;
    chk.addEventListener('click', function (e) { e.stopPropagation(); });
    chk.addEventListener('change', async function () {
      var u = await sb.from('tareas').update({ hecha: chk.checked, hecha_at: chk.checked ? new Date().toISOString() : null }).eq('id', t.id);
      if (u.error) { chk.checked = !chk.checked; A.toast('No se pudo actualizar.', 'error'); return; }
      A.contarTareas(); setTimeout(cargar, 300);
      if (chk.checked) A.deshacible('Tarea completada', async function () {
        var r = await sb.from('tareas').update({ hecha: false, hecha_at: null }).eq('id', t.id); if (r.error) throw r.error;
        A.contarTareas(); cargar();
      });
    });
    var meta = [];
    if (opc.fecha && t.fecha) meta.push(el('span', { class: 'tb-f' + (tarde ? ' tarde' : t.fecha === hoy ? ' hoy' : ''), text: t.fecha === hoy ? 'Hoy' : (tarde ? 'Venció ' : '') + A.fecha(t.fecha) }));
    if (opc.fecha && !t.fecha) meta.push(el('span', { class: 'tb-f', text: 'Sin fecha' }));
    if (t.clientes) meta.push(el('span', { class: 'tb-cli', text: A.nombreDe(t.clientes) }));
    if (opc.persona && t.asignada_a) meta.push(el('span', { class: 'tb-quien', title: ui.eq[t.asignada_a] || '', style: 'background:' + (ui.color[t.asignada_a] || '#888'), text: iniciales(ui.eq[t.asignada_a]) }));
    var card = el('div', { class: 'tb-card' + (t.hecha ? ' hecha' : '') + (tarde ? ' tarde' : ''), draggable: A.puede('tareas') ? 'true' : 'false', tabindex: '0', role: 'button',
      'aria-label': t.titulo, onclick: function () { A.editarTarea(t, cargar); }, onkeydown: function (e) { if (e.key === 'Enter') A.editarTarea(t, cargar); } }, [
      el('label', { class: 'tick-box', onclick: function (e) { e.stopPropagation(); } }, [chk, el('span')]),
      el('div', { class: 'tb-b' }, [el('div', { class: 'tb-t', text: t.titulo }), meta.length ? el('div', { class: 'tb-m' }, meta) : null])
    ]);
    if (opc.color && t.asignada_a) card.style.borderLeftColor = ui.color[t.asignada_a] || '';
    card.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('arrastrando'); });
    card.addEventListener('dragend', function () { card.classList.remove('arrastrando'); });
    return card;
  }
  // Zona donde se puede soltar una tarjeta
  function zona(nodo, cambios, aviso) {
    if (!A.puede('tareas')) return nodo;
    nodo.addEventListener('dragover', function (e) { e.preventDefault(); nodo.classList.add('sobre'); });
    nodo.addEventListener('dragleave', function (e) { if (!nodo.contains(e.relatedTarget)) nodo.classList.remove('sobre'); });
    nodo.addEventListener('drop', async function (e) {
      e.preventDefault(); nodo.classList.remove('sobre');
      var id = e.dataTransfer.getData('text/plain'); if (!id) return;
      var t = (ui.porId || {})[id], antes = {};
      Object.keys(cambios).forEach(function (k) { antes[k] = t ? t[k] : null; });
      if (t && Object.keys(cambios).every(function (k) { return (t[k] || null) === (cambios[k] || null); })) return;
      var u = await sb.from('tareas').update(cambios).eq('id', id);
      if (u.error) { A.toast('No se pudo mover la tarea.', 'error'); return; }
      A.contarTareas(); cargar();
      A.deshacible(aviso.replace(/\.$/, ''), async function () {
        var r = await sb.from('tareas').update(antes).eq('id', id); if (r.error) throw r.error;
        A.contarTareas(); cargar();
      });
    });
    return nodo;
  }

  async function traer(desde, hasta) {
    var q = sb.from('tareas').select('*, clientes(id,nombre,apellidos)').order('fecha', { nullsFirst: false }).order('created_at').limit(1500);
    q = desde ? q.or('hecha.eq.false,and(fecha.gte.' + desde + ',fecha.lte.' + hasta + ')') : q.eq('hecha', false);
    if (!A.puede('tareas')) q = q.eq('asignada_a', A.yo().user_id);
    var r = await q;
    if (r.error) { ui.list.innerHTML = ''; ui.list.appendChild(el('div', { class: 'empty', text: 'No se pudieron cargar los pendientes.' })); return null; }
    ui.porId = {}; (r.data || []).forEach(function (t) { ui.porId[t.id] = t; });
    return r.data || [];
  }

  async function cargarEquipo() {
    ui.list.innerHTML = ''; ui.list.appendChild(el('div', { class: 'empty', text: 'Cargando pendientes…' }));
    var L = await traer(); if (!L) return;
    var hoy = A.hoyISO();
    var personas = A.puede('tareas') ? ui.equipo.slice() : ui.equipo.filter(function (m) { return m.user_id === A.yo().user_id; });
    if (L.some(function (t) { return !t.asignada_a; })) personas.push({ user_id: null, nombre: 'Sin asignar' });
    var tablero = el('div', { class: 'tb-board' });
    personas.forEach(function (m) {
      var suyas = L.filter(function (t) { return (t.asignada_a || null) === m.user_id; });
      var venc = suyas.filter(function (t) { return t.fecha && t.fecha < hoy; }).length, deHoy = suyas.filter(function (t) { return t.fecha === hoy; }).length;
      var cuerpo = el('div', { class: 'tb-cuerpo' }, suyas.length ? suyas.map(function (t) { return tarjeta(t, { fecha: true }); }) : [el('div', { class: 'tb-vacio', text: 'Sin pendientes' })]);
      var col = el('section', { class: 'tb-col', 'aria-label': m.nombre }, [
        el('header', { class: 'tb-h' }, [
          el('span', { class: 'tb-av', style: 'background:' + (ui.color[m.user_id] || '#9a948a'), text: m.user_id ? iniciales(m.nombre) : '?' }),
          el('div', null, [el('b', { text: m.nombre }), el('small', { text: suyas.length + ' pendiente' + (suyas.length === 1 ? '' : 's') })]),
          el('div', { class: 'tb-badges' }, [venc ? el('span', { class: 'tb-badge rojo', title: 'Vencidas', text: venc }) : null, deHoy ? el('span', { class: 'tb-badge ambar', title: 'Para hoy', text: deHoy }) : null])
        ]),
        cuerpo,
        A.puede('tareas') && m.user_id ? el('button', { class: 'tb-add', type: 'button', onclick: function () { A.editarTarea(null, cargar, { asignada_a: m.user_id, fecha: hoy }); } }, [A.icon('i-plus', 'icon-sm'), el('span', { text: 'Agregar' })]) : null
      ]);
      zona(col, { asignada_a: m.user_id }, 'Tarea pasada a ' + m.nombre.split(' ')[0] + '.');
      tablero.appendChild(col);
    });
    ui.list.innerHTML = '';
    if (A.puede('tareas')) ui.list.appendChild(el('p', { class: 'muted tb-ayuda', text: tactil() ? 'Toca una tarea para editarla, cambiarle la fecha o pasarla a otra persona.' : 'Arrastra una tarea a otra persona para reasignarla. Toca una tarea para editarla.' }));
    ui.list.appendChild(tablero);
    A.contarTareas();
  }

  async function cargarSemana() {
    ui.list.innerHTML = ''; ui.list.appendChild(el('div', { class: 'empty', text: 'Cargando la semana…' }));
    var ini = st.semana, fin = masDias(ini, 6), hoy = A.hoyISO();
    var L = await traer(ini, fin); if (!L) return;
    if (st.persona) L = L.filter(function (t) { return t.asignada_a === st.persona; });
    var atrasadas = L.filter(function (t) { return !t.hecha && t.fecha && t.fecha < ini; });
    var sinFecha = L.filter(function (t) { return !t.hecha && !t.fecha; });
    ui.list.innerHTML = '';
    if (atrasadas.length || sinFecha.length) {
      var bandeja = el('div', { class: 'tw-bandeja' });
      if (atrasadas.length) bandeja.appendChild(el('details', { class: 'tw-grupo rojo', open: atrasadas.length <= 6 || null }, [el('summary', { text: 'Atrasadas de semanas anteriores · ' + atrasadas.length }),
        el('div', { class: 'tw-fila' }, atrasadas.map(function (t) { return tarjeta(t, { fecha: true, persona: true, color: true }); }))]));
      if (sinFecha.length) bandeja.appendChild(zona(el('details', { class: 'tw-grupo' }, [el('summary', { text: 'Sin fecha · ' + sinFecha.length }),
        el('div', { class: 'tw-fila' }, sinFecha.map(function (t) { return tarjeta(t, { persona: true, color: true }); }))]), { fecha: null }, 'Tarea sin fecha.'));
      ui.list.appendChild(bandeja);
    }
    var grid = el('div', { class: 'tw-grid' });
    for (var i = 0; i < 7; i++) {
      var dia = masDias(ini, i);
      var delDia = L.filter(function (t) { return t.fecha === dia; }).sort(function (a, b) { return (a.hecha ? 1 : 0) - (b.hecha ? 1 : 0); });
      var col = el('section', { class: 'tw-dia' + (dia === hoy ? ' hoy' : '') + (dia < hoy ? ' pasado' : ''), 'aria-label': DIAS_C[i] + ' ' + A.fecha(dia) }, [
        el('header', null, [el('span', { text: DIAS_C[i] }), el('b', { text: String(Number(dia.slice(8))) }), delDia.length ? el('small', { text: delDia.filter(function (t) { return !t.hecha; }).length + '' }) : null]),
        el('div', { class: 'tw-cuerpo' }, delDia.map(function (t) { return tarjeta(t, { persona: true, color: true }); })),
        A.puede('tareas') ? el('button', { class: 'tb-add', type: 'button', 'aria-label': 'Agregar tarea el ' + A.fecha(dia), onclick: (function (d) { return function () { A.editarTarea(null, cargar, { fecha: d, asignada_a: st.persona || A.yo().user_id }); }; })(dia) }, [A.icon('i-plus', 'icon-sm')]) : null
      ]);
      zona(col, { fecha: dia }, 'Tarea movida al ' + DIAS_C[i].toLowerCase() + ' ' + A.fecha(dia) + '.');
      grid.appendChild(col);
    }
    if (A.puede('tareas')) ui.list.appendChild(el('p', { class: 'muted tb-ayuda', text: (tactil() ? 'Toca una tarea para cambiarle la fecha.' : 'Arrastra una tarea a otro día para cambiarle la fecha.') + ' El color indica de quién es.' }));
    ui.list.appendChild(grid);
    A.contarTareas();
  }

  async function cargarLista() {
    ui.list.innerHTML = '';
    ui.list.appendChild(el('div', { class: 'empty', text: 'Cargando tareas…' }));
    var q = sb.from('tareas').select('*, clientes(id,nombre,apellidos)').order('fecha', { nullsFirst: false }).order('created_at').limit(1000);
    if (!st.hechas) q = q.eq('hecha', false);
    var quien = st.quien === 'yo' || !A.puede('tareas') ? A.yo().user_id : st.quien;
    if (quien) q = q.eq('asignada_a', quien);
    var r = await q;
    ui.list.innerHTML = '';
    if (r.error) { ui.list.appendChild(el('div', { class: 'empty', text: 'No se pudieron cargar las tareas.' })); return; }
    var hoy = A.hoyISO();
    var sem = new Date(); sem.setDate(sem.getDate() + 7);
    var semISO = sem.toISOString().slice(0, 10);
    var grupos = [
      ['Vencidas', function (t) { return !t.hecha && t.fecha && t.fecha < hoy; }],
      ['Hoy', function (t) { return !t.hecha && t.fecha === hoy; }],
      ['Próximos 7 días', function (t) { return !t.hecha && t.fecha > hoy && t.fecha <= semISO; }],
      ['Más adelante', function (t) { return !t.hecha && t.fecha > semISO; }],
      ['Sin fecha', function (t) { return !t.hecha && !t.fecha; }],
      ['Completadas', function (t) { return t.hecha; }]
    ];
    var total = 0;
    grupos.forEach(function (g) {
      var lista = (r.data || []).filter(g[1]);
      if (!lista.length) return;
      total += lista.length;
      var card = el('div', { class: 'card' + (g[0] === 'Vencidas' ? ' card-alert' : '') }, [el('h3', { class: 't', text: g[0] + ' · ' + lista.length })]);
      var box = el('div', { class: 'tasks' });
      lista.forEach(function (t) { box.appendChild(A.filaTarea(t, cargar, { cliente: true, equipo: st.quien !== 'yo' ? ui.eq : null })); });
      card.appendChild(box);
      ui.list.appendChild(card);
    });
    if (!total) ui.list.appendChild(el('div', { class: 'empty' }, [el('b', { text: 'Todo al día' }), 'No hay tareas pendientes. Crea una para no olvidar nada.']));
    A.contarTareas();
  }
})();
