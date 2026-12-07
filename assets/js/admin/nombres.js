/* Panel CRM — Ordenar nombres: chats y clientes sin nombre, con emojis («✨», «Juancho😎») o con un número por nombre.
   Para cada uno sugiere el mejor nombre (cliente ligado, agenda de contactos, lo que dijo en el chat o el mismo sin emojis)
   y deja guardarlo, abrir el chat o borrar el chat. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var EMOJI = /[\p{Extended_Pictographic}☀-➿️]/u;
  var NUMERO = /^[+\d\s().-]+$/;
  var NO_ES_NOMBRE = /(^|\s)(dios|jes[uú]s|cristo|amor|bendecid[ao]|bendiciones|familia)(\s|$)/i;

  function dig10(t) { var d = String(t || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d.slice(-10); }
  function bonito(t) { var d = dig10(t); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : (t || ''); }
  function nombreMalo(n) { n = String(n || '').trim(); return !n || EMOJI.test(n) || NUMERO.test(n); }
  // «Juancho😎» → «Juancho» · «🏛️BESTON» → «Beston» · «✨» → ''
  function sinEmojis(s) {
    var t = String(s || '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️⃣]/gu, '');
    t = t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/\s+/g, ' ').trim();
    if (t && (t === t.toUpperCase() || t === t.toLowerCase())) t = t.toLowerCase().replace(/(^|\s)\p{L}/gu, function (m) { return m.toUpperCase(); });
    return NO_ES_NOMBRE.test(t) ? '' : t;
  }
  function nombreCompleto(c) { return [c.nombre, c.apellidos].filter(Boolean).join(' ').trim(); }
  function deAgenda(n) { n = String(n || '').trim(); return n && !/^prospecto\b/i.test(n) && !nombreMalo(n) ? n : ''; }
  // «me llamo Ana», «mi nombre es José Pérez», «soy María»
  var DIJO = /(?:[Mm]e llamo|[Mm]i nombre es|[Ss]oy)\s+(?:la\s+|el\s+)?(?:se[ñn]ora?\s+|sra?\.?\s+)?(\p{Lu}[\p{Ll}]+(?:\s+\p{Lu}[\p{Ll}]+)?)/u;

  A.nombreMalo = nombreMalo;

  A.ordenarNombres = async function (alCambiar) {
    var cuerpo = el('div', { class: 'on-box' }, [el('div', { class: 'empty', text: 'Buscando nombres por ordenar…' })]);
    var m = A.modal({ titulo: 'Ordenar nombres', ok: 'Listo', campos: [], extra: cuerpo, guardar: function () { return true; } });
    var cambio = false;
    var observa = new MutationObserver(function () { if (!document.body.contains(cuerpo)) { observa.disconnect(); if (cambio && alCambiar) alCambiar(); } });
    observa.observe(document.body, { childList: true });

    var r = await Promise.all([
      sb.from('conversaciones').select('id,nombre,contacto,canal,cliente_id,ultimo_texto,ultimo_at,clientes(id,nombre,apellidos)').order('ultimo_at', { ascending: false }).limit(1000),
      sb.from('clientes').select('id,nombre,apellidos,telefono').limit(5000)
    ]);
    if (r[0].error || r[1].error) { cuerpo.innerHTML = ''; cuerpo.appendChild(el('div', { class: 'alert error', text: 'No se pudo cargar: ' + (r[0].error || r[1].error).message })); return; }
    var clientes = r[1].data || [];
    var cliPorTel = {};
    clientes.forEach(function (c) { var d = dig10(c.telefono); if (d.length === 10 && !nombreMalo(nombreCompleto(c))) cliPorTel[d] = c; });
    var convs = (r[0].data || []).filter(function (c) { return nombreMalo(c.nombre) || (c.clientes && nombreMalo(nombreCompleto(c.clientes))); });
    var malosCli = clientes.filter(function (c) { return nombreMalo(nombreCompleto(c)); });
    // Nombre que trae el chat de ese cliente (por si su WhatsApp sí dice cómo se llama)
    var convPorCli = {};
    (r[0].data || []).forEach(function (c) { if (c.cliente_id && !nombreMalo(c.nombre)) convPorCli[c.cliente_id] = c.nombre; });

    // Agenda de contactos por teléfono
    var tels = convs.map(function (c) { return dig10(c.contacto); }).concat(malosCli.map(function (c) { return dig10(c.telefono); })).filter(function (d) { return d.length === 10; });
    var agenda = {};
    if (tels.length) {
      var ra = await sb.from('contactos').select('nombre,tel_digitos').in('tel_digitos', tels.slice(0, 400));
      (ra.data || []).forEach(function (x) { if (deAgenda(x.nombre)) agenda[x.tel_digitos] = x.nombre.trim(); });
    }
    // Lo que dijeron en el chat («me llamo…») para los que no tienen otra pista
    var dijo = {};
    var sinPista = convs.filter(function (c) { return !c.cliente_id && !cliPorTel[dig10(c.contacto)] && !agenda[dig10(c.contacto)] && !sinEmojis(c.nombre); }).map(function (c) { return c.id; });
    if (sinPista.length) {
      var rm = await sb.from('mensajes_chat').select('conversacion_id,texto').in('conversacion_id', sinPista.slice(0, 100)).eq('direccion', 'entrante').order('created_at', { ascending: false }).limit(800);
      (rm.data || []).forEach(function (x) { var k = DIJO.exec(x.texto || ''); if (k && !dijo[x.conversacion_id] && !NO_ES_NOMBRE.test(k[1])) dijo[x.conversacion_id] = k[1]; });
    }

    var filas = [];
    convs.forEach(function (c) {
      var d = dig10(c.contacto), s = { nombre: '', de: '', ligar: null };
      if (c.clientes && !nombreMalo(nombreCompleto(c.clientes))) s = { nombre: nombreCompleto(c.clientes), de: 'Nombre del cliente ligado' };
      else if (cliPorTel[d]) s = { nombre: nombreCompleto(cliPorTel[d]), de: 'Es tu cliente (mismo teléfono): se liga al guardar', ligar: cliPorTel[d].id };
      else if (agenda[d]) s = { nombre: agenda[d], de: 'De tu agenda de contactos' };
      else if (dijo[c.id]) s = { nombre: dijo[c.id], de: 'Lo dijo en el chat · revísalo' };
      else if (sinEmojis(c.nombre)) s = { nombre: sinEmojis(c.nombre), de: 'El mismo nombre sin emojis' };
      // Chat ligado a un cliente que también tiene el nombre mal: se arregla desde la fila del cliente
      if (c.clientes && nombreMalo(nombreCompleto(c.clientes)) && !nombreMalo(c.nombre)) return;
      filas.push({ tipo: 'chat', obj: c, sug: s });
    });
    malosCli.forEach(function (c) {
      var d = dig10(c.telefono), s = { nombre: '', de: '' };
      if (agenda[d]) s = { nombre: agenda[d], de: 'De tu agenda de contactos' };
      else if (convPorCli[c.id] && sinEmojis(convPorCli[c.id])) s = { nombre: sinEmojis(convPorCli[c.id]), de: 'Como aparece en su WhatsApp' };
      filas.push({ tipo: 'cliente', obj: c, sug: s });
    });

    pintar();

    function pintar() {
      cuerpo.innerHTML = '';
      if (!filas.length) { cuerpo.appendChild(el('div', { class: 'alert ok' }, [A.icon('i-check', 'icon-sm'), 'Todo en orden: todos tus chats y clientes tienen un nombre claro.'])); return; }
      var conSug = filas.filter(function (f) { return f.sug.nombre; });
      cuerpo.appendChild(el('p', { class: 'muted on-intro', text: filas.length + ' por ordenar. Te sugiero un nombre cuando lo encuentro (cliente, agenda, lo que dijo en el chat o el mismo sin emojis). Corrígelo si hace falta y toca ✓. Los que no tienen pista: abre el chat y pregúntale su nombre.' }));
      if (conSug.length > 1) cuerpo.appendChild(el('button', { class: 'btn btn-dark btn-sm on-todas', type: 'button', onclick: guardarTodas }, [A.icon('i-check', 'icon-sm'), el('span', { text: 'Guardar las ' + conSug.length + ' sugerencias' })]));
      var lista = el('div', { class: 'on-list' });
      filas.forEach(function (f) { lista.appendChild(fila(f)); });
      cuerpo.appendChild(lista);
    }

    function fila(f) {
      var c = f.obj, chat = f.tipo === 'chat';
      var actual = chat ? (c.nombre || '') : nombreCompleto(c);
      var tel = chat ? (c.canal === 'whatsapp' || c.canal === 'sms' ? bonito(c.contacto) : 'Chat de ' + c.canal) : bonito(c.telefono);
      f.inp = el('input', { class: 'input sm', type: 'text', maxlength: 120, placeholder: 'Escribe su nombre', value: f.sug.nombre || '', 'aria-label': 'Nombre para ' + (actual || tel) });
      f.inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guardar(f); } });
      var nodo = el('div', { class: 'on-row' }, [
        el('div', { class: 'on-who' }, [
          el('span', { class: 'avatar', text: A.iniciales(sinEmojis(actual) || '?') || '?' }),
          el('div', null, [
            el('div', { class: 'on-n' }, [el('b', { text: actual || 'Sin nombre' }), el('span', { class: 'on-tipo', text: chat ? 'Chat' : 'Cliente' })]),
            el('div', { class: 'on-s', text: tel + (chat && c.ultimo_texto ? ' · «' + String(c.ultimo_texto).slice(0, 60) + '»' : '') })
          ])
        ]),
        el('div', { class: 'on-edit' }, [f.inp,
          el('button', { class: 'icon-btn sm on-ok', type: 'button', title: 'Guardar nombre', 'aria-label': 'Guardar nombre', onclick: function () { guardar(f); } }, [A.icon('i-check', 'icon-sm')]),
          chat ? el('a', { class: 'icon-btn sm', href: '#/bandeja/chats/' + c.id, title: 'Abrir el chat', 'aria-label': 'Abrir el chat', onclick: function () { m.cerrar(); } }, [A.icon('i-message', 'icon-sm')])
            : el('a', { class: 'icon-btn sm', href: '#/clientes/' + c.id, title: 'Ver cliente', 'aria-label': 'Ver cliente', onclick: function () { m.cerrar(); } }, [A.icon('i-users', 'icon-sm')]),
          chat ? el('button', { class: 'icon-btn sm danger', type: 'button', title: 'Borrar este chat', 'aria-label': 'Borrar este chat', onclick: function () { borrar(f); } }, [A.icon('i-trash', 'icon-sm')]) : null
        ]),
        f.sug.de ? el('div', { class: 'on-de', text: '💡 ' + f.sug.de }) : el('div', { class: 'on-de', text: 'Sin pista: abre el chat y pregúntale cómo se llama.' })
      ]);
      f.nodo = nodo;
      return nodo;
    }

    function cambiosDe(f, nombre) {
      if (f.tipo === 'chat') {
        var d = { nombre: nombre };
        if (f.sug.ligar && nombre === f.sug.nombre) d.cliente_id = f.sug.ligar;
        return d;
      }
      var p = nombre.split(' ');
      return { nombre: p[0], apellidos: p.slice(1).join(' ') || f.obj.apellidos || null };
    }
    async function aplicar(f, nombre) {
      var tabla = f.tipo === 'chat' ? 'conversaciones' : 'clientes';
      var res = await sb.from(tabla).update(cambiosDe(f, nombre)).eq('id', f.obj.id);
      if (res.error) throw res.error;
    }
    function antes(f) {
      return f.tipo === 'chat' ? { nombre: f.obj.nombre, cliente_id: f.obj.cliente_id } : { nombre: f.obj.nombre, apellidos: f.obj.apellidos };
    }
    function quitar(f) { filas = filas.filter(function (x) { return x !== f; }); cambio = true; }

    async function guardar(f) {
      var nombre = f.inp.value.replace(/\s+/g, ' ').trim();
      if (!nombre) { A.toast('Escribe un nombre primero.', 'error'); f.inp.focus(); return; }
      if (EMOJI.test(nombre)) { A.toast('Quita los emojis del nombre.', 'error'); return; }
      try { await aplicar(f, nombre); } catch (e) { A.toast('No se pudo guardar: ' + e.message, 'error'); return; }
      var prev = antes(f), tabla = f.tipo === 'chat' ? 'conversaciones' : 'clientes';
      quitar(f); pintar();
      A.deshacible('Guardado: ' + nombre, async function () {
        var res = await sb.from(tabla).update(prev).eq('id', f.obj.id);
        if (res.error) throw res.error;
        filas.push(f); pintar();
      });
    }

    async function guardarTodas() {
      var listas = filas.filter(function (f) { return f.inp.value.trim() && !EMOJI.test(f.inp.value); });
      if (!confirm('Se guardan ' + listas.length + ' nombres tal como están escritos. ¿Seguir?')) return;
      var hechas = [];
      for (var i = 0; i < listas.length; i++) {
        try { await aplicar(listas[i], listas[i].inp.value.replace(/\s+/g, ' ').trim()); hechas.push({ f: listas[i], prev: antes(listas[i]) }); quitar(listas[i]); } catch (_) { /* sigue */ }
      }
      pintar();
      A.deshacible(hechas.length + ' nombres guardados', async function () {
        for (var j = 0; j < hechas.length; j++) {
          await sb.from(hechas[j].f.tipo === 'chat' ? 'conversaciones' : 'clientes').update(hechas[j].prev).eq('id', hechas[j].f.obj.id);
          filas.push(hechas[j].f);
        }
        pintar();
      }, { segundos: 10 });
    }

    async function borrar(f) {
      var c = f.obj;
      if (c.cliente_id) { A.toast('Este chat es de un cliente: mejor ponle nombre en vez de borrarlo.', 'error'); return; }
      if (!confirm('¿Borrar el chat de ' + (c.nombre || bonito(c.contacto)) + '?\n\nSe borran del CRM la conversación y todos sus mensajes (en el celular no se borra nada). Si vuelve a escribir, aparece como chat nuevo. No se puede deshacer.')) return;
      var res = await sb.from('conversaciones').delete().eq('id', c.id);
      if (res.error) { A.toast('No se pudo borrar: ' + res.error.message, 'error'); return; }
      quitar(f); pintar();
      A.toast('Chat borrado.');
    }
  };
})();
