/* Panel CRM — Ajustes del negocio, horario de citas e integraciones (solo administradora) */
(function () {
  'use strict';
  var A = window.AVA, el = A.el, sb = A.sb;
  var DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  var FN = 'https://szmkcwtkorsndvmxywai.supabase.co/functions/v1/';
  // [nombre, descripción, clave de estado (o true si ya funciona), icono]
  var INTEG = [
    ['WhatsApp Business (API de Meta)', 'Recibir y enviar mensajes dentro del CRM, respuesta fuera de horario y envíos automáticos de la cola.', 'whatsapp', 'i-whatsapp'],
    ['Instagram y Messenger', 'Mensajes directos de Instagram y Facebook en la misma bandeja.', 'meta', 'i-message'],
    ['Meta Ads (formularios de anuncios)', 'Los leads de tus anuncios entran solos a Solicitudes con origen «Meta Ads».', 'meta', 'i-trending'],
    ['Pagos con tarjeta (Square)', 'Enlaces de pago por WhatsApp, botón de pago en las facturas y el portal, y cobro automático mensual. El cliente paga con tarjeta, Apple Pay, Google Pay, Cash App Pay o Afterpay (4 cuotas). Cada pago entra solo a Cobros con su recibo. Reparación de crédito nunca se cobra por aquí.', 'pagos', 'i-dollar'],
    ['Llamadas desde el CRM (Twilio)', 'Marcador en el panel, llamadas entrantes, buzón de voz, grabación y resumen con IA de cada llamada.', 'llamadas', 'i-phone'],
    ['Asistente con IA (Groq)', 'Lee cada mensaje: qué servicio busca, qué tan interesado está y una respuesta sugerida que tú envías.', 'ia', 'i-sparkles'],
    ['QuickBooks Online', 'Los clientes, facturas y pagos del CRM pasan solos a la contabilidad de AVA en QuickBooks.', 'quickbooks', 'i-calculator'],
    ['Google Calendar', 'Sincronización en las dos direcciones: cada cita del CRM aparece al instante en Google, y lo que muevas, canceles u ocupes en Google se refleja en la Agenda y en la página de reservas.', 'calendario', 'i-calendar'],
    ['Gmail', 'Los correos salen desde la cuenta del negocio (propuestas, facturas, correos automáticos) y las respuestas de los clientes llegan a Mensajes → Correos.', 'gmail', 'i-mail'],
    ['Firma electrónica', 'Contratos firmados desde el celular con nombre, firma, fecha y dispositivo.', true, 'i-edit'],
    ['Portal del cliente', 'Tus clientes ven su avance, suben documentos y firman.', true, 'i-lock'],
    ['Citas en línea', 'Reservas en avamultiservices.com/citas con recordatorio.', true, 'i-clock']
  ];
  var FUENTES = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram', meta_ads: 'Meta Ads', stripe: 'Stripe (sistema anterior)', square: 'Square', cola: 'Envío automático', quickbooks: 'QuickBooks', asistente: 'Asistente', google: 'Google', gmail: 'Gmail', bot: 'Asistente virtual de WhatsApp', llamadas: 'Llamadas', formulario: 'Formulario de inicio' };

  /* ---------- WhatsApp por WAHA: estado del número y QR para vincularlo ---------- */
  var EST_WAHA = { WORKING: ['completado', 'Conectado'], SCAN_QR_CODE: ['pendiente', 'Esperando QR'], STARTING: ['pendiente', 'Iniciando…'],
    STOPPED: ['archivado', 'Apagado'], FAILED: ['cancelado', 'Desconectado'], SIN_SESION: ['archivado', 'Sin vincular'], SIN_CONEXION: ['cancelado', 'Servidor sin respuesta'] };
  function waha(tipo) {
    return sb.functions.invoke('waha', { body: { tipo: tipo } }).then(async function (r) {
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } return { error: e.error || 'No se pudo hablar con el servidor de WhatsApp.' }; }
      return r.data;
    });
  }
  function tarjetaWaha() {
    var card = el('div', { class: 'card waha-card' });
    var pintar = async function (d) {
      d = d || await waha('estado');
      card.innerHTML = '';
      var est = EST_WAHA[d.estado] || ['pendiente', d.estado || '—'];
      card.appendChild(el('div', { class: 'card-h' }, [el('h3', { class: 't' }, [A.icon('i-whatsapp', 'icon-sm'), ' WhatsApp (WAHA)']),
        d.configurado === false ? el('span', { class: 'pill pendiente', text: 'Por configurar' }) : el('span', { class: 'pill ' + est[0], text: est[1] })]));
      if (d.configurado === false) {
        card.appendChild(el('p', { class: 'muted', text: 'Pega abajo, en Claves de integración, la dirección del servidor y la clave API de WAHA. Luego vuelve aquí para vincular el número con el QR.' }));
        return;
      }
      if (d.error) card.appendChild(el('div', { class: 'alert warn', style: 'margin-bottom:10px', text: d.error }));
      if (d.estado === 'WORKING') {
        card.appendChild(el('p', { class: 'muted', text: 'Los mensajes de WhatsApp entran a la Bandeja y salen desde el CRM con este número' + (d.numero ? ' (+' + d.numero + (d.nombre ? ' · ' + d.nombre : '') + ')' : '') + '. Lo que escribas desde el celular también queda registrado.' }));
        if (A.puede('equipo')) card.appendChild(el('button', { class: 'link-btn danger', type: 'button', text: 'Desconectar este número', onclick: async function () {
          if (!confirm('¿Desconectar el WhatsApp del CRM? Habrá que escanear el QR otra vez para volver a conectarlo.')) return;
          pintar(await waha('desconectar'));
        } }));
        return;
      }
      card.appendChild(el('p', { class: 'muted', text: 'Vincula el WhatsApp de AVA: toca el botón, y en el celular abre WhatsApp → Dispositivos vinculados → Vincular un dispositivo y escanea el código.' }));
      card.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: function () { vincular(pintar); } }, [A.icon('i-whatsapp', 'icon-sm'), el('span', { text: 'Vincular con QR' })]));
    };
    card.appendChild(el('div', { class: 'muted', text: 'Revisando WhatsApp…' }));
    pintar();
    return card;
  }
  // Muestra el QR y lo refresca hasta que el número quede conectado
  function vincular(alTerminar) {
    var caja = el('div', { class: 'waha-qr' }, [el('div', { class: 'muted', text: 'Preparando el código…' })]);
    var vivo = true, t = null;
    var m = A.modal({ titulo: 'Vincular WhatsApp', ok: 'Cerrar', campos: [], extra: caja, guardar: function () { vivo = false; } });
    var bg = caja.closest('.modal');
    async function paso(primero) {
      if (!vivo || !document.body.contains(caja)) { vivo = false; return; }
      var d = await waha(primero ? 'conectar' : 'qr');
      if (primero && !d.error && d.estado !== 'WORKING') d = await waha('qr');
      caja.innerHTML = '';
      if (d.error) caja.appendChild(el('div', { class: 'alert warn', text: d.error }));
      if (d.estado === 'WORKING') {
        caja.appendChild(el('div', { class: 'alert ok' }, [A.icon('i-check', 'icon-sm'), el('span', { text: '¡Conectado' + (d.numero ? ' con +' + d.numero : '') + '! Ya puedes cerrar esta ventana.' })]));
        vivo = false; if (alTerminar) alTerminar(d); return;
      }
      if (d.qr) caja.append(el('img', { src: d.qr, alt: 'Código QR de WhatsApp', width: 260, height: 260 }),
        el('ol', { class: 'waha-pasos' }, ['Abre WhatsApp en el celular de AVA.', 'Toca ⋮ (o Configuración) → Dispositivos vinculados → Vincular un dispositivo.', 'Apunta la cámara a este código. Se renueva solo cada pocos segundos.'].map(function (x) { return el('li', { text: x }); })));
      else if (!d.error) caja.appendChild(el('div', { class: 'muted', text: 'Iniciando WhatsApp en el servidor… (' + (EST_WAHA[d.estado] || [0, d.estado])[1] + ')' }));
      t = setTimeout(function () { paso(false); }, 4000);
    }
    paso(true);
    if (bg) { var obs = new MutationObserver(function () { if (!document.body.contains(caja)) { obs.disconnect(); vivo = false; clearTimeout(t); if (alTerminar) waha('estado').then(alTerminar); } }); obs.observe(document.body, { childList: true }); }
    return m;
  }

  /* ---------- QuickBooks Online de AVA ---------- */
  function qbApi(cuerpo) {
    return sb.functions.invoke('quickbooks', { body: cuerpo }).then(async function (r) {
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } return { error: e.error || 'No se pudo hablar con QuickBooks.' }; }
      return r.data || {};
    });
  }
  function tarjetaQb() {
    var card = el('div', { class: 'card qb-card' });
    var din = function (n) { return n == null ? '—' : A.dinero(n); };
    async function pintar() {
      var e = (await sb.rpc('qb_estado')).data || {};
      card.innerHTML = '';
      card.appendChild(el('div', { class: 'card-h' }, [el('h3', { class: 't' }, [A.icon('i-calculator', 'icon-sm'), ' QuickBooks Online']),
        el('span', { class: 'pill ' + (e.conectado ? (e.activo ? 'completado' : 'archivado') : 'pendiente'), text: e.conectado ? (e.activo ? 'Conectado' : 'En pausa') : 'Sin conectar' })]));
      if (!e.conectado) {
        card.appendChild(el('p', { class: 'muted', text: 'Conecta la contabilidad de AVA: cada factura y cada pago del CRM pasan solos a QuickBooks (cada hora). No se borra ni se cambia nada de lo que ya tienes allí; los clientes con el mismo nombre se reutilizan.' }));
        if (!A.yo() || A.yo().rol !== 'admin') return;
        var sandbox = el('input', { type: 'checkbox' });
        card.appendChild(el('label', { class: 'muted', style: 'display:flex;gap:8px;align-items:center;margin:10px 0;font-size:13px' }, [sandbox, el('span', { text: 'Usar la compañía de prueba (sandbox) de Intuit' })]));
        card.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: async function (ev) {
          ev.currentTarget.disabled = true;
          var d = await qbApi({ tipo: 'conectar', sandbox: sandbox.checked });
          if (d.url) location.href = d.url; else { A.toast(d.error || 'No se pudo.', 'error'); ev.currentTarget.disabled = false; }
        } }, [A.icon('i-calculator', 'icon-sm'), el('span', { text: 'Conectar QuickBooks' })]));
        return;
      }
      var filas = [
        ['Empresa', (e.empresa || '—') + (e.entorno === 'sandbox' ? ' (prueba)' : '')],
        ['Envía desde', A.fecha(e.desde)],
        ['Última sincronización', e.ultimo_sync ? A.hace(e.ultimo_sync) : 'Todavía no'],
        ['Registros enviados', String(e.enviados || 0)]
      ];
      card.appendChild(el('dl', { class: 'qb-datos' }, filas.map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); })));
      if (e.ultimo_error) card.appendChild(el('div', { class: 'alert warn', style: 'margin:10px 0', text: e.ultimo_error }));
      var res = el('div', { class: 'qb-res muted', text: 'Leyendo el mes en QuickBooks…' });
      card.appendChild(res);
      qbApi({ tipo: 'reporte' }).then(function (r) {
        res.innerHTML = '';
        if (r.error) { res.textContent = 'No se pudo leer el reporte: ' + r.error; return; }
        res.appendChild(el('div', { class: 'qb-kpis' }, [['Ingresos del mes', r.ingresos], ['Gastos', r.gastos], ['Ganancia', r.ganancia]].map(function (k) {
          return el('div', null, [el('small', { text: k[0] }), el('b', { text: din(k[1]) })]);
        })));
      });
      var acciones = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px' });
      acciones.appendChild(el('button', { class: 'mini-btn', type: 'button', text: 'Enviar ahora', onclick: async function (ev) {
        var b = ev.currentTarget; b.disabled = true; b.textContent = 'Enviando…';
        var d = await qbApi({ tipo: 'sincronizar' });
        A.toast(d.error || d.motivo || ((d.enviados || 0) + ' enviados a QuickBooks' + (d.pendientes ? ' (quedan más, sigue en la próxima ronda)' : '') + (d.errores && d.errores.length ? ' · ' + d.errores.length + ' con error' : '')), d.error || (d.errores && d.errores.length) ? 'error' : '');
        pintar();
      } }));
      if (A.yo() && A.yo().rol === 'admin') {
        acciones.appendChild(el('button', { class: 'mini-btn', type: 'button', text: 'Cambiar fecha de inicio', onclick: function () {
          A.modal({ titulo: 'Desde qué fecha enviar', ok: 'Guardar', campos: [{ k: 'desde', label: 'Facturas y pagos desde', type: 'date', value: e.desde }],
            extra: el('p', { class: 'muted', style: 'font-size:13px', text: 'Si pones una fecha anterior, se envían también esas facturas y pagos. Revisa antes que no estén ya cargados a mano en QuickBooks para no duplicarlos.' }),
            guardar: async function (v) { var r = await sb.rpc('qb_ajustar', { p_desde: v.desde, p_activo: null }); if (r.error) throw new Error('No se pudo guardar'); pintar(); } });
        } }));
        acciones.appendChild(el('button', { class: 'mini-btn', type: 'button', text: e.activo ? 'Pausar envío' : 'Reanudar envío', onclick: async function () {
          await sb.rpc('qb_ajustar', { p_desde: null, p_activo: !e.activo }); pintar();
        } }));
        acciones.appendChild(el('button', { class: 'link-btn danger', type: 'button', text: 'Desconectar', onclick: async function () {
          if (!confirm('¿Desconectar QuickBooks? Lo que ya se envió se queda en QuickBooks.')) return;
          var d = await qbApi({ tipo: 'desconectar' }); A.toast(d.error || 'QuickBooks desconectado.', d.error ? 'error' : ''); A.limpiarIntegraciones(); pintar();
        } }));
      }
      card.appendChild(acciones);
    }
    card.appendChild(el('div', { class: 'muted', text: 'Revisando QuickBooks…' }));
    pintar();
    return card;
  }

  /* ---------- Google Calendar en las dos direcciones ---------- */
  var GC_REDIRECT = FN + 'google-calendar';
  function gcApi(cuerpo) {
    return sb.functions.invoke('google-calendar', { body: cuerpo }).then(async function (r) {
      if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } return { error: e.error || 'No se pudo hablar con Google.' }; }
      return r.data || {};
    });
  }
  function tarjetaGoogle() {
    var card = el('div', { class: 'card qb-card' });
    var admin = A.yo() && A.yo().rol === 'admin';
    async function pintar() {
      var e = (await sb.rpc('google_estado')).data || {};
      var gm = (await sb.rpc('gmail_estado')).data || {};
      var claves = (await sb.rpc('claves_configuradas')).data || {};
      var listas = !!(claves.GOOGLE_CLIENT_ID && claves.GOOGLE_CLIENT_SECRET);
      card.innerHTML = '';
      var pill = !e.conectado ? ['pendiente', 'Sin conectar'] : !e.activo ? ['cancelado', 'Desconectado'] : e.ultimo_error ? ['archivado', 'Con aviso'] : ['completado', 'Conectado'];
      card.appendChild(el('div', { class: 'card-h' }, [el('h3', { class: 't' }, [A.icon('i-calendar', 'icon-sm'), ' Google Calendar y Gmail']), el('span', { class: 'pill ' + pill[0], text: pill[1] })]));
      if (!e.conectado || !e.activo) {
        card.appendChild(el('p', { class: 'muted', text: 'Conecta la cuenta de Google del negocio. Calendar: cada cita del CRM aparece al instante en Google con aviso 30 minutos antes, y lo que muevas u ocupes en Google se refleja en la Agenda y en la página de reservas. Gmail: los correos del CRM salen desde tu cuenta y las respuestas de los clientes llegan a Mensajes → Correos.' }));
        if (e.conectado && !e.activo && e.ultimo_error) card.appendChild(el('div', { class: 'alert warn', style: 'margin:10px 0', text: e.ultimo_error }));
        if (!admin) { card.appendChild(el('p', { class: 'muted', style: 'font-size:13px;margin-top:8px', text: 'Solo la administradora puede conectarlo.' })); return; }
        if (!listas) {
          var pasos = [
            ['Crea el proyecto', 'Entra a console.cloud.google.com con la cuenta de Google del negocio y crea un proyecto llamado «AVA CRM».'],
            ['Activa las dos API', 'Menú → APIs y servicios → Biblioteca → busca «Google Calendar API» → Habilitar. Luego busca «Gmail API» → Habilitar.'],
            ['Pantalla de consentimiento', 'APIs y servicios → Pantalla de consentimiento de OAuth (Google Auth Platform) → nombre «AVA CRM», tu correo. Si la cuenta es de Google Workspace (correo con tu dominio), elige tipo «Interno» y listo. Si es una cuenta @gmail.com, elige «Externo» y en «Público» toca «Publicar app» para que quede «En producción» (si se queda en «Prueba», Google corta la conexión cada 7 días).'],
            ['Crea el cliente OAuth', 'Credenciales → Crear credenciales → ID de cliente de OAuth → tipo «Aplicación web». En «URI de redireccionamiento autorizados» pega la dirección de abajo.'],
            ['Pega las dos claves', 'Copia el ID de cliente y el Secreto del cliente en «Claves de integración» (más abajo en esta página) y vuelve aquí para tocar «Conectar».']
          ];
          card.appendChild(el('ol', { class: 'gcal-pasos', style: 'margin-top:10px' }, pasos.map(function (x, i) {
            return el('li', null, [el('span', { class: 'gcal-n', text: String(i + 1) }), el('div', null, [el('b', { text: x[0] }), el('div', { class: 'muted', text: x[1] })])]);
          })));
          card.appendChild(el('div', { class: 'field', style: 'margin-top:10px' }, [el('label', { text: 'URI de redireccionamiento autorizado' }),
            el('div', { style: 'display:flex;gap:8px;align-items:center' }, [el('code', { style: 'flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px', text: GC_REDIRECT }),
              el('button', { class: 'mini-btn', type: 'button', text: 'Copiar', onclick: function () { navigator.clipboard.writeText(GC_REDIRECT).then(function () { A.toast('Copiado.'); }); } })])]));
          card.appendChild(el('a', { class: 'btn btn-ghost btn-sm', href: 'https://console.cloud.google.com/apis/credentials', target: '_blank', rel: 'noopener', style: 'margin-top:12px' }, [A.icon('i-external', 'icon-sm'), el('span', { text: 'Abrir Google Cloud' })]));
          return;
        }
        card.appendChild(el('p', { class: 'muted', style: 'font-size:13px;margin-top:8px', text: 'Al tocar «Conectar» Google te pide entrar con la cuenta del negocio. Si aparece «Google no verificó esta app», toca «Configuración avanzada» → «Ir a AVA CRM»: es tu propia app. Deja marcadas todas las casillas (calendario y Gmail).' }));
        card.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', style: 'margin-top:10px', onclick: async function (ev) {
          ev.currentTarget.disabled = true;
          var d = await gcApi({ tipo: 'conectar' });
          if (d.url) location.href = d.url; else { A.toast(d.error || 'No se pudo.', 'error'); ev.currentTarget.disabled = false; }
        } }, [A.icon('i-calendar', 'icon-sm'), el('span', { text: e.conectado ? 'Volver a conectar Google' : 'Conectar Google' })]));
        return;
      }
      var filas = [
        ['Cuenta', e.email || '—'],
        ['Calendario', e.calendario === 'primary' ? 'Principal' : e.calendario],
        ['Última sincronización', e.ultimo_sync ? A.hace(e.ultimo_sync) : 'En curso…'],
        ['Cambios desde Google', e.aviso_activo ? 'Al instante' + (e.ultimo_aviso ? ' (último ' + A.hace(e.ultimo_aviso) + ')' : '') : 'Cada 15 minutos'],
        ['Citas por enviar', String(e.pendientes || 0)],
        ['Gmail', gm.conectado ? (gm.lee ? 'Envía y recibe' : 'Solo envía') + (gm.ultimo_sync ? ' · revisado ' + A.hace(gm.ultimo_sync) : '') : 'Sin permiso'],
        ['Correos por salir', String(gm.pendientes || 0)]
      ];
      card.appendChild(el('dl', { class: 'qb-datos' }, filas.map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); })));
      if (e.ultimo_error) card.appendChild(el('div', { class: 'alert warn', style: 'margin:10px 0', text: e.ultimo_error }));
      if (gm.conectado && gm.ultimo_error) card.appendChild(el('div', { class: 'alert warn', style: 'margin:10px 0', text: 'Gmail: ' + gm.ultimo_error }));
      if (!gm.conectado) card.appendChild(el('div', { class: 'alert warn', style: 'margin:10px 0' }, [el('span', { text: 'Gmail no tiene permiso todavía. ' + (admin ? 'Toca «Activar Gmail», entra con la misma cuenta y deja marcadas las casillas de Gmail.' : 'Pídele a la administradora que lo active.') })]));
      var acciones = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px' });
      acciones.appendChild(el('button', { class: 'mini-btn', type: 'button', text: 'Sincronizar ahora', onclick: async function (ev) {
        var b = ev.currentTarget; b.disabled = true; b.textContent = 'Sincronizando…';
        var d = await gcApi({ tipo: 'sincronizar' });
        A.toast(d.error || d.motivo || ('Listo: ' + (d.enviadas || 0) + ' citas enviadas a Google.'), d.error ? 'error' : '');
        pintar();
      } }));
      acciones.appendChild(el('a', { class: 'mini-btn', href: '#/agenda', style: 'text-decoration:none;color:inherit', text: 'Ver la Agenda' }));
      if (gm.conectado) acciones.appendChild(el('a', { class: 'mini-btn', href: '#/bandeja/correos', style: 'text-decoration:none;color:inherit', text: 'Ver los correos' }));
      if (admin && !gm.conectado) acciones.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: async function (ev) {
        ev.currentTarget.disabled = true;
        var d = await gcApi({ tipo: 'conectar' });
        if (d.url) location.href = d.url; else { A.toast(d.error || 'No se pudo.', 'error'); ev.currentTarget.disabled = false; }
      } }, [A.icon('i-mail', 'icon-sm'), el('span', { text: 'Activar Gmail' })]));
      if (admin) acciones.appendChild(el('button', { class: 'link-btn danger', type: 'button', text: 'Desconectar', onclick: async function () {
        if (!confirm('¿Desconectar Google? Los eventos ya creados se quedan en Google, pero los cambios dejan de sincronizarse y los correos dejan de salir y llegar al CRM.')) return;
        var d = await gcApi({ tipo: 'desconectar' }); A.toast(d.error || 'Google desconectado.', d.error ? 'error' : ''); A.limpiarIntegraciones(); pintar();
      } }));
      card.appendChild(acciones);
    }
    card.appendChild(el('div', { class: 'muted', text: 'Revisando Google Calendar…' }));
    pintar();
    return card;
  }

  /* ---------- Correo: firma, envío automático y plantillas ---------- */
  function tarjetaCorreo() {
    var card = el('div', { class: 'card' });
    async function pintar() {
      var r = await sb.from('ajustes').select('valor').eq('clave', 'correo').maybeSingle();
      var v = (r.data && r.data.valor) || {};
      var pl = (v.plantillas || []).map(function (p) { return { nombre: p.nombre || '', asunto: p.asunto || '', cuerpo: p.cuerpo || '' }; });
      card.innerHTML = '';
      card.appendChild(el('h3', { class: 't' }, [A.icon('i-mail', 'icon-sm'), ' Correos']));
      card.appendChild(el('p', { class: 'muted', text: 'Cómo salen los correos del CRM por Gmail: el nombre que ve el cliente, tu firma y las plantillas para escribir rápido. En las plantillas puedes usar {nombre}, {link_portal}, {link_citas} y {link_resena}.' }));
      var auto = el('input', { type: 'checkbox' }); auto.checked = v.envio_automatico !== false;
      var rem = el('input', { class: 'input sm', maxlength: 80, value: v.remitente || 'AVA Multiservices' });
      var firma = el('textarea', { class: 'input', rows: 3, maxlength: 600 }); firma.value = v.firma || '';
      card.appendChild(el('label', { class: 'chk', style: 'display:flex;gap:8px;align-items:flex-start;margin:12px 0' }, [auto, el('span', null, [el('b', { text: 'Enviar solos los correos automáticos' }),
        el('span', { class: 'muted', style: 'display:block;font-size:12.5px', text: 'Los correos de los pipelines (por ejemplo, la felicitación al graduarse) salen solos. Si lo apagas, se quedan en Mensajes → Correos «Por salir» y no se envían.' })])]));
      card.appendChild(el('div', { class: 'field' }, [el('label', { text: 'Nombre del remitente' }), rem]));
      card.appendChild(el('div', { class: 'field', style: 'margin-top:8px' }, [el('label', { text: 'Firma' }), firma]));
      var lista = el('div', { class: 'ml-pls' });
      function pintarPl() {
        lista.innerHTML = '';
        pl.forEach(function (p, i) {
          var n = el('input', { class: 'input sm', maxlength: 60, value: p.nombre, placeholder: 'Nombre de la plantilla', oninput: function () { p.nombre = n.value; } });
          var a = el('input', { class: 'input sm', maxlength: 200, value: p.asunto, placeholder: 'Asunto', oninput: function () { p.asunto = a.value; } });
          var c = el('textarea', { class: 'input', rows: 4, maxlength: 5000, placeholder: 'Mensaje', oninput: function () { p.cuerpo = c.value; } }); c.value = p.cuerpo;
          lista.appendChild(el('details', { class: 'ml-pl' }, [el('summary', null, [el('span', { text: p.nombre || 'Plantilla sin nombre' }),
            el('button', { type: 'button', class: 'link-btn danger', text: 'Quitar', onclick: function (e) { e.preventDefault(); pl.splice(i, 1); pintarPl(); } })]), n, a, c]));
        });
      }
      pintarPl();
      card.appendChild(el('div', { class: 'field', style: 'margin-top:12px' }, [el('label', { text: 'Plantillas' }), lista,
        el('button', { type: 'button', class: 'mini-btn', style: 'margin-top:8px', text: 'Agregar plantilla', onclick: function () { pl.push({ nombre: 'Nueva plantilla', asunto: '', cuerpo: 'Hola {nombre},\n\n' }); pintarPl(); lista.lastChild.open = true; } })]));
      card.appendChild(el('button', { type: 'button', class: 'btn btn-dark btn-sm', style: 'margin-top:14px', text: 'Guardar', onclick: async function (ev) {
        var b = ev.currentTarget; b.disabled = true;
        var valor = Object.assign({}, v, { envio_automatico: auto.checked, remitente: rem.value.trim() || 'AVA Multiservices', firma: firma.value.trim(),
          plantillas: pl.filter(function (p) { return p.nombre.trim() && p.cuerpo.trim(); }).map(function (p) { return { nombre: p.nombre.trim(), asunto: p.asunto.trim(), cuerpo: p.cuerpo.trim() }; }) });
        var u = await sb.from('ajustes').update({ valor: valor }).eq('clave', 'correo').select('clave');
        b.disabled = false;
        if (u.error || !(u.data || []).length) { A.toast('No se pudo guardar.', 'error'); return; }
        A.olvidar('ajustes-correo');
        A.toast('Ajustes de correo guardados.', 'ok'); pintar();
      } }));
    }
    card.appendChild(el('div', { class: 'muted', text: 'Cargando…' }));
    pintar();
    return card;
  }

  A.vista('ajustes', {
    permiso: 'equipo',
    render: async function (cont) {
      cont.appendChild(A.cabecera('Configuración', 'Ajustes', 'del negocio', [A.botInterruptor()]));
      var r = await sb.from('ajustes').select('*').in('clave', ['negocio', 'citas', 'checklists']);
      var cfg = {};
      (r.data || []).forEach(function (x) { cfg[x.clave] = x.valor; });
      var neg = cfg.negocio || {}, cit = cfg.citas || {};

      // Negocio
      var campos = [['link_resena', 'Enlace para dejar reseña en Google', 'https://g.page/r/…'], ['descuento_referido', 'Descuento por cliente referido', '$25'], ['zelle', 'Zelle del negocio (correo o teléfono)', 'pagos@avamultiservices.com'], ['cashapp', 'Cash App del negocio ($cashtag)', '$AVAMultiservices'], ['telefono', 'Teléfono del negocio', ''], ['link_portal', 'Enlace del portal', '']];
      var inp = {};
      var negCard = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Datos del negocio' })]);
      var g = el('div', { class: 'grid2' });
      campos.forEach(function (c) { inp[c[0]] = el('input', { class: 'input sm', value: neg[c[0]] || '', placeholder: c[2] }); g.appendChild(el('div', { class: 'field' + (c[0] === 'link_resena' ? ' full' : '') }, [el('label', { text: c[1] }), inp[c[0]]])); });
      negCard.appendChild(g);
      negCard.appendChild(el('button', { class: 'btn btn-dark btn-sm', type: 'button', style: 'margin-top:14px', text: 'Guardar', onclick: async function () {
        var n = Object.assign({}, neg); Object.keys(inp).forEach(function (k) { n[k] = inp[k].value.trim(); });
        var u = await sb.from('ajustes').update({ valor: n }).eq('clave', 'negocio');
        A.olvidar('ajustes_negocio');
        A.toast(u.error ? 'No se pudo guardar.' : 'Datos guardados.', u.error ? 'error' : '');
      } }));

      // Citas
      var h = cit.horario || {};
      var dur = el('input', { class: 'input sm', type: 'number', min: '15', step: '15', value: cit.duracion || 30 });
      var ant = el('input', { class: 'input sm', type: 'number', min: '0', step: '1', value: cit.anticipacion_horas || 12 });
      var servs = el('input', { class: 'input sm', value: (cit.servicios || []).join(', ') });
      var horario = el('div', { class: 'horario' }, DIAS.map(function (dn, i) {
        var k = String(i + 1), v = h[k];
        return el('label', { class: 'h-row' }, [el('span', { text: dn }), el('input', { class: 'input sm', type: 'time', 'data-d': k, 'data-p': '0', value: v ? v[0] : '' }), el('input', { class: 'input sm', type: 'time', 'data-d': k, 'data-p': '1', value: v ? v[1] : '' })]);
      }));
      var citCard = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Citas en línea' }),
        el('div', { class: 'grid2' }, [el('div', { class: 'field' }, [el('label', { text: 'Duración (minutos)' }), dur]), el('div', { class: 'field' }, [el('label', { text: 'Anticipación mínima (horas)' }), ant]),
          el('div', { class: 'field full' }, [el('label', { text: 'Servicios que se pueden reservar (separados por coma)' }), servs])]),
        el('div', { class: 'field', style: 'margin-top:12px' }, [el('label', { text: 'Horario de atención (deja vacío los días cerrados)' }), horario]),
        el('button', { class: 'btn btn-dark btn-sm', type: 'button', style: 'margin-top:14px', text: 'Guardar horario', onclick: async function () {
          var nh = {};
          horario.querySelectorAll('input').forEach(function (i) { if (i.value) (nh[i.dataset.d] = nh[i.dataset.d] || ['', ''])[i.dataset.p] = i.value; });
          Object.keys(nh).forEach(function (d) { if (!nh[d][0] || !nh[d][1]) delete nh[d]; });
          var n = Object.assign({}, cit, { duracion: Math.max(15, Number(dur.value) || 30), anticipacion_horas: Math.max(0, Number(ant.value) || 0), horario: nh,
            servicios: servs.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean) });
          var u = await sb.from('ajustes').update({ valor: n }).eq('clave', 'citas');
          A.olvidar('config_citas');
          A.toast(u.error ? 'No se pudo guardar.' : 'Horario guardado.', u.error ? 'error' : '');
        } })]);

      // Documentos que se piden en cada servicio
      var listas = Object.assign({}, cfg.checklists || {});
      var svc = el('select', { class: 'input sm', 'aria-label': 'Servicio' }, Object.keys(A.SERVICIOS).filter(function (k) { return !A.SERVICIOS[k].oculto || k === 'notaria'; }).map(function (k) { return el('option', { value: k, text: A.SERVICIOS[k].label }); }));
      var docs = el('textarea', { class: 'input', style: 'min-height:190px', maxlength: 4000, 'aria-label': 'Documentos, uno por línea' });
      function mostrar() { docs.value = (listas[svc.value] || []).join('\n'); }
      svc.addEventListener('change', mostrar); mostrar();
      var docCard = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Documentos por servicio' }),
        el('p', { class: 'muted', style: 'margin-bottom:10px', text: 'Lo que se le pide al cliente en cada servicio, uno por línea. Cada caso nuevo copia esta lista; en cada caso puedes agregar o quitar.' }),
        el('div', { class: 'field' }, [el('label', { text: 'Servicio' }), svc]), el('div', { class: 'field', style: 'margin-top:10px' }, [el('label', { text: 'Documentos (uno por línea)' }), docs]),
        el('button', { class: 'btn btn-dark btn-sm', type: 'button', style: 'margin-top:14px', text: 'Guardar lista', onclick: async function () {
          listas[svc.value] = docs.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 40);
          var u = await sb.from('ajustes').update({ valor: listas }).eq('clave', 'checklists');
          A.toast(u.error ? 'No se pudo guardar.' : 'Lista de ' + A.SERVICIOS[svc.value].label + ' guardada.', u.error ? 'error' : '');
        } })]);

      // Integraciones
      var intCard = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Integraciones' }), el('p', { class: 'muted', style: 'margin-bottom:12px', text: 'El CRM ya está preparado para cada una. Las que dicen «Por conectar» se activan al registrar las claves de tus cuentas.' })]);
      var integ = await A.integraciones();
      INTEG.forEach(function (x) {
        var on = x[2] === true || (x[2] && integ[x[2]]);
        var detalle = x[1];
        var gci = integ.calendarioInfo && integ.calendarioInfo.google;
        if (x[2] === 'calendario' && on && gci && gci.conectado && gci.ultimo_sync) detalle += ' Última sincronización ' + A.hace(gci.ultimo_sync) + '.';
        else if (x[2] === 'calendario' && on && integ.calendarioInfo && integ.calendarioInfo.ultima) detalle += ' Google revisó el enlace por última vez ' + A.hace(integ.calendarioInfo.ultima) + '.';
        intCard.appendChild(el('div', { class: 'integ' }, [el('span', { class: 'ti-ico' }, [A.icon(x[3], 'icon-sm')]), el('div', null, [el('b', { text: x[0] }), el('span', { class: 'muted', text: detalle })]),
          el('span', { class: 'pill ' + (on ? 'completado' : 'pendiente'), text: on ? 'Activo' : 'Por conectar' })]));
      });
      // Direcciones para configurar en Meta y Square
      function copiar(txt) { return el('button', { class: 'mini-btn', type: 'button', text: 'Copiar', onclick: function () { navigator.clipboard.writeText(txt).then(function () { A.toast('Copiado.'); }); } }); }
      intCard.appendChild(el('div', { class: 'field', style: 'margin-top:14px' }, [el('label', { text: 'Webhook para Meta (WhatsApp, Instagram, Messenger y anuncios)' }),
        el('div', { style: 'display:flex;gap:8px;align-items:center' }, [el('code', { style: 'flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px', text: FN + 'meta-webhook' }), copiar(FN + 'meta-webhook')])]));
      intCard.appendChild(el('div', { class: 'field', style: 'margin-top:10px' }, [el('label', { text: 'Webhook para Square (developer.squareup.com → tu app → Webhooks → Subscriptions → Add subscription, en Production). Eventos: payment.created, payment.updated, refund.updated, subscription.created, subscription.updated, invoice.payment_made e invoice.scheduled_charge_failed' }),
        el('div', { style: 'display:flex;gap:8px;align-items:center' }, [el('code', { style: 'flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px', text: FN + 'square-webhook' }), copiar(FN + 'square-webhook')])]));
      // Prueba de la conexión con Square: confirma que la clave sirve y en qué sucursal entra el dinero
      var prueba = el('div', { class: 'muted', style: 'font-size:12.5px;margin-top:6px' });
      intCard.appendChild(el('div', { style: 'margin-top:10px' }, [el('button', { class: 'mini-btn', type: 'button', text: 'Probar conexión con Square', onclick: async function () {
        prueba.textContent = 'Probando…';
        var r = await sb.functions.invoke('square-pago', { body: { tipo: 'probar' } });
        if (r.error) { var e = {}; try { e = await r.error.context.json(); } catch (_) { /* */ } prueba.textContent = '✕ ' + (e.codigo === 'no_conectado' ? 'Falta guardar el Access Token de Square (abajo, en Claves de integración).' : (e.error || 'No se pudo conectar con Square.')); return; }
        var d = r.data || {}, suc = (d.sucursales || []).filter(function (l) { return l.id === d.usada; })[0];
        prueba.textContent = '✓ Square conectado' + (d.pruebas ? ' en MODO DE PRUEBAS (sandbox): usa el Access Token de Production para cobrar de verdad' : ' (producción)') +
          '. El dinero entra a la sucursal «' + ((suc && suc.nombre) || d.usada) + '».' + (integ.webhook_pagos ? '' : ' Falta la Signature key del webhook para que los pagos se marquen solos.');
      } }), prueba]));
      // Últimos eventos recibidos
      var ev = await sb.from('integraciones_eventos').select('*').order('created_at', { ascending: false }).limit(8);
      if ((ev.data || []).length) {
        intCard.appendChild(el('h3', { class: 't', style: 'margin-top:18px', text: 'Actividad reciente' }));
        ev.data.forEach(function (e) {
          intCard.appendChild(el('div', { class: 'muted', style: 'display:flex;gap:8px;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line);font-size:13px' }, [
            el('span', { text: (e.ok ? '✓ ' : '✕ ') + (e.tipo === 'clave_guardada' ? 'Integraciones' : (FUENTES[e.fuente] || e.fuente)) + ' · ' + e.tipo.replace(/_/g, ' ') + (e.detalle ? ' · ' + e.detalle : '') }), el('span', { style: 'flex:none', text: A.hace(e.created_at) })]));
        });
      }

      // Claves de integración: se guardan cifradas y no se pueden volver a leer desde el panel
      var CLAVES = [
        ['META_APP_SECRET', 'Clave secreta de la app de Meta', 'developers.facebook.com → AVA CRM → Configuración → Básica → Clave secreta'],
        ['WHATSAPP_TOKEN', 'Token del usuario del sistema', 'Portafolio → Usuarios del sistema → Generar token (no vence)'],
        ['WHATSAPP_PHONE_ID', 'Phone number ID de WhatsApp', 'App → WhatsApp → Configuración de la API (número largo, no el teléfono)'],
        ['META_PAGE_ID', 'ID de la página de Facebook', 'Página de AVA → Información → Identificador'],
        ['WHATSAPP_TEMPLATE', 'Nombre de la plantilla de avisos (opcional)', 'Si no se llena se usa «aviso_ava»'],
        ['WAHA_URL', 'Dirección del servidor de WhatsApp (WAHA)', 'Por ejemplo https://waha.avamultiservices.com'],
        ['WAHA_API_KEY', 'Clave API de WAHA', 'La que mostró el instalador al final (también: sudo cat /opt/waha/.env)'],
        ['META_AD_ACCOUNT_ID', 'ID de la cuenta publicitaria de Meta', 'Configuración del negocio → Cuentas publicitarias → el número de la cuenta (sin «act_»). Activa la sección Meta Ads'],
        ['META_ADS_TOKEN', 'Token de Meta Ads (opcional)', 'Token del usuario del sistema con ads_read y ads_management. Si el de WhatsApp ya tiene esos permisos, déjalo vacío'],
        ['SQUARE_ACCESS_TOKEN', 'Access Token de Square (pagos con tarjeta)', 'developer.squareup.com → tu app → arriba elige Production → Credentials → Production Access token (empieza con EAAA…)'],
        ['SQUARE_WEBHOOK_SIGNATURE_KEY', 'Signature key del webhook de Square', 'developer.squareup.com → tu app → Webhooks → Subscriptions → tu webhook → Signature key'],
        ['SQUARE_LOCATION_ID', 'Location ID de Square (opcional)', 'developer.squareup.com → tu app → Locations (empieza con L…). Si lo dejas vacío se usa la primera sucursal activa'],
        ['GROQ_API_KEY', 'Clave de Groq (IA gratuita)', 'console.groq.com → API Keys (gsk_…)'],
        ['TWILIO_ACCOUNT_SID', 'Account SID de Twilio (llamadas)', 'console.twilio.com → Account Info → Account SID (empieza con AC)'],
        ['TWILIO_AUTH_TOKEN', 'Auth Token de Twilio', 'console.twilio.com → Account Info → Auth Token'],
        ['TWILIO_API_KEY_SID', 'API Key SID de Twilio', 'console.twilio.com → Account → API keys & tokens → Create API key (Standard) → SID (empieza con SK)'],
        ['TWILIO_API_KEY_SECRET', 'API Key Secret de Twilio', 'El «Secret» que aparece una sola vez al crear la API key'],
        ['TWILIO_NUMERO', 'Número de Twilio de AVA', 'Phone Numbers → Active numbers (por ejemplo +12145550123). El CRM lo configura solo.'],
        ['QB_CLIENT_ID', 'Client ID de QuickBooks', 'developer.intuit.com → tu app → Keys and credentials → Client ID'],
        ['QB_CLIENT_SECRET', 'Client Secret de QuickBooks', 'developer.intuit.com → tu app → Keys and credentials → Client Secret'],
        ['GOOGLE_CLIENT_ID', 'Client ID de Google (Calendar)', 'console.cloud.google.com → APIs y servicios → Credenciales → tu cliente OAuth → ID de cliente (termina en .apps.googleusercontent.com)'],
        ['GOOGLE_CLIENT_SECRET', 'Client Secret de Google (Calendar)', 'El «Secreto del cliente» del mismo cliente OAuth (empieza con GOCSPX-)']
      ];
      var claveCard = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Claves de integración' }),
        el('p', { class: 'muted', style: 'margin-bottom:12px', text: 'Pega aquí las claves de Meta, Square y Groq. Se guardan cifradas y nadie puede volver a verlas; para cambiar una, pega la nueva.' })]);
      var cfgClaves = (await sb.rpc('claves_configuradas')).data || {};
      CLAVES.forEach(function (c) {
        var inp = el('input', { class: 'input sm', type: c[0] === 'WHATSAPP_PHONE_ID' || c[0] === 'META_PAGE_ID' || c[0] === 'WHATSAPP_TEMPLATE' || c[0] === 'META_AD_ACCOUNT_ID' || c[0] === 'WAHA_URL' || c[0] === 'SQUARE_LOCATION_ID' ? 'text' : 'password', autocomplete: 'off', placeholder: cfgClaves[c[0]] ? '•••••••• (guardada)' : 'Pegar aquí', 'aria-label': c[1] });
        var pill = el('span', { class: 'pill ' + (cfgClaves[c[0]] ? 'completado' : 'pendiente'), text: cfgClaves[c[0]] ? 'Guardada' : 'Falta' });
        claveCard.appendChild(el('div', { class: 'field', style: 'margin-top:10px' }, [
          el('label', { style: 'display:flex;justify-content:space-between;gap:8px;align-items:center' }, [el('span', { text: c[1] }), pill]),
          el('div', { style: 'display:flex;gap:8px' }, [inp, el('button', { class: 'mini-btn', type: 'button', text: 'Guardar', onclick: async function () {
            var v = inp.value.trim(); if (!v) { inp.focus(); return; }
            var r = await sb.rpc('guardar_clave_integracion', { p_nombre: c[0], p_valor: v });
            if (r.error) { A.toast('No se pudo guardar la clave.', 'error'); return; }
            inp.value = ''; inp.placeholder = '•••••••• (guardada)'; pill.className = 'pill completado'; pill.textContent = 'Guardada';
            A.limpiarIntegraciones(); A.toast(c[1] + ' guardada. Se activa en 1 minuto.');
          } })]),
          el('span', { class: 'muted', style: 'font-size:12px', text: c[2] })
        ]));
      });

      // Automáticos
      var autoCard = el('div', { class: 'card' }, [el('h3', { class: 't', text: 'Tareas automáticas' }),
        el('p', { class: 'muted', text: 'Cada día: recordatorios de citas, pagos y documentos. El día 1 de cada mes: casos de contabilidad mensual. El 1 de abril: casos y avisos de Franchise Tax para clientes con LLC.' }),
        el('div', { class: 'row2', style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px' }, [
          el('button', { class: 'mini-btn', type: 'button', text: 'Generar contabilidad de este mes', onclick: async function () { var r = await sb.rpc('generar_contabilidad_mes', { p_fecha: A.hoyISO() }); A.toast(r.error ? 'No se pudo.' : r.data + ' casos creados.', r.error ? 'error' : ''); } }),
          el('button', { class: 'mini-btn', type: 'button', text: 'Generar Franchise Tax ' + new Date().getFullYear(), onclick: async function () { if (!confirm('¿Crear los casos de Franchise Tax ' + new Date().getFullYear() + ' para tus clientes con LLC?')) return; var r = await sb.rpc('generar_franchise_tax', { p_anio: new Date().getFullYear() }); A.toast(r.error ? 'No se pudo.' : r.data + ' casos creados.', r.error ? 'error' : ''); } })
        ])]);

      var wahaCard = tarjetaWaha(), qbCard = tarjetaQb(), gcCard = tarjetaGoogle(), correoCard = tarjetaCorreo();
      cont.appendChild(el('div', { class: 'cols' }, [el('div', null, [negCard, citCard, correoCard, docCard]), el('div', null, [wahaCard, gcCard, qbCard, intCard, claveCard, autoCard, A.tarjetaSorpresas ? A.tarjetaSorpresas() : null])]));
      // Regreso de Google después de autorizar
      var gcr = location.search.match(/gc=(\w+)/);
      if (gcr) { A.toast({ ok: 'Google conectado. Tus citas se están pasando a Google y, si marcaste Gmail, los correos ya salen desde tu cuenta.', cancelado: 'Se canceló la conexión con Google.' }[gcr[1]] || 'No se pudo conectar Google Calendar. Mira el motivo en «Actividad reciente».', gcr[1] === 'ok' ? '' : 'error'); history.replaceState(null, '', location.pathname + '#/ajustes'); A.limpiarIntegraciones(); }
      // Regreso de QuickBooks después de autorizar
      var qbr = location.search.match(/qb=(\w+)/);
      if (qbr) { A.toast({ ok: 'QuickBooks conectado. La primera sincronización corre en la próxima hora, o toca «Enviar ahora».', cancelado: 'Se canceló la conexión con QuickBooks.' }[qbr[1]] || 'No se pudo conectar QuickBooks. Revisa el Client ID, el Client Secret y la Redirect URI.', qbr[1] === 'ok' ? '' : 'error'); history.replaceState(null, '', location.pathname + '#/ajustes'); A.limpiarIntegraciones(); }
    }
  });
})();
