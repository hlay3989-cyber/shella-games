// بيحوّل الموقع لتطبيق: manifest + أيقونة + service worker + زرار "ثبّت اللعبة".
// بيشتغل لوحده: كل اللي محتاجه سطر واحد في index.html (شوف التعليمات).
const base = (p) => new URL(p, import.meta.url).href; // المسارات نسبية لمكان الملف ده (js/pwa.js) فمفيش مشكلة في مسار GitHub Pages

function head() {
  const add = (tag, attrs) => { const el = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); document.head.appendChild(el); };
  if (!document.querySelector('link[rel="manifest"]')) add('link', { rel: 'manifest', href: base('../manifest.json') });
  if (!document.querySelector('meta[name="theme-color"]')) add('meta', { name: 'theme-color', content: '#0a0a14' });
  if (!document.querySelector('link[rel="apple-touch-icon"]')) add('link', { rel: 'apple-touch-icon', href: base('../apple-touch-icon.png') });
  add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-title', content: 'Shella Games' });
  add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' });
}

const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
const seenKey = 'pwa-dismissed', instKey = 'pwa-installed';
const lget = (k) => { try { return localStorage.getItem(k) === '1'; } catch (e) { return false; } };
const lset = (k, v) => { try { v ? localStorage.setItem(k, '1') : localStorage.removeItem(k); } catch (e) {} };

let ev = null, installed = lget(instKey), btn = null;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;

function toast(t) {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:90px;z-index:9600;background:#1a1f35;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:14px;padding:12px;direction:rtl;font-size:14px;text-align:center;box-shadow:0 8px 28px rgba(0,0,0,.5)';
  d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 6000);
}

function paintBtn() {
  if (!btn) return;
  if (installed) { btn.textContent = '✅ تم تثبيت التطبيق على الهاتف'; btn.style.background = '#1f6f43'; btn.style.opacity = '.9'; }
  else { btn.textContent = '📲 تثبيت التطبيق'; btn.style.background = '#7c5cff'; btn.style.opacity = '1'; }
}

// زرار دايم في الزاوية — بيظهر في الموقع بس، مش جوه التطبيق المثبّت
function cornerBtn() {
  if (isStandalone() || btn) return;
  btn = document.createElement('button'); btn.id = 'pwa-corner';
  btn.style.cssText = 'position:fixed;top:10px;left:10px;z-index:9300;color:#fff;border:0;border-radius:20px;padding:8px 12px;font-size:13px;cursor:pointer;direction:rtl;box-shadow:0 4px 14px rgba(0,0,0,.4)';
  btn.onclick = async () => {
    if (installed) return;
    if (ev) { try { ev.prompt(); await ev.userChoice; } catch (e) {} ev = null; return; }
    toast(ios ? 'للتثبيت: دوس زرار المشاركة ثم "إضافة إلى الشاشة الرئيسية"' : 'للتثبيت: افتح قايمة المتصفح (⋮) وإختار "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية"');
  };
  paintBtn(); document.body.appendChild(btn);
}

function bar(text, btnText, onBtn) {
  if (document.getElementById('pwa-bar')) return;
  const d = document.createElement('div'); d.id = 'pwa-bar';
  d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:90px;z-index:9400;background:#1a1f35;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:16px;padding:10px 12px;display:flex;align-items:center;gap:10px;direction:rtl;font-size:14px;box-shadow:0 8px 28px rgba(0,0,0,.5)';
  const t = document.createElement('span'); t.textContent = text; t.style.flex = '1';
  const x = document.createElement('button'); x.textContent = '✕'; x.style.cssText = 'background:none;border:0;color:#aab;font-size:18px;cursor:pointer;padding:4px 8px';
  x.onclick = () => { lset(seenKey, true); d.remove(); };
  d.append(t);
  if (btnText) { const b = document.createElement('button'); b.textContent = btnText; b.style.cssText = 'background:#7c5cff;color:#fff;border:0;border-radius:12px;padding:9px 14px;font-size:14px;cursor:pointer'; b.onclick = () => { d.remove(); onBtn && onBtn(); }; d.append(b); }
  d.append(x);
  document.body.appendChild(d);
}

function installUi() {
  if (isStandalone()) { lset(instKey, true); return; } // جوه التطبيق: مفيش أي حاجة تظهر
  const start = () => cornerBtn();
  if (document.body) start(); else window.addEventListener('DOMContentLoaded', start);
  // لو المتصفح بيقول "تقدر تثبّت" يبقى التطبيق مش متثبت فعلاً
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); ev = e; installed = false; lset(instKey, false); paintBtn();
    if (!lget(seenKey)) bar('📲 ثبّت Shella Games على موبايلك', 'تثبيت', async () => { try { ev.prompt(); await ev.userChoice; } catch (err) {} ev = null; });
  });
  window.addEventListener('appinstalled', () => { installed = true; lset(instKey, true); ev = null; const b = document.getElementById('pwa-bar'); if (b) b.remove(); paintBtn(); });
  // تأكيد حقيقي من المتصفح إن التطبيق متثبت (كروم أندرويد)
  try { navigator.getInstalledRelatedApps && navigator.getInstalledRelatedApps().then((a) => { if (a && a.length) { installed = true; lset(instKey, true); paintBtn(); } }).catch(() => {}); } catch (e) {}
  if (ios && !installed) setTimeout(() => { if (!isStandalone() && !lget(seenKey)) bar('📲 للتثبيت: دوس زرار المشاركة ثم "إضافة إلى الشاشة الرئيسية"'); }, 5000);
}

export function initPwa() {
  try { head(); } catch (e) {}
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => { navigator.serviceWorker.register(base('../sw.js')).catch((e) => console.warn('service worker:', e)); });
  }
  try { installUi(); } catch (e) {}
}
initPwa();
