/* Panel CRM — Meta Ads: resultados de las campañas de Facebook e Instagram y control desde el panel
   (pausar, activar, cambiar presupuesto) junto con lo que esas campañas dejaron en el CRM: leads, clientes y cobros. */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7d', '7 días'], ['30d', '30 días'], ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado']];
  var OBJ = { OUTCOME_LEADS: 'Clientes potenciales', OUTCOME_ENGAGEMENT: 'Interacción', OUTCOME_TRAFFIC: 'Tráfico', OUTCOME_AWARENESS: 'Reconocimiento', OUTCOME_SALES: 'Ventas',
    OUTCOME_APP_PROMOTION: 'App', LEAD_GENERATION: 'Clientes potenciales', MESSAGES: 'Mensajes', LINK_CLICKS: 'Tráfico', POST_ENGAGEMENT: 'Interacción', REACH: 'Alcance', BRAND_AWARENESS: 'Reconocimiento', CONVERSIONS: 'Conversiones' };
  var EFECTIVO = { ACTIVE: ['ok', 'Activa'], PAUSED: ['off', 'Pausada'], CAMPAIGN_PAUSED: ['off', 'Campaña pausada'], ADSET_PAUSED: ['off', 'Conjunto pausado'], IN_PROCESS: ['rev', 'En proceso'],
    WITH_ISSUES: ['mal', 'Con problemas'], PENDING_REVIEW: ['rev', 'En revisión'], DISAPPROVED: ['mal', 'Rechazada'], PREAPPROVED: ['rev', 'Preaprobada'], ARCHIVED: ['off', 'Archivada'] };
  var st = { periodo: leer('ava_ads_periodo') || '30d', filtro: 'activas' };
  var ui = {}, datos = {};
  function leer(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* */ } }

  function api(cuerpo) {
    return sb.functions.invoke('meta-ads', { body: cuerpo }).then(async function (r) {
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } throw new Error(e.error || 'No se pudo hablar con Meta.'); }
      return r.data;
    });
  }
  var num = function (n) { return Number(n || 0).toLocaleString('es-US'); };
  var din = function (n) { if (n == null) return '—'; var x = Math.round(Number(n) * 100) / 100, ent = x % 1 === 0 && x >= 100; return x.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: ent ? 0 : 2, maximumFractionDigits: ent ? 0 : 2 }); };
  var pct = function (n) { return (Math.round(Number(n || 0) * 100) / 100) + '%'; };

  // Fechas del periodo (igual que Meta: «7 días» y «30 días» terminan ayer) para contar los leads del CRM
  function rango(p) {
    var hoy = new Date(A.hoyISO() + 'T12:00:00'), d = function (x) { return x.toISOString().slice(0, 10); };
    var menos = function (n) { var x = new Date(hoy); x.setDate(x.getDate() - n); return x; };
    if (p === 'hoy') return [d(hoy), d(hoy)];
    if (p === 'ayer') return [d(menos(1)), d(menos(1))];
    if (p === '7d') return [d(menos(7)), d(menos(1))];
    if (p === 'mes') return [d(hoy).slice(0, 8) + '01', d(hoy)];
    if (p === 'mes_pasado') { var a = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1, 12), b = new Date(hoy.getFullYear(), hoy.getMonth(), 0, 12); return [d(a), d(b)]; }
    return [d(menos(30)), d(menos(1))];
  }

  A.vista('anuncios', {
    permiso: 'campanas',
    render: function (cont) {
      ui.periodo = el('select', { class: 'input sm', 'aria-label': 'Periodo', onchange: function () { st.periodo = this.value; guardar('ava_ads_periodo', st.periodo); cargar(); } },
        PERIODOS.map(function (p) { return el('option', { value: p[0], text: p[1] }); }));
      ui.periodo.value = st.periodo;
      ui.manager = el('a', { class: 'btn btn-ghost btn-sm', target: '_blank', rel: 'noopener', href: 'https://adsmanager.facebook.com/adsmanager/manage/campaigns' }, [A.icon('i-external', 'icon-sm'), el('span', { text: 'Ads Manager' })]);
      cont.appendChild(A.cabecera('Marketing', 'Meta Ads', 'Facebook e Instagram', [
        ui.periodo, ui.manager,
        el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { cargar(); } }, [A.icon('i-refresh', 'icon-sm'), el('span', { text: 'Actualizar' })])
      ]));
      ui.cuenta = el('div', { class: 'ads-cuenta' });
      ui.kpis = el('div', { class: 'ads-kpis' });
      ui.crm = el('div', { class: 'ads-crm' });
      ui.graf = el('div', { class: 'card ads-graf' });
      ui.camps = el('div', { class: 'card ads-camps' });
      cont.append(ui.cuenta, ui.kpis, ui.crm, ui.graf, ui.camps);
      cargar();
    }
  });

  async function cargar() {
    ui.kpis.innerHTML = ''; ui.crm.innerHTML = ''; ui.graf.innerHTML = ''; ui.camps.innerHTML = '';
    ui.cuenta.innerHTML = '';
    ui.kpis.appendChild(el('div', { class: 'empty', text: 'Consultando a Meta…' }));
    var c;
    try { c = await api({ tipo: 'cuenta' }); } catch (e) { error(e.message); return; }
    if (!c.conectado) { sinConectar(c.falta); return; }
    datos.cuenta = c.cuenta;
    ui.manager.href = 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=' + c.cuenta.id;
    pintarCuenta(c.cuenta);
    var r = rango(st.periodo);
    var res = await Promise.all([
      api({ tipo: 'resumen', periodo: st.periodo }).catch(function (e) { return { error: e.message }; }),
      api({ tipo: 'campanas', periodo: st.periodo }).catch(function (e) { return { error: e.message }; }),
      sb.rpc('meta_ads_embudo', { p_desde: r[0], p_hasta: r[1] })
    ]);
    if (res[0].error) { error(res[0].error); return; }
    datos.resumen = res[0]; datos.campanas = res[1].campanas || []; datos.embudo = res[2].data || { leads: 0, clientes: 0, cobrado: 0, por_campana: [] };
    pintarKpis(); pintarCrm(); pintarGrafica(); pintarCampanas(res[1].error);
  }

  function error(m) {
    ui.kpis.innerHTML = '';
    ui.kpis.appendChild(el('div', { class: 'alert warn', style: 'grid-column:1/-1' }, [A.icon('i-alert', 'icon-sm'), el('span', { text: m })]));
  }

  function sinConectar(falta) {
    ui.kpis.innerHTML = '';
    var pasos = [
      ['En business.facebook.com abre Configuración del negocio → Cuentas → Cuentas publicitarias y copia el número de la cuenta (sin «act_»).'],
      ['En Usuarios del sistema, al mismo usuario que usas para WhatsApp asígnale la cuenta publicitaria con control total (o al menos «Administrar campañas»).'],
      ['Genera un token nuevo de ese usuario marcando los permisos ads_read y ads_management. Si el token de WhatsApp ya los tiene, no hace falta otro.'],
      ['Pega el número de la cuenta (y el token, si es nuevo) en Ajustes → Claves de integración: «ID de la cuenta publicitaria de Meta» y «Token de Meta Ads».']
    ];
    ui.kpis.appendChild(el('div', { class: 'card ads-conectar', style: 'grid-column:1/-1' }, [
      el('span', { class: 'ads-fb' }, [A.icon('i-facebook')]),
      el('h3', { class: 't', text: 'Conecta tu cuenta publicitaria de Meta' }),
      el('p', { class: 'muted', text: falta === 'cuenta' ? 'Falta el ID de la cuenta publicitaria.' : 'Falta el token de acceso de Meta.' }),
      el('ol', null, pasos.map(function (p) { return el('li', { text: p[0] }); })),
      A.puede('equipo') ? el('a', { class: 'btn btn-dark btn-sm', href: '#/ajustes' }, [el('span', { text: 'Ir a Ajustes' })]) : el('p', { class: 'muted', text: 'Pídele a la administradora que pegue las claves en Ajustes.' })
    ]));
  }

  function pintarCuenta(c) {
    var EST = { 1: ['ok', 'Activa'], 2: ['mal', 'Deshabilitada'], 3: ['mal', 'Pago pendiente'], 7: ['rev', 'En revisión'], 9: ['rev', 'En periodo de gracia'], 101: ['off', 'Cerrada'] }[c.estado] || ['rev', 'Estado ' + c.estado];
    ui.cuenta.appendChild(el('div', { class: 'ads-cta' }, [
      el('span', { class: 'ads-fb sm' }, [A.icon('i-facebook', 'icon-sm')]),
      el('b', { text: c.nombre }), el('span', { class: 'ads-est ' + EST[0], text: EST[1] }),
      el('span', { class: 'muted', text: 'Gastado en total: ' + din(c.gastado) + (c.limite ? ' de un límite de ' + din(c.limite) : '') })
    ]));
  }

  function kpi(color, icono, valor, etiqueta, detalle) {
    return el('div', { class: 'cb-kpi ' + color }, [el('span', { class: 'cb-ico' }, [A.icon(icono)]), el('div', { class: 'k', text: valor }), el('div', { class: 'l', text: etiqueta }), el('div', { class: 'd', text: detalle || '' })]);
  }
  function pintarKpis() {
    var t = datos.resumen.total;
    ui.kpis.innerHTML = '';
    [kpi('azul', 'i-dollar', din(t.gasto), 'Inversión', t.impresiones ? 'CPM ' + din(t.cpm) : 'Sin gasto en este periodo'),
      kpi('verde', 'i-inbox', num(t.resultados), 'Resultados', num(t.leads) + ' leads · ' + num(t.mensajes) + ' mensajes'),
      kpi('ambar', 'i-gauge', t.costo_resultado != null ? din(t.costo_resultado) : '—', 'Costo por resultado', t.resultados ? 'Lo que cuesta cada lead o mensaje' : 'Aún sin resultados'),
      kpi('morado', 'i-users', num(t.alcance), 'Alcance', num(t.impresiones) + ' impresiones · frecuencia ' + (Math.round(t.frecuencia * 10) / 10)),
      kpi('azul', 'i-zap', num(t.clics), 'Clics al enlace', 'CTR ' + pct(t.ctr) + ' · CPC ' + din(t.cpc))
    ].forEach(function (n) { ui.kpis.appendChild(n); });
  }

  // Lo que las campañas dejaron en el CRM: el retorno real de la inversión
  function pintarCrm() {
    var e = datos.embudo, gasto = datos.resumen.total.gasto, roas = gasto > 0 ? e.cobrado / gasto : null;
    ui.crm.innerHTML = '';
    ui.crm.appendChild(el('div', { class: 'card ads-embudo' }, [
      el('div', { class: 'ads-emb-h' }, [el('b', { text: 'En el CRM' }), el('span', { class: 'muted', text: 'Leads de Meta Ads que llegaron en este periodo y lo que se cobró a los que se volvieron clientes' })]),
      el('div', { class: 'ads-emb' }, [
        paso(din(gasto), 'Invertido'), flecha(),
        paso(num(e.leads), 'Leads en el CRM', gasto && e.leads ? din(gasto / e.leads) + ' c/u' : ''), flecha(),
        paso(num(e.clientes), 'Se volvieron clientes', e.leads ? Math.round(e.clientes / e.leads * 100) + '% de los leads' : ''), flecha(),
        paso(din(e.cobrado), 'Cobrado a esos clientes', roas != null ? 'Retorno ' + (Math.round(roas * 10) / 10) + 'x' : '', roas != null ? (roas >= 1 ? 'bien' : 'mal') : '')
      ])
    ]));
    function paso(v, l, d, cls) { return el('div', { class: 'ads-paso' + (cls ? ' ' + cls : '') }, [el('b', { text: v }), el('span', { text: l }), d ? el('small', { text: d }) : null]); }
    function flecha() { return el('span', { class: 'ads-fl', 'aria-hidden': 'true' }, [A.icon('i-arrow-right', 'icon-sm')]); }
  }

  // Gasto por día (barras) y resultados (línea)
  function pintarGrafica() {
    var d = datos.resumen.dias || [];
    ui.graf.innerHTML = '';
    ui.graf.appendChild(el('div', { class: 'ads-graf-h' }, [el('h3', { class: 't', text: 'Día a día' }),
      el('span', { class: 'ads-ley' }, [el('i', { class: 'g' }), 'Inversión', el('i', { class: 'r' }), 'Resultados'])]));
    if (d.length < 2) { ui.graf.appendChild(el('div', { class: 'muted', style: 'padding:10px 0', text: d.length ? 'Elige un periodo más largo para ver la gráfica.' : 'Sin datos en este periodo.' })); return; }
    var W = 760, H = 170, pad = 6, maxG = Math.max.apply(null, d.map(function (x) { return x.gasto; })) || 1, maxR = Math.max.apply(null, d.map(function (x) { return x.resultados; })) || 1;
    var bw = (W - pad * 2) / d.length, svg = '';
    d.forEach(function (x, i) {
      var h = (H - pad * 2) * x.gasto / maxG;
      svg += '<rect class="ads-bar" x="' + (pad + i * bw + bw * 0.18).toFixed(1) + '" y="' + (H - pad - h).toFixed(1) + '" width="' + (bw * 0.64).toFixed(1) + '" height="' + Math.max(h, 1).toFixed(1) + '" rx="3"><title>' +
        x.fecha + ' · ' + din(x.gasto) + ' · ' + x.resultados + ' resultados</title></rect>';
    });
    var pts = d.map(function (x, i) { return (pad + i * bw + bw / 2).toFixed(1) + ',' + (H - pad - (H - pad * 2) * x.resultados / maxR).toFixed(1); }).join(' ');
    svg += '<polyline class="ads-linea" points="' + pts + '"/>';
    var corta = function (f) { return A.fecha(f).replace(/ \d{4}$/, ''); };
    ui.graf.appendChild(el('div', { class: 'ads-max muted', text: 'Máximo diario: ' + din(maxG) + ' · ' + maxR + ' resultados' }));
    ui.graf.appendChild(el('div', { class: 'ads-svg', html: '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Inversión y resultados por día">' + svg + '</svg>' }));
    ui.graf.appendChild(el('div', { class: 'ads-ejes muted' }, [el('span', { text: corta(d[0].fecha) }), el('span', { text: corta(d[Math.floor(d.length / 2)].fecha) }), el('span', { text: corta(d[d.length - 1].fecha) })]));
  }

  function chip(efectivo) { var e = EFECTIVO[efectivo] || ['rev', efectivo]; return el('span', { class: 'ads-est ' + e[0], text: e[1] }); }

  // Interruptor para pausar o activar (campaña, conjunto o anuncio)
  function interruptor(o, alCambiar) {
    var on = o.estado === 'ACTIVE';
    var b = el('button', { class: 'ads-sw' + (on ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(on), title: on ? 'Pausar' : 'Activar', 'aria-label': (on ? 'Pausar ' : 'Activar ') + o.nombre });
    b.onclick = async function (ev) {
      ev.stopPropagation();
      var nuevo = on ? 'PAUSED' : 'ACTIVE';
      if (!confirm((on ? '¿Pausar «' : '¿Activar «') + o.nombre + '»?' + (on ? '' : ' Empezará a gastar presupuesto.'))) return;
      b.disabled = true;
      try { await api({ tipo: 'estado', id: o.id, estado: nuevo }); o.estado = nuevo; o.efectivo = nuevo; on = !on; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); A.toast(on ? 'Activada en Meta.' : 'Pausada en Meta.'); if (alCambiar) alCambiar(); }
      catch (e) { A.toast(e.message, 'error'); }
      b.disabled = false;
    };
    return b;
  }

  function editarPresupuesto(o, alCambiar) {
    var diario = o.diario != null;
    A.modal({
      titulo: 'Presupuesto de «' + o.nombre + '»', ok: 'Guardar en Meta',
      campos: [{ k: 'monto', label: diario ? 'Presupuesto diario (USD)' : 'Presupuesto total (USD)', type: 'number', required: true, min: '1', step: '0.01', value: diario ? o.diario : o.total }],
      extra: el('p', { class: 'muted', style: 'margin-top:10px;font-size:12.5px', text: 'El cambio se aplica en Meta de inmediato. Cambios grandes (más de 20%) pueden hacer que Meta vuelva a la fase de aprendizaje.' }),
      guardar: async function (d, aviso) {
        try { await api(diario ? { tipo: 'presupuesto', id: o.id, diario: d.monto } : { tipo: 'presupuesto', id: o.id, total: d.monto }); }
        catch (e) { A.msg(aviso, e.message); return false; }
        if (diario) o.diario = d.monto; else o.total = d.monto;
        A.toast('Presupuesto actualizado en Meta.');
        if (alCambiar) alCambiar();
      }
    });
  }
  function celdaPresupuesto(o, alCambiar) {
    if (o.diario == null && o.total == null) return el('span', { class: 'muted', title: 'El presupuesto está en los conjuntos de anuncios', text: 'En conjuntos' });
    return el('button', { class: 'ads-pre', type: 'button', title: 'Cambiar presupuesto', onclick: function (ev) { ev.stopPropagation(); editarPresupuesto(o, alCambiar); } },
      [el('b', { text: din(o.diario != null ? o.diario : o.total) }), el('small', { text: o.diario != null ? '/día' : 'total' }), A.icon('i-edit', 'icon-sm')]);
  }

  function pintarCampanas(err) {
    var crm = {}; (datos.embudo.por_campana || []).forEach(function (x) { crm[x.id] = x; });
    var todas = datos.campanas;
    var lista = st.filtro === 'activas' ? todas.filter(function (c) { return c.estado === 'ACTIVE' || c.m.gasto > 0; }) : todas;
    ui.camps.innerHTML = '';
    ui.camps.appendChild(el('div', { class: 'ads-camps-h' }, [
      el('h3', { class: 't', text: 'Campañas' }),
      el('div', { class: 'ads-filtro' }, [['activas', 'Activas o con gasto'], ['todas', 'Todas (' + todas.length + ')']].map(function (f) {
        return el('button', { class: 'chip-s' + (st.filtro === f[0] ? ' on' : ''), type: 'button', text: f[1], onclick: function () { st.filtro = f[0]; pintarCampanas(); } });
      }))
    ]));
    if (err) { ui.camps.appendChild(el('div', { class: 'alert warn', text: err })); return; }
    if (!lista.length) { ui.camps.appendChild(el('div', { class: 'empty', text: todas.length ? 'Ninguna campaña activa ni con gasto en este periodo.' : 'Esta cuenta todavía no tiene campañas.' })); return; }
    var tabla = el('div', { class: 'ads-tabla' }, [el('div', { class: 'ads-f ads-cab' }, ['', 'Campaña', 'Presupuesto', 'Inversión', 'Resultados', 'Costo/result.', 'CTR', 'En el CRM'].map(function (t) { return el('span', { text: t }); }))]);
    lista.sort(function (a, b) { return b.m.gasto - a.m.gasto; }).forEach(function (c) {
      var x = crm[c.id];
      tabla.appendChild(el('div', { class: 'ads-f', role: 'button', tabindex: '0', title: 'Ver conjuntos y anuncios', onclick: function () { detalle(c); },
        onkeydown: function (e) { if (e.key === 'Enter') detalle(c); } }, [
        el('span', null, [interruptor(c, function () { pintarCampanas(); })]),
        el('span', { class: 'ads-nom' }, [el('b', { text: c.nombre }), el('small', null, [chip(c.efectivo), ' ' + (OBJ[c.objetivo] || c.objetivo || '')])]),
        el('span', null, [celdaPresupuesto(c, function () { pintarCampanas(); })]),
        el('span', { 'data-l': 'Inversión', text: din(c.m.gasto) }),
        el('span', { 'data-l': 'Resultados' }, [el('b', { text: num(c.m.resultados) }), c.m.resultados ? el('small', { text: (c.m.leads ? c.m.leads + ' leads' : '') + (c.m.leads && c.m.mensajes ? ' · ' : '') + (c.m.mensajes ? c.m.mensajes + ' msj' : '') }) : null]),
        el('span', { 'data-l': 'Costo/result.', text: c.m.costo_resultado != null ? din(c.m.costo_resultado) : '—' }),
        el('span', { 'data-l': 'CTR', text: pct(c.m.ctr) }),
        el('span', { 'data-l': 'En el CRM', text: x ? x.leads + ' leads · ' + x.clientes + ' clientes' + (Number(x.cobrado) ? ' · ' + din(Number(x.cobrado)) : '') : '—' })
      ]));
    });
    ui.camps.appendChild(tabla);
  }

  // Conjuntos de anuncios y anuncios de una campaña
  async function detalle(c) {
    A.drawer({ titulo: c.nombre, meta: (OBJ[c.objetivo] || '') + ' · ' + (PERIODOS.filter(function (p) { return p[0] === st.periodo; })[0] || [])[1], cuerpo: [el('div', { class: 'empty', text: 'Cargando…' })] });
    var r;
    try { r = await api({ tipo: 'detalle', id: c.id, periodo: st.periodo }); } catch (e) { A.drawer({ titulo: c.nombre, cuerpo: [el('div', { class: 'alert warn', text: e.message })] }); return; }
    detalleCon(c, r);
  }
  function metricasMini(m) {
    return el('div', { class: 'ads-mini' }, [['Inversión', din(m.gasto)], ['Resultados', num(m.resultados)], ['Costo/result.', m.costo_resultado != null ? din(m.costo_resultado) : '—'], ['Alcance', num(m.alcance)], ['CTR', pct(m.ctr)]]
      .map(function (x) { return el('div', null, [el('small', { text: x[0] }), el('b', { text: x[1] })]); }));
  }
  function detalleCon(c, r) {
    var cuerpo = [
      el('div', { class: 'ads-d-top' }, [interruptor(c, function () { detalleCon(c, r); pintarCampanas(); }), chip(c.efectivo), celdaPresupuesto(c, function () { detalleCon(c, r); pintarCampanas(); })]),
      metricasMini(c.m),
      el('h4', { class: 'ads-d-h', text: 'Conjuntos de anuncios · ' + r.conjuntos.length })
    ];
    r.conjuntos.forEach(function (s) {
      cuerpo.push(el('div', { class: 'ads-item' }, [
        el('div', { class: 'ads-item-t' }, [interruptor(s, function () { detalleCon(c, r); }), el('div', null, [el('b', { text: s.nombre }), el('small', { class: 'muted', text: s.publico || '' })]), celdaPresupuesto(s, function () { detalleCon(c, r); })]),
        metricasMini(s.m)
      ]));
    });
    cuerpo.push(el('h4', { class: 'ads-d-h', text: 'Anuncios · ' + r.anuncios.length }));
    r.anuncios.forEach(function (a) {
      cuerpo.push(el('div', { class: 'ads-item ads-anuncio' }, [
        el('div', { class: 'ads-item-t' }, [interruptor(a, function () { detalleCon(c, r); }),
          a.imagen ? el('img', { class: 'ads-thumb', src: a.imagen, alt: '', loading: 'lazy' }) : el('span', { class: 'ads-thumb vacio' }, [A.icon('i-image', 'icon-sm')]),
          el('div', null, [el('b', { text: a.nombre }), el('small', { class: 'muted', text: a.titulo || (a.texto || '').slice(0, 90) })]), chip(a.efectivo)]),
        metricasMini(a.m)
      ]));
    });
    A.drawer({ titulo: c.nombre, meta: (OBJ[c.objetivo] || '') + ' · ' + (PERIODOS.filter(function (p) { return p[0] === st.periodo; })[0] || [])[1], cuerpo: cuerpo, mantenerScroll: true,
      pie: [el('a', { class: 'btn btn-ghost btn-sm', target: '_blank', rel: 'noopener', href: 'https://adsmanager.facebook.com/adsmanager/manage/adsets?act=' + datos.cuenta.id + '&selected_campaign_ids=' + c.id }, [A.icon('i-external', 'icon-sm'), el('span', { text: 'Abrir en Ads Manager' })])] });
  }
})();
