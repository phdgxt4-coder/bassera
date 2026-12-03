/* بصيرة - Service Worker
 * وظيفتين: (1) يخلي التطبيق يشتغل أوفلاين  (2) يستقبل التحديثات الجديدة.
 * التحديث بيتحمّل في الخلفية، ومبيتفعّلش إلا لما التطبيق يطلب (في وقت آمن). */
importScripts('version.js', 'clips.js');

const VERSION = self.BASEERA_VERSION;
const CACHE = 'baseera-' + VERSION;
// ملفات lib/ تقيلة (OCR والذكاء الصناعي) ومبتتغيرش: كاش ثابت بيفضل بين الإصدارات عشان منحمّلهاش كل تحديث
// وكاش lib/ مالوش حد أقصى عن قصد: فيه مجموعة ثابتة من 14 ملف (OCR وموديل التعرف)، لو قصّينا منها التطبيق بيبوظ أوفلاين.
const LIB_CACHE = 'baseera-lib-v1';
// الصوت المسجّل (clips/): كاش لوحده من غير حد أقصى (381 ملف ثابت، حوالي 13 ميجا)، بيتملي من الحزمة الأوفلاين أو أول مرة كل جملة تتشغّل
const CLIP_CACHE = 'baseera-clips-' + (self.BASEERA_CLIPS_REV || '1');
const CORE = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'egy.js',
  'vision.js',
  'voice.js',
  'emergency.js',
  'assist.js',
  'rec.js',
  'siren.js',
  'offline.js',
  'version.js',
  'clips.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  // cache:'reload' يضمن إننا بنجيب الملفات الجديدة من السيرفر مش من كاش المتصفح
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))
    )
  );
  // مفيش skipWaiting هنا: التطبيق هو اللي يقرر امتى يفعّل التحديث
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('baseera-') && k !== CACHE && k !== LIB_CACHE && k !== CLIP_CACHE).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// كاش التطبيق مش لازم يكبر من غير حد: نسيب آخر 60 ملف بس (مبنحذفش ملفات التطبيق الأساسية)
async function trim(cache) {
  const keys = await cache.keys();
  const extra = keys.filter((r) => !CORE.filter((c) => c !== './').some((c) => new URL(r.url).pathname.endsWith(c.replace('./', ''))));
  for (const r of extra.slice(0, Math.max(0, extra.length - 60))) await cache.delete(r);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const isLib = url.pathname.includes('/lib/');
      const isClip = url.pathname.includes('/clips/');
      const cache = await caches.open(isLib ? LIB_CACHE : isClip ? CLIP_CACHE : CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        // الصوت المسجّل: مشغّل الصوت بيبعت Range ورد 206 مبيتخزّنش في الكاش. بنجيب الملف كامل من غير Range ونخزّن الـ200
        const res = await fetch(isClip ? new Request(req.url) : req);
        if (res && res.ok && res.status === 200) event.waitUntil(cache.put(req, res.clone()).then(() => (isLib || isClip ? null : trim(cache))).catch(() => {}));
        return res;
      } catch (err) {
        if (req.mode === 'navigate') {
          const fallback = await cache.match('index.html');
          if (fallback) return fallback;
        }
        throw err;
      }
    })()
  );
});
