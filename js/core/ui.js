// =============================================
// عناصر الواجهة: Toast, Modal, Avatar (SVG), ألوان
// =============================================

import { Sound, vibrate } from './sound.js';

// الألوان المتاحة للبروفايل
export const AVATAR_COLORS = [
  '#7c5cff', '#ff5c8a', '#4ade80', '#fbbf24', '#38bdf8',
  '#f472b6', '#a78bfa', '#34d399', '#f87171', '#facc15',
  '#22d3ee', '#fb923c'
];

// رسم 24 صورة SVG (بسيطة وأنيقة)
export function generateAvatarSVG(id, bgColor, size = '100%') {
  // قوالب مختلفة
  const hairs = [
    'M30,45 Q50,20 70,45 L70,55 L30,55 Z', // شعر كيرلي
    'M25,50 Q50,15 75,50 L75,60 L25,60 Z', // شعر مدور
    'M20,60 Q50,10 80,60 L80,65 L20,65 Z', // شعر عريض
    'M30,50 Q50,25 70,50 L70,70 L30,70 Z', // شعر طويل
    'M35,45 Q50,30 65,45 L65,55 L35,55 Z', // شعر صغير
  ];
  const eyes = [
    '<circle cx="40" cy="55" r="4" fill="#fff"/><circle cx="60" cy="55" r="4" fill="#fff"/>',
    '<rect x="36" y="52" width="8" height="6" rx="2" fill="#fff"/><rect x="56" y="52" width="8" height="6" rx="2" fill="#fff"/>',
    '<path d="M35,55 Q40,50 45,55" stroke="#fff" stroke-width="2" fill="none"/><path d="M55,55 Q60,50 65,55" stroke="#fff" stroke-width="2" fill="none"/>',
  ];
  const mouths = [
    '<path d="M42,70 Q50,78 58,70" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>',
    '<line x1="42" y1="72" x2="58" y2="72" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
    '<circle cx="50" cy="72" r="4" fill="#fff"/>',
  ];

  // حساب مؤشرات بناءً على id
  const hair = hairs[id % hairs.length];
  const eye = eyes[id % eyes.length];
  const mouth = mouths[id % mouths.length];
  
  // تمييز الصور (لو id >= 12 نضيف قبعة أو نظارة)
  const extra = id >= 12 ? 
    (id % 2 === 0 ? '<rect x="30" y="40" width="40" height="8" rx="4" fill="#fff" opacity="0.3"/>' : '<path d="M25,50 L75,50" stroke="#fff" stroke-width="3"/>')
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">
    <rect width="100" height="100" fill="${bgColor}"/>
    <g>
      ${hair}
      ${eye}
      ${mouth}
      ${extra}
    </g>
  </svg>`;
}

// رسم عنصر صورة اللاعب (أو صورة مرفوعة)
export function renderAvatar(profile, sizeClass = 'avatar-md') {
  const bgColor = profile.color || '#7c5cff';
  const avatarId = profile.avatarId || 0;
  
  if (profile.photo) {
    return `<div class="avatar ${sizeClass}"><img src="${profile.photo}" alt="صورة"></div>`;
  }
  
  const svg = generateAvatarSVG(avatarId, bgColor);
  return `<div class="avatar ${sizeClass}">${svg}</div>`;
}

// إظهار رسالة Toast
export function showToast(msg, type = 'info', duration = 3000) {
  const container = document.getElementById('toasts');
  if (!container) return;
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// إظهار Modal مع انتظار اختيار
export function showModal({ title, message, confirmText = 'موافق', cancelText = 'إلغاء', danger = false }) {
  return new Promise((resolve) => {
    const container = document.getElementById('modals');
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    
    backdrop.innerHTML = `
      <div class="modal">
        <h3>${title}</h3>
        <p>${message}</p>
        <div class="modal-actions">
          ${cancelText ? `<button class="btn btn-secondary" data-act="cancel">${cancelText}</button>` : ''}
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="confirm">${confirmText}</button>
        </div>
      </div>
    `;
    
    function cleanup(result) {
      backdrop.style.opacity = '0';
      setTimeout(() => backdrop.remove(), 200);
      resolve(result);
    }
    
    backdrop.addEventListener('click', (e) => {
      const act = e.target.dataset.act;
      if (act === 'confirm') cleanup(true);
      else if (act === 'cancel') cleanup(false);
      else if (e.target === backdrop) cleanup(false);
    });
    
    container.appendChild(backdrop);
    vibrate(15);
  });
  }
