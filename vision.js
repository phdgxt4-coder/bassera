/* بصيرة - الكاميرا: اقرأ / عملة / منتج أو دواء / إيه قدامي.
 * كله بيشتغل على الجهاز نفسه (Tesseract OCR + COCO-SSD) من ملفات جوه المشروع في lib/.
 * مفيش مفاتيح ومفيش خدمة برّه ومفيش تكلفة. */
(window.BaseeraModules = window.BaseeraModules || []).push(function (B) {
  'use strict';

  var E = window.BaseeraEgy;
  var $ = B.$, Speech = B.Speech, Haptics = B.Haptics, Busy = B.Busy, SR = B.SR;

  var MODES = {
    read: {
      title: 'اقرأ',
      hint: 'وجّه الكاميرا للنص وثبّت الموبايل شوية، وبعدين دوس صوّر.',
      capture: 'صوّر واقرأ', say: 'صوّر واقرأ',
      enter: 'اقرأ. وجّه الكاميرا للنص وثبّت الموبايل. اضغط ضغطتين في أي مكان فاضي وأنا أصوّر وأقرالك.'
    },
    currency: {
      title: 'عملة',
      hint: 'حط الورقة مفرودة قدام الكاميرا في نور كويس، وقرّب شوية، وبعدين دوس صوّر.',
      capture: 'صوّر الورقة', say: 'صوّر الورقة',
      enter: 'عملة. حط الورقة مفرودة قدام الكاميرا في نور كويس. اضغط ضغطتين في أي مكان فاضي وأنا أقولك فئتها.'
    },
    product: {
      title: 'منتج أو دواء',
      hint: 'قرّب العلبة من الكاميرا، والاسم والتاريخ ناحيتها. وبعدين دوس صوّر.',
      capture: 'صوّر العلبة', say: 'صوّر العلبة',
      enter: 'منتج أو دواء. قرّب العلبة من الكاميرا. اضغط ضغطتين في أي مكان فاضي وأنا أقولك الاسم وتاريخ الصلاحية.'
    },
    scene: {
      title: 'إيه قدامي؟',
      hint: 'وجّه الموبايل قدامك بالعرض الطبيعي وثبّته، وبعدين دوس صوّر.',
      capture: 'صوّر المكان', say: 'صوّر المكان',
      enter: 'إيه قدامي. وجّه الموبايل قدامك. اضغط ضغطتين في أي مكان فاضي وأنا أقولك شايف إيه.'
    }
  };

  var base = new URL('lib/', location.href).href;
  var LIBS = {
    tess: ['lib/tesseract/tesseract.min.js'],
    tf: ['lib/tf.min.js', 'lib/coco-ssd.min.js']
  };

  var mode = 'read';
  var stream = null, busyHeld = false, starting = null, camError = '';
  var working = false;
  var lastText = '';
  var lastCurrency = null, total = 0;
  var workers = {}, modelP = null;

  /* ---------- تحميل المكتبات ---------- */
  var loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = function () { delete loaded[src]; rej(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }
  function loadAll(list) {
    return list.reduce(function (p, src) { return p.then(function () { return loadScript(src); }); }, Promise.resolve());
  }

  // أول مرة بس، قبل أول تحميل للمكتبات من النت: بنقول الحجم والغرض. لو الملفات متخزنة (أوفلاين) مبنقولش حاجة
  function sizeNotice(key, text) {
    if (B.Settings.get('told_' + key)) return Promise.resolve();
    var probe = key === 'tess' ? 'lib/tesseract/tesseract.min.js' : 'lib/tf.min.js';
    var cached = window.caches ? caches.open('baseera-lib-v1').then(function (c) { return c.match(probe); }).catch(function () { return null; }) : Promise.resolve(null);
    return cached.then(function (hit) {
      if (hit) return;
      B.Settings.set('told_' + key, true);
      Speech.say(text, { interrupt: false });
    });
  }
  var TESS_TXT = 'أول مرة بس: هنزّل ملفات قراءة الكلام من النت، حوالي تسع ميجا، ومحتاجة كده عشان القراءة تشتغل على موبايلك من غير ما الصور تتبعت لحد.';
  var TF_TXT = 'أول مرة بس: هنزّل ملفات التعرف على الأشياء من النت، حوالي تسعتاشر ميجا، وبعدها بتشتغل على موبايلك من غير نت ومن غير ما الصور تتبعت لحد.';

  function getWorker(kind) {
    if (workers[kind]) return workers[kind];
    workers[kind] = sizeNotice('tess', TESS_TXT).then(function () { return loadAll(LIBS.tess); }).then(function () {
      var langs = kind === 'digits' ? 'eng' : 'ara+eng';
      return window.Tesseract.createWorker(langs, 1, {
        workerPath: base + 'tesseract/worker.min.js',
        corePath: base + 'tesseract/',
        langPath: base + 'tesseract/lang',
        gzip: true
      });
    }).then(function (w) {
      if (kind !== 'digits') return w;
      return w.setParameters({
        tessedit_char_whitelist: '0123456789',
        tessedit_pageseg_mode: '11'
      }).then(function () { return w; });
    }).catch(function (e) { delete workers[kind]; throw e; });
    return workers[kind];
  }

  function getModel() {
    if (modelP) return modelP;
    modelP = sizeNotice('tf', TF_TXT).then(function () { return loadAll(LIBS.tf); }).then(function () {
      return window.cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: base + 'cocossd/model.json' });
    }).catch(function (e) { modelP = null; throw e; });
    return modelP;
  }

  function warm() {
    // نسخّن اللي القسم محتاجه وإحنا بنفتح الكاميرا، عشان الضغطة الأولى متتأخرش
    if (mode === 'scene') getModel().catch(function () {});
    else getWorker(mode === 'currency' ? 'digits' : 'text').catch(function () {});
  }

  /* ---------- الكاميرا ---------- */
  var video = $('#cam-video');

  function status(t, speak) {
    $('#cam-status').textContent = t || '';
    if (speak && t) return Speech.say(t, { interrupt: true });
    return Promise.resolve();
  }

  function startCamera() {
    if (stream) return Promise.resolve(true);
    if (starting) return starting;
    camError = '';
    var md = navigator.mediaDevices;
    if (!window.isSecureContext || !md || !md.getUserMedia) {
      camError = 'الكاميرا مش متاحة هنا. لازم تفتح بصيرة من رابط آمن.';
      return Promise.resolve(false);
    }
    starting = md.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }
    }).then(function (s) {
      stream = s;
      video.srcObject = s;
      tuneTrack(s);
      if (!busyHeld) { Busy.begin(); busyHeld = true; }
      return video.play().catch(function () {}).then(function () { return true; });
    }).catch(function (e) {
      var n = e && e.name;
      camError = (n === 'NotAllowedError' || n === 'SecurityError')
        ? 'مش مدّيني إذن الكاميرا. من إعدادات المتصفح اسمح لبصيرة تستخدم الكاميرا، وبعدين ارجع هنا.'
        : (n === 'NotFoundError' || n === 'OverconstrainedError')
          ? 'مش لاقي كاميرا في الجهاز ده.'
          : 'الكاميرا مش راضية تفتح. اقفل أي تطبيق تاني بيستخدمها وجرّب تاني.';
      return false;
    }).then(function (ok) { starting = null; return ok; });
    return starting;
  }

  // تركيز مستمر وأقل زوم لو الجهاز بيدعمهم. أي فشل بيتجاهل، والكاميرا بتفضل شغالة
  var camInfo = { tuned: [] }, lastOcr = null;
  function tuneTrack(s) {
    try {
      var tr = s.getVideoTracks()[0];
      var caps = (tr && tr.getCapabilities) ? tr.getCapabilities() : {};
      camInfo = { tuned: [], caps: { focusMode: caps.focusMode || null, zoom: caps.zoom || null } };
      if (caps.focusMode && caps.focusMode.indexOf && caps.focusMode.indexOf('continuous') >= 0) {
        tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).then(function () { camInfo.tuned.push('focus'); }).catch(function () {});
      }
      if (caps.zoom && typeof caps.zoom.min === 'number') {
        tr.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] }).then(function () { camInfo.tuned.push('zoom'); }).catch(function () {});
      }
    } catch (e) { /* تجاهل */ }
  }
  // معلومات الكاميرا الفعلية (للفحص على موبايل حقيقي). مفيش شاشة ولا تسجيل بره الجهاز
  function info() {
    var tr = stream && stream.getVideoTracks()[0], st = {};
    try { st = tr && tr.getSettings ? tr.getSettings() : {}; } catch (e) { /* تجاهل */ }
    return { videoWidth: video.videoWidth, videoHeight: video.videoHeight, settings: st, tuned: camInfo.tuned, caps: camInfo.caps || null, imageCapture: !!window.ImageCapture, lastOcr: lastOcr };
  }

  function stopCamera() {
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    video.srcObject = null;
    if (busyHeld) { Busy.end(); busyHeld = false; }
  }

  document.addEventListener('visibilitychange', function () {
    if (B.current() !== 'cam') return;
    if (document.visibilityState === 'hidden') stopCamera();
    else startCamera();
  });

  /* ---------- لقطة الكاميرا ---------- */
  function grab(maxDim, enhance) {
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    var k = Math.min(1, maxDim / Math.max(vw, vh));
    var c = document.createElement('canvas');
    c.width = Math.round(vw * k);
    c.height = Math.round(vh * k);
    var ctx = c.getContext('2d', { willReadFrequently: true });
    if (enhance && 'filter' in ctx) ctx.filter = 'grayscale(1) contrast(1.35)';
    ctx.drawImage(video, 0, 0, c.width, c.height);
    return c;
  }

  // أقصى بُعد للـ OCR: مش أقل من حجم الفيديو الحقيقي، وبحد 3200 عشان الموبايل مايتعبش
  function ocrDim() { return Math.min(3200, Math.max(1800, video.videoWidth || 0, video.videoHeight || 0)); }

  // صورة ثابتة بدقة الكاميرا (ImageCapture) لو متاحة، وإلا لقطة من الفيديو. أي فشل أو تأخير > 4 ثواني = لقطة الفيديو
  function grabBest(maxDim, enhance) {
    var track = stream && stream.getVideoTracks()[0];
    if (!track || !window.ImageCapture || !window.createImageBitmap || enhance) return Promise.resolve(grab(maxDim, enhance));
    return new Promise(function (resolve) {
      var done = false;
      var fin = function (c) { if (done) return; done = true; clearTimeout(t); resolve(c || grab(maxDim, enhance)); };
      var t = setTimeout(function () { fin(null); }, 2500);
      try {
        new window.ImageCapture(track).takePhoto().then(function (blob) { return window.createImageBitmap(blob); }).then(function (bm) {
          if (Math.max(bm.width, bm.height) < Math.max(video.videoWidth, video.videoHeight)) return fin(null);
          var k = Math.min(1, maxDim / Math.max(bm.width, bm.height));
          var c = document.createElement('canvas');
          c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
          c.getContext('2d', { willReadFrequently: true }).drawImage(bm, 0, 0, c.width, c.height);
          fin(c);
        }).catch(function () { fin(null); });
      } catch (e) { fin(null); }
    });
  }

  // وضوح الصورة (تباين لابلاس على نسخة رمادي 512 عرض). تحذير بس، مبيمنعش القراءة
  var BLUR_MIN = 25;
  function sharpness(c) {
    var w = Math.min(512, c.width), h = Math.max(1, Math.round(c.height * w / c.width));
    var t = document.createElement('canvas'); t.width = w; t.height = h;
    var x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, w, h);
    var d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
    for (var i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return E.laplacianVar(g, w, h);
  }

  function luminance(c) {
    var ctx = c.getContext('2d', { willReadFrequently: true });
    var w = Math.min(64, c.width), h = Math.min(64, c.height);
    var t = document.createElement('canvas'); t.width = w; t.height = h;
    t.getContext('2d').drawImage(c, 0, 0, w, h);
    var d = t.getContext('2d').getImageData(0, 0, w, h).data, sum = 0;
    for (var i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return sum / (d.length / 4);
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---------- عرض النتيجة ---------- */
  function showResult(text) {
    var r = $('#cam-result');
    r.textContent = text;
    r.hidden = false;
    $('#cam-repeat').hidden = false;
    $('#screen-cam').classList.add('has-result');
    lastText = text;
  }
  function clearResult() {
    $('#cam-result').hidden = true;
    $('#cam-result').textContent = '';
    $('#cam-repeat').hidden = true;
    $('#screen-cam').classList.remove('has-result');
    lastText = '';
  }

  // النتيجة بتتنطق بصوت التطبيق. لو قارئ الشاشة شغال: بننقل التركيز للنتيجة وهو يقراها.
  function deliver(spoken, shown) {
    showResult(shown || spoken);
    Haptics.ok();
    if (SR.active) {
      B.announce('خلصت.');
      try { $('#cam-result').focus({ preventScroll: false }); } catch (e) { /* تجاهل */ }
      return Promise.resolve();
    }
    return Speech.say(spoken, { tts: true });
  }

  /* ---------- الأقسام ---------- */
  // مرور OCR واحد: بنفلتر الكلمات الضعيفة ونحسب الثقة (للكلمات اللي فضلت، وللكل من غير فلترة)
  function readPass(w, c) {
    return w.recognize(c).then(function (res) {
      var f = res.data.lines && res.data.lines.length ? E.filterOcr(res.data.lines) : null;
      var text, conf, ratio, all;
      if (f) { text = E.cleanOcr(f.text); conf = f.meanConf; ratio = f.keptRatio; all = f.meanAll; }
      else { text = E.cleanOcr(res.data.text); conf = res.data.confidence || 0; ratio = 1; all = conf; }
      var letters = (text.match(/[\u0600-\u06FFA-Za-z0-9]/g) || []).length;
      lastOcr = { conf: Math.round(conf), meanAll: Math.round(all), ratio: Math.round(ratio * 100) / 100, letters: letters, words: f ? f.kept : null, dropped: f ? f.dropped : null };
      return { res: res, text: text, conf: conf, ratio: ratio, letters: letters, score: letters * conf, sharp: sharpness(c),
        good: letters >= 6 && conf >= 60 && ratio >= 0.5 };
    });
  }
  // مفيش قراءة نثق فيها: نسبة الكلمات اللي فضلت قليلة جدًا، أو الثقة ضعيفة ومعاها نسبة ضعيفة
  function unclear(r) { return !r.text || r.letters < 3 || r.ratio < 0.25 || (r.conf < 45 && r.ratio < 0.5); }
  // محاولة تانية بالفلتر بس لو الأولى مش كويسة ولسه فيها أمل. بترجّع الأحسن
  function ocrBest(w, c, speakRetry) {
    var lum = luminance(c);
    return readPass(w, c).then(function (r1) {
      var hopeless = r1.conf < 30 || r1.letters < 3 || r1.ratio < 0.1;
      if (r1.good || hopeless) return { r: r1, lum: lum };
      var c2 = grab(Math.min(ocrDim(), 2000), true);
      if (!c2) return { r: r1, lum: lum };
      return (speakRetry ? status('بقرا تاني، ثواني.', true) : Promise.resolve()).then(function () { return readPass(w, c2); })
        .then(function (r2) { return { r: r2.score > r1.score ? r2 : r1, lum: lum }; });
    });
  }
  // تحذيرات مشتركة قبل النص: الصورة، الثقة، النور
  function warnings(r, lum) {
    var out = [];
    if (r.conf < 65 || r.ratio < 0.7) out.push('القراءة مش واضحة وممكن فيها غلط.');
    if (r.sharp < BLUR_MIN) out.push('الصورة مش واضحة، ثبّت إيدك.');
    if (lum < 60) out.push('النور ضعيف، ممكن القراءة تكون غلط.');
    return out;
  }
  function finishRead(o) {
    var r = o.r;
    if (unclear(r)) {
      return deliver(o.lum < 30
        ? 'المكان ضلمة. زوّد النور وجرّب تاني.'
        : 'القراءة مش واضحة ومقدرتش أقرا حاجة أثق فيها. قرّب الكاميرا من الكلام وثبّت إيدك وخلي النور كويس، وجرّب تاني.');
    }
    var pre = warnings(r, o.lum).join(' ');
    pre = pre ? pre + ' ' : '';
    return deliver(pre + r.text, pre ? pre + '\n\n' + r.text : r.text);
  }

  function doRead() {
    return status('بجهّز القارئ، ثواني.', true).then(function () { return getWorker('text'); }).then(function (w) {
      return grabBest(ocrDim(), false).then(function (c) {
        if (!c) return deliver('الكاميرا لسه بتجهز. استنى ثانية وجرّب تاني.');
        return status('بقرا النص', true).then(function () { return ocrBest(w, c, true); }).then(finishRead);
      });
    });
  }

  function doCurrency() {
    return status('بجهّز، ثواني.', true).then(function () { return getWorker('digits'); }).then(function (w) {
      var frames = [], p = Promise.resolve();
      if (!grab(200)) return deliver('الكاميرا لسه بتجهز. استنى ثانية وجرّب تاني.');
      var lum = null;
      return status('ثبّت الورقة، بصوّر.', true).then(function () {
        for (var i = 0; i < 3; i++) {
          (function (i) {
            p = p.then(function () {
              var c = grab(1400, true);
              if (i === 0) lum = luminance(c);
              return w.recognize(c).then(function (res) {
                frames.push((res.data.words || []).map(function (x) {
                  return { text: x.text, h: x.bbox ? (x.bbox.y1 - x.bbox.y0) : 1 };
                }));
              });
            }).then(function () { return sleep(350); });
          })(i);
        }
        return p;
      }).then(function () {
        var r = E.pickDenomination(frames);
        if (r.value === null) {
          lastCurrency = null;
          return deliver(lum !== null && lum < 30
            ? 'المكان ضلمة. زوّد النور وصوّر الورقة تاني.'
            : 'مقدرتش أعرف الورقة. افردها كويس، قرّب شوية، وخلي الرقم الكبير ظاهر، وجرّب تاني.');
        }
        var words = E.moneyWords(r.value);
        if (r.sure) {
          lastCurrency = r.value;
          return deliver('دي ' + words + '.', words);
        }
        lastCurrency = null;
        return deliver('غالباً دي ' + words + '، بس مش متأكد. صوّر تاني عشان تتأكد.', words + ' (مش مؤكد)');
      });
    });
  }

  function currencyAdd() {
    if (lastCurrency === null) return Speech.say('صوّر ورقة الأول وأنا أقولك فئتها، وبعدين ضيفها. الورقة لازم تكون مؤكدة.');
    total += lastCurrency;
    var added = E.moneyWords(lastCurrency);
    lastCurrency = null;
    Haptics.ok();
    return Speech.say('ضفت ' + added + '. الحساب دلوقتي ' + E.moneyWords(total) + '.');
  }

  function doProduct() {
    return status('بجهّز القارئ، ثواني.', true).then(function () { return getWorker('text'); }).then(function (w) {
      return grabBest(Math.min(3200, Math.max(2000, ocrDim())), false).then(function (c) { return doProductWith(w, c); });
    });
  }
  function doProductWith(w, c) {
    if (!c) return deliver('الكاميرا لسه بتجهز. استنى ثانية وجرّب تاني.');
    var plain = grab(1400, false);
    var codeP = Promise.resolve([]);
    if ('BarcodeDetector' in window) {
      try {
        var det = new window.BarcodeDetector();
        codeP = det.detect(plain).catch(function () { return []; });
      } catch (e) { /* تجاهل */ }
    }
    return status('بقرا العلبة', true).then(function () {
      return Promise.all([ocrBest(w, c, true), codeP]);
    }).then(function (out) {
      var o = out[0], r = o.r, codes = out[1], res = r.res;
      var hasCode = !!(codes && codes.length);
      var bad = unclear(r);
      if (bad && !hasCode) {
        return deliver(o.lum < 30
          ? 'المكان ضلمة. زوّد النور وجرّب تاني.'
          : 'القراءة مش واضحة ومقدرتش أقرا حاجة من العلبة. قرّبها وخلي الكلام قدام الكاميرا في نور كويس، وثبّت إيدك، وجرّب تاني.');
      }
      var text = bad ? '' : r.text;
      var parts = [];
      var med = E.looksLikeMedicine(text);
      var warn = bad ? [] : warnings(r, o.lum);
      if (bad) parts.push('القراءة مش واضحة، ومقدرتش أقرا الكلام اللي على العلبة.');
      else if (warn.length) parts.push('القراءة ممكن فيها غلط، اتأكد من العلبة نفسها. ' + warn.join(' '));

      if (!bad) {
        // الاسم: أكبر سطرين خط في الصورة
        var lines = (res.data.lines || []).filter(function (l) {
          return (l.text.match(/[\u0600-\u06FFA-Za-z]/g) || []).length >= 3 && l.confidence > 40;
        }).map(function (l) { return { t: l.text.replace(/\s+/g, ' ').trim(), h: l.bbox.y1 - l.bbox.y0, y: l.bbox.y0 }; });
        lines.sort(function (a, b) { return b.h - a.h; });
        var top = lines.slice(0, 2).sort(function (a, b) { return a.y - b.y; }).map(function (l) { return l.t; });

        parts.push(med ? 'ده شكله دوا.' : 'ده منتج.');
        if (top.length) parts.push('الاسم المكتوب: ' + top.join('، ') + '.');

        // التركيز وتاريخ الصلاحية: بس لو كل الأرقام اللي اتقرت ثقتها 60 فأكتر
        var numOk = E.numericConfidence(res.data.lines, 60);
        if (numOk.n && !numOk.ok) {
          parts.push('مش قادر أتأكد من الرقم. اقرا التركيز وتاريخ الصلاحية من العلبة نفسها أو اسأل حد.');
        } else {
          var st = E.strengths(text);
          if (st.length) parts.push('التركيز: ' + st.join('، ') + '.');
          var exp = E.parseExpiry(text);
          if (exp) parts.push(E.expiryWords(exp).text);
          else parts.push('مش لاقي تاريخ صلاحية واضح. لف العلبة وصوّر الجنب أو الضهر اللي عليه التاريخ.');
        }
      }
      if (hasCode) parts.push('الباركود رقمه ' + E.barcodeWords(codes[0].rawValue) + '.');
      if (med) parts.push('مهم: اتأكد من الجرعة من الدكتور أو الصيدلي، ومتعتمدش عليا في الجرعة.');
      return deliver(parts.join(' '), parts.join('\n') + (text ? '\n\n— النص المقروء —\n' + text : ''));
    });
  }

  function doScene() {
    return status('بجهّز، ثواني. أول مرة ممكن تاخد وقت أطول.', true).then(function () { return getModel(); }).then(function (model) {
      var c = grab(640, false);
      if (!c) return deliver('الكاميرا لسه بتجهز. استنى ثانية وجرّب تاني.');
      var lum = luminance(c);
      return status('ببص حواليك', true).then(function () { return model.detect(c, 20, 0.4); }).then(function (preds) {
        var dets = preds.map(function (p) { return { cls: p.class, score: p.score, bbox: p.bbox }; });
        return deliver(E.describeScene(dets, c.width, c.height, lum));
      });
    });
  }

  var RUN = { read: doRead, currency: doCurrency, product: doProduct, scene: doScene };

  function capture() {
    if (working) { return Speech.say('استنى، لسه بشتغل على اللقطة اللي فاتت.'); }
    Speech.stop();
    if (camError || !stream) {
      return startCamera().then(function (ok) {
        if (!ok) return status(camError, true);
        return sleep(600).then(capture);
      });
    }
    working = true;
    Busy.begin();
    clearResult();
    Haptics.tick();
    return sleep(500).then(function () { return RUN[mode](); }).catch(function (e) {
      var offline = !navigator.onLine;
      return deliver(offline
        ? 'حصلت مشكلة في تحميل أدوات القراءة، ومفيش إنترنت. افتح بصيرة مرة وإنت متصل بالإنترنت عشان تتحمل، وبعدها هتشتغل من غير نت.'
        : 'حصلت مشكلة وأنا بحاول. جرّب تاني.');
    }).then(function () { status(''); }).then(function () { working = false; Busy.end(); },
      function () { working = false; Busy.end(); });
  }

  /* ---------- ربط الشاشة ---------- */
  function configure(m) {
    mode = MODES[m] ? m : 'read';
    var cfg = MODES[mode];
    $('#cam-title').textContent = cfg.title;
    $('#cam-hint').textContent = cfg.hint;
    var cap = $('#cam-capture');
    cap.setAttribute('data-say', cfg.say);
    cap.setAttribute('aria-label', cfg.say);
    cap.querySelector('.t').textContent = cfg.capture;
    var cur = mode === 'currency';
    ['#cam-add', '#cam-total', '#cam-reset'].forEach(function (s) { $(s).hidden = !cur; });
    clearResult();
    status('');
  }

  B.screens.cam = {
    enter: function (params) {
      configure(params && params.mode);
      startCamera().then(function (ok) { if (!ok) status(camError, true); });
      warm();
      B.focusFirst();
      if (B.SR.active) B.announce(MODES[mode].enter, false);   // قارئ الشاشة بيقرا العنوان بس، فبنقوله الشرح كمان
    },
    leave: function () { stopCamera(); Speech.stop(); working = false; },
    announce: function (q) { Speech.say(MODES[mode].enter, q); }
  };

  ['read', 'currency', 'product', 'scene'].forEach(function (m) {
    B.Actions[m] = function () { B.show('cam', { params: { mode: m } }); };
  });
  B.Actions['cam-capture'] = capture;
  B.Actions['cam-repeat'] = function () { if (lastText) Speech.say(lastText, { tts: true }); };
  B.Actions['cam-add'] = currencyAdd;
  B.Actions['cam-total'] = function () {
    Speech.say(total ? 'الحساب ' + E.moneyWords(total) + '.' : 'الحساب فاضي. لسه مضفتش ولا ورقة.');
  };
  B.Actions['cam-reset'] = function () { total = 0; lastCurrency = null; Speech.say('صفّرت الحساب.'); };

  // لو قارئ الشاشة شغال، زر "اسمع" بيبقى اسمه أوضح
  B.vision = { configure: configure, capture: capture, info: info, _test: { grabBest: grabBest, sharpness: sharpness, ocrDim: ocrDim } };

  // مفيش تحميل تلقائي للمكتبات: التحميل (32 ميجا) بالموافقة الصريحة بس، من الإعدادات > العمل من غير إنترنت.
});
