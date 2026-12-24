/* AVA Multiservices — Cálculos de las páginas de crédito para el cliente.
   Con el reporte 3B ya leído arma el análisis inicial; con dos reportes (y el resumen de Credit Repair Cloud,
   si se sube) arma la actualización de la ronda: antes y después, y lo que se eliminó en cada buró. */
(function (raiz) {
  'use strict';
  var BUROS = ['transunion', 'experian', 'equifax'];

  function norm(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim(); }
  function monto(v) { var n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, '')); return isNaN(n) ? 0 : n; }
  function fechaISO(f) {
    var m = String(f || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : (/^\d{4}-\d{2}-\d{2}/.test(String(f || '')) ? String(f).slice(0, 10) : null);
  }
  // Clave de una cuenta para encontrarla en otro reporte: nombre + los dígitos visibles del número
  function claveCuenta(c) { return norm(c.nombre).replace(/ /g, '').slice(0, 14) + '|' + String(c.numero || '').replace(/\D/g, '').slice(0, 4); }
  function claveNombre(c) { return norm(c.nombre).replace(/ /g, '').slice(0, 14); }
  function claveConsulta(q) { return norm(q.acreedor).replace(/ /g, '').slice(0, 14) + '|' + (fechaISO(q.fecha) || '') + '|' + (q.buro || ''); }

  function negativasDe(rep) {
    return (rep.cuentas || []).filter(function (c) { return c.negativa; }).map(function (c) {
      var bs = BUROS.filter(function (b) { return c.buros[b] && c.buros[b].negativa; });
      if (!bs.length) bs = BUROS.filter(function (b) { return c.buros[b]; });
      var d = c.buros[bs[0]] || {};
      var acr = '';
      bs.forEach(function (b) { if (!acr && c.buros[b].acreedor_original) acr = c.buros[b].acreedor_original; });
      var saldo = 0; bs.forEach(function (b) { saldo = Math.max(saldo, monto(c.buros[b].saldo)); });
      var estado = d.estado_pago || d.estado || '';
      return { cuenta: c.nombre, acreedor_original: acr, balance: saldo, buros: bs, tipo: tipoNegativa(c, d) , estado: estado };
    });
  }
  function tipoNegativa(c, d) {
    var t = ((d.estado_pago || '') + ' ' + (d.comentarios || '') + ' ' + (c.seccion || '') + ' ' + (d.tipo || '')).toLowerCase();
    if (/collection/.test(t)) return 'Colección';
    if (/charge/.test(t)) return 'Cargo cancelado (charge off)';
    if (/repossess/.test(t)) return 'Reposesión';
    if (/foreclos/.test(t)) return 'Ejecución hipotecaria';
    if (/bankrupt/.test(t)) return 'Bancarrota';
    if (/settle/.test(t)) return 'Pagada por menos (settled)';
    if (/late|delinquent|past due/.test(t) || (c.atrasos && BUROS.some(function (b) { var a = c.atrasos[b]; return a && (a[30] || a[60] || a[90]); }))) return 'Pagos atrasados';
    return 'Negativa';
  }

  function consultasDe(rep) {
    return (rep.consultas || []).map(function (q) { return { empresa: q.acreedor || 'Consulta', fecha: fechaISO(q.fecha), buro: q.buro || null }; })
      .sort(function (a, b) { return String(b.fecha || '').localeCompare(String(a.fecha || '')); });
  }

  /* Nombres y direcciones: cada variante con los burós que la reportan. Si no coincide en los 3, es un error a corregir */
  function variantes(rep, campos, separar) {
    var mapa = {};
    BUROS.forEach(function (b) {
      var p = (rep.personal || {})[b] || {};
      campos.forEach(function (k) {
        var v = p[k]; if (!v) return;
        (separar ? (typeof separar === 'function' ? separar(String(v)) : String(v).split(separar)) : [String(v)]).forEach(function (x) {
          x = x.replace(/\s+/g, ' ').trim(); if (!x || /^[—–-]+$/.test(x)) return;
          x = x.replace(/\b(\d{5})-?\d{4}\b/, '$1');
          var key = norm(x); if (!key) return;
          var e = mapa[key] = mapa[key] || { valor: x, buros: [] };
          if (e.buros.indexOf(b) === -1) e.buros.push(b);
        });
      });
    });
    return Object.keys(mapa).map(function (k) { return mapa[k]; });
  }
  // Las direcciones llegan unidas con comas: cada una termina en «TX 75001»
  function partirDirecciones(t) {
    var out = [], re = /\b[A-Z]{2}\s+\d{5}(?:-?\d{4})?\b/g, m, ini = 0;
    while ((m = re.exec(t))) { out.push(t.slice(ini, m.index + m[0].length).replace(/^[\s,]+/, '')); ini = m.index + m[0].length; }
    var resto = t.slice(ini).replace(/^[\s,]+/, '').trim();
    if (resto) { if (out.length) out[out.length - 1] += ', ' + resto; else out.push(resto); }
    return out;
  }
  function erroresDe(rep) {
    var hay = BUROS.filter(function (b) { return (rep.personal || {})[b] && Object.keys(rep.personal[b]).length; });
    var total = hay.length || 3;
    var nombres = variantes(rep, ['nombre', 'aka'], /\s*;\s*/);
    var dirs = variantes(rep, ['direccion', 'direcciones_previas'], partirDirecciones);
    var actual = variantes(rep, ['direccion'], partirDirecciones);
    // El nombre que más se repite es el correcto; los demás y los que no están en los 3 burós son errores
    nombres.sort(function (a, b) { return b.buros.length - a.buros.length; });
    var principal = nombres[0] ? nombres[0].valor : '';
    var errNom = nombres.slice(1);
    actual.sort(function (a, b) { return b.buros.length - a.buros.length; });
    // La dirección actual correcta es la que reportan más burós (si al menos 2 coinciden o solo hay una)
    var dirOk = actual[0] && (actual[0].buros.length >= 2 || actual.length === 1) ? norm(actual[0].valor) : '';
    var errDir = dirs.filter(function (d) { return norm(d.valor) !== dirOk; });
    return { nombre_correcto: principal, direccion_correcta: dirOk ? actual[0].valor : '', nombres: errNom, direcciones: errDir };
  }

  function positivoDe(rep) {
    var buenas = (rep.cuentas || []).filter(function (c) { return !c.negativa; });
    var abiertas = buenas.filter(function (c) { return BUROS.some(function (b) { var d = c.buros[b]; return d && /open/i.test(d.estado || '') ; }); });
    var mas = null;
    buenas.forEach(function (c) { BUROS.forEach(function (b) { var f = fechaISO(c.buros[b] && c.buros[b].abierta); if (f && (!mas || f < mas)) mas = f; }); });
    var saldo = 0, limite = 0;
    abiertas.forEach(function (c) {
      var b = BUROS.filter(function (x) { return c.buros[x]; })[0]; var d = c.buros[b];
      if (/revolv|credit card|line of credit/i.test((c.seccion || '') + ' ' + (d.tipo || '')) && monto(d.limite) > 0) { saldo += monto(d.saldo); limite += monto(d.limite); }
    });
    var anios = mas ? Math.floor((Date.now() - new Date(mas + 'T12:00:00').getTime()) / (365.25 * 864e5)) : null;
    return {
      cuentas_al_dia: buenas.length, abiertas: abiertas.length, desde: mas, anios: anios,
      utilizacion: limite > 0 ? Math.round(saldo / limite * 100) : null,
      lista: abiertas.slice(0, 8).map(function (c) { var b = BUROS.filter(function (x) { return c.buros[x]; }); var d = c.buros[b[0]] || {}; return { cuenta: c.nombre, tipo: d.tipo || c.seccion || '', buros: b }; })
    };
  }

  function planDe(neg, cons, err) {
    var p = [];
    if (err.nombres.length || err.direcciones.length) p.push({ titulo: 'Corregir tus datos personales', texto: 'Pedimos a los burós que dejen solo tu nombre y tu dirección correctos. Así tu reporte queda limpio y las disputas avanzan más rápido.' });
    if (cons.length) p.push({ titulo: 'Disputar las consultas', texto: 'Disputamos las ' + cons.length + ' consultas (inquiries) que bajan tu puntaje cada vez que alguien revisa tu crédito.' });
    if (neg.length) p.push({ titulo: 'Disputar las cuentas negativas', texto: 'Trabajamos las ' + neg.length + ' cuentas negativas con cartas a cada buró, ronda tras ronda, para que las eliminen o las corrijan.' });
    p.push({ titulo: 'Seguimiento cada mes', texto: 'Cada ronda revisamos tu reporte nuevo, te mostramos lo que se eliminó y cuánto subió tu puntaje, y preparamos la siguiente.' });
    p.push({ titulo: 'Construir crédito positivo', texto: 'Te guiamos para que tus pagos y tu uso de crédito sumen puntos mientras limpiamos tu reporte.' });
    return p;
  }


  /* ---------- Negativas: se recalcula con reglas estrictas (una cuenta «Charge account» al día no es negativa) ---------- */
  function corregirNegativas(rep) {
    (rep && rep.cuentas || []).forEach(function (c) {
      var neg = false;
      BUROS.forEach(function (b) {
        var d = c.buros && c.buros[b]; if (!d) return;
        var at = c.atrasos && c.atrasos[b];
        var mal = /derogatory/i.test(d.calificacion || '') ||
          /collection|charge.?off|late|repossess|foreclos|bankrupt|settle/i.test(d.estado_pago || '') ||
          /charged off|charge.?off|collection|repossess|foreclos|bankrupt|settled|write.?off|delinquen/i.test(d.comentarios || '') ||
          !!(at && (at[30] || at[60] || at[90]));
        d.negativa = mal; if (mal) neg = true;
      });
      c.negativa = neg;
    });
    return rep;
  }

  /* ---------- Textos del análisis, al estilo del análisis que manda AVA ---------- */
  var BN = { transunion: 'TransUnion', experian: 'Experian', equifax: 'Equifax' };
  var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function dinero(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fechaCorta(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : ''; }
  function mesAnio(iso) { return iso ? MES[Number(iso.slice(5, 7)) - 1] + ' de ' + iso.slice(0, 4) : ''; }
  function y(lista) { lista = lista.filter(Boolean); return lista.length < 2 ? (lista[0] || '') : lista.slice(0, -1).join(', ') + ' y ' + lista[lista.length - 1]; }
  function frases(L) { L = L.filter(Boolean); return L.length < 2 ? (L[0] || '') : L.slice(0, -1).join(', ') + ', y ' + L[L.length - 1]; }
  function burosTxt(bs) { return y(bs.map(function (b) { return BN[b]; })); }
  function dias(a, b) { return Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 864e5); }
  var ESPECIALES = { OPPLNS: 'OppLoans', OPPLOANS: 'OppLoans', NA: '', CORP: '', LLC: '', INC: '', CO: '', SVC: '', SVCS: '', BK: 'Bank', FEB: 'FEB', THD: 'THD', CBNA: 'CBNA', BPO: 'BPO', MRS: 'MRS', USA: 'USA', JPMCB: 'JPMCB', WFBNA: 'WFBNA' };
  function bonito(t) {
    return String(t || '').replace(/\s*\/\s*/g, ' / ').split(/\s+/).map(function (w) {
      var k = w.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (ESPECIALES[k] != null) return ESPECIALES[k];
      if (/\d/.test(w) || w === '/') return w;
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).filter(Boolean).join(' ').replace(/^\d+\s+/, '').replace(/\s+\/\s*$/, '').trim();
  }
  function soloNumero(t) { return /^[\d*\sX-]+$/i.test(String(t || '').trim()); }
  function tipoCuenta(c, d) {
    var t = ((c.seccion || '') + ' ' + (d.tipo || '') + ' ' + (d.tipo_acreedor || '')).toLowerCase();
    if (/collection/.test(t)) return 'colección';
    if (/auto/.test(t)) return 'préstamo de carro';
    if (/mortgage|real estate/.test(t)) return 'hipoteca';
    if (/student|education/.test(t)) return 'préstamo estudiantil';
    if (/rent/.test(t)) return 'renta';
    if (/credit card|revolv|charge account|line of credit/.test(t)) return 'tarjeta de crédito';
    if (/install|loan|unsecured/.test(t)) return 'préstamo personal';
    return 'cuenta';
  }
  function categoria(c, ds) {
    var t = ds.map(function (d) { return (d.estado_pago || '') + ' ' + (d.comentarios || ''); }).join(' ').toLowerCase() + ' ' + (c.seccion || '').toLowerCase();
    if (/collections accounts|placed for collection/.test(t) || /collection/.test((c.seccion || '').toLowerCase())) return 'coleccion';
    if (/charge.?off|charged off|write.?off|loss/.test(t)) return 'chargeoff';
    if (/repossess/.test(t)) return 'reposesion';
    if (/late|atras/.test(t) || BUROS.some(function (b) { var a = c.atrasos && c.atrasos[b]; return a && (a[30] || a[60] || a[90]); })) return 'atrasos';
    return 'otra';
  }

  // Cada cuenta negativa con sus datos por buró. Las colecciones de la misma deuda reportadas aparte se unen.
  function gruposNegativos(rep) {
    var grupos = [];
    (rep.cuentas || []).filter(function (c) { return c.negativa; }).forEach(function (c) {
      var bs = BUROS.filter(function (b) { return c.buros[b]; });
      var d0 = c.buros[bs[0]] || {};
      var orig = ''; bs.forEach(function (b) { if (!orig && c.buros[b].acreedor_original) orig = c.buros[b].acreedor_original; });
      var saldo = 0; bs.forEach(function (b) { saldo = Math.max(saldo, monto(c.buros[b].saldo)); });
      var esCol = /collection/i.test(c.seccion || '');
      // Colección del mismo monto, en otros burós y con otro número: es la misma deuda reportada aparte
      var mismo = esCol && grupos.filter(function (g) {
        return g.coleccion && Math.abs(g.balance - saldo) < 1 && !bs.some(function (b) { return g.buros.indexOf(b) !== -1; });
      })[0];
      if (mismo) {
        bs.forEach(function (b) { mismo.buros.push(b); mismo.datos[b] = c.buros[b]; mismo.atrasos[b] = c.atrasos && c.atrasos[b]; mismo.aparte.push(b); });
        if (!mismo.acreedor_original && orig) mismo.acreedor_original = orig;
        mismo.origenes.push({ buros: bs, acreedor: orig, abierta: fechaISO(d0.abierta) });
        return;
      }
      var datos = {}, atr = {}; bs.forEach(function (b) { datos[b] = c.buros[b]; atr[b] = c.atrasos && c.atrasos[b]; });
      grupos.push({ nombre: soloNumero(c.nombre) ? (orig || 'Colección') : c.nombre, cuenta: c, coleccion: esCol, balance: saldo, buros: bs, datos: datos, atrasos: atr,
        acreedor_original: orig, aparte: [], origenes: [{ buros: bs, acreedor: orig, abierta: fechaISO(d0.abierta) }], tipo: tipoCuenta(c, d0) });
    });
    grupos.forEach(function (g) {
      g.buros = BUROS.filter(function (b) { return g.buros.indexOf(b) !== -1; });
      var orig = bonito(g.acreedor_original.replace(/^\d+\s+/, ''));
      g.titulo = bonito(g.nombre) + (g.coleccion && orig && norm(orig) !== norm(bonito(g.nombre)) ? ' / ' + orig : '');
      g.acreedor = orig;
      g.categoria = categoria(g.cuenta, g.buros.map(function (b) { return g.datos[b]; }));
      if (g.coleccion) g.categoria = 'coleccion';
    });
    return grupos;
  }

  // Un valor que difiere entre burós: «Experian pone X» o «cada buró da …»
  function diferencia(g, campo, fmt, que) {
    var bs = g.buros.filter(function (b) { return g.datos[b] && g.datos[b][campo] != null && g.datos[b][campo] !== ''; });
    if (bs.length < 2) return null;
    var vals = {}; bs.forEach(function (b) { var v = fmt(g.datos[b][campo]); if (v) (vals[v] = vals[v] || []).push(b); });
    var ks = Object.keys(vals); if (ks.length < 2) return null;
    if (ks.length === bs.length && bs.length >= 3) return 'cada buró da ' + que.distinta;
    var raro = ks.filter(function (k) { return vals[k].length === 1; })[0] || ks[ks.length - 1];
    var otro = ks.filter(function (k) { return k !== raro; })[0];
    return que.uno(burosTxt(vals[raro]), raro, otro, vals[otro].length > 1 ? 'los otros burós' : burosTxt(vals[otro]));
  }
  function textoCuenta(g, rep) {
    var ds = g.buros.map(function (b) { return g.datos[b]; });
    var lim = 0; ds.forEach(function (d) { lim = Math.max(lim, monto(d.limite)); });
    var abierta = ds.some(function (d) { return /open/i.test(d.estado || ''); });
    var a30 = 0; g.buros.forEach(function (b) { var a = g.atrasos[b]; if (a) a30 = Math.max(a30, (a[30] || 0) + (a[60] || 0) + (a[90] || 0)); });
    // Para el resumen: lo que reporta la mayoría de los burós (la moda), no el máximo
    var atrMax = {}; [30, 60, 90].forEach(function (k) {
      var c = {}; g.buros.forEach(function (b) { var a = g.atrasos[b]; if (a && a[k]) c[a[k]] = (c[a[k]] || 0) + 1; });
      var ks = Object.keys(c).sort(function (x, z) { return c[z] - c[x] || Number(x) - Number(z); }); atrMax[k] = ks.length ? Number(ks[0]) : 0;
    });
    var cerro = /grantor|cancel/i.test(ds.map(function (d) { return d.comentarios || ''; }).join(' '));
    var fCierre = null; ds.forEach(function (d) { var f = fechaISO(d.cerrada); if (f && (!fCierre || f > fCierre)) fCierre = f; });
    var uso = abierta && lim > 0 && /tarjeta/.test(g.tipo) ? Math.round(g.balance / lim * 100) : null;
    var atrTxt = function () {
      var p = []; [30, 60, 90].forEach(function (k) { if (atrMax[k]) p.push(atrMax[k] === 1 ? 'un atraso de ' + k + ' días' : atrMax[k] + ' atrasos de ' + k + ' días'); });
      return y(p);
    };
    var t;
    if (g.categoria === 'coleccion') t = 'Colección de ' + dinero(g.balance) + (g.acreedor && norm(g.acreedor) !== norm(bonito(g.nombre)) ? ' de ' + g.acreedor : '') + '.';
    else if (g.categoria === 'chargeoff') t = 'Charge-off con ' + dinero(g.balance) + ' de balance' + (lim ? ' sobre un límite de ' + dinero(lim) : '') + '.';
    else if (g.categoria === 'reposesion') t = 'Reposesión con ' + dinero(g.balance) + ' de balance.';
    else if (abierta) t = 'Está abierta y al día' + (a30 ? ', pero tiene ' + atrTxt() : '') + (g.balance ? ' y un balance de ' + dinero(g.balance) + (lim ? ' sobre un límite de ' + dinero(lim) : '') + (uso != null ? ' (' + uso + '% de uso)' : '') : '') + '.';
    else t = (cerro ? 'La cerró el banco' + (fCierre ? ' en ' + mesAnio(fCierre) : '') : 'Está cerrada') + (g.balance ? ' con ' + dinero(g.balance) + ' de balance' : '') + (a30 ? ' y ' + atrTxt() : '') + '.';

    var dif = [];
    var mes = function (v) { var f = fechaISO(v); return f ? f.slice(0, 7) : ''; };
    var fAct = diferencia(g, 'ultima_actividad', mes, { distinta: 'una fecha de última actividad distinta', uno: function (b, v, o, ob) { return b + ' muestra la última actividad en ' + mesAnio(v + '-01') + ' y ' + ob + ' en ' + MES[Number(o.slice(5, 7)) - 1] + (o.slice(0, 4) !== v.slice(0, 4) ? ' de ' + o.slice(0, 4) : ''); } });
    if (fAct) dif.push(fAct);
    var alto = diferencia(g, 'saldo_maximo', function (v) { return dinero(monto(v)); }, { distinta: 'un alto balance distinto', uno: function (b, v, o, ob) { return v === '$0' ? b + ' pone el alto balance en $0' : b + ' reporta el alto balance en ' + v + (ob === 'los otros burós' ? ' y los otros burós en ' + o : ' en vez de ' + o); } });
    if (alto) dif.push(alto);
    var est = diferencia(g, 'estado', function (v) { return /open/i.test(v) ? 'abierta' : /closed/i.test(v) ? 'cerrada' : ''; }, { distinta: 'un estado distinto', uno: function (b, v, o, ob) { return (ob === 'los otros burós' ? ob + ' la tienen ' + o : ob + ' la tiene ' + o) + ' y ' + b + ' ' + v; } });
    if (est) dif.push(est);
    // Atrasos: un buró sin ningún atraso en una cuenta con atrasos en los demás, y luego el que marca más
    var conDato = g.buros.filter(function (b) { return g.atrasos[b]; });
    var suma = function (b) { var a = g.atrasos[b]; return (a[30] || 0) + (a[60] || 0) + (a[90] || 0); };
    var ceros = conDato.filter(function (b) { return !suma(b); });
    if (ceros.length && ceros.length < conDato.length) { dif.push(burosTxt(ceros) + ' no reporta' + (ceros.length > 1 ? 'n' : '') + ' ningún atraso'); conDato = conDato.filter(function (b) { return ceros.indexOf(b) === -1; }); }
    [90, 60, 30].some(function (k) {
      if (conDato.length < 2) return true;
      var vals = conDato.map(function (b) { return g.atrasos[b][k] || 0; });
      var max = Math.max.apply(null, vals), min = Math.min.apply(null, vals);
      if (max === min) return false;
      var bMax = conDato.filter(function (b) { return (g.atrasos[b][k] || 0) === max; });
      var otros = conDato.filter(function (b) { return bMax.indexOf(b) === -1; });
      var vOtros = otros.map(function (b) { return g.atrasos[b][k] || 0; });
      var iguales = vOtros.every(function (v) { return v === vOtros[0]; });
      var cuanto = function (n) { return n === 0 ? 'ninguno' : String(n); };
      dif.push(burosTxt(bMax) + ' marca' + (bMax.length > 1 ? 'n ' : ' ') + max + (max === 1 ? ' atraso' : ' atrasos') + ' de ' + k + ' días contra ' +
        (iguales ? cuanto(vOtros[0]) + ' en ' + burosTxt(otros) : otros.map(function (b) { return cuanto(g.atrasos[b][k] || 0) + ' en ' + BN[b]; }).join(' y ')));
      return true;
    });
    // La misma deuda reportada aparte por otro buró
    if (g.origenes.length > 1) {
      var o2 = g.origenes[1], o1 = g.origenes[0];
      var ap = burosTxt(o2.buros) + ' la reporta aparte con otro número de cuenta';
      if (o1.abierta && o2.abierta && o1.abierta.slice(0, 7) !== o2.abierta.slice(0, 7)) ap += ', otra fecha de apertura (' + mesAnio(o2.abierta) + ' contra ' + mesAnio(o1.abierta) + ')';
      if (o2.acreedor && norm(o2.acreedor) !== norm(o1.acreedor || '')) ap += ' y el acreedor «' + bonito(o2.acreedor) + '»';
      dif.push(ap);
    }
    var faltan = BUROS.filter(function (b) { return g.buros.indexOf(b) === -1; });
    if (faltan.length && faltan.length < 3) dif.push('no aparece en ' + burosTxt(faltan));
    if (dif.length) { var u = frases(dif); t += ' ' + u.charAt(0).toUpperCase() + u.slice(1) + '.'; }
    return t;
  }

  function estadoPago(t) {
    t = String(t || ''); var m;
    if (!t) return '';
    if (/collection|charge/i.test(t)) return 'Colección / charge-off';
    if ((m = t.match(/late\s*(\d+)/i))) return 'Atrasado ' + m[1] + ' días';
    if (/current|pays as agreed/i.test(t)) return 'Al día';
    if (/repossess/i.test(t)) return 'Reposesión';
    return t;
  }
  // Tabla por buró de una cuenta: las filas que difieren entre burós quedan marcadas
  function tablaCuenta(g) {
    var F = [['Estado', function (d) { return /open/i.test(d.estado || '') ? 'Abierta' : /closed/i.test(d.estado || '') ? 'Cerrada' : (d.estado || ''); }],
      ['Estado del pago', function (d) { return estadoPago(d.estado_pago); }],
      ['Balance', function (d) { return d.saldo != null && d.saldo !== '' ? dinero(monto(d.saldo)) : ''; }],
      ['Límite', function (d) { return monto(d.limite) ? dinero(monto(d.limite)) : ''; }],
      ['Alto balance', function (d) { return d.saldo_maximo != null && d.saldo_maximo !== '' ? dinero(monto(d.saldo_maximo)) : ''; }],
      ['Apertura', function (d) { return fechaCorta(fechaISO(d.abierta)); }],
      ['Última actividad', function (d) { return fechaCorta(fechaISO(d.ultima_actividad)); }],
      ['Cierre', function (d) { return fechaCorta(fechaISO(d.cerrada)); }],
      ['Acreedor original', function (d) { return d.acreedor_original ? bonito(d.acreedor_original) : ''; }]];
    var filas = F.map(function (f) {
      var v = {}; BUROS.forEach(function (b) { v[b] = g.datos[b] ? f[1](g.datos[b]) : null; });
      var llenos = BUROS.filter(function (b) { return v[b]; }).map(function (b) { return v[b]; });
      if (!llenos.length) return null;
      var cmp = /Apertura|actividad|Cierre/.test(f[0]) ? llenos.map(function (x) { return x.slice(3); }) : llenos;
      var difiere = g.buros.length > 1 && cmp.some(function (x) { return x !== cmp[0]; }) || (g.buros.length > 1 && llenos.length < g.buros.length && llenos.length > 0 && f[0] !== 'Cierre' && f[0] !== 'Límite');
      return { etiqueta: f[0], valores: v, difiere: !!difiere };
    }).filter(Boolean);
    var hayAtr = g.buros.some(function (b) { return g.atrasos[b]; });
    if (hayAtr) {
      var v = {}; BUROS.forEach(function (b) { var a = g.atrasos[b]; v[b] = g.datos[b] && a ? (a[30] || 0) + ' / ' + (a[60] || 0) + ' / ' + (a[90] || 0) : null; });
      var ll = BUROS.filter(function (b) { return v[b]; }).map(function (b) { return v[b]; });
      filas.push({ etiqueta: 'Atrasos 30 / 60 / 90', valores: v, difiere: ll.some(function (x) { return x !== ll[0]; }) });
    }
    return filas;
  }

  // Datos personales: variantes por buró y las palabras mal escritas (TISH / TIGH / TECH)
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    var m = []; for (var i = 0; i <= a.length; i++) { m[i] = [i]; for (var j = 1; j <= b.length; j++) m[i][j] = i ? Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : j; }
    return m[a.length][b.length];
  }
  // Palabras mal escritas: las que no reporta todo buró y se parecen a otra (TIGH ↔ TISH, GUIAN ↔ GUINAN)
  function palabrasMal(porBuro, ignorar) {
    var bs = Object.keys(porBuro), donde = {};
    bs.forEach(function (b) { norm(porBuro[b]).split(' ').forEach(function (w) { if (w.length >= 4 && !/\d/.test(w) && !(ignorar || {})[w]) (donde[w] = donde[w] || {})[b] = true; }); });
    var L = Object.keys(donde), parecida = function (a, b) { return (lev(a, b) <= 2 && Math.min(a.length, b.length) >= 4) || (b.length > a.length + 3 && b.indexOf(a) !== -1) || (a.length > b.length + 3 && a.indexOf(b) !== -1); };
    var todos = function (w) { return Object.keys(donde[w]).length === bs.length; };
    var out = [];
    L.forEach(function (w) {
      if (todos(w)) return;
      var pares = L.filter(function (z) { return z !== w && parecida(w, z); });
      if (!pares.length) return;
      var ok = pares.filter(todos).sort(function (a, b) { return a.length - b.length; })[0] || null;
      out.push({ palabra: w, buros: BUROS.filter(function (b) { return donde[w][b]; }), correcta: ok });
    });
    return out;
  }
  var CALLES = { DR: 1, CIR: 1, ST: 1, AVE: 1, APT: 1, TX: 1, RD: 1, LN: 1, CT: 1, BLVD: 1, HWY: 1, WAY: 1, PKWY: 1 };
  function personalDe(rep) {
    var P = rep.personal || {};
    var hay = BUROS.filter(function (b) { return P[b] && Object.keys(P[b]).length; });
    var nom = {}, dir = {}, prev = {};
    hay.forEach(function (b) { nom[b] = (P[b].nombre || '') + ' ' + (P[b].aka || ''); dir[b] = (P[b].direccion || '') + ' ' + (P[b].direcciones_previas || ''); prev[b] = P[b].direcciones_previas || ''; });
    var malNom = hay.length > 1 ? palabrasMal(nom) : [], malDir = hay.length > 1 ? palabrasMal(dir, CALLES) : [];
    var actual = {}; hay.forEach(function (b) { actual[b] = P[b].direccion || ''; });
    var conApt = hay.filter(function (b) { return /\b(APT|UNIT|STE|#)\b/i.test(actual[b]); });
    var sinApt = conApt.length ? hay.filter(function (b) { return conApt.indexOf(b) === -1 && actual[b]; }) : [];
    var soloPrevia = malDir.length && malDir.every(function (m) { return m.buros.every(function (b) { return norm(prev[b]).split(' ').indexOf(m.palabra) !== -1; }); });
    var partes = [];
    if (malNom.length) {
      var porB = BUROS.map(function (b) { var ws = malNom.filter(function (m) { return m.buros.indexOf(b) !== -1; }).map(function (m) { return m.palabra; }); return ws.length ? BN[b] + ' lo tiene como ' + y(ws) : null; }).filter(Boolean);
      partes.push('Tu nombre sale escrito de varias formas: ' + frases(porB) + '.');
    }
    if (malDir.length) {
      var grupos = {}; malDir.forEach(function (m) { var k = m.correcta || ''; (grupos[k] = grupos[k] || []).push(m.palabra + ' (' + burosTxt(m.buros) + ')'); });
      partes.push((soloPrevia ? 'En tu dirección anterior' : 'En tus direcciones') + ' aparece ' + frases(Object.keys(grupos).map(function (k) { return y(grupos[k]) + (k ? ' en vez de ' + k : ''); })) + '.');
    }
    if (sinApt.length) partes.push(burosTxt(sinApt) + ' no tiene' + (sinApt.length > 1 ? 'n' : '') + ' el número de apartamento en tu dirección actual.');
    var palN = malNom.map(function (m) { return m.palabra; }), palD = malDir.map(function (m) { return m.palabra; });
    var filas = [['Nombre', 'nombre'], ['También conocido como', 'aka'], ['Dirección actual', 'direccion'], ['Direcciones anteriores', 'direcciones_previas'], ['Empleador', 'empleador']].map(function (f) {
      var v = {}; BUROS.forEach(function (b) { v[b] = P[b] ? (P[b][f[1]] || '') : null; });
      var ll = BUROS.filter(function (b) { return v[b]; });
      if (!ll.length) return null;
      var malas = f[1] === 'empleador' ? [] : (/direc/.test(f[1]) ? palD : palN);
      return { etiqueta: f[0], valores: v, difiere: ll.some(function (b) { return norm(v[b]).split(' ').some(function (w) { return malas.indexOf(w) !== -1; }); }) || (f[1] === 'direccion' && sinApt.length > 0), resaltar: malas };
    }).filter(Boolean);
    return { texto: partes.join(' ') || 'Tus datos personales coinciden en los 3 burós.', nombres_mal: palN, direcciones_mal: palD, dir_anterior: !!soloPrevia, sin_apartamento: sinApt, tabla: filas };
  }

  // Consultas: cuáles corresponden a cuentas que tienes, grupos por fecha y las nuevas
  var AUTO = /AUTO|CDJR|CHRYSLER|STELLANTIS|TOYOTA|TOYO|HYUND|HONDA|NISSAN|FORD|CHEVR|KIA|NOWCOM|WESTLAKE|ALLY|SANTANDER|EXETER|AMERICREDI|AMERICANCR|\bCPS\b|CONSUMER PORTFOLIO|GLOBAL ?LEND|REGIONALAC|VANDERGRIFF|VANDRG|FLAGSHIP|700|CARMAX|CREDIT ACCEPT|MOTOR|CAR\b|DEALER/;
  function claveEmpresa(nombre) {
    var ws = norm(nombre).replace(/\bCAPITAL\b/g, 'CAP').split(' ').filter(function (w) { return !/^(BANK|BK|NA|CORP|LLC|INC|CO|FINANCIAL|FINANCE|SVC|SVCS|SERVICES|THE|USA|N)$/.test(w); });
    if (!ws.length) return '';
    return ws[0].length < 4 && ws[1] ? ws[0] + ws[1] : ws[0];
  }
  function consultasInfo(rep, fechaRep) {
    var cons = consultasDe(rep);
    var cuentas = (rep.cuentas || []).map(function (c) {
      var fs = BUROS.map(function (b) { return c.buros[b] && fechaISO(c.buros[b].abierta); }).filter(Boolean).sort();
      return { nombre: c.nombre, clave: claveEmpresa(c.nombre), desde: fs[0], hasta: fs[fs.length - 1] };
    }).filter(function (c) { return c.clave && c.desde; });
    cons.forEach(function (q) {
      var k = norm(q.empresa).replace(/CAPITAL/g, 'CAP').replace(/ /g, '');
      var c = q.fecha && cuentas.filter(function (c) { return k.indexOf(c.clave) !== -1 && dias(q.fecha, c.desde) >= -45 && dias(q.fecha, c.hasta) <= 5; })[0];
      q.cuenta = c ? bonito(c.nombre) : null;
    });
    var conCuenta = cons.filter(function (q) { return q.cuenta; });
    var porFecha = {}; cons.forEach(function (q) { if (q.fecha) (porFecha[q.fecha] = porFecha[q.fecha] || []).push(q); });
    var grupos = Object.keys(porFecha).filter(function (f) { return porFecha[f].length >= 5; }).sort().map(function (f) {
      var autos = porFecha[f].filter(function (q) { return AUTO.test(norm(q.empresa)); }).length;
      return { fecha: f, n: porFecha[f].length, autos: autos * 2 >= porFecha[f].length };
    });
    var ref = fechaISO(fechaRep) || null;
    var nuevas = ref ? cons.filter(function (q) { return q.fecha && dias(ref, q.fecha) >= 0 && dias(ref, q.fecha) <= 30; }) : [];
    var t = 'Tienes ' + cons.length + (cons.length === 1 ? ' consulta.' : ' consultas.');
    if (conCuenta.length) {
      var porCuenta = {}; conCuenta.forEach(function (q) { var k = q.cuenta; if (!porCuenta[k]) porCuenta[k] = q.fecha; });
      t += ' Solo ' + conCuenta.length + ' corresponde' + (conCuenta.length === 1 ? '' : 'n') + ' a cuentas que tienes (' + y(Object.keys(porCuenta).map(function (k) { return k + ' del ' + fechaCorta(porCuenta[k]); })) + ').';
    } else if (cons.length) t += ' Ninguna corresponde a una cuenta abierta en tu reporte.';
    if (grupos.length) {
      var todosAutos = grupos.every(function (g) { return g.autos; });
      t += ' ' + (todosAutos ? 'La mayoría vienen de concesionarios de carros: ' : 'Hay muchas el mismo día: ') + y(grupos.map(function (g) { return g.n + ' el ' + fechaCorta(g.fecha); })) + '.';
    }
    if (nuevas.length) t += ' Hay ' + (nuevas.length === 1 ? '1 nueva' : nuevas.length + ' nuevas') + ' del ' + y(nuevas.map(function (q) { return fechaCorta(q.fecha); }).filter(function (x, i, a) { return a.indexOf(x) === i; })) + ' (' + y(nuevas.map(function (q) { return bonito(q.empresa); })) + ').';
    var disp = cons.length - conCuenta.length;
    if (disp > 0) t += ' ' + (conCuenta.length ? 'Las ' + disp + ' sin cuenta se pueden disputar.' : 'Todas se pueden disputar.');
    return { texto: t, total: cons.length, con_cuenta: conCuenta.length, disputables: disp, lista: cons };
  }

  // Cuentas positivas y uso de las tarjetas
  function lineasDe(rep, grupos) {
    var pos = (rep.cuentas || []).filter(function (c) { return !c.negativa && BUROS.some(function (b) { return c.buros[b] && /open/i.test(c.buros[b].estado || ''); }); });
    var desc = pos.map(function (c) {
      var bs = BUROS.filter(function (b) { return c.buros[b]; }), d = c.buros[bs[0]], tipo = tipoCuenta(c, d), n = bonito(c.nombre).split(' ')[0];
      var lim = 0; bs.forEach(function (b) { lim = Math.max(lim, monto(c.buros[b].limite)); });
      var solo = bs.length < 3 ? ', solo en ' + burosTxt(bs) : '';
      if (tipo === 'préstamo de carro') return 'el préstamo de carro con ' + n + (solo ? ' (' + solo.slice(2) + ')' : '');
      if (tipo === 'hipoteca') return 'la hipoteca con ' + n;
      if (tipo === 'renta') return n + ' (renta' + solo + ')';
      if (lim) return n + ' (' + dinero(lim) + ' de límite' + solo + ')';
      return n + (solo ? ' (' + solo.slice(2) + ')' : '');
    });
    // La tarjeta abierta con más uso, sea positiva o negativa
    var peor = null;
    (rep.cuentas || []).forEach(function (c) {
      BUROS.forEach(function (b) {
        var d = c.buros[b]; if (!d || !/open/i.test(d.estado || '') || !/revolv|credit card|charge account|line of credit/i.test((c.seccion || '') + ' ' + (d.tipo || ''))) return;
        var l = monto(d.limite); if (!l) return;
        var u = Math.round(monto(d.saldo) / l * 100);
        if (!peor || u > peor.uso) peor = { nombre: bonito(c.nombre), uso: u };
      });
    });
    var t = pos.length ? 'Tienes cuentas positivas al día: ' + y(desc) + '.' : 'Hoy no tienes cuentas abiertas al día que sumen a tu favor.';
    if (peor && peor.uso > 30) t += ' Lo que más pesa es ' + peor.nombre + ' al ' + peor.uso + '%: hay que bajarla por debajo del 10%.';
    else if (peor) t += ' Tus tarjetas están al ' + peor.uso + '% de uso o menos; mantenerlas por debajo del 10% suma puntos.';
    t += ' Conviene agregarte como usuario autorizado en una tarjeta con buen historial y no aplicar a créditos nuevos mientras trabajamos.';
    return { texto: t, positivas: pos.map(function (c) { var bs = BUROS.filter(function (b) { return c.buros[b]; }); return { cuenta: bonito(c.nombre), tipo: tipoCuenta(c, c.buros[bs[0]]), buros: bs }; }), mayor_uso: peor, resumen_corto: desc.map(function (x) { return x.replace(/^el /, '').replace(/ \(.*$/, '').replace(/ con .*$/, function (m) { return /carro/.test(x) ? '' : m; }); }) };
  }

  function elementosDe(per, grupos, ci, li) {
    var E = [];
    var pp = [];
    if (per.nombres_mal.length) pp.push('tu nombre sale escrito de varias formas (' + y(per.nombres_mal) + ')');
    if (per.direcciones_mal.length) pp.push((per.dir_anterior ? 'la dirección anterior' : 'tu dirección') + ' aparece como ' + y(per.direcciones_mal));
    if (per.sin_apartamento.length) pp.push(burosTxt(per.sin_apartamento) + ' no tiene tu número de apartamento');
    if (pp.length) E.push({ titulo: 'Actualizar información personal', texto: frases(pp) + '.' });
    if (grupos.length) {
      var cat = function (k) { return grupos.filter(function (g) { return g.categoria === k; }); };
      var nombres = function (L) { return y(L.map(function (g) { return g.titulo; })); };
      var p = [];
      if (cat('chargeoff').length) p.push(nombres(cat('chargeoff')) + ' (charge-off)');
      var col = cat('coleccion');
      if (col.length === 1) p.push('una colección' + (col[0].acreedor ? ' de ' + col[0].acreedor + ' con ' + bonito(col[0].nombre) : ' con ' + bonito(col[0].nombre)));
      else if (col.length) p.push(col.length + ' colecciones (' + nombres(col) + ')');
      if (cat('reposesion').length) p.push('una reposesión (' + nombres(cat('reposesion')) + ')');
      if (cat('atrasos').length) p.push('atrasos en ' + nombres(cat('atrasos')));
      if (cat('otra').length) p.push(nombres(cat('otra')));
      var tot = grupos.reduce(function (a, g) { return a + g.balance; }, 0);
      E.push({ titulo: grupos.length + (grupos.length === 1 ? ' cuenta negativa' : ' cuentas negativas'), texto: frases(p) + '.' + (tot ? ' Suman ' + dinero(tot) + ' de deuda reportada.' : '') });
    }
    if (ci.total) E.push({ titulo: 'Inquiries', texto: ci.total + ' consultas' + (ci.con_cuenta ? '; solo ' + ci.con_cuenta + ' corresponde' + (ci.con_cuenta === 1 ? '' : 'n') + ' a cuentas que tienes. Las otras ' + ci.disputables + ' se pueden disputar.' : '; todas se pueden disputar.') });
    var lt = li.positivas.length ? 'tienes cuentas al día (' + y(li.positivas.map(function (c) { return c.tipo === 'préstamo de carro' ? 'préstamo de carro' : c.cuenta.split(' ')[0]; })) + ')' : 'hoy no tienes cuentas positivas abiertas';
    if (li.mayor_uso && li.mayor_uso.uso > 30) lt += ', pero ' + li.mayor_uso.nombre + ' está al ' + li.mayor_uso.uso + '% de su límite. Hay que bajar ese balance y agregar líneas positivas.';
    else lt += '. Hay que agregar líneas positivas para que tu puntaje suba más rápido.';
    E.push({ titulo: 'Líneas de crédito', texto: lt });
    return E;
  }

  function analisis(rep) {
    corregirNegativas(rep);
    var neg = negativasDe(rep), cons = consultasDe(rep), err = erroresDe(rep);
    var grupos = gruposNegativos(rep), per = personalDe(rep), ci = consultasInfo(rep, rep.fecha_reporte || rep.fecha), li = lineasDe(rep, grupos);
    // La lista de negativas une las colecciones repetidas (misma deuda en otro buró)
    neg = grupos.map(function (g) { return { cuenta: g.titulo, acreedor_original: g.acreedor, balance: g.balance, buros: g.buros, tipo: tipoNegativa(g.cuenta, g.datos[g.buros[0]] || {}), estado: '' }; });
    return {
      formato: 2,
      fecha_reporte: rep.fecha_reporte || rep.fecha || null, puntajes: rep.puntajes || {},
      negativas: neg, consultas: ci.lista, errores: err, positivo: positivoDe(rep), plan: planDe(neg, cons, err),
      elementos: elementosDe(per, grupos, ci, li),
      personal: { texto: per.texto, tabla: per.tabla },
      detalle: grupos.map(function (g) { return { titulo: g.titulo, tipo: g.tipo, buros: g.buros, balance: g.balance, texto: textoCuenta(g, rep), tabla: tablaCuenta(g) }; }),
      consultas_info: { texto: ci.texto, total: ci.total, con_cuenta: ci.con_cuenta, disputables: ci.disputables },
      lineas: { texto: li.texto, positivas: li.positivas },
      totales: { negativas: neg.length, balance: neg.reduce(function (a, c) { return a + c.balance; }, 0), consultas: cons.length, errores: err.nombres.length + err.direcciones.length }
    };
  }

  /* Compara el reporte de antes con el nuevo: lo que ya no aparece en un buró se eliminó de ese buró */
  function ronda(antes, despues, crc, inicial) {
    if (antes && antes.cuentas) corregirNegativas(antes); if (despues) corregirNegativas(despues);
    var out = { fecha_antes: antes ? (antes.fecha_reporte || antes.fecha || null) : null, fecha_despues: despues.fecha_reporte || despues.fecha || null,
      antes: { puntajes: (antes && antes.puntajes) || {} }, despues: { puntajes: despues.puntajes || {} }, eliminadas: [], corregidas: [], consultas_eliminadas: [], personal_corregido: [] };
    if (antes && antes.cuentas) {
      var nuevas = {}, porNombre = {};
      (despues.cuentas || []).forEach(function (c) { nuevas[claveCuenta(c)] = c; (porNombre[claveNombre(c)] = porNombre[claveNombre(c)] || []).push(c); });
      (antes.cuentas || []).filter(function (c) { return c.negativa; }).forEach(function (c) {
        var n = nuevas[claveCuenta(c)] || ((porNombre[claveNombre(c)] || []).length === 1 ? porNombre[claveNombre(c)][0] : null);
        var elim = [], corr = [];
        BUROS.forEach(function (b) {
          var d = c.buros[b]; if (!d || !d.negativa) return;
          if (!n || !n.buros[b]) elim.push(b);
          else if (!n.buros[b].negativa) corr.push(b);
        });
        if (elim.length) out.eliminadas.push({ cuenta: c.nombre, buros: elim, balance: Math.max.apply(null, elim.map(function (b) { return monto(c.buros[b].saldo); }).concat([0])) });
        if (corr.length) out.corregidas.push({ cuenta: c.nombre, buros: corr });
      });
      var qn = {};
      (despues.consultas || []).forEach(function (q) { qn[claveConsulta(q)] = true; });
      (antes.consultas || []).forEach(function (q) { if (!qn[claveConsulta(q)]) out.consultas_eliminadas.push({ empresa: q.acreedor || 'Consulta', fecha: fechaISO(q.fecha), buro: q.buro || null }); });
      var ea = erroresDe(antes), ed = erroresDe(despues), sigue = {};
      ed.nombres.concat(ed.direcciones).forEach(function (x) { x.buros.forEach(function (b) { sigue[norm(x.valor) + '|' + b] = true; }); });
      ea.nombres.concat(ea.direcciones).forEach(function (x) {
        var bs = x.buros.filter(function (b) { return !sigue[norm(x.valor) + '|' + b] && (despues.personal || {})[b]; });
        if (bs.length) out.personal_corregido.push({ valor: x.valor, buros: bs });
      });
    }
    // Lo que Credit Repair Cloud marca como eliminado se suma (sin repetir)
    if (crc) {
      var ya = {};
      out.eliminadas.forEach(function (e) { e.buros.forEach(function (b) { ya[claveNombre({ nombre: e.cuenta }) + '|' + b] = true; }); });
      out.consultas_eliminadas.forEach(function (q) { ya['Q' + claveNombre({ nombre: q.empresa }) + '|' + q.buro] = true; });
      (crc.eliminadas || []).forEach(function (e) {
        var bs = e.buros.filter(function (b) { return !ya[claveNombre({ nombre: e.cuenta }) + '|' + b]; });
        if (!bs.length) return;
        var prev = out.eliminadas.filter(function (x) { return claveNombre({ nombre: x.cuenta }) === claveNombre({ nombre: e.cuenta }); })[0];
        if (prev) bs.forEach(function (b) { if (prev.buros.indexOf(b) === -1) prev.buros.push(b); });
        else out.eliminadas.push({ cuenta: e.cuenta, buros: bs, balance: 0 });
      });
      (crc.corregidas || []).forEach(function (e) {
        if (!out.corregidas.some(function (x) { return parecido(x.cuenta, e.cuenta); })) out.corregidas.push({ cuenta: e.cuenta, buros: e.buros });
      });
      (crc.consultas || []).forEach(function (q) { if (!ya['Q' + claveNombre({ nombre: q.empresa }) + '|' + q.buro]) out.consultas_eliminadas.push({ empresa: q.empresa, fecha: q.fecha || null, buro: q.buro }); });
      if (!antes && crc.puntajes_antes) out.antes.puntajes = crc.puntajes_antes;
    }
    // «Antes» puede ser un reporte 3B completo o lo que se leyó del análisis anterior (PDF de AVA)
    // Solo hay «antes» si de verdad se leyeron sus cuentas (una lista vacía de un PDF mal leído no cuenta como 0)
    var det = !!(antes && (antes.cuentas || (antes.negativas_lista && antes.negativas_lista.length)));
    var negAntes = !det ? [] : antes.cuentas ? negativasDe(antes) : antes.negativas_lista, negDesp = negativasDe(despues);
    var consAntes = !det ? null : antes.cuentas ? (antes.consultas || []).length : (antes.consultas_lista && antes.consultas_lista.length ? antes.consultas_lista.length : antes.total_consultas);
    var regs = function (lista) { return lista.reduce(function (a, c) { return a + c.buros.length; }, 0); };
    // Balance de lo eliminado: se busca la cuenta en el reporte o el análisis de antes aunque el nombre cambie
    out.eliminadas.forEach(function (e) {
      if (e.balance) return;
      var m = negAntes.filter(function (c) { return parecido(c.cuenta, e.cuenta); })[0];
      if (m) { e.balance = m.balance || 0; if (!e.acreedor_original && m.acreedor_original) e.acreedor_original = m.acreedor_original; }
    });
    var contadas = {};
    out.numeros = {
      eliminados: regs(out.eliminadas) + out.consultas_eliminadas.length + regs(out.personal_corregido),
      negativas_antes: det ? regs(negAntes) : null, negativas_despues: regs(negDesp),
      cuentas_antes: det ? negAntes.length : null, cuentas_despues: negDesp.length,
      consultas_antes: consAntes != null ? consAntes : null, consultas_despues: (despues.consultas || []).length,
      // La deuda de una misma cuenta cuenta una sola vez aunque salga con dos nombres
      deuda_eliminada: out.eliminadas.reduce(function (a, e) {
        var m = negAntes.filter(function (c) { return parecido(c.cuenta, e.cuenta); })[0], k = m ? m.cuenta : e.cuenta;
        if (contadas[k]) return a; contadas[k] = true; return a + (Number(e.balance) || 0);
      }, 0)
    };
    var suben = BUROS.map(function (b) { var a = Number(out.antes.puntajes[b]), d = Number(out.despues.puntajes[b]); return a && d ? d - a : null; }).filter(function (x) { return x != null; });
    out.numeros.puntos = suben.length ? suben.reduce(function (a, x) { return a + x; }, 0) : null;
    // Avance desde el primer reporte del cliente (si es otro distinto al de antes)
    if (inicial && inicial !== antes && inicial.puntajes) {
      var negIni = negativasDe(inicial);
      out.inicio = { fecha: inicial.fecha_reporte || inicial.fecha || null, puntajes: inicial.puntajes,
        negativas: regs(negIni), cuentas: negIni.length, consultas: (inicial.consultas || []).length };
    }
    // Sin «antes» confiable se compara contra el primer reporte del cliente, nunca contra 0
    if (out.numeros.negativas_antes == null && out.inicio) {
      out.numeros.negativas_antes = out.inicio.negativas; out.numeros.cuentas_antes = out.inicio.cuentas;
      if (out.numeros.consultas_antes == null) out.numeros.consultas_antes = out.inicio.consultas;
      out.numeros.desde_inicio = true;
    }
    out.errores_pendientes = erroresDe(despues);
    out.pendientes = negDesp;
    out.consultas_pendientes = consultasDe(despues);
    return out;
  }

  /* ---------- Resumen de la ronda de Credit Repair Cloud («Reimport Summary») ----------
     Cada cuenta o consulta es un bloque: el nombre arriba a la izquierda y debajo las filas «Account #»,
     «Results (New Import)», «Re-import As»… con una columna por buró. En Credit Repair Cloud las columnas van
     en este orden: Equifax, TransUnion y Experian (los logos son imágenes, no texto). */
  var BURO_TXT = { transunion: /trans\s*union/i, experian: /experian/i, equifax: /equifax/i };
  function buroTexto(t) { for (var b in BURO_TXT) if (BURO_TXT[b].test(t)) return b; return null; }
  var COLS_CRC = ['equifax', 'transunion', 'experian'];
  var ETIQUETAS_CRC = /^(Bureau|Account #|Status on Previous|Report|Action Taken|Dispute Reason|Results \(New Import\)|Re-import As|In|Dispute|Your Credit Scores|Credit Score Factor Updates|Summary of Changes|Deleted|Updated to Positive|Updated to Negative|Added)$/i;
  function leerCRC(L) {
    var texto = L.map(function (l) { return l.texto; }).join('\n');
    var out = { eliminadas: [], consultas: [], corregidas: [], totales: null, lineas: L.length };
    out.valido = /reimport|re-import|results \(new import\)|summary of changes/i.test(texto);
    // Columnas: se toman de las filas con datos; los valores caen unos 15 puntos a la derecha del número de cuenta
    var xs = [];
    L.forEach(function (l) { if (/^(Account #|Results \(New Import\)|Re-import As|Dispute Reason)$/.test(l.segs[0].t)) l.segs.slice(1).forEach(function (s) { xs.push(s.x); }); });
    xs.sort(function (a, b) { return a - b; });
    var grupos = [];
    xs.forEach(function (x) { var g = grupos[grupos.length - 1]; if (g && x - g.max < 40) { g.max = x; g.n++; } else grupos.push({ min: x, max: x, n: 1 }); });
    var centros = grupos.map(function (g) { return (g.min + g.max) / 2; });
    if (centros.length !== 3) centros = [191, 319, 448];
    function col(x) {
      var m = 0; for (var i = 1; i < 3; i++) if (Math.abs(x - centros[i]) < Math.abs(x - centros[m])) m = i;
      return COLS_CRC[m];
    }
    var item = null;
    function cerrar() {
      if (!item) return;
      var bs = Object.keys(item.res).filter(function (b) { return /deleted|removed/i.test(item.res[b]); });
      var pos = Object.keys(item.res).filter(function (b) { return /positive|repaired|updated/i.test(item.res[b]) && !/negative/i.test(item.res[b]); });
      var esConsulta = Object.keys(item.cuenta).some(function (b) { return /^inquiry$/i.test(item.cuenta[b]); });
      if (bs.length) {
        if (esConsulta) bs.forEach(function (b) { out.consultas.push({ empresa: item.nombre, buro: b, fecha: null }); });
        else out.eliminadas.push({ cuenta: item.nombre, buros: bs });
      }
      if (pos.length && !esConsulta) out.corregidas.push({ cuenta: item.nombre, buros: pos });
      item = null;
    }
    L.forEach(function (l, i) {
      var s0 = l.segs[0].t;
      // Totales de la primera página: la fila de números va encima de «Deleted | Updated to Positive | …»
      if (/^Deleted$/.test(s0) && l.segs.length >= 3 && /Updated to Positive/.test(l.texto) && L[i - 1]) {
        var nums = L[i - 1].segs.map(function (s) { return Number(s.t); });
        if (nums.every(function (x) { return !isNaN(x); })) out.totales = { eliminados: nums[0], positivos: nums[1], negativos: nums[2], nuevos: nums[3] };
        return;
      }
      // Nombre de un bloque: una sola palabra o frase a la izquierda que no es etiqueta
      if (l.segs.length === 1 && l.segs[0].x < 70 && !ETIQUETAS_CRC.test(s0) && L[i + 1] && /^Bureau$/.test(L[i + 1].segs[0].t)) { cerrar(); item = { nombre: s0, cuenta: {}, res: {} }; return; }
      if (!item) return;
      if (s0 === 'Account #') l.segs.slice(1).forEach(function (s) { var b = col(s.x); if (b) item.cuenta[b] = s.t; });
      if (s0 === 'Results (New Import)' || s0 === 'Re-import As') l.segs.slice(1).forEach(function (s) { var b = col(s.x); if (b && !item.res[b]) item.res[b] = s.t; });
    });
    cerrar();
    if (!out.eliminadas.length && !out.consultas.length) {
      // Otro formato: cualquier línea con «Deleted» y el buró escrito
      L.forEach(function (l) {
        if (!/\bdeleted\b/i.test(l.texto) || ETIQUETAS_CRC.test(l.segs[0].t)) return;
        var b = buroTexto(l.texto); if (b) out.eliminadas.push({ cuenta: l.segs[0].t, buros: [b] });
      });
    }
    return out;
  }

  /* ---------- Análisis anterior (el PDF de AVA): puntajes, cuentas negativas y consultas de entonces ---------- */
  var MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  function burosAbrev(t) {
    var out = [];
    if (/\bTU\b|trans\s*union/i.test(t)) out.push('transunion');
    if (/\bEXP?\b|experian/i.test(t)) out.push('experian');
    if (/\bEQF?\b|\bEFX\b|equifax/i.test(t)) out.push('equifax');
    return out;
  }
  function leerAnalisis(L) {
    var texto = L.map(function (l) { return l.texto; }).join('\n');
    var r = { puntajes: {}, fecha: null, negativas: [], consultas: [], puntajes_dudosos: false };
    var fm = texto.match(/Fecha del reporte:\s*(\d{1,2}) de (\w+) de (\d{4})/i);
    if (fm && MESES[fm[2].toLowerCase()]) r.fecha = fm[3] + '-' + ('0' + MESES[fm[2].toLowerCase()]).slice(-2) + '-' + ('0' + fm[1]).slice(-2);
    else { var f2 = texto.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/); if (f2) r.fecha = fechaISO(f2[1]); }
    // Puntajes junto al nombre del buró
    L.forEach(function (l, i) {
      l.segs.forEach(function (s, j) {
        var b = buroTexto(s.t); if (!b || r.puntajes[b] || /^(Fecha|Empresa|Buró)$/.test(s.t)) return;
        var cand = [];
        var m = s.t.match(/\b([3-8]\d{2})\b/); if (m) cand.push(m[1]);
        if (l.segs[j + 1]) { var m2 = l.segs[j + 1].t.match(/^([3-8]\d{2})$/); if (m2) cand.push(m2[1]); }
        [L[i + 1], L[i + 2]].forEach(function (n) { if (n) n.segs.forEach(function (z) { var m3 = z.t.match(/^([3-8]\d{2})$/); if (m3 && Math.abs(z.x - s.x) < 60) cand.push(m3[1]); }); });
        var v = cand.map(Number).filter(function (x) { return x >= 300 && x <= 850; })[0];
        if (v) r.puntajes[b] = v;
      });
    });
    // Si los puntajes son una imagen, se toman de la frase «Con 591, 586 y 586…» (en orden TransUnion, Experian, Equifax)
    if (Object.keys(r.puntajes).length < 3) {
      var fr = texto.match(/\b([3-8]\d{2}),\s*([3-8]\d{2})\s*y\s*([3-8]\d{2})\b/);
      if (fr) { r.puntajes = { transunion: Number(fr[1]), experian: Number(fr[2]), equifax: Number(fr[3]) }; r.puntajes_dudosos = true; }
    }
    // Tablas: «Cuenta | Tipo | $835 | TU, EXP, EQF» y «10/27/2026 | Empresa | TransUnion»
    L.forEach(function (l) {
      var t = l.segs.map(function (s) { return s.t; });
      if (t.length >= 3 && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(t[0]) && buroTexto(t[t.length - 1])) { r.consultas.push({ fecha: fechaISO(t[0]), empresa: t.slice(1, -1).join(' '), buro: buroTexto(t[t.length - 1]) }); return; }
      if (t.length >= 3 && /^\$[\d,]+(\.\d\d)?$/.test(t[t.length - 2]) && burosAbrev(t[t.length - 1]).length) {
        r.negativas.push({ cuenta: t[0], acreedor_original: t.length > 3 ? t.slice(1, -2).join(' ') : '', balance: monto(t[t.length - 2]), buros: burosAbrev(t[t.length - 1]) });
      }
    });
    var nc = texto.match(/Consultas[^:\n]*:\s*tienes\s+(\d+)/i);
    r.total_consultas = r.consultas.length || (nc ? Number(nc[1]) : null);
    r.valido = Object.keys(r.puntajes).length > 0 || r.negativas.length > 0;
    return r;
  }
  // Une dos nombres de acreedor aunque estén escritos distinto («Fst Premier» y «Premier Bankcard»)
  var COMUNES = /^(BANK|BANKCARD|CARD|CREDIT|FUNDING|LLC|INC|CORP|SERVICES|FINANCIAL|FIN|COLLECTION|COLLECTIONS|ACCOUNT|NA|N|A|THE|OF|AND|DE)$/;
  function palabras(s) { return norm(s).split(' ').filter(function (w) { return w.length >= 4 && !COMUNES.test(w); }); }
  function parecido(a, b) {
    var pa = palabras(a), pb = palabras(b);
    if (!pa.length || !pb.length) return norm(a).slice(0, 6) === norm(b).slice(0, 6);
    return pa.some(function (w) { return pb.some(function (z) { return z.indexOf(w) === 0 || w.indexOf(z) === 0; }); });
  }

  /* ---------- Estrategia de tradelines (crédito positivo) ---------- */
  function tarjetasDe(rep) {
    return (rep.cuentas || []).filter(function (c) {
      return !c.negativa && BUROS.some(function (b) { var d = c.buros[b]; return d && /open/i.test(d.estado || '') && monto(d.limite) > 0 && /revolv|credit card|line of credit|charge/i.test((c.seccion || '') + ' ' + (d.tipo || '')); });
    }).map(function (c) {
      var b = BUROS.filter(function (x) { return c.buros[x] && monto(c.buros[x].limite) > 0; })[0], d = c.buros[b];
      var lim = monto(d.limite), sal = monto(d.saldo);
      return { cuenta: c.nombre, limite: lim, saldo: sal, uso: lim ? Math.round(sal / lim * 100) : null, abierta: fechaISO(d.abierta) };
    }).sort(function (a, b) { return b.limite - a.limite; });
  }
  function dinero(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('en-US'); }
  var LINK_CS = 'https://www.creditstrong.com/options/?utm_medium=referral&utm_source=referral_rock&RR_WCID=97694BCE-AC63-4879-85D4-06DAE956272C&RR_WCID_TTL=396&REFERRALCODE=3INDIRATAGE00&utm_campaign=Refer+a+Friend';
  function estadoNeg(c) {
    var t = (c.estado || '') + ' ' + (c.tipo || '');
    if (/charge/i.test(t)) return 'Chargeoff';
    if (/collect/i.test(t)) return 'Colección';
    if (/repos/i.test(t)) return 'Reposesión';
    if (/late|delinq|past due|\b(30|60|90|120)\b/i.test(t)) return 'Pagos atrasados';
    return 'Cuenta negativa';
  }
  function lista3(xs) { return xs.length <= 1 ? (xs[0] || '') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1]; }
  // Estrategia de tradelines personalizada, con la estructura de la página de ejemplo (Maidelin)
  function tradelines(rep, opciones) {
    corregirNegativas(rep);
    opciones = opciones || {};
    var nombre = String(opciones.nombre || '').trim() || 'el cliente', pn = nombre.split(/\s+/)[0];
    var neg = negativasDe(rep), pos = positivoDe(rep), tjs = tarjetasDe(rep), tj = tjs[0] || null;
    var act = pos.abiertas, n1 = neg.length === 1;
    var cuentas = neg.map(function (c) { return { cuenta: c.cuenta, estado: estadoNeg(c), balance: c.balance || 0, buros: c.buros || [] }; });
    var nombresNeg = lista3(cuentas.map(function (c) { return c.cuenta + (n1 ? ' (' + c.estado.toLowerCase() + ')' : ''); }));
    var pilares = 'Usuario Autorizado, CreditStrong (Plan Installment) y Experian Boost';
    var tjTxt = tj ? ', incluida su tarjeta ' + tj.cuenta : '';
    var intro;
    if (neg.length && !act) intro = 'Actualmente cuenta con ' + (n1 ? 'una única cuenta negativa, ' + nombresNeg + ', la cual se encuentra' : neg.length + ' cuentas negativas (' + nombresNeg + '), las cuales se encuentran') + ' en proceso de disputa. Una vez ' + (n1 ? 'eliminada' : 'eliminadas') + ', su perfil crediticio quedará sin cuentas abiertas. Para construir un historial sólido desde cero y optimizar su puntaje en un plazo de 30 a 90 días, le presentamos la siguiente estrategia: ' + pilares + ', sin recurrir a solicitudes directas de tarjetas de crédito que generen consultas duras.';
    else if (neg.length) intro = 'Actualmente cuenta con ' + (n1 ? 'una cuenta negativa, ' + nombresNeg + ', la cual se encuentra' : neg.length + ' cuentas negativas (' + nombresNeg + '), las cuales se encuentran') + ' en proceso de disputa, y con ' + act + (act === 1 ? ' cuenta abierta al día' : ' cuentas abiertas al día') + tjTxt + '. Para fortalecer su historial y optimizar su puntaje en un plazo de 30 a 90 días, le presentamos la siguiente estrategia: ' + pilares + ', sin recurrir a solicitudes directas de tarjetas de crédito que generen consultas duras.';
    else if (!act) intro = 'Su reporte ya no muestra cuentas negativas: su perfil está limpio, pero sin cuentas abiertas. Para construir un historial sólido desde cero y optimizar su puntaje en un plazo de 30 a 90 días, le presentamos la siguiente estrategia: ' + pilares + ', sin recurrir a solicitudes directas de tarjetas de crédito que generen consultas duras.';
    else intro = 'Su reporte ya no muestra cuentas negativas y cuenta con ' + act + (act === 1 ? ' cuenta abierta al día' : ' cuentas abiertas al día') + tjTxt + '. Para seguir sumando historial positivo y llevar su puntaje al siguiente nivel en un plazo de 30 a 90 días, le presentamos la siguiente estrategia: ' + pilares + ', sin recurrir a solicitudes directas de tarjetas de crédito que generen consultas duras.';
    var vacio = !act;
    var situacion = neg.length
      ? (n1 ? 'Esta cuenta se encuentra' : 'Estas cuentas se encuentran') + ' en proceso de disputa. ' + (vacio ? 'Al resolverse favorablemente y ser ' + (n1 ? 'eliminada' : 'eliminadas') + ', su perfil quedará completamente limpio pero sin ninguna cuenta abierta, por lo que es esencial construir historial positivo nuevo de inmediato.' : 'Al resolverse favorablemente, su perfil quedará limpio y con ' + act + (act === 1 ? ' cuenta activa' : ' cuentas activas') + ' al día. Es el momento ideal para sumar historial positivo nuevo.')
      : (vacio ? 'Su reporte quedó limpio, pero sin ninguna cuenta abierta. Es esencial construir historial positivo nuevo de inmediato.' : 'Su reporte quedó limpio y con ' + act + (act === 1 ? ' cuenta activa' : ' cuentas activas') + ' al día. Ahora toca sumar antigüedad, límite y pagos puntuales para que el puntaje siga subiendo.');
    var oportunidad = (vacio ? 'Al quedar sin cuentas, ' + pn + ' parte de un perfil limpio pero vacío.' : pn + ' tiene una base sobre la cual construir.') + ' La estrategia a continuación incorpora Usuario Autorizado (antigüedad y límite elevado de inmediato), CreditStrong (Plan Installment) (cuenta installment que reporta a los 3 burós) y Experian Boost (impulso inmediato y gratuito en Experian), para construir un historial sólido y diversificado sin consultas duras.';
    var tieneInst = (rep.cuentas || []).some(function (c) { return !c.negativa && BUROS.some(function (b) { var d = c.buros[b]; return d && /open/i.test(d.estado || '') && /install/i.test((c.seccion || '') + ' ' + (d.tipo || '')); }); });
    var tarjeta = '';
    if (tj) tarjeta = 'Su tarjeta ' + tj.cuenta + ' tiene un límite de ' + dinero(tj.limite) + ' y hoy reporta un balance de ' + dinero(tj.saldo) + (tj.uso != null ? ' (' + tj.uso + '% de uso)' : '') + '. ' +
      (tj.uso > 10 ? 'Bájela a menos de ' + dinero(tj.limite * 0.3) + ' (30%) y, mejor todavía, a menos de ' + dinero(tj.limite * 0.1) + ' (10%). ' : 'Va muy bien: manténgala por debajo del 10% para que sume el máximo. ') +
      'Pague antes de la fecha de corte para que el balance que se reporte sea bajo, úsela para una compra pequeña cada mes y páguela completa. No la cierre: su antigüedad le suma puntos.';
    var disputa = neg.length ? lista3(cuentas.map(function (c) { return c.cuenta; })) : '';
    return {
      v: 2,
      nombre: nombre,
      intro: intro,
      cuentas: cuentas,
      activas: vacio ? (neg.length ? '0 (tras eliminación)' : '0') : String(act),
      pronostico: neg.length ? 'Perfil limpio' : (vacio ? 'Listo para construir' : 'En crecimiento'),
      situacion: situacion,
      oportunidad: oportunidad,
      orden: [
        { cuando: 'Semana 1', que: 'Activar Experian Boost', texto: 'Suma a su reporte de Experian los pagos que ya hace: luz, agua, celular, internet y streaming. Es gratis.' },
        { cuando: 'Semana 1 a 2', que: 'Entrar como Usuario Autorizado', texto: 'Una persona de confianza le agrega a su tarjeta, o adquiere un tradeline verificado, y ese buen historial empieza a sumar en su reporte.' },
        { cuando: 'Mes 1', que: 'Abrir CreditStrong (Plan Installment)', texto: 'Una cuenta a plazos que reporta sus pagos puntuales a los 3 burós cada mes.' },
        { cuando: '30 a 90 días', que: 'Dejar que todo reporte', texto: 'Mantenga sus pagos al día y el uso de sus tarjetas bajo. En este tiempo las cuentas nuevas empiezan a verse en su puntaje.' }
      ],
      au_texto: 'Solicite a una persona de confianza con excelente historial que le agregue como Usuario Autorizado en una línea establecida, o adquiera un tradeline verificado. ' +
        (vacio ? 'Dado que ' + pn + ' no contará con ninguna cuenta abierta, este tradeline es la piedra angular de su reconstrucción: le transferirá de inmediato antigüedad sólida, límite alto y cero pagos tardíos a su historial en los 3 burós, creando la primera cuenta positiva de su perfil y elevando la edad promedio de sus cuentas sin necesidad de solicitar nuevas aprobaciones individuales.'
          : 'Para ' + pn + ', este tradeline complementa ' + (tj ? 'su tarjeta ' + tj.cuenta : 'sus cuentas actuales') + ': le transferirá de inmediato antigüedad sólida, límite alto y cero pagos tardíos en los 3 burós, bajando su utilización total y elevando la edad promedio de sus cuentas sin necesidad de solicitar nuevas aprobaciones.'),
      au_requisitos: ['NO debe ser titular AMEX (no reporta antigüedad original)', 'Antigüedad mínima recomendada: 3 a 5+ años', 'Límite de crédito alto: $5,000+', '100% pagos puntuales (cero atrasos históricos)', 'Utilización por debajo del 10%'],
      au_beneficio: vacio
        ? 'Al partir de un perfil sin cuentas, este tradeline es el primer registro positivo de su historial. Inyecta un impulso sustancial e inmediato a su puntaje: al sumar antigüedad y un límite elevado, crea la base sobre la que se construirá el resto de la estrategia.'
        : 'Suma antigüedad y un límite elevado a su perfil desde el primer reporte. Al aumentar su crédito disponible, baja el porcentaje de uso total y refuerza la solidez de su reporte frente a los modelos de calificación.',
      au_link: 'https://tradelineworks.com',
      cs_porque: (vacio ? 'Al quedar sin cuentas abiertas, ' + pn + ' no contará con ninguna cuenta a su nombre. ' : (tieneInst ? '' : pn + ' hoy no tiene un préstamo a plazos activo. ')) +
        'Agregar un préstamo Installment con CreditStrong aporta una nueva cuenta a su nombre que reportará pagos mensuales puntuales a los 3 burós principales durante 24 a 36 meses, acumulando historial positivo constante sin consulta de crédito dura (no hard pull).' + (tieneInst ? '' : ' Además suma la mezcla de crédito (installment) que los modelos premian.'),
      creditstrong_link: opciones.link_creditstrong || LINK_CS,
      creditstrong_pasos: [
        'Acceda mediante el enlace oficial y seleccione el Plan Installment (Credit Builder Loan) que mejor se adapte a su presupuesto mensual.',
        'Complete el registro con sus datos personales, sin consulta de crédito dura (hard pull).',
        'Realice la apertura formal: el monto del préstamo se resguarda en una cuenta de ahorros asegurada por la FDIC mientras usted efectúa sus pagos mensuales.',
        'Active AutoPay indispensablemente: así cada mes se paga automáticamente, sin retrasos.',
        'La nueva cuenta installment comenzará a reportarse en su informe en 30 a 60 días, sumando puntos con cada pago registrado.'
      ],
      cs_nota: (vacio ? 'Al ser su primera cuenta a su nombre, ' : '') + 'CreditStrong construye historial installment en los 3 burós, complementando el impulso inmediato de Experian Boost y la antigüedad del Usuario Autorizado.',
      boost_texto: 'Experian Boost es una herramienta gratuita de Experian que reconoce sus pagos puntuales de servicios (luz, agua, gas), telecomunicaciones y suscripciones de streaming que ya realiza mes a mes. Para ' + pn + ', es un primer paso inmediato y sin consulta de crédito dura que puede elevar su puntaje FICO® de Experian al instante, sin costo ni riesgo.',
      boost_link: 'https://www.experian.com/consumer-products/boost.html',
      boost_pasos: [
        'Cree su cuenta gratuita en Experian Boost con sus datos personales, sin consulta de crédito dura.',
        'Conecte de forma segura su cuenta bancaria: Experian identifica automáticamente los pagos elegibles de servicios, telecom y streaming.',
        'Revise y confirme los pagos que desea sumar a su reporte: usted decide cuáles incluir.',
        'El impulso se aplica al instante a su puntaje FICO® de Experian y queda reflejado en su reporte.',
        'Mantenga sus pagos al día: cada nuevo pago puntual sigue sumando historial positivo mes tras mes.'
      ],
      boost_nota: 'Experian Boost impacta únicamente el reporte y puntaje de Experian (no Equifax ni TransUnion). Por eso se complementa con Usuario Autorizado y CreditStrong, que sí reportan a los 3 burós.',
      tarjeta: tarjeta,
      recomendaciones: [
        'Active los pagos automáticos (AutoPay) sin excepción en CreditStrong (Plan Installment) y mantenga al día los pagos de servicios y streaming que alimentan Experian Boost.',
        neg.length ? 'Dele seguimiento a la disputa de ' + disputa + ' hasta confirmar su eliminación definitiva del reporte en los 3 burós.' : (tj ? 'Mantenga su tarjeta ' + tj.cuenta + ' por debajo del 10% de uso y páguela completa cada mes.' : 'Revise su reporte con nosotros cada mes para confirmar que todo reporta bien.'),
        'Cero pagos tardíos: un solo retraso de más de 30 días puede neutralizar los avances logrados con los nuevos tradelines.'
      ],
      no: [
        'No solicites nuevas tarjetas de crédito por cuenta propia mientras ejecutas esta estrategia.',
        'Evita totalmente las consultas duras (hard inquiry) innecesarias.',
        neg.length ? 'No descuides el seguimiento de la disputa de ' + disputa + ' hasta su eliminación.' : 'No cierres tus tarjetas actuales: su antigüedad te suma puntos.',
        'No te descuides de las fechas de vencimiento: mantén todo al día.',
        'No acumules atrasos ni dejes vencer los pagos de servicios que alimentan Experian Boost.'
      ],
      resumen: (neg.length ? 'Actualmente cuenta con ' + (n1 ? 'una cuenta negativa, ' + disputa + ', en disputa' : neg.length + ' cuentas negativas en disputa') + (vacio ? '; al ser ' + (n1 ? 'eliminada' : 'eliminadas') + ', su perfil quedará sin cuentas abiertas.' : '.') : (vacio ? 'Su reporte quedó limpio, pero sin cuentas abiertas.' : 'Su reporte quedó limpio y con cuentas al día.')) +
        ' La estrategia consiste en ' + (vacio ? 'reconstruir el historial desde cero' : 'fortalecer su historial') + ' mediante Usuario Autorizado (antigüedad y límite elevado de inmediato), abrir un CreditStrong Plan Installment que reporte a los 3 burós y sumar Experian Boost para un impulso instantáneo y gratuito, logrando que su perfil gane antigüedad, solidez y excelentes reportes mensuales sin arriesgar consultas duras.',
      cierre: 'Esta combinación mantendrá su puntaje en trayectoria ascendente y consolidará un mix de crédito sólido y diversificado.'
    };
  }

  // El análisis anterior convertido en un «reporte de antes» para comparar
  function antesDeAnalisis(an) {
    return { puntajes: an.puntajes || {}, fecha_reporte: an.fecha || null, negativas_lista: an.negativas || [], consultas_lista: an.consultas || [], total_consultas: an.total_consultas };
  }
  var api = { antesDeAnalisis: antesDeAnalisis, parecido: parecido, tradelines: tradelines, tarjetasDe: tarjetasDe, analisis: analisis, ronda: ronda, leerCRC: leerCRC, leerAnalisis: leerAnalisis, negativasDe: negativasDe, consultasDe: consultasDe, erroresDe: erroresDe, BUROS: BUROS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.AVA_CREDITO = api;
})(this);
