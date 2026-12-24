/* Panel CRM — Generador de páginas de crédito para el cliente.
   Se suben los PDF del cliente (reporte 3B de SmartCredit, resultados de la ronda de Credit Repair Cloud y el
   análisis anterior) y se arma una página con el diseño de AVA y su enlace privado para mandarla por WhatsApp.
   Todo queda en el historial del caso: cada reporte, cada documento y cada página que se le envió. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var BUROS = ['transunion', 'experian', 'equifax'];
  var BN = { transunion: 'TransUnion', experian: 'Experian', equifax: 'Equifax' };
  var SITIO = /avamultiservices\.com$/.test(location.hostname) ? location.origin : 'https://avamultiservices.com';
  var TIPO = { analisis: 'Análisis inicial', ronda: 'Actualización de la ronda' };
  function urlPagina(p) { return SITIO + '/credito/?t=' + p.token; }
  function burosTxt(bs) { return (bs || []).map(function (b) { return BN[b] || b; }).join(', '); }
  function rondaDelCaso(k) { var m = String(k.etapa || '').match(/Ronda\s+(\d+)/i); return m ? Number(m[1]) : 1; }

  /* ---------- Sección en el caso de crédito: historial de páginas y reportes ---------- */
  A.seccionPaginasCredito = async function (k, recargar) {
    var res = await Promise.all([
      sb.from('paginas_credito').select('id,token,tipo,ronda,estado,created_at,vistas,vista_at').eq('cliente_id', k.cliente_id).order('created_at', { ascending: false }).limit(20),
      sb.from('reportes_credito').select('id,created_at,fecha_reporte,puntajes,cuentas,consultas').eq('caso_id', k.id).order('fecha_reporte', { ascending: true, nullsFirst: true }).order('created_at')
    ]);
    var paginas = (res[0].data || []).filter(function (p) { return p.estado === 'activa'; }), reportes = res[1].data || [];
    var caja = el('div', { class: 'cot-box pc-box' }, [el('div', { class: 'cot-h' }, [el('div', null, [el('b', { text: 'Páginas para el cliente' }),
      el('div', { class: 'muted', text: 'Sube sus PDF y el CRM arma su página (análisis inicial o resultados de la ronda) con el diseño de AVA. Solo le mandas el enlace por WhatsApp.' })]),
      el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { generador(k, reportes, recargar); } }, [A.icon('i-upload', 'icon-sm'), el('span', { text: 'Generar página' })])])]);
    paginas.forEach(function (p) {
      caja.appendChild(el('div', { class: 'cot-i' }, [
        el('div', null, [el('b', { text: (p.tipo === 'ronda' ? 'Resultados de la ronda ' + (p.ronda || '') : 'Análisis inicial') + ' · ' + A.fecha(p.created_at.slice(0, 10)) }),
          el('div', { class: 'cot-vista' + (p.vistas ? ' si' : '') }, [A.icon('i-eye', 'icon-sm'), el('span', { text: p.vistas ? 'La abrió ' + (p.vistas === 1 ? '1 vez' : p.vistas + ' veces') + ' · primera vez ' + A.hace(p.vista_at) : 'Aún no la abre' })])]),
        el('div', { class: 'disp-act' }, [
          el('a', { class: 'mini-btn', href: urlPagina(p) + '&equipo=1', target: '_blank', rel: 'noopener', text: 'Ver' }),
          el('button', { class: 'btn btn-dark btn-sm', type: 'button', 'aria-label': 'Editar página', onclick: async function () {
            var x = await sb.from('paginas_credito').select('id,token,tipo,ronda,datos,brief').eq('id', p.id).single();
            if (x.error) { A.toast('No se pudo abrir.', 'error'); return; }
            generador(k, reportes, recargar, x.data);
          } }, [A.icon('i-edit', 'icon-sm'), el('span', { text: 'Editar página' })]),
          el('button', { class: 'mini-btn', type: 'button', text: 'Enviar', onclick: function () { enviar(k, p); } }),
          el('button', { class: 'mini-btn', type: 'button', text: 'Anular', onclick: async function () {
            if (!confirm('¿Anular esta página? El enlace dejará de funcionar.')) return;
            var u = await sb.from('paginas_credito').update({ estado: 'anulada' }).eq('id', p.id);
            if (u.error) { A.toast('No se pudo anular.', 'error'); return; }
            recargar();
          } })
        ])
      ]));
    });
    if (reportes.length) {
      var det = el('details', { class: 'pc-hist' }, [el('summary', { text: 'Historial de reportes (' + reportes.length + ')' })]);
      reportes.slice().reverse().forEach(function (r, i) {
        var neg = (r.cuentas || []).filter(function (c) { return c.negativa; }).length;
        det.appendChild(el('div', { class: 'pc-rep' }, [el('b', { text: A.fecha(r.fecha_reporte || r.created_at.slice(0, 10)) + (i === reportes.length - 1 ? ' · primer reporte' : i === 0 ? ' · el más reciente' : '') }),
          el('span', { class: 'muted', text: BUROS.map(function (b) { return BN[b].slice(0, 2).toUpperCase() + ' ' + ((r.puntajes || {})[b] || '—'); }).join(' · ') + ' · ' + neg + ' negativas · ' + (r.consultas || []).length + ' consultas' })]));
      });
      caja.appendChild(det);
    }
    return caja;
  };

  /* ---------- Leer los PDF ---------- */
  async function textoPDF(archivo) {
    var lib = await A.pdfjsCredito();
    var doc = await lib.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise;
    var paginas = [];
    for (var i = 1; i <= doc.numPages; i++) {
      var pg = await doc.getPage(i), tc = await pg.getTextContent();
      paginas.push(tc.items.filter(function (it) { return it.str && it.str.trim(); }).map(function (it) { return { s: it.str.normalize('NFKC'), x: it.transform[4], y: it.transform[5], w: it.width, lig: false }; }));
    }
    return paginas;
  }
  // Reconoce cada PDF: reporte 3B, resultados de Credit Repair Cloud o el análisis anterior
  async function reconocer(archivo) {
    var r = await A.leerReporteCredito(archivo);
    if (r.valido) return { tipo: 'reporte', archivo: archivo, datos: r };
    var L = window.AVA_REPORTE.lineas(await textoPDF(archivo));
    var texto = L.map(function (l) { return l.texto; }).join(' ');
    if (texto.replace(/\s|\|/g, '').length < 100) return { tipo: 'imagen', archivo: archivo };
    var crc = window.AVA_CREDITO.leerCRC(L);
    if (crc.valido || /credit\s*repair\s*cloud|creditrepaircloud/i.test(texto)) return { tipo: 'crc', archivo: archivo, datos: crc };
    var an = window.AVA_CREDITO.leerAnalisis(L);
    return { tipo: 'analisis', archivo: archivo, datos: an };
  }
  function crcInfo(c) {
    var regs = c.eliminadas.reduce(function (a, e) { return a + e.buros.length; }, 0) + c.consultas.length;
    if (!regs) return 'No encontré eliminaciones en este resumen: agrégalas a mano abajo si hace falta';
    var t = c.eliminadas.length + (c.eliminadas.length === 1 ? ' cuenta' : ' cuentas') + ' y ' + c.consultas.length + (c.consultas.length === 1 ? ' consulta eliminadas' : ' consultas eliminadas') + ' (' + regs + ' registros)';
    if (c.totales && c.totales.eliminados != null && c.totales.eliminados !== regs) t += ' · ⚠ Credit Repair Cloud dice ' + c.totales.eliminados + ': revisa la lista';
    return t;
  }
  var NOMBRE_DOC = { reporte: 'Reporte 3B de SmartCredit', crc: 'Resultados de la ronda (Credit Repair Cloud)', analisis: 'Análisis anterior', imagen: 'PDF sin texto (imagen o escaneo)' };

  /* ---------- Generador ---------- */
  async function generador(k, reportes, recargar, pagina) {
    var r0 = await Promise.all([sb.from('clientes').select('nombre,apellidos,telefono').eq('id', k.cliente_id).single(), sb.from('ajustes').select('valor').eq('clave', 'negocio').maybeSingle()]);
    var cli = r0[0].data || {}, negocio = (r0[1].data && r0[1].data.valor) || {};
    var linkCS = negocio.link_creditstrong || '';
    var nomCli = [cli.nombre, cli.apellidos].filter(Boolean).join(' ').trim();
    var docs = [], st = { tipo: null, ronda: rondaDelCaso(k), antesId: '', quitar: {}, brief: Object.assign({ meta: '', notas: '', destacar: '', evitar: '' }, (pagina && pagina.brief) || {}) };
    var cuerpo = el('div', { class: 'pc-gen' });
    var archivo = el('input', { type: 'file', accept: 'application/pdf', multiple: true, hidden: true });
    archivo.addEventListener('change', function () { var fs = Array.prototype.slice.call(archivo.files); archivo.value = ''; agregar(fs); });
    var zona = el('div', { class: 'pc-zona', tabindex: '0', role: 'button', onclick: function () { archivo.click(); } }, [A.icon('i-upload'),
      el('b', { text: 'Arrastra aquí los PDF del cliente o toca para elegirlos' }),
      el('span', { class: 'muted', text: 'Reporte 3B de SmartCredit · Resultados de la ronda (Reimport Summary de Credit Repair Cloud) · Análisis anterior' })]);
    zona.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); archivo.click(); } });
    zona.addEventListener('dragover', function (e) { e.preventDefault(); zona.classList.add('on'); });
    zona.addEventListener('dragleave', function () { zona.classList.remove('on'); });
    zona.addEventListener('drop', function (e) { e.preventDefault(); zona.classList.remove('on'); agregar(Array.prototype.slice.call(e.dataTransfer.files).filter(function (f) { return /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name); })); });
    var lista = el('div', { class: 'pc-docs' });
    var vista = el('div', { class: 'pc-vista' });
    if (!pagina) { cuerpo.appendChild(zona); cuerpo.appendChild(archivo); cuerpo.appendChild(lista); }
    cuerpo.appendChild(vista);

    var aviso = el('div', { class: 'msg', hidden: true });
    var crear = el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: publicar }, [A.icon(pagina ? 'i-check' : 'i-send', 'icon-sm'), el('span', { text: pagina ? 'Guardar cambios' : 'Crear página y enlace' })]);
    var bg = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Generar página de crédito' }, [el('div', { class: 'modal-card cr-card' }, [
      el('div', { class: 'modal-head' }, [el('h2', { text: (pagina ? 'Editar página · ' : 'Página de crédito · ') + [cli.nombre, cli.apellidos].filter(Boolean).join(' ') }), el('button', { class: 'x', type: 'button', 'aria-label': 'Cerrar', onclick: cerrar }, [A.icon('i-x', 'icon-sm')])]),
      el('div', { class: 'modal-body' }, [cuerpo]),
      el('div', { class: 'cr-pie' }, [aviso, el('div', { class: 'cr-pie-a' }, [el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Cancelar', onclick: cerrar }), crear])])
    ])]);
    function cerrar() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') cerrar(); }
    document.addEventListener('keydown', esc);
    document.body.appendChild(bg);
    // Editar una página ya creada: mismos datos, el enlace no cambia
    if (pagina) {
      st.ronda = pagina.ronda || st.ronda;
      calc = { tipo: pagina.tipo, datos: JSON.parse(JSON.stringify(pagina.datos || {})), F: { previos: [], subidos: [], crc: null, an: null }, estrategia: !!(pagina.datos || {}).estrategia, edicion: true };
      setTimeout(pintarVista, 0);
    }

    async function agregar(fs) {
      for (var i = 0; i < fs.length; i++) {
        var f = fs[i];
        if (f.size > 20 * 1024 * 1024) { A.toast(f.name + ' supera 20 MB.', 'error'); continue; }
        var d = { tipo: 'leyendo', archivo: f };
        docs.push(d); pintarDocs();
        try { Object.assign(d, await reconocer(f)); } catch (e) { d.tipo = 'error'; d.error = e.message || String(e); }
        pintarDocs(); calcular();
      }
    }
    function pintarDocs() {
      lista.innerHTML = '';
      docs.forEach(function (d, i) {
        var info = d.tipo === 'reporte' ? 'Reporte del ' + A.fecha(d.datos.fecha || A.hoyISO()) + ' · ' + BUROS.map(function (b) { return BN[b] + ' ' + (d.datos.puntajes[b] || '—'); }).join(' · ')
          : d.tipo === 'crc' ? crcInfo(d.datos)
          : d.tipo === 'analisis' ? (d.datos.valido ? 'Del ' + (d.datos.fecha ? A.fecha(d.datos.fecha) : '—') + ' · ' + BUROS.map(function (b) { return BN[b] + ' ' + (d.datos.puntajes[b] || '—'); }).join(' · ') + ' · ' + d.datos.negativas.length + ' cuentas negativas · ' + (d.datos.total_consultas || 0) + ' consultas' : 'No encontré los puntajes: escríbelos abajo')
          : d.tipo === 'leyendo' ? 'Leyendo…' : d.tipo === 'imagen' ? 'No se puede leer: guárdalo como PDF con texto (Imprimir → Guardar como PDF)' : 'No se pudo leer: ' + (d.error || '');
        lista.appendChild(el('div', { class: 'pc-doc' + (d.tipo === 'imagen' || d.tipo === 'error' ? ' mal' : '') }, [A.icon(d.tipo === 'leyendo' ? 'i-clock' : 'i-file', 'icon-sm'),
          el('div', null, [el('b', { text: NOMBRE_DOC[d.tipo] || d.archivo.name }), el('div', { class: 'muted', text: d.archivo.name + ' · ' + info })]),
          el('button', { class: 'link-btn danger', type: 'button', text: 'Quitar', onclick: function () { docs.splice(i, 1); pintarDocs(); calcular(); } })]));
      });
    }

    // Arma los datos de la página con lo subido y el historial del cliente
    var calc = null;
    function fuentes() {
      var subidos = docs.filter(function (d) { return d.tipo === 'reporte'; }).map(function (d) { return Object.assign({}, d.datos, { fecha_reporte: d.datos.fecha || null, _doc: d }); })
        .sort(function (a, b) { return String(a.fecha_reporte || '').localeCompare(String(b.fecha_reporte || '')); });
      var guardados = reportes.slice();
      var nuevo = subidos[subidos.length - 1] || guardados[guardados.length - 1] || null;
      var previos = guardados.filter(function (r) { return !nuevo || (r !== nuevo && (!nuevo.fecha_reporte || !r.fecha_reporte || r.fecha_reporte < nuevo.fecha_reporte)); });
      if (subidos.length > 1) previos = previos.concat(subidos.slice(0, -1));
      previos.sort(function (a, b) { return String(a.fecha_reporte || '').localeCompare(String(b.fecha_reporte || '')); });
      var crc = docs.filter(function (d) { return d.tipo === 'crc'; }).map(function (d) { return d.datos; })[0] || null;
      var an = docs.filter(function (d) { return d.tipo === 'analisis'; }).map(function (d) { return d.datos; })[0] || null;
      return { nuevo: nuevo, previos: previos, crc: crc, an: an, subidos: subidos };
    }
    function calcular() {
      var F = fuentes();
      vista.innerHTML = '';
      if (!F.nuevo) {
        vista.appendChild(el('p', { class: 'muted pc-nada', text: docs.length ? 'Falta el reporte 3B de SmartCredit: es la base de la página.' : 'Este cliente aún no tiene reportes guardados. Sube su reporte 3B para empezar.' }));
        calc = null; return;
      }
      var hayAntes = F.previos.length || F.crc || F.an;
      var tipo = st.tipo || (hayAntes ? 'ronda' : 'analisis');
      // «Antes»: el análisis anterior si se subió; si no, el último reporte guardado antes del nuevo (o el que se elija)
      var antes = null, eleccion = st.antesId || (F.an && F.an.valido ? 'an' : String(F.previos.length - 1));
      if (tipo === 'ronda') {
        if (eleccion === 'an' && F.an && F.an.valido) antes = window.AVA_CREDITO.antesDeAnalisis(F.an);
        else antes = F.previos[Number(eleccion)] || F.previos[F.previos.length - 1] || (F.an && F.an.valido ? window.AVA_CREDITO.antesDeAnalisis(F.an) : null);
      }
      st.eleccion = eleccion;
      var inicial = F.previos[0] && F.previos[0] !== antes ? F.previos[0] : null;
      var datos = tipo === 'ronda' ? window.AVA_CREDITO.ronda(antes, F.nuevo, F.crc, inicial) : window.AVA_CREDITO.analisis(F.nuevo);
      datos.puntajes_dudosos = !!(tipo === 'ronda' && antes && antes.negativas_lista && F.an && F.an.puntajes_dudosos);
      // Con las tres cosas (reporte nuevo, resultados de la ronda y análisis anterior) va también la estrategia de tradelines
      var conEstrategia = st.estrategia != null ? st.estrategia : !!(tipo === 'ronda' && F.crc && F.an && F.subidos.length);
      // Lo que se editó de la estrategia no se pierde al cambiar otra opción
      if (tipo === 'ronda' && conEstrategia) datos.estrategia = st.estr = st.estr || window.AVA_CREDITO.tradelines(F.nuevo, { link_creditstrong: linkCS, nombre: nomCli });
      calc = { tipo: tipo, datos: datos, F: F, estrategia: conEstrategia };
      pintarVista();
    }

    function pintarVista() {
      var F = calc.F, d = calc.datos;
      vista.innerHTML = '';
      var tipoSel = el('select', { class: 'input sm' }, [el('option', { value: 'analisis', text: TIPO.analisis }), el('option', { value: 'ronda', text: TIPO.ronda })]);
      tipoSel.value = calc.tipo; tipoSel.disabled = !!calc.edicion;
      tipoSel.addEventListener('change', function () { st.tipo = tipoSel.value; calcular(); });
      var fila = [el('label', { class: 'fi-campo' }, [el('span', { text: 'Página' }), tipoSel])];
      if (calc.tipo === 'ronda') {
        var rn = el('input', { class: 'input sm', type: 'number', min: '1', max: '12', style: 'max-width:90px' }); rn.value = st.ronda;
        rn.addEventListener('input', function () { st.ronda = Math.max(1, Math.min(12, Number(rn.value) || 1)); });
        fila.push(el('label', { class: 'fi-campo' }, [el('span', { text: 'Ronda' }), rn]));
        var ops = F.previos.map(function (r, i) { return el('option', { value: String(i), text: 'Reporte del ' + A.fecha(r.fecha_reporte || (r.created_at || '').slice(0, 10) || A.hoyISO()) }); });
        if (F.an && F.an.valido) ops.push(el('option', { value: 'an', text: 'Análisis anterior (PDF)' + (F.an.fecha ? ' del ' + A.fecha(F.an.fecha) : '') }));
        if (ops.length) {
          var an = el('select', { class: 'input sm' }, ops);
          an.value = st.eleccion;
          an.addEventListener('change', function () { st.antesId = an.value; calcular(); });
          fila.push(el('label', { class: 'fi-campo' }, [el('span', { text: 'Comparar contra' }), an]));
        }
        var est = el('input', { type: 'checkbox' }); est.checked = !!calc.estrategia;
        est.addEventListener('change', function () {
          st.estrategia = est.checked;
          if (!calc.edicion) { calcular(); return; }
          calc.estrategia = est.checked;
          if (est.checked) calc.datos.estrategia = calc.guardada || window.AVA_CREDITO.tradelines(reportes[reportes.length - 1] || { puntajes: calc.datos.despues.puntajes }, { link_creditstrong: linkCS, nombre: nomCli });
          else { calc.guardada = calc.datos.estrategia; delete calc.datos.estrategia; }
          pintarVista();
        });
        fila.push(el('label', { class: 'pc-chk', style: 'margin-bottom:8px' }, [est, el('span', { text: 'Incluir estrategia de tradelines' })]));
      }
      vista.appendChild(el('div', { class: 'pc-fila' }, fila));
      vista.appendChild(panelIA());

      // Puntajes (se pueden corregir a mano)
      function puntos(obj, titulo) {
        return el('div', { class: 'pc-pts' }, [el('small', { class: 'muted', text: titulo })].concat(BUROS.map(function (b) {
          var i = el('input', { class: 'input sm', type: 'number', min: '300', max: '850', placeholder: '—', 'aria-label': titulo + ' ' + BN[b] }); i.value = obj[b] || '';
          i.addEventListener('input', function () { var v = Number(i.value); if (v >= 300 && v <= 850) obj[b] = v; else delete obj[b]; });
          return el('label', null, [el('span', { text: BN[b] }), i]);
        })));
      }
      if (calc.tipo === 'ronda') {
        vista.appendChild(el('div', { class: 'pc-pts2' }, [puntos(d.antes.puntajes, 'Puntajes antes'), puntos(d.despues.puntajes, 'Puntajes ahora')]));
        if (!F.previos.length && !(F.an && F.an.valido)) vista.appendChild(el('p', { class: 'muted', text: 'No hay un reporte anterior para comparar: escribe los puntajes de antes o sube el análisis anterior.' }));
        if (d.puntajes_dudosos) vista.appendChild(el('div', { class: 'alert warn', text: 'Los puntajes de antes los tomé de la frase del análisis en orden TransUnion, Experian, Equifax. Revisa que estén en su buró.' }));
        var n = d.numeros;
        vista.appendChild(el('b', { class: 'pc-sec', text: 'Tu ronda en números (puedes corregir cada cifra)' }));
        if (n.desde_inicio) vista.appendChild(el('p', { class: 'muted', text: 'No encontré las cuentas del reporte de antes: las cifras de «antes» son las del primer reporte del cliente. Corrígelas si hace falta.' }));
        var aviso = el('div', { class: 'alert warn', style: 'display:none' });
        function revisarNumeros() {
          var malo = [];
          if (n.negativas_antes != null && Number(n.negativas_despues) > Number(n.negativas_antes)) malo.push('cuentas negativas');
          if (n.consultas_antes != null && Number(n.consultas_despues) > Number(n.consultas_antes)) malo.push('consultas');
          aviso.textContent = malo.length ? 'Ojo: en ' + malo.join(' y ') + ' el número de ahora es mayor que el de antes, y el cliente lo va a leer como que tiene más problemas. Revisa y corrige la cifra de antes, o déjala vacía para que solo se vea la de ahora.' : '';
          aviso.style.display = malo.length ? '' : 'none';
        }
        function cifra(k, t, opc) {
          var i = el('input', { class: 'input sm', type: 'number', min: opc && opc.neg ? null : '0', step: '1', value: n[k] == null ? '' : String(n[k]), placeholder: opc && opc.vacio ? '(no mostrar)' : '0', 'aria-label': t });
          i.addEventListener('input', function () { n[k] = i.value === '' ? (opc && opc.vacio ? null : 0) : Number(i.value); revisarNumeros(); });
          return el('label', { class: 'pc-cifra' }, [el('span', { text: t }), i]);
        }
        vista.appendChild(el('div', { class: 'pc-cifras' }, [
          cifra('eliminados', 'Registros eliminados'),
          cifra('negativas_antes', 'Cuentas negativas antes', { vacio: true }), cifra('negativas_despues', 'Cuentas negativas ahora'),
          cifra('consultas_antes', 'Consultas antes', { vacio: true }), cifra('consultas_despues', 'Consultas ahora'),
          cifra('puntos', 'Puntos que subió en total', { vacio: true, neg: true }), cifra('deuda_eliminada', 'Deuda negativa eliminada ($)')
        ]));
        vista.appendChild(aviso); revisarNumeros();
        vista.appendChild(listaEditable('Cuentas eliminadas', d.eliminadas, function (x) { return x.cuenta + ' · ' + burosTxt(x.buros); }, 'eliminadas'));
        if (d.corregidas.length) vista.appendChild(listaEditable('Cuentas que ya salen al día', d.corregidas, function (x) { return x.cuenta + ' · ' + burosTxt(x.buros); }, 'corregidas'));
        vista.appendChild(listaEditable('Consultas eliminadas', d.consultas_eliminadas, function (x) { return x.empresa + (x.fecha ? ' · ' + A.fecha(x.fecha) : '') + ' · ' + burosTxt([x.buro]); }, 'consultas_eliminadas'));
        if (d.personal_corregido.length) vista.appendChild(listaEditable('Datos personales corregidos', d.personal_corregido, function (x) { return x.valor + ' · ' + burosTxt(x.buros); }, 'personal_corregido'));
        vista.appendChild(agregarEliminado(d));
        var ep = d.errores_pendientes || { nombres: [], direcciones: [] };
        vista.appendChild(listaEditable('Errores de nombre que siguen', ep.nombres, function (x) { return x.valor + ' · ' + burosTxt(x.buros); }));
        vista.appendChild(listaEditable('Errores de dirección que siguen', ep.direcciones, function (x) { return x.valor + ' · ' + burosTxt(x.buros); }));
        d.siguiente = d.siguiente != null ? d.siguiente : textoSiguiente(d);
        vista.appendChild(texto('Lo que sigue (lo ve el cliente)', d, 'siguiente', 4));
        if (d.estrategia) vista.appendChild(editorEstrategia(d.estrategia));
      } else {
        vista.appendChild(puntos(d.puntajes, 'Puntajes del reporte del ' + A.fecha(d.fecha_reporte || A.hoyISO())));
        vista.appendChild(el('div', { class: 'pc-num' }, [numero(d.totales.negativas, 'cuentas negativas'), numero(A.dinero(d.totales.balance), 'en balances negativos'), numero(d.totales.consultas, 'consultas'), numero(d.totales.errores, 'errores de nombre y dirección')]));
        if (d.formato === 2) editorAnalisis2(d);
        else vista.appendChild(listaEditable('Cuentas negativas', d.negativas, function (x) { return x.cuenta + (x.acreedor_original ? ' (de ' + x.acreedor_original + ')' : '') + ' · ' + A.dinero(x.balance) + ' · ' + burosTxt(x.buros); }, 'negativas'));
        vista.appendChild(listaEditable('Consultas', d.consultas, function (x) { return x.empresa + (x.fecha ? ' · ' + A.fecha(x.fecha) : '') + ' · ' + burosTxt([x.buro]); }, 'consultas'));
        if (d.formato !== 2) vista.appendChild(listaEditable('Nombres que no coinciden', d.errores.nombres, function (x) { return x.valor + ' · ' + burosTxt(x.buros); }, null, d.errores, 'nombres'));
        if (d.formato !== 2) vista.appendChild(listaEditable('Direcciones que no coinciden', d.errores.direcciones, function (x) { return x.valor + ' · ' + burosTxt(x.buros); }, null, d.errores, 'direcciones'));
        d.plan_texto = d.plan_texto != null ? d.plan_texto : d.plan.map(function (p) { return p.titulo + ': ' + p.texto; }).join('\n');
        vista.appendChild(texto('Plan de trabajo (un paso por línea: «Título: texto»)', d, 'plan_texto', 6));
      }
      d.mensaje = d.mensaje != null ? d.mensaje : textoIntro(calc.tipo, d, cli);
      vista.appendChild(texto('Mensaje de bienvenida (arriba de la página)', d, 'mensaje', 3));
    }
    /* Redactar con IA (opcional): brief interno + textos a la medida. Los números y las listas no cambian */
    function panelIA() {
      var b = st.brief;
      function campo(label, k, filas, ph) {
        var t = el('textarea', { class: 'input', rows: filas, maxlength: 1500, placeholder: ph }); t.value = b[k] || '';
        t.addEventListener('input', function () { b[k] = t.value; });
        return el('label', { class: 'fi-campo pc-tx' }, [el('span', { text: label }), t]);
      }
      var msg = el('div', { class: 'pc-ia-msg' });
      var btn = el('button', { type: 'button', class: 'btn btn-dark btn-sm' }, [A.icon('i-sparkles', 'icon-sm'), el('span', { text: 'Redactar con IA' })]);
      var deshacer = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Volver a los textos anteriores', hidden: !st.antesIA });
      deshacer.onclick = function () { if (!st.antesIA) return; aplicar(st.antesIA); st.antesIA = null; A.toast('Volví a los textos anteriores.'); pintarVista(); };
      btn.onclick = async function () {
        var pedido = pedidoIA();
        btn.disabled = true; msg.className = 'pc-ia-msg muted'; msg.textContent = 'Redactando con los datos de los documentos y tu brief… puede tardar unos segundos.';
        try {
          var r = await sb.functions.invoke('ia-credito', { body: pedido.cuerpo });
          var res = r.data || {};
          if (r.error) { try { res = await r.error.context.json(); } catch (_) { res = { error: 'No se pudo conectar con la IA.' }; } }
          if (res.error) throw new Error(res.error);
          var nuevos = res.textos || {};
          if (!Object.keys(nuevos).length) throw new Error('La IA no devolvió textos. Intenta de nuevo.');
          st.antesIA = st.antesIA || pedido.actuales;
          aplicar(nuevos);
          st.avisosIA = res.avisos || [];
          A.toast('Listo: revisa los textos en la vista previa.');
          pintarVista();
        } catch (e) { btn.disabled = false; msg.className = 'pc-ia-msg alert warn'; msg.textContent = e.message || 'No se pudo redactar.'; }
      };
      if ((st.avisosIA || []).length) { msg.className = 'pc-ia-msg alert warn'; msg.textContent = 'Revisa antes de enviar: ' + st.avisosIA.join(' · '); }
      var abierto = !!(b.meta || b.notas || b.destacar || b.evitar);
      return el('details', { class: 'pc-ia', open: abierto || null }, [
        el('summary', null, [el('b', { text: 'Redactar con IA (opcional)' }), el('span', { class: 'muted', text: ' · llena el brief y la IA escribe los textos a la medida del cliente' })]),
        el('p', { class: 'muted', text: 'El brief es interno: el cliente no lo ve. La IA solo reescribe los textos; los puntajes, números y listas salen de los documentos y no cambian. Después puedes editar todo.' }),
        campo('Meta del cliente', 'meta', 2, 'Ej.: comprar casa en 6 meses, sacar un carro, aprobar una tarjeta'),
        campo('Notas tuyas', 'notas', 3, 'Lo que hablaron, sus preocupaciones, si ya tiene quién lo agregue como usuario autorizado…'),
        campo('Qué destacar', 'destacar', 2, 'Ej.: que ya no tiene colecciones, lo rápido que subió'),
        campo('Qué evitar', 'evitar', 2, 'Ej.: no mencionar la deuda médica'),
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' }, [btn, deshacer]),
        msg
      ]);
    }
    var CAMPOS_E = { intro: 'Introducción de la estrategia: resume su situación y presenta los 3 pilares (Usuario Autorizado, CreditStrong Plan Installment y Experian Boost) sin consultas duras, en 30 a 90 días',
      situacion: 'Explicación breve de su situación crediticia actual', oportunidad: 'Oportunidad de reconstrucción: cómo los 3 pilares construyen su historial',
      au_texto: 'Por qué y cómo entrar como Usuario Autorizado, adaptado a su perfil', au_beneficio: 'Beneficio directo del Usuario Autorizado para el cliente',
      cs_porque: 'Por qué el Plan Installment de CreditStrong le conviene (24 a 36 meses, reporta a los 3 burós, sin hard pull)',
      tarjeta: 'Cómo manejar la tarjeta que ya tiene (conserva las cifras exactas de límite, balance y metas de uso)',
      resumen: 'Resumen estratégico final, en una sola cita', cierre: 'Frase de cierre motivadora, una línea' };
    function pedidoIA() {
      var d = calc.datos, e = d.estrategia, campos = {}, actuales = {};
      if (d.mensaje == null) d.mensaje = textoIntro(calc.tipo, d, cli);
      function add(clave, actual, que, persona) { if (actual == null || actual === '') return; campos[clave] = { actual: String(actual), que: que, persona: persona }; actuales[clave] = String(actual); }
      add('mensaje', d.mensaje, 'Mensaje de bienvenida arriba de la página, dirigido al cliente', 'tu');
      if (calc.tipo === 'ronda') { if (d.siguiente == null) d.siguiente = textoSiguiente(d); add('siguiente', d.siguiente, 'Lo que sigue en la próxima ronda', 'tu'); }
      else {
        add('plan_texto', d.plan_texto, 'Plan de trabajo: una línea por paso con el formato «Título: texto»; conserva los mismos pasos y la misma cantidad de líneas', 'tu');
        if (d.formato === 2) {
          (d.elementos || []).forEach(function (x, i) { add('a_el_' + letra(i), x.texto, 'Punto «' + x.titulo + '» de «Elementos a trabajar»: corto, conserva todos los nombres, cifras y burós', 'tu'); });
          if (d.personal) add('a_per', d.personal.texto, 'Información personal: qué datos están mal escritos y en qué buró; conserva cada palabra mal escrita tal cual, en mayúsculas', 'tu');
          if (d.consultas_info) add('a_inq', d.consultas_info.texto, 'Inquiries: cuántas hay, cuáles son de sus cuentas y cuántas se pueden disputar; conserva todas las cifras y fechas', 'tu');
          if (d.lineas) add('a_lin', d.lineas.texto, 'Cuentas positivas y uso de las tarjetas, con el consejo; conserva las cifras', 'tu');
          (d.detalle || []).forEach(function (x, i) { add('a_cta_' + letra(i), x.texto, 'Cuenta ' + x.titulo + ': qué es y en qué no coinciden los burós; conserva todas las cifras, fechas y burós', 'tu'); });
        }
      }
      if (e && e.v) Object.keys(CAMPOS_E).forEach(function (c) { add('e_' + c, e[c], CAMPOS_E[c], 'usted'); });
      return { actuales: actuales, cuerpo: { tipo: calc.tipo === 'ronda' ? ('Actualización de la ronda ' + st.ronda + (e ? ' + estrategia de tradelines' : '')) : 'Análisis inicial', hechos: hechosIA(), brief: st.brief, campos: campos } };
    }
    function letra(i) { return String.fromCharCode(97 + Math.min(i, 25)); }
    function aplicar(textos) {
      var d = calc.datos;
      Object.keys(textos).forEach(function (c) {
        if (c.indexOf('e_') === 0) { if (d.estrategia) d.estrategia[c.slice(2)] = textos[c]; }
        else if (/^a_el_[a-z]$/.test(c)) { var x = (d.elementos || [])[c.charCodeAt(5) - 97]; if (x) x.texto = textos[c]; }
        else if (/^a_cta_[a-z]$/.test(c)) { var y = (d.detalle || [])[c.charCodeAt(6) - 97]; if (y) y.texto = textos[c]; }
        else if (c === 'a_per') { if (d.personal) d.personal.texto = textos[c]; }
        else if (c === 'a_inq') { if (d.consultas_info) d.consultas_info.texto = textos[c]; }
        else if (c === 'a_lin') { if (d.lineas) d.lineas.texto = textos[c]; }
        else d[c] = textos[c];
      });
    }
    function hechosIA() {
      var d = calc.datos, L = [], bt = function (bs) { return (bs || []).map(function (b) { return BN[b]; }).join(', '); };
      var pts = function (p) { return BUROS.filter(function (b) { return p && p[b]; }).map(function (b) { return BN[b] + ' ' + p[b]; }).join(', '); };
      L.push('Cliente: ' + (nomCli || 'el cliente') + ' (nombre de pila: ' + String(nomCli || '').split(' ')[0] + ').');
      if (calc.tipo === 'ronda') {
        var n = d.numeros || {};
        L.push('Ronda ' + st.ronda + '. Puntajes antes: ' + pts(d.antes.puntajes) + '. Puntajes ahora: ' + pts(d.despues.puntajes) + '.');
        L.push('Registros eliminados: ' + n.eliminados + '. Cuentas negativas (por buró): ' + (n.negativas_antes != null ? n.negativas_antes + ' → ' : '') + n.negativas_despues + '. Consultas: ' + (n.consultas_antes != null ? n.consultas_antes + ' → ' : '') + n.consultas_despues + '.' + (n.puntos != null ? ' Puntos subidos en total (sumando los 3 burós): ' + n.puntos + '.' : '') + (n.deuda_eliminada ? ' Deuda negativa eliminada: $' + Math.round(n.deuda_eliminada).toLocaleString('en-US') + '.' : ''));
        if (d.eliminadas.length) L.push('Cuentas eliminadas: ' + d.eliminadas.map(function (c) { return c.cuenta + ' (' + bt(c.buros) + ')'; }).join('; ') + '.');
        if (d.corregidas.length) L.push('Cuentas que ahora salen al día: ' + d.corregidas.map(function (c) { return c.cuenta; }).join('; ') + '.');
        if (d.consultas_eliminadas.length) L.push('Consultas eliminadas: ' + d.consultas_eliminadas.length + ' (' + d.consultas_eliminadas.map(function (c) { return c.empresa; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ') + ').');
        if (d.personal_corregido.length) L.push('Datos personales corregidos: ' + d.personal_corregido.length + '.');
        if ((d.pendientes || []).length) L.push('Cuentas negativas que siguen en disputa: ' + d.pendientes.map(function (c) { return c.cuenta; }).join('; ') + '.'); else L.push('Ya no quedan cuentas negativas en el reporte.');
        var ep = d.errores_pendientes || {}; var ne = (ep.nombres || []).length, de = (ep.direcciones || []).length;
        if (ne || de) L.push('Errores que siguen: ' + ne + ' de nombre y ' + de + ' de dirección.');
      } else {
        var t = d.totales || {};
        L.push('Reporte del ' + A.fecha(d.fecha_reporte || A.hoyISO()) + '. Puntajes: ' + pts(d.puntajes) + '.');
        L.push('Cuentas negativas: ' + t.negativas + ' (balances negativos $' + Math.round(t.balance || 0).toLocaleString('en-US') + '). Consultas: ' + t.consultas + '. Errores de nombre y dirección: ' + t.errores + '.');
        if (d.negativas.length) L.push('Negativas: ' + d.negativas.map(function (c) { return c.cuenta + (c.acreedor_original ? ' (de ' + c.acreedor_original + ')' : '') + ' en ' + bt(c.buros); }).join('; ') + '.');
        var p = d.positivo || {};
        if (p.abiertas != null) L.push('Lo positivo: ' + (p.cuentas_al_dia || 0) + ' cuentas al día, ' + (p.abiertas || 0) + ' abiertas' + (p.anios ? ', historial de ' + p.anios + ' años' : '') + (p.utilizacion != null ? ', uso de tarjetas ' + p.utilizacion + '%' : '') + '.');
      }
      var e = d.estrategia;
      if (e && e.v) {
        L.push('Estrategia: cuentas en disputa: ' + ((e.cuentas || []).length ? e.cuentas.map(function (c) { return c.cuenta + ' (' + c.estado + ')'; }).join('; ') : 'ninguna') + '. Cuentas activas: ' + e.activas + '. Pronóstico: ' + e.pronostico + '.');
        if (e.tarjeta) L.push('Su tarjeta: ' + e.tarjeta);
      }
      return L.join('\n');
    }
    function numero(v, t) { return el('div', null, [el('b', { text: String(v) }), el('span', { text: t })]); }
    // Análisis con el formato de AVA: cada texto se puede cambiar y cada cuenta se puede quitar
    function editorAnalisis2(d) {
      vista.appendChild(el('b', { class: 'pc-sec', text: 'Elementos a trabajar' }));
      (d.elementos || []).forEach(function (e) { vista.appendChild(texto(e.titulo, e, 'texto', 3)); });
      if (d.personal) vista.appendChild(texto('Información personal', d.personal, 'texto', 4));
      vista.appendChild(el('b', { class: 'pc-sec', text: 'Cuentas negativas (' + (d.detalle || []).length + ')' }));
      (d.detalle || []).forEach(function (c, i) {
        var t = texto(c.titulo + (c.tipo ? ' (' + c.tipo + ')' : '') + ' · ' + A.dinero(c.balance) + ' · ' + burosTxt(c.buros), c, 'texto', 4);
        t.appendChild(el('button', { class: 'link-btn danger', type: 'button', text: 'Quitar esta cuenta de la página', onclick: function () {
          d.detalle.splice(i, 1);
          var k = d.negativas.findIndex(function (x) { return x.cuenta === c.titulo; }); if (k !== -1) d.negativas.splice(k, 1);
          recontar(); pintarVista();
        } }));
        vista.appendChild(t);
      });
      if (d.consultas_info) vista.appendChild(texto('Inquiries (consultas)', d.consultas_info, 'texto', 4));
      if (d.lineas) vista.appendChild(texto('Cuentas y líneas de crédito', d.lineas, 'texto', 4));
    }
    function texto(label, obj, k, filas) {
      var t = el('textarea', { class: 'input', rows: filas, maxlength: 3000 }); t.value = obj[k] || '';
      t.addEventListener('input', function () { obj[k] = t.value; });
      return el('label', { class: 'fi-campo pc-tx' }, [el('span', { text: label }), t]);
    }
    function listaEditable(titulo, arr, fmt, _k, padre, clave) {
      var box = el('div', { class: 'pc-lista' }, [el('b', { text: titulo + ' (' + arr.length + ')' })]);
      if (!arr.length) box.appendChild(el('div', { class: 'muted', text: 'Ninguna' }));
      arr.forEach(function (x, i) {
        box.appendChild(el('div', { class: 'pc-it' }, [el('span', { text: fmt(x) }), el('button', { class: 'link-btn danger', type: 'button', text: 'Quitar', title: 'No mostrar en la página', onclick: function () { arr.splice(i, 1); recontar(); pintarVista(); } })]));
      });
      return box;
    }
    function recontar() {
      var d = calc.datos;
      if (calc.tipo === 'ronda') {
        var regs = function (l) { return l.reduce(function (a, c) { return a + c.buros.length; }, 0); };
        d.numeros.eliminados = regs(d.eliminadas) + d.consultas_eliminadas.length + regs(d.personal_corregido);
      } else {
        d.totales = { negativas: d.negativas.length, balance: d.negativas.reduce(function (a, c) { return a + c.balance; }, 0), consultas: d.consultas.length, errores: d.errores.nombres.length + d.errores.direcciones.length };
      }
    }
    function agregarEliminado(d) {
      var nom = el('input', { class: 'input sm', placeholder: 'Cuenta o empresa', maxlength: 120 });
      var tipo = el('select', { class: 'input sm' }, [el('option', { value: 'cuenta', text: 'Cuenta' }), el('option', { value: 'consulta', text: 'Consulta' })]);
      var bs = BUROS.map(function (b) { var c = el('input', { type: 'checkbox' }); return { b: b, c: c, l: el('label', { class: 'pc-chk' }, [c, el('span', { text: BN[b] })]) }; });
      return el('div', { class: 'pc-add' }, [el('b', { text: 'Agregar algo eliminado que no salió' }), el('div', { class: 'pc-fila' }, [tipo, nom].concat(bs.map(function (x) { return x.l; })).concat([
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Agregar', onclick: function () {
          var n = nom.value.trim(), sel = bs.filter(function (x) { return x.c.checked; }).map(function (x) { return x.b; });
          if (!n || !sel.length) { A.toast('Escribe el nombre y marca el buró.', 'error'); return; }
          if (tipo.value === 'cuenta') d.eliminadas.push({ cuenta: n, buros: sel, balance: 0 });
          else sel.forEach(function (b) { d.consultas_eliminadas.push({ empresa: n, fecha: null, buro: b }); });
          recontar(); pintarVista();
        } })]))]);
    }

    async function publicar() {
      A.msg(aviso);
      if (!calc) { A.msg(aviso, 'Sube el reporte 3B de SmartCredit del cliente.'); return; }
      var d = JSON.parse(JSON.stringify(calc.datos));
      if (calc.tipo === 'analisis') {
        d.plan = String(d.plan_texto || '').split('\n').map(function (l) { var m = l.split(/:\s*/); return m.length > 1 ? { titulo: m[0].trim(), texto: m.slice(1).join(': ').trim() } : { titulo: l.trim(), texto: '' }; }).filter(function (p) { return p.titulo; });
        delete d.plan_texto;
      } else {
        if (!BUROS.some(function (b) { return d.antes.puntajes[b]; })) { A.msg(aviso, 'Faltan los puntajes de antes para mostrar cuánto subió.'); return; }
        // Las cuentas que siguen se muestran sin balance ni número
        d.pendientes = (d.pendientes || []).map(function (c) { return { cuenta: c.cuenta, buros: c.buros }; });
        if (Array.isArray(d.consultas_pendientes)) d.consultas_pendientes = d.consultas_pendientes.length;
      }
      crear.disabled = true;
      try {
        // El enlace de CreditStrong se guarda para las próximas páginas
        if (d.estrategia && (d.estrategia.creditstrong_link || '') !== linkCS) {
          linkCS = d.estrategia.creditstrong_link || '';
          await sb.from('ajustes').update({ valor: Object.assign({}, negocio, { link_creditstrong: linkCS }) }).eq('clave', 'negocio');
        }
        if (calc.edicion) {
          var up0 = await sb.from('paginas_credito').update({ datos: d, brief: st.brief, ronda: calc.tipo === 'ronda' ? st.ronda : null }).eq('id', pagina.id).select('id,token,tipo,ronda').single();
          if (up0.error) throw new Error('No se pudieron guardar los cambios.');
          cerrar(); recargar(); A.toast('Página actualizada. El enlace es el mismo.', 'ok');
          crear.disabled = false; return;
        }
        // Los reportes nuevos quedan en el historial del caso; los demás PDF, en sus documentos
        var F = calc.F;
        for (var i = 0; i < F.subidos.length; i++) {
          var r = F.subidos[i];
          var ya = reportes.some(function (x) { return x.fecha_reporte && x.fecha_reporte === r.fecha_reporte && BUROS.every(function (b) { return (x.puntajes || {})[b] === r.puntajes[b]; }); });
          if (!ya) { var g = await A.guardarReporteCredito(k, r._doc.archivo, r._doc.datos); if (g.error) throw new Error('No se pudo guardar el reporte.'); }
        }
        if (A.puede('documentos')) {
          for (var j = 0; j < docs.length; j++) {
            var x = docs[j]; if (x.tipo !== 'crc' && x.tipo !== 'analisis') continue;
            var ruta = 'clientes/' + k.cliente_id + '/' + Date.now() + '-' + (x.tipo === 'crc' ? 'resultados-ronda' : 'analisis-anterior') + '.pdf';
            var up = await sb.storage.from('documentos').upload(ruta, x.archivo, { contentType: 'application/pdf', upsert: false });
            if (!up.error) await sb.from('documentos').insert({ cliente_id: k.cliente_id, caso_id: k.id, nombre: (x.tipo === 'crc' ? 'Resultados ronda ' + st.ronda + ' (Credit Repair Cloud)' : 'Análisis anterior') + '.pdf', path: ruta, tipo: 'application/pdf', tamano: x.archivo.size });
          }
        }
        var ins = await sb.from('paginas_credito').insert({ cliente_id: k.cliente_id, caso_id: k.id, tipo: calc.tipo, ronda: calc.tipo === 'ronda' ? st.ronda : null, datos: d, brief: st.brief }).select('id,token,tipo,ronda').single();
        if (ins.error) throw new Error('No se pudo crear la página.');
        cerrar(); recargar();
        enviar(k, ins.data);
        if (calc.tipo === 'ronda' && d.numeros && Number(d.numeros.negativas_despues) === 0 && A.sorpresaRonda) A.sorpresaRonda(String(cli.nombre || '').split(' ')[0]);
      } catch (e) { A.msg(aviso, e.message || String(e)); }
      crear.disabled = false;
    }
  }

  function textoIntro(tipo, d, cli) {
    var n = String(cli.nombre || '').split(' ')[0];
    if (tipo === 'ronda') {
      var p = d.numeros.puntos;
      return (n ? n + ', ' : '') + 'estos son los resultados de tu ronda. ' + (d.numeros.eliminados ? 'Logramos eliminar ' + d.numeros.eliminados + (d.numeros.eliminados === 1 ? ' registro' : ' registros') + ' de tu reporte' : 'Seguimos trabajando tu reporte') + (p > 0 ? ' y tu puntaje subió ' + p + ' puntos en total.' : '.') + ' Vamos por más.';
    }
    return (n ? n + ', ' : '') + 'revisamos tu reporte de los 3 burós. Aquí tienes lo que encontramos y el plan que vamos a seguir para mejorar tu crédito.';
  }
  function textoSiguiente(d) {
    var q = (d.pendientes || []).length, c = (d.consultas_pendientes || []).length, ep = d.errores_pendientes || {};
    var e = (ep.nombres || []).length + (ep.direcciones || []).length;
    var partes = [];
    if (q) partes.push(q === 1 ? 'la cuenta negativa que queda' : 'las ' + q + ' cuentas negativas que quedan');
    if (c) partes.push(c === 1 ? 'la consulta que aún aparece' : 'las ' + c + ' consultas que aún aparecen');
    if (e) partes.push('corregir ' + (e === 1 ? 'el error de nombre o dirección que sigue' : 'los ' + e + ' errores de nombre y dirección que siguen') + ' en tu reporte');
    if (!partes.length) return 'Tu reporte ya no muestra cuentas negativas ni consultas. Ahora nos enfocamos en mantenerlo limpio y en que tu puntaje siga subiendo.';
    return 'En la siguiente ronda vamos con ' + partes.join(', ').replace(/, ([^,]*)$/, ' y $1') + '. Cada ronda te mostramos tu avance.';
  }

  /* Editor de la estrategia de tradelines: todo se puede cambiar antes de mandarla */
  function editorEstrategia(e) {
    function area(label, k, filas) {
      var t = el('textarea', { class: 'input', rows: filas || 3, maxlength: 3000 }); t.value = e[k] || '';
      t.addEventListener('input', function () { e[k] = t.value; });
      return el('label', { class: 'fi-campo pc-tx' }, [el('span', { text: label }), t]);
    }
    function lineas(label, k) {
      var t = el('textarea', { class: 'input', rows: Math.max(3, (e[k] || []).length + 1), maxlength: 3000 }); t.value = (e[k] || []).join('\n');
      t.addEventListener('input', function () { e[k] = t.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean); });
      return el('label', { class: 'fi-campo pc-tx' }, [el('span', { text: label + ' (uno por línea)' }), t]);
    }
    var orden = el('div', { class: 'pc-orden' }, (e.orden || []).map(function (o) {
      function inp(k, ph) { var i = el('input', { class: 'input sm', placeholder: ph, maxlength: 200 }); i.value = o[k] || ''; i.addEventListener('input', function () { o[k] = i.value; }); return i; }
      return el('div', { class: 'pc-orden-i' }, [inp('cuando', 'Cuándo'), inp('que', 'Qué hacer'), inp('texto', 'Detalle')]);
    }));
    function url(label, k) {
      var i = el('input', { class: 'input sm', type: 'url', placeholder: 'https://…', maxlength: 500 }); i.value = e[k] || '';
      i.addEventListener('input', function () { e[k] = i.value.trim(); });
      return el('label', { class: 'fi-campo' }, [el('span', { text: label }), i]);
    }
    var partes = [el('b', { text: 'Estrategia de tradelines' }),
      el('p', { class: 'muted', text: 'Se arma con su reporte nuevo. Revisa y ajusta lo que quieras: así lo verá el cliente.' })];
    if (e.v) {
      var cuentas = el('div', { class: 'pc-lista' });
      (function pintarC() {
        cuentas.innerHTML = '';
        (e.cuentas || []).forEach(function (c, i) {
          cuentas.appendChild(el('div', { class: 'pc-it' }, [el('span', { text: c.cuenta + ' · ' + c.estado }),
            el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Quitar', onclick: function () { e.cuentas.splice(i, 1); pintarC(); } })]));
        });
        if (!(e.cuentas || []).length) cuentas.appendChild(el('p', { class: 'muted', text: 'Sin cuentas en disputa.' }));
      })();
      partes.push(area('Introducción', 'intro', 5),
        el('div', { class: 'fi-campo' }, [el('span', { text: 'Cuentas en disputa (situación actual)' }), cuentas]),
        area('Cuentas activas', 'activas', 1), area('Pronóstico', 'pronostico', 1),
        area('Explicación de la situación', 'situacion', 3), area('Oportunidad de reconstrucción', 'oportunidad', 4));
    } else partes.push(area('Situación actual', 'situacion', 4));
    partes.push(el('div', { class: 'fi-campo' }, [el('span', { text: 'Orden recomendado' }), orden]));
    if (e.v) partes.push(area('1 · Usuario Autorizado: texto', 'au_texto', 5));
    partes.push(lineas('Usuario Autorizado: requisitos', 'au_requisitos'));
    if (e.v) partes.push(area('Beneficio directo para el cliente', 'au_beneficio', 3), url('Dónde adquirir un tradeline (enlace)', 'au_link'), area('2 · CreditStrong: ¿por qué el Plan Installment?', 'cs_porque', 4));
    partes.push(url('Tu enlace de CreditStrong (se guarda para las próximas)', 'creditstrong_link'), lineas('CreditStrong (Plan Installment): paso a paso', 'creditstrong_pasos'));
    if (e.v) partes.push(area('CreditStrong: nota final', 'cs_nota', 2), area('3 · Experian Boost: texto', 'boost_texto', 4), url('Enlace de Experian Boost', 'boost_link'));
    partes.push(lineas('Experian Boost: paso a paso', 'boost_pasos'));
    if (e.v) partes.push(area('Experian Boost: nota importante', 'boost_nota', 2));
    partes.push(area('Cómo manejar su tarjeta actual (vacío = no se muestra)', 'tarjeta', 4));
    if (e.v) partes.push(lineas('Recomendaciones cruciales', 'recomendaciones')); else partes.push(lineas('Lo que sí debe hacer', 'si'));
    partes.push(lineas('Lo que NO debe hacer', 'no'), area('Resumen estratégico', 'resumen', 4));
    if (e.v) partes.push(area('Frase de cierre', 'cierre', 2));
    return el('div', { class: 'pc-estr' }, partes);
  }

  /* ---------- Enviar el enlace ---------- */
  async function enviar(k, p) {
    var cli = (await sb.from('clientes').select('nombre,telefono').eq('id', k.cliente_id).single()).data || {};
    var url = urlPagina(p), n = String(cli.nombre || '').split(' ')[0];
    var texto = p.tipo === 'ronda'
      ? 'Hola ' + n + '! Ya tenemos los resultados de tu ronda ' + (p.ronda || '') + ' 🙌🏻\n\nAquí puedes ver lo que se eliminó y cuánto subió tu puntaje: ' + url
      : 'Hola ' + n + '! Ya revisamos tu reporte de crédito.\n\nAquí tienes tu análisis con lo que encontramos y el plan para mejorar tu crédito: ' + url;
    var m = A.modal({ titulo: 'Página lista', ok: 'Listo', campos: [], guardar: function () { return true; },
      extra: el('div', null, [
        el('p', { class: 'muted', style: 'margin-bottom:10px', text: 'Mándale el enlace al cliente. Aquí verás cuándo la abrió.' }),
        el('div', { class: 'pc-url', text: url }),
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px' }, [
          cli.telefono ? el('a', { class: 'btn btn-dark btn-sm', href: A.wa(cli.telefono, texto), target: '_blank', rel: 'noopener', onclick: function () { setTimeout(function () { m.cerrar(); }, 300); } }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: 'Enviar por WhatsApp' })]) : null,
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Copiar enlace', onclick: function () { navigator.clipboard.writeText(url).then(function () { A.toast('Enlace copiado.'); }); } }),
          el('a', { class: 'btn btn-ghost btn-sm', href: url + '&equipo=1', target: '_blank', rel: 'noopener', text: 'Ver como cliente' })
        ])
      ]) });
  }

  /* ---------- Sección aparte «Páginas de crédito»: todas las páginas, filtros e historial por cliente ---------- */
  var fpc = { q: '', tipo: '', estado: 'activa', mes: '' };
  function tipoDe(p) { return p.tipo === 'ronda' ? 'Ronda ' + (p.ronda || '') + (p.estr ? ' + estrategia' : '') : 'Análisis inicial'; }
  function vistasTxt(p) { return p.vistas ? 'La abrió ' + (p.vistas === 1 ? '1 vez' : p.vistas + ' veces') + ' · ' + A.hace(p.vista_at) : 'Aún no la abre'; }
  async function casoCompleto(id) { var r = await sb.from('casos').select('*').eq('id', id).single(); return r.data; }
  async function reportesDe(casoId) {
    var r = await sb.from('reportes_credito').select('id,created_at,fecha_reporte,puntajes,cuentas,consultas').eq('caso_id', casoId).order('fecha_reporte', { ascending: true, nullsFirst: true }).order('created_at');
    return r.data || [];
  }
  async function abrirGenerador(casoId, pagina, alTerminar) {
    var k = await casoCompleto(casoId);
    if (!k) { A.toast('No se encontró el caso de crédito.', 'error'); return; }
    var reps = await reportesDe(k.id);
    if (pagina) { var x = await sb.from('paginas_credito').select('id,token,tipo,ronda,datos,brief').eq('id', pagina.id).single(); if (x.error) { A.toast('No se pudo abrir.', 'error'); return; } pagina = x.data; }
    generador(k, reps, alTerminar, pagina);
  }
  function accionesPagina(p, recargar) {
    return el('div', { class: 'disp-act' }, [
      el('a', { class: 'mini-btn', href: urlPagina(p) + '&equipo=1', target: '_blank', rel: 'noopener', text: 'Ver' }),
      p.estado === 'activa' && p.caso_id ? el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { abrirGenerador(p.caso_id, p, recargar); } }, [A.icon('i-edit', 'icon-sm'), el('span', { text: 'Editar página' })]) : null,
      p.estado === 'activa' ? el('button', { class: 'mini-btn', type: 'button', text: 'Enviar', onclick: function () { enviar({ cliente_id: p.cliente_id }, p); } }) : null,
      p.estado === 'activa' ? el('button', { class: 'mini-btn', type: 'button', text: 'Anular', onclick: async function () {
        if (!confirm('¿Anular esta página? El enlace dejará de funcionar.')) return;
        var u = await sb.from('paginas_credito').update({ estado: 'anulada' }).eq('id', p.id);
        if (u.error) { A.toast('No se pudo anular.', 'error'); return; }
        recargar();
      } }) : el('span', { class: 'muted', text: 'Anulada' })
    ]);
  }
  async function elegirCaso(recargar) {
    var r = await sb.from('casos').select('id,etapa,estado,clientes(nombre,apellidos)').eq('servicio', 'credito').order('updated_at', { ascending: false }).limit(1000);
    var casos = (r.data || []).filter(function (k) { return k.estado !== 'cancelado'; });
    if (!casos.length) { A.toast('No hay casos de crédito todavía.', 'error'); return; }
    casos.sort(function (a, b) { return A.nombreDe(a.clientes || {}).localeCompare(A.nombreDe(b.clientes || {})); });
    var m = A.modal({ titulo: 'Generar página de crédito', ok: 'Continuar',
      campos: [{ k: 'caso_id', label: 'Cliente (caso de crédito)', type: 'select', full: true, options: casos.map(function (k) { return [k.id, A.nombreDe(k.clientes || {}) + ' · ' + (k.etapa || '') + (k.estado === 'completado' ? ' · completado' : '')]; }) }],
      guardar: function () { var id = m.inputs.caso_id.value; setTimeout(function () { abrirGenerador(id, null, recargar); }, 50); return true; } });
  }

  A.vista('paginas-credito', {
    permiso: 'casos',
    render: function (cont, partes) {
      // #/paginas-credito/editar/<id>: abre el editor directo (el botón «Editar» de la página del cliente vista por el equipo)
      if (partes && partes[0] === 'editar' && partes[1]) {
        listaPaginas(cont);
        sb.from('paginas_credito').select('id,caso_id').or('id.eq.' + partes[1] + ',token.eq.' + partes[1]).limit(1).maybeSingle().then(function (r) {
          if (r.data && r.data.caso_id) abrirGenerador(r.data.caso_id, r.data, function () { location.hash = '#/paginas-credito'; });
          else A.toast('No se encontró esa página.', 'error');
        });
        return;
      }
      if (partes && partes[0]) detalleCliente(cont, partes[0]); else listaPaginas(cont);
    }
  });

  function listaPaginas(cont) {
    var stats = el('div', { class: 'pcv-kpis' }), lista = el('div', { class: 'pcv-lista' }), todas = [];
    cont.appendChild(A.cabecera('Crédito', 'Páginas', 'de crédito', [
      el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { elegirCaso(cargar); } }, [A.icon('i-upload', 'icon-sm'), el('span', { text: 'Generar página' })])
    ]));
    cont.appendChild(el('p', { class: 'muted', style: 'margin-top:10px;max-width:680px', text: 'Todas las páginas que se han mandado a los clientes de crédito. Toca un cliente para ver su historial de reportes y páginas. También puedes generarlas desde cada caso de crédito.' }));
    cont.appendChild(stats);
    function sel(k, ops, label) {
      var s = el('select', { class: 'input sm', 'aria-label': label, style: 'max-width:200px' }, ops.map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      s.value = fpc[k]; s.addEventListener('change', function () { fpc[k] = s.value; pintar(); }); return s;
    }
    var mes = el('input', { class: 'input sm', type: 'month', 'aria-label': 'Mes', style: 'max-width:170px' }); mes.value = fpc.mes;
    mes.addEventListener('change', function () { fpc.mes = mes.value; pintar(); });
    cont.appendChild(el('div', { class: 'tools' }, [
      el('input', { class: 'input search', type: 'search', placeholder: 'Buscar cliente', value: fpc.q, oninput: function () { fpc.q = this.value; pintar(); } }),
      sel('tipo', [['', 'Todos los tipos'], ['analisis', 'Análisis inicial'], ['ronda', 'Rondas'], ['estrategia', 'Ronda + estrategia']], 'Tipo'),
      sel('estado', [['activa', 'Activas'], ['sin_abrir', 'No la ha abierto'], ['anulada', 'Anuladas'], ['', 'Todas']], 'Estado'),
      mes
    ]));
    cont.appendChild(lista);
    async function cargar() {
      lista.innerHTML = ''; lista.appendChild(el('div', { class: 'muted', text: 'Cargando…' }));
      var r = await sb.from('paginas_credito').select('id,token,tipo,ronda,estado,created_at,vistas,vista_at,caso_id,cliente_id,estr:datos->estrategia->>resumen,clientes(nombre,apellidos)').order('created_at', { ascending: false }).limit(2000);
      if (r.error) { lista.innerHTML = ''; lista.appendChild(el('div', { class: 'alert warn', text: 'No se pudieron cargar las páginas.' })); return; }
      todas = r.data || [];
      var ahora = new Date(), m0 = new Date(ahora.getFullYear(), ahora.getMonth(), 1).toISOString();
      var act = todas.filter(function (p) { return p.estado === 'activa'; });
      var mesAct = act.filter(function (p) { return p.created_at >= m0; });
      stats.innerHTML = '';
      [[mesAct.length, 'enviadas este mes'], [act.filter(function (p) { return p.vistas; }).length, 'ya las abrió el cliente'], [act.filter(function (p) { return !p.vistas; }).length, 'aún sin abrir', 'warn'], [act.length, 'activas en total']].forEach(function (x) {
        stats.appendChild(el('div', { class: 'pcv-kpi' + (x[2] ? ' ' + x[2] : '') }, [el('b', { text: String(x[0]) }), el('span', { text: x[1] })]));
      });
      pintar();
    }
    function pintar() {
      var q = fpc.q.trim().toLowerCase();
      var vis = todas.filter(function (p) {
        if (fpc.estado === 'sin_abrir' ? (p.estado !== 'activa' || p.vistas) : (fpc.estado && p.estado !== fpc.estado)) return false;
        if (fpc.tipo === 'estrategia' ? !(p.tipo === 'ronda' && p.estr) : (fpc.tipo && p.tipo !== fpc.tipo)) return false;
        if (fpc.mes && p.created_at.slice(0, 7) !== fpc.mes) return false;
        return !q || A.nombreDe(p.clientes || {}).toLowerCase().indexOf(q) !== -1;
      });
      lista.innerHTML = '';
      if (!vis.length) { lista.appendChild(el('div', { class: 'empty' }, todas.length ? ['Sin resultados con estos filtros.'] : [el('b', { text: 'Aún no hay páginas' }), 'Toca «Generar página», elige al cliente y sube sus PDF.'])); return; }
      vis.forEach(function (p) {
        lista.appendChild(el('div', { class: 'cot-i pcv-fila' + (p.estado !== 'activa' ? ' anulada' : '') }, [
          el('div', null, [
            p.caso_id ? el('a', { class: 'pcv-cli', href: '#/paginas-credito/' + p.caso_id, text: A.nombreDe(p.clientes || {}) || 'Cliente' }) : el('b', { text: A.nombreDe(p.clientes || {}) || 'Cliente' }),
            el('div', { class: 'muted', text: tipoDe(p) + ' · ' + A.fecha(p.created_at.slice(0, 10)) }),
            p.estado === 'activa' ? el('div', { class: 'cot-vista' + (p.vistas ? ' si' : '') }, [A.icon('i-eye', 'icon-sm'), el('span', { text: vistasTxt(p) })]) : null
          ]),
          accionesPagina(p, cargar)
        ]));
      });
    }
    cargar();
  }

  async function detalleCliente(cont, casoId) {
    cont.appendChild(el('a', { class: 'link-btn', href: '#/paginas-credito', text: '← Todas las páginas' }));
    var k = await casoCompleto(casoId);
    if (!k) { cont.appendChild(el('div', { class: 'empty', text: 'No se encontró este caso de crédito.' })); return; }
    var cli = (await sb.from('clientes').select('nombre,apellidos').eq('id', k.cliente_id).single()).data || {};
    var recargar = function () { cont.innerHTML = ''; detalleCliente(cont, casoId); };
    cont.appendChild(A.cabecera('Páginas de crédito', A.nombreDe(cli), k.etapa || '', [
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { A.verCaso(k.id, recargar); } }, [A.icon('i-kanban', 'icon-sm'), el('span', { text: 'Abrir caso' })]),
      el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { abrirGenerador(k.id, null, recargar); } }, [A.icon('i-upload', 'icon-sm'), el('span', { text: 'Generar página' })])
    ]));
    var res = await Promise.all([reportesDe(k.id), sb.from('paginas_credito').select('id,token,tipo,ronda,estado,created_at,vistas,vista_at,caso_id,cliente_id,estr:datos->estrategia->>resumen').eq('cliente_id', k.cliente_id).order('created_at', { ascending: false })]);
    var reps = res[0], pags = res[1].data || [];
    // Reportes: cómo fue subiendo
    var cajaR = el('div', { class: 'cot-box pcv-box' }, [el('b', { text: 'Historial de reportes (' + reps.length + ')' })]);
    if (!reps.length) cajaR.appendChild(el('p', { class: 'muted', text: 'Todavía no hay reportes guardados. Se guardan solos al subir el reporte 3B en el generador o en el caso.' }));
    else {
      var primero = reps[0].puntajes || {};
      var tabla = el('table', { class: 'pcv-tabla' }, [el('thead', null, [el('tr', null, [el('th', { text: 'Fecha' })].concat(BUROS.map(function (b) { return el('th', { text: BN[b] }); })).concat([el('th', { text: 'Negativas' }), el('th', { text: 'Consultas' })]))])]);
      var tb = el('tbody');
      reps.slice().reverse().forEach(function (r) {
        var p = r.puntajes || {};
        tb.appendChild(el('tr', null, [el('td', { text: A.fecha(r.fecha_reporte || r.created_at.slice(0, 10)) })].concat(BUROS.map(function (b) {
          var dif = p[b] && primero[b] && r !== reps[0] ? p[b] - primero[b] : null;
          return el('td', null, [String(p[b] || '—'), dif ? el('small', { class: dif > 0 ? 'sube' : 'baja', text: ' ' + (dif > 0 ? '+' : '') + dif }) : null]);
        })).concat([el('td', { text: String((r.cuentas || []).filter(function (c) { return c.negativa; }).length) }), el('td', { text: String((r.consultas || []).length) })])));
      });
      tabla.appendChild(tb);
      cajaR.appendChild(el('div', { class: 'pcv-scroll' }, [tabla]));
      if (reps.length > 1) cajaR.appendChild(el('p', { class: 'muted', style: 'margin-top:8px', text: 'Los puntos en verde son lo que subió desde el primer reporte.' }));
    }
    // Páginas enviadas
    var cajaP = el('div', { class: 'cot-box pcv-box' }, [el('b', { text: 'Páginas enviadas (' + pags.length + ')' })]);
    if (!pags.length) cajaP.appendChild(el('p', { class: 'muted', text: 'Aún no se le ha mandado ninguna página.' }));
    pags.forEach(function (p) {
      cajaP.appendChild(el('div', { class: 'cot-i' + (p.estado !== 'activa' ? ' anulada' : '') }, [
        el('div', null, [el('b', { text: tipoDe(p) + ' · ' + A.fecha(p.created_at.slice(0, 10)) }),
          p.estado === 'activa' ? el('div', { class: 'cot-vista' + (p.vistas ? ' si' : '') }, [A.icon('i-eye', 'icon-sm'), el('span', { text: vistasTxt(p) })]) : null]),
        accionesPagina(p, recargar)
      ]));
    });
    cont.appendChild(el('div', { class: 'pcv-dos' }, [cajaP, cajaR]));
  }
})();
