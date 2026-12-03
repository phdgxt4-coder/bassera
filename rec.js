/* بصيرة - تسجيل آخر دقيقة صوت قبل الطوارئ (اختياري وبموافقة صريحة).
 * بنحتفظ بآخر 60 ثانية بس في الذاكرة، ومبنحفظ حاجة على الموبايل غير لما تدخل الطوارئ أو الإنذار.
 * التسجيل بيفضل على الموبايل ده بس (IndexedDB)، مبيترفعش أبدًا، وتقدر تمسحه.
 * حد معروف: المتصفح بيقفل الميكروفون لما التطبيق مش قدامك أو الشاشة تتقفل، فالتسجيل بيقف وقتها. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var $ = B.$, Speech = B.Speech, Settings = B.Settings;
  var SECONDS = 60, MAX_CLIPS = 5, TARGET_RATE = 16000;
  var stream = null, ctx = null, proc = null, src = null, ring = null, rate = 0, factor = 1;
  var lastSnap = 0, w = 0, filled = 0, state = 'off', startedAt = 0, playing = null;

  /* ---------- التخزين ---------- */
  function db() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('no idb')); return; }
      var r = indexedDB.open('baseera-rec', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('clips', { keyPath: 'id', autoIncrement: true }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction('clips', mode), out = fn(t.objectStore('clips'));
        t.oncomplete = function () { d.close(); res(out && out.result !== undefined ? out.result : undefined); };
        t.onerror = function () { d.close(); rej(t.error); };
      });
    });
  }
  function list() {
    return tx('readonly', function (s) { return s.getAll(); }).then(function (a) { return (a || []).sort(function (x, y) { return y.at - x.at; }); });
  }
  function remove(id) { return tx('readwrite', function (s) { return s.delete(id); }); }
  function clearAll() { return tx('readwrite', function (s) { return s.clear(); }); }

  /* ---------- WAV ---------- */
  function wav(samples, sr) {
    var buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    function str(o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (var i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, samples[i], true);
    return new Blob([buf], { type: 'audio/wav' });
  }

  /* ---------- التقاط الصوت ---------- */
  var muted = false;
  function onAudio(e) {
    if (muted) return;
    var d = e.inputBuffer.getChannelData(0), acc = 0, n = 0;
    for (var i = 0; i < d.length; i++) {
      acc += d[i]; n++;
      if (n === factor) {
        var x = Math.max(-1, Math.min(1, acc / n));
        ring[w] = x < 0 ? x * 0x8000 : x * 0x7fff;
        w = (w + 1) % ring.length;
        if (filled < ring.length) filled++;
        acc = 0; n = 0;
      }
    }
  }

  function begin() {
    if (state === 'on') return Promise.resolve(true);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { state = 'unsupported'; return Promise.resolve(false); }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { state = 'unsupported'; return Promise.resolve(false); }
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } }).then(function (s) {
      stream = s; muted = false;
      s.getAudioTracks().forEach(function (t) {
        // لو النظام كتم الميكروفون (مكالمة، تطبيق تاني)، الصوت اللي في الذاكرة بيتمسح: مبنحفظش صمت على إنه تسجيل
        t.onmute = function () { muted = true; filled = 0; w = 0; };
        t.onunmute = function () { muted = false; filled = 0; w = 0; };
        t.onended = function () { end(); };
      });
      ctx = new AC();
      rate = ctx.sampleRate;
      factor = Math.max(1, Math.round(rate / TARGET_RATE));
      ring = new Int16Array(Math.round(rate / factor) * SECONDS);
      w = 0; filled = 0; startedAt = Date.now();
      src = ctx.createMediaStreamSource(s);
      proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = onAudio;
      var mute = ctx.createGain(); mute.gain.value = 0;
      src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
      if (ctx.state === 'suspended') ctx.resume();
      state = 'on';
      cue();
      refresh();
      return true;
    }).catch(function (e) {
      state = e && e.name === 'NotAllowedError' ? 'denied' : 'error';
      refresh();
      return false;
    });
  }

  function end() {
    try { if (proc) { proc.onaudioprocess = null; proc.disconnect(); } } catch (e) { /* تجاهل */ }
    try { if (src) src.disconnect(); } catch (e) { /* تجاهل */ }
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    if (ctx) { try { ctx.close(); } catch (e) { /* تجاهل */ } }
    stream = ctx = proc = src = null;
    ring = null; w = 0; filled = 0;      // مبنحتفظش بصوت قديم بعد الوقف: الصوت المحفوظ دايمًا متصل ومظبوط
    if (state === 'on') state = 'off';
    refresh();
  }

  function seconds() { return ring ? Math.floor(filled / (rate / factor)) : 0; }

  /* بتحفظ اللي في الذاكرة دلوقتي (لحد 60 ثانية) كملف على الموبايل */
  function snapshot(reason) {
    if (state !== 'on' || !ring || seconds() < 2) return Promise.resolve(null);
    if (Date.now() - lastSnap < 90000) return Promise.resolve(null);   // مبنكررش الحفظ كل ما تتنقل بين الشاشات
    lastSnap = Date.now();
    var n = filled, out = new Int16Array(n), start = (w - n + ring.length) % ring.length;
    for (var i = 0; i < n; i++) out[i] = ring[(start + i) % ring.length];
    var sr = Math.round(rate / factor);
    var clip = { at: Date.now(), reason: reason || 'emergency', seconds: Math.round(n / sr), blob: wav(out, sr) };
    return tx('readwrite', function (s) { return s.add(clip); })
      .then(function () { return list(); })
      .then(function (all) { return Promise.all(all.slice(MAX_CLIPS).map(function (c) { return remove(c.id); })); })
      .then(function () { return clip; })
      .catch(function () { return null; });
  }

  /* نغمة قصيرة واهتزاز كل ما الميكروفون يبدأ، عشان محدش يتسجّل من غير ما يعرف */
  function cue() {
    try {
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.18);
    } catch (e) { /* تجاهل */ }
  }

  /* ---------- التسمية والإعدادات ---------- */
  function statusText() {
    if (!Settings.get('recConsent')) return 'تسجيل آخر دقيقة قبل الطوارئ: مقفول';
    if (state === 'on') return 'تسجيل آخر دقيقة قبل الطوارئ: شغال';
    if (state === 'denied') return 'تسجيل آخر دقيقة: الميكروفون مرفوض من المتصفح';
    if (state === 'unsupported') return 'تسجيل آخر دقيقة: المتصفح ده مش بيدعمه';
    return 'تسجيل آخر دقيقة قبل الطوارئ: موافق بس واقف دلوقتي';
  }
  function refresh() {
    var b = $('#btn-rec'); if (!b) return;
    var l = statusText();
    b.setAttribute('data-say', l); b.setAttribute('aria-label', l);
    b.querySelector('.t').textContent = l;
  }
  B.labelHooks.push(refresh);

  var CONSENT =
    'ده تسجيل صوت اختياري، ومش هيشتغل غير لو وافقت دلوقتي. لو وافقت، الموبايل هيحتفظ بآخر دقيقة بس من الصوت اللي حواليك، وهو في الذاكرة بس. ' +
    'ومش هيتحفظ على الموبايل غير لما تدخل الطوارئ أو تشغّل الإنذار. التسجيل بيفضل على موبايلك إنت بس، ومبيتبعتش لأي حد ومبيترفعش على أي مكان، وتقدر تمسحه في أي وقت. ' +
    'وخد بالك: لما تقفل بصيرة أو الشاشة تتقفل، أندرويد بيقفل الميكروفون والتسجيل بيقف. يعني بيشتغل وبصيرة مفتوحة قدامك بس. ' +
    'لو موافق اضغط موافق، ولو لأ اضغط لأ.';

  B.screens['rec-consent'] = {
    enter: function () { $('#rec-consent-text').textContent = CONSENT; },
    announce: function (q) { Speech.say(CONSENT, q); },
    leave: function () {}
  };
  B.Actions['rec-toggle'] = function () {
    if (Settings.get('recConsent')) {
      Settings.set('recConsent', false); end(); state = 'off';
      B.refreshSettingsLabels();
      Speech.say('وقفت التسجيل ومسحت الصوت اللي كان في الذاكرة. التسجيلات اللي اتحفظت قبل كده لسه موجودة، وتقدر تمسحها من تسجيلات الطوارئ المحفوظة.');
      return;
    }
    B.show('rec-consent');
  };
  B.Actions['rec-yes'] = function () {
    Settings.set('recConsent', true);
    Settings.set('warnedMic', true);
    begin().then(function (ok) {
      B.goBack();
      B.refreshSettingsLabels();
      // بعد ما شاشة الإعدادات تخلّص كلامها، عشان التأكيد مايتقطعش
      setTimeout(function () { Speech.say(ok
        ? 'تمام، التسجيل شغال. افتكر إنه بيشتغل وبصيرة مفتوحة قدامك بس.'
        : state === 'denied' ? 'المتصفح رفض الميكروفون. اسمح له من إعدادات الموقع وجرّب تاني.' : 'مقدرتش أشغّل الميكروفون على الموبايل ده.', { interrupt: false }); }, 600);
    });
  };
  B.Actions['rec-no'] = function () { Settings.set('recConsent', false); B.goBack(); setTimeout(function () { Speech.say('ماشي، مفيش تسجيل.', { interrupt: false }); }, 600); };

  /* ---------- شاشة التسجيلات ---------- */
  function count(n) { return n === 1 ? 'تسجيل واحد' : n === 2 ? 'تسجيلين' : n <= 10 ? window.BaseeraEgy.numberWords(n) + ' تسجيلات' : window.BaseeraEgy.numberWords(n) + ' تسجيل'; }
  function fmt(t) {
    var d = new Date(t);
    return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }) + ' ' + d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
  }
  function render() {
    return list().then(function (all) {
      var box = $('#recs-list'); box.innerHTML = '';
      $('#recs-hint').textContent = all.length
        ? 'عندك ' + count(all.length) + ' على الموبايل ده بس. مفيش حاجة اتبعتت لأي حد.'
        : 'مفيش تسجيلات محفوظة.';
      $('#recs-clear').hidden = !all.length;
      all.forEach(function (c) {
        var row = document.createElement('div'); row.className = 'cslot';
        var p = document.createElement('button'); p.type = 'button'; p.className = 'big';
        p.setAttribute('data-action', 'rec-play'); p.setAttribute('data-id', c.id);
        var l = 'شغّل تسجيل ' + fmt(c.at) + '، ' + window.BaseeraEgy.numberWords(c.seconds) + ' ثانية';
        p.setAttribute('data-say', l); p.setAttribute('aria-label', l);
        p.innerHTML = '<span class="t"></span>'; p.querySelector('.t').textContent = l;
        var d = document.createElement('button'); d.type = 'button'; d.className = 'big';
        d.setAttribute('data-action', 'rec-del'); d.setAttribute('data-id', c.id);
        var dl = 'امسح التسجيل ده'; d.setAttribute('data-say', dl); d.setAttribute('aria-label', dl + ' ' + fmt(c.at));
        d.innerHTML = '<span class="t"></span>'; d.querySelector('.t').textContent = dl;
        row.appendChild(p); row.appendChild(d); box.appendChild(row);
      });
      return all;
    });
  }
  B.screens.recs = {
    enter: function () { render(); },
    announce: function (q) {
      list().then(function (a) { Speech.say(a.length ? 'عندك ' + count(a.length) + '. دوس على واحد عشان تسمعه، أو امسحه.' : 'مفيش تسجيلات محفوظة.', q); }).catch(function () {});
    },
    leave: function () { if (playing) { playing.pause(); playing = null; } }
  };
  B.Actions.recs = function () { B.show('recs'); };
  B.Actions['rec-play'] = function (el) {
    var id = +el.getAttribute('data-id');
    list().then(function (a) {
      var c = a.filter(function (x) { return x.id === id; })[0];
      if (!c) return;
      if (playing) playing.pause();
      Speech.stop();
      var u = URL.createObjectURL(c.blob);
      playing = new Audio(u);
      playing.addEventListener('ended', function () { URL.revokeObjectURL(u); });
      playing.play().catch(function () { Speech.say('مقدرتش أشغّل التسجيل.'); });
    });
  };
  B.Actions['rec-del'] = function (el) {
    remove(+el.getAttribute('data-id')).then(render).then(function () { Speech.say('اتمسح.'); B.Haptics.ok(); });
  };
  B.Actions['recs-clear'] = function () { clearAll().then(render).then(function () { Speech.say('مسحت كل التسجيلات.'); B.Haptics.ok(); }); };

  /* ---------- دورة الحياة ---------- */
  document.addEventListener('visibilitychange', function () {
    if (!Settings.get('recConsent')) return;
    if (document.hidden) end(); else resumeIfAllowed();
  });
  function resumeIfAllowed() {
    if (!Settings.get('recConsent') || state === 'on') return;
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'microphone' }).then(function (p) { if (p.state === 'granted') begin(); else { state = p.state === 'denied' ? 'denied' : 'off'; refresh(); if (p.state === 'denied') Speech.say('تسجيل آخر دقيقة واقف لأن إذن الميكروفون اترفض من المتصفح.', { interrupt: false }); } }).catch(function () {});
    }
  }
  setTimeout(resumeIfAllowed, 800);

  B.rec = {
    begin: begin, end: end, snapshot: snapshot, list: list, clear: clearAll, seconds: seconds,
    get state() { return state; },
    _mute: function (m) { muted = m; if (m) { filled = 0; w = 0; } },
    consent: function () { return !!Settings.get('recConsent'); }
  };
});
