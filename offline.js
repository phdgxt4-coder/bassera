/* بصيرة - الحزمة الأوفلاين.
 * كل مكتبات القراءة والتعرف (حوالي 45 ميجا مع الصوت المسجّل) بتتحمّل مرة واحدة بموافقة المستخدم الصريحة،
 * وبتتخزن على الموبايل عن طريق الـ Service Worker، وبعدها كل حاجة بتشتغل من غير نت. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var $ = B.$, Speech = B.Speech;
  var PACK_MB = 45;
  var FILES = [
    ['lib/tesseract/tesseract.min.js', 67], ['lib/tesseract/worker.min.js', 124],
    ['lib/tesseract/tesseract-core-simd-lstm.wasm.js', 3939], ['lib/tesseract/tesseract-core-lstm.wasm.js', 3938],
    ['lib/tesseract/lang/ara.traineddata.gz', 1662], ['lib/tesseract/lang/eng.traineddata.gz', 2953],
    ['lib/tf.min.js', 1470], ['lib/coco-ssd.min.js', 9], ['lib/cocossd/model.json', 527],
    ['lib/cocossd/group1-shard1of5', 4194], ['lib/cocossd/group1-shard2of5', 4194], ['lib/cocossd/group1-shard3of5', 4194],
    ['lib/cocossd/group1-shard4of5', 4194], ['lib/cocossd/group1-shard5of5', 1257]
  ];
  // الصوت المسجّل (clips/): بيتنزّل مع الحزمة عشان يشتغل من غير نت. حوالي 13 ميجا. مش شرط لاكتمال الحزمة: لو ملف ناقص بيتنطق بصوت الموبايل
  Object.keys(self.BASEERA_CLIPS || {}).forEach(function (k) { FILES.push([self.BASEERA_CLIPS[k], 34]); });
  var CLIP_RE = /^clips\//;
  var asking = 0, running = false, packed = null;

  function check() {
    if (!window.caches) return Promise.resolve(false);
    return caches.open('baseera-lib-v1').then(function (c) {
      return Promise.all(FILES.filter(function (f) { return !CLIP_RE.test(f[0]); }).map(function (f) { return c.match(f[0], { ignoreSearch: true }); }));
    }).then(function (hits) { packed = hits.every(Boolean); refresh(); return packed; }).catch(function () { return false; });
  }

  function label() {
    return 'العمل من غير إنترنت: ' + (running ? 'بيتحمّل دلوقتي' : packed ? 'جاهز' : 'محتاج تحميل (' + window.BaseeraEgy.numberWords(PACK_MB) + ' ميجا)');
  }
  function refresh() {
    var b = $('#btn-offline');
    if (!b) return;
    var l = label();
    b.setAttribute('data-say', l); b.setAttribute('aria-label', l);
    b.querySelector('.t').textContent = l;
  }

  function download() {
    running = true;
    refresh();
    var clipFail = 0;
    var total = FILES.reduce(function (s, f) { return s + f[1]; }, 0), done = 0, said = 0;
    B.Busy.begin();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    return FILES.reduce(function (p, f) {
      return p.then(function () {
        return fetch(f[0]).catch(function (e) { if (CLIP_RE.test(f[0])) { clipFail++; return { ok: true, arrayBuffer: function () { return Promise.resolve(); } }; } throw e; }).then(function (r) {
          if (!r.ok && CLIP_RE.test(f[0])) clipFail++;
          else if (!r.ok) throw new Error('bad ' + f[0]);
          return r.arrayBuffer();
        }).then(function () {
          done += f[1];
          var pct = Math.floor(done / total * 100);
          [25, 50, 75].forEach(function (m) {
            if (pct >= m && said < m) { said = m; Speech.say('اتحمّل ' + window.BaseeraEgy.numberWords(m) + ' في المية.', { interrupt: false }); }
          });
        });
      });
    }, Promise.resolve()).then(function () {
      running = false; B.Busy.end();
      return check();
    }).then(function (ok) {
      Speech.say(ok ? 'خلص التحميل. دلوقتي بصيرة بتشتغل كلها من غير إنترنت.' + (clipFail ? ' بس ' + window.BaseeraEgy.numberWords(clipFail) + ' جملة من الصوت المسجّل مااتحمّلتش، وهتتنطق بصوت الموبايل.' : '') : 'التحميل خلص بس في ملفات ناقصة. جرّب تاني وإنت متصل.', { interrupt: false });
    }).catch(function () {
      running = false; B.Busy.end(); refresh();
      Speech.say('التحميل وقف. اتأكد إن النت شغال وجرّب تاني. اللي اتحمّل قبل كده متحفوظ.');
    });
  }

  B.Actions['offline-pack'] = function () {
    if (running) { Speech.say('التحميل شغال دلوقتي. استنى شوية.'); return; }
    if (packed) { Speech.say('الحزمة متحمّلة. بصيرة بتشتغل من غير إنترنت.'); return; }
    if (!navigator.onLine) { Speech.say('مفيش إنترنت دلوقتي. جرّب لما تتصل.'); return; }
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
      Speech.say('التخزين الأوفلاين لسه مش جاهز. اقفل بصيرة وافتحها تاني من رابط https، وجرّب.'); return;
    }
    var now = Date.now();
    if (now - asking > 20000 || !asking) {
      asking = now;
      Speech.say('هيتحمّل على موبايلك حوالي ' + window.BaseeraEgy.numberWords(PACK_MB) + ' ميجا مرة واحدة، يفضّل على الواي فاي. بعدها القراءة والتعرف على الأشياء وكل حاجة بتشتغل من غير نت. لو موافق، اضغط الزر ده تاني.');
      return;
    }
    asking = 0;
    Speech.say('ماشي، بحمّل. هقولك لما أخلّص.');
    download();
  };

  B.labelHooks.push(refresh);
  B.offline = { check: check, files: FILES, isPacked: function () { return packed; }, download: download };
  setTimeout(check, 1500);
});
