/* بصيرة - إنذار عالي.
 * صفارة بتعلى لأقصى مستوى للتطبيق عن طريق Web Audio. المتصفح مبيقدرش يرفع صوت الموبايل نفسه،
 * فلازم صوت الموبايل يكون عالي. بتوقف بلمسة في أي مكان (أو الزر)، أو بالصوت لو فتحته من الإعدادات.
 * بعد عشرين دقيقة مبتسكتش خالص: بتنزل الصوت وترنّ كل عشر ثواني عشان البطارية، وتفضل شغالة لحد ما توقفها.
 * لو خرجت من شاشة الإنذار بتتوقف، وبتتقال بصوت عالي إنها وقفت. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var $ = B.$, Speech = B.Speech, Settings = B.Settings;
  var ctx = null, nodes = null, lock = null, vibTimer = null, pulseTimer = null, rec = null, running = false, wantVoice = false, armedAt = 0;

  function start() {
    if (running) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      ctx = new AC();
      var master = ctx.createGain(); master.gain.value = 1;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -30; comp.knee.value = 0; comp.ratio.value = 20; comp.attack.value = 0.001; comp.release.value = 0.05;
      var analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
      master.connect(comp); comp.connect(analyser); analyser.connect(ctx.destination);

      // صفارة "يلب": نغمة بتطلع وتنزل بين 700 و1700 هرتز، فوقها نغمة تانية أحدّ عشان تتسمع من بعيد
      var o1 = ctx.createOscillator(); o1.type = 'square'; o1.frequency.value = 1200;
      var o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 1800;
      var lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 2.2;
      var d1 = ctx.createGain(); d1.gain.value = 500;
      var d2 = ctx.createGain(); d2.gain.value = 700;
      var g1 = ctx.createGain(); g1.gain.value = 0.7;
      var g2 = ctx.createGain(); g2.gain.value = 0.5;
      lfo.connect(d1); d1.connect(o1.frequency);
      lfo.connect(d2); d2.connect(o2.frequency);
      o1.connect(g1); g1.connect(master); o2.connect(g2); g2.connect(master);
      o1.start(); o2.start(); lfo.start();
      nodes = { o1: o1, o2: o2, lfo: lfo, analyser: analyser, master: master };
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { cleanup(); return false; }
    running = true;
    capTimer = setTimeout(lowMode, 20 * 60000);
    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {});
    }
    if (navigator.vibrate) { navigator.vibrate([600, 150]); vibTimer = setInterval(function () { navigator.vibrate([600, 150]); }, 750); }
    listenForStop();
    return true;
  }

  var capTimer = null;
  // بعد 20 دقيقة: صوت أقل ورنّة كل 10 ثواني. مبنسكتش خالص لأن اللي بيستخدمها ممكن لسه في خطر
  function lowMode() {
    if (!running || !nodes || !ctx) return;
    clearInterval(vibTimer); vibTimer = null;
    var pulse = function () {
      if (!nodes || !ctx) return;
      var t = ctx.currentTime;
      nodes.master.gain.cancelScheduledValues(t);
      nodes.master.gain.setTargetAtTime(0.5, t, 0.02);
      nodes.master.gain.setTargetAtTime(0, t + 2, 0.05);
      if (navigator.vibrate) navigator.vibrate([600, 150, 600]);
    };
    pulse(); pulseTimer = setInterval(pulse, 10000);
    var st = $('#alarm-status'); if (st) st.textContent = 'الإنذار نزّل صوته عشان البطارية وبيرنّ كل عشر ثواني. لسه شغال.';
    Speech.say('الإنذار نزّل صوته بعد عشرين دقيقة عشان البطارية، وبيرنّ كل عشر ثواني. لسه شغال. المس الزر لو عايز توقفه.', { tts: true });
  }
  function cleanup() {
    clearTimeout(capTimer);
    clearInterval(vibTimer); vibTimer = null; clearInterval(pulseTimer); pulseTimer = null;
    if (navigator.vibrate) navigator.vibrate(0);
    if (nodes) { ['o1', 'o2', 'lfo'].forEach(function (k) { try { nodes[k].stop(); } catch (e) { /* تجاهل */ } }); nodes = null; }
    if (ctx) { try { ctx.close(); } catch (e) { /* تجاهل */ } ctx = null; }
    if (lock) { try { lock.release(); } catch (e) { /* تجاهل */ } lock = null; }
    stopListening();
    running = false;
  }

  function level() {
    if (!nodes) return 0;
    var d = new Uint8Array(nodes.analyser.fftSize);
    nodes.analyser.getByteTimeDomainData(d);
    var peak = 0;
    for (var i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i] - 128) / 128);
    return peak;
  }

  /* وقف بالصوت (محاولة): الأمر لازم يكون قصير وواضح */
  // كلمات كاملة بس، عشان صفارة أو كلام حواليك ميوقفهاش بالغلط (وقفها بالغلط وقت طوارئ أسوأ من إنها متتوقفش بالصوت)
  var STOP_RE = /(^|\s)(وقف|وقفي|اسكت|كفايه|كفاية|ايقاف|إيقاف|stop)(\s|$)/i;
  function isStopWord(t) { var n = window.BaseeraEgy.normAr(t); return STOP_RE.test(String(t)) || STOP_RE.test(n); }
  function listenForStop() {
    var Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    // الصوت بيتبعت لجوجل عشان يتفهم (ميزة المتصفح). عشان كده مقفولة افتراضيًا ومبتشتغلش غير لو إنت فتحتها
    if (!Settings.get('sirenVoice')) return;
    if (!Ctor || !navigator.onLine) return;
    // مبنطلبش إذن الميكروفون وقت الطوارئ: لو مش متوافق قبل كده، الإيقاف باللمس بس
    if (!navigator.permissions || !navigator.permissions.query) return;
    navigator.permissions.query({ name: 'microphone' }).then(function (p) { if (p.state === 'granted' && running) begin(); }).catch(function () {});
    function begin() { runListen(Ctor); }
  }
  function runListen(Ctor) {
    wantVoice = true;
    (function loop() {
      if (!wantVoice) return;
      var r = new Ctor();
      rec = r; r.lang = 'ar-EG'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 3;
      r.onresult = function (ev) {
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          for (var j = 0; j < ev.results[i].length; j++) {
            if (isStopWord(ev.results[i][j].transcript)) { stop('voice'); return; }
          }
        }
      };
      r.onend = function () { if (wantVoice && running) setTimeout(loop, 300); };
      r.onerror = function () { /* الصفارة شغالة، واللمس هو الطريق المضمون */ };
      try { r.start(); } catch (e) { /* تجاهل */ }
    })();
  }
  function stopListening() {
    wantVoice = false;
    if (rec) { try { rec.abort(); } catch (e) { /* تجاهل */ } rec = null; }
  }

  function stop(by) {
    if (!running) return;
    cleanup();
    B.Haptics.ok();
    var s = $('#alarm-status'); if (s) s.textContent = 'الإنذار اتوقف.';
    Speech.say('الإنذار اتوقف.', { tts: true });
    if (B.current() === 'alarm') { var b = $('#alarm-btn'); b.querySelector('.t').textContent = 'شغّل الإنذار تاني'; b.setAttribute('data-say', 'شغّل الإنذار تاني'); }
    B.lastAlarmStop = by || 'touch';
  }

  function paint(ok) {
    var b = $('#alarm-btn');
    $('#alarm-status').textContent = ok
      ? 'الإنذار شغال. ' + (B.SR.active ? 'اضغط ضغطتين على الزر الكبير' : 'المس أي مكان في الشاشة') + ' عشان توقفه. وارفع صوت الموبايل لآخره.'
      : 'المتصفح ده مش بيدعم الإنذار الصوتي.';
    b.querySelector('.t').textContent = ok ? (B.SR.active ? 'اضغط ضغطتين هنا عشان توقف الإنذار' : 'المس أي مكان عشان توقف الإنذار') : 'الإنذار مش متاح';
    b.setAttribute('data-say', b.querySelector('.t').textContent);
  }

  var SHORT_WARN = 'هشغّل الصفارة على أقصى صوت. ارفع صوت الموبايل لآخره وسيب الشاشة منورة.';
  function begin() {
    var ok = start();
    paint(ok);
    if (ok) {
      // لو المتصفح منع الصوت لحد لمسة (autoplay)، بنقول كده بدل ما نسيب الشاشة ساكتة
      setTimeout(function () {
        if (running && ctx && ctx.state !== 'running') {
          ctx.resume();
          $('#alarm-status').textContent = 'المس أي مكان عشان الصفارة تشتغل.';
          Speech.say('المس أي مكان في الشاشة عشان الصفارة تشتغل.', { tts: true });
        }
      }, 400);
    }
    return ok;
  }
  // أول مرة بس: بنقول تحذير الصوت قبل ما الصفارة تبدأ (بحد أقصى 4 ثواني). بعد كده بتبدأ فورًا
  function launch() {
    if (Settings.get('warnedSiren')) return begin();
    Settings.set('warnedSiren', true);
    // مع قارئ الشاشة: 3 ثواني قبل التحذير عشان مايتكلمش فوق آخر جملة
    var lead = B.SR.active ? 3000 : 0, done = false;
    setTimeout(function () { Speech.say(SHORT_WARN, { tts: true, assertive: true }); }, lead);
    var go = function () { if (done) return; done = true; if (B.current() === 'alarm' && !running) begin(); };
    setTimeout(go, lead + 4000);
    return true;
  }
  B.screens.alarm = {
    enter: function () { if (B.rec) B.rec.snapshot('alarm'); launch(); },
    announce: function () {},
    leave: function () {
      var was = running;
      cleanup();
      B.lastAlarmStop = 'leave';
      // مبنوقفش بصمت: بنقول إن الإنذار وقف
      if (was) setTimeout(function () { Speech.say('الإنذار اتوقف عشان خرجت من شاشة الإنذار.', { tts: true, interrupt: false, assertive: true }); }, 700);
    }
  };

  function toggle() {
    if (running) { if (ctx && ctx.state !== 'running') { ctx.resume(); return; } stop('touch'); return; }
    launch();
  }
  document.addEventListener('visibilitychange', function () { if (running && !document.hidden && ctx && ctx.state !== 'running') ctx.resume(); if (running && !document.hidden && !lock && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); });
  function voiceLabel() { var l = 'إيقاف الصفارة بالصوت: ' + (Settings.get('sirenVoice') ? 'شغال' : 'مقفول'); var b = $('#btn-sirenvoice'); if (!b) return; b.setAttribute('data-say', l); b.setAttribute('aria-label', l); b.querySelector('.t').textContent = l; }
  B.labelHooks.push(voiceLabel);
  B.Actions['siren-voice'] = function () {
    if (Settings.get('sirenVoice')) { Settings.set('sirenVoice', false); voiceLabel(); Speech.say('قفلت إيقاف الصفارة بالصوت. هتوقفها باللمس بس.'); return; }
    Settings.set('sirenVoice', true); voiceLabel();
    Speech.say('فتحت إيقاف الصفارة بالصوت. خد بالك: ده بيستخدم التعرف على الكلام بتاع جوجل في متصفح كروم، يعني الصوت بيتبعت لخدمة جوجل عشان يتفهم، وبيحتاج إنترنت. ومش مضمون جنب صوت الصفارة العالي. اللمس هو الطريق المضمون. تقدر تقفله من نفس الزر.');
  };
  B.Actions['alarm-toggle'] = toggle;
  // من شاشات الطوارئ مفيش تشغيل بلمسة واحدة: اللمسة الأولى بتسأل، والتانية (خلال 6 ثواني) بتشغّل
  function alarmArmed(always) {
    var c = B.current();
    if ((always || c === 'emergency' || c === 'em-sms' || c === 'assist') && !(armedAt && Date.now() - armedAt < 6000)) {
      armedAt = Date.now();
      Speech.say(always ? 'الإنذار العالي صوته جامد. لو متأكد قول إنذار تاني، أو دوس على زر الإنذار.' : 'الإنذار العالي صوته جامد. لو متأكد دوس على نفس الزر تاني وأنا أشغّله.', { assertive: true });
      return;
    }
    armedAt = 0;
    B.show('alarm');
  }
  B.Actions.alarm = function () { alarmArmed(false); };
  B.Actions['alarm-voice'] = function () { alarmArmed(true); };   // الأمر الصوتي: دايمًا خطوتين
  $('#screen-alarm').addEventListener('click', function (e) {
    if (e.target.closest('button')) return;
    toggle();
  });
  document.addEventListener('keydown', function (e) { if (running && (e.key === 'Escape' || e.key === ' ')) { e.preventDefault(); stop('key'); } });

  B.siren = { isStopWord: isStopWord, start: start, stop: stop, level: level, isRunning: function () { return running; } };
});
