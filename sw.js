// Service worker بسيط: الموقع يفتح حتى لو النت ضعيف، من غير ما يمنع التحديثات.
// الاستراتيجية: الشبكة الأول (عشان أي ملف جديد ترفعه يظهر على طول)، ولو النت مقطوع بنجيب آخر نسخة محفوظة.
// ملحوظة: بنتجاهل أي طلب لخدمة تانية (Firebase / Gemini / الصوت) عشان مانلخبطش الأونلاين.
const CACHE = 'shella-v1'; // غيّر الرقم لو عايز تمسح كل المحفوظ
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // خدمات برا الموقع: مش بنلمسها
  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok) { const c = await caches.open(CACHE); c.put(req, res.clone()).catch(() => {}); }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') { const home = await caches.match(new URL('./', self.registration.scope).href); if (home) return home; }
      return new Response('مفيش نت دلوقتي', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  })());
});
