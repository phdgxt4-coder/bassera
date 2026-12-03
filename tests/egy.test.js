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
console.log(n + ' groups passed');
