import { login, onProfileChange } from './core/session.js';
import { initRouter, registerRoute } from './core/router.js';
import { renderAvatar } from './core/ui.js';
import { Sound } from './core/sound.js';

import { renderHome } from './screens/home.js';
import { renderProfile } from './screens/profile.js';
import { renderAccount } from './screens/account.js';
import { renderRoom } from './screens/room.js';
import { renderHowto } from './screens/howto.js';

function initTheme() {
  let saved = 'dark';
  try { saved = localStorage.getItem('shella_theme') || 'dark'; } catch (e) {}
  document.documentElement.setAttribute('data-theme', saved);
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  btn.textContent = saved === 'dark' ? '🌙' : '☀️';
  btn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('shella_theme', next); } catch (e) {}
    btn.textContent = next === 'dark' ? '🌙' : '☀️';
    Sound.click();
  });
}

function initSound() {
  const btn = document.getElementById('sound-toggle');
  if (!btn) return;
  const update = () => {
    btn.textContent = Sound.isMuted() ? '🔇' : '🔊';
    btn.classList.toggle('muted', Sound.isMuted());
  };
  update();
  btn.addEventListener('click', () => {
    Sound.toggleMute();
    update();
    if (!Sound.isMuted()) Sound.click();
  });
}

function initProfileButton() {
  const btn = document.getElementById('profile-btn');
  if (!btn) return;
  onProfileChange((profile) => {
    if (!profile || !profile.name) { btn.innerHTML = '؟'; return; }
    btn.innerHTML = renderAvatar(profile, 'avatar-sm');
    btn.style.padding = '0';
    btn.style.overflow = 'hidden';
  });
  btn.addEventListener('click', async () => {
    const { navigate } = await import('./core/router.js');
    navigate('account');
  });
}

function initHeaderLogo() {
  const logo = document.querySelector('.header-brand');
  if (!logo) return;
  logo.style.cursor = 'pointer';
  logo.addEventListener('click', async () => {
    const { navigate } = await import('./core/router.js');
    navigate('home');
  });
}

async function main() {
  initTheme();
  initSound();
  initProfileButton();
  initHeaderLogo();
  
  registerRoute('home', renderHome);
  registerRoute('profile', renderProfile);
  registerRoute('account', renderAccount);
  registerRoute('room', renderRoom);
  registerRoute('howto', renderHowto);

  const loadingEl = document.getElementById('app-loading');
  const appEl = document.getElementById('app');
  if (loadingEl) loadingEl.style.display = 'none';
  if (appEl) appEl.removeAttribute('hidden');
  
  // 1. بنشغل تسجيل الدخول في الخلفية (من غير ما نستناه)
  login().then(() => {
    console.log('Firebase اتصل بنجاح');
  }).catch(e => { console.warn('Firebase مشكلة:', e); });

  // 2. بنفتح الشاشة فوراً
  await initRouter();
}

main();
