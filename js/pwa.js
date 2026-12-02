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

// بيدوّر على زرار الصوت (كتم/تشغيل) في الهيدر
function findSound() {
  const q = (document.querySelector('header') || document.body).querySelectorAll('button,[role="button"],a');
  for (const el of q) {
    if (el === btn || el.id === 'pwa-corner') continue;
    const t = ((el.textContent || '') + ' ' + (el.id || '') + ' ' + (el.className && el.className.baseVal === undefined ? el.className : '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.title || '')).toLowerCase();
    if (/🔊|🔇|🔈|🔉|mute|sound|snd|volume|صوت|كتم/.test(t)) return el;
  }
  return null;
}

function paintBtn() {
  if (!btn) return;
  btn.style.pointerEvents = installed ? 'none' : 'auto';
  if (installed) {
    btn.style.opacity = '0'; btn.style.transform = 'scale(.2)';
    btn.style.maxWidth = '0'; btn.style.padding = '0'; btn.style.margin = '0';
    setTimeout(() => { if (btn && installed) btn.style.display = 'none'; }, 700);
  } else {
    btn.style.display = ''; btn.style.opacity = '1'; btn.style.transform = 'none';
    btn.textContent = '📲 تثبيت التطبيق'; btn.style.background = '#7c5cff';
  }
}

// مكانه جنب زرار الصوت. لو ملقاهوش بيتحط في ركن تحت لحد ما يظهر
function place() {
  if (!btn || isStandalone()) return;
  const snd = findSound();
  if (snd && snd.parentNode && (btn.nextSibling !== snd || btn.parentNode !== snd.parentNode)) {
    btn.style.cssText = 'transition:opacity .6s,transform .6s,max-width .6s,margin .6s,padding .6s;flex:none;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;overflow:hidden;max-width:200px;cursor:pointer;color:#fff;font-size:12px;font-weight:600;line-height:1;padding:7px 11px;margin:0 6px;border:0;border-radius:16px;background:#7c5cff;box-shadow:0 2px 8px rgba(0,0,0,.35)';
    snd.parentNode.insertBefore(btn, snd);
    paintBtn();
  } else if (!snd && !btn.parentNode) {
    btn.style.cssText = 'transition:opacity .6s,transform .6s;position:fixed;bottom:14px;left:12px;z-index:9300;color:#fff;border:0;border-radius:20px;padding:7px 12px;font-size:12px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.45);background:#7c5cff';
    document.body.appendChild(btn); paintBtn();
  }
}

function cornerBtn() {
  if (isStandalone() || btn) return;
  btn = document.createElement('button'); btn.id = 'pwa-corner'; btn.title = 'تثبيت التطبيق'; btn.setAttribute('aria-label', 'تثبيت التطبيق');
  btn.onclick = async () => {
    if (installed) return;
    if (ev) { try { ev.prompt(); await ev.userChoice; } catch (e) {} ev = null; return; }
    toast(ios ? 'للتثبيت: دوس زرار المشاركة ثم "إضافة إلى الشاشة الرئيسية"' : 'للتثبيت: افتح قايمة المتصفح (⋮) وإختار "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية"');
  };
  btn.textContent = '📲 تثبيت التطبيق';
  place();
  let t = 0;
  new MutationObserver(() => { if (installed || t) return; t = setTimeout(() => { t = 0; try { place(); } catch (e) {} }, 300); }).observe(document.body, { childList: true, subtree: true });
}

// بعد التثبيت: علامة ✅ ثم الزرار يختفي بحركة
function doneAnim() {
  toast('✅ تم تثبيت التطبيق على الهاتف');
  if (btn) { btn.textContent = '✅ تم التثبيت'; btn.style.background = '#1f6f43'; }
  setTimeout(() => { installed = true; paintBtn(); }, 1800);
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
    e.preventDefault(); ev = e; installed = false; lset(instKey, false); paintBtn(); // المتصفح بيعرض التثبيت = التطبيق اتمسح أو لسه مااتثبتش
    if (!lget(seenKey)) bar('📲 ثبّت Shella Games على موبايلك', 'تثبيت', async () => { try { ev.prompt(); await ev.userChoice; } catch (err) {} ev = null; });
  });
  window.addEventListener('appinstalled', () => { lset(instKey, true); ev = null; const b = document.getElementById('pwa-bar'); if (b) b.remove(); doneAnim(); });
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
