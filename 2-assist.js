/* بصيرة - مساعد الطوارئ.
 * بيكلمك بالمصري خطوة خطوة: بيقولك هتتصل بمين، وتقول إيه، وبعدين يجهز رسالة الموقع لكل الأرقام.
 * أي لمسة في مكان فاضي = الخطوة الأساسية. الاتصال بيبدأ بعد عدّ تنازلي 4 ثواني، وبيتلغي بزر الإلغاء الكبير بس.
 * مبيتصلش ولا يبعت حاجة لوحده: دايمًا بيستنى لمستك. الرسالة إنت اللي بتدوس إرسال فيها. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var $ = B.$, Speech = B.Speech, Settings = B.Settings;
  var step = 'call', dialed = false, AFTER_MS = 5 * 60000;

  function target() {
    var p = B.emergency.primary();
    return p;
  }
  function names() {
    return B.emergency.contacts().map(function (c) { return (c.name && c.name.trim()) || 'جهة الطوارئ'; });
  }

  function alt(list) {
    var box = $('#assist-alt'); box.innerHTML = '';
    list.forEach(function (a) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'big danger2';
      b.setAttribute('data-action', a.action);
      if (a.num) { b.setAttribute('data-num', a.num); b.setAttribute('data-name', a.name); }
      b.setAttribute('data-say', a.say || a.label); b.setAttribute('aria-label', a.say || a.label);
      b.innerHTML = '<span class="t"></span>'; b.querySelector('.t').textContent = a.label;
      box.appendChild(b);
    });
  }
  function altDefault() {
    var l = [];
    if (Settings.get('officialNumbers')) {
      l.push({ action: 'em-dial', num: '123', name: 'الإسعاف', label: 'اتصل بالإسعاف 123', say: 'اتصل بالإسعاف' });
      l.push({ action: 'em-dial', num: '122', name: 'النجدة', label: 'اتصل بالنجدة 122', say: 'اتصل بالنجدة' });
      l.push({ action: 'em-dial', num: '180', name: 'المطافي', label: 'اتصل بالمطافي 180', say: 'اتصل بالمطافي' });
    }
    l.push({ action: 'assist-wa', label: 'ابعت مكاني على واتساب' });
    l.push({ action: 'alarm', label: 'شغّل إنذار عالي' });
    return l;
  }

  function set(text, btn, speak) {
    $('#assist-step').textContent = text;
    var b = $('#assist-go');
    b.querySelector('.t').textContent = btn;
    b.setAttribute('data-say', btn); b.setAttribute('aria-label', btn);
    if (speak !== false) Speech.say(text);
  }

  var E = function () { return B.emergency; };
  var smsGuard = false;
  // خطوة "بعد المكالمة" بتتسجّل بس بعد ما الاتصال يحصل فعلًا، وبتتصلّح لو رجعت خلال 5 دقايق بس
  function saveAfter() { try { sessionStorage.setItem('baseera.assist', JSON.stringify({ step: 'after', at: Date.now() })); } catch (e) { /* تجاهل */ } }
  function load() {
    try { var o = JSON.parse(sessionStorage.getItem('baseera.assist') || 'null'); return o && Date.now() - o.at < AFTER_MS ? o : null; } catch (e) { return null; }
  }
  function clearSaved() { try { sessionStorage.removeItem('baseera.assist'); } catch (e) { /* تجاهل */ } }

  function stepCall() {
    step = 'call'; dialed = false;
    var p = target(), tap = E().anyTap();
    if (!p) {
      set('مفيش رقم طوارئ محفوظ. ' + tap + ' عشان تضيف رقم، أو اختار رقم رسمي من تحت لو مفتوح.', 'ضيف رقم طوارئ');
      alt(altDefault()); return;
    }
    var who = p.kind === 'official' ? 'النجدة، رقم مية واتنين وعشرين' : p.name;
    set('أنا معاك، خد نفس. هتتصل بـ ' + who + '. لما حد يرد، قوله: أنا محتاج مساعدة. وقوله اسمك، ومكانك بالظبط، وإيه اللي حصل في جملة واحدة. وماتقفلش الخط غير لما هو يقولك. ' +
      tap + ' وأنا أبدأ الاتصال بعد ' + E().nw(4) + ' ثواني، وتقدر تلغي.', 'اتصل بـ ' + (p.kind === 'official' ? 'النجدة' : p.name) + ' دلوقتي');
    alt(altDefault());
  }

  function stepAfter() {
    step = 'after'; E().locate(true);
    var n = names(), tap = E().anyTap();
    if (!n.length) {
      set('رجعت لبصيرة. لو محدش رد، ' + tap + ' وأنا أتصل تاني. وتقدر تشغّل الإنذار عشان اللي حواليك يسمعوك.', 'اتصل تاني');
      alt(altDefault()); return;
    }
    set('رجعت لبصيرة. لو حد رد عليك وهو جاي، كويس. لو محدش رد، ' + tap + ' وأنا أجهز رسالة لـ ' +
      (n.length > 1 ? nw2(n.length) + ' أرقام واحد واحد: ' + E().joinNames(n.map(function (x) { return { name: x }; })) : n[0]) +
      '، فيها مكانك لو اتحدد. وبعد كده إنت اللي بتدوس إرسال.', 'جهّز رسالة بموقعي');
    alt(altDefault());
  }
  function nw2(n) { return E().nw(n); }

  function stepSms(r) {
    step = 'sms';
    set(E().smsSpeech(r), r.left > 0 ? 'افتح الرسالة اللي بعدها' : 'افتح الرسالة من الأول');
    alt(altDefault());
  }

  B.screens.assist = {
    enter: function () {
      B.emergency.setChannel('sms');
      B.emergency.locate(true);
      var sv = load();
      E().resetSms();
      if (sv && sv.step === 'after') stepAfter(); else { clearSaved(); stepCall(); }
    },
    announce: function () {},
    leave: function () { E().cancelCountdown(true); clearSaved(); dialed = false; step = 'call'; }
  };

  B.Actions['assist-wa'] = function () {
    if (!E().contacts().length) { Speech.say('مفيش رقم محفوظ أبعتله.'); return; }
    if (smsGuard || E().smsBusy()) return;
    smsGuard = true; setTimeout(function () { smsGuard = false; }, 600);
    B.Haptics.strong();
    E().setChannel('wa'); E().resetSms();
    E().smsNextNow().then(function (r) { if (r) stepSms(r); });
  };
  B.Actions['assist-go'] = function () {
    if (step === 'call') {
      var p = target();
      if (!p) { B.show('contacts'); return; }
      if (E().countdownActive()) return;
      E().lastDialed = null;
      E().dial(p.number, p.kind === 'official' ? 'النجدة' : p.name, {
        onDialed: function () { dialed = true; saveAfter(); },
        onCancel: function () { step = 'call'; dialed = false; clearSaved(); }
      });
      // مبنتكلمش وإنت في المكالمة: الخطوة اللي بعدها بتتقال لما ترجع لبصيرة بس
      return;
    }
    if (step === 'after' || step === 'sms') {
      if (smsGuard) return;
      smsGuard = true; setTimeout(function () { smsGuard = false; }, 600);
      if (!E().contacts().length) { var q = target(); if (q) E().dial(q.number, q.name); return; }
      B.Haptics.strong();
      E().smsNextNow().then(function (r) { if (r) stepSms(r); });
    }
  };

  // لما نرجع للتطبيق: لو كنا في مكالمة نقول الخطوة اللي بعدها، ولو في رسالة نعيد الخطوة الحالية بصوت عالي
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || B.current() !== 'assist') return;
    if (step === 'call' && dialed && E().lastDialed !== null) { stepAfter(); return; }
    if (step === 'after' || step === 'sms') { E().locate(true); Speech.say($('#assist-step').textContent, { interrupt: true }); }
  });
  $('#screen-assist').addEventListener('click', function (e) {
    if (e.target.closest('button')) return;
    B.Actions['assist-go']();
  });

  B.assist = { step: function () { return step; } };
});
