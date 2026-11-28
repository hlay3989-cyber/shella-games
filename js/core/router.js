import { Sound } from './sound.js';

const routes = new Map();
let currentScreen = null;
let currentParams = {};
let blocker = null; 

export function registerRoute(name, handler) {
  routes.set(name, handler);
}

export function setBlocker(fn) {
  blocker = fn;
}

export async function navigate(name, params = {}, { replace = false } = {}) {
  if (blocker && currentScreen && !replace) {
    const allowed = await blocker();
    if (!allowed) {
      return false; // المستخدم رفض الخروج، بنوقف هنا ومش بنعمل أي لخبطة في التاريخ
    }
  }
  
  const handler = routes.get(name);
  if (!handler) return false;
  
  const url = buildUrl(name, params);
  
  if (replace) {
    window.history.replaceState({ name, params }, '', url);
  } else {
    window.history.pushState({ name, params }, '', url);
  }
  
  currentScreen = name;
  currentParams = params;
  blocker = null; 
  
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
  return { name: 'home', params: {} };
}

async function renderScreen(name, params) {
  const handler = routes.get(name);
  if (!handler) return;
  const screenEl = document.getElementById('screen');
  if (!screenEl) return;
  screenEl.innerHTML = ''; 
  Sound.click();
  try { await handler(screenEl, params); } catch (e) { console.error(e); }
}

export async function initRouter() {
  window.addEventListener('popstate', async (e) => {
    const state = e.state;
    
    if (blocker) {
      const allowed = await blocker();
      if (!allowed) {
        window.history.pushState(
          { name: currentScreen, params: currentParams },
          '',
          window.location.href
        );
        return;
      }
    }
    
    const parsed = state || parseUrl();
    currentScreen = parsed.name;
    currentParams = parsed.params || {};
    blocker = null;
    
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
