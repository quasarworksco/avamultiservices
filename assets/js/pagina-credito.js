/* AVA Multiservices — Página de crédito del cliente (análisis inicial o resultados de la ronda) con enlace privado */
(function () {
  'use strict';
  var API = 'https://szmkcwtkorsndvmxywai.supabase.co/rest/v1/rpc/';
  var KEY = 'sb_publishable_Ri5Pcd0a9dphA8W5qJ2YvQ_veqm7I26';
  var $ = function (id) { return document.getElementById(id); };
  var qs = new URLSearchParams(location.search);
  var token = qs.get('t') || '';
  var BUROS = [['transunion', 'TransUnion', '#7a8a2a'], ['experian', 'Experian', '#2e78a6'], ['equifax', 'Equifax', '#9a5b23']];
  var B = {}; BUROS.forEach(function (b) { B[b[0]] = b; });
  var NIVELES = [[300, 579, 'Muy bajo', '#c8553d'], [580, 669, 'Regular', '#e0a03a'], [670, 739, 'Bueno', '#a9b84a'], [740, 799, 'Muy bueno', '#7fb069'], [800, 850, 'Excelente', '#2f8f5b']];
  function nivel(p) { return NIVELES.filter(function (n) { return p >= n[0] && p <= n[1]; })[0] || null; }
  var dinero = function (n) { return Number(n || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }); };
  var fecha = function (v) { return v ? new Date(String(v).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-US', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
  var fechaC = function (v) { return v ? new Date(String(v).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-US', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };

  function rpc(nombre, cuerpo) {
    return fetch(API + nombre, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }).then(function (r) { return r.json(); });
  }
  function n(tag, cls, texto, hijos) {
    var e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto;
    (hijos || []).forEach(function (h) { if (h) e.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); }); return e;
  }
  function chips(bs) {
    return n('span', 'pc-b', null, (bs || []).filter(function (b) { return B[b]; }).map(function (b) { var s = n('span', null, B[b][1]); s.style.setProperty('--c', B[b][2]); return s; }));
  }
  function titulo(doc, t, sub) { doc.appendChild(n('h2', null, t)); if (sub) doc.appendChild(n('p', 'pc-sub', sub)); }
  function noValido() { $('cargando').textContent = 'Esta página no existe, fue anulada o el enlace está incompleto. Escríbenos a AVA Multiservices.'; }
  if (!/^[0-9a-f-]{36}$/i.test(token)) { noValido(); return; }

  // Puntaje con su barra (300 a 850) y lo que significa
  function tarjetaPuntaje(b, actual, antes) {
    var div = n('div', 'pc-p'), nv = actual ? nivel(actual) : null;
    div.appendChild(n('small', null, b[1]));
    if (antes && actual) div.appendChild(n('div', 'pc-ant', null, ['Antes ', n('s', null, String(antes))]));
    div.appendChild(n('b', null, actual ? String(actual) : '—'));
    if (antes && actual && actual !== antes) { var d = actual - antes; div.appendChild(n('span', 'pc-sube' + (d < 0 ? ' baja' : ''), (d > 0 ? '+' : '') + d + ' pts')); }
    if (actual) {
      var barra = n('div', 'pc-barra'), i = n('i'); i.style.left = Math.max(0, Math.min(100, (actual - 300) / 550 * 100)) + '%'; barra.appendChild(i); div.appendChild(barra);
      if (nv) { var s = n('span', 'pc-nivel', nv[2]); s.style.color = nv[3]; div.appendChild(s); }
    }
    return div;
  }
  function leyenda() {
    return n('div', 'pc-niveles', null, NIVELES.map(function (x) { var s = n('span', null, x[2] + ' ' + x[0] + '–' + x[1]); s.style.setProperty('--c', x[3]); return s; }));
  }
  function significado(p) {
    var vals = BUROS.map(function (b) { return Number(p[b[0]]) || 0; }).filter(Boolean);
    if (!vals.length) return '';
    var prom = Math.round(vals.reduce(function (a, x) { return a + x; }, 0) / vals.length), nv = nivel(prom);
    var txt = {
      'Muy bajo': 'Hoy es difícil que te aprueben un préstamo o una tarjeta, y si te aprueban es con intereses muy altos. La buena noticia: es donde más rápido se notan los cambios cuando limpiamos el reporte.',
      'Regular': 'Hoy te aprueban con condiciones limitadas e intereses altos. Con un reporte limpio puedes pasar a «Bueno», donde ya consigues casa, carro y tarjetas con mejores tasas.',
      'Bueno': 'Ya calificas para muchos créditos. Si limpiamos lo negativo, puedes llegar a «Muy bueno» y pagar menos intereses en todo.',
      'Muy bueno': 'Tienes un crédito fuerte. Cuidando los detalles que quedan puedes llegar a «Excelente» y conseguir las mejores tasas.',
      'Excelente': 'Tu crédito está en el nivel más alto. Ahora el objetivo es mantenerlo.'
    }[nv ? nv[2] : ''];
    return 'Tu promedio es ' + prom + ' (' + (nv ? nv[2] : '') + '). ' + (txt || '');
  }
  function lista(items, fmt, cls) { return n('div', 'pc-items', null, items.map(function (x) { var f = fmt(x); return n('div', 'pc-i' + (cls ? ' ' + cls : ''), null, [n('span', null, null, [f[0], f[1] ? n('small', null, f[1]) : null]), f[2]]); })); }
  // Listas largas: se ven las primeras y un botón muestra el resto
  function plegable(nodo, max) {
    var hijos = Array.prototype.slice.call(nodo.children);
    if (hijos.length <= max) return nodo;
    hijos.slice(max).forEach(function (h) { h.hidden = true; });
    var wrap = n('div', null, null, [nodo]);
    var b = n('button', 'btn btn-ghost btn-sm pc-mas', 'Ver las ' + hijos.length); b.type = 'button';
    b.onclick = function () { hijos.forEach(function (h) { h.hidden = false; }); b.remove(); };
    wrap.appendChild(b); return wrap;
  }

  rpc('ver_pagina_credito', { p_token: token }).then(function (q) {
    if (!q || !q.datos) { noValido(); return; }
    if (!qs.get('equipo')) rpc('pagina_credito_vista', { p_token: token }).catch(function () { /* sin conexión */ });
    var d = q.datos, doc = $('doc'), ronda = q.tipo === 'ronda';
    document.title = (ronda ? 'Resultados de tu ronda' : 'Tu análisis de crédito') + ' · AVA Multiservices';
    $('marca').innerHTML = ronda ? 'Resultados<br>de tu ronda' : 'Análisis<br>de crédito';
    var logo = document.createElement('img'); logo.src = '../assets/img/logo.svg'; logo.alt = 'AVA Multiservices';
    doc.appendChild(n('div', 'pc-top', null, [logo, n('div', 'pc-n', null, [n('span', 'pc-k', ronda ? 'Ronda ' + (q.ronda || '') : 'Análisis de crédito'), n('b', null, q.cliente), n('span', null, fecha(q.fecha))])]));
    if (d.mensaje) doc.appendChild(n('p', 'pc-hola', d.mensaje));
    if (ronda) pintarRonda(doc, d, q); else pintarAnalisis(doc, d);
    var tel = String(q.telefono || '').replace(/\D/g, ''); if (tel.length === 10) tel = '1' + tel;
    if (tel) { $('pregunta').href = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(ronda ? 'Hola, ya vi los resultados de mi ronda.' : 'Hola, ya vi mi análisis de crédito y tengo una pregunta.'); $('pregunta').hidden = false; }
    $('cargando').hidden = true; doc.hidden = false; $('acciones').hidden = false;
    // Vista del equipo (enlace «Ver» del CRM): botón para editar esta página. El cliente nunca lo ve.
    if (qs.get('equipo')) {
      var ed = n('a', 'pc-editar', '✏️ Editar esta página');
      ed.href = '../admin/#/paginas-credito/editar/' + encodeURIComponent(token);
      var bar = n('div', 'pc-equipo', null, [n('span', null, 'Vista del equipo: el cliente no ve esta barra.'), ed]);
      document.body.insertBefore(bar, document.body.firstChild);
    }
  }).catch(noValido);

  /* ---------- Análisis inicial ---------- */
  // Tabla por buró: la fila que no coincide entre burós queda marcada; las palabras mal escritas, resaltadas
  function comparar(filas, buros) {
    var bs = BUROS.filter(function (b) { return !buros || buros.indexOf(b[0]) !== -1; });
    var tb = n('table', 'pc-comp');
    tb.appendChild(n('tr', null, null, [n('th', null, '')].concat(bs.map(function (b) { var th = n('th', null, b[1]); th.style.setProperty('--c', b[2]); return th; }))));
    (filas || []).forEach(function (f) {
      tb.appendChild(n('tr', f.difiere ? 'dif' : null, null, [n('td', 'et', f.etiqueta)].concat(bs.map(function (b) {
        var v = (f.valores || {})[b[0]], td = n('td');
        if (v == null) { td.textContent = 'No aparece'; td.className = 'no'; return td; }
        if (!v) { td.textContent = '—'; td.className = 'no'; return td; }
        var malas = f.resaltar || [];
        v = String(v).replace(/,(?=\S)/g, ',\u200b');
        if (!malas.length) { td.textContent = v; return td; }
        String(v).split(/(\s+|,)/).forEach(function (w) {
          var k = w.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');
          td.appendChild(k && malas.indexOf(k) !== -1 ? n('mark', null, w) : document.createTextNode(w));
        });
        return td;
      }))));
    });
    return n('div', 'pc-comp-wrap', null, [tb]);
  }
  function parrafo(doc, t) { if (t) doc.appendChild(n('p', 'pc-txt', t)); }

  // Análisis con el formato del análisis que manda AVA: elementos a trabajar y el detalle por cuenta
  function pintarAnalisis2(doc, d) {
    var p = d.puntajes || {};
    titulo(doc, 'Tus puntajes hoy', d.fecha_reporte ? 'Según tu reporte de los 3 burós del ' + fecha(d.fecha_reporte) + '.' : null);
    doc.appendChild(n('div', 'pc-pts', null, BUROS.map(function (b) { return tarjetaPuntaje(b, p[b[0]]); })));
    doc.appendChild(leyenda());
    var sig = significado(p); if (sig) doc.appendChild(n('p', 'pc-sub', sig)).style.marginTop = '12px';

    if ((d.elementos || []).length) {
      titulo(doc, 'Elementos a trabajar');
      doc.appendChild(n('ul', 'pc-elem', null, d.elementos.map(function (e) { return n('li', null, null, [n('b', null, e.titulo + ': '), e.texto]); })));
    }
    var per = d.personal || {};
    if (per.texto || (per.tabla || []).length) {
      titulo(doc, 'Información personal');
      parrafo(doc, per.texto);
      if ((per.tabla || []).length) doc.appendChild(comparar(per.tabla));
    }
    if ((d.detalle || []).length) {
      titulo(doc, 'Cuentas negativas', 'Así reporta cada buró tus cuentas negativas. Lo marcado no coincide entre burós y es lo que usamos para disputarlas.');
      d.detalle.forEach(function (c) {
        var caja = n('section', 'pc-cta', null, [
          n('div', 'pc-cta-t', null, [n('h3', null, c.titulo + (c.tipo ? ' (' + c.tipo + ')' : '')), n('span', 'pc-cta-m', null, [c.balance ? n('b', null, dinero(c.balance)) : null, chips(c.buros)])])
        ]);
        parrafo(caja, c.texto);
        if ((c.tabla || []).length) caja.appendChild(comparar(c.tabla, c.buros.length > 1 ? null : c.buros));
        doc.appendChild(caja);
      });
    }
    var ci = d.consultas_info || {};
    if (ci.texto || (d.consultas || []).length) {
      titulo(doc, 'Inquiries (consultas)');
      parrafo(doc, ci.texto);
      if ((d.consultas || []).length) doc.appendChild(plegable(lista(d.consultas, function (x) { return [x.empresa, [fecha(x.fecha), x.cuenta ? 'Es de tu cuenta ' + x.cuenta : ''].filter(Boolean).join(' · '), chips([x.buro])]; }), 8));
    }
    var li = d.lineas || {};
    if (li.texto) {
      titulo(doc, 'Cuentas y líneas de crédito');
      parrafo(doc, li.texto);
      if ((li.positivas || []).length) doc.appendChild(lista(li.positivas, function (x) { return [x.cuenta, x.tipo ? x.tipo.charAt(0).toUpperCase() + x.tipo.slice(1) : '', chips(x.buros)]; }, 'ok'));
    }
    if ((d.plan || []).length) {
      titulo(doc, 'Tu plan de trabajo', 'Así vamos a trabajar tu crédito, paso a paso.');
      doc.appendChild(n('ol', 'pc-plan', null, d.plan.map(function (s) { return n('li', null, null, [n('b', null, s.titulo), s.texto ? n('span', null, s.texto) : null]); })));
    }
  }

  function pintarAnalisis(doc, d) {
    if (d.formato === 2) { pintarAnalisis2(doc, d); return; }
    var p = d.puntajes || {}, t = d.totales || {};
    titulo(doc, 'Tus puntajes hoy', d.fecha_reporte ? 'Según tu reporte de los 3 burós del ' + fecha(d.fecha_reporte) + '.' : null);
    doc.appendChild(n('div', 'pc-pts', null, BUROS.map(function (b) { return tarjetaPuntaje(b, p[b[0]]); })));
    doc.appendChild(leyenda());
    var sig = significado(p); if (sig) doc.appendChild(n('p', 'pc-sub', sig)).style.marginTop = '12px';

    titulo(doc, 'Lo que encontramos', 'Esto es lo que hoy le resta puntos a tu crédito.');
    doc.appendChild(n('div', 'pc-num', null, [
      n('div', null, null, [n('b', null, String(t.negativas || 0)), n('span', null, 'cuentas negativas')]),
      t.balance ? n('div', null, null, [n('b', null, dinero(t.balance)), n('span', null, 'en balances negativos')]) : null,
      n('div', null, null, [n('b', null, String(t.consultas || 0)), n('span', null, 'consultas (inquiries)')]),
      n('div', null, null, [n('b', null, String(t.errores || 0)), n('span', null, 'errores de nombre y dirección')])
    ]));

    if ((d.negativas || []).length) {
      titulo(doc, 'Cuentas negativas', 'Son las cuentas que más pesan en tu puntaje. Las vamos a trabajar con cada buró.');
      var tb = n('table', 'pc-tabla');
      tb.appendChild(n('tr', null, null, [n('th', null, 'Cuenta'), n('th', 'ocultar', 'Acreedor original'), n('th', 'der', 'Balance'), n('th', null, 'Burós')]));
      d.negativas.forEach(function (c) {
        tb.appendChild(n('tr', null, null, [n('td', null, null, [c.cuenta, n('small', null, [c.tipo, c.acreedor_original ? 'Original: ' + c.acreedor_original : ''].filter(Boolean).join(' · '))]),
          n('td', 'ocultar', c.acreedor_original || '—'), n('td', 'der', c.balance ? dinero(c.balance) : '—'), n('td', null, null, [chips(c.buros)])]));
      });
      doc.appendChild(tb);
    }
    if ((d.consultas || []).length) {
      titulo(doc, 'Consultas (inquiries)', 'Cada vez que una empresa revisa tu crédito queda una consulta que baja tu puntaje.');
      doc.appendChild(plegable(lista(d.consultas, function (x) { return [x.empresa, fecha(x.fecha), chips([x.buro])]; }), 8));
    }
    var e = d.errores || {};
    if ((e.nombres || []).length || (e.direcciones || []).length) {
      titulo(doc, 'Errores en tu nombre y dirección', 'Los burós no tienen tus datos iguales. Los corregimos para que tu reporte quede limpio y las disputas avancen más rápido.');
      if (e.nombre_correcto) doc.appendChild(n('p', 'pc-sub', null, ['Tu nombre correcto: ', n('b', null, e.nombre_correcto)]));
      var errs = (e.nombres || []).map(function (x) { return { t: x.valor, s: 'Nombre', b: x.buros }; }).concat((e.direcciones || []).map(function (x) { return { t: x.valor, s: 'Dirección', b: x.buros }; }));
      doc.appendChild(plegable(lista(errs, function (x) { return [x.t, x.s, chips(x.b)]; }), 8));
    }
    var pos = d.positivo || {};
    if (pos.cuentas_al_dia || pos.anios || pos.utilizacion != null) {
      titulo(doc, 'Lo positivo de tu reporte', 'Esto ya suma a tu favor y lo vamos a cuidar.');
      doc.appendChild(n('div', 'pc-pos', null, [
        pos.cuentas_al_dia ? n('div', null, null, [n('b', null, String(pos.cuentas_al_dia)), n('span', null, pos.cuentas_al_dia === 1 ? 'cuenta sin negativos' : 'cuentas sin negativos')]) : null,
        pos.abiertas ? n('div', null, null, [n('b', null, String(pos.abiertas)), n('span', null, pos.abiertas === 1 ? 'cuenta abierta al día' : 'cuentas abiertas al día')]) : null,
        pos.anios ? n('div', null, null, [n('b', null, pos.anios + (pos.anios === 1 ? ' año' : ' años')), n('span', null, 'de historial de crédito')]) : null,
        pos.utilizacion != null ? n('div', null, null, [n('b', null, pos.utilizacion + '%'), n('span', null, pos.utilizacion <= 30 ? 'de uso de tus tarjetas: muy bien' : 'de uso de tus tarjetas: bajarlo a 30% suma puntos')]) : null
      ]));
    }
    if ((d.plan || []).length) {
      titulo(doc, 'Tu plan de trabajo', 'Así vamos a trabajar tu crédito, paso a paso.');
      doc.appendChild(n('ol', 'pc-plan', null, d.plan.map(function (s) { return n('li', null, null, [n('b', null, s.titulo), s.texto ? n('span', null, s.texto) : null]); })));
    }
  }

  /* ---------- Resultados de la ronda ---------- */
  function pintarRonda(doc, d, q) {
    var a = (d.antes || {}).puntajes || {}, p = (d.despues || {}).puntajes || {}, num = d.numeros || {};
    titulo(doc, 'Tus puntajes', d.fecha_antes ? 'Del ' + fecha(d.fecha_antes) + ' al ' + fecha(d.fecha_despues) + '.' : (d.fecha_despues ? 'Reporte del ' + fecha(d.fecha_despues) + '.' : null));
    doc.appendChild(n('div', 'pc-pts', null, BUROS.map(function (b) { return tarjetaPuntaje(b, p[b[0]], a[b[0]]); })));
    doc.appendChild(leyenda());

    titulo(doc, 'Tu ronda en números');
    var cajas = [n('div', null, null, [n('b', null, String(num.eliminados || 0)), n('span', null, num.eliminados === 1 ? 'registro eliminado' : 'registros eliminados')])];
    if (num.puntos != null && num.puntos > 0) cajas.push(n('div', null, null, [n('b', null, '+' + num.puntos), n('span', null, 'puntos en total')]));
    if (num.deuda_eliminada) cajas.push(n('div', null, null, [n('b', null, dinero(num.deuda_eliminada)), n('span', null, 'de deuda negativa eliminada')]));
    cajas.push(n('div', 'claro', null, [n('b', null, (num.negativas_antes != null ? num.negativas_antes + ' → ' : '') + num.negativas_despues), n('span', null, 'cuentas negativas en los 3 burós')]));
    cajas.push(n('div', 'claro', null, [n('b', null, (num.consultas_antes != null ? num.consultas_antes + ' → ' : '') + num.consultas_despues), n('span', null, 'consultas')]));
    doc.appendChild(n('div', 'pc-num', null, cajas));

    if (d.inicio && d.inicio.puntajes) {
      var sube = BUROS.map(function (b) { var x = Number(d.inicio.puntajes[b[0]]), y = Number(p[b[0]]); return x && y ? y - x : null; }).filter(function (x) { return x != null; });
      var tot = sube.reduce(function (s, x) { return s + x; }, 0);
      if (sube.length && tot > 0) doc.appendChild(n('p', 'pc-sub', null, ['Desde que empezamos' + (d.inicio.fecha ? ' (' + fecha(d.inicio.fecha) + ')' : '') + ' tus puntajes subieron ', n('b', null, '+' + tot + ' puntos'), ' en total y pasaste de ' + d.inicio.negativas + ' a ' + num.negativas_despues + ' cuentas negativas en los 3 burós.'])).style.marginTop = '12px';
    }

    var elim = d.eliminadas || [], corr = d.corregidas || [], qe = d.consultas_eliminadas || [], pc = d.personal_corregido || [];
    if (elim.length || corr.length) {
      titulo(doc, 'Cuentas eliminadas', 'Estas cuentas negativas ya no aparecen en tu reporte.');
      doc.appendChild(plegable(lista(elim.concat(corr.map(function (c) { return Object.assign({ al_dia: true }, c); })), function (x) { return [x.cuenta, x.al_dia ? 'Ya se reporta sin negativos' : (x.balance ? dinero(x.balance) + ' menos en negativos' : ''), chips(x.buros)]; }, 'ok'), 10));
    }
    if (qe.length) {
      titulo(doc, 'Consultas eliminadas');
      doc.appendChild(plegable(lista(qe, function (x) { return [x.empresa, fecha(x.fecha), chips([x.buro])]; }, 'ok'), 10));
    }
    if (pc.length) {
      titulo(doc, 'Datos personales corregidos');
      doc.appendChild(plegable(lista(pc, function (x) { return [x.valor, '', chips(x.buros)]; }, 'ok'), 8));
    }
    if (!elim.length && !corr.length && !qe.length && !pc.length) doc.appendChild(n('p', 'pc-sub', 'Los burós siguen revisando tus disputas. En la siguiente ronda insistimos con más fuerza.'));
    var pend = d.pendientes || [];
    titulo(doc, 'Lo que sigue');
    if (d.siguiente) doc.appendChild(n('div', 'pc-sig', null, [n('span', 'pc-k', 'Siguiente ronda'), d.siguiente]));
    if (pend.length) {
      doc.appendChild(n('p', 'pc-sub', 'Cuentas que seguimos trabajando:')).style.marginTop = '14px';
      doc.appendChild(plegable(lista(pend, function (x) { return [x.cuenta, '', chips(x.buros)]; }), 6));
    } else if (!d.siguiente) doc.appendChild(n('div', 'pc-vacio', 'Tu reporte ya no muestra cuentas negativas.'));
    var ep = d.errores_pendientes || {}, errs = (ep.nombres || []).map(function (x) { return { t: x.valor, s: 'Nombre', b: x.buros }; }).concat((ep.direcciones || []).map(function (x) { return { t: x.valor, s: 'Dirección', b: x.buros }; }));
    if (errs.length) {
      doc.appendChild(n('p', 'pc-sub', null, ['Errores de nombre y dirección que vamos a corregir' + (ep.nombre_correcto ? ' (tu nombre correcto: ' : ''), ep.nombre_correcto ? n('b', null, ep.nombre_correcto) : null, ep.nombre_correcto ? ')' : '', ':'])).style.marginTop = '14px';
      doc.appendChild(plegable(lista(errs, function (x) { return [x.t, x.s, chips(x.b)]; }), 6));
    }
    if (d.estrategia) pintarEstrategia(doc, d.estrategia);
  }

  /* ---------- Estrategia de tradelines ---------- */
  function pasos(lista) { return n('ol', 'pc-pasos', null, (lista || []).map(function (x) { return n('li', null, x); })); }
  function boton(href, texto) {
    if (!/^https?:\/\//i.test(href || '')) return null;
    var a = n('a', 'btn btn-primary pc-cta', null, [n('span', 'btn-label', texto)]); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a;
  }
  function enlace(href, texto) {
    if (!/^https?:\/\//i.test(href || '')) return null;
    return n('div', 'pc-enlace', null, [n('span', 'pc-k', 'Enlace oficial de registro'), boton(href, texto), n('small', null, href)]);
  }
  function ul(cls, xs) { return n('ul', cls, null, (xs || []).filter(Boolean).map(function (x) { return n('li', null, x); })); }
  function pilar(num, t, sub) { return n('div', 'pc-pilar', null, [n('span', 'pc-num1', String(num)), n('div', null, null, [n('h2', null, t), sub ? n('p', 'pc-sub', sub) : null])]); }
  function ventajas(xs) { return n('div', 'pc-vent', null, xs.map(function (x) { return n('div', null, null, [n('b', null, x[0]), n('span', null, x[1])]); })); }
  function pintarEstrategia(doc, e) {
    var pn = String(e.nombre || '').split(/\s+/)[0] || '';
    var sep = n('div', 'pc-sep', null, [n('span', 'pc-k', 'Estrategia de tradelines'), n('h2', null, 'Estrategia personalizada' + (e.nombre ? ' para ' + e.nombre : '')), (e.intro || (e.v ? '' : e.situacion)) ? n('p', null, e.intro || e.situacion) : null]);
    doc.appendChild(sep);
    // Situación crediticia actual
    if (e.v) {
      titulo(doc, 'Situación crediticia actual', (e.cuentas || []).length ? 'Diagnóstico de lo que queda en disputa y plan de reconstrucción' : 'Diagnóstico de su perfil y plan de reconstrucción');
      var caja = n('div', 'pc-sit');
      (e.cuentas || []).forEach(function (c) {
        caja.appendChild(n('div', 'pc-alerta', null, [
          n('div', 'pc-alerta-t', null, [n('b', null, c.cuenta), n('span', 'pc-badge', 'En disputa')]),
          n('div', 'pc-datos', null, [n('div', null, null, [n('small', null, 'Estado'), c.estado]), n('div', null, null, [n('small', null, 'Acción'), 'En disputa']),
            c.balance ? n('div', null, null, [n('small', null, 'Balance'), dinero(c.balance)]) : null, (c.buros || []).length ? n('div', null, null, [n('small', null, 'Burós'), chips(c.buros)]) : null])
        ]));
      });
      caja.appendChild(n('div', 'pc-datos pc-datos2', null, [n('div', null, null, [n('small', null, 'Cuentas activas'), e.activas || '']), n('div', null, null, [n('small', null, 'Pronóstico'), e.pronostico || ''])]));
      if (e.situacion) caja.appendChild(n('p', 'pc-tx', e.situacion));
      doc.appendChild(caja);
      if (e.oportunidad) doc.appendChild(n('div', 'pc-caja pc-op', null, [n('b', null, 'Oportunidad de reconstrucción'), n('p', null, e.oportunidad)]));
    }
    if ((e.orden || []).length) {
      titulo(doc, 'Orden recomendado', 'Hágalo en este orden para que cada paso sume.');
      doc.appendChild(n('div', 'pc-linea', null, e.orden.filter(function (o) { return o.que || o.texto; }).map(function (o) {
        return n('div', 'pc-linea-i', null, [n('span', 'pc-cuando', o.cuando || ''), n('div', null, null, [n('b', null, o.que || ''), o.texto ? n('p', null, o.texto) : null])]);
      })));
    }
    // 1 · Usuario Autorizado
    doc.appendChild(pilar(1, 'Usuario Autorizado', 'Tradeline de usuario autorizado para heredar antigüedad y límite positivo'));
    if (e.au_texto) doc.appendChild(n('p', 'pc-tx', e.au_texto));
    if ((e.au_requisitos || []).length) doc.appendChild(n('div', 'pc-req', null, [n('span', 'pc-k', 'Requisitos clave del tradeline'), ul('pc-check', e.au_requisitos)]));
    if (e.au_beneficio) doc.appendChild(n('div', 'pc-verde', null, [n('span', 'pc-k', 'Beneficio directo' + (pn ? ' para ' + pn : '')), n('p', null, e.au_beneficio)]));
    if (e.au_link) doc.appendChild(n('div', 'pc-caja', null, [n('b', null, '¿Dónde adquirir un tradeline de Usuario Autorizado?'), n('p', null, 'Si no cuenta con un familiar o conocido que cumpla con estos requisitos, puede adquirir un tradeline de usuario autorizado de forma segura en:'), boton(e.au_link, 'Ver tradelines disponibles')]));
    // 2 · CreditStrong
    doc.appendChild(pilar(2, 'CreditStrong · Plan Installment', 'Préstamo de construcción de crédito a plazos (Credit Builder Loan)'));
    if (e.cs_porque) doc.appendChild(n('div', 'pc-caja', null, [n('b', null, '¿Por qué el Plan Installment' + (pn ? ' para ' + pn : '') + '?'), n('p', null, e.cs_porque)]));
    if (e.v) doc.appendChild(ventajas([['Préstamo Installment', 'Reporta un crédito a plazos con pagos fijos mensuales'], ['Reporta a los 3 burós', 'Equifax, Experian y TransUnion reciben cada mes su pago puntual'], ['Sin consulta dura', 'No requiere puntaje previo ni genera hard pull']]));
    if ((e.creditstrong_pasos || []).length) { doc.appendChild(n('h3', 'pc-h3', 'Paso a paso para activar CreditStrong')); doc.appendChild(enlace(e.creditstrong_link, 'Abrir CreditStrong Installment')); doc.appendChild(pasos(e.creditstrong_pasos)); }
    else if (e.creditstrong_link) doc.appendChild(enlace(e.creditstrong_link, 'Abrir CreditStrong Installment'));
    if (e.cs_nota) doc.appendChild(n('p', 'pc-nota', e.cs_nota));
    // 3 · Experian Boost
    doc.appendChild(pilar(3, 'Experian Boost', 'Sume sus pagos de servicios, telecom y streaming a su reporte de Experian'));
    if (e.boost_texto) doc.appendChild(n('p', 'pc-tx', e.boost_texto));
    if (e.v) { doc.appendChild(n('h3', 'pc-h3', '¿Por qué Experian Boost' + (pn ? ' para ' + pn : '') + '?')); doc.appendChild(ventajas([['Impulso instantáneo', 'Puede subir su puntaje FICO® de Experian en minutos al conectar su banco'], ['100% gratuito', 'Sin costo, sin suscripción y sin consulta dura'], ['Aprovecha lo que ya paga', 'Convierte sus pagos de servicios y streaming en historial positivo']])); }
    if ((e.boost_pasos || []).length) { doc.appendChild(n('h3', 'pc-h3', 'Paso a paso para activar Experian Boost')); doc.appendChild(enlace(e.boost_link, 'Activar Experian Boost')); doc.appendChild(pasos(e.boost_pasos)); }
    if (e.boost_nota) doc.appendChild(n('p', 'pc-nota', null, [n('b', null, 'Importante: '), e.boost_nota]));
    // La tarjeta que ya tiene
    if (e.tarjeta) { titulo(doc, 'Cómo manejar su tarjeta actual'); doc.appendChild(n('p', 'pc-tx pc-caja', e.tarjeta)); }
    var recs = e.recomendaciones || e.si || [];
    if (recs.length) doc.appendChild(n('div', 'pc-recs', null, [n('span', 'pc-k', 'Recomendaciones cruciales' + (e.nombre ? ' para ' + e.nombre : '')), n('p', null, 'Pautas para blindar el proceso de reconstrucción crediticia:'), ul('pc-check', recs)]));
    if ((e.no || []).length) doc.appendChild(n('div', 'pc-nobox', null, [n('b', null, 'Lo que NO debes hacer durante este proceso'), n('ul', null, null, e.no.map(function (x) { return n('li', null, x); }))]));
    if (e.resumen) {
      titulo(doc, 'Resumen estratégico' + (pn ? ' para ' + e.nombre : ''));
      doc.appendChild(n('blockquote', 'pc-quote', '“' + e.resumen.replace(/^["“]|["”]$/g, '') + '”'));
      if (e.cierre) doc.appendChild(n('p', 'pc-tx', e.cierre));
    }
  }
})();
