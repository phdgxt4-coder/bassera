/* بصيرة - الأوامر الصوتية (بالمصري).
 * ملحوظة صريحة: التعرف على الكلام في كروم أندرويد بيتم على سيرفرات جوجل، يعني محتاج إنترنت
 * (من غير مفتاح ومن غير تكلفة). مفيش بديل بيشتغل أوفلاين بجودة كويسة في المتصفح لسه. لو مفيش نت الأزرار شغالة عادي. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var E = window.BaseeraEgy;
  var Settings = B.Settings, Speech = B.Speech, Haptics = B.Haptics, Busy = B.Busy, SR = B.SR;
  var RATES = [0.75, 1.0, 1.3];
  var rec = null, listening = false, guard = null;

  var HELP = 'تقدر تقول: اقرا، عملة، دوا أو منتج، إيه قدامي، إعدادات، رجوع، أعد، أبطأ، أسرع، ارفع الصوت، اوطي الصوت، اسكت، اتصل، أو نجدة.';

  function stepRate(dir) {
    var r = B.Settings.get('rate'), idx = 0;
    RATES.forEach(function (x, i) { if (Math.abs(x - r) < Math.abs(RATES[idx] - r)) idx = i; });
    var n = Math.max(0, Math.min(RATES.length - 1, idx + dir));
    if (n === idx) return Speech.say(dir > 0 ? 'ده أسرع صوت عندي.' : 'ده أبطأ صوت عندي.', { tts: true });
    B.Settings.set('rate', RATES[n]);
    B.refreshSettingsLabels();
    return Speech.say(dir > 0 ? 'كده أسرع. دي سرعتي دلوقتي.' : 'كده أبطأ. دي سرعتي دلوقتي.', { tts: true });
  }

  var VOLS = [0.4, 0.7, 1.0];
  function stepVol(dir) {
    var v = Settings.get('volume'), idx = 2;
    if (typeof v !== 'number') v = 1;
    VOLS.forEach(function (x, i) { if (Math.abs(x - v) < Math.abs(VOLS[idx] - v)) idx = i; });
    var n = Math.max(0, Math.min(VOLS.length - 1, idx + dir));
    if (n === idx) return Speech.say(dir > 0 ? 'صوتي على الآخر. لو لسه واطي، ارفع صوت الموبايل من الأزرار اللي على جنبه، أنا مقدرش أرفعه.' : 'ده أوطى صوت عندي.', { tts: true });
    Settings.set('volume', VOLS[n]);
    return Speech.say(dir > 0 ? 'رفعت صوتي. ده صوت بصيرة بس، وصوت الموبايل من أزراره.' : 'وطّيت صوتي. ده صوت بصيرة بس، وصوت الموبايل من أزراره.', { tts: true });
  }

  function handle(text) {
    var intent = E.parseIntent(text);
    if (!intent) {
      Speech.say('مفهمتش. ' + HELP);
      return null;
    }
    var A = B.Actions;
    switch (intent) {
      case 'read': case 'currency': case 'product': case 'scene': case 'settings': case 'emergency': case 'alarm':
        (intent === 'alarm' ? A['alarm-voice'] : A[intent])(); break;
      case 'stopalarm':
        if (B.siren && B.siren.isRunning()) B.siren.stop('voice'); else Speech.say('مفيش إنذار شغال دلوقتي.');
        break;
      case 'silence': Speech.stop(); break;
      case 'volup': stepVol(1); break;
      case 'voldown': stepVol(-1); break;
      case 'call': A['em-call'](); break;
      case 'back':
        if (B.current() === 'home') Speech.say('إنت في الشاشة الرئيسية.'); else B.goBack();
        break;
      case 'repeat':
        if (B.current() === 'cam') A['cam-repeat'](); else Speech.say('مفيش حاجة أعيدها دلوقتي.');
        break;
      case 'help': Speech.say(HELP); break;
      case 'slower': stepRate(-1); break;
      case 'faster': stepRate(1); break;
    }
    return intent;
  }

  function stop() {
    clearTimeout(guard);
    if (rec) { try { rec.abort(); } catch (e) { /* تجاهل */ } }
    if (listening) { listening = false; Busy.end(); }
    rec = null;
  }

  function listen() {
    var Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) return Speech.say('الأوامر الصوتية مش شغالة على المتصفح ده. استخدم الأزرار، أو افتح بصيرة من كروم.');
    if (listening) return Speech.say('أنا بسمعك. قول الأمر.');
    if (!navigator.onLine) return Speech.say('الأوامر الصوتية محتاجة إنترنت، ومفيش نت دلوقتي. استخدم الأزرار.');

    Speech.stop();
    // أول مرة بس، قبل أول أمر: بنقول إن الصوت بيتعالج عند جوجل
    var told = Settings.get('warnedVoice');
    var intro = Promise.resolve();
    if (!told) {
      Settings.set('warnedVoice', true);
      var d = Speech.say('قبل أول أمر صوتي: التعرف على الكلام بيتم عند جوجل في متصفح كروم، يعني صوتك بيتبعت لجوجل عشان يتفهم، وبيحتاج إنترنت. لو مش عايز كده، استخدم الأزرار. ولو كملت، قول الأمر بعد الصوت.', { tts: !SR.active });
      intro = SR.active ? sleep(16000) : d.then(function () { return sleep(300); });
    }
    var wait = intro.then(function () {
      var prompt = Speech.say('اتفضل، قول الأمر.', { tts: !SR.active, interrupt: !!told });
      return SR.active ? sleep(1700) : prompt.then(function () { return sleep(150); });
    });
    return wait.then(function () {
      var r = new Ctor();
      rec = r;
      r.lang = 'ar-EG';
      r.interimResults = false;
      r.continuous = false;
      r.maxAlternatives = 3;
      listening = true;
      Busy.begin();
      Haptics.ok();
      var heard = false;

      r.onresult = function (ev) {
        heard = true;
        var alts = [];
        var res = ev.results[ev.results.length - 1];
        for (var i = 0; i < res.length; i++) alts.push(res[i].transcript);
        var chosen = alts[0];
        for (var j = 0; j < alts.length; j++) { if (E.parseIntent(alts[j])) { chosen = alts[j]; break; } }
        handle(chosen);
      };
      r.onerror = function (ev) {
        heard = true;
        var err = ev && ev.error;
        Speech.say(err === 'not-allowed' || err === 'service-not-allowed'
          ? 'مش مدّيني إذن الميكروفون. من إعدادات المتصفح اسمح لبصيرة تستخدمه، وجرّب تاني.'
          : err === 'no-speech' ? 'مسمعتش حاجة. جرّب تاني.'
          : err === 'network' ? 'مقدرتش أوصل لخدمة الكلام. اتأكد إن النت شغال.'
          : err === 'audio-capture' ? 'مش لاقي ميكروفون.'
          : err === 'aborted' ? '' : 'معرفتش أسمعك. جرّب تاني.');
      };
      r.onend = function () {
        clearTimeout(guard);
        if (listening) { listening = false; Busy.end(); }
        if (!heard) Speech.say('مسمعتش حاجة. جرّب تاني.');
        rec = null;
      };
      guard = setTimeout(function () { try { r.stop(); } catch (e) { /* تجاهل */ } }, 9000);
      try { r.start(); } catch (e) { stop(); Speech.say('معرفتش أشغّل الميكروفون. جرّب تاني.'); }
    });
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  B.Actions.mic = listen;
  B.voice = { handle: handle, listen: listen, stop: stop };
});
