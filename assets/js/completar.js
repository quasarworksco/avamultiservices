/* AVA Multiservices — Completar mi información
   El cliente abre su enlace personal (?t=…) y solo ve lo que le falta del Formulario de Inicio.
   La llave pública solo puede consultar QUÉ falta (nunca los datos ya enviados) y completar lo que falta. */
(function () {
  'use strict';

  var CONFIG = {
    supabaseUrl: 'https://szmkcwtkorsndvmxywai.supabase.co',
    supabaseKey: 'sb_publishable_Ri5Pcd0a9dphA8W5qJ2YvQ_veqm7I26',
    bucket: 'documentos',
    carpeta: 'inicio',
    maxBytes: 10 * 1024 * 1024
  };

  var $ = function (s) { return document.querySelector(s); };
  var form = $('#form-completar');
  var loadEl = $('#c-load');
  var msgEl = $('#c-msg');
  var statusEl = form.querySelector('.f-status');
  var sendBtn = $('#f-send');
  var token = (new URLSearchParams(location.search).get('t') || '').trim();
  var solicitud = null;
  var pending = 0;
  var subidos = {};

  function headers(extra) {
    var h = { apikey: CONFIG.supabaseKey, Authorization: 'Bearer ' + CONFIG.supabaseKey };
    for (var k in extra) h[k] = extra[k];
    return h;
  }
  function rpc(fn, body) {
    return fetch(CONFIG.supabaseUrl + '/rest/v1/rpc/' + fn, {
      method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var err = new Error((data && data.message) || 'No pudimos conectar. Inténtalo de nuevo.');
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }
  function showStatus(msg, kind) { statusEl.textContent = msg; statusEl.className = 'f-status show ' + kind; }
  function clearStatus() { statusEl.className = 'f-status'; }

  function mensaje(icono, titulo, texto, ok) {
    loadEl.hidden = true;
    form.hidden = true;
    msgEl.hidden = false;
    msgEl.classList.toggle('ok', !!ok);
    msgEl.querySelector('.c-ico use').setAttribute('href', '#i-' + icono);
    msgEl.querySelector('h2').textContent = titulo;
    msgEl.querySelector('p').textContent = texto;
    $('#c-intro').hidden = true;
    var w = msgEl.querySelector('.btn');
    w.hidden = !!ok;
  }
  function listo() {
    $('#c-title').innerHTML = '¡Gracias, <span class="serif">todo listo</span>!';
    mensaje('check', 'Recibimos tu información', 'Nuestro equipo la revisará y te avisaremos por WhatsApp o correo si necesitamos algo más.', true);
  }

  /* ---------- Cargar qué falta ---------- */
  function mostrar(faltan) {
    var n = 0;
    form.querySelectorAll('.c-item').forEach(function (it) {
      var on = faltan.indexOf(it.dataset.falta) !== -1;
      it.hidden = !on;
      if (on) it.querySelector('.n').textContent = ++n;
    });
    loadEl.hidden = true;
    form.hidden = false;
  }

  if (!/^[0-9a-f-]{36}$/i.test(token)) {
    mensaje('clock', 'Este enlace no es válido', 'Revisa que hayas abierto el enlace completo que te enviamos, o escríbenos y te mandamos uno nuevo.');
    return;
  }
  rpc('solicitud_pendiente', { p_token: token }).then(function (d) {
    if (!d) { mensaje('clock', 'Este enlace ya no está disponible', 'Escríbenos por WhatsApp y con gusto te ayudamos a terminar.'); return; }
    if (d.cerrada) { mensaje('clock', 'Tu formulario ya está en revisión', 'Nuestro equipo ya está trabajando con tu información. Si necesitas cambiar algo, escríbenos.'); return; }
    solicitud = d;
    if (d.nombre) $('#c-title').innerHTML = escapeHtml(d.nombre) + ', ya casi <span class="serif">terminamos</span>';
    var faltan = d.faltan || [];
    if (!faltan.length) { listo(); return; }
    mostrar(faltan);
  }).catch(function () {
    mensaje('clock', 'No pudimos cargar tu formulario', 'Revisa tu conexión a internet y vuelve a abrir el enlace. Si sigue igual, escríbenos.');
  });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
  }

  /* ---------- SSN ---------- */
  var ssn = $('#f-ssn');
  ssn.addEventListener('input', function () {
    var d = ssn.value.replace(/\D/g, '').slice(0, 9);
    var out = d.slice(0, 3);
    if (d.length > 3) out += '-' + d.slice(3, 5);
    if (d.length > 5) out += '-' + d.slice(5);
    ssn.value = out;
    ssn.closest('.c-item').classList.remove('invalid');
  });
  form.querySelector('.ssn-toggle').addEventListener('click', function () {
    ssn.type = ssn.type === 'password' ? 'text' : 'password';
  });
  $('#f-empleador').addEventListener('input', function () { this.closest('.c-item').classList.remove('invalid'); });

  /* ---------- Documentos ---------- */
  function extension(file) {
    var m = /\.([a-z0-9]{2,5})$/i.exec(file.name);
    if (m) return m[1].toLowerCase();
    return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' })[file.type] || 'bin';
  }
  function contentType(file) {
    if (file.type) return file.type;
    var ext = extension(file);
    return ext === 'heic' || ext === 'heif' ? 'image/' + ext : ext === 'pdf' ? 'application/pdf' : 'image/jpeg';
  }
  function resetDrop(drop) {
    delete subidos[drop.dataset.key];
    drop.classList.remove('has-file', 'uploaded', 'error', 'uploading');
    drop.querySelector('input[type=file]').value = '';
    drop.querySelector('.d-ico').innerHTML = '<svg class="icon icon-lg"><use href="#i-upload"/></svg>';
    drop.querySelector('.d-t').textContent = drop.dataset.title;
    drop.querySelector('.d-s').textContent = drop.dataset.sub;
    drop.querySelector('.d-bar').style.width = '0';
  }
  function uploadFile(drop, file) {
    var bar = drop.querySelector('.d-bar');
    var sub = drop.querySelector('.d-s');
    var key = drop.dataset.key;
    var path = CONFIG.carpeta + '/' + solicitud.id + '/' + key + '-' + Date.now() + '.' + extension(file);
    var xhr = new XMLHttpRequest();
    xhr.open('POST', CONFIG.supabaseUrl + '/storage/v1/object/' + CONFIG.bucket + '/' + path);
    var h = headers({ 'Content-Type': contentType(file), 'x-upsert': 'false' });
    for (var k in h) xhr.setRequestHeader(k, h[k]);
    xhr.upload.addEventListener('progress', function (e) {
      if (!e.lengthComputable) return;
      var p = Math.round((e.loaded / e.total) * 100);
      bar.style.width = p + '%';
      sub.textContent = 'Subiendo… ' + p + '%';
    });
    function fail(msg) {
      pending--;
      drop.classList.remove('uploading');
      drop.classList.add('error');
      sub.textContent = msg;
      bar.style.width = '0';
    }
    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        pending--;
        drop.classList.remove('uploading');
        drop.classList.add('uploaded');
        subidos[key] = path;
        sub.textContent = 'Subido correctamente';
        bar.style.width = '100%';
      } else fail('No se pudo subir. Quita el archivo e inténtalo de nuevo.');
    };
    xhr.onerror = function () { fail('Error de conexión. Quita el archivo e inténtalo de nuevo.'); };
    pending++;
    drop.classList.add('uploading');
    xhr.send(file);
  }

  form.querySelectorAll('.drop').forEach(function (drop) {
    var input = drop.querySelector('input[type=file]');
    drop.dataset.title = drop.querySelector('.d-t').textContent;
    drop.dataset.sub = drop.querySelector('.d-s').textContent;
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.add('drag'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove('drag'); }); });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file || !solicitud) return;
      var okType = /^image\//.test(file.type) || file.type === 'application/pdf' || /\.(heic|heif|pdf|jpe?g|png|webp)$/i.test(file.name);
      if (!okType) { showStatus('Solo se aceptan imágenes o PDF.', 'error'); input.value = ''; return; }
      if (file.size > CONFIG.maxBytes) { showStatus('El archivo "' + file.name + '" supera los 10 MB.', 'error'); input.value = ''; return; }
      clearStatus();
      drop.closest('.c-item').classList.remove('invalid');
      drop.classList.add('has-file');
      drop.querySelector('.d-t').textContent = file.name;
      var ico = drop.querySelector('.d-ico');
      if (/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
        var img = document.createElement('img');
        img.alt = '';
        img.src = URL.createObjectURL(file);
        ico.innerHTML = '';
        ico.appendChild(img);
      } else ico.innerHTML = '<svg class="icon icon-lg"><use href="#i-file"/></svg>';
      uploadFile(drop, file);
    });
    drop.querySelector('.d-remove').addEventListener('click', function (e) {
      e.preventDefault();
      if (drop.classList.contains('uploading')) return;
      resetDrop(drop);
    });
  });

  /* ---------- Enviar ---------- */
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!solicitud || sendBtn.classList.contains('loading')) return;
    if (pending > 0) { showStatus('Espera a que terminen de subir los documentos.', 'info'); return; }
    if (form.querySelector('.c-item:not([hidden]) .drop.error')) { showStatus('Uno de los documentos no se pudo subir. Quítalo y súbelo de nuevo.', 'error'); return; }

    var digits = ssn.value.replace(/\D/g, '');
    var ssnItem = form.querySelector('[data-falta="ssn"]');
    if (!ssnItem.hidden && digits.length > 0 && digits.length !== 9) {
      ssnItem.classList.add('invalid');
      showStatus('El número de Seguro Social debe tener 9 dígitos.', 'error');
      ssn.focus();
      return;
    }
    var emp = $('#f-empleador').value.trim();
    var empItem = form.querySelector('[data-falta="empleo"]');
    if (!empItem.hidden && emp.length === 1) {
      empItem.classList.add('invalid');
      showStatus('Escribe el nombre completo de tu lugar de empleo.', 'error');
      return;
    }

    // Qué quedó sin responder (se puede enviar por partes)
    var vacios = [];
    form.querySelectorAll('.c-item:not([hidden])').forEach(function (it) {
      var f = it.dataset.falta, ok;
      if (f === 'ssn') ok = digits.length === 9 || !!subidos['seguro-social'];
      else if (f === 'licencia') ok = !!subidos.licencia;
      else if (f === 'domicilio') ok = !!subidos.factura;
      else ok = emp.length >= 2;
      if (!ok) vacios.push(it);
    });
    var visibles = form.querySelectorAll('.c-item:not([hidden])').length;
    if (vacios.length === visibles) {
      vacios.forEach(function (it) { it.classList.add('invalid'); });
      showStatus('Completa al menos uno de los puntos para enviar.', 'error');
      vacios[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    var docs = {};
    form.querySelectorAll('.c-item:not([hidden]) .drop').forEach(function (d) {
      if (subidos[d.dataset.key]) docs[d.dataset.key] = subidos[d.dataset.key];
    });
    sendBtn.classList.add('loading');
    clearStatus();
    rpc('solicitud_completar', {
      p_token: token,
      p_ssn: digits.length === 9 ? digits : null,
      p_empleador: emp.length >= 2 ? emp : null,
      p_docs: docs
    }).then(function (r) {
      sendBtn.classList.remove('loading');
      var faltan = (r && r.faltan) || [];
      if (!faltan.length) { listo(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      // Quedó algo pendiente: se muestra solo eso
      ssn.value = '';
      form.querySelectorAll('.drop').forEach(resetDrop);
      form.querySelectorAll('.c-item').forEach(function (it) { it.classList.remove('invalid'); });
      mostrar(faltan);
      showStatus('¡Gracias! Guardamos lo que enviaste. Cuando puedas, completa lo que aún falta.', 'info');
    }).catch(function (err) {
      sendBtn.classList.remove('loading');
      showStatus(err.message || 'No pudimos enviar. Inténtalo de nuevo.', 'error');
    });
  });
})();
