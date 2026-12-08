/* Panel CRM — Equipo: usuarios, permisos, invitaciones y registro de actividad (solo administradora) */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var ENTIDAD = { clientes: 'la ficha de', casos: 'el caso', solicitudes: 'la solicitud de', admins: 'al usuario', admin_emails: '', facturas: 'la factura', pagos: 'el pago' };
  var POR_DEFECTO = A.ROLES.completa.p;

  var ui = {};

  A.vista('equipo', {
    permiso: 'equipo',
    render: function (cont) {
      ui.members = el('div', { class: 'members' });
      ui.act = el('div', { class: 'timeline' });
      cont.appendChild(A.cabecera('Ajustes', 'Equipo', 'y permisos', [
        el('button', { class: 'btn btn-dark btn-sm', onclick: invitar }, [A.icon('i-user-plus'), el('span', { text: 'Invitar usuario' })])
      ]));
      cont.appendChild(ui.members);
      ui.reparto = el('div', { class: 'card rp-card', style: 'margin-top:20px' });
      cont.appendChild(ui.reparto);
      cont.appendChild(el('div', { class: 'card', style: 'margin-top:20px' }, [el('h3', { class: 't', text: 'Actividad reciente' }), ui.act]));
      reparto();
      cargar();
    }
  });

  /* ---------- Reparto automático de tareas ----------
     Cada tipo de tarea automática (bot, pipelines, cobros, seguimientos…) va a la persona elegida.
     Las tareas que alguien crea a mano se quedan con quien eligió. */
  async function reparto() {
    var box = ui.reparto;
    box.innerHTML = '';
    var res = await Promise.all([A.equipo(), sb.from('ajustes').select('valor').eq('clave', 'tareas_reparto').maybeSingle(),
      sb.from('tareas').select('tipo,asignada_a').eq('hecha', false).or('manual.is.null,manual.eq.false').limit(5000)]);
    var equipo = res[0], cfg = (res[1].data && res[1].data.valor) || { activo: false, reglas: {} };
    cfg.reglas = cfg.reglas || {};
    var pend = res[2].data || [];
    var nombres = {}; equipo.forEach(function (m) { nombres[m.user_id] = m.nombre; });
    async function guardar(msg) {
      var r = await sb.from('ajustes').upsert({ clave: 'tareas_reparto', valor: cfg }, { onConflict: 'clave' });
      if (r.error) { A.toast('No se pudo guardar el reparto.', 'error'); return false; }
      A.olvidar('tareas_reparto');
      if (msg) A.toast(msg, 'ok');
      pintarAplicar();
      return true;
    }
    var act = interruptor(!!cfg.activo, false, async function (inp) {
      cfg.activo = inp.checked;
      await guardar(inp.checked ? 'Reparto automático encendido.' : 'Reparto automático apagado: cada tarea queda con quien la genera.');
      filas.classList.toggle('off', !cfg.activo);
    });
    box.appendChild(el('div', { class: 'rp-head' }, [
      el('div', null, [el('h3', { class: 't', text: 'Reparto automático de tareas' }),
        el('p', { class: 'muted', text: 'Las tareas que crea el sistema (seguimientos, chats por responder, cobros, formularios…) se asignan solas según su tipo. Las que alguien crea a mano se quedan con quien eligió (al escribir una tarea nueva, el CRM te sugiere a quién le toca).' })]),
      el('label', { class: 'rp-sw' }, [act, el('span', { text: 'Activo' })])
    ]));
    var filas = el('div', { class: 'rp-filas' + (cfg.activo ? '' : ' off') });
    A.TIPOS_TAREA.forEach(function (t) {
      var n = pend.filter(function (x) { return x.tipo === t[0]; }).length;
      var sel = el('select', { class: 'input sm', 'aria-label': 'Quién recibe: ' + t[1] }, [el('option', { value: '', text: 'Sin regla (quien la genera)' })]
        .concat(equipo.map(function (m) { return el('option', { value: m.user_id, text: m.nombre }); })));
      sel.value = cfg.reglas[t[0]] || '';
      sel.addEventListener('change', async function () {
        if (sel.value) cfg.reglas[t[0]] = sel.value; else delete cfg.reglas[t[0]];
        await guardar(t[1] + ' → ' + (sel.value ? nombres[sel.value] : 'sin regla') + '.');
      });
      filas.appendChild(el('div', { class: 'rp-fila' }, [
        el('div', null, [el('b', { text: t[1] }), el('div', { class: 'muted', text: t[2] + (n ? ' · ' + n + ' pendiente' + (n === 1 ? '' : 's') : '') })]),
        sel
      ]));
    });
    box.appendChild(filas);
    var aplicar = el('div', { class: 'rp-aplicar' });
    box.appendChild(aplicar);
    function pintarAplicar() {
      aplicar.innerHTML = '';
      if (!cfg.activo) return;
      var mover = pend.filter(function (x) { var q = cfg.reglas[x.tipo]; return q && x.asignada_a !== q; }).length;
      if (!mover) return;
      aplicar.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Aplicar también a ' + mover + ' tarea' + (mover === 1 ? '' : 's') + ' pendiente' + (mover === 1 ? '' : 's'), onclick: async function () {
        var r = await sb.rpc('tareas_repartir_pendientes');
        if (r.error) { A.toast('No se pudo aplicar.', 'error'); return; }
        A.toast(r.data + ' tarea' + (r.data === 1 ? '' : 's') + ' reasignada' + (r.data === 1 ? '' : 's') + '.', 'ok');
        if (A.contarTareas) A.contarTareas();
        reparto();
      } }));
    }
    pintarAplicar();
  }

  async function cargar() {
    ui.members.innerHTML = '';
    ui.members.appendChild(el('div', { class: 'empty', text: 'Cargando equipo…' }));
    var res = await Promise.all([
      sb.from('admins').select('user_id,email,nombre,rol,permisos,activo,acceso_hasta,created_at').order('created_at'),
      sb.from('admin_emails').select('email,nombre,rol,permisos,created_at'),
      sb.from('actividad').select('*').order('created_at', { ascending: false }).limit(40)
    ]);
    ui.members.innerHTML = '';
    if (res[0].error) { ui.members.appendChild(el('div', { class: 'empty', text: 'No se pudo cargar el equipo.' })); return; }
    var miembros = (res[0].data || []).filter(function (m) { return m.email !== 'prueba-panel@avamultiservices.com'; });
    var correos = miembros.map(function (m) { return m.email; });
    var pendientes = (res[1].data || []).filter(function (i) { return correos.indexOf(i.email) === -1; });
    miembros.forEach(function (m) { ui.members.appendChild(tarjeta(m)); });
    pendientes.forEach(function (i) { ui.members.appendChild(pendiente(i)); });
    if (miembros.length + pendientes.length < 2) {
      ui.members.appendChild(el('div', { class: 'member', style: 'text-align:center;border-style:dashed' }, [
        el('div', { class: 'muted', text: 'Invita a tu compañera para que trabaje contigo en el panel. Tú decides qué puede ver y hacer.' }),
        el('button', { class: 'btn btn-ghost btn-sm', style: 'margin-top:12px', onclick: invitar }, [A.icon('i-user-plus'), el('span', { text: 'Invitar usuario' })])
      ]));
    }
    actividad(res[2].data || []);
  }

  function interruptor(checked, disabled, onchange) {
    var inp = el('input', { type: 'checkbox', disabled: disabled });
    inp.checked = checked;
    if (onchange) inp.addEventListener('change', function () { onchange(inp); });
    return el('span', { class: 'switch' }, [inp, el('span')]);
  }

  function tarjeta(m) {
    var esAdmin = m.rol === 'admin';
    var yo = m.user_id === A.yo().user_id;
    var perms = el('div', { class: 'perms' });
    A.PERMISOS.forEach(function (p) {
      var on = esAdmin || (m.permisos || []).indexOf(p[0]) !== -1;
      perms.appendChild(el('label', { class: 'perm' }, [
        el('span', null, [p[1], el('small', { text: p[2] })]),
        interruptor(on, esAdmin || !m.activo, async function (inp) {
          var nuevos = (m.permisos || []).filter(function (x) { return x !== p[0]; });
          if (inp.checked) nuevos.push(p[0]);
          var r = await sb.from('admins').update({ permisos: nuevos }).eq('user_id', m.user_id);
          if (r.error) { inp.checked = !inp.checked; A.toast('No se pudo cambiar el permiso.', 'error'); return; }
          m.permisos = nuevos;
          await sb.from('admin_emails').update({ permisos: nuevos }).eq('email', m.email);
          A.toast((inp.checked ? 'Permiso activado: ' : 'Permiso desactivado: ') + p[1]);
        })
      ]));
    });
    var activo = el('label', { class: 'perm', style: 'padding:8px 12px' }, [
      el('span', { text: m.activo ? 'Acceso activo' : 'Acceso desactivado' }),
      interruptor(m.activo, yo || esAdmin, async function (inp) {
        if (!inp.checked && !confirm('¿Quitar el acceso a ' + (m.nombre || m.email) + '? No podrá entrar al panel hasta que lo actives de nuevo.')) { inp.checked = true; return; }
        var r = await sb.from('admins').update({ activo: inp.checked }).eq('user_id', m.user_id);
        if (r.error) { inp.checked = !inp.checked; A.toast('No se pudo cambiar el acceso.', 'error'); return; }
        A.limpiarEquipo();
        A.toast(inp.checked ? 'Acceso activado.' : 'Acceso desactivado.');
        cargar();
      })
    ]);
    return el('div', { class: 'member' }, [
      el('div', { class: 'member-h' }, [
        el('span', { class: 'avatar', text: A.iniciales(m.nombre || m.email) }),
        el('div', { class: 'info' }, [el('b', { text: (m.nombre || m.email) + (yo ? ' (tú)' : '') }), el('div', { text: m.email })]),
        el('span', { class: 'pill ' + (m.activo ? 'completado' : 'inactivo'), text: esAdmin ? 'Administradora' : (m.activo ? 'Equipo' : 'Sin acceso') }),
        esAdmin ? null : activo
      ]),
      esAdmin ? el('div', { class: 'muted', style: 'margin-top:12px', text: 'Acceso total: ve y gestiona todo el panel, el equipo y la actividad.' }) : extras(m),
      esAdmin ? null : perms,
      claves(m, yo),
      esAdmin || yo ? null : el('div', { class: 'member-borrar' }, [el('button', { class: 'link-btn danger', type: 'button', text: 'Eliminar del equipo', onclick: function () { eliminar(m); } })])
    ]);
  }

  /* Eliminar a alguien del equipo: lo que tenía a cargo (pendientes, casos, chats, oportunidades) pasa a otra persona.
     Su historial (pagos que registró, documentos, notas) se queda en el CRM. */
  async function eliminar(m) {
    var nombre = m.nombre || m.email;
    var equipo = (await A.equipo()).filter(function (x) { return x.user_id !== m.user_id; });
    var r = await sb.from('tareas').select('id', { count: 'exact', head: true }).eq('asignada_a', m.user_id).eq('hecha', false);
    var c = await sb.from('casos').select('id', { count: 'exact', head: true }).eq('responsable', m.user_id).eq('estado', 'activo');
    var resumen = [r.count ? r.count + ' pendiente' + (r.count === 1 ? '' : 's') : '', c.count ? c.count + ' caso' + (c.count === 1 ? '' : 's') + ' activo' + (c.count === 1 ? '' : 's') : ''].filter(Boolean).join(' y ');
    A.modal({
      titulo: 'Eliminar a ' + nombre, ok: 'Eliminar del equipo',
      campos: [{ k: 'pasar_a', label: 'Pasar lo que tenía a cargo a', type: 'select', full: true, value: A.yo().user_id,
        options: equipo.map(function (x) { return [x.user_id, x.nombre]; }).concat([['', 'Nadie (queda sin asignar)']]) }],
      extra: el('div', { class: 'muted', style: 'font-size:13px;line-height:1.5;margin-top:4px' }, [
        el('p', { text: (resumen ? nombre.split(' ')[0] + ' tiene ' + resumen + '. ' : '') + 'Sus pendientes, casos activos, chats y oportunidades pasan a la persona que elijas.' }),
        el('p', { style: 'margin-top:8px', text: 'Su cuenta se borra y ya no podrá entrar. Lo que registró (pagos, documentos, notas) se queda en el CRM. Esto no se puede deshacer; si solo quieres quitarle el acceso por un tiempo, usa «Acceso desactivado».' })
      ]),
      guardar: async function (d, aviso) {
        if (!confirm('¿Eliminar definitivamente a ' + nombre + ' del equipo?')) return false;
        var res = await sb.functions.invoke('invitar', { body: { accion: 'eliminar', user_id: m.user_id, pasar_a: d.pasar_a || null } });
        if (res.error) { var e = {}; try { e = await res.error.context.json(); } catch (_) { /* */ } A.msg(aviso, e.error || 'No se pudo eliminar.'); return false; }
        A.limpiarEquipo();
        A.toast(nombre + ' ya no es parte del equipo.' + (res.data && res.data.tareas ? ' ' + res.data.tareas + ' pendientes reasignados.' : ''));
        cargar();
      }
    });
  }

  /* Contraseña: nadie puede verla (se guarda cifrada), pero sí cambiarla o mandar un enlace para que la persona cree una nueva */
  function claves(m, yo) {
    var nombre = m.nombre || m.email;
    if (yo) return el('div', { class: 'member-clave' }, [A.icon('i-lock', 'icon-sm'), el('span', { class: 'muted', text: 'Tu contraseña' }),
      el('button', { class: 'mini-btn', type: 'button', text: 'Cambiar mi contraseña', onclick: function () { document.querySelector('[data-mi-clave]').click(); } })]);
    return el('div', { class: 'member-clave' }, [A.icon('i-lock', 'icon-sm'), el('span', { class: 'muted', text: 'Contraseña' }),
      el('button', { class: 'mini-btn', type: 'button', text: 'Enviar enlace para cambiarla', onclick: async function () {
        if (!confirm('¿Enviar a ' + m.email + ' un correo para que cree una contraseña nueva?')) return;
        this.disabled = true;
        var r = await sb.auth.resetPasswordForEmail(m.email, { redirectTo: 'https://avamultiservices.com/admin/' });
        this.disabled = false;
        A.toast(r.error ? 'No se pudo enviar. Intenta en unos minutos.' : 'Listo: le llegó un correo a ' + m.email + ' para crear su contraseña nueva.', r.error ? 'error' : '');
      } }),
      el('button', { class: 'mini-btn', type: 'button', text: 'Ponerle una contraseña nueva', onclick: function () {
        A.ventanaClave('Contraseña nueva para ' + nombre, 'Escribe la contraseña nueva y pásasela a ' + nombre + ' en persona o por WhatsApp. Su contraseña anterior deja de funcionar. Queda registrado en la actividad.', async function (v, aviso) {
          var r = await sb.functions.invoke('invitar', { body: { accion: 'clave', user_id: m.user_id, clave: v } });
          if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } A.msg(aviso, e.error || 'No se pudo cambiar la contraseña.'); return false; }
          A.toast('Contraseña cambiada. Ya puede entrar con la nueva.');
        }, true);
      } })]);
  }

  /* Rol rápido y fecha de fin del acceso */
  function extras(m) {
    var rol = el('select', { class: 'input sm', 'aria-label': 'Aplicar rol' }, [el('option', { value: '', text: 'Aplicar un rol…' })].concat(Object.keys(A.ROLES).filter(function (k) { return k !== 'personal'; }).map(function (k) { return el('option', { value: k, text: A.ROLES[k].n }); })));
    rol.addEventListener('change', async function () {
      if (!rol.value) return;
      var p = A.ROLES[rol.value].p;
      var r = await sb.from('admins').update({ permisos: p }).eq('user_id', m.user_id);
      if (r.error) { A.toast('No se pudo aplicar.', 'error'); return; }
      await sb.from('admin_emails').update({ permisos: p }).eq('email', m.email);
      A.toast('Rol aplicado: ' + A.ROLES[rol.value].n); cargar();
    });
    var hasta = el('input', { class: 'input sm', type: 'date', value: m.acceso_hasta || '', 'aria-label': 'Acceso hasta' });
    hasta.addEventListener('change', async function () {
      var r = await sb.from('admins').update({ acceso_hasta: hasta.value || null }).eq('user_id', m.user_id);
      A.toast(r.error ? 'No se pudo guardar.' : (hasta.value ? 'Su acceso termina el ' + A.fecha(hasta.value) + '.' : 'Acceso sin fecha de fin.'), r.error ? 'error' : '');
    });
    var vencido = m.acceso_hasta && m.acceso_hasta < A.hoyISO();
    return el('div', { class: 'member-x' }, [
      el('label', { class: 'field' }, [el('span', { class: 'field-legend', text: 'Rol rápido' }), rol]),
      el('label', { class: 'field' }, [el('span', { class: 'field-legend', text: 'Acceso hasta (opcional)' }), hasta]),
      vencido ? el('div', { class: 'alert warn' }, [A.icon('i-alert', 'icon-sm'), 'Su acceso venció el ' + A.fecha(m.acceso_hasta) + '.']) : null
    ]);
  }

  function pendiente(i) {
    return el('div', { class: 'member' }, [
      el('div', { class: 'member-h' }, [
        el('span', { class: 'avatar', text: A.iniciales(i.nombre || i.email) }),
        el('div', { class: 'info' }, [el('b', { text: i.nombre || i.email }), el('div', { text: i.email + ' · invitada ' + A.hace(i.created_at) })]),
        el('span', { class: 'pill pendiente', text: 'Invitación pendiente' }),
        el('button', { class: 'mini-btn', type: 'button', text: 'Reenviar', onclick: async function () { await enviar(i.email); } }),
        el('button', { class: 'mini-btn danger', type: 'button', text: 'Cancelar', onclick: async function () {
          if (!confirm('¿Cancelar la invitación de ' + i.email + '?')) return;
          var r = await sb.from('admin_emails').delete().eq('email', i.email);
          if (r.error) { A.toast('No se pudo cancelar.', 'error'); return; }
          A.toast('Invitación cancelada.'); cargar();
        } })
      ]),
      el('div', { class: 'chips', style: 'margin-top:12px' }, (i.permisos || []).map(function (k) {
        var p = A.PERMISOS.filter(function (x) { return x[0] === k; })[0];
        return el('span', { class: 'chip-s', text: p ? p[1] : k });
      }))
    ]);
  }

  async function enviar(email) {
    var r = await sb.functions.invoke('invitar', { body: { email: email } });
    if (r.error) { A.toast('No se pudo enviar la invitación. Inténtalo de nuevo.', 'error'); return false; }
    if (r.data && r.data.estado === 'enlace') { enlaceInvitacion(email, r.data.enlace); return true; }
    A.toast(r.data && r.data.estado === 'existente' ? 'Esa cuenta ya existía: ya tiene acceso con su contraseña.' : 'Invitación enviada a ' + email + '.');
    return true;
  }

  // El correo no salió: se muestra el enlace de invitación para enviarlo a mano
  function enlaceInvitacion(email, enlace) {
    var texto = 'Hola, te invito al panel de AVA Multiservices. Entra con este enlace para crear tu contraseña: ' + enlace;
    var caja = el('textarea', { class: 'input', readonly: true, rows: 3, style: 'font-size:12px', text: enlace });
    var m = A.modal({
      titulo: 'Envíale este enlace', ok: 'Listo', campos: [],
      extra: el('div', null, [
        el('div', { class: 'alert warn', style: 'margin-bottom:12px' }, [A.icon('i-alert', 'icon-sm'), 'El correo de invitación no se pudo enviar, pero la invitación quedó lista. Envíale este enlace a ' + email + ' para que cree su contraseña. Sirve una sola vez; si vence, toca «Reenviar» para sacar uno nuevo.']),
        caja,
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px' }, [
          el('a', { class: 'btn btn-dark btn-sm', href: 'https://wa.me/?text=' + encodeURIComponent(texto), target: '_blank', rel: 'noopener' }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: 'Enviar por WhatsApp' })]),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Copiar enlace', onclick: function () { navigator.clipboard.writeText(enlace).then(function () { A.toast('Enlace copiado.'); }, function () { caja.select(); }); } })
        ])
      ]),
      guardar: function () { return true; }
    });
    return m;
  }

  function invitar() {
    var checks = el('div', { class: 'check-grid' });
    A.PERMISOS.forEach(function (p) {
      var inp = el('input', { type: 'checkbox', value: p[0] });
      inp.checked = POR_DEFECTO.indexOf(p[0]) !== -1;
      checks.appendChild(el('label', { class: 'check' }, [inp, el('span', null, [p[1], el('small', { class: 'muted', style: 'display:block;font-size:11.5px', text: p[2] })])]));
    });
    A.modal({
      titulo: 'Invitar usuario', ok: 'Enviar invitación',
      campos: [
        { k: 'nombre', label: 'Nombre', required: true, max: 120 },
        { k: 'email', label: 'Correo', type: 'email', required: true },
        { k: 'rol', label: 'Rol', type: 'select', value: 'completa', options: Object.keys(A.ROLES).map(function (k) { return [k, A.ROLES[k].n]; }) },
        { k: 'acceso_hasta', label: 'Acceso hasta (opcional)', type: 'date' }
      ],
      extra: el('div', { class: 'field', style: 'margin-top:16px' }, [
        el('div', { class: 'field-legend', text: 'Qué puede ver y hacer' }), checks,
        el('p', { class: 'muted', style: 'margin-top:10px', text: 'Le llegará un correo para crear su contraseña. Puedes cambiar estos permisos cuando quieras.' })
      ]),
      guardar: async function (d, aviso) {
        var email = d.email.toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { A.msg(aviso, 'Revisa el correo.'); return false; }
        var permisos = Array.prototype.map.call(checks.querySelectorAll('input:checked'), function (c) { return c.value; });
        var r = await sb.from('admin_emails').upsert({ email: email, nombre: d.nombre, rol: 'miembro', permisos: permisos, acceso_hasta: d.acceso_hasta || null });
        if (r.error) { A.msg(aviso, 'No se pudo registrar la invitación.'); return false; }
        var ok = await enviar(email);
        A.limpiarEquipo();
        cargar();
        return ok ? true : false;
      }
    });
    var sel = document.getElementById('m-rol');
    function aplicar() { var p = A.ROLES[sel.value].p; if (sel.value === 'personal') return; checks.querySelectorAll('input').forEach(function (i) { i.checked = p.indexOf(i.value) !== -1; }); }
    sel.addEventListener('change', aplicar); aplicar();
  }

  function actividad(filas) {
    ui.act.innerHTML = '';
    if (!filas.length) { ui.act.appendChild(el('div', { class: 'muted', text: 'Aquí verás quién creó, editó o eliminó cada cosa.' })); return; }
    filas.forEach(function (a) {
      var que = a.entidad === 'admin_emails' ? 'a ' + (a.resumen || '') : (ENTIDAD[a.entidad] || a.entidad) + ' ' + (a.entidad === 'casos' ? A.resumenCaso(a.resumen) : (a.resumen || ''));
      if (a.accion === 'vio datos sensibles de') que = a.resumen || '';
      ui.act.appendChild(el('div', { class: 'tl-i' }, [el('div', null, [el('b', { text: a.usuario || 'Alguien' }), ' ' + a.accion + ' ' + que, el('span', { text: A.hace(a.created_at) })])]));
    });
  }
})();
