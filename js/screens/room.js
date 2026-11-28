import { getProfile, getUid } from '../core/session.js';
import { leaveRoom, subscribeRoom, transferLeadershipIfNeeded } from '../core/presence.js';
import { navigate, setBlocker } from '../core/router.js';
import { showToast, showModal, renderAvatar } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';
import { GAMES } from '../games/index.js';
import { initFirebase } from '../firebase-config.js';

let unsubRoom = null;
let currentCode = null;
let roomData = null;

export async function renderRoom(root, params) {
  const code = params.code;
  if (!code) { navigate('home', {}, { replace: true }); return; }
  
  currentCode = code;
  const myUid = getUid();
  const profile = getProfile();
  
  root.innerHTML = `
    <div id="room-content">
      <div class="skeleton" style="height:100px; margin-bottom:16px;"></div>
      <div class="skeleton" style="height:200px; margin-bottom:16px;"></div>
    </div>
  `;
  
  // توحيد مسار الخروج
  const handleExit = async () => {
    const ok = await showModal({
      title: 'تخرج من الغرفة؟',
      message: 'هتسيب الشلة، وتقدر ترجع بالكود في أي وقت.',
      confirmText: 'خروج',
      danger: true
    });
    
    if (ok) {
      if (unsubRoom) { unsubRoom(); unsubRoom = null; }
      if (currentCode && getUid()) {
        try { await leaveRoom(currentCode, getUid()); } catch(e) {}
      }
      currentCode = null;
      roomData = null;
      return true; // بنسمح بالخروج
    }
    return false;
  };

  // بنحط الحاجز لزرار الرجوع بتاع التليفون
  setBlocker(handleExit);
  
  if (unsubRoom) { unsubRoom(); unsubRoom = null; }
  
  unsubRoom = subscribeRoom(code, async (data) => {
    if (!data) {
      showToast('الغرفة اتقفلت', 'info');
      cleanup();
      navigate('home', {}, { replace: true });
      return;
    }
    
    const oldHost = roomData?.meta?.hostUid;
    roomData = data;
    
    if (oldHost && oldHost !== data.meta?.hostUid && data.meta?.hostUid === myUid) {
      showToast('إنت بقيت القائد الجديد!', 'info');
    }
    if (data.meta?.hostUid && !data.players?.[data.meta.hostUid]?.online) {
       await transferLeadershipIfNeeded(code, data.meta.hostUid);
    }
    
    if (!data.players?.[myUid]) {
       const { joinRoom } = await import('../core/presence.js');
       try { await joinRoom(code, profile); } catch(e) { cleanup(); navigate('home'); }
       return;
    }
    
    renderUI(root, data, myUid, handleExit);
  });
}

function renderUI(root, data, myUid, handleExit) {
  const content = root.querySelector('#room-content');
  if (!content) return;

  const players = Object.values(data.players || {}).sort((a,b) => (a.joinedAt||0) - (b.joinedAt||0));
  const hostUid = data.meta?.hostUid;
  const isHost = myUid === hostUid;
  const status = data.meta?.status || 'lobby';

  if (status === 'lobby' || status === 'voting') {
    content.innerHTML = `
      <div class="room-code-box" style="padding: 16px;">
        <div class="room-code-label">كود الغرفة</div>
        <div class="room-code" style="font-size:32px; margin:8px 0;">${currentCode}</div>
        <button class="btn btn-secondary btn-sm" id="btn-copy" style="padding:6px 12px; min-height:36px; font-size:12px; background:rgba(255,255,255,0.2); color:#fff; border:none;">نسخ</button>
      </div>

      <div class="row justify-between mt-md mb-sm">
        <h3 style="font-size:16px;">اللاعبين (${players.length}/7)</h3>
        ${isHost ? `<button class="btn btn-sm btn-secondary" id="btn-add-bot" style="padding:4px 8px; min-height:32px; font-size:12px;">+ كمبيوتر 🤖</button>` : ''}
      </div>

      <div class="players-grid" style="grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));">
        ${players.map(p => `
          <div class="player-card ${p.online ? '' : 'offline'} ${p.isBot ? 'bot' : ''}" style="padding: 8px 4px;">
            ${p.uid === hostUid ? '<div class="leader-badge" style="font-size:10px;">👑</div>' : ''}
            ${renderAvatar(p, 'avatar-sm')}
            <div class="player-name" style="font-size:12px; margin-top:4px;">${escapeHtml(p.name)}</div>
            ${isHost && p.uid !== myUid && !p.isBot ? `<button class="btn-kick" data-uid="${p.uid}" style="position:absolute; top:2px; left:2px; background:red; color:white; border-radius:50%; width:18px; height:18px; font-size:10px; padding:0;">×</button>` : ''}
            ${isHost && p.isBot ? `<button class="btn-kick-bot" data-uid="${p.uid}" style="position:absolute; top:2px; left:2px; background:red; color:white; border-radius:50%; width:18px; height:18px; font-size:10px; padding:0;">×</button>` : ''}
            ${p.score > 0 ? `<div style="font-size:10px; color:var(--warning);">${p.score}ن</div>` : ''}
          </div>
        `).join('')}
      </div>

      <h3 class="section-title mt-lg">اختاروا اللعبة</h3>
      <div class="games-vote-grid" style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        ${GAMES.map(g => {
          const canPlay = players.length >= g.minTotal && players.filter(p=>!p.isBot).length >= g.minHuman && (g.allowBots || !players.some(p=>p.isBot));
          const votes = Object.values(data.meta?.votes || {}).filter(v => v === g.id).length;
          
          return `
            <button class="menu-card vote-card ${!canPlay ? 'disabled' : ''}" data-game="${g.id}" style="padding:12px; min-height:auto; opacity:${canPlay?1:0.5};">
              <div style="font-size:24px;">${g.icon}</div>
              <div style="font-weight:bold; font-size:14px; margin-top:4px;">${g.name}</div>
              <div style="font-size:10px; color:var(--text-muted);">${g.desc}</div>
              <div style="margin-top:8px; font-size:12px; color:var(--primary); font-weight:bold;">
                ${votes > 0 ? `أصوات: ${votes}` : ''}
              </div>
              ${!g.allowBots && players.some(p=>p.isBot) ? '<div style="font-size:10px; color:var(--danger);">شيل الك كمبيوتر الأول</div>' : ''}
              ${!canPlay ? `<div style="font-size:10px; color:var(--danger);">محتاج ${g.minTotal} لاعبين</div>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      ${isHost ? `<button class="btn btn-primary btn-block mt-lg" id="btn-start-game">ابدأ اللعبة</button>` : `<p class="center muted small mt-lg">مستنيين القائد يبدأ...</p>`}

      <button class="btn btn-danger btn-block mt-md" id="btn-leave">🚪 خروج من الغرفة</button>
    `;

    content.querySelector('#btn-copy')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(currentCode); showToast('اتنسخ الكود!', 'success'); Sound.success(); } catch (e) {}
    });

    // زرار الخروج بيعمل نفس اللي زرار الموبايل بيعمله (بينادي handleExit)
    content.querySelector('#btn-leave')?.addEventListener('click', async () => {
      const ok = await handleExit();
      if (ok) navigate('home', {}, { replace: true });
    });

    if (isHost) {
      content.querySelector('#btn-add-bot')?.addEventListener('click', () => addBot(currentCode, data.players));
      content.querySelector('#btn-start-game')?.addEventListener('click', () => startGame(currentCode, data, myUid));
      
      content.querySelectorAll('.btn-kick').forEach(btn => {
        btn.addEventListener('click', () => kickPlayer(currentCode, btn.dataset.uid));
      });
      content.querySelectorAll('.btn-kick-bot').forEach(btn => {
        btn.addEventListener('click', () => kickPlayer(currentCode, btn.dataset.uid));
      });
    }

    content.querySelectorAll('.vote-card').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('disabled')) {
          showToast('اللعبة دي مش متاحة حالياً', 'error');
          return;
        }
        voteForGame(currentCode, myUid, btn.dataset.game);
      });
    });
  }

  if (status === 'countdown') {
    content.innerHTML = `
      <div class="center" style="padding-top: 50px;">
        <h2 style="font-size: 24px; color: var(--primary); margin-bottom: 20px;">اللعبة هتبدأ...</h2>
        <div style="font-size: 100px; font-weight: 900; color: #fff; text-shadow: 0 0 20px var(--primary);">
          ${data.meta.countdown || 5}
        </div>
        <p class="muted mt-md">استعدوا!</p>
      </div>
    `;
  }
}

async function voteForGame(code, uid, gameId) {
  const { rtdb } = await initFirebase();
  const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  try {
    await update(ref(rtdb, `rooms/${code}/meta/votes`), { [uid]: gameId });
    Sound.click();
  } catch (e) { console.error(e); }
}

async function startGame(code, data, myUid) {
  if (myUid !== data.meta.hostUid) return;
  
  const votes = Object.values(data.meta.votes || {});
  const voteCounts = {};
  votes.forEach(v => voteCounts[v] = (voteCounts[v] || 0) + 1);
  
  let winnerId = null;
  let maxVotes = 0;
  
  for (const [id, count] of Object.entries(voteCounts)) {
    if (count > maxVotes) { maxVotes = count; winnerId = id; }
  }
  
  if (!winnerId) { winnerId = GAMES[Math.floor(Math.random() * GAMES.length)].id; }
  
  const { rtdb } = await initFirebase();
  const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  
  try {
    await update(ref(rtdb, `rooms/${code}/meta`), {
      status: 'countdown', currentGameId: winnerId, countdown: 5, gameStartedAt: Date.now()
    });
    
    let count = 5;
    const interval = setInterval(async () => {
      count--;
      if (count > 0) {
        update(ref(rtdb, `rooms/${code}/meta`), { countdown: count });
      } else {
        clearInterval(interval);
        update(ref(rtdb, `rooms/${code}/meta`), { status: 'playing' });
      }
    }, 1000);
  } catch (e) { console.error(e); }
}

async function addBot(code, currentPlayers) {
  if (Object.keys(currentPlayers).length >= 7) { showToast('الغرفة مليانة', 'error'); return; }
  const { rtdb } = await initFirebase();
  const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  
  const botId = 'bot_' + Math.random().toString(36).substring(7);
  const botNames = ['روبو', 'شيكو', 'نينجا', 'تيكي', 'ذكي', 'سريع'];
  const botName = botNames[Math.floor(Math.random() * botNames.length)] + Math.floor(Math.random()*10);
  
  await set(ref(rtdb, `rooms/${code}/players/${botId}`), {
    uid: botId, name: botName, avatarId: 0, color: '#555', isBot: true, joinedAt: Date.now(), online: true, score: 0
  });
}

async function kickPlayer(code, uid) {
  const { rtdb } = await initFirebase();
  const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  await remove(ref(rtdb, `rooms/${code}/players/${uid}`));
}

function cleanup() {
  if (unsubRoom) { unsubRoom(); unsubRoom = null; }
  currentCode = null;
  roomData = null;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
                                                                   }
