// =============================================
// نقطة البداية للتطبيق
// =============================================

import { login, onProfileChange } from './core/session.js';
import { initRouter, registerRoute } from './core/router.js';
import { renderAvatar } from './core/ui.js';
import { Sound } from './core/sound.js';

import { renderHome } from './screens/home.js';
import { renderProfile } from './screens/profile.js';
import { renderRoom } from './screens/room.js';
import { renderHowto } from './screens/howto.js';

// الثيم
function initTheme() {
  const saved = localStorage.getItem('shella_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  btn.textContent = saved === 'dark' ? '🌙' : '☀️';
  
  btn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('shella_theme', next);
    btn.textContent = next === 'dark' ? '🌙' : '☀️';
    Sound.click();
  });
}

// الصوت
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

// زرار البروفايل في الهيدر
function initProfileButton() {
  const btn = document.getElementById('profile-btn');
  if (!btn) return;
  
  onProfileChange((profile) => {
    if (!profile || !profile.name) {
      btn.innerHTML = '؟';
      return;
    }
    btn.innerHTML = renderAvatar(profile, 'avatar-sm');
    btn.style.padding = '0';
    btn.style.overflow = 'hidden';
  });
  
  btn.addEventListener('click', async () => {
    const { navigate } = await import('./core/router.js');
    navigate('profile');
  });
}

// التشغيل الرئيسي
async function main() {
  try {
    // 1. الثيم والصوت (شغالين قبل أي حاجة)
    initTheme();
    initSound();
    
    // 2. تسجيل الدخول
    await login();
    
    // 3. زرار البروفايل
    initProfileButton();
    
    // 4. تسجيل الشاشات
    registerRoute('home', renderHome);
    registerRoute('profile', renderProfile);
    registerRoute('room', renderRoom);
    registerRoute('howto', renderHowto);
    
    // 5. تهيئة الراوتر
    await initRouter();
    
    // 6. إظهار التطبيق
    document.getElementById('app-loading').hidden = true;
    document.getElementById('app').hidden = false;
  } catch (e) {
    console.error('Boot error:', e);
    document.getElementById('app-loading').innerHTML = `
      <div class="error-box" style="max-width:320px">
        حصل خطأ في التحميل. اتأكد من النت وحدّث الصفحة.
      </div>
    `;
  }
}

main();
