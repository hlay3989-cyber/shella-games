// =============================================
// شاشة الغرفة (اللوبي)
// =============================================

import { getProfile, getUid } from '../core/session.js';
import { leaveRoom, subscribeRoom, transferLeadershipIfNeeded } from '../core/presence.js';
import { navigate, setBlocker } from '../core/router.js';
import { showToast, showModal, renderAvatar } from '../core/ui.js';
import { Sound } from '../core/sound.js';

let unsubRoom = null;
let currentCode = null;
let roomData = null;
let heartbeatInterval = null;

export async function renderRoom(root, params) {
  const code = params.code;
  if (!code) { navigate('home', {}, { replace: true }); return; }
  
  currentCode = code;
  const myUid = getUid();
  const profile = getProfile();
  
  root.innerHTML = `
    <div class="room-code-box">
      <div class="room-code-label">كود الغرفة — ابعت لأصحابك</div>
      <div class="room-code" id="room-code-display">${code}</div>
      <button class="btn btn-secondary" id="btn-copy" style="background:rgba(255,255,255,0.2);color:#fff;border-color:rgba(255,255,255,0.3)">📋 نسخ الكود</button>
    </div>
    
    <div class="card mt-lg">
      <div class="row justify-between" style="margin-bottom:12px">
        <h2 class="section-title" style="margin:0">اللاعبين <span id="player-count" class="muted small">0/7</span></h2>
      </div>
      <div class="players-grid" id="players-grid">
        <div class="skeleton" style="height:120px"></div>
        <div class="skeleton" style="height:120px"></div>
      </div>
    </div>
    
    <div class="card mt-md">
      <div class="muted small center">لما الشلة تجهز، صاحب الغرفة هيبدأ اللعبة</div>
    </div>
    
    <button class="btn btn-danger btn-block mt-lg" id="btn-leave">🚪 خروج من الغرفة</button>
  `;
  
  // نسخ الكود
  root.querySelector('#btn-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      showToast('اتنسخ الكود!', 'success');
      Sound.success();
    } catch (e) {
      showToast('انسخه بإيدك: ' + code, 'info');
    }
  });
  
  // خروج من الغرفة
  root.querySelector('#btn-leave').addEventListener('click', async () => {
    const ok = await showModal({
      title: 'تخرج من الغرفة؟',
      message: 'هتسيب الشلة، وتقدر ترجع بالكود في أي وقت.',
      confirmText: 'خروج',
      danger: true
    });
    if (ok) await doLeave();
  });
  
  // الحاجز (زرار الرجوع)
  setBlocker(async () => {
    return await showModal({
      title: 'تخرج من الغرفة؟',
      message: 'هتسيب الشلة، وتقدر ترجع بالكود في أي وقت.',
      confirmText: 'خروج',
      danger: true
    });
  });
  
  // تحميل البيانات والاشتراك
  if (unsubRoom) { unsubRoom(); unsubRoom = null; }
  
  unsubRoom = subscribeRoom(code, async (data) => {
    if (!data) {
      // الغرفة اتشالت
      showToast('الغرفة اتقفلت', 'info');
      cleanup();
      navigate('home', {}, { replace: true });
      return;
    }
    
    roomData = data;
    
    // تحقق من نقل القيادة
    const oldHost = data.meta?.hostUid;
    if (oldHost && !data.players?.[oldHost]?.online) {
      const newHost = await transferLeadershipIfNeeded(code, oldHost);
      if (newHost && newHost !== oldHost) {
        const newHostName = data.players?.[newHost]?.name || 'لاعب';
        showToast(`القائد الجديد: ${newHostName}`, 'info');
      }
    }
    
    // تأكد إن اللاعب نفسه لسه موجود (لو حد طرده أو حصل Refresh)
    if (!data.players?.[myUid]) {
      try {
        const { joinRoom } = await import('../core/presence.js');
        await joinRoom(code, profile);
      } catch (e) {
        showToast('اتطردت من الغرفة', 'error');
        cleanup();
        navigate('home', {}, { replace: true });
      }
      return;
    }
    
    renderPlayers(root, data, myUid);
  });
}

function renderPlayers(root, data, myUid) {
  const grid = root.querySelector('#players-grid');
  const countEl = root.querySelector('#player-count');
  if (!grid) return;
  
  const players = Object.values(data.players || {}).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  const hostUid = data.meta?.hostUid;
  
  countEl.textContent = `${players.length}/7`;
  grid.innerHTML = '';
  
  players.forEach(p => {
    const div = document.createElement('div');
    div.className = 'player-card';
    if (!p.online) div.classList.add('offline');
    if (p.uid === hostUid) div.classList.add('leader');
    if (p.uid === myUid) div.style.borderColor = 'var(--accent)';
    
    div.innerHTML = `
      <div class="player-status"></div>
      ${p.uid === hostUid ? '<div class="leader-badge" title="قائد الغرفة">👑</div>' : ''}
      ${renderAvatar(p, 'avatar-md')}
      <div class="player-name">${escapeHtml(p.name)}</div>
    `;
    grid.appendChild(div);
  });
}

async function doLeave() {
  const uid = getUid();
  const code = currentCode;
  cleanup();
  if (code && uid) await leaveRoom(code, uid);
  navigate('home', {}, { replace: true });
}

function cleanup() {
  if (unsubRoom) { unsubRoom(); unsubRoom = null; }
  currentCode = null;
  roomData = null;
  if (heartbeatInterval) { clearInterval(heartbeatInterval); heartbeatInterval = null; }
}

// تنظيف عند الخروج
export function cleanupRoom() { cleanup(); }

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
               }
