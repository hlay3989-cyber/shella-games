import { Sound } from './sound.js';

const routes = new Map();
let currentScreen = null;
let currentParams = {};
let currentCleanup = null; // دالة التنظيف اللي هتشتغل لما نسيب الشاشة
let currentBackGuard = null; // دالة بتسأل المستخدم قبل ما زرار الرجوع يخرجه (true = اخرج، false = خليك)
let guardBusy = false;
let guardExtra = 0;
let guardDismiss = null;   // بتقفل نافذة السؤال لو دوست رجوع وهي مفتوحة
export function isGuardBusy() { return guardBusy; }
export function setGuardDismiss(fn) { guardDismiss = fn; }
// ===== نوافذ فوق الشاشة (صورة مكبّرة، قوائم): زرار الرجوع يقفلها بدل ما يخرّجك =====
const overlays = [];
let skipPops = 0;
export function pushOverlay(closeFn) {
  overlays.push(closeFn);
  window.history.pushState({ name: currentScreen, params: currentParams, ov: 1 }, '', window.location.href);
  return () => { // بتتنده لما النافذة تتقفل بإيدك
    const i = overlays.indexOf(closeFn); if (i < 0) return;
    overlays.splice(i, 1);
    if (window.history.state && window.history.state.ov) { skipPops++; window.history.back(); }   // لو الشاشة اتغيرت خلاص مفيش حاجة نرجعها
  };
}

export function registerRoute(name, handler) {
  routes.set(name, handler);
}

// بنسجل دالة التنظيف هنا عشان تشتغل مع زرار الشاشة وزرار التليفون
export function setCleanup(fn) {
  currentCleanup = fn;
}

// بنسجل سؤال التأكيد اللي يظهر لما المستخدم يدوس زرار الرجوع بتاع التليفون
export function setBackGuard(fn) {
  currentBackGuard = fn;
}

export async function navigate(name, params = {}, { replace = false } = {}) {
  const handler = routes.get(name);
  if (!handler) return false;
  
  // 1. لو في دالة تنظيف (زي الخروج من الغرفة)، بننفذها الأول
  if (currentCleanup) {
    try { await currentCleanup(); } catch (e) { console.warn("Cleanup error:", e); }
    currentCleanup = null;
  }
  currentBackGuard = null;
  overlays.length = 0;

  const url = buildUrl(name, params);
  
  if (replace) {
    window.history.replaceState({ name, params }, '', url);
  } else {
    window.history.pushState({ name, params }, '', url);
  }
  
  currentScreen = name;
  currentParams = params;
  
  await renderScreen(name, params);
  return true;
}

function buildUrl(name, params) {
  const base = window.location.pathname;
  if (name === 'home') return base + '#/';
  if (name === 'profile') return base + '#/profile';
  if (name === 'account') return base + '#/account';
  if (name === 'howto') return base + '#/howto';
  if (name === 'room' && params.code) return base + `#/room/${params.code}`;
  return base + '#/' + name;
}

function parseUrl() {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash || hash === '/') return { name: 'home', params: {} };
  const parts = hash.split('/').filter(Boolean);
  if (parts[0] === 'profile') return { name: 'profile', params: {} };
  if (parts[0] === 'account') return { name: 'account', params: {} };
  if (parts[0] === 'howto') return { name: 'howto', params: {} };
  if (parts[0] === 'room' && parts[1]) return { name: 'room', params: { code: parts[1] } };
  if (routes.has(parts[0])) return { name: parts[0], params: {} };
  return { name: 'home', params: {} };
}

async function renderScreen(name, params) {
  const handler = routes.get(name);
  if (!handler) return;
  const screenEl = document.getElementById('screen');
  if (!screenEl) return;
  screenEl.innerHTML = ''; 
  Sound.click();
  try { window.dispatchEvent(new CustomEvent('shella:route', { detail: { name, params } })); } catch (e) {}
  try { await handler(screenEl, params); } catch (e) { console.error(e); }
}

export async function initRouter() {
  // لما تدوس زرار الرجوع بتاع التليفون
  window.addEventListener('popstate', async (e) => {
    if (skipPops > 0) { skipPops--; return; }
    if (overlays.length) { const c = overlays.pop(); try { c(); } catch (err) {} return; }
    // 0. لو الشاشة محتاجة تأكيد (زي الغرفة)، نسأل الأول
    if (currentBackGuard) {
      // بنرجّع الشاشة الحالية في الـ history عشان المستخدم ميطلعش بره الموقع
      const restore = () => {
        window.history.pushState({ name: currentScreen, params: currentParams }, '', buildUrl(currentScreen, currentParams));
      };
      if (guardBusy) { restore(); guardExtra++; try { if (guardDismiss) guardDismiss(); } catch (err) {} return; }
      restore();   // نرجّع الصفحة في الـ history فوراً (قبل السؤال)، عشان رجوع تاني وسؤال الخروج مفتوح ميطلّعش بره الموقع
      guardExtra = 0;
      guardBusy = true;
      let allow = true;
      try { allow = await currentBackGuard(); } catch (err) { allow = true; }
      guardBusy = false;
      if (!allow) return;
      skipPops++; window.history.go(-(1 + guardExtra)); guardExtra = 0;   // وافق يخرج: نشيل اللي رجّعناه
      currentBackGuard = null;
    }

    // 1. بننفذ التنظيف الأول (لو كنا في غرفة، هنخرج منها)
    if (currentCleanup) {
      try { await currentCleanup(); } catch (e) { console.warn("Cleanup error:", e); }
      currentCleanup = null;
    }

    const parsed = e.state || parseUrl();
    currentScreen = parsed.name;
    currentParams = parsed.params || {};
    
    const handler = routes.get(currentScreen);
    if (handler) {
      await renderScreen(currentScreen, currentParams);
    } else {
      await renderScreen('home', {});
    }
  });
  
  const parsed = parseUrl();
  currentScreen = parsed.name;
  currentParams = parsed.params;
  
  window.history.replaceState({ name: parsed.name, params: parsed.params }, '', window.location.href);
  await renderScreen(parsed.name, parsed.params);
}

export function getCurrentScreen() { return currentScreen; }
