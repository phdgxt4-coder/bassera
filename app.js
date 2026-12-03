/* بصيرة - الواجهة الصوتية + قارئ الشاشة + الإعدادات + التحديث التلقائي.
 * الأقسام (كاميرا، أوامر صوتية، طوارئ) في ملفات منفصلة بتسجّل نفسها في window.BaseeraModules. */
(function () {
  'use strict';

  var VERSION = self.BASEERA_VERSION || '0.0.0';
  // الأرقام بتتنطق كلمات مش أرقام: 1.3.0 = واحد نقطة تلاتة نقطة صفر
  function verWords(v) { return String(v).split('.').map(function (x) { return window.BaseeraEgy ? window.BaseeraEgy.numberWords(+x) : x; }).join(' نقطة '); }
  var NOTES = self.BASEERA_NOTES || '';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  /* ---------------- التخزين والإعدادات ---------------- */
  var Store = {
    get: function (k, d) {
      try {
        var v = localStorage.getItem('baseera.' + k);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    set: function (k, v) {
      try { localStorage.setItem('baseera.' + k, JSON.stringify(v)); } catch (e) { /* تجاهل */ }
    }
  };

  var DEFAULTS = {
    rate: 1.0, volume: 1, clips: true, vibrate: true, touchMode: true, updateMode: 'auto', welcomed: false,
    a11yMode: 'auto',        // auto | sr | gesture
    contacts: [],            // جهات الطوارئ: [{name, number}]
    maxContacts: 3,          // أقصى عدد جهات (قابل للتغيير)
    officialNumbers: true,   // 122 / 123 / 180
    shareLocation: false,    // مشاركة الموقع في رسالة الطوارئ: بتتفتح من شاشة جهات الطوارئ بعد شرح وإذن
    sirenVoice: false,       // إيقاف الصفارة بالصوت (بيبعت الصوت لجوجل): مقفول افتراضيًا
    recConsent: false,       // موافقة تسجيل آخر دقيقة صوت (اختياري)
    warnedSiren: false,      // اتقاله إن الصفارة مبترفعش صوت الموبايل
    warnedMic: false         // اتقاله إن الميكروفون بيقف لما التطبيق مش قدامه
  };
  var Settings = {
    get: function (k) { return Store.get('s.' + k, DEFAULTS[k]); },
    set: function (k, v) { Store.set('s.' + k, v); }
  };


  /* ---------------- قارئ الشاشة (TalkBack وغيره) ---------------- */
  // لما قارئ الشاشة شغال: بنقفل طبقة الإيماءات بتاعتنا (لأنه بياخد السحب واللمس)،
  // وبنستخدم أزرار عادية + مناطق aria-live بدل صوت التطبيق عشان الكلام ميتكررش.
  var SR = {
    mode: Settings.get('a11yMode'),
    detected: Store.get('srDetected', false),
    get active() { return this.mode === 'sr' || (this.mode === 'auto' && this.detected); },
    apply: function () {
      document.body.classList.toggle('sr-mode', this.active);
      if (this.active && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* تجاهل */ } }
    },
    setMode: function (m) {
      this.mode = m;
      Settings.set('a11yMode', m);
      if (m !== 'auto') { this.detected = false; Store.set('srDetected', false); }
      Store.set('srNoAuto', false);     // اختيار صريح من المستخدم بيلغي أي قرار قديم بإيقاف الاكتشاف
      this.apply();
    },
    setDetected: function () {
      this.detected = true;
      Store.set('srDetected', true);
      this.apply();
    }
  };

  // منطقة aria-live بتتعامل مع كل رسالة لوحدها (aria-atomic=false و aria-relevant=additions):
  // قارئ الشاشة بيقرا الرسالة المضافة بس، مش النص كله من الأول.
  // replace (يعني interrupt): بنمسح القديم كله قبل ما نضيف الجديدة. وكل رسالة بتتشال بعد ما تتقرا.
  function announce(text, assertive, replace) {
    var el = $(assertive ? '#live-a' : '#live');
    if (!el || !text) return;
    if (replace) { var other = $(assertive ? '#live' : '#live-a'); if (other) other.textContent = ''; }
    setTimeout(function () {
      if (replace) el.textContent = '';
      var d = document.createElement('div'); d.textContent = text; el.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
      while (el.childNodes.length > 8) el.removeChild(el.firstChild);
    }, 60);
  }

  /* ---------------- النطق ---------------- */
  var Speech = (function () {
    var synth = window.speechSynthesis;
    var voice = null;
    var pending = [];
    var epoch = 0;
    var lastCancel = 0;
    var keep = [];

    function pickVoice() {
      if (!synth) return;
      var vs = synth.getVoices() || [];
      // الصوت المحلي (على الموبايل) أحسن: بيشتغل من غير نت ومش بيبعت الكلام لحد
      var ar = vs.filter(function (v) { return /^ar/i.test(v.lang); });
      var best = function (l) { return l.filter(function (v) { return v.localService; })[0] || l[0] || null; };
      voice = best(ar.filter(function (v) { return /^ar[-_]EG/i.test(v.lang); })) || best(ar);
    }
    if (synth) {
      pickVoice();
      synth.onvoiceschanged = pickVoice;
    }

    function allowed() {
      // المتصفح مبيسمحش بالنطق قبل أول لمسة من المستخدم
      return !(navigator.userActivation && !navigator.userActivation.hasBeenActive);
    }

    function chunks(text) {
      var parts = text.split(/(?<=[.!؟?،,\n])\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
      var out = [], cur = '';
      parts.forEach(function (p) {
        var lat = function (x) { return !/[\u0600-\u06FF]/.test(x) && /[A-Za-z]/.test(x); };
        if (cur && ((cur + ' ' + p).length > 160 || lat(cur) !== lat(p))) { out.push(cur); cur = p; }
        else cur = cur ? cur + ' ' + p : p;
      });
      if (cur) out.push(cur);
      return out.length ? out : [text];
    }

    function make(text) {
      var u = new SpeechSynthesisUtterance(text);
      var latin = !/[\u0600-\u06FF]/.test(text) && /[A-Za-z]/.test(text);
      if (latin) {
        u.lang = 'en-US';
        var ev = (synth.getVoices() || []).filter(function (v) { return /^en/i.test(v.lang); })[0];
        if (ev) u.voice = ev;
      } else {
        u.lang = voice ? voice.lang : 'ar-EG';
        if (voice) u.voice = voice;
      }
      u.rate = Settings.get('rate');
      try { var vv = Settings.get('volume'); u.volume = typeof vv === 'number' ? Math.max(0.1, Math.min(1, vv)) : 1; } catch (e) { /* تجاهل */ }
      u.pitch = 1;
      keep.push(u); // يمنع Chrome من حذف الجملة قبل ما تخلص
      var release = function () { var i = keep.indexOf(u); if (i >= 0) keep.splice(i, 1); };
      u.addEventListener('end', release);
      u.addEventListener('error', release);
      return u;
    }

    /* ---------- الصوت المسجّل: الجمل الثابتة بتتشغّل من ملفات clips/، والباقي (زي أسماء الجهات) بصوت الموبايل ---------- */
    var CLIPS = self.BASEERA_CLIPS || {};
    var curAudio = null, audioBusy = 0, chain = Promise.resolve();
    function normKey(s) { return String(s).replace(/\s+/g, ' ').trim().replace(/[.؟?:]+$/, '').trim(); }
    // نفس تقسيم الجمل اللي اتعمل بيه الملفات: عند نقطة أو علامة استفهام، والطويل (أكتر من 150 حرف) عند الفاصلة
    function plan(text) {
      var parts = String(text).split(/(?<=[.؟?])\s+/).map(function (p) { return p.trim(); }).filter(Boolean), fin = [];
      parts.forEach(function (p) {
        if (p.length > 150) {
          var cur = '';
          p.split(/(?<=،)\s+/).forEach(function (c) {
            c = c.trim();
            if (cur && (cur + ' ' + c).length > 130) { fin.push(cur); cur = c; } else cur = (cur ? cur + ' ' : '') + c;
          });
          if (cur) fin.push(cur);
        } else fin.push(p);
      });
      return fin.map(function (t) { return { text: t, clip: Settings.get('clips') ? (CLIPS[normKey(t)] || null) : null }; });
    }
    function stopAudio() {
      if (curAudio) { try { curAudio.pause(); } catch (e) { /* تجاهل */ } if (curAudio._done) curAudio._done(); curAudio = null; }
    }
    function playClip(url) {
      return new Promise(function (resolve) {
        var a = new Audio(url), finished = false, started = false, t;
        var done = function (ok) { if (finished) return; finished = true; clearTimeout(t); if (curAudio === a) curAudio = null; resolve(ok); };
        a._done = function () { done(true); };
        a.preload = 'auto';
        try { var vv2 = Settings.get('volume'); a.volume = typeof vv2 === 'number' ? Math.max(0.1, Math.min(1, vv2)) : 1; } catch (e) { /* تجاهل */ }
        try { a.playbackRate = Math.max(0.5, Math.min(2, Settings.get('rate') || 1)); } catch (e) { /* تجاهل */ }
        a.addEventListener('ended', function () { done(true); });
        a.addEventListener('error', function () { done(false); });
        a.addEventListener('playing', function () { started = true; });
        // لو الملف مابدأش في 4 ثواني (مش متحمّل ومفيش نت مثلًا): نكمّل بصوت الموبايل
        t = setTimeout(function () { if (!started) { try { a.pause(); } catch (e) { /* تجاهل */ } done(false); } }, 4000);
        curAudio = a;
        var p = a.play(); if (p && p.catch) p.catch(function () { done(false); });
      });
    }
    function speakSynth(text) {
      return new Promise(function (resolve) {
        if (!synth || !text) { resolve(); return; }
        var cs = chunks(text);
        cs.forEach(function (c, i) {
          var u = make(c);
          if (i === cs.length - 1) { u.addEventListener('end', function () { resolve(); }); u.addEventListener('error', function () { resolve(); }); }
          synth.speak(u);
        });
      });
    }
    function runPlan(segs, interrupt, e, resolve) {
      if (interrupt) { stopAudio(); chain = Promise.resolve(); }
      audioBusy++;
      chain = chain.then(function () {
        return segs.reduce(function (p, s) {
          return p.then(function () {
            if (epoch !== e) return;
            if (!s.clip) return speakSynth(s.text);
            return playClip(s.clip).then(function (ok) { if (!ok && epoch === e) return speakSynth(s.text); });
          });
        }, Promise.resolve());
      }).then(function () { audioBusy = Math.max(0, audioBusy - 1); resolve(); }, function () { audioBusy = Math.max(0, audioBusy - 1); resolve(); });
    }

    // say(text, {interrupt:true}) -> Promise بتخلص لما الجملة تخلص
    function say(text, opts) {
      opts = opts || {};
      // قارئ الشاشة شغال: الرسائل بتروح aria-live بدل صوت التطبيق (إلا لو طلبنا صوت التطبيق صراحة)
      if (SR.active && !opts.tts) { announce(text, !!opts.assertive, opts.interrupt !== false); return Promise.resolve(); }
      var interrupt = opts.interrupt !== false;
      if (!synth || !text) return Promise.resolve();
      if (!allowed()) { pending.push(text); return Promise.resolve(); }
      return new Promise(function (resolve) {
        var my = 0;
        if (interrupt) {
          my = ++epoch;
          stopAudio();
          synth.cancel();
          lastCancel = performance.now();
        }
        var wait = Math.max(0, lastCancel + 70 - performance.now());
        setTimeout(function () {
          if (interrupt && my !== epoch) { resolve(); return; }
          var segs = plan(text);
          if (segs.some(function (x) { return x.clip; }) || audioBusy > 0) { runPlan(segs, interrupt, epoch, resolve); return; }
          var cs = chunks(text);
          cs.forEach(function (c, i) {
            var u = make(c);
            if (i === cs.length - 1) {
              u.addEventListener('end', function () { resolve(); });
              u.addEventListener('error', function () { resolve(); });
            }
            synth.speak(u);
          });
        }, wait);
      });
    }

    function flushPending() {
      if (!pending.length || !allowed()) return;
      var t = pending.join('. ');
      pending = [];
      say(t, { interrupt: false });
    }

    return {
      say: say,
      flushPending: flushPending,
      speaking: function () { return audioBusy > 0 || (!!synth && (synth.speaking || synth.pending)); },
      plan: plan, hasClip: function (t) { return plan(t).some(function (x) { return x.clip; }); },
      hasArabic: function () { return !!voice; },
      stop: function () { epoch++; stopAudio(); if (synth) synth.cancel(); }
    };
  })();

  /* ---------------- الاهتزاز ---------------- */
  var Haptics = {
    vib: function (p) {
      if (Settings.get('vibrate') && navigator.vibrate) {
        try { navigator.vibrate(p); } catch (e) { /* تجاهل */ }
      }
    },
    tick: function () { this.vib(15); },
    ok: function () { this.vib([30, 40, 30]); },
    strong: function () { this.vib([200, 80, 200, 80, 300]); }
  };

  /* ---------------- "مشغول": بيمنع التحديث وقت عملية جارية (للمراحل الجاية) ---------------- */
  var Busy = {
    n: 0,
    begin: function () { this.n++; },
    end: function () { this.n = Math.max(0, this.n - 1); },
    get active() { return this.n > 0; }
  };
  window.BaseeraBusy = Busy; // الأقسام الجاية (قراءة، عملة...) هتستخدمه

  /* ---------------- الشاشات والتنقل ---------------- */
  var current = 'start';
  var focusIdx = -1;
  var homeVisits = 0;

  var TUTORIAL =
    'أهلا بيك في بصيرة، رفيقك اللي بيشوفلك. ' +
    'اسحب صباعك يمين أو شمال عشان تتنقل بين الأزرار، وأنا هقولك اسم كل زر. ' +
    'لما توصل للزر اللي عايزه، اضغط ضغطتين ورا بعض في أي مكان في الشاشة عشان تشغله. ' +
    'اسحب لتحت عشان ترجع، واسحب لفوق عشان أعيد عليك الكلام. ' +
    'وزر الطوارئ الأحمر بيفتحلك شاشة الطوارئ، والاتصال بيبدأ بعد عدّ تنازلي قصير تقدر تلغيه. ' +
    'يلا نبدأ.';

  // أقسام بتتسجّل من الملفات التانية: B.screens[name] = { enter, leave, announce }
  var Screens = {};
  var BodyPlain = { emergency: 1, 'em-sms': 1, contacts: 1, assist: 1, alarm: 1, 'rec-consent': 1 }; // شاشات من غير إيماءات خالص

  function focusables() {
    return $$('#screen-' + current + ' [data-action], #screen-' + current + ' [data-hold]')
      .filter(function (el) { return !el.hidden; });
  }

  function labelOf(el) {
    return el.getAttribute('data-say') || el.getAttribute('aria-label') || el.textContent.trim();
  }

  function setLabel(sel, text) {
    var el = $(sel);
    if (!el) return;
    el.setAttribute('data-say', text);
    el.setAttribute('aria-label', text);
    var t = el.querySelector('.t');
    if (t) t.textContent = text;
  }

  function markFocus(el) {
    $$('.focused').forEach(function (x) { x.classList.remove('focused'); });
    if (el) {
      el.classList.add('focused');
      try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* تجاهل */ }
    }
  }

  function moveFocus(step) {
    var list = focusables();
    if (!list.length) return;
    focusIdx = focusIdx < 0 ? (step > 0 ? 0 : list.length - 1)
                            : (focusIdx + step + list.length) % list.length;
    var el = list[focusIdx];
    markFocus(el);
    Haptics.tick();
    Speech.say(labelOf(el));
  }

  function activateFocused() {
    var list = focusables();
    var el = list[focusIdx];
    if (!el) {
      Speech.say('اسحب يمين أو شمال عشان تختار زر الأول.');
      return;
    }
    run(el);
  }

  function run(el) {
    if (el.hasAttribute('data-hold')) {
      // زر الطوارئ بيفتح شاشة الطوارئ بس. الاتصال نفسه محتاج لمسة تانية هناك، فمفيش حاجة بتحصل بالغلط.
      Haptics.strong();
      Actions.emergency();
      return;
    }
    Haptics.ok();
    var fn = Actions[el.getAttribute('data-action')];
    if (fn) fn(el);
  }

  function show(name, opts) {
    opts = opts || {};
    var el = $('#screen-' + name);
    if (!el) return;
    var prev = current;
    if (prev !== name && Screens[prev] && Screens[prev].leave) { try { Screens[prev].leave(name); } catch (e) { /* تجاهل */ } }
    $$('.screen').forEach(function (s) { s.hidden = (s !== el); });
    current = name;
    document.body.classList.toggle('plain', !!BodyPlain[name]);
    focusIdx = -1;
    markFocus(null);

    if (opts.push !== false && name !== 'home' && name !== 'start') {
      history.pushState({ screen: name, params: opts.params || null }, '');
    }

    if (name === 'settings') refreshSettingsLabels();
    if (Screens[name] && Screens[name].enter) {
      try { Screens[name].enter(opts.params || {}); } catch (e) {
        if (window.console) console.error('screen enter failed', name, e);
        if (name === 'emergency') {   // خطأ في الشاشة مينفعش يسيبك من غير نجدة: زر مباشر لـ 122
          var ec = $('#em-call'); if (ec) { ec.setAttribute('data-action', 'em-122'); ec.setAttribute('data-say', 'اتصل بالنجدة'); ec.setAttribute('aria-label', 'اتصل بالنجدة، مية واتنين وعشرين'); var tt = ec.querySelector('.t'); if (tt) tt.textContent = 'اتصل بالنجدة 122'; }
        }
      }
    }

    var h = el.querySelector('h1');
    if (h) { try { h.focus({ preventScroll: true }); } catch (e) { /* تجاهل */ } }

    // قارئ الشاشة بيقرا العنوان (h1) اللي اتعمله focus، فمنكرّرش الكلام
    if (!SR.active) announceEnter(name, opts);
  }

  function announceEnter(name, opts) {
    var q = { interrupt: !opts.queue };
    if (name === 'home') {
      homeVisits++;
      Speech.say(homeVisits === 1
        ? 'الشاشة الرئيسية. اقرأ، عملة، منتج أو دواء، إيه قدامي، الأوامر الصوتية، الإعدادات، والطوارئ. اسحب يمين عشان تتنقل بين الأزرار.'
        : 'الشاشة الرئيسية.', q);
    } else if (name === 'settings') {
      Speech.say('الإعدادات. اسحب يمين عشان تتنقل بين الخيارات.', q);
    } else if (Screens[name] && Screens[name].announce) {
      Screens[name].announce(q);
    } else if (name === 'welcome') {
      Speech.say(TUTORIAL, q);
      setTimeout(function () { $('#no-ar').hidden = Speech.hasArabic(); }, 600);
    }
  }

  // أثناء العدّ التنازلي للطوارئ: رجوع/Escape/زر الرجوع مبيلغوش المكالمة. زر الإلغاء الكبير هو الطريق الوحيد
  function cdLive() { return !!(B && B.emergency && B.emergency.countdownActive && B.emergency.countdownActive()); }
  function goBack() {
    if (cdLive()) return;
    if (history.state && history.state.screen && history.state.screen !== 'home') history.back();
    else show('home', { push: false });
  }

  window.addEventListener('popstate', function (e) {
    if (cdLive()) { try { history.pushState({ screen: current, params: null }, ''); } catch (x) { /* تجاهل */ } return; }
    var s = e.state && e.state.screen;
    if (!s || s === 'start') s = 'home';
    show(s, { push: false, params: e.state && e.state.params });
  });

  /* ---------------- الإعدادات ---------------- */
  var RATES = [
    { v: 0.75, n: 'بطيئة' },
    { v: 1.0,  n: 'عادية' },
    { v: 1.3,  n: 'سريعة' }
  ];

  function rateName() {
    var r = Settings.get('rate');
    var best = RATES[1];
    RATES.forEach(function (x) { if (Math.abs(x.v - r) < Math.abs(best.v - r)) best = x; });
    return best.n;
  }

  var labelHooks = [];
  function refreshSettingsLabels() {
    labelHooks.forEach(function (f) { try { f(); } catch (e) { /* تجاهل */ } });
    setLabel('#btn-rate', 'سرعة الصوت: ' + rateName());
    setLabel('#btn-clips', 'الصوت المسجّل: ' + (Settings.get('clips') ? 'شغال' : 'مقفول'));
    setLabel('#btn-vibrate', 'الاهتزاز: ' + (Settings.get('vibrate') ? 'شغال' : 'مقفول'));
    setLabel('#btn-touch', 'وضع اللمس الصوتي: ' + (Settings.get('touchMode') ? 'شغال' : 'مقفول'));
    setLabel('#btn-a11y', 'طريقة الاستخدام: ' + ({ auto: 'تلقائي', sr: 'قارئ الشاشة', gesture: 'إيماءات وصوت' })[SR.mode]);
    setLabel('#btn-updatemode', Settings.get('updateMode') === 'auto'
      ? 'التحديث: تلقائي' : 'التحديث: اسألني الأول');
    setLabel('#btn-checkupdate', pendingWorker
      ? 'ثبّت التحديث الجديد'
      : 'الإصدار ' + VERSION + '. اضغط للتحقق من تحديث');
    var cu = $('#btn-checkupdate');
    if (cu && !pendingWorker) { var sp = 'الإصدار ' + verWords(VERSION) + '. اضغط للتحقق من تحديث'; cu.setAttribute('data-say', sp); cu.setAttribute('aria-label', sp); }
  }

  /* ---------------- الأفعال ---------------- */
  var Actions = {
    settings: function () { show('settings'); },
    back:     function () { goBack(); },

    emergency: function () { show('emergency'); },
    a11y: function () {
      var order = ['auto', 'sr', 'gesture'];
      var next = order[(order.indexOf(SR.mode) + 1) % order.length];
      SR.setMode(next);
      refreshSettingsLabels();
      Speech.say(next === 'auto' ? 'طريقة الاستخدام تلقائي. هكتشف قارئ الشاشة لوحدي.'
        : next === 'sr' ? 'وضع قارئ الشاشة اتفتح. الأزرار بقت عادية، اضغط ضغطتين عشان تشغل أي زر.'
        : 'وضع الإيماءات والصوت اتفتح. اسحب يمين وشمال عشان تتنقل.');
    },

    'tutorial-done': function () {
      Settings.set('welcomed', true);
      history.replaceState({ screen: 'home' }, '');
      show('home', { push: false });
    },
    'tutorial-again': function () { Speech.say(TUTORIAL); },
    replay: function () { Speech.say(TUTORIAL); },

    rate: function () {
      var r = Settings.get('rate');
      var idx = 0;
      RATES.forEach(function (x, i) { if (Math.abs(x.v - r) < Math.abs(RATES[idx].v - r)) idx = i; });
      var next = RATES[(idx + 1) % RATES.length];
      Settings.set('rate', next.v);
      refreshSettingsLabels();
      Speech.say('سرعة الصوت ' + next.n + '. دي سرعتي دلوقتي.');
    },
    clips: function () {
      var on = !Settings.get('clips');
      Settings.set('clips', on);
      refreshSettingsLabels();
      Speech.say(on ? 'الصوت المسجّل اتفتح.' : 'الصوت المسجّل اتقفل. هتسمع صوت الموبايل.');
    },
    vibrate: function () {
      var on = !Settings.get('vibrate');
      Settings.set('vibrate', on);
      refreshSettingsLabels();
      if (on) Haptics.ok();
      Speech.say(on ? 'الاهتزاز اتفتح.' : 'الاهتزاز اتقفل.');
    },
    touch: function () {
      var on = !Settings.get('touchMode');
      Settings.set('touchMode', on);
      touchState = { el: null, t: 0 };
      refreshSettingsLabels();
      Speech.say(on
        ? 'وضع اللمس الصوتي اتفتح. لمسة واحدة بتقولك اسم الزر، وضغطتين بتشغله.'
        : 'وضع اللمس الصوتي اتقفل. لمسة واحدة بتشغل الزر. لو بتستخدم TalkBack اختار وضع قارئ الشاشة من طريقة الاستخدام.');
    },
    updatemode: function () {
      var next = Settings.get('updateMode') === 'auto' ? 'ask' : 'auto';
      Settings.set('updateMode', next);
      refreshSettingsLabels();
      Speech.say(next === 'auto'
        ? 'التحديث التلقائي اتفتح. التحديثات هتتثبت لوحدها.'
        : 'هسألك الأول قبل أي تحديث.');
      if (next === 'auto' && pendingWorker) scheduleApply();
    },
    checkupdate: function () { checkUpdateNow(); }
  };

  /* ---------------- اللمس والإيماءات ---------------- */
  var touchState = { el: null, t: 0 };
  var lastSwipeAt = 0;
  var lastTapAt = 0;
  var ptr = null;
  var longTimer = null;
  var holdTimer = null;
  var holdFired = false;

  var app = $('#app');
  function gesturesOn() { return !SR.active && !document.body.classList.contains('plain'); }

  function clearTimers() {
    clearTimeout(longTimer);
    clearTimeout(holdTimer);
  }

  app.addEventListener('pointerdown', function (e) {
    if (current === 'start' || !gesturesOn()) { ptr = null; return; }
    var onHold = !!e.target.closest('[data-hold]');
    var onBtn = onHold || !!e.target.closest('[data-action]');
    ptr = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false, long: false, onBtn: onBtn };
    holdFired = false;
    clearTimers();

    if (onHold) {
      // ضغط مطوّل على الطوارئ
      holdTimer = setTimeout(function () {
        if (ptr && !ptr.moved) {
          holdFired = true;
          setTimeout(function () { holdFired = false; }, 700);   // مينفعش يبلع اللمسة الجاية على الطوارئ
          Haptics.strong();
          Actions.emergency();
        }
      }, 1200);
    } else if (!onBtn) {
      // ضغط مطوّل على أي مكان فاضي = أمر صوتي
      longTimer = setTimeout(function () {
        if (ptr && !ptr.moved) {
          ptr.long = true;
          Haptics.ok();
          Actions.mic();
        }
      }, 800);
    }
  });

  app.addEventListener('pointermove', function (e) {
    if (!ptr) return;
    if (Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y) > 20) {
      ptr.moved = true;
      clearTimers();
    }
  });

  app.addEventListener('pointercancel', function () { ptr = null; clearTimers(); });

  app.addEventListener('pointerup', function (e) {
    if (!ptr) return;
    clearTimers();
    var p = ptr;
    ptr = null;
    var dx = e.clientX - p.x;
    var dy = e.clientY - p.y;
    var dt = Date.now() - p.t;

    if (p.moved) {
      if (dt > 900) return;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        lastSwipeAt = Date.now();
        moveFocus(dx > 0 ? 1 : -1);          // يمين = التالي، شمال = السابق
      } else if (Math.abs(dy) > 80 && Math.abs(dy) > Math.abs(dx) * 1.5) {
        lastSwipeAt = Date.now();
        if (dy > 0) {                          // لتحت = رجوع
          if (current !== 'home') { Haptics.tick(); goBack(); }
          else Speech.say('إنت في الشاشة الرئيسية.');
        } else {                               // لفوق = إعادة الكلام
          var el = focusables()[focusIdx];
          Speech.say(el ? labelOf(el) : 'اسحب يمين أو شمال عشان تختار زر.');
        }
      }
      return;
    }

    // ضغطتين في مكان فاضي = تشغيل العنصر المحدد
    if (!p.onBtn && !p.long) {
      var now = Date.now();
      if (now - lastTapAt < 400) {
        lastTapAt = 0;
        activateFocused();
      } else {
        lastTapAt = now;
      }
    }
  });

  // ضغط على زر
  document.addEventListener('click', function (e) {
    if (current === 'start') return;
    if (Date.now() - lastSwipeAt < 350) return;

    var direct = SR.active || document.body.classList.contains('plain') ||
                 (Date.now() - lastKeyAt < 1500);   // قارئ الشاشة / لوحة مفاتيح / شاشات الطوارئ: ضغطة واحدة تشغّل

    var hold = e.target.closest('[data-hold]');
    if (hold) {
      if (holdFired) { holdFired = false; return; }
      if (direct) { run(hold); return; }
      var li = focusables().indexOf(hold);
      focusIdx = li;
      markFocus(hold);
      Haptics.tick();
      Speech.say(labelOf(hold));
      return;
    }

    var el = e.target.closest('[data-action]');
    if (!el) return;

    if (direct || !Settings.get('touchMode')) { run(el); return; }

    var now = Date.now();
    if (touchState.el === el && now - touchState.t < 4000) {
      touchState = { el: null, t: 0 };
      run(el);
    } else {
      touchState = { el: el, t: now };
      focusIdx = focusables().indexOf(el);
      markFocus(el);
      Haptics.tick();
      Speech.say(labelOf(el));
    }
  });

  // لمس الطوارئ بقارئ الشاشة (ضغطة مطولة من TalkBack)
  document.addEventListener('contextmenu', function (e) {
    if (!e.target.closest('[data-hold]')) return;    // مبنمنعش قايمة النسخ في باقي الصفحة
    e.preventDefault();
    if (!holdFired) {
      holdFired = true;
      setTimeout(function () { holdFired = false; }, 700);
      clearTimers();
      Haptics.strong();
      Actions.emergency();
    }
  });

  /* ---------------- اكتشاف قارئ الشاشة + لوحة المفاتيح ---------------- */
  var lastPtrAt = 0;
  var lastKeyAt = 0;
  var touchEvidence = 0, touchFirstAt = 0;

  // لو قارئ الشاشة اتكتشف تلقائي وبعدين لمس عادي كتير: ده ممكن يكون تخمين غلط، فبنسأل بصوت وزرارين كبار.
  // مبنرجعش الوضع لوحدنا، ومبنلغيش اختيار صريح (وضع قارئ الشاشة المختار بإيدك مبيتغيّرش غير من الإعدادات).
  function askNoReader() {
    var live = (window.Baseera && Baseera.emergency && Baseera.emergency.countdownActive && Baseera.emergency.countdownActive());
    if (CRITICAL[current] || live || current === 'start') return;
    try { if (sessionStorage.getItem('baseera.srAsked')) return; sessionStorage.setItem('baseera.srAsked', '1'); } catch (e) { /* تجاهل */ }
    var e = document.getElementById('srq');
    if (!e) {
      e = document.createElement('div');
      e.id = 'srq'; e.className = 'cd'; e.setAttribute('role', 'alertdialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-labelledby', 'srq-text');
      e.innerHTML = '<p id="srq-text">إنت بتلمس الشاشة لمس عادي، بس أنا فاكر إن قارئ الشاشة شغال. قارئ الشاشة شغال عندك فعلًا؟</p>' +
        '<button type="button" class="big" data-action="srq-keep" data-say="أيوه، قارئ الشاشة شغال"><span class="t">أيوه، قارئ الشاشة شغال</span></button>' +
        '<button type="button" class="big danger2" data-action="srq-revert" data-say="لأ، مفيش قارئ شاشة"><span class="t">لأ، مفيش قارئ شاشة، رجّع الوضع العادي</span></button>';
      document.body.appendChild(e);
    }
    e.hidden = false;
    var app = $('#app'); if (app) app.setAttribute('inert', '');
    Speech.say('إنت بتلمس الشاشة لمس عادي، بس أنا فاكر إن قارئ الشاشة شغال. قارئ الشاشة شغال عندك فعلًا؟ اختار أيوه أو لأ.', { tts: true, interrupt: true, assertive: true });
    try { e.querySelector('button').focus({ preventScroll: true }); } catch (x) { /* تجاهل */ }
  }
  function closeAsk() { var e = document.getElementById('srq'); if (e) e.hidden = true; var app = $('#app'); if (app) app.removeAttribute('inert'); }
  Actions['srq-keep'] = function () { closeAsk(); Speech.say('تمام، سيبت وضع قارئ الشاشة زي ما هو.'); };
  Actions['srq-revert'] = function () {
    closeAsk();
    SR.setMode('auto');
    SR.detected = false; Store.set('srDetected', false);
    Store.set('srNoAuto', true);                   // مش هنكتشف قارئ الشاشة تاني لحد ما تختار بنفسك من الإعدادات
    SR.apply();
    Speech.say('رجّعت الوضع العادي. اسحب يمين أو شمال عشان تتنقل. ولو قارئ الشاشة اتشغل بعدين، اختاره من الإعدادات، طريقة الاستخدام.', { tts: true });
  };

  ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'touchend'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      lastPtrAt = Date.now();
      if (ev === 'pointerdown' && e.isTrusted && SR.mode === 'auto' && SR.detected && current !== 'start') {
        if (Date.now() - touchFirstAt > 2000) { touchEvidence = 0; touchFirstAt = Date.now(); }
        touchEvidence++;
        if (touchEvidence >= 3) { touchEvidence = 0; askNoReader(); }
      }
    }, true);
  });

  // قارئ الشاشة بيبعت "click" من غير ما يسبقه لمس حقيقي ولا زر في الكيبورد
  document.addEventListener('click', function (e) {
    if (!e.isTrusted) return;
    var now = Date.now();
    if (now - lastPtrAt > 1000 && now - lastKeyAt > 1500 && SR.mode === 'auto' && !SR.detected && !Store.get('srNoAuto', false)) {
      SR.setDetected();
      Speech.say('اكتشفت إن قارئ الشاشة شغال، فشغّلت وضع قارئ الشاشة. لو ده غلط، المس الشاشة لمس عادي تلات مرات ورا بعض وأنا هسألك. وتقدر تغيّره من الإعدادات، طريقة الاستخدام.', { tts: true });
      announce('اكتشفت إن قارئ الشاشة شغال، فشغّلت وضع قارئ الشاشة. تقدر تغيّره من الإعدادات، طريقة الاستخدام.');
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    lastKeyAt = Date.now();
    var tag = (e.target && e.target.tagName) || '';
    var editing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag);
    if (e.key === 'Escape' || (e.key === 'Backspace' && !editing)) {
      if (current !== 'home' && current !== 'start') { e.preventDefault(); goBack(); }
      return;
    }
    if (editing || current === 'start') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      var list = focusables();
      if (!list.length) return;
      e.preventDefault();
      var i = list.indexOf(document.activeElement);
      i = i < 0 ? (e.key === 'ArrowDown' ? 0 : list.length - 1) : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      list[i].focus();
    }
  });

  // أي زر ياخد focus بالكيبورد أو بالـ switch: نسمّي الزر (ولو قارئ الشاشة شغال هو بيقرا لوحده)
  document.addEventListener('focusin', function (e) {
    var el = e.target && e.target.closest && e.target.closest('[data-action],[data-hold]');
    if (!el) return;
    var i = focusables().indexOf(el);
    if (i < 0) return;
    focusIdx = i;
    if (Date.now() - lastKeyAt < 2000) {
      markFocus(el);
      if (!SR.active) Speech.say(labelOf(el));
    }
  });

  // أول لمسة: المتصفح بيسمح بالنطق بعدها، فنطلّع أي رسالة كانت مستنية
  document.addEventListener('pointerdown', function () { Speech.flushPending(); }, true);

  /* ---------------- التحديث التلقائي ---------------- */
  var swReg = null;
  var pendingWorker = null;
  var applying = false;
  var idleTimer = null;

  function initUpdates() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;

    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      swReg = reg;

      function watch(w) {
        if (!w) return;
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' && navigator.serviceWorker.controller) onUpdateReady(w);
        });
      }

      if (reg.waiting && navigator.serviceWorker.controller) onUpdateReady(reg.waiting);
      reg.addEventListener('updatefound', function () { watch(reg.installing); });

      var check = function () { if (navigator.onLine) reg.update().catch(function () {}); };
      setInterval(check, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') check();
      });
      window.addEventListener('online', check);
      check();
    }).catch(function () { /* التطبيق يشتغل عادي بدون تحديث تلقائي */ });

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      // نعيد التحميل بس لو إحنا اللي طلبنا التحديث
      if (applying) reloadWhenSafe();
    });
  }

  function onUpdateReady(w) {
    pendingWorker = w;
    refreshSettingsLabels();
    if (emergencyLive()) { if (Settings.get('updateMode') === 'auto') scheduleApply(); return; }   // مبنتكلمش عن تحديث في طوارئ
    if (Settings.get('updateMode') === 'auto') {
      Speech.say('فيه تحديث جديد لبصيرة. هيتثبت لما تخلّص اللي في إيدك.', { interrupt: false });
      scheduleApply();
    } else {
      Speech.say('فيه تحديث جديد. روح الإعدادات واضغط ثبّت التحديث الجديد.', { interrupt: false });
    }
  }

  // طوارئ شغالة: شاشة طوارئ، أو عدّ تنازلي، أو صفارة شغالة. التحديث وإعادة التحميل مبيحصلوش وقتها أبدًا
  var CRITICAL = { emergency: 1, 'em-sms': 1, assist: 1, alarm: 1, contacts: 1, 'rec-consent': 1 };   // مبنعيدش تحميل الصفحة وقت طوارئ
  function emergencyLive() {
    return !!(CRITICAL[current] || (B.emergency && B.emergency.countdownActive && B.emergency.countdownActive()) ||
      (window.Baseera && Baseera.siren && Baseera.siren.isRunning()));
  }
  function scheduleApply() {
    clearInterval(idleTimer);
    idleTimer = setInterval(function () {
      if (!Busy.active && !Speech.speaking() && current !== 'start' && !emergencyLive()) {
        clearInterval(idleTimer);
        applyUpdate();
      }
    }, 4000);
  }
  // لو الـ service worker اتبدّل وإحنا في طوارئ، بنأجّل إعادة التحميل لحد ما نخرج منها
  function reloadWhenSafe() {
    if (!emergencyLive()) { location.reload(); return; }
    var t = setInterval(function () { if (!emergencyLive()) { clearInterval(t); location.reload(); } }, 4000);
  }

  function applyUpdate() {
    if (!pendingWorker || applying) return;
    if (emergencyLive()) return;            // مفيش كلام ولا تثبيت وقت الطوارئ
    applying = true;
    Haptics.ok();
    Speech.say('بثبّت التحديث دلوقتي.', { interrupt: false }).then(function () {
      if (emergencyLive()) { applying = false; scheduleApply(); return; }      // دخلت طوارئ وإحنا بنتكلم
      pendingWorker.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(function () { if (applying) reloadWhenSafe(); }, 5000); // احتياطي
    });
  }

  function checkUpdateNow() {
    if (pendingWorker) { applyUpdate(); return; }
    if (!swReg) { Speech.say('التحديث مش متاح هنا.'); return; }
    if (!navigator.onLine) { Speech.say('مفيش إنترنت دلوقتي. جرب لما تتصل.'); return; }
    Speech.say('بدوّر على تحديث.');
    swReg.update().then(function () {
      setTimeout(function () {
        if (pendingWorker) return;
        if (swReg.installing) Speech.say('لقيت تحديث وبنزّله.', { interrupt: false });
        else Speech.say('إنت على آخر إصدار. الإصدار ' + verWords(VERSION) + '.', { interrupt: false });
      }, 800);
    }).catch(function () {
      Speech.say('معرفتش أتحقق دلوقتي. جرب تاني.', { interrupt: false });
    });
  }

  /* ---------------- التشغيل ---------------- */
  function enterApp(fromStartTap) {
    var opts = { push: false, queue: !!fromStartTap };
    if (Settings.get('welcomed')) {
      history.replaceState({ screen: 'home' }, '');
      show('home', opts);
    } else {
      show('welcome', opts);
    }
  }

  function boot() {
    history.replaceState({ screen: 'home' }, '');
    $('#ver-label').textContent = 'الإصدار ' + VERSION;

    SR.apply();
    initUpdates();

    var started = !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
    if (started) enterApp(false);
    else show('start', { push: false });

    // لو التطبيق اتحدّث من آخر مرة، نقول الجديد
    var lastV = Store.get('lastVersion', null);
    if (lastV && lastV !== VERSION) {
      Speech.say('تم تحديث بصيرة للإصدار ' + verWords(VERSION) + (NOTES ? '. الجديد: ' + NOTES : ''), { interrupt: false });
    }
    Store.set('lastVersion', VERSION);

    $('#start-btn').addEventListener('click', function () {
      Haptics.ok();
      enterApp(true);
    });
    // اختيار صريح لوضع قارئ الشاشة: زر عادي بيتوصل له بالتنقل العادي بتاع TalkBack
    $('#start-sr').addEventListener('click', function () {
      SR.setMode('sr');
      touchEvidence = 0;
      announce('وضع قارئ الشاشة اتفتح.');
      enterApp(true);
    });
  }

  // API للملفات التانية (كاميرا، صوت، طوارئ)
  var B = {
    $: $, $$: $$, Store: Store, Settings: Settings, Speech: Speech, Haptics: Haptics, Busy: Busy, SR: SR,
    announce: announce, show: show, goBack: goBack, Actions: Actions, screens: Screens,
    labelHooks: labelHooks, setLabel: setLabel,
    current: function () { return current; }, refreshSettingsLabels: refreshSettingsLabels,
    focusFirst: function () {
      var l = focusables();
      if (!l.length) return;
      focusIdx = 0;
      if (!SR.active) markFocus(l[0]);
    }
  };
  window.Baseera = B;
  (window.BaseeraModules || []).forEach(function (init) {
    try { init(B); } catch (e) { if (window.console) console.error('baseera module failed', e); }
  });

  boot();
})();
