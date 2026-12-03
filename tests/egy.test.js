const E = require('../egy.js'), assert = require('assert');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
t('أرقام ومبالغ بالمصري', () => {
  assert.equal(E.moneyWords(100), 'ميت جنيه'); assert.equal(E.moneyWords(200), 'ميتين جنيه');
  assert.equal(E.moneyWords(20), 'عشرين جنيه'); assert.equal(E.moneyWords(350), 'تلتميت وخمسين جنيه');
  assert.equal(E.moneyWords(125), 'ميت وخمسة وعشرين جنيه');
});
t('اختيار فئة العملة', () => {
  assert.deepEqual(E.pickDenomination([[{text:'100',h:80},{text:'10',h:20}],[{text:'١٠٠',h:70}]]), {value:100,sure:true});
  assert.equal(E.pickDenomination([[{text:'7',h:30}]]).value, null);
});
t('تاريخ الصلاحية', () => {
  const now = new Date('2026-11-27');
  assert.deepEqual(E.parseExpiry('EXP 05/2027'), {month:5,year:2027});
  assert.deepEqual(E.parseExpiry('EXP 2028-03-15'), {month:3,year:2028,day:15});
  assert.deepEqual(E.parseExpiry('تاريخ الانتهاء ٣٠/٠٦/٢٠٢٥'), {day:30,month:6,year:2025});
  assert.equal(E.expiryWords({month:6,year:2025}, now).state, 'expired');
  assert.equal(E.expiryWords({month:12,year:2026}, now).state, 'soon');
  assert.equal(E.parseExpiry('no date'), null);
});
t('الأوامر الصوتية', () => {
  const m = {'اقرا الورقة دي':'read','عايز اعرف الفلوس دي كام':'currency','ده دوا ايه':'product','ايه قدامي':'scene','الحقني':'emergency','ارجع':'back','افتح الاعدادات':'settings'};
  for (const k in m) assert.equal(E.parseIntent(k), m[k], k);
  assert.equal(E.parseIntent('حاجة غريبة'), null);
});
t('أوامر جديدة وتصحيحات', () => {
  const m = {'ورقة':'read','اقرا الورقة':'read','ورقة':'read','ورقة خمسين جنيه':'currency','ورقة نقدية':'currency','مش خطر':null,'مفيش خطر':null,'لا مش طوارئ':null,'في خطر':'emergency','خطر':'emergency','الحقني':'emergency',
   'وقف الصفارة':'stopalarm','وقف الإنذار':'stopalarm','اسكت الصفارة':'stopalarm','اقفل الانذار':'stopalarm','شغل الصفارة':'alarm','اسكت':'silence',
   'ارفع الصوت':'volup','ارفع صوتك':'volup','اوطي الصوت':'voldown','وطي الصوت':'voldown','اتصل':'call','اتصل بجهة الطوارئ':'call','اتصل بالنجدة':'emergency','سرعة الصوت':'settings','وقف':'back'};
  for (const k in m) assert.equal(E.parseIntent(k), m[k], k);
});
t('وصف المشهد', () => {
  const s = E.describeScene([{cls:'person',score:.9,bbox:[10,10,200,300]}], 640, 480, 120);
  assert.ok(s.includes('شخص') && s.includes('شمالك'));
});
t('فلترة الـ OCR والتخمين', () => {
  const L = [{words:[{text:'مرحبا',confidence:90},{text:'ab',confidence:80},{text:'عالم',confidence:30},{text:'كتاب',confidence:70}]},{words:[{text:'Panadol',confidence:88},{text:'٥٠٠',confidence:60}]}];
  const f = E.filterOcr(L);
  assert.equal(f.text, 'مرحبا كتاب\nPanadol ٥٠٠'); assert.equal(f.dropped, 2); assert.ok(f.meanConf > 60);
  assert.equal(E.filterOcr([{words:[{text:'xx',confidence:90},{text:'yy',confidence:90}]}]).text, 'xx yy'); // مفيش عربي: مبنشيلش لاتيني
  assert.equal(E.filterOcr([]).text, '');
  const sharp = new Uint8Array(64*64), flat = new Uint8Array(64*64).fill(128);
  for (let i = 0; i < sharp.length; i++) sharp[i] = ((i % 64) >> 2) % 2 ? 255 : 0;
  assert.ok(E.laplacianVar(sharp, 64, 64) > 1000 && E.laplacianVar(flat, 64, 64) === 0);
  const sc = E.describeScene([{cls:'person',score:.9,bbox:[10,10,200,300]},{cls:'chair',score:.65,bbox:[300,200,100,100]},{cls:'cup',score:.55,bbox:[0,0,20,20]}], 640, 480, 120);
  assert.ok(sc.includes('شايف') && sc.includes('ممكن يكون فيه') && sc.includes('ده تخمين، مش ضمان'), sc);
  assert.ok(!/كوب|فنجان/.test(sc), sc);
  const none = E.describeScene([{cls:'cup',score:.55,bbox:[0,0,20,20]}], 640, 480, 120);
  assert.ok(none.includes('مش شايف') && !none.includes('ده تخمين'));
  const many = E.describeScene(['person','chair','cup','bottle','laptop'].map((c,i)=>({cls:c,score:.9,bbox:[i*100,0,90,90]})), 640, 480, 120);
  assert.equal((many.split('ده تخمين')[0].match(/،/g)||[]).length, 2, many);
});
t('ثقة الأرقام ومتوسط كل الكلمات', () => {
  const L = [{words:[{text:'Paracetamol',confidence:90},{text:'500',confidence:85},{text:'mg',confidence:80}]},{words:[{text:'EXP',confidence:80},{text:'05/2028',confidence:55}]}];
  const nc = E.numericConfidence(L, 60);
  assert.equal(nc.n, 2); assert.equal(nc.low, 1); assert.equal(nc.ok, false);
  assert.equal(E.numericConfidence(L, 50).ok, true);
  assert.equal(E.numericConfidence([{words:[{text:'Panadol',confidence:90}]}], 60).n, 0);
  assert.equal(E.numericConfidence([{words:[{text:'٥٠٠',confidence:40}]}], 60).ok, false);
  const f = E.filterOcr([{words:[{text:'مرحبا',confidence:90},{text:'كلمة',confidence:20}]}]);
  assert.equal(f.meanConf, 90); assert.equal(f.meanAll, 55); assert.equal(f.keptRatio, 0.5);
});
console.log(n + ' groups passed');
