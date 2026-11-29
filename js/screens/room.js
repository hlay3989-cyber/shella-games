import { getProfile, getUid } from '../core/session.js';
import { joinRoom, leaveRoom, subscribeRoom, transferLeadershipIfNeeded, isOnline, initServerClock, serverNow } from '../core/presence.js';
import { navigate, setCleanup, setBackGuard } from '../core/router.js';
import { showToast, showModal, renderAvatar } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';
import { GAMES } from '../games/index.js';
import { initFirebase } from '../firebase-config.js';
import { initChat, cleanupChat } from '../core/chat.js';
import { bankRoomPoints } from '../core/scoring.js';

import { createFibbage } from '../games/fibbage.js';
import { createKiller } from '../games/killer.js';
import { createPrice } from '../games/price.js';

let unsubRoom = null;
let currentCode = null;
let roomData = null;
let activeGameObj = null;
let countdownTimer = null; // عشان نقفل العداد لو خرجنا
let hostWatch = null; // مراقب دوري بيتأكد إن فيه قائد موجود
let starting = false; // عشان ضغطتين على ابدأ ميبدوش مرتين
let hostOfflineSince = null; // من امتى القائد أوفلاين (عشان نديله مهلة قبل ما ننقل القيادة)
const offlineSince = new Map(); // من امتى كل لاعب أوفلاين
let gamePlayers = null;       // لاعبين اللعبة الشغالة (نفس الأوبجكت اللي اللعبة ماسكاه، وبنحدّثه لحظياً)
let activeGameIsHost = false; // اللعبة الشغالة اتبنت وأنا قائد ولا لأ
let stopNotified = false;     // عشان رسالة إيقاف اللعبة تظهر مرة واحدة
let stopping = false;

export async function renderRoom(root, params) {
  const code = params.code;
  if (!code) { navigate('home', {}, { replace: true }); return; }
  
  currentCode = code;
  hostOfflineSince = null;
  offlineSince.clear();
  gamePlayers = null; activeGameIsHost = false; stopNotified = false;
  const myUid = getUid();
  const profile = getProfile();
  
  root.innerHTML = `
    <div id="room-content">
      <div class="skeleton" style="height:100px; margin-bottom:16px;"></div>
      <div class="skeleton" style="height:200px; margin-bottom:16px;"></div>
    </div>
  `;

  // نتأكد إننا داخلين الغرفة ومتصلين (مهم جداً لما الصفحة تتعمل لها رفريش)
  try {
    if (!profile || !profile.name) { currentCode = null; navigate('profile', {}, { replace: true }); return; }
    await joinRoom(code, profile);
  } catch (e) {
    if (e.message === 'ROOM_NOT_FOUND') showToast('الغرفة مش موجودة', 'error');
    else if (e.message === 'ROOM_FULL') showToast('الغرفة مليانة', 'error');
    else showToast(e.message || 'مقدرناش ندخل الغرفة', 'error');
    currentCode = null;
    navigate('home', {}, { replace: true });
    return;
  }

  await initServerClock(); // ساعة السيرفر عشان العد التنازلي يبقى واحد عند الكل
  initChat(code);

  setCleanup(async () => {
    // كل خطوة لوحدها في try عشان لو واحدة باظت الباقي يكمل (وأهمه الخروج من الغرفة)
    try { if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; } } catch (e) {}
    try { if (hostWatch) { clearInterval(hostWatch); hostWatch = null; } } catch (e) {}
    try { if (unsubRoom) { unsubRoom(); unsubRoom = null; } } catch (e) { unsubRoom = null; }
    try { if (activeGameObj) { activeGameObj.cleanup(); activeGameObj = null; } } catch (e) { activeGameObj = null; }
    try { cleanupChat(); } catch (e) {}
    // نقاط اللعبة اللي لعبناها لحد لحظة الخروج بتتضاف لحسابنا (من غير ما نستنى عشان الخروج ميتأخرش)
    try { bankRoomPoints(code, getUid(), roomData?.players, { force: true }); } catch (e) {}
    try { await leaveRoom(code, getUid()); } catch (e) {}
    offlineSince.clear();
    gamePlayers = null;
    currentCode = null;
    roomData = null;
  });
  
  // زرار الرجوع بتاع التليفون: يسأل قبل ما يخرجنا من الغرفة أو اللعبة
  setBackGuard(() => confirmLeave());

  if (unsubRoom) { unsubRoom(); unsubRoom = null; }
  
  // subscribeRoom دالة async بترجّع Promise، فبنلفّها عشان تبقى دالة إلغاء عادية
  const subPromise = subscribeRoom(code, async (data) => {
    // لو خرجنا من الغرفة دي خلاص، نتجاهل أي تحديث متأخر
    if (currentCode !== code) return;
    if (!data) {
      showToast('الغرفة اتقفلت', 'info');
      navigate('home', {}, { replace: true });
      return;
    }
    
    // بنحسب حالة اتصال كل لاعب (متصل / أوفلاين)
    for (const p of Object.values(data.players || {})) { p.online = isOnline(p); }
    
    const oldHost = roomData?.meta?.hostUid;
    roomData = data;
    
    if (oldHost && oldHost !== data.meta?.hostUid && data.meta?.hostUid === myUid) {
      showToast('إنت بقيت القائد الجديد!', 'info');
    }
    checkHost(code, data);
    
    if (!data.players?.[myUid]) {
       // لو القائد طردنا، نخرج ومنرجعش تاني
       if (data.kicked?.[myUid]) {
         showToast('القائد طردك من الغرفة', 'info');
         navigate('home', {}, { replace: true });
         return;
       }
       try { await joinRoom(code, profile); } catch(e) { navigate('home'); }
       return;
    }
    
    renderUI(root, data, myUid);
  });
  unsubRoom = () => {
    subPromise.then(fn => { if (typeof fn === 'function') fn(); }).catch(() => {});
  };

  // كل 3 ثواني: نتأكد إن القائد موجود، ونتابع اللاعبين الأوفلاين (شبكة أمان)
  if (hostWatch) clearInterval(hostWatch);
  hostWatch = setInterval(() => {
    const d = roomData;
    if (!d || currentCode !== code) return;
    checkHost(code, d);
    trackOffline(code, d, myUid);
    checkGameViability(code, d, myUid);
  }, 3000);
}

// بيحوّل الحالة من countdown لـ playing مرة واحدة بس (حتى لو أكتر من واحد حاول)
async function requestPlay(code) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, runTransaction } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await runTransaction(ref(rtdb, `rooms/${code}/meta/status`), (cur) => (cur === 'countdown' ? 'playing' : undefined));
  } catch (e) { console.warn('تحويل اللعبة لشغالة فشل:', e); }
}

// نهاية اللعبة: بتتنفذ مرة واحدة بس حتى لو كذا لاعب نادوا عليها في نفس اللحظة
async function endGame(code) {
  if (!code) return;
  try {
    const { rtdb } = await initFirebase();
    const { ref, runTransaction, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    const result = await runTransaction(ref(rtdb, `rooms/${code}/meta/status`), (cur) => (cur === 'playing' ? 'lobby' : undefined));
    // اللي نجح في التحويل بس هو اللي بينضف بيانات اللعبة
    if (result.committed) {
      try { await remove(ref(rtdb, `rooms/${code}/gameState`)); } catch (e) {}
    }
  } catch (e) { console.warn('نهاية اللعبة فشلت:', e); }
}

// لو اللعبة فشلت تبدأ: نعرض السبب على الشاشة بدل ما الشاشة تفضل معلقة
function showGameError(content, err) {
  console.error('اللعبة فشلت تبدأ:', err);
  if (!content) return;
  const msg = escapeHtml((err && (err.code || err.message)) || 'خطأ غير معروف');
  content.innerHTML = `<div class="card center"><h2>اللعبة معرفتش تبدأ</h2><p class="muted small mt-sm" style="direction:ltr;">${msg}</p><button class="btn btn-primary mt-md" id="btn-err-end">رجوع للغرفة</button></div>`;
  content.querySelector('#btn-err-end')?.addEventListener('click', () => endGame(currentCode));
}

// نوقف اللعبة ونرجّع الكل للغرفة (بتتنفذ مرة واحدة حتى لو أكتر من لاعب نادوا عليها)
async function stopGame(code, iAmHost) {
  if (!code || stopping) return;
  stopping = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, runTransaction, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await runTransaction(ref(rtdb, `rooms/${code}/meta/status`), (cur) => ((cur === 'playing' || cur === 'countdown') ? 'lobby' : undefined));
    if (iAmHost) { try { await remove(ref(rtdb, `rooms/${code}/gameState`)); } catch (e) {} }
  } catch (e) { console.warn('إيقاف اللعبة فشل:', e); }
  stopping = false;
}

// لو في لعبة أو عد تنازلي شغال: نتأكد إن العدد لسه كفاية للعبة دي. اللي خرج بيتشال فوراً، واللي النت قطع عنده بنديله دقيقة يرجع.
function checkGameViability(code, d, myUid) {
  const st = d.meta?.status;
  if (st !== 'playing' && st !== 'countdown') { stopNotified = false; return; }
  const g = GAMES.find(x => x.id === d.meta?.currentGameId);
  if (!g) return;
  const now = Date.now();
  const present = Object.values(d.players || {}).filter(p => inRoster(d.meta, p.uid)).filter(p => {
    if (p.isBot || p.online) return true;
    const since = offlineSince.get(p.uid);
    return !since || now - since <= 60000;
  });
  if (gameStatus(g, present).ok) return;
  if (!stopNotified) {
    stopNotified = true;
    showToast('اللعبة وقفت لأن عدد اللاعبين بقى أقل من المطلوب. نقاطك اتحفظت', 'info');
  }
  stopGame(code, d.meta?.hostUid === myUid);
}

// بنحدّث قايمة لاعبين اللعبة الشغالة، ولو حد خرج أو رجع القائد بينبّه اللعبة عشان تحسب من جديد
function syncGamePlayers(data, isHost) {
  if (!gamePlayers) return;
  const live = gameRosterMap(data);
  let changed = false;
  for (const k of Object.keys(gamePlayers)) { if (!live[k]) { delete gamePlayers[k]; changed = true; } }
  for (const [k, p] of Object.entries(live)) { if (!gamePlayers[k]) changed = true; gamePlayers[k] = p; }
  if (changed && isHost) nudgeGame(currentCode);
}

async function nudgeGame(code) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, runTransaction } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await runTransaction(ref(rtdb, `rooms/${code}/gameState`), (cur) => (cur ? { ...cur, tick: Date.now() } : undefined));
  } catch (e) {}
}

// "واحد" و"اتنين" بدل الأرقام عشان تبان طبيعية
function missingText(n) {
  if (n === 1) return 'واحد';
  if (n === 2) return 'اتنين';
  return String(n);
}

// بيقرر هل اللعبة دي تنفع بالعدد الحالي (المتصلين بس) ولو لأ بيقول ليه
function gameStatus(g, live) {
  const humans = live.filter(p => !p.isBot).length;
  const bots = live.length - humans;
  if (!g.allowBots) {
    if (bots > 0) return { ok: false, reason: 'اللعبة دي محتاجة لاعبين حقيقيين، شيل الكمبيوتر الأول' };
    if (humans < g.minHuman) return { ok: false, reason: `محتاجين ${g.minHuman} لاعبين على الأقل، لسه ناقص ${missingText(g.minHuman - humans)}` };
    return { ok: true };
  }
  if (humans < g.minHuman) return { ok: false, reason: `محتاجين ${g.minHuman} لاعبين حقيقيين على الأقل، لسه ناقص ${missingText(g.minHuman - humans)}` };
  if (live.length < g.minTotal) return { ok: false, reason: `محتاجين ${g.minTotal} لاعبين على الأقل (مع الكمبيوتر)، لسه ناقص ${missingText(g.minTotal - live.length)}` };
  return { ok: true };
}

// بيقول هل زرار "ابدأ" يشتغل: لازم يكون فيه لعبة واحدة على الأقل تنفع
function getStartInfo(live) {
  const humans = live.filter(p => !p.isBot).length;
  const bots = live.length - humans;
  let best = null;
  for (const g of GAMES) {
    const st = gameStatus(g, live);
    if (st.ok) return { ok: true };
    // كام لاعب ناقص للعبة دي (عشان نعرض أقرب لعبة)
    let shortage;
    if (!g.allowBots && bots > 0) shortage = 1;
    else if (!g.allowBots) shortage = Math.max(0, g.minHuman - humans);
    else shortage = Math.max(0, g.minHuman - humans, g.minTotal - live.length);
    if (!best || shortage < best.shortage) best = { shortage, g, st };
  }
  return { ok: false, reason: best ? `مفيش لعبة تنفع بالعدد الحالي. أقرب لعبة (${best.g.name}): ${best.st.reason}` : 'مفيش ألعاب' };
}

// نافذة تأكيد الخروج من الغرفة (بتتعرض مع زرار الخروج وزرار الرجوع)
function confirmLeave() {
  const st = roomData?.meta?.status;
  const inGame = st === 'playing' || st === 'countdown';
  return showModal({
    title: 'تخرج من الغرفة؟',
    message: inGame ? 'في لعبة شغالة دلوقتي، ولو خرجت هتسيبها.' : 'هترجع للرئيسية وتسيب الغرفة.',
    confirmText: 'اخرج',
    cancelText: 'خليك',
    danger: true
  });
}

// بيتأكد إن فيه قائد: لو القائد اتشال خالص ننقل فوراً، ولو أوفلاين نستنى 10 ثواني (ممكن يكون رفريش)
function checkHost(code, d) {
  const hid = d.meta?.hostUid;
  if (!hid) return;
  const host = d.players?.[hid];
  if (host && host.online) { hostOfflineSince = null; return; }
  if (!host) {
    transferLeadershipIfNeeded(code, hid).catch(() => {});
    return;
  }
  if (!hostOfflineSince) hostOfflineSince = Date.now();
  if (Date.now() - hostOfflineSince > 10000) {
    transferLeadershipIfNeeded(code, hid).catch(() => {});
  }
}

// القائد بس بينضف اللاعبين اللي أوفلاين بقالهم أكتر من دقيقتين، وفي اللوبي بس
function trackOffline(code, d, myUid) {
  const now = Date.now();
  const iAmHost = d.meta?.hostUid === myUid;
  const inLobby = (d.meta?.status || 'lobby') === 'lobby';
  for (const p of Object.values(d.players || {})) {
    if (p.isBot || p.online) { offlineSince.delete(p.uid); continue; }
    if (!offlineSince.has(p.uid)) { offlineSince.set(p.uid, now); continue; }
    if (iAmHost && inLobby && now - offlineSince.get(p.uid) > 120000) {
      offlineSince.delete(p.uid);
      removeStalePlayer(code, p.uid);
    }
  }
}

async function removeStalePlayer(code, uid) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await remove(ref(rtdb, `rooms/${code}/players/${uid}`));
  } catch (e) {}
}

// القايمة اللي اتسجلت وقت بداية اللعبة: اللي دخل بعدها مشاهد لحد اللعبة الجاية (لو مفيش قايمة، الكل بيلعب)
function inRoster(meta, uid) {
  const rs = meta?.roster;
  return !rs || !!rs[uid];
}

// لاعبين اللعبة الشغالة: المتصلين واللي كانوا في القايمة وقت البداية
function gameRosterMap(data) {
  const out = {};
  for (const [k, p] of Object.entries(data.players || {})) {
    if (p.online && inRoster(data.meta, k)) out[k] = p;
  }
  return out;
}

// الألعاب بتاخد اللاعبين المتصلين بس
function onlinePlayersMap(playersObj) {
  const out = {};
  for (const [k, p] of Object.entries(playersObj || {})) { if (p.online) out[k] = p; }
  return out;
}

function renderUI(root, data, myUid) {
  const content = root.querySelector('#room-content');
  if (!content) return;

  const players = Object.values(data.players || {}).sort((a,b) => (a.joinedAt||0) - (b.joinedAt||0));
  const hostUid = data.meta?.hostUid;
  const isHost = myUid === hostUid;
  const status = data.meta?.status || 'lobby';

  // نقاط الحساب الدايم: بتتضاف مرة واحدة لما نرجع اللوبي بعد لعبة، وفي أي حالة تانية بنسجل نقطة البداية بس
  bankRoomPoints(currentCode, myUid, data.players, { onlyInit: status !== 'lobby' });
  checkGameViability(currentCode, data, myUid);

  // شاشة اللعب
  if (status === 'playing') {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    // دخلت في نص لعبة شغالة: مشاهد لحد اللعبة الجاية (نقاطي مش بتتأثر بالعبة دي)
    if (!inRoster(data.meta, myUid) && !isHost) {
      if (activeGameObj) { try { activeGameObj.cleanup(); } catch (e) {} activeGameObj = null; gamePlayers = null; }
      content.innerHTML = `<div class="card center" style="margin-top:40px;"><div style="font-size:40px;">👀</div><h2 class="page-title" style="font-size:20px; margin:12px 0;">في لعبة شغالة دلوقتي</h2><p class="muted small">هتدخل اللعبة الجاية أول ما تخلص.</p><div class="spinner" style="margin:20px auto;"></div></div>`;
      return;
    }

    // لو القيادة اتنقلت ليا وسط اللعبة، بنعيد بناء اللعبة وأنا قائد عشان أكمّلها
    if (activeGameObj && activeGameIsHost !== isHost) {
      try { activeGameObj.cleanup(); } catch (e) {}
      activeGameObj = null; gamePlayers = null;
    }
    if (activeGameObj) { syncGamePlayers(data, isHost); return; }
    gamePlayers = gameRosterMap(data);
    activeGameIsHost = isHost;
    
    const gameId = data.meta.currentGameId;
    const onEnd = () => endGame(currentCode);

    if (gameId === 'fib') activeGameObj = createFibbage(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'killer') activeGameObj = createKiller(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'price') activeGameObj = createPrice(currentCode, myUid, gamePlayers, isHost);
    else {
      content.innerHTML = `<div class="card center"><h2>اللعبة دي لسه تحت الإنشاء</h2><button class="btn btn-primary mt-md" id="btn-end-mock">إنهاء اللعبة</button></div>`;
      content.querySelector('#btn-end-mock')?.addEventListener('click', async () => {
        endGame(currentCode);
      });
      return;
    }

    // الألعاب بتدوّر على #room-content جوه العنصر اللي بنديهولها، فلازم نديها root مش content نفسه
    try {
      Promise.resolve(activeGameObj.init(root, onEnd)).catch((err) => showGameError(content, err));
    } catch (err) { showGameError(content, err); }
    return;
  }

  // لو اللعبة اتوقفت
  if (activeGameObj && status !== 'playing') {
    activeGameObj.cleanup();
    activeGameObj = null;
    gamePlayers = null;
  }

  // شاشة العد التنازلي (بوقت السيرفر، فكل الموبايلات تشوف نفس الرقم)
  if (status === 'countdown') {
    if (countdownTimer) clearInterval(countdownTimer);
    const startedAt = data.meta.gameStartedAt || serverNow();
    let playRequested = false;
    
    const renderCountdown = () => {
      const elapsed = (serverNow() - startedAt) / 1000;
      const remaining = Math.max(0, 5 - Math.floor(elapsed));

      if (remaining <= 0) {
        content.innerHTML = `<div class="center" style="padding-top:50px;"><h2>بدأنا!</h2><div class="spinner" style="margin:20px auto;"></div></div>`;
        // القائد بيحول اللعبة لـ playing، ولو القائد اتأخر أكتر من 4 ثواني أي لاعب يعملها
        if (!playRequested && (isHost || elapsed >= 9)) {
          playRequested = true;
          requestPlay(currentCode);
          setTimeout(() => { playRequested = false; }, 3000); // لو مجتش، نعيد المحاولة
        }
        return;
      }

      content.innerHTML = `
        <div class="center" style="padding-top: 50px;">
          <h2 style="font-size: 24px; color: var(--primary); margin-bottom: 20px;">اللعبة هتبدأ...</h2>
          <div style="font-size: 100px; font-weight: 900; color: #fff; text-shadow: 0 0 20px var(--primary);">
            ${remaining}
          </div>
        </div>
      `;
    };

    renderCountdown();
    countdownTimer = setInterval(renderCountdown, 500);
    return;
  } else {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  // شاشة اللوبي
  const live = players.filter(p => p.online);
  const startInfo = getStartInfo(live);
  content.innerHTML = `
    <div class="room-code-box" style="padding: 16px;">
      <div class="room-code-label">كود الغرفة</div>
      <div class="room-code" style="font-size:32px; margin:8px 0;">${currentCode}</div>
      <button class="btn btn-secondary btn-sm" id="btn-copy" style="padding:6px 12px; min-height:36px; font-size:12px; background:rgba(255,255,255,0.2); color:#fff; border:none;">نسخ</button>
    </div>

    <div class="row justify-between mt-md mb-sm">
      <h3 style="font-size:16px;">اللاعبين (${players.length}/10)</h3>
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
        const st = gameStatus(g, live);
        const votes = Object.values(data.meta?.votes || {}).filter(v => v === g.id).length;
        
        return `
          <button class="menu-card vote-card ${!st.ok ? 'disabled' : ''}" data-game="${g.id}" data-reason="${st.ok ? '' : st.reason}" style="padding:12px; min-height:auto; opacity:${st.ok?1:0.5};">
            <div style="font-size:24px;">${g.icon}</div>
            <div style="font-weight:bold; font-size:14px; margin-top:4px;">${g.name}</div>
            <div style="font-size:10px; color:var(--text-muted);">${g.desc}</div>
            ${!g.allowBots ? '<div style="font-size:10px; color:var(--warning); margin-top:4px;">👥 للبشر فقط</div>' : ''}
            <div style="margin-top:8px; font-size:12px; color:var(--primary); font-weight:bold;">
              ${votes > 0 ? `أصوات: ${votes}` : ''}
            </div>
            ${!st.ok ? `<div style="font-size:10px; color:var(--danger); margin-top:4px;">${st.reason}</div>` : ''}
          </button>
        `;
      }).join('')}
    </div>

    ${isHost ? `
      <button class="btn btn-primary btn-block mt-lg" id="btn-start-game" ${startInfo.ok ? '' : 'disabled style="opacity:0.5;"'}>ابدأ اللعبة</button>
      ${startInfo.ok ? '' : `<p class="center small mt-sm" style="color:var(--danger);">${startInfo.reason}</p>`}
    ` : `<p class="center muted small mt-lg">مستنيين القائد يبدأ...</p>`}
    <button class="btn btn-danger btn-block mt-md" id="btn-leave">🚪 خروج من الغرفة</button>
  `;

  content.querySelector('#btn-copy')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(currentCode); showToast('اتنسخ الكود!', 'success'); } catch (e) {}
  });

  content.querySelector('#btn-leave')?.addEventListener('click', async () => {
    const ok = await confirmLeave();
    if (ok) navigate('home', {}, { replace: true });
  });

  if (isHost) {
    content.querySelector('#btn-add-bot')?.addEventListener('click', () => addBot(currentCode, data.players));
    content.querySelector('#btn-start-game')?.addEventListener('click', () => startGame(currentCode, data, myUid));
    content.querySelectorAll('.btn-kick, .btn-kick-bot').forEach(btn => {
      btn.addEventListener('click', () => kickPlayer(currentCode, btn.dataset.uid));
    });
  }

  content.querySelectorAll('.vote-card').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.classList.contains('disabled')) { showToast(btn.dataset.reason || 'اللعبة دي مش متاحة دلوقتي', 'info'); return; }
      voteForGame(currentCode, myUid, btn.dataset.game);
    });
  });
}

// التعديل هنا: شلنا الـ setInterval من جوه الدالة، وسجلنا وقت البدء بس
async function startGame(code, data, myUid) {
  if (myUid !== data.meta.hostUid) return;
  if (data.meta.status === 'countdown' || data.meta.status === 'playing') return; // عشان نمنع الدبل كليك

  // بنختار من الألعاب اللي تنفع بالعدد الحالي بس (المتصلين)
  const live = Object.values(data.players || {}).filter(p => p.online);
  const playable = GAMES.filter(g => gameStatus(g, live).ok);
  if (playable.length === 0) { showToast('مفيش لعبة تنفع بالعدد الحالي', 'error'); return; }
  const playableIds = new Set(playable.map(g => g.id));

  // بنتجاهل الأصوات لألعاب مبقتش تنفع (مثلاً لاعب خرج)
  const votes = Object.values(data.meta.votes || {}).filter(v => playableIds.has(v));
  const voteCounts = {};
  votes.forEach(v => voteCounts[v] = (voteCounts[v] || 0) + 1);
  let winnerId = null, maxVotes = 0;
  for (const [id, count] of Object.entries(voteCounts)) {
    if (count > maxVotes) { maxVotes = count; winnerId = id; }
  }
  if (!winnerId) { winnerId = playable[Math.floor(Math.random() * playable.length)].id; }
  
  if (starting) return;
  starting = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    // قايمة اللي هيلعبوا اللعبة دي (اللي يدخل بعد كده بيتفرج لحد اللعبة الجاية)
    const roster = {};
    live.forEach(p => { roster[p.uid] = true; });
    // كتابة واحدة: نبدأ العد بوقت السيرفر، ونمسح أصوات اللعبة اللي فاتت وأي بيانات قديمة
    await update(ref(rtdb, `rooms/${code}`), {
      'meta/status': 'countdown',
      'meta/currentGameId': winnerId,
      'meta/gameStartedAt': serverTimestamp(),
      'meta/votes': null,
      'meta/roster': roster,
      'gameState': null
    });
  } catch (e) {
    showToast('معرفناش نبدأ اللعبة، جرّب تاني', 'error');
  } finally {
    starting = false;
  }
}

async function voteForGame(code, uid, gameId) {
  const { rtdb } = await initFirebase();
  const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  try { await update(ref(rtdb, `rooms/${code}/meta/votes`), { [uid]: gameId }); Sound.click(); } catch (e) {}
}

async function addBot(code, currentPlayers) {
  if (Object.keys(currentPlayers).length >= 10) return;
  const { rtdb } = await initFirebase();
  const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  const botId = 'bot_' + Math.random().toString(36).substring(7);
  const botName = 'بوت ' + Math.floor(Math.random()*100);
  await set(ref(rtdb, `rooms/${code}/players/${botId}`), {
    uid: botId, name: botName, avatarId: 0, color: '#555', isBot: true, joinedAt: Date.now(), online: true, score: 0
  });
}

async function kickPlayer(code, uid) {
  const { rtdb } = await initFirebase();
  const { ref, remove, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  // الأول نسجل إنه مطرود (إلا لو كمبيوتر)، وبعدين نشيله من الغرفة
  if (!String(uid).startsWith('bot_')) {
    await set(ref(rtdb, `rooms/${code}/kicked/${uid}`), true);
  }
  await remove(ref(rtdb, `rooms/${code}/players/${uid}`));
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
