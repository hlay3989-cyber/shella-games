// =============================================
// الراوتر الأساسي (History API)
// بيدير الشاشات من غير ما يخرج من الموقع
// =============================================

import { Sound } from './sound.js';

const routes = new Map();
let currentScreen = null;
let currentParams = {};
let blocker = null; // دالة بتتسأل قبل الخروج من الشاشة الحالية

export function registerRoute(name, handler) {
  routes.set(name, handler);
}

// تحديد "حاجز" قبل الخروج (زي "هل تخرج من الغرفة؟")
export function setBlocker(fn) {
  blocker = fn;
}

// التنقل لشاشة
export async function navigate(name, params = {}, { replace = false } = {}) {
  // لو في حاجز، اسأله الأول
  if (blocker && currentScreen && !replace) {
    const allowed = await blocker();
    if (!allowed) {
      // المستخدم رفض الخروج، رجّع الـ history لحالته
      if (window.history.state) {
        window.history.forward();
      }
      return false;
    }
  }
  
  const handler = routes.get(name);
  if (!handler) {
    console.warn('Route not found:', name);
    return false;
  }
  
  const url = buildUrl(name, params);
  
  if (replace) {
    window.history.replaceState({ name, params }, '', url);
  } else {
    window.history.pushState({ name, params }, '', url);
  }
  
  currentScreen = name;
  currentParams = params;
  blocker = null; // الحاجز بيتصفّر
  
  await renderScreen(name, params);
  return true;
}

function buildUrl(name, params) {
  const base = window.location.pathname;
  if (name === 'home') return base + '#/';
  if (name === 'profile') return base + '#/profile';
  if (name === 'howto') return base + '#/howto';
  if (name === 'room' && params.code) return base + `#/room/${params.code}`;
  return base + '#/' + name;
}

// تحويل الـ URL لشاشة وباراميترز
function parseUrl() {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash || hash === '/') return { name: 'home', params: {} };
  
  const parts = hash.split('/').filter(Boolean);
  if (parts[0] === 'profile') return { name: 'profile', params: {} };
  if (parts[0] === 'howto') return { name: 'howto', params: {} };
  if (parts[0] === 'room' && parts[1]) return { name: 'room', params: { code: parts[1] } };
  return { name: 'home', params: {} };
}

async function renderScreen(name, params) {
  const handler = routes.get(name);
  if (!handler) return;
  
  const screenEl = document.getElementById('screen');
  if (!screenEl) return;
  
  screenEl.innerHTML = ''; // مسح القديم
  Sound.click();
  
  try {
    await handler(screenEl, params);
  } catch (e) {
    console.error('Screen render error:', e);
    screenEl.innerHTML = `<div class="error-box">حصل خطأ في تحميل الشاشة. جرّب تحدّث الصفحة.</div>`;
  }
}

// تهيئة الراوتر أول مرة
export async function initRouter() {
  window.addEventListener('popstate', async (e) => {
    const state = e.state;
    
    // لو في blocker (يعني إحنا في غرفة أو لعبة) والمستخدم داس رجوع
    if (blocker) {
      const allowed = await blocker();
      if (!allowed) {
        // رجّع الحالة زي ما كانت
        window.history.pushState(
          { name: currentScreen, params: currentParams },
          '',
          window.location.href
        );
        return;
      }
    }
    
    // اقرأ الشاشة الجديدة من الـ URL
    const parsed = state || parseUrl();
    const targetScreen = parsed.name;
    const targetParams = parsed.params || {};
    
    currentScreen = targetScreen;
    currentParams = targetParams;
    blocker = null;
    
    const handler = routes.get(targetScreen);
    if (handler) {
      await renderScreen(targetScreen, targetParams);
    } else {
      // fallback للرئيسية
      await renderScreen('home', {});
    }
  });
  
  // اقرأ الشاشة الأولية من الـ URL
  const parsed = parseUrl();
  currentScreen = parsed.name;
  currentParams = parsed.params;
  
  const screenEl = document.getElementById('screen');
  if (screenEl) screenEl.innerHTML = '';
  
  const handler = routes.get(parsed.name);
  if (handler) {
    window.history.replaceState({ name: parsed.name, params: parsed.params }, '', window.location.href);
    await renderScreen(parsed.name, parsed.params);
  } else {
    await renderScreen('home', {});
  }
}

// إجبار المستخدم إنه يفضل في الغرفة (بيمنع الخروج للرئيسية)
export function getCurrentScreen() { return currentScreen; }
