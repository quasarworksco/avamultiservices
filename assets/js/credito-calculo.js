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
    var out = [], re = /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/g, m, ini = 0;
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
    var dirOk = actual[0] && actual[0].buros.length === total ? norm(actual[0].valor) : '';
    var errDir = dirs.filter(function (d) { return norm(d.valor) !== dirOk; });
    return { nombre_correcto: principal, nombres: errNom, direcciones: errDir };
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

  function analisis(rep) {
    var neg = negativasDe(rep), cons = consultasDe(rep), err = erroresDe(rep);
    return {
      fecha_reporte: rep.fecha_reporte || rep.fecha || null, puntajes: rep.puntajes || {},
      negativas: neg, consultas: cons, errores: err, positivo: positivoDe(rep), plan: planDe(neg, cons, err),
      totales: { negativas: neg.length, balance: neg.reduce(function (a, c) { return a + c.balance; }, 0), consultas: cons.length, errores: err.nombres.length + err.direcciones.length }
    };
  }

  /* Compara el reporte de antes con el nuevo: lo que ya no aparece en un buró se eliminó de ese buró */
  function ronda(antes, despues, crc, inicial) {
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
      (crc.consultas || []).forEach(function (q) { if (!ya['Q' + claveNombre({ nombre: q.empresa }) + '|' + q.buro]) out.consultas_eliminadas.push({ empresa: q.empresa, fecha: q.fecha || null, buro: q.buro }); });
      if (!antes && crc.puntajes_antes) out.antes.puntajes = crc.puntajes_antes;
    }
    var det = !!(antes && antes.cuentas);
    var negAntes = det ? negativasDe(antes) : [], negDesp = negativasDe(despues);
    var regs = function (lista) { return lista.reduce(function (a, c) { return a + c.buros.length; }, 0); };
    out.numeros = {
      eliminados: regs(out.eliminadas) + out.consultas_eliminadas.length + regs(out.personal_corregido),
      negativas_antes: det ? regs(negAntes) : null, negativas_despues: regs(negDesp),
      cuentas_antes: det ? negAntes.length : null, cuentas_despues: negDesp.length,
      consultas_antes: det ? (antes.consultas || []).length : null, consultas_despues: (despues.consultas || []).length
    };
    var suben = BUROS.map(function (b) { var a = Number(out.antes.puntajes[b]), d = Number(out.despues.puntajes[b]); return a && d ? d - a : null; }).filter(function (x) { return x != null; });
    out.numeros.puntos = suben.length ? suben.reduce(function (a, x) { return a + x; }, 0) : null;
    // Avance desde el primer reporte del cliente (si es otro distinto al de antes)
    if (inicial && inicial !== antes && inicial.puntajes) {
      var negIni = negativasDe(inicial);
      out.inicio = { fecha: inicial.fecha_reporte || inicial.fecha || null, puntajes: inicial.puntajes,
        negativas: regs(negIni), cuentas: negIni.length, consultas: (inicial.consultas || []).length };
    }
    out.pendientes = negDesp;
    out.consultas_pendientes = consultasDe(despues);
    return out;
  }

  /* ---------- Resumen de la ronda de Credit Repair Cloud («Reimport Summary») ----------
     Se lee por columnas: el nombre a la izquierda y el resultado debajo de cada buró. */
  var BURO_TXT = { transunion: /trans\s*union/i, experian: /experian/i, equifax: /equifax/i };
  function buroTexto(t) { for (var b in BURO_TXT) if (BURO_TXT[b].test(t)) return b; return null; }
  var ELIMINADO = /\b(deleted|removed|eliminad[oa]|borrad[oa])\b/i;
  function leerCRC(L) {
    var texto = L.map(function (l) { return l.texto; }).join('\n');
    var out = { eliminadas: [], consultas: [], puntajes_antes: null, puntajes_despues: null, lineas: L.length };
    var cols = null, enConsultas = false;
    L.forEach(function (l) {
      var bs = l.segs.map(function (s) { return buroTexto(s.t); });
      var soloBuros = bs.filter(Boolean).length >= 2 && l.segs.length <= 5;
      if (soloBuros) { cols = l.segs.map(function (s, i) { return bs[i] ? { b: bs[i], x: s.x } : null; }).filter(Boolean); return; }
      if (/inquir|consulta/i.test(l.texto) && l.segs.length <= 2) enConsultas = true;
      if (/^(accounts?|cuentas?|negative|collections?|public records?)\b/i.test(l.segs[0].t) && l.segs.length <= 2) enConsultas = false;
      if (!ELIMINADO.test(l.texto)) return;
      var nombre = l.segs[0].t;
      if (ELIMINADO.test(nombre) || buroTexto(nombre)) return;
      var buros = [];
      // En la misma línea: «Deleted» debajo de la columna de un buró, o el buró escrito al lado
      l.segs.slice(1).forEach(function (s) {
        if (!ELIMINADO.test(s.t)) return;
        var b = buroTexto(s.t);
        if (!b && cols && cols.length) { var m = cols[0]; cols.forEach(function (c) { if (Math.abs(c.x - s.x) < Math.abs(m.x - s.x)) m = c; }); b = m.b; }
        if (b && buros.indexOf(b) === -1) buros.push(b);
      });
      if (!buros.length) { var b2 = buroTexto(l.texto); if (b2) buros.push(b2); }
      if (!buros.length) return;
      var esConsulta = enConsultas || /inquir/i.test(l.texto);
      if (esConsulta) buros.forEach(function (b) { out.consultas.push({ empresa: nombre, buro: b, fecha: null }); });
      else out.eliminadas.push({ cuenta: nombre, buros: buros });
    });
    out.valido = /reimport|credit\s*repair\s*cloud|creditrepaircloud/i.test(texto);
    return out;
  }

  /* ---------- Análisis anterior (PDF de AVA): los 3 puntajes de entonces ---------- */
  function leerAnalisis(L) {
    var p = {};
    L.forEach(function (l, i) {
      l.segs.forEach(function (s, j) {
        var b = buroTexto(s.t); if (!b || p[b]) return;
        var cand = [];
        var m = s.t.match(/\b([3-8]\d{2})\b/); if (m) cand.push(m[1]);
        if (l.segs[j + 1]) { var m2 = l.segs[j + 1].t.match(/^([3-8]\d{2})$/); if (m2) cand.push(m2[1]); }
        // El puntaje suele estar justo debajo del nombre del buró
        [L[i + 1], L[i + 2]].forEach(function (n) {
          if (!n) return;
          n.segs.forEach(function (z) { var m3 = z.t.match(/^([3-8]\d{2})$/); if (m3 && Math.abs(z.x - s.x) < 60) cand.push(m3[1]); });
        });
        var v = cand.map(Number).filter(function (x) { return x >= 300 && x <= 850; })[0];
        if (v) p[b] = v;
      });
    });
    var fm = L.map(function (l) { return l.texto; }).join(' ').match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/);
    return { puntajes: p, fecha: fm ? fechaISO(fm[1]) : null, valido: Object.keys(p).length > 0 };
  }

  var api = { analisis: analisis, ronda: ronda, leerCRC: leerCRC, leerAnalisis: leerAnalisis, negativasDe: negativasDe, consultasDe: consultasDe, erroresDe: erroresDe, BUROS: BUROS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.AVA_CREDITO = api;
})(this);
