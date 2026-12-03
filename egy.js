/* بصيرة - مساعدات اللغة: عربي مصري مفهوم بالودن، وتحليل التواريخ والأوامر.
 * ملف نقي (من غير DOM) عشان نختبره في Node كمان. */
(function (root) {
  'use strict';

  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  function toAsciiDigits(s) {
    return String(s || '').replace(/[٠-٩۰-۹]/g, function (c) {
      var i = AR_DIGITS.indexOf(c);
      return String(i >= 0 ? i : FA_DIGITS.indexOf(c));
    });
  }

  /* ---------- العملة ---------- */
  var DENOMS = [5, 10, 20, 50, 100, 200];
  var MONEY_WORDS = {
    0.25: 'ربع جنيه', 0.5: 'نص جنيه', 1: 'جنيه واحد',
    5: 'خمسة جنيه', 10: 'عشرة جنيه', 20: 'عشرين جنيه', 50: 'خمسين جنيه',
    100: 'ميت جنيه', 200: 'ميتين جنيه'
  };

  // أي مبلغ بالنطق المصري (للمجموع): 350 = تلتميت وخمسين جنيه
  var ONES = ['', 'واحد', 'اتنين', 'تلاتة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'تمانية', 'تسعة'];
  var TEENS = { 10: 'عشرة', 11: 'حداشر', 12: 'اتناشر', 13: 'تلتاشر', 14: 'أربعتاشر', 15: 'خمستاشر', 16: 'ستاشر', 17: 'سبعتاشر', 18: 'تمنتاشر', 19: 'تسعتاشر' };
  var TENS = { 2: 'عشرين', 3: 'تلاتين', 4: 'أربعين', 5: 'خمسين', 6: 'ستين', 7: 'سبعين', 8: 'تمانين', 9: 'تسعين' };
  var HUNDREDS = { 1: 'ميت', 2: 'ميتين', 3: 'تلتميت', 4: 'ربعميت', 5: 'خمسميت', 6: 'ستميت', 7: 'سبعميت', 8: 'تمنميت', 9: 'تسعميت' };

  function below1000(n) {
    var h = Math.floor(n / 100), r = n % 100, parts = [];
    if (h) parts.push(HUNDREDS[h]);
    if (r) {
      if (r < 10) parts.push(ONES[r]);
      else if (r < 20) parts.push(TEENS[r]);
      else {
        var t = Math.floor(r / 10), o = r % 10;
        parts.push(o ? ONES[o] + ' و' + TENS[t] : TENS[t]);
      }
    }
    return parts.join(' و');
  }

  function numberWords(n) {
    n = Math.floor(n);
    if (n === 0) return 'صفر';
    if (n < 1000) return below1000(n);
    var th = Math.floor(n / 1000), r = n % 1000, t;
    if (th === 1) t = 'ألف';
    else if (th === 2) t = 'ألفين';
    else if (th < 11) t = ONES[th] + ' آلاف';
    else t = below1000(th) + ' ألف';
    return r ? t + ' و' + below1000(r) : t;
  }

  function moneyWords(total) {
    if (MONEY_WORDS[total] && DENOMS.concat([1, 0.5, 0.25]).indexOf(total) >= 0) return MONEY_WORDS[total];
    return numberWords(total) + ' جنيه';
  }

  // يختار فئة العملة من قراءات OCR لعدة لقطات. frames: [[{text, h}], ...]
  // كل كلمة: النص (رقم) وارتفاعها في الصورة. الأرقام الكبيرة = الفئة.
  function pickDenomination(frames) {
    var score = {}, seen = {};
    frames.forEach(function (words) {
      var inFrame = {};
      (words || []).forEach(function (w) {
        var t = toAsciiDigits(w.text).replace(/[^0-9]/g, '');
        if (!t) return;
        var v = parseInt(t, 10);
        if (DENOMS.indexOf(v) < 0) return;
        score[v] = (score[v] || 0) + (w.h || 1);
        inFrame[v] = 1;
      });
      Object.keys(inFrame).forEach(function (k) { seen[k] = (seen[k] || 0) + 1; });
    });
    var best = null;
    Object.keys(score).forEach(function (k) {
      if (best === null || score[k] > score[best]) best = k;
    });
    if (best === null) return { value: null, sure: false };
    // متأكد لو ظهرت في لقطتين على الأقل، أو في لقطة لوحدها لو هي الوحيدة في كل اللقطات
    var sure = seen[best] >= 2 || (frames.length === 1);
    // لو فئتين قريبين من بعض في الدرجة (زي 10 و100) نخلّيها مش متأكد
    var rivals = Object.keys(score).filter(function (k) { return k !== best && score[k] >= score[best] * 0.6; });
    if (rivals.length) sure = false;
    return { value: parseInt(best, 10), sure: sure };
  }

  /* ---------- الأوبجكتس (COCO) بالمصري ---------- */
  var OBJ = {
    'person': ['شخص', 'ناس'], 'bicycle': ['عجلة', 'عجل'], 'car': ['عربية', 'عربيات'],
    'motorcycle': ['موتوسيكل', 'موتوسيكلات'], 'airplane': ['طيارة', 'طيارات'], 'bus': ['أتوبيس', 'أتوبيسات'],
    'train': ['قطر', 'قطرات'], 'truck': ['عربية نقل', 'عربيات نقل'], 'boat': ['مركب', 'مراكب'],
    'traffic light': ['إشارة مرور', 'إشارات مرور'], 'fire hydrant': ['حنفية مطافي', 'حنفيات مطافي'],
    'stop sign': ['علامة قف', 'علامات قف'], 'parking meter': ['عداد ركنة', 'عدادات ركنة'],
    'bench': ['دكة', 'دكك'], 'bird': ['عصفورة', 'عصافير'], 'cat': ['قطة', 'قطط'], 'dog': ['كلب', 'كلاب'],
    'horse': ['حصان', 'خيول'], 'sheep': ['خروف', 'خرفان'], 'cow': ['بقرة', 'بقر'], 'elephant': ['فيل', 'فيلة'],
    'bear': ['دب', 'دببة'], 'zebra': ['حمار وحشي', 'حمير وحشية'], 'giraffe': ['زرافة', 'زرافات'],
    'backpack': ['شنطة ضهر', 'شنط ضهر'], 'umbrella': ['شمسية', 'شمسيات'], 'handbag': ['شنطة إيد', 'شنط إيد'],
    'tie': ['كرافتة', 'كرافتات'], 'suitcase': ['شنطة سفر', 'شنط سفر'], 'frisbee': ['طبق بلاستيك للعب', 'أطباق بلاستيك للعب'],
    'skis': ['زلاجات', 'زلاجات'], 'snowboard': ['لوح تزلج', 'ألواح تزلج'], 'sports ball': ['كورة', 'كور'],
    'kite': ['طيارة ورق', 'طيارات ورق'], 'baseball bat': ['مضرب بيسبول', 'مضارب بيسبول'],
    'baseball glove': ['قفاز بيسبول', 'قفازات بيسبول'], 'skateboard': ['لوح تزلج بعجل', 'ألواح تزلج بعجل'],
    'surfboard': ['لوح ركمجة', 'ألواح ركمجة'], 'tennis racket': ['مضرب تنس', 'مضارب تنس'],
    'bottle': ['إزازة', 'إزايز'], 'wine glass': ['كاسة', 'كاسات'], 'cup': ['كوباية', 'كوبايات'],
    'fork': ['شوكة', 'شوك'], 'knife': ['سكينة', 'سكاكين'], 'spoon': ['معلقة', 'معالق'], 'bowl': ['طبق عميق', 'أطباق عميقة'],
    'banana': ['موزة', 'موز'], 'apple': ['تفاحة', 'تفاح'], 'sandwich': ['ساندوتش', 'ساندوتشات'],
    'orange': ['برتقانة', 'برتقان'], 'broccoli': ['بروكلي', 'بروكلي'], 'carrot': ['جزرة', 'جزر'],
    'hot dog': ['هوت دوج', 'هوت دوج'], 'pizza': ['بيتزا', 'بيتزا'], 'donut': ['دونات', 'دونات'], 'cake': ['كيكة', 'كيك'],
    'chair': ['كرسي', 'كراسي'], 'couch': ['كنبة', 'كنب'], 'potted plant': ['زرعة', 'زرع'], 'bed': ['سرير', 'سراير'],
    'dining table': ['ترابيزة', 'ترابيزات'], 'toilet': ['تواليت', 'تواليتات'], 'tv': ['تلفزيون', 'تلفزيونات'],
    'laptop': ['لابتوب', 'لابتوبات'], 'mouse': ['ماوس', 'ماوسات'], 'remote': ['ريموت', 'ريموتات'],
    'keyboard': ['كيبورد', 'كيبوردات'], 'cell phone': ['موبايل', 'موبايلات'], 'microwave': ['ميكروويف', 'ميكروويف'],
    'oven': ['فرن', 'أفران'], 'toaster': ['محمصة', 'محمصات'], 'sink': ['حوض', 'أحواض'],
    'refrigerator': ['تلاجة', 'تلاجات'], 'book': ['كتاب', 'كتب'], 'clock': ['ساعة', 'ساعات'], 'vase': ['فازة', 'فازات'],
    'scissors': ['مقص', 'مقصات'], 'teddy bear': ['دبدوب', 'دباديب'], 'hair drier': ['سشوار', 'سشوارات'],
    'toothbrush': ['فرشة سنان', 'فرش سنان']
  };
  var COUNT_WORDS = { 2: 'اتنين', 3: 'تلاتة', 4: 'أربعة', 5: 'خمسة', 6: 'ستة', 7: 'سبعة', 8: 'تمانية', 9: 'تسعة', 10: 'عشرة' };

  function objectPhrase(cls, n) {
    var e = OBJ[cls] || [cls, cls];
    if (n <= 1) return e[0];
    if (n === 2) return 'اتنين ' + e[1];
    if (n <= 10) return COUNT_WORDS[n] + ' ' + e[1];
    return 'كتير من ' + e[1];
  }

  // x/y: مركز الصندوق نسبة من عرض/ارتفاع الصورة (0..1). area: نسبة مساحته من الصورة
  function placeWord(cx) {
    if (cx < 0.36) return 'على شمالك';
    if (cx > 0.64) return 'على يمينك';
    return 'قدامك';
  }
  function nearWord(area) {
    if (area > 0.35) return 'قريب أوي';
    if (area > 0.12) return 'قريب';
    return '';
  }

  // detections: [{cls, score, bbox:[x,y,w,h]}] في إحداثيات الصورة (W,H)
  // الكشف عن الأشياء تخمين: تحت 0.6 مبنقولش، بين 0.6 و0.75 بنقول "ممكن"
  var SCENE_MIN = 0.6, SCENE_SURE = 0.75;
  function describeScene(dets, W, H, lum) {
    var parts = [];
    if (lum !== null && lum !== undefined) {
      if (lum < 35) parts.push('المكان ضلمة أوي');
      else if (lum < 75) parts.push('النور ضعيف');
    }
    var good = (dets || []).filter(function (d) { return d.score >= SCENE_MIN; });
    if (!good.length) {
      parts.push(lum !== null && lum < 35 ? 'مش شايف حاجة واضحة. جرّب في نور أحسن.' : 'مش شايف حاجة أقدر أحدد اسمها. حرّك الكاميرا شوية وجرّب تاني.');
      return parts.join('. ');
    }
    // نجمّع بالنوع، ونذكر مكان أهم واحد (الأكبر) من كل نوع
    var groups = {};
    good.forEach(function (d) {
      var g = groups[d.cls] || (groups[d.cls] = { cls: d.cls, n: 0, big: d, area: 0 });
      g.n++;
      var a = (d.bbox[2] * d.bbox[3]) / (W * H);
      if (a > g.area) { g.area = a; g.big = d; }
    });
    var list = Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) { return b.area - a.area; }).slice(0, 3);
    var allSure = true;
    var phrases = list.map(function (g) {
      var best = 0; good.forEach(function (d) { if (d.cls === g.cls && d.score > best) best = d.score; });
      g.unsure = best < SCENE_SURE; if (g.unsure) allSure = false;
      var cx = (g.big.bbox[0] + g.big.bbox[2] / 2) / W;
      var near = nearWord(g.area);
      var pos = g.n === 1 ? placeWord(cx) : (g.n === 2 ? 'منهم واحد ' + placeWord(cx) : '');
      return [objectPhrase(g.cls, g.n), pos, near].filter(Boolean).join(' ');
    });
    var sure = [], maybe = [];
    list.forEach(function (g, i) { (g.unsure ? maybe : sure).push(phrases[i]); });
    if (sure.length) parts.push('شايف ' + sure.join('، و'));
    if (maybe.length) parts.push((sure.length ? 'وممكن يكون فيه ' : 'ممكن يكون فيه ') + maybe.join('، و'));
    parts.push('ده تخمين، مش ضمان');
    return parts.join('. ');
  }

  /* ---------- تاريخ الصلاحية ---------- */
  var MONTHS_AR = ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var MON_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

  function fullYear(y) {
    y = parseInt(y, 10);
    return y < 100 ? 2000 + y : y;
  }

  // بيرجّع {month, year, day?} أو null
  function parseExpiry(text) {
    var t = toAsciiDigits(text).replace(/[٫،]/g, ' ');
    var kw = /(exp(?:iry|iration)?\.?(?:\s*date)?|use\s*by|best\s*before|b\.?b\.?e?\.?|تاريخ\s*الانتهاء|تاريخ\s*الصلاحية|الصلاحية|صالح\s*حتى|ينتهي|انتهاء|تنتهي)/i;
    var m = kw.exec(t);
    var seg = m ? t.slice(m.index + m[0].length, m.index + m[0].length + 40) : t;
    var r;

    // YYYY/MM(/DD)
    r = /\b(20\d{2})\s*[\/\-.]\s*(\d{1,2})(?:\s*[\/\-.]\s*(\d{1,2}))?\b/.exec(seg);
    if (r && +r[2] >= 1 && +r[2] <= 12) return { month: +r[2], year: +r[1], day: r[3] ? +r[3] : undefined };
    // DD/MM/YYYY أو DD-MM-YYYY
    r = /(?:^|[^\d])(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4}|\d{2})\b/.exec(seg);
    if (r) {
      var a = +r[1], b = +r[2];
      if (b >= 1 && b <= 12) return { day: a, month: b, year: fullYear(r[3]) };
      if (a >= 1 && a <= 12) return { month: a, year: fullYear(r[3]) };
    }
    // MM/YYYY أو MM/YY
    r = /\b(\d{1,2})\s*[\/\-.]\s*(20\d{2}|\d{2})\b/.exec(seg);
    if (r && +r[1] >= 1 && +r[1] <= 12) return { month: +r[1], year: fullYear(r[2]) };
    // MAY 2027 / MAY.27
    r = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s*[\/\-.]?\s*(20\d{2}|\d{2})\b/i.exec(seg);
    if (r) return { month: MON_EN[r[1].toLowerCase()], year: fullYear(r[2]) };
    // لو في كلمة EXP، جرّب كمان أي رقم شهر وسنة بعدها
    return null;
  }

  // now: Date. بيرجّع { text, state: 'expired'|'soon'|'ok' }
  function expiryWords(exp, now) {
    now = now || new Date();
    var spoken = (exp.day ? 'يوم ' + numberWords(exp.day) + ' ' : '') + 'شهر ' + MONTHS_AR[exp.month] + ' سنة ' + numberWords(exp.year);
    var endDay = exp.day || new Date(exp.year, exp.month, 0).getDate(); // آخر يوم في الشهر لو مفيش يوم
    var end = new Date(exp.year, exp.month - 1, endDay, 23, 59, 59);
    var days = Math.floor((end - now) / 86400000);
    var state, extra;
    if (days < 0) { state = 'expired'; extra = 'ده منتهي الصلاحية. متستخدموش.'; }
    else if (days <= 60) { state = 'soon'; extra = days === 0 ? 'قرّب ينتهي. الصلاحية بتخلص النهارده.' : 'قرّب ينتهي. فاضل ' + (days === 1 ? 'يوم واحد' : days === 2 ? 'يومين' : days <= 10 ? numberWords(days) + ' أيام' : numberWords(days) + ' يوم') + '.'; }
    else {
      state = 'ok';
      var months = Math.round(days / 30);
      var mo = months >= 24 ? (Math.round(months / 12) === 2 ? 'سنتين' : numberWords(Math.round(months / 12)) + ' سنين')
        : months >= 21 ? 'سنتين' : months >= 15 ? 'سنة ونص' : months >= 12 ? 'سنة'
        : months <= 1 ? 'شهر' : months === 2 ? 'شهرين' : numberWords(months) + (months <= 10 ? ' شهور' : ' شهر');
      extra = 'لسه صالح. فاضل حوالي ' + mo + '.';
    }
    return { text: 'الصلاحية لحد ' + spoken + '. ' + extra, state: state };
  }

  /* ---------- مؤشرات الدوا ---------- */
  var MED_WORDS = /(\bmg\b|\bmcg\b|\bml\b|tablet|capsule|syrup|suspension|injection|cream|ointment|drops|dose|ملجم|مجم|مللي|اقراص|أقراص|قرص|كبسول|شراب|حقن|كريم|مرهم|نقط|جرعة|دواء|صيدل)/i;

  function looksLikeMedicine(text) { return MED_WORDS.test(text || ''); }

  function strengths(text) {
    var t = toAsciiDigits(text);
    var out = [], re = /(\d+(?:[.,]\d+)?)\s*(mg|mcg|µg|g|ml|iu|ملجم|مجم|مل|جم)\b/gi, m;
    var names = { mg: 'ملّي جرام', mcg: 'ميكروجرام', 'µg': 'ميكروجرام', g: 'جرام', ml: 'مللي', iu: 'وحدة دولية', 'ملجم': 'ملّي جرام', 'مجم': 'ملّي جرام', 'مل': 'مللي', 'جم': 'جرام' };
    while ((m = re.exec(t)) && out.length < 3) {
      var u = names[m[2].toLowerCase()] || m[2];
      var num = m[1].replace(',', '.');
      var s = (/^\d{1,5}$/.test(num) ? numberWords(+num) : num.replace('.', ' فاصلة ')) + ' ' + u;
      if (out.indexOf(s) < 0) out.push(s);
    }
    return out;
  }

  // الباركود: بنقراه أرقام مجموعة عشان يتفهم
  function barcodeWords(code) {
    var d = toAsciiDigits(code).replace(/\s+/g, '');
    return d.replace(/(\d{3,4})(?=\d)/g, '$1، ');
  }

  /* ---------- الأوامر الصوتية ---------- */
  function normAr(s) {
    return toAsciiDigits(String(s || ''))
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^\u0600-\u06FFa-z0-9\s]/gi, ' ')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  var INTENTS = [
    { id: 'stopalarm', re: /(وقف|وقفي|اسكت|اسكتي|كفايه|اقفل|قفل|الغي|لغي|ايقاف) ?(ال)?(صفار[هة]|انذار|سيرين[هة]?)/ },
    { id: 'silence',   re: /^(اسكت|اسكتي|بس|كفايه كلام|كفايه)$/ },
    { id: 'volup',     re: /(ارفع|ارفعي|علي|زود|زوّد|اعلي) ?(ال)?(صوت)/ },
    { id: 'voldown',   re: /(اوطي|وطي|اوطّي|وطّي|خفض|خفّض|قلل|نزل|نزّل) ?(ال)?(صوت)/ },
    { id: 'call',      re: /^(اتصل|اتصلي|كلم) ?(بجهه الطوار[يئ]?|بجهه الاتصال|بالطوار[يئ]?|بجهه الطوارئ)?$/ },
    { id: 'alarm',     re: /(انذار|صفار[هة]|سيرين[هة]?|صفر لي|نبه الناس|الفت انتباه)/ },
    { id: 'emergency', re: /(طوار|نجد|ساعدني|استغاث|اسعاف|مطافي|بوليس|شرطه|خطر|الحقني|الحقوني)/ },
    { id: 'back',      re: /(رجوع|ارجع|ارجعي|خلف|للخلف|اقفل|قفل|كفايه|الغي|لغي|وقف)/ },
    { id: 'settings',  re: /(اعدادات|ضبط|سرعه الصوت|الاعدادات)/ },
    { id: 'currency',  re: /(عمل[هة]|فلوس|جنيه|ورق[هة] ?(نقد|فلوس)|فكه|نقود|كام جنيه|قيم[هة])/ },
    { id: 'product',   re: /(دوا|دواء|ادويه|علاج|منتج|علب[هة]|باركود|صلاحي|تاريخ|انتهاء)/ },
    { id: 'scene',     re: /(ايه قدامي|اي قدامي|قدامي|وصف|شايف|حواليا|حولي|المكان|ايه ده|اي ده)/ },
    { id: 'read',      re: /(اقرا|اقراء|قراءه|قراه|نص|كتاب|ورق[هة]|جواب|مكتوب|لافت[هة]|اكتب)/ },
    { id: 'help',      re: /(مساعد[هة]|اعمل ايه|اقول ايه|ايه الاوامر|شرح)/ },
    { id: 'repeat',    re: /(اعد|كرر|تاني|مره تانيه|اعاد[هة])/ },
    { id: 'slower',    re: /(ابطا|بطيء|بطي|ببطء|اهدا)/ },
    { id: 'faster',    re: /(اسرع|اسرعي|سريع)/ }
  ];

  function parseIntent(text) {
    var n = normAr(text);
    if (!n) return null;
    // نفي: "مش خطر" و"مفيش طوارئ" مش طلب نجدة. بنشيل العبارة المنفية ونكمل على الباقي
    n = n.replace(/(^| )(مش|مفيش|ماف[يى]ش|ما|لا|لاش|بلاش|من غير|بدون|مفهاش|مافيهاش) ?(ال)?(في )?(خطر|طوار[يئ]?|نجده|استغاثه|اسعاف|مطافي|بوليس|شرطه)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!n) return null;
    // الأمر الأقوى أولاً حسب الترتيب فوق، لكن "اقرا ورقة" لازم تبقى read مش currency
    if (/(اقرا|قراءه|قراه)/.test(n) && !/(فلوس|جنيه|عمل[هة]|نقود|دوا|باركود)/.test(n)) return 'read';
    for (var i = 0; i < INTENTS.length; i++) if (INTENTS[i].re.test(n)) return INTENTS[i].id;
    return null;
  }

  /* ---------- تنضيف نص الـ OCR ---------- */
  function cleanOcr(text) {
    var lines = String(text || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\r/g, '').split('\n').map(function (l) {
      return l.replace(/[ \t]+/g, ' ').trim();
    });
    // نشيل السطور اللي كلها رموز أو حرف واحد (ضوضاء)
    lines = lines.filter(function (l) {
      var letters = (l.match(/[\u0600-\u06FFA-Za-z0-9]/g) || []).length;
      return letters >= 2 && letters / l.length > 0.4;
    });
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ---------- فلترة كلمات الـ OCR حسب الثقة ----------
   * lines: [{words:[{text, confidence}]}] زي ما Tesseract بيرجعها. بنشيل الكلمات الضعيفة
   * والحروف اللاتينية الصغيرة اللي وسط كلام عربي. بترجّع النص وثقة متوسطة ونسبة اللي اتشال. */
  var OCR_WORD_MIN = 45;
  function filterOcr(lines) {
    var out = [], kept = 0, dropped = 0, sum = 0, ar = 0, sumAll = 0, nAll = 0;
    (lines || []).forEach(function (l) { (l.words || []).forEach(function (w) { if (/[\u0600-\u06FF]/.test(w.text || '')) ar++; }); });
    (lines || []).forEach(function (l) {
      var ws = [];
      (l.words || []).forEach(function (w) {
        var t = String(w.text || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
        if (!t) return;
        var conf = typeof w.confidence === 'number' ? w.confidence : 0;
        sumAll += conf; nAll++;
        var hasAr = /[\u0600-\u06FF]/.test(t), hasDigit = /[0-9\u0660-\u0669]/.test(t);
        var tinyLatin = !hasAr && !hasDigit && /[A-Za-z]/.test(t) && t.replace(/[^A-Za-z]/g, '').length <= 2 && ar >= 3;
        if (conf < OCR_WORD_MIN || tinyLatin) { dropped++; return; }
        kept++; sum += conf; ws.push(t);
      });
      if (ws.length) out.push(ws.join(' '));
    });
    return { text: out.join('\n'), kept: kept, dropped: dropped, meanConf: kept ? sum / kept : 0, meanAll: nAll ? sumAll / nAll : 0, keptRatio: kept + dropped ? kept / (kept + dropped) : 0 };
  }

  // الأرقام في الأدوية: لو أي كلمة فيها رقم ثقتها أقل من min، مننطقش التركيز ولا تاريخ الصلاحية
  function numericConfidence(lines, min) {
    var n = 0, low = 0;
    (lines || []).forEach(function (l) { (l.words || []).forEach(function (w) {
      if (/[0-9\u0660-\u0669]/.test(w.text || '')) { n++; if (!(typeof w.confidence === 'number' && w.confidence >= min)) low++; }
    }); });
    return { n: n, low: low, ok: low === 0 };
  }

  // تباين لابلاس (قياس الوضوح): gray = Uint8 رمادي، w×h. رقم أقل = صورة أضعف وضوحًا
  function laplacianVar(gray, w, h) {
    var n = 0, s = 0, s2 = 0;
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var i = y * w + x;
      var v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      s += v; s2 += v * v; n++;
    }
    if (!n) return 0;
    var m = s / n; return s2 / n - m * m;
  }

  var api = {
    filterOcr: filterOcr, numericConfidence: numericConfidence, laplacianVar: laplacianVar,
    toAsciiDigits: toAsciiDigits, numberWords: numberWords, moneyWords: moneyWords, pickDenomination: pickDenomination,
    objectPhrase: objectPhrase, describeScene: describeScene, parseExpiry: parseExpiry, expiryWords: expiryWords,
    looksLikeMedicine: looksLikeMedicine, strengths: strengths, barcodeWords: barcodeWords,
    normAr: normAr, parseIntent: parseIntent, cleanOcr: cleanOcr, DENOMS: DENOMS, OBJ: OBJ
  };
  root.BaseeraEgy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
