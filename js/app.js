import './pwa.js';
import { login, onProfileChange } from './core/session.js';
import { passGate } from './core/gate.js';
import { healProfile } from './core/heal.js';
import { initRouter, registerRoute } from './core/router.js';
import { renderAvatar } from './core/ui.js';
import { Sound } from './core/sound.js';

import { renderHome } from './screens/home.js';
import { renderProfile } from './screens/profile.js';
import { renderAccount } from './screens/account.js';
import { renderRoom } from './screens/room.js';
import { renderHowto } from './screens/howto.js';
import { renderGames } from './screens/games.js';
import { renderFriends } from './screens/friends.js';
import { renderDm } from './screens/dm.js';
import { initNav } from './core/nav.js';
import { initTheme } from './core/theme.js';
import { renderSettings } from './screens/settings.js';
import { renderAchievements } from './screens/achievements.js';

function initSound() {
  const btn = document.getElementById('sound-toggle');
  if (!btn) return;
  const update = () => {
    btn.textContent = Sound.isMuted() ? '🔇' : '🔊';
    btn.classList.toggle('muted', Sound.isMuted());
  };
  update();
  window.addEventListener('shella:sound', update);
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
  initHeaderLogo();
  try { await login(); } catch (e) { console.warn('Firebase مشكلة:', e); }
  await passGate();   // بوابة كلمة السر: من غيرها الموقع مش بيفتح
  healProfile();
  initNav();
  
  registerRoute('home', renderHome);
  registerRoute('profile', renderProfile);
  registerRoute('account', renderAccount);
  registerRoute('room', renderRoom);
  registerRoute('howto', renderHowto);
  registerRoute('games', renderGames);
  registerRoute('settings', renderSettings);
  registerRoute('friends', renderFriends);
  registerRoute('dm', renderDm);
  registerRoute('achievements', renderAchievements);

  const loadingEl = document.getElementById('app-loading');
  const appEl = document.getElementById('app');
  if (loadingEl) loadingEl.style.display = 'none';
  if (appEl) appEl.removeAttribute('hidden');
  
  try {
    await initRouter();
  } catch (e) {
    alert("المشكلة في ملف: " + e.message);
    document.getElementById('screen').innerHTML = `<div style="color:red; padding:20px;">خطأ في استدعاء ملف: ${e.message}</div>`;
  }
}

// بنشغل التطبيق
main().catch(err => {
  document.getElementById('app-loading').innerHTML = `<div style="color:red; padding:20px;">
    <h2>خطأ في تحميل ملفات الموقع</h2>
    <p>${err.message}</p>
  </div>`;
});
