/* بصيرة - الطوارئ.
 * الفكرة: المكالمة هي الطريق الأساسي. أي لمسة في شاشة الطوارئ بتبدأ عدّ تنازلي 4 ثواني، وزر إلغاء ضخم.
 * الإلغاء بالزر ده بس (أي لمسة تانية في الشاشة مبتلغيش حاجة)، وأول ثانية بيتجاهل فيها الزر كمان عشان لمسة الخوف.
 * مفيش إيماءات في الشاشات دي، وكله شغال مع TalkBack.
 * التطبيق مش بيبعت الرسالة بنفسه: بيفتحها جاهزة، وإنت اللي بتدوس إرسال في تطبيق الرسايل. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var $ = B.$, Speech = B.Speech, Haptics = B.Haptics, SR = B.SR, Settings = B.Settings;
  var OFFICIAL = { 122: 'النجدة', 123: 'الإسعاف', 180: 'المطافي' };
  var fix = null, fixAsked = null, fixFailAt = 0, smsStep = 0, smsBusy = false, smsBody = '';

  function contacts() {
    var list = Settings.get('contacts') || [];
    return list.filter(function (c) { return c && cleanNum(c.number); });
  }
  function cleanNum(n) {
    var t = window.BaseeraEgy.toAsciiDigits(n || '').replace(/[\s\-().]/g, '');
    if (!/^\+?\d{3,15}$/.test(t)) return '';
    // رقم موبايل مصري بيبدأ بـ 01 لازم يبقى 11 رقم (أو +20 وبعده 10 أرقام). غير كده غالبًا غلطة كتابة
    var d = t.replace(/^\+/, '');
    if (/^01/.test(d) && d.length !== 11) return '';
    if (/^(0020|20)1/.test(d) && d.replace(/^00/, '').length !== 12) return '';
    return t;
  }
  // بعد تحديث: رقم اتحفظ بإصدار قديم ممكن مبقاش بيعدّي الفحص الأدق. بنقول بدل ما يتجاهله من غير ما حد يعرف
  function invalidSaved() {
    return (Settings.get('contacts') || []).filter(function (c) { return c && c.number && !cleanNum(c.number); });
  }
  function invalidWarning() {
    var bad = invalidSaved();
    if (!bad.length) return '';
    return 'تنبيه: ' + (bad.length === 1 ? 'رقم محفوظ' : nw(bad.length) + ' أرقام محفوظة') + ' (' + bad.map(function (c) { return (c.name && c.name.trim()) || 'جهة'; }).join('، ') + ') مبقاش صالح ومش هتتصل بيه. روح جهات الطوارئ وصلّحه.';
  }
  setTimeout(function () {
    var w = invalidWarning(), k = 'baseera.badSaved';
    try { if (!w || sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch (e) { if (!w) return; }
    Speech.say(w, { interrupt: false, assertive: true });
  }, 3500);
  function nameOf(c) { return (c.name && c.name.trim()) || 'جهة الطوارئ'; }

  // opener: بيتبدّل في الاختبارات بس عشان نشوف اللينك من غير ما نفتح تطبيق تاني
  function open(url) {
    if (B.emergency && B.emergency.opener) { B.emergency.opener(url); return; }
    window.location.href = url;
  }

  /* ---------- الموقع ---------- */
  // مبنطلبش إذن الموقع من شاشة الطوارئ (ممكن يتجاهله أو يترفض في عز الخطر). الإذن بيتطلب من شاشة جهات الطوارئ.
  // الموقع بيتبعت بس لو المشاركة شغالة + الإذن موجود. لو الإحداثيات أحدث من 60 ثانية بتتقال "مكانك"،
  // ولو أقدم بنبعت آخر مكان معروف وبنقول عمره كام، بدل ما نبعت من غير مكان خالص.
  var FRESH_MS = 60000, LOC_WAIT_MS = 3000;
  function freshFix() {
    if (!Settings.get('shareLocation')) return null;
    return fix && Date.now() - fix.at < FRESH_MS ? fix : null;
  }
  function lastKnown() { return Settings.get('shareLocation') && fix ? fix : null; }
  function locationGranted() {
    if (!navigator.geolocation) return Promise.resolve(false);
    // لو المتصفح مش بيدعم permissions.query بنجرّب نطلب الموقع مباشرة، وأي فشل = مفيش موقع (مش بنقفل الميزة بالصمت)
    if (!navigator.permissions || !navigator.permissions.query) return Promise.resolve(true);
    return navigator.permissions.query({ name: 'geolocation' }).then(function (p) { return p.state === 'granted'; }).catch(function () { return true; });
  }
  function getFix(timeout, maxAge) {
    return new Promise(function (res) {
      navigator.geolocation.getCurrentPosition(function (p) {
        fix = { lat: p.coords.latitude, lon: p.coords.longitude, at: p.timestamp || Date.now() };
        res(fix);
      }, function (err) { res({ error: err && err.code }); }, { enableHighAccuracy: true, timeout: timeout || 12000, maximumAge: maxAge == null ? 20000 : maxAge });
    });
  }
  // force=true: بيطلب مكان جديد حتى لو فيه واحد حديث (لما نرجع للتطبيق أو تبدأ خطوة الرسالة)
  function locate(force) {
    if (!Settings.get('shareLocation')) { fix = null; return Promise.resolve(null); }
    if (!force && freshFix()) return Promise.resolve(fix);
    if (fixAsked) return fixAsked;
    if (!force && Date.now() - fixFailAt < 15000) return Promise.resolve(null);
    fixAsked = locationGranted().then(function (ok) { return ok ? getFix(12000, force ? 0 : 20000) : { error: -1 }; })
      .then(function (r) {
        fixAsked = null;
        if (r && r.error) { fixFailAt = Date.now(); return null; }
        return r;
      });
    return fixAsked;
  }
  // بنستنى لحد 3 ثواني بس (السرعة أهم من الدقة في الطوارئ)، والتحديث بيكمّل في الخلفية. لو خلصت من غير مكان جديد، composeBody بتستخدم آخر مكان معروف
  function waitLocation(ms) {
    return Promise.race([locate(true), new Promise(function (r) { setTimeout(function () { r(null); }, ms || LOC_WAIT_MS); })]);
  }
  function ageWords(ms) {
    var m = Math.max(1, Math.round(ms / 60000));
    if (m >= 120) return nw(Math.round(m / 60)) + ' ساعات';
    if (m >= 60) return 'ساعة';
    return m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? nw(m) + ' دقايق' : nw(m) + ' دقيقة';
  }
  // حالة الموقع في الرسالة: fresh / old (آخر مكان معروف) / none (معرفتش) / off (المشاركة مقفولة)
  function locState() {
    if (!Settings.get('shareLocation')) return { s: 'off' };
    if (freshFix()) return { s: 'fresh' };
    var k = lastKnown();
    // مكان أقدم من 30 دقيقة = مفيش مكان (إرسال مكان قديم على إنه حالي أسوأ من مفيش)
    if (k && Date.now() - k.at > 30 * 60000) k = null;
    return k ? { s: 'old', age: Date.now() - k.at } : { s: 'none' };
  }
  function anyTap() { return SR.active ? 'اضغط ضغطتين على الزر الكبير' : 'المس أي مكان في الشاشة'; }
  function nw(n) { return window.BaseeraEgy.numberWords(n); }

  /* ---------- عدّ تنازلي قبل أي اتصال: ثواني قليلة وزر إلغاء ضخم ----------
     الإلغاء بالزر بس. أي لمسة تانية مبتعملش حاجة (اللي خايف بيلمس الشاشة تاني يتأكد إنها شغالة).
     والزر نفسه بياخد وقت قبل ما يستجيب (أول ثانية) لأنه بيملا الشاشة ولمسة الخوف التانية ممكن تقع عليه. */
  var CD_SECONDS = 4, CD_GUARD_MS = 1000, cd = null;
  function cdEl() {
    var e = document.getElementById('cd');
    if (e) return e;
    e = document.createElement('div');
    e.id = 'cd'; e.className = 'cd'; e.hidden = true;
    e.setAttribute('role', 'alertdialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-labelledby', 'cd-text');
    e.innerHTML = '<p id="cd-text"></p><button type="button" class="big danger" id="cd-cancel" data-action="cd-cancel" data-say="إلغاء الاتصال"><span class="t">إلغاء الاتصال</span></button>';
    document.body.appendChild(e);
    return e;
  }
  function background(on) {      // الصفحة اللي ورا العدّاد متتلمسش ومتتقراش بقارئ الشاشة
    var app = document.getElementById('app');
    if (!app) return;
    if (on) app.setAttribute('inert', ''); else app.removeAttribute('inert');
  }
  function cdStop() {
    if (cd) { clearTimeout(cd.timer); cd = null; }
    var e = document.getElementById('cd'); if (e) e.hidden = true;
    background(false);
  }
  // hooks: { onCancel, onDialed } خاصة بالعدّاد ده بس، وبتتمسح لما يخلص
  function dial(number, name, hooks) {
    if (cd) return;                         // عدّاد شغال: أي طلب تاني (لمسة متكررة) بيتجاهل
    Haptics.strong();
    var e = cdEl(); e.hidden = false;
    background(true);
    var txt = $('#cd-text');
    var cancelHow = SR.active ? 'للإلغاء اضغط ضغطتين على زر إلغاء الاتصال.' : 'للإلغاء دوس على الزر الأحمر الكبير. لمس باقي الشاشة مبيلغيش حاجة.';
    txt.textContent = 'بتصل بـ ' + name + ' بعد ' + nw(CD_SECONDS) + ' ثواني. ' + cancelHow;
    Speech.say('هتصل بـ ' + name + ' بعد ' + nw(CD_SECONDS) + ' ثواني. ' + cancelHow, { interrupt: true, assertive: true });
    cd = { number: number, name: name, hooks: hooks || {}, at: Date.now() };
    cd.timer = setTimeout(function () {
      var h = cd && cd.hooks;
      cdStop();
      Speech.say('بتصل بـ ' + name + '.', { interrupt: true });
      B.emergency.lastDialed = number;
      if (h && h.onDialed) h.onDialed();
      open('tel:' + number);
    }, CD_SECONDS * 1000);
    var cb = $('#cd-cancel'); try { cb.focus({ preventScroll: true }); } catch (x) { /* تجاهل */ }
  }
  // spoken=true لما العدّاد بيتلغي من غير الزر (رجوع مثلًا): لازم يتقال بصوت عالي إن المكالمة اتلغت
  function cancelCountdown(spoken) {
    if (!cd) return;
    var h = cd.hooks;
    cdStop(); Haptics.ok();
    if (h && h.onCancel) h.onCancel();
    var say = function () { Speech.say('وقفت المكالمة. مااتصلتش بحد.', { interrupt: !spoken, assertive: true }); };
    if (spoken) setTimeout(say, 600); else say();
  }
  B.Actions['cd-cancel'] = function () {
    if (!cd || Date.now() - cd.at < CD_GUARD_MS) return;
    cancelCountdown(false);
  };

  /* ---------- شاشة الطوارئ ---------- */
  function primary() {
    var c = contacts()[0];
    if (c) return { name: nameOf(c), number: cleanNum(c.number), kind: 'contact' };
    if (Settings.get('officialNumbers')) return { name: 'النجدة', number: '122', kind: 'official' };
    return null;
  }

  function render() {
    var p = primary();
    var call = $('#em-call');
    var t = call.querySelector('.t'), sm = call.querySelector('small');
    var label;
    if (p) {
      t.textContent = 'اتصل بـ ' + p.name;
      sm.textContent = (p.kind === 'official' ? 'رقم ' + nw(+p.number) + '. ' : '') + anyTap();
      label = 'اتصل بـ ' + p.name + '. ' + anyTap() + '.';
    } else {
      t.textContent = 'مفيش رقم محفوظ';
      sm.textContent = anyTap() + ' عشان تضيف رقم';
      label = 'مفيش رقم طوارئ محفوظ. ' + anyTap() + ' عشان تضيف رقم.';
    }
    call.setAttribute('data-say', label);
    call.setAttribute('aria-label', label);

    var more = $('#em-more');
    more.innerHTML = '';
    contacts().slice(1).forEach(function (c, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'big';
      b.setAttribute('data-action', 'em-dial');
      b.setAttribute('data-num', cleanNum(c.number));
      b.setAttribute('data-name', nameOf(c));
      var l = 'اتصل بـ ' + nameOf(c);
      b.setAttribute('data-say', l);
      b.setAttribute('aria-label', l);
      b.innerHTML = '<span class="t"></span>';
      b.querySelector('.t').textContent = l;
      more.appendChild(b);
    });

    var off = Settings.get('officialNumbers');
    $$all('#em-122, #em-123, #em-180').forEach(function (b) { b.hidden = !off; });
    $('#em-122').parentNode.hidden = !off;
    var hasContact = contacts().length > 0;
    $('#em-sms-btn').hidden = !hasContact;
    $('#em-status').textContent = '';
  }
  function $$all(s) { return B.$$(s); }

  function speakEnter(q) {
    var p = primary();
    var t = p
      ? (p.kind === 'official'
          ? 'مفيش رقم طوارئ محفوظ، فهتتصل بالنجدة، مية واتنين وعشرين. ' + anyTap() + '. ولو عايز تحفظ رقم تثق فيه، ارجع واختار جهات الطوارئ من الإعدادات.'
          : 'هتتصل بـ ' + p.name + '. ' + anyTap() + '، وفيه ' + nw(CD_SECONDS) + ' ثواني تلغي فيهم.')
      : 'مفيش رقم طوارئ محفوظ. ' + anyTap() + ' عشان تضيف رقم.';
    var iw = invalidWarning();
    Speech.say(iw ? t + ' ' + iw : t, q);
  }

  B.screens.emergency = {
    enter: function () { cdStop(); render(); locate(true); if (B.rec) B.rec.snapshot('emergency'); },   // بنطلب الموقع من دلوقتي عشان الرسالة تكون جاهزة
    announce: function (q) { speakEnter(q); },
    leave: function () { cancelCountdown(true); }
  };

  B.Actions['em-call'] = function () {
    var p = primary();
    if (!p) { B.show('contacts'); return; }
    dial(p.number, p.name);
  };
  B.Actions['em-dial'] = function (el) { dial(el.getAttribute('data-num'), el.getAttribute('data-name')); };
  [122, 123, 180].forEach(function (n) {
    B.Actions['em-' + n] = function () { dial(String(n), OFFICIAL[n]); };
  });

  // أي لمسة في مكان فاضي في شاشة الطوارئ = الاتصال الأساسي (مفيش إيماءات، مفيش ضغطتين)
  $('#screen-emergency').addEventListener('click', function (e) {
    if (e.target.closest('button')) return;
    B.Actions['em-call']();
  });

  /* ---------- الرسالة (خطوة خطوة) ---------- */
  function composeBody() {
    var base = 'أنا محتاج مساعدة بسرعة.', st = locState();
    if (st.s === 'fresh') return base + ' ده مكاني: https://maps.google.com/?q=' + fix.lat.toFixed(6) + ',' + fix.lon.toFixed(6);
    if (st.s === 'old') return base + ' ده آخر مكان عرفته، من حوالي ' + ageWords(st.age) + '، ممكن مبقاش دقيق: https://maps.google.com/?q=' + fix.lat.toFixed(6) + ',' + fix.lon.toFixed(6);
    return base + ' معرفتش أحدد مكاني، اتصل بيا.';
  }

  function setStep(text, btn, speak) {
    $('#sms-step').textContent = text;
    var b = $('#sms-go');
    b.querySelector('.t').textContent = btn;
    b.setAttribute('data-say', btn);
    b.setAttribute('aria-label', btn);
    if (speak !== false) Speech.say(text);
  }

  var smsList = [], smsNext = 0;
  function joinNames(l) {
    var n = l.map(function (c) { return c.name; });
    return n.length < 2 ? n.join('') : n.slice(0, -1).join('، ') + ' و' + n[n.length - 1];
  }
  function loadSms() {
    smsNext = 0;
    smsList = contacts().map(function (c) { return { name: nameOf(c), number: cleanNum(c.number) }; });
    return smsList;
  }
  var ORD = ['الأول', 'التاني', 'التالت', 'الرابع', 'الخامس', 'السادس'];
  /* رسالة واحدة لكل رقم بالدور (sms: بأكتر من رقم مش مضمونة على أندرويد). بتتفتح جاهزة، وإنت اللي بتدوس إرسال.
     الرسالة بتتركّب لحظة الفتح بآخر موقع جديد (أقل من 60 ثانية) أو من غير موقع. */
  var channel = 'sms';
  // واتساب محتاج الرقم بالصيغة الدولية: 01xxxxxxxxx = 201xxxxxxxxx. أي رقم تاني لازم يكون مكتوب بـ + أو 00
  function waNumber(n) {
    var t = String(n).replace(/\D/g, '');
    if (/^\+/.test(String(n))) return t;
    if (/^00\d{8,15}$/.test(t)) return t.slice(2);
    if (/^01\d{9}$/.test(t)) return '20' + t.slice(1);
    return null;
  }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // بنقول التعليمات قبل ما نفتح التطبيق التاني (بعد ما نفتحه مش هتتسمع)
  function preSpeak(t) {
    var p = Speech.say(t, { interrupt: true, assertive: true });
    return Promise.race([SR.active ? delay(2500) : p, delay(4500)]);
  }
  // المقفل: لو لمسة تانية جت وإحنا لسه بنفتح، بتتجاهل. العدّاد بيزيد بعد الفتح بس.
  function smsNextNow() {
    if (smsBusy) return Promise.resolve(null);
    if (!smsList.length) loadSms();
    if (!smsList.length) return Promise.resolve(null);
    smsBusy = true;
    if (Settings.get('shareLocation') && !freshFix()) Speech.say('ثانية، بحدد مكانك.', { interrupt: true, assertive: true });
    var release = function () { setTimeout(function () { smsBusy = false; }, 1200); };
    return waitLocation().then(function () {
      var i = smsNext % smsList.length, c = smsList[i];
      var total = smsList.length, first = smsNext < total;
      smsBody = composeBody();
      var st = locState();
      var wa = channel === 'wa' ? waNumber(c.number) : null, app = wa ? 'whatsapp' : 'sms';
      var url = wa ? 'https://wa.me/' + wa + '?text=' + encodeURIComponent(smsBody) : 'sms:' + c.number + '?body=' + encodeURIComponent(smsBody);
      var intro = (channel === 'wa' && !wa ? 'الرقم ده مش بصيغة دولية، فهفتح رسالة عادية. ' : '') +
        'هفتح ' + (wa ? 'واتساب' : 'الرسالة') + ' لـ ' + c.name + '. دوس زر الإرسال، وبعدين ارجع لبصيرة.';
      return preSpeak(intro).then(function () {
        // لو إنت خرجت من خطوة الرسالة قبل ما نفتح: مبنفتحش حاجة
        if (B.current() !== 'em-sms' && B.current() !== 'assist') { smsBusy = false; return null; }
        Haptics.strong();
        open(url);
        smsNext++;
        var left = Math.max(0, total - smsNext);
        if (smsNext >= total) smsNext = 0;      // خلصنا الدور: الضغطة الجاية تبدأ من الأول
        release();
        return { app: app, waFailed: channel === 'wa' && !wa, name: c.name, i: i, total: total, loc: st, left: left, repeat: !first };
      });
    }).catch(function (e) { smsBusy = false; throw e; });
  }
  function smsSpeech(r) {
    var wa = r.app === 'whatsapp';
    var locT = r.loc.s === 'fresh' ? 'فيها مكانك.'
      : r.loc.s === 'old' ? 'فيها آخر مكان عرفته، من حوالي ' + ageWords(r.loc.age) + '، وممكن مبقاش دقيق.'
      : r.loc.s === 'off' ? 'مفيهاش مكانك، لأن مشاركة الموقع مقفولة. تقدر تفتحها من جهات الطوارئ.'
      : 'مفيهاش مكانك لأني معرفتش أحدده.';
    var t = (r.waFailed ? 'الرقم ده مش بصيغة دولية فمقدرتش أفتح واتساب ليه، فتحت رسالة عادية. ' : '') + 'فتحت ' + (wa ? 'واتساب' : 'الرسالة') + ' لـ ' + r.name + (r.total > 1 ? '، الرقم ' + (ORD[r.i] || nw(r.i + 1)) + ' من ' + nw(r.total) : '') + '. ' + locT +
      ' دوس زر الإرسال في ' + (wa ? 'واتساب' : 'تطبيق الرسايل') + '. أنا مش باعت حاجة، إنت اللي بتبعت. وارجع لبصيرة بعد ما تبعت. ';
    if (r.left > 0) return t + 'فاضل ' + (r.left === 1 ? 'رقم واحد' : nw(r.left) + ' أرقام') + '. ' + anyTap() + ' عشان أفتح اللي بعده.';
    return t + 'ده كان آخر رقم. ' + anyTap() + ' لو عايز تبدأ من الأول.';
  }

  B.screens['em-sms'] = {
    enter: function () {
      smsStep = 0; channel = 'sms'; loadSms();
      if (!smsList.length) { setStep('مفيش رقم محفوظ أبعتله. ارجع واضبط جهات الطوارئ الأول.', 'جهات الطوارئ', false); return; }
      smsStep = 1;
      var who = smsList.length > 1 ? nw(smsList.length) + ' أرقام، واحد واحد بالدور: ' + joinNames(smsList) : smsList[0].name;
      setStep('هجهّز رسالة لـ ' + who + '. مكتوب فيها إنك محتاج مساعدة، ومكانك لو قدرت أحدده. ' + anyTap() + ' عشان أفتح أول رسالة.', 'افتح الرسالة جاهزة');
      locate(true);
    },
    announce: function () {},
    leave: function () {}
  };

  B.Actions['sms-go'] = function () {
    if (smsBusy) return;
    if (!smsList.length) { B.show('contacts'); return; }
    smsNextNow().then(function (r) { if (r) setStep(smsSpeech(r), r.left > 0 ? 'افتح الرسالة اللي بعدها' : 'افتح الرسالة من الأول'); });
  };
  $('#screen-em-sms').addEventListener('click', function (e) {
    if (e.target.closest('button')) return;
    B.Actions['sms-go']();
  });
  B.Actions['em-sms'] = function () { B.show('em-sms'); };
  // لما نرجع من تطبيق الرسايل/واتساب: نجيب مكان جديد ونعيد الخطوة الحالية بصوت عالي
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    var c = B.current();
    if (c === 'em-sms' || c === 'emergency') locate(true);
    if (c === 'em-sms' && smsStep) Speech.say($('#sms-step').textContent, { interrupt: true });
  });

  /* ---------- جهات الطوارئ ---------- */
  function renderContacts() {
    var max = Math.max(1, Settings.get('maxContacts') | 0 || 3);
    var cur = Settings.get('contacts') || [];
    var box = $('#contacts-list');
    box.innerHTML = '';
    for (var i = 0; i < max; i++) {
      var c = cur[i] || {};
      var d = document.createElement('div');
      d.className = 'cslot';
      d.innerHTML =
        '<label for="cn' + i + '">اسم الجهة ' + (i + 1) + '</label><input id="cn' + i + '" type="text" autocomplete="off" enterkeyhint="next">' +
        '<label for="cp' + i + '">رقم الجهة ' + (i + 1) + '</label><input id="cp' + i + '" type="tel" inputmode="tel" dir="ltr" autocomplete="off">';
      box.appendChild(d);
      $('#cn' + i).value = c.name || '';
      $('#cp' + i).value = c.number || '';
    }
    $('#contacts-hint').textContent = 'اكتب اسم ورقم لحد تثق فيه (لحد ' + max + '). أول واحد هو اللي بيتصل بيه زر الطوارئ.';
    var pick = $('#btn-pick');
    pick.hidden = !(navigator.contacts && navigator.contacts.select);
    updateOfficialLabel(); updateLocLabel();
  }
  function updateOfficialLabel() {
    var on = Settings.get('officialNumbers') ? 'شغالة' : 'مقفولة';
    var l = 'الأرقام الرسمية، النجدة والإسعاف والمطافي: ' + on;
    var b = $('#btn-official');
    b.setAttribute('data-say', l); b.setAttribute('aria-label', l);
    b.querySelector('.t').textContent = 'الأرقام الرسمية 122 و123 و180: ' + on;
  }

  // draftBad: فيه رقم غلط مكتوب ومااتحفظش. الخانات بتفضل زي ما كتبتها ومبنعيدش رسمها لحد ما يتصلّح
  var draftBad = false;
  B.screens.contacts = {
    enter: function () {
      if (draftBad && $('#cn0')) { updateOfficialLabel(); updateLocLabel(); } else renderContacts();
    },
    leave: function () { saveContacts(true); },
    announce: function (q) {
      Speech.say(draftBad
        ? 'جهات الطوارئ. انتبه: عندك رقم غلط ومااتحفظش حاجة لسه. صلّح الرقم وبعدين دوس احفظ.'
        : 'جهات الطوارئ. اكتب الاسم والرقم في الخانات، وبعدين دوس احفظ. الأرقام بتتخزن على الموبايل ده بس، ومبتتبعتش لأي مكان.', q);
    }
  };

  B.Actions.contacts = function () { B.show('contacts'); };
  B.Actions['official-toggle'] = function () {
    Settings.set('officialNumbers', !Settings.get('officialNumbers'));
    updateOfficialLabel();
    Speech.say(Settings.get('officialNumbers') ? 'الأرقام الرسمية اتفتحت.' : 'الأرقام الرسمية اتقفلت.');
  };
  // الحفظ كله أو ولا حاجة: لو أي خانة رقمها غلط، مفيش حاجة بتتحفظ، اللي اتحفظ قبل كده بيفضل زي ما هو،
  // واللي كتبته بيفضل في الخانات. بنقول ده بصوت عالي مرتين. quiet=true لما بنرجع من الشاشة (حفظ تلقائي لو كله صح).
  function saveContacts(quiet) {
    var max = Math.max(1, Settings.get('maxContacts') | 0 || 3), out = [], bad = [];
    if (!$('#cn0')) return;
    for (var i = 0; i < max; i++) {
      var n = $('#cn' + i).value.trim(), p = $('#cp' + i).value.trim();
      if (!n && !p) continue;
      if (!cleanNum(p)) { bad.push(i); continue; }
      out.push({ name: n, number: cleanNum(p) });
    }
    if (bad.length) {
      draftBad = true;
      var nm = $('#cn' + bad[0]).value.trim(), who = 'رقم ' + (nm || 'الجهة ' + nw(bad[0] + 1));
      var first = who + ' مش مظبوط، فمفيش حاجة اتحفظت. الأرقام اللي كانت محفوظة قبل كده زي ما هي. اكتب الرقم بالأرقام بس، والموبايل المصري إحدى عشر رقم.';
      var again = 'وأكرر: مفيش حاجة اتحفظت لسه. صلّح ' + who + ' وبعدين دوس احفظ.';
      var speak = function () { Speech.say(first + ' ' + again, { interrupt: !quiet, assertive: true }); };
      Haptics.strong();
      if (quiet) setTimeout(speak, 700); else { speak(); try { $('#cp' + bad[0]).focus(); } catch (e) { /* تجاهل */ } }
      return;
    }
    draftBad = false;
    var old = contacts(), oldPrimary = old[0] && cleanNum(old[0].number);
    var before = JSON.stringify(Settings.get('contacts') || []);
    if (JSON.stringify(out) === before) {
      if (!quiet) Speech.say(out.length ? 'متغيرش حاجة. اللي محفوظ زي ما هو.' : 'مفيش أرقام محفوظة.');
      return;
    }
    Settings.set('contacts', out);
    Haptics.ok();
    var note = '';
    if (oldPrimary && (!out[0] || out[0].number !== oldPrimary)) {
      note = out[0] ? ' خد بالك: الرقم الأساسي اتغيّر، زر الطوارئ دلوقتي بيتصل بـ ' + (out[0].name || 'جهة الطوارئ') + '.' : ' خد بالك: مبقاش فيه رقم أساسي.';
    }
    var msg = (out.length ? 'اتحفظ ' + (out.length === 1 ? 'رقم واحد' : out.length === 2 ? 'رقمين' : nw(out.length) + ' أرقام') + '.' : 'مفيش أرقام محفوظة.') + note;
    if (quiet) setTimeout(function () { Speech.say(msg, { interrupt: false }); }, 600);
    else Speech.say(msg, note ? { assertive: true } : undefined);
  }
  B.Actions['contacts-save'] = function () { saveContacts(false); };
  B.Actions['contacts-pick'] = function () {
    navigator.contacts.select(['name', 'tel'], { multiple: false }).then(function (r) {
      if (!r || !r.length) return;
      var max = Math.max(1, Settings.get('maxContacts') | 0 || 3), slot = -1;
      for (var i = 0; i < max; i++) { if (!$('#cp' + i).value.trim()) { slot = i; break; } }
      if (slot < 0) { Speech.say('كل الخانات ممتلية. امسح واحدة الأول.'); return; }
      $('#cn' + slot).value = (r[0].name && r[0].name[0]) || '';
      $('#cp' + slot).value = (r[0].tel && r[0].tel[0]) || '';
      Speech.say('ضفت الجهة. دوس احفظ.');
    }).catch(function () {});
  };

  B.Actions['em-wa'] = function () {
    if (smsBusy) return;
    if (B.current() !== 'em-sms') B.show('em-sms');
    channel = 'wa'; loadSms();
    B.Actions['sms-go']();
  };
  B.Actions['em-assist'] = function () { B.show('assist'); };

  /* ---------- مشاركة الموقع: بتتظبط من شاشة جهات الطوارئ، وبنقول صراحة لو الإذن اترفض ---------- */
  function updateLocLabel() {
    var l = 'مشاركة موقعي في رسالة الطوارئ: ' + (Settings.get('shareLocation') ? 'شغالة' : 'مقفولة');
    var b = $('#btn-loc'); if (!b) return;
    b.setAttribute('data-say', l); b.setAttribute('aria-label', l); b.querySelector('.t').textContent = l;
  }
  B.Actions['loc-toggle'] = function () {
    if (Settings.get('shareLocation')) {
      Settings.set('shareLocation', false); fix = null; updateLocLabel();
      Speech.say('قفلت مشاركة الموقع. رسالة الطوارئ هتتبعت من غير مكانك.');
      return;
    }
    if (!navigator.geolocation) { Speech.say('المتصفح ده مش بيحدد الموقع.'); return; }
    Speech.say('هطلب إذن الموقع من المتصفح. لو وافقت، رسالة الطوارئ هتتبعت فيها لينك بمكانك على الخريطة، للجهات اللي إنت محطها بس. والموقع بيتحدد من الموبايل ومبيتخزنش.');
    getFix(15000).then(function (r) {
      if (r && !r.error) {
        Settings.set('shareLocation', true); updateLocLabel(); Haptics.ok();
        Speech.say('تمام، الموقع اتحدد ومشاركته شغالة.', { interrupt: false });
      } else {
        Settings.set('shareLocation', false); updateLocLabel();
        Speech.say(r && r.error === 1
          ? 'الإذن اترفض، فمشاركة الموقع فضلت مقفولة. لو عايزها، اسمح بالموقع من إعدادات الموقع في المتصفح وجرّب تاني.'
          : 'مقدرتش أحدد الموقع دلوقتي، فمشاركته فضلت مقفولة. جرّب تاني في مكان مفتوح.', { interrupt: false, assertive: true });
      }
    });
  };
  B.labelHooks.push(updateLocLabel);
  B.emergency = { open: open, opener: null, dial: dial, locate: locate, freshFix: freshFix, anyTap: anyTap, nw: nw, joinNames: joinNames,
    smsNextNow: smsNextNow, setChannel: function (c) { channel = c; }, waNumber: waNumber, smsSpeech: smsSpeech, resetSms: loadSms, cancelCountdown: cancelCountdown, cdStop: cdStop, countdownActive: function () { return !!cd; }, smsBusy: function () { return smsBusy; }, primary: primary, contacts: contacts,
    lastDialed: null, composeBody: composeBody };
});
