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
  let saved = 'dark';
  try {
    saved = localStorage.getItem('shella_theme') || 'dark';
  } catch (e) { console.warn('localStorage blocked'); }
  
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
    console.log('1. بدء التشغيل');
    initTheme();
    initSound();
    console.log('2. الثيم والصوت شغالين');
    
    console.log('3. جاري تسجيل الدخول...');
    await login();
    console.log('4. تم تسجيل الدخول (أو انتهت المهلة)');
    
    initProfileButton();
    
    registerRoute('home', renderHome);
    registerRoute('profile', renderProfile);
    registerRoute('room', renderRoom);
    registerRoute('howto', renderHowto);
    console.log('5. تم تسجيل الشاشات');
    
    // إظهار التطبيق فوراً قبل تشغيل الراوتر عشان نضمن إنه يفتح
    document.getElementById('app-loading').hidden = true;
    document.getElementById('app').hidden = false;
    
    await initRouter();
    console.log('6. الراوتر اشتغل');
    
    console.log('7. الموقع اشتغل بنجاح');
  } catch (e) {
    console.error('Boot error:', e);
    const loading = document.getElementById('app-loading');
    if (loading) {
      loading.hidden = false;
      loading.innerHTML = `<div style="color:#ef4444; padding:20px; text-align:center; font-family:sans-serif; direction:rtl;">
        <h2 style="margin-bottom:10px;">خطأ في البداية</h2>
        <p style="background:#2a1a1a; padding:10px; border-radius:8px; word-break:break-word;">${e.message || 'خطأ غير معروف'}</p>
      </div>`;
    }
  }
}

main();
