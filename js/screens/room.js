import { getProfile, getUid } from '../core/session.js';
import { joinRoom, leaveRoom, subscribeRoom, transferLeadershipIfNeeded, isOnline, initServerClock, serverNow } from '../core/presence.js';
import { navigate, setCleanup, setBackGuard } from '../core/router.js';
import { showToast, showModal, renderAvatar } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';
import { GAMES } from '../games/index.js';
import { initFirebase } from '../firebase-config.js';
import { initChat, cleanupChat } from '../core/chat.js';
import { bankRoomPoints } from '../core/scoring.js';
import { getExplain } from '../games/explain.js';
import { PENALTIES } from '../content/penalties.js';
import { startBotChat, botSay, botsReact } from '../bots/engine.js';
import { makeBot, resolveBot, LEVELS, LEVEL_ORDER } from '../bots/personalities.js';

import { startPause } from '../core/pause.js';
import { relationWith, sendRequest } from '../core/friends.js';
import { startVoice } from '../core/voice.js';
import { createFibbage } from '../games/fibbage.js';
import { createKiller } from '../games/killer.js';
import { createWordle } from '../games/wordle.js';
import { createBomb } from '../games/bomb.js';
import { createMemory } from '../games/memory.js';
import { createWhack } from '../games/whack.js';
import { createChess } from '../games/chess.js';
import { createSegments } from '../games/segments.js';
import { createLiar } from '../games/liar.js';
import { createWho } from '../games/who.js';
import { createGuess } from '../games/guess.js';
import { createWhoAmI } from '../games/whoami.js';
import { createSpy } from '../games/spy.js';
import { createReply } from '../games/reply.js';
import { createTruth } from '../games/truth.js';
import { createJustOne } from '../games/justone.js';
import { createInsider } from '../games/insider.js';
import { createTaboo } from '../games/taboo.js';
import { createWavelength } from '../games/wavelength.js';
import { createMafia } from '../games/mafia.js';
import { createCodenames } from '../games/codenames.js';

let unsubRoom = null;
let currentCode = null;
let pauseCtl = null;
let voiceCtl = null;
const VOICE_ON = true;   // اختبار: false = الصوت مقفول. رجّعها true بعد ما نعرف سبب المشكلة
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
let prevPlayers = null;   // عشان إشعارات الدخول والخروج
let prevRestart = null;   // آخر طلب ريستارت شفناه
let prevEpoch = 0;
let restartBusy = false;
let penBusy = false;
let stopBotChat = null;       // بيوقف استماع الكمبيوتر للدردشة
let prevPen = {};          // حالة العقوبات اللي شفناها قبل كده
let voteTimer = null;     // مؤقت شاشة التصويت والنرد
let driving = false;      // القائد بيقفل التصويت أو بيبدأ اللعبة دلوقتي
const VOTE_MS = 15000;    // مدة التصويت
const RESTART_VOTE_MS = 30000;   // مدة تصويت الريستارت
const RESTART_UNDO_MS = 5 * 60 * 1000; // مدة التراجع

export async function renderRoom(root, params) {
  const code = params.code;
  if (!code) { navigate('home', {}, { replace: true }); return; }
  
  currentCode = code;
  hostOfflineSince = null;
  offlineSince.clear();
  gamePlayers = null; activeGameIsHost = false; stopNotified = false;
  // تصفير كل حاجات الزيارة اللي فاتت، عشان الدخول التاني للغرفة يبقى نضيف (من غير ما تحتاج ريستارت للصفحة)
  try { if (activeGameObj) activeGameObj.cleanup(); } catch (e) {}
  activeGameObj = null; activeGameSpectator = false; watchMode = false; driving = false; penBusy = false; showSpectBar(false);
  prevPlayers = null; prevRestart = null; prevEpoch = 0; prevPen = {};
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

  // الكمبيوتر بيرد على الدردشة (القائد بس هو اللي بيشغّله فعلياً)
  startBotChat(code, {
    isHost: () => roomData?.meta?.hostUid === myUid,
    getPlayers: () => roomData?.players || {}
  }).then(stop => { if (currentCode === code) stopBotChat = stop; else stop(); }).catch(() => {});

  sawFirstData = false;
  try { if (pauseCtl) pauseCtl.dispose(); } catch (e) {}
  pauseCtl = startPause(code, { getUid, isHost: () => roomData?.meta?.hostUid === getUid(), getName: () => (roomData?.players?.[getUid()] || {}).name,
    exitLabel: () => (roomData?.meta?.hostUid === getUid() ? 'إنهاء اللعبة للكل' : 'اخرج من اللعبة'),
    onExit: () => exitGameToWatch(code) });
  try { if (voiceCtl) voiceCtl.dispose(); } catch (e) {}
  if (VOICE_ON) voiceCtl = startVoice(code, { getUid, getPlayers: () => roomData?.players || {}, getHostUid: () => roomData?.meta?.hostUid, toast: showToast });
  setCleanup(async () => {
    try { if (voiceCtl) { voiceCtl.dispose(); voiceCtl = null; } } catch (e) {}
    try { if (pauseCtl) { pauseCtl.setActive(false); pauseCtl.dispose(); pauseCtl = null; } } catch (e) {}
    // كل خطوة لوحدها في try عشان لو واحدة باظت الباقي يكمل (وأهمه الخروج من الغرفة)
    try { if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; } } catch (e) {}
    try { if (hostWatch) { clearInterval(hostWatch); hostWatch = null; } } catch (e) {}
    try { stopVoteTimer(); } catch (e) {}
    try { if (unsubRoom) { unsubRoom(); unsubRoom = null; } } catch (e) { unsubRoom = null; }
    try { if (activeGameObj) { activeGameObj.cleanup(); activeGameObj = null; } } catch (e) { activeGameObj = null; }
    try { if (stopBotChat) { stopBotChat(); stopBotChat = null; } } catch (e) {}
    try { cleanupChat(); } catch (e) {}
    // نقاط اللعبة اللي لعبناها لحد لحظة الخروج بتتضاف لحسابنا (من غير ما نستنى عشان الخروج ميتأخرش)
    try { bankRoomPoints(code, getUid(), roomData?.players, { force: true, epoch: roomData?.meta?.scoreEpoch || 0 }); } catch (e) {}
    // لو خرجت بإرادتك في نص لعبة شغالة ووقفتها، بتاخد كارت عقوبة (بنكتبه قبل ما نشيلك من الغرفة)
    try { await Promise.race([maybeIssuePenalty(code, getUid()), new Promise(res => setTimeout(res, 3000))]); } catch (e) {}
    try { await leaveRoom(code, getUid()); } catch (e) {}
    offlineSince.clear();
    gamePlayers = null;
    activeGameObj = null; activeGameSpectator = false; watchMode = false; driving = false; penBusy = false;
    try { showSpectBar(false); } catch (e) {}
    currentCode = null;
    roomData = null;
  });
  
  // زرار الرجوع بتاع التليفون: يسأل قبل ما يخرجنا من الغرفة أو اللعبة
  setBackGuard(() => backAction());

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

    // دخلت الغرفة واللعبة شغالة: أستنى في شاشة "بيلعبوا دلوقتي" (مشاهدة / انضمام) بدل ما أدخل اللعبة على طول
    if (!sawFirstData) {
      sawFirstData = true;
      const meP = data.players?.[myUid];
      if (meP && !meP.out && data.meta?.hostUid !== myUid && data.meta?.status === 'playing') {
        meP.out = true; watchMode = false;
        initFirebase().then(async ({ rtdb }) => {
          const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
          await set(ref(rtdb, `rooms/${code}/players/${myUid}/out`), true);
        }).catch(() => {});
      }
    }
    
    const oldHost = roomData?.meta?.hostUid;
    roomData = data;
    
    if (oldHost && oldHost !== data.meta?.hostUid && data.meta?.hostUid === myUid) {
      showToast('إنت بقيت القائد الجديد!', 'info');
    }
    checkHost(code, data);

    // إشعار لما حد يدخل أو يخرج من الغرفة
    const nowPlayers = {};
    Object.values(data.players || {}).forEach(p => { if (!p.isBot) nowPlayers[p.uid] = p.name; });
    if (prevPlayers) {
      for (const [u, n] of Object.entries(nowPlayers)) if (!(u in prevPlayers) && u !== myUid) showToast(`${escapeHtml(n)} دخل الغرفة 👋`, 'info');
      for (const [u, n] of Object.entries(prevPlayers)) if (!(u in nowPlayers) && u !== myUid) showToast(`${escapeHtml(n)} خرج من الغرفة`, 'info');
    }
    prevPlayers = nowPlayers;

    // نتيجة تصويت الريستارت: اتنفذ ولا ما اتوافقش عليه
    const propNow = data.restart?.proposal || null;
    const epNow = data.meta?.scoreEpoch || 0;
    if (prevRestart && !propNow) {
      if (epNow !== prevEpoch) showToast(prevRestart.type === 'undo' ? 'اتراجعنا، والنقاط رجعت ↩️' : 'نقاط الغرفة اتصفّرت 🔄', 'success');
      else if ((data.meta?.status || 'lobby') === 'lobby') showToast('التصويت ما اتوافقش عليه، النقاط زي ما هي', 'info');
    }
    prevRestart = propNow;
    prevEpoch = epNow;

    // العقوبات: لو اتسامح أو اتنفذت
    const penNow = {};
    for (const [u, p] of Object.entries(data.penalties || {})) penNow[u] = p.status;
    for (const [u, st] of Object.entries(penNow)) {
      if (prevPen[u] === 'pending' && st === 'forgiven') {
        if (u === myUid) showForgiveAnimation();
        else showToast(`الشلة سامحت ${escapeHtml(data.players?.[u]?.name || 'اللاعب')} 🤝`, 'success');
      } else if (prevPen[u] === 'pending' && st === 'done' && u !== myUid) {
        showToast(`${escapeHtml(data.players?.[u]?.name || 'اللاعب')} نفّذ العقوبة ✅`, 'info');
      }
    }
    prevPen = penNow;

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
    drivePenalties(code, d, myUid);
  }, 3000);
}

// بيحوّل الحالة من countdown لـ playing مرة واحدة بس (حتى لو أكتر من واحد حاول)
let playReqBusy = false;
async function requestPlay(code, clearOld) {
  if (playReqBusy) return;
  playReqBusy = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, runTransaction, get, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    // القائد بيمسح أي بقايا من لعبة قبلها (كتابة متأخرة من بوت أو مؤقّت) قبل ما اللعبة تبدأ، عشان اللعبة الجديدة تبدأ نضيفة
    if (clearOld) {
      try {
        const cur = await get(ref(rtdb, `rooms/${code}/meta/status`));
        if (cur.val() === 'countdown') await remove(ref(rtdb, `rooms/${code}/gameState`));
      } catch (e) {}
    }
    await runTransaction(ref(rtdb, `rooms/${code}/meta/status`), (cur) => (cur === 'countdown' || cur === null ? 'playing' : undefined));
  } catch (e) { console.warn('تحويل اللعبة لشغالة فشل:', e); }
  finally { playReqBusy = false; }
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
// ألعاب بتتلعب لاعب واحد لوحده من غير ما نضطر نضيف كمبيوتر (لما نعمل ألعاب جديدة بتتحط هنا أو soloOk: true في games/index.js)
const SOLO_OK = { killer: true };
function isSoloOk(g) { return !!(g.soloOk || SOLO_OK[g.id]); }

function gameStatus(g, live) {
  const humans = live.filter(p => !p.isBot).length;
  const bots = live.length - humans;
  if (!g.allowBots) {
    if (bots > 0) return { ok: false, reason: 'اللعبة دي محتاجة لاعبين حقيقيين، شيل الكمبيوتر الأول' };
    if (humans < g.minHuman) return { ok: false, reason: `محتاجين ${g.minHuman} لاعبين على الأقل، لسه ناقص ${missingText(g.minHuman - humans)}` };
    return { ok: true };
  }
  if (humans < g.minHuman) return { ok: false, reason: `محتاجين ${g.minHuman} لاعبين حقيقيين على الأقل، لسه ناقص ${missingText(g.minHuman - humans)}` };
  const minTotal = isSoloOk(g) ? Math.min(g.minTotal, g.minHuman) : g.minTotal;
  if (live.length < minTotal) return { ok: false, reason: `محتاجين ${minTotal} لاعبين على الأقل (مع الكمبيوتر)، لسه ناقص ${missingText(minTotal - live.length)}` };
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

// خروج من اللعبة لوحدها (من غير ما نسيب الغرفة): بنتحول لمتفرج
async function exitGameToWatch(code) {
  const d = roomData; const me = getUid();
  if (!d || !code) return;
  if (d.meta?.hostUid === me) {
    const ok = await showModal({ title: 'تنهي اللعبة للكل؟', message: 'إنت القائد واللعبة شغالة عندك، فلو خرجت هتقف للكل. نقاطكم هتتحفظ.', confirmText: 'أنهي اللعبة', cancelText: 'كمّل لعب', danger: true });
    if (ok) stopGame(code, true);
    return;
  }
  try {
    const { rtdb } = await initFirebase();
    const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    watchMode = false;
    await set(ref(rtdb, `rooms/${code}/players/${me}/out`), true);
  } catch (e) { showToast('معرفناش نخرجك من اللعبة، جرّب تاني', 'error'); }
}

async function clearOut(code) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await remove(ref(rtdb, `rooms/${code}/players/${getUid()}/out`));
  } catch (e) {}
}

let activeGameSpectator = false;
let watchMode = false;
let sawFirstData = false;
let lastRoot = null;
function rerender() { try { if (lastRoot && roomData) renderUI(lastRoot, roomData, getUid()); } catch (e) {} }
async function joinBack() {
  watchMode = false; showSpectBar(false);
  await clearOut(currentCode);
  showToast('رجعت للعبة', 'success');
}
// شريط ثابت تحت الشاشة وإنت بتتفرج: انضمام / خروج للغرفة
function showSpectBar(on, late) {
  let b = document.getElementById('spect-bar');
  if (!on || late) { if (b) b.remove(); return; }   // المتفرج المتأخر: من غير شريط (الرجوع بزرار الموبايل)
  if (b) return;
  b = document.createElement('div'); b.id = 'spect-bar';
  b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9000;background:rgba(15,20,40,.95);border-top:1px solid rgba(255,255,255,.2);color:#fff;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;direction:rtl;font-size:14px;';
  b.innerHTML = '<span>👀 بتتفرج</span><span style="display:flex;gap:8px;"><button id="spect-join" style="padding:8px 14px;border-radius:10px;border:0;background:#22c55e;color:#fff;font-size:14px;cursor:pointer;">🙋 انضمام</button><button id="spect-back" style="padding:8px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.4);background:transparent;color:#fff;font-size:14px;cursor:pointer;">🚪 خروج للغرفة</button></span>';
  document.body.appendChild(b);
  if (late) { const j = b.querySelector('#spect-join'); if (j) j.remove(); const sp = b.querySelector('span'); if (sp) sp.textContent = '👀 بتتفرج (هتدخل اللعبة الجاية)'; b.querySelector('#spect-back').textContent = '↩ رجوع'; }
  else b.querySelector('#spect-join').addEventListener('click', joinBack);
  b.querySelector('#spect-back').addEventListener('click', () => { watchMode = false; showSpectBar(false); rerender(); });
}
// شاشة الغرفة وإنت خارج اللعبة: بيلعبوا دلوقتي + مشاهدة / انضمام (مفيش اختيار لعبة تانية)
function renderOutScreen(content, data, myUid) {
  const g = GAMES.find(x => x.id === data.meta?.currentGameId);
  const list = Object.values(data.players || {}).filter(p => p && p.uid).sort((a, b) => (b.score || 0) - (a.score || 0));
  const rows = list.map(p => `<div style="display:flex;justify-content:space-between;padding:8px 4px;border-bottom:1px solid rgba(255,255,255,.08);opacity:${p.out ? .5 : 1};"><span>${escapeHtml(p.name || '')}${p.uid === myUid ? ' (إنت)' : ''}${p.out ? ' 👀' : ''}</span><b>${Number(p.score) || 0}</b></div>`).join('');
  content.innerHTML = `<div class="card" style="margin-top:16px;"><div style="background:#16a34a;color:#fff;border-radius:12px;padding:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;"><b>🎮 بيلعبوا دلوقتي${g ? ': ' + escapeHtml(g.name) : ''}</b><span style="display:flex;gap:6px;"><button class="btn" id="out-watch" style="padding:6px 12px;">👀 مشاهدة</button><button class="btn" id="out-join" style="padding:6px 12px;">🙋 انضمام</button></span></div><div style="margin:14px 0;">${rows}</div><p class="muted small center">مش هتقدر تختار لعبة تانية لحد ما اللعبة دي تخلص.</p></div>`;
  content.querySelector('#out-watch')?.addEventListener('click', () => { watchMode = true; rerender(); });
  content.querySelector('#out-join')?.addEventListener('click', joinBack);
}

// زرار الرجوع بتاع التليفون، طبقات: بتتفرج ← شاشة "بيلعبوا دلوقتي" ← (بره الغرفة بسؤال)
// true = اخرج من الغرفة، false = خليك
const SPECT_OK = new Set(['chess']);   // الألعاب اللي ينفع حد جديد يتفرج عليها (الباقي بيتفرج عليها بس اللي كان لاعب فيها)
async function backAction() {
  const d = roomData, me = getUid(), st = d?.meta?.status;
  if (st === 'playing' && watchMode) { watchMode = false; showSpectBar(false); rerender(); return false; }          // بتتفرج → ارجع للشاشة اللي قبلها
  const isHost = d?.meta?.hostUid === me;
  const inGame = st === 'playing' && d?.players?.[me] && inRoster(d.meta, me) && !d.players[me].out;
  if (inGame) {
    if (isHost) { await exitGameToWatch(currentCode); return false; }                                              // القائد: عنده سؤاله الخاص
    const chess = d.meta?.currentGameId === 'chess';
    const ok = await showModal({ title: 'تخرج من اللعبة؟', message: chess ? 'هتفضل في الغرفة وتتفرج، بس هتتحسب استسلام في الشطرنج.' : 'هتفضل في الغرفة وتتفرج على اللعبة، واللعبة هتكمّل من غيرك.', confirmText: 'اخرج من اللعبة', cancelText: 'خليك', danger: true });
    if (ok) {
      if (chess) { try { const { rtdb } = await initFirebase(); const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js'); await set(ref(rtdb, `rooms/${currentCode}/gameState/answers/${me}`), 'resign'); } catch (e) {} }
      await exitGameToWatch(currentCode);
    }
    return false;
  }
  return confirmLeave();                                                                                            // أي حالة تانية: اسأل عن الخروج من الغرفة
}

// نافذة تأكيد الخروج من الغرفة (بتتعرض مع زرار الخروج وزرار الرجوع)
function confirmLeave() {
  const st = roomData?.meta?.status;
  const inGame = st === 'playing' || st === 'countdown';
  return showModal({
    title: 'تخرج من الغرفة؟',
    message: inGame ? 'في لعبة شغالة دلوقتي. لو خرجت واللعبة وقفت بسببك، هتاخد كارت عقوبة (للضحك بس).' : 'هترجع للرئيسية وتسيب الغرفة.',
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
function gameRosterMap(data, includeOffline) {
  const out = {};
  for (const [k, p] of Object.entries(data.players || {})) {
    if ((p.online || includeOffline) && !p.out && inRoster(data.meta, k)) out[k] = p;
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
  lastRoot = root;
  const content = root.querySelector('#room-content');
  if (!content) return;

  const players = Object.values(data.players || {}).sort((a,b) => (a.joinedAt||0) - (b.joinedAt||0));
  const hostUid = data.meta?.hostUid;
  const isHost = myUid === hostUid;
  const status = data.meta?.status || 'lobby';

  // نقاط الحساب الدايم: بتتضاف مرة واحدة لما نرجع اللوبي بعد لعبة، وفي أي حالة تانية بنسجل نقطة البداية بس
  bankRoomPoints(currentCode, myUid, data.players, { onlyInit: status !== 'lobby', epoch: data.meta?.scoreEpoch || 0 });
  checkGameViability(currentCode, data, myUid);
  if (status !== 'lobby') stopVoteTimer();
  if (status !== 'playing' && pauseCtl) pauseCtl.setActive(false);
  if (status !== 'playing') { activeGameSpectator = false; content.style.pointerEvents = ''; showSpectBar(false); }
  // اللعبة خلصت: المتفرج بيرجع لاعب عادي
  if (status !== 'playing') watchMode = false;
  if (status !== 'playing' && data.players?.[myUid]?.out) { watchMode = false; clearOut(currentCode); }

  // شاشة اللعب
  if (status === 'playing') {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    // دخلت في نص لعبة شغالة: مشاهد لحد اللعبة الجاية (نقاطي مش بتتأثر بالعبة دي)
    const lateWatch = !inRoster(data.meta, myUid) && !isHost && watchMode && SPECT_OK.has(data.meta.currentGameId);
    if (!inRoster(data.meta, myUid) && !isHost && !lateWatch) {
      if (activeGameObj) { try { activeGameObj.cleanup(); } catch (e) {} activeGameObj = null; gamePlayers = null; }
      activeGameSpectator = false; content.style.pointerEvents = ''; showSpectBar(false);   // كان بيفضل مقفول للمس بعد الرجوع من المشاهدة
      const canWatch = SPECT_OK.has(data.meta.currentGameId);
      content.innerHTML = `<div class="card center" style="margin-top:40px;"><div style="font-size:40px;">👀</div><h2 class="page-title" style="font-size:20px; margin:12px 0;">في لعبة شغالة دلوقتي</h2><p class="muted small">هتدخل اللعبة الجاية أول ما تخلص.</p><div class="spinner" style="margin:20px auto;"></div>${canWatch ? '<button class="btn btn-secondary" id="late-watch" type="button" style="margin-top:6px;">👁 شاهد اللعبة</button>' : ''}</div>`;
      content.querySelector('#late-watch')?.addEventListener('click', () => { watchMode = true; rerender(); });
      return;
    }

    // خرجت من اللعبة وبتتفرج (لسه في الغرفة والصوت شغال)
    const outMe = (!!data.players?.[myUid]?.out && !isHost) || lateWatch;
    if (outMe && !watchMode) {
      // خرجت من اللعبة: شاشة الغرفة مع "بيلعبوا دلوقتي" وزراري مشاهدة / انضمام
      if (activeGameObj) { try { activeGameObj.cleanup(); } catch (e) {} activeGameObj = null; gamePlayers = null; }
      activeGameSpectator = false; content.style.pointerEvents = ''; showSpectBar(false);
      if (pauseCtl) pauseCtl.setActive(false);
      renderOutScreen(content, data, myUid);
      return;
    }
    const watching = outMe && watchMode;
    if (watching) {
      // بنفرّجه على شاشة اللعبة الحقيقية، بس من غير ما يقدر يلمس حاجة
      if (pauseCtl) pauseCtl.setActive(false);
      if (activeGameObj && !activeGameSpectator) { try { activeGameObj.cleanup(); } catch (e) {} activeGameObj = null; gamePlayers = null; }
      activeGameSpectator = true;
      content.style.pointerEvents = 'none';
      showSpectBar(true, lateWatch);
    } else {
      if (activeGameSpectator && activeGameObj) { try { activeGameObj.cleanup(); } catch (e) {} activeGameObj = null; gamePlayers = null; }
      activeGameSpectator = false;
      content.style.pointerEvents = '';
      showSpectBar(false);
      if (pauseCtl) pauseCtl.setActive(true);
    }
    // لو القيادة اتنقلت ليا وسط اللعبة، بنعيد بناء اللعبة وأنا قائد عشان أكمّلها
    if (activeGameObj && activeGameIsHost !== isHost) {
      try { activeGameObj.cleanup(); } catch (e) {}
      activeGameObj = null; gamePlayers = null;
    }
    if (activeGameObj) { syncGamePlayers(data, isHost); return; }
    gamePlayers = gameRosterMap(data, true); // وقت البداية بنضم اللي النت رمش عنده لحظة
    activeGameIsHost = isHost;
    if (isHost) botsReact(currentCode, gamePlayers, 'game_start', 1);
    
    const gameId = data.meta.currentGameId;
    const onEnd = () => endGame(currentCode);

    if (gameId === 'fib') activeGameObj = createFibbage(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'killer') activeGameObj = createKiller(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'wordle') activeGameObj = createWordle(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'bomb') activeGameObj = createBomb(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'memory') activeGameObj = createMemory(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'whack') activeGameObj = createWhack(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'chess') activeGameObj = createChess(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'segments') activeGameObj = createSegments(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'liar') activeGameObj = createLiar(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'who') activeGameObj = createWho(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'guess') activeGameObj = createGuess(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'whoami') activeGameObj = createWhoAmI(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'spy') activeGameObj = createSpy(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'reply') activeGameObj = createReply(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'truth') activeGameObj = createTruth(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'justone') activeGameObj = createJustOne(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'insider') activeGameObj = createInsider(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'taboo') activeGameObj = createTaboo(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'wavelength') activeGameObj = createWavelength(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'mafia') activeGameObj = createMafia(currentCode, myUid, gamePlayers, isHost);
    else if (gameId === 'codenames') activeGameObj = createCodenames(currentCode, myUid, gamePlayers, isHost);
    else {
      content.innerHTML = `<div class="card center"><h2>اللعبة دي لسه تحت الإنشاء</h2><button class="btn btn-primary mt-md" id="btn-end-mock">إنهاء اللعبة</button></div>`;
      content.querySelector('#btn-end-mock')?.addEventListener('click', async () => {
        endGame(currentCode);
      });
      return;
    }

    // حارس: لو القائد لسه شايف "بدأنا!" بعد ٩ ثواني يبقى اللعبة اتعلقت (حالة قديمة باقية): نمسحها ونبدأ اللعبة من جديد
    if (isHost) {
      const codeAtStart = currentCode, objAtStart = activeGameObj;
      setTimeout(async () => {
        try {
          if (currentCode !== codeAtStart || activeGameObj !== objAtStart || !content.textContent.includes('بدأنا!')) return;
          const { rtdb } = await initFirebase();
          const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
          await remove(ref(rtdb, `rooms/${codeAtStart}/gameState`));
          try { activeGameObj.cleanup(); } catch (e) {}
          activeGameObj = null; gamePlayers = null;
          rerender();
        } catch (e) {}
      }, 9000);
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
          requestPlay(currentCode, isHost);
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

  // شاشة شرح اللعبة وزرار "جاهز" (لسه status = lobby)
  if (data.meta?.explain) {
    renderExplainScreen(content, data, myUid, players, isHost);
    ensureVoteTimer(myUid);
    return;
  }

  // شاشة التصويت على اللعبة أو نتيجته (لسه status = lobby)
  const voteOpen = !!data.meta?.voteStartedAt && !data.meta?.voteResult;
  const voteRes = data.meta?.voteResult || null;
  if (voteOpen || voteRes) {
    renderVoteScreen(content, data, myUid, players, voteOpen, voteRes);
    ensureVoteTimer(myUid);
    return;
  }
  if (data.restart?.proposal) ensureVoteTimer(myUid); else stopVoteTimer();

  // شاشة اللوبي
  const live = players.filter(p => p.online);
  const startInfo = getStartInfo(live);
  // اللعبة المختارة من صفحة الألعاب (لو موجودة وماحدش فتح تصويت)
  const pg = (data.meta && !data.meta.voteStartedAt && !data.meta.voteResult && !data.meta.explain) ? GAMES.find(x => x.id === data.meta.pickedGame) : null;
  const pgSt = pg ? gameStatus(pg, live) : null;
  const pickedHtml = pg ? `
    <div class="card mt-lg" style="border:1px solid var(--primary);background:var(--primary-soft);text-align:center;">
      <div style="font-size:34px;">${pg.icon}</div>
      <div style="font-weight:800;font-size:17px;margin-top:2px;">اللعبة المختارة: ${pg.name}</div>
      <div class="small muted" style="margin:4px 0 10px;">${pg.desc}</div>
      ${pgSt.ok ? '' : `<div class="small" style="color:var(--warning);margin-bottom:10px;">${pgSt.reason}</div>`}
      ${isHost ? `
        <button class="btn btn-primary btn-block" id="btn-start-picked" ${pgSt.ok ? '' : 'disabled style="opacity:.5;"'}>ابدأ ${pg.name} ▶️</button>
        <button class="btn btn-secondary btn-block mt-sm" id="btn-clear-picked" style="min-height:42px;">غيّر اللعبة</button>
      ` : `<div class="small muted">مستنيين القائد يبدأ اللعبة...</div>`}
    </div>` : '';
  // لو إنت البشري الوحيد (لوحدك أو مع كمبيوتر): مفيش تصويت، بتضغط على اللعبة وتبدأ على طول
  const soloMode = live.filter(p => !p.isBot).length === 1;

  // ريستارت نقاط الغرفة: طلب شغال أو أزرار
  const prop = data.restart?.proposal || null;
  const anyScore = players.some(p => (p.score || 0) > 0);
  const bk = data.restartBackup;
  const bkValid = !!(bk && bk.at && serverNow() - bk.at < RESTART_UNDO_MS);
  let restartHtml = '';
  if (prop) {
    const humans = live.filter(p => !p.isBot);
    const rv = data.restart.votes || {};
    const yes = humans.filter(p => rv[p.uid] === true).length;
    const no = humans.filter(p => rv[p.uid] === false).length;
    const by = escapeHtml(data.players?.[prop.by]?.name || 'لاعب');
    const mine = rv[myUid];
    restartHtml = `
      <div class="card mt-md" style="border:1px solid var(--primary);">
        <div style="font-weight:bold; font-size:14px;">${prop.type === 'undo' ? '↩️ التراجع عن الريستارت' : '🔄 ريستارت نقاط الغرفة'}</div>
        <div class="small" style="margin:6px 0;">${by} طلب ${prop.type === 'undo' ? 'نرجّع النقاط زي ما كانت' : 'نصفّر نقاط الغرفة'}. موافقين ${yes} · رافضين ${no} (من ${humans.length})</div>
        ${mine === undefined
          ? `<div class="row" style="gap:8px;"><button class="btn btn-primary btn-sm" id="btn-rs-yes" style="flex:1;">موافق ✅</button><button class="btn btn-secondary btn-sm" id="btn-rs-no" style="flex:1;">لأ ❌</button></div>`
          : `<div class="small muted">صوتك: ${mine ? 'موافق ✅' : 'رافض ❌'}</div>`}
      </div>`;
  }
  // كروت العقوبة: بتظهر لما اللاعب اللي عليه العقوبة يكون في الغرفة
  let penaltyHtml = '';
  for (const [u, p] of Object.entries(data.penalties || {})) {
    if (p.status !== 'pending' || !data.players?.[u]?.online) continue;
    const text = escapeHtml(PENALTIES[p.cardId] || 'اعتذر للشلة بجملة مضحكة.');
    const eligible = live.filter(x => !x.isBot && x.uid !== u);
    const yes = eligible.filter(x => p.votes && p.votes[x.uid] === true).length;
    const name = escapeHtml(data.players[u].name || 'لاعب');
    if (u === myUid) {
      penaltyHtml += `
        <div class="card mt-md" style="border:1px solid var(--warning);">
          <div style="font-weight:bold; font-size:14px;">🃏 عليك عقوبة (للضحك بس)</div>
          <div style="font-size:16px; font-weight:bold; margin:8px 0; line-height:1.7;">${text}</div>
          <div class="small muted">الشلة بتصوّت يسامحوك ولا لأ (سامحوك ${yes} من ${eligible.length})</div>
          <button class="btn btn-primary btn-sm btn-block mt-sm" id="btn-pen-done">عملتها ✅</button>
        </div>`;
    } else {
      const voted = !!(p.votes && p.votes[myUid]);
      penaltyHtml += `
        <div class="card mt-md" style="border:1px solid var(--warning);">
          <div style="font-weight:bold; font-size:14px;">🃏 ${name} عليه عقوبة</div>
          <div style="font-size:15px; margin:6px 0; line-height:1.7;">${text}</div>
          <div class="small muted">سامحوه ${yes} من ${eligible.length}</div>
          ${voted ? '<div class="small mt-sm">سامحته ✅</div>' : `<button class="btn btn-secondary btn-sm btn-block mt-sm btn-pen-forgive" data-uid="${u}">سامحه 🤝</button>`}
        </div>`;
    }
  }

  const restartBtns = prop ? '' : `
    ${anyScore ? `<button class="btn btn-secondary btn-block mt-md" id="btn-restart">🔄 ريستارت نقاط الغرفة</button>` : ''}
    ${bkValid ? `<button class="btn btn-secondary btn-block mt-sm" id="btn-undo-restart">↩️ تراجع عن الريستارت</button>` : ''}`;

  content.innerHTML = `
    <div class="room-code-box" style="padding: 16px;">
      <div class="room-code-label">كود الغرفة</div>
      <div class="room-code" style="font-size:32px; margin:8px 0;">${currentCode}</div>
      <button class="btn btn-secondary btn-sm" id="btn-copy" style="padding:6px 12px; min-height:36px; font-size:12px; background:rgba(255,255,255,0.2); color:#fff; border:none;">نسخ</button>
    </div>

    <div class="center mt-sm"><button class="btn btn-secondary btn-sm" id="btn-vis" type="button" ${isHost ? '' : 'disabled'} style="min-height:36px;padding:6px 14px;font-size:13px;${isHost ? '' : 'opacity:1;'}">${data.meta?.isPublic === false ? '🔒 غرفة خاصة (بالكود بس)' : '🌍 غرفة عامة (ظاهرة للناس)'}${isHost ? ' — غيّر' : ''}</button></div>
    ${penaltyHtml}
    ${restartHtml}

    <div class="row justify-between mt-md mb-sm">
      <h3 style="font-size:16px;">اللاعبين (${players.length}/10)</h3>
      ${isHost ? `<button class="btn btn-sm btn-secondary" id="btn-add-bot" style="padding:4px 8px; min-height:32px; font-size:12px;">+ كمبيوتر 🤖</button>` : ''}
    </div>

    <div class="players-grid" style="grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));">
      ${players.map(p => `
        <div class="player-card ${p.online ? '' : 'offline'} ${p.isBot ? 'bot' : ''}" data-uid="${p.uid}" data-human="${p.isBot ? 0 : 1}" style="padding: 8px 4px;${!p.isBot && p.uid !== myUid ? 'cursor:pointer;' : ''}">
          ${p.uid === hostUid ? '<div class="leader-badge" style="font-size:10px;">👑</div>' : ''}
          ${renderAvatar(p, 'avatar-sm')}
          <div class="player-name" style="font-size:12px; margin-top:4px;">${escapeHtml(p.name)}</div>
          ${p.isBot ? (() => { const b = resolveBot(p); return `<div class="bot-chip" data-uid="${p.uid}" data-level="${b.levelId}" style="font-size:10px; opacity:0.85; ${isHost ? 'cursor:pointer; text-decoration:underline;' : ''}">${b.personality.emoji} ${b.personality.name} · ${b.level.name}</div>`; })() : ''}
          ${isHost && p.uid !== myUid && !p.isBot ? `<button class="btn-kick" data-uid="${p.uid}" style="position:absolute; top:2px; left:2px; background:red; color:white; border-radius:50%; width:18px; height:18px; font-size:10px; padding:0;">×</button>` : ''}
          ${isHost && p.isBot ? `<button class="btn-kick-bot" data-uid="${p.uid}" style="position:absolute; top:2px; left:2px; background:red; color:white; border-radius:50%; width:18px; height:18px; font-size:10px; padding:0;">×</button>` : ''}
          ${p.score > 0 ? `<div style="font-size:10px; color:var(--warning);">${p.score}ن</div>` : ''}
        </div>
      `).join('')}
    </div>

    ${pickedHtml}
    <h3 class="section-title mt-lg">${soloMode ? 'اختار اللعبة' : 'الألعاب المتاحة'}</h3>
    <div class="games-vote-grid" style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
      ${orderedGames(data.meta).map(g => {
        const st = gameStatus(g, live);
        return `
          <button class="menu-card vote-card ${!st.ok ? 'disabled' : ''}" data-game="${g.id}" data-reason="${st.ok ? '' : st.reason}" style="padding:12px; min-height:auto; opacity:${st.ok?1:0.5};">
            <div style="font-size:24px;">${g.icon}</div>
            <div style="font-weight:bold; font-size:14px; margin-top:4px;">${g.name}</div>
            <div style="font-size:10px; color:var(--text-muted);">${g.desc}</div>
            ${!g.allowBots ? '<div style="font-size:10px; color:var(--warning); margin-top:4px;">👥 للبشر فقط</div>' : ''}
            ${!st.ok ? `<div style="font-size:10px; color:var(--danger); margin-top:4px;">${st.reason}</div>` : ''}
          </button>
        `;
      }).join('')}
    </div>

    ${isHost && soloMode ? `<p class="center small muted mt-lg">${startInfo.ok ? 'إنت البشري الوحيد، فمفيش تصويت. اضغط على أي لعبة وهتبدأ على طول.' : startInfo.reason}</p>` : isHost ? `
      <div id="start-wrap" class="start-wrap floating"><button class="btn btn-primary btn-block" id="btn-start-game" ${startInfo.ok ? '' : 'disabled style="opacity:0.5;"'}>ابدأ التصويت 🗳️</button></div>
      <div id="start-sentinel" style="height:1px;"></div>
      ${startInfo.ok ? '' : `<p class="center small mt-sm" style="color:var(--danger);">${startInfo.reason}</p>`}
    ` : `<p class="center muted small mt-lg">مستنيين القائد يبدأ...</p>`}
    ${restartBtns}
    <button class="btn btn-danger btn-block mt-md" id="btn-leave">🚪 خروج من الغرفة</button>
    <div style="height:110px;"></div>
  `;

  content.querySelector('#btn-pen-done')?.addEventListener('click', () => markPenaltyDone(currentCode, myUid));
  content.querySelectorAll('.btn-pen-forgive').forEach(b => b.addEventListener('click', () => forgivePenalty(currentCode, myUid, b.dataset.uid)));
  content.querySelector('#btn-restart')?.addEventListener('click', () => proposeRestart(currentCode, myUid, 'reset'));
  content.querySelector('#btn-undo-restart')?.addEventListener('click', () => proposeRestart(currentCode, myUid, 'undo'));
  content.querySelector('#btn-rs-yes')?.addEventListener('click', () => voteRestart(currentCode, myUid, true));
  content.querySelector('#btn-rs-no')?.addEventListener('click', () => voteRestart(currentCode, myUid, false));

  // دوس على لاعب بشري عشان تضيفه كصديق
  content.querySelectorAll('.player-card[data-human="1"]').forEach((card) => {
    const uid = card.dataset.uid; if (!uid || uid === myUid) return;
    card.addEventListener('click', async (e) => {
      if (e.target.closest('button')) return;
      const name = card.querySelector('.player-name')?.textContent || 'اللاعب';
      const rel = relationWith(uid).state;
      if (rel === 'friends') { showToast(`${name} صديقك بالفعل ✅`, 'info'); return; }
      if (rel === 'sent') { showToast('طلب الصداقة اتبعت وفي انتظار الموافقة', 'info'); return; }
      const ok = await showModal({ title: 'إضافة صديق', message: rel === 'incoming' ? `${name} باعتلك طلب صداقة. تقبله؟` : `تبعت طلب صداقة لـ ${name}؟`, confirmText: rel === 'incoming' ? 'قبول' : 'إرسال الطلب' });
      if (!ok) return;
      try { await sendRequest(uid); showToast(rel === 'incoming' ? 'بقيتوا أصدقاء 🎉' : 'اتبعت طلب الصداقة ✅', 'success'); } catch (err) { showToast(err.message || 'مقدرناش نبعت الطلب', 'error'); }
    });
  });

  content.querySelector('#btn-copy')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(currentCode); showToast('اتنسخ الكود!', 'success'); } catch (e) {}
  });

  content.querySelector('#btn-leave')?.addEventListener('click', async () => {
    const ok = await confirmLeave();
    if (ok) navigate('home', {}, { replace: true });
  });

  if (isHost) {
    content.querySelector('#btn-add-bot')?.addEventListener('click', () => addBot(currentCode, data.players));
    content.querySelector('#btn-vis')?.addEventListener('click', async () => {
      try {
        const { rtdb } = await initFirebase();
        const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
        const nowPublic = data.meta?.isPublic !== false;
        await update(ref(rtdb, `rooms/${currentCode}/meta`), { isPublic: !nowPublic });
        showToast(nowPublic ? 'الغرفة بقت خاصة 🔒' : 'الغرفة بقت عامة 🌍', 'success');
      } catch (e) { showToast('معرفناش نغيّر', 'error'); }
    });
    content.querySelector('#btn-start-picked')?.addEventListener('click', () => startPicked(currentCode, roomData || data, data.meta.pickedGame));
    content.querySelector('#btn-clear-picked')?.addEventListener('click', () => clearPicked(currentCode));
    content.querySelectorAll('.bot-chip').forEach(chip => {
      chip.addEventListener('click', () => cycleBotLevel(currentCode, chip.dataset.uid, chip.dataset.level));
    });
    content.querySelector('#btn-start-game')?.addEventListener('click', () => startVoting(currentCode, data, myUid));
    setupStartFloat(content);
    content.querySelectorAll('.btn-kick, .btn-kick-bot').forEach(btn => {
      btn.addEventListener('click', () => kickPlayer(currentCode, btn.dataset.uid));
    });
  }

  content.querySelectorAll('.vote-card').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.classList.contains('disabled')) { showToast(btn.dataset.reason || 'اللعبة دي مش متاحة دلوقتي', 'info'); return; }
      if (soloMode) {
        if (isHost) startSolo(currentCode, roomData || data, btn.dataset.game);
        else showToast('لحظة، القيادة بتتنقل ليك', 'info');
        return;
      }
      showToast('لما القائد يبدأ التصويت هتختاروا اللعبة', 'info');
    });
  });
}

// ================= التصويت على اللعبة =================

// بشري واحد بس: بيبدأ اللعبة اللي داس عليها على طول (من غير تصويت ولا شاشة شرح)
async function startSolo(code, d, gameId) {
  const m = d.meta || {};
  if (m.status !== 'lobby' || m.voteStartedAt || m.voteResult || m.explain) return;
  const g = GAMES.find(x => x.id === gameId);
  if (!g || !gameStatus(g, getLivePlayers(d)).ok) { showToast('اللعبة دي مش متاحة دلوقتي', 'info'); return; }
  await beginCountdown(code, { ...d, meta: { ...m, explain: { gameId } } });
}

// اللعبة اللي اتحددت من صفحة الألعاب: القائد يبدأها (لو بشري واحد على طول، ولو أكتر تظهر شاشة الشرح)
async function startPicked(code, d, gameId) {
  const m = d.meta || {};
  if (m.status !== 'lobby' || m.voteStartedAt || m.voteResult || m.explain) return;
  const g = GAMES.find(x => x.id === gameId);
  const live = getLivePlayers(d);
  if (!g || !gameStatus(g, live).ok) { showToast(g ? gameStatus(g, live).reason : 'اللعبة مش متاحة', 'info'); return; }
  if (live.filter(p => !p.isBot).length <= 1) return startSolo(code, d, gameId);
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}`), { 'meta/explain/gameId': g.id, 'meta/explain/at': serverTimestamp(), 'meta/ready': null, 'meta/votes': null });
  } catch (e) { showToast('معرفناش نبدأ، جرّب تاني', 'error'); }
}
async function clearPicked(code) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}/meta`), { pickedGame: null });
  } catch (e) {}
}

// اللعبة اللي اتلعبت لسه بتتحط في آخر القايمة
function orderedGames(meta) {
  const last = meta?.lastGameId;
  return [...GAMES.filter(g => g.id !== last), ...GAMES.filter(g => g.id === last)];
}

function getLivePlayers(d) { return Object.values(d.players || {}).filter(p => p.online); }
function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// القائد بيفتح التصويت (15 ثانية) وبيمسح أي أصوات قديمة
async function startVoting(code, data, myUid) {
  if (myUid !== data.meta?.hostUid) return;
  if (data.meta.status !== 'lobby' || data.meta.voteStartedAt || data.meta.voteResult) return;
  if (starting) return;
  const live = getLivePlayers(data);
  if (!GAMES.some(g => gameStatus(g, live).ok)) { showToast('مفيش لعبة تنفع بالعدد الحالي', 'error'); return; }
  starting = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}`), {
      'meta/voteStartedAt': serverTimestamp(),
      'meta/voteResult': null,
      'meta/explain': null,
      'meta/ready': null,
      'meta/votes': null
    });
  } catch (e) {
    showToast('معرفناش نفتح التصويت، جرّب تاني', 'error');
  } finally { starting = false; }
}

async function voteForGame(code, uid, gameId) {
  const m = roomData?.meta;
  if (!m?.voteStartedAt || m?.voteResult) return; // التصويت مش مفتوح
  const { rtdb } = await initFirebase();
  const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  try { await update(ref(rtdb, `rooms/${code}/meta/votes`), { [uid]: gameId }); Sound.click(); } catch (e) {}
}

async function cancelVoting(code) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}`), { 'meta/voteStartedAt': null, 'meta/voteResult': null, 'meta/explain': null, 'meta/ready': null, 'meta/votes': null });
  } catch (e) {}
}

// القائد بس: بيقفل التصويت لما الكل يصوّت أو الوقت يخلص، وبعد النتيجة بيبدأ العد التنازلي
async function driveVoting(code, d, myUid) {
  if (driving) return;
  const meta = d.meta || {};
  if (meta.status !== 'lobby' || meta.hostUid !== myUid) return;
  // شاشة الشرح: لما كل البشر يضغطوا "جاهز" نبدأ العد التنازلي
  const ex = meta.explain;
  if (ex) {
    const live = getLivePlayers(d);
    const g = GAMES.find(x => x.id === ex.gameId);
    driving = true;
    try {
      if (!g || !gameStatus(g, live).ok) {
        await cancelVoting(code);
        showToast('عدد اللاعبين اتغيّر، ابدأ التصويت تاني', 'info');
      } else {
        const humans = live.filter(p => !p.isBot);
        const ready = meta.ready || {};
        if (humans.length > 0 && humans.every(p => ready[p.uid])) await beginCountdown(code, d);
      }
    } finally { driving = false; }
    return;
  }

  const res = meta.voteResult;
  const start = meta.voteStartedAt;
  if (!start && !res) return;
  const now = serverNow();

  if (res) {
    const wait = res.kind === 'dice' ? 4500 : 2500; // وقت عرض النتيجة (النرد بياخد أطول)
    if (res.at && now >= res.at + wait) {
      driving = true;
      try { await startExplain(code, d); } finally { driving = false; }
    }
    return;
  }

  const live = getLivePlayers(d);
  const playableIds = new Set(GAMES.filter(g => gameStatus(g, live).ok).map(g => g.id));
  const humans = live.filter(p => !p.isBot);
  const votes = meta.votes || {};
  const allVoted = humans.length > 0 && humans.every(p => playableIds.has(votes[p.uid]));
  if (allVoted || now >= start + VOTE_MS) {
    driving = true;
    try { await closeVoting(code, d); } finally { driving = false; }
  }
}

// بنحسب النتيجة ونكتبها مرة واحدة، فالكل يشوف نفس الشيء
async function closeVoting(code, d) {
  const live = getLivePlayers(d);
  const playable = GAMES.filter(g => gameStatus(g, live).ok);
  if (playable.length === 0) {
    await cancelVoting(code);
    showToast('مفيش لعبة تنفع بالعدد الحالي', 'error');
    return;
  }
  const ids = new Set(playable.map(g => g.id));
  const counts = {};
  for (const [uid, gid] of Object.entries(d.meta.votes || {})) {
    if (d.players?.[uid] && ids.has(gid)) counts[gid] = (counts[gid] || 0) + 1;
  }
  const max = Math.max(0, ...Object.values(counts));
  let kind, tied = [], gameId;
  if (max === 0) { kind = 'random'; gameId = pickRandom(playable).id; }       // محدش صوّت
  else {
    tied = Object.keys(counts).filter(k => counts[k] === max);
    if (tied.length > 1) { kind = 'dice'; gameId = pickRandom(tied); }          // تعادل: نرد
    else { kind = 'win'; gameId = tied[0]; }
  }
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}`), {
      'meta/voteResult/gameId': gameId,
      'meta/voteResult/kind': kind,
      'meta/voteResult/tied': tied.length ? tied : null,
      'meta/voteResult/at': serverTimestamp(),
      'meta/voteStartedAt': null
    });
  } catch (e) { console.warn('قفل التصويت فشل:', e); }
}

// بعد نتيجة التصويت: شاشة الشرح، وكل لاعب يضغط "جاهز"
async function startExplain(code, d) {
  const res = d.meta?.voteResult;
  const live = getLivePlayers(d);
  const g = GAMES.find(x => x.id === res?.gameId);
  if (!g || !gameStatus(g, live).ok) {
    await cancelVoting(code);
    showToast('عدد اللاعبين اتغيّر، ابدأ التصويت تاني', 'info');
    return;
  }
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}`), {
      'meta/explain/gameId': g.id,
      'meta/explain/at': serverTimestamp(),
      'meta/ready': null,
      'meta/voteResult': null,
      'meta/voteStartedAt': null,
      'meta/votes': null
    });
  } catch (e) { console.warn('فتح شاشة الشرح فشل:', e); }
}

// بيسجّل إنك جاهز، أو بيرجّعك لـ "مش جاهز" لو لسه العد التنازلي ماتبدأش
async function setReady(code, uid, value) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    if (value) await update(ref(rtdb, `rooms/${code}/meta/ready`), { [uid]: true });
    else await remove(ref(rtdb, `rooms/${code}/meta/ready/${uid}`));
    Sound.click();
  } catch (e) { showToast('معرفناش نسجّل اختيارك، جرّب تاني', 'error'); }
}

// بعد الشرح: نتأكد إن اللعبة لسه تنفع بالعدد الحالي، وبعدين نبدأ العد التنازلي
async function beginCountdown(code, d) {
  if (starting) return;
  const live = getLivePlayers(d);
  const g = GAMES.find(x => x.id === d.meta?.explain?.gameId);
  if (!g || !gameStatus(g, live).ok) {
    await cancelVoting(code);
    showToast('عدد اللاعبين اتغيّر، ابدأ التصويت تاني', 'info');
    return;
  }
  starting = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    // قايمة اللي هيلعبوا اللعبة دي (اللي يدخل بعد كده بيتفرج لحد اللعبة الجاية)
    const roster = {};
    Object.values(d.players || {}).forEach(p => { if (p && p.uid) roster[p.uid] = true; }); // كل اللي في الغرفة، حتى لو الاتصال رمش لحظة
    // كتابة واحدة: نبدأ العد بوقت السيرفر، ونمسح التصويت وأي بيانات قديمة
    await update(ref(rtdb, `rooms/${code}`), {
      'meta/status': 'countdown',
      'meta/currentGameId': g.id,
      'meta/gameStartedAt': serverTimestamp(),
      'meta/votes': null,
      'meta/voteStartedAt': null,
      'meta/voteResult': null,
      'meta/explain': null,
      'meta/ready': null,
      'meta/lastGameId': g.id,
      'meta/pickedGame': null,
      'meta/roster': roster,
      'gameState': null
    });
  } catch (e) {
    showToast('معرفناش نبدأ اللعبة، جرّب تاني', 'error');
  } finally { starting = false; }
}

// ================= كروت العقوبة =================

// لو اللاعب خرج بإرادته في نص لعبة شغالة، واللي فضلوا مش كفاية للعبة دي (يعني خرجته هي اللي وقفتها)
async function maybeIssuePenalty(code, uid) {
  const d = roomData;
  if (!d || d.meta?.status !== 'playing' || !d.players?.[uid] || !inRoster(d.meta, uid)) return;
  const g = GAMES.find(x => x.id === d.meta.currentGameId);
  if (!g) return;
  const now = Date.now();
  const rest = Object.values(d.players).filter(p => p.uid !== uid && inRoster(d.meta, p.uid)).filter(p => {
    if (p.isBot || p.online) return true;
    const since = offlineSince.get(p.uid);
    return !since || now - since <= 60000;
  });
  if (gameStatus(g, rest).ok) return; // اللعبة هتكمل من غيرك: مفيش عقوبة
  if (!rest.some(p => !p.isBot)) return; // مفيش حد بشري تاني اتأثر: مفيش عقوبة

  const { rtdb } = await initFirebase();
  const { ref, set, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  await set(ref(rtdb, `rooms/${code}/penalties/${uid}`), {
    cardId: Math.floor(Math.random() * PENALTIES.length),
    at: serverTimestamp(),
    status: 'pending'
  });
}

async function forgivePenalty(code, myUid, targetUid) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}/penalties/${targetUid}/votes`), { [myUid]: true });
    Sound.click();
  } catch (e) { showToast('معرفناش نسجّل صوتك، جرّب تاني', 'error'); }
}

async function markPenaltyDone(code, myUid) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await set(ref(rtdb, `rooms/${code}/penalties/${myUid}/status`), 'done');
    Sound.click();
  } catch (e) { showToast('معرفناش نسجّلها، جرّب تاني', 'error'); }
}

// القائد بس: لو أغلبية اللاعبين الباقيين سامحوه، العقوبة تتلغي
async function drivePenalties(code, d, myUid) {
  if (penBusy || d.meta?.hostUid !== myUid) return;
  const entries = Object.entries(d.penalties || {}).filter(([u, p]) => p.status === 'pending' && d.players?.[u]?.online);
  if (!entries.length) return;
  penBusy = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    for (const [u, p] of entries) {
      const eligible = Object.values(d.players).filter(x => x.online && !x.isBot && x.uid !== u);
      if (eligible.length === 0) continue; // مفيش حد يسامحه
      const yes = eligible.filter(x => p.votes && p.votes[x.uid] === true).length;
      if (yes >= Math.floor(eligible.length / 2) + 1) await set(ref(rtdb, `rooms/${code}/penalties/${u}/status`), 'forgiven');
    }
  } catch (e) { console.warn('العقوبات:', e); }
  finally { penBusy = false; }
}

// أنيميشن لطيف لما الشلة تسامحك
function showForgiveAnimation() {
  try {
    if (!document.getElementById('shella-forgive-style')) {
      const st = document.createElement('style');
      st.id = 'shella-forgive-style';
      st.textContent = `
        @keyframes shellaPop { 0% { transform: scale(.3); opacity: 0; } 35% { transform: scale(1.15); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
        @keyframes shellaFloat { 0% { transform: translateY(0); opacity: 1; } 100% { transform: translateY(-160px); opacity: 0; } }`;
      document.head.appendChild(st);
    }
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; flex-direction:column; background:rgba(0,0,0,0.55); pointer-events:none;';
    const hearts = ['💜', '✨', '🤝', '💫', '💜', '✨'];
    ov.innerHTML = `
      <div style="font-size:72px; animation: shellaPop .6s ease-out both;">🤝</div>
      <div style="font-size:24px; font-weight:900; color:#fff; margin-top:10px; animation: shellaPop .6s .1s ease-out both;">الشلة سامحتك!</div>
      ${hearts.map((h, i) => `<span style="position:absolute; bottom:35%; left:${15 + i * 14}%; font-size:26px; animation: shellaFloat 2s ${i * 0.15}s ease-out both;">${h}</span>`).join('')}`;
    document.body.appendChild(ov);
    setTimeout(() => ov.remove(), 2800);
  } catch (e) {}
}

// ================= ريستارت نقاط الغرفة =================

// أي لاعب يقترح ريستارت (أو تراجع عنه)، وكل البشر يصوّتوا
async function proposeRestart(code, uid, type) {
  const d = roomData;
  if (!d || (d.meta?.status || 'lobby') !== 'lobby' || d.restart?.proposal) return;
  if (type === 'reset' && !Object.values(d.players || {}).some(p => (p.score || 0) > 0)) {
    showToast('نقاط الغرفة كلها صفر أصلاً', 'info'); return;
  }
  if (type === 'undo' && !(d.restartBackup?.at && serverNow() - d.restartBackup.at < RESTART_UNDO_MS)) {
    showToast('وقت التراجع خلص', 'info'); return;
  }
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}`), {
      'restart/proposal': { by: uid, type, at: serverTimestamp() },
      [`restart/votes/${uid}`]: true
    });
  } catch (e) { showToast('معرفناش نبعت الطلب، جرّب تاني', 'error'); }
}

async function voteRestart(code, uid, yes) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await update(ref(rtdb, `rooms/${code}/restart/votes`), { [uid]: yes });
    Sound.click();
  } catch (e) { showToast('معرفناش نسجّل صوتك، جرّب تاني', 'error'); }
}

// القائد بس: بيعدّ الأصوات وينفّذ لو الأغلبية وافقت (أكتر من النص)، أو يلغي لو الوقت خلص أو الأغلبية مستحيلة
async function driveRestart(code, d, myUid) {
  if (restartBusy || d.meta?.hostUid !== myUid) return;
  const prop = d.restart?.proposal;
  const bk = d.restartBackup;
  const bkExpired = !!(bk && bk.at && serverNow() - bk.at >= RESTART_UNDO_MS);
  if (!prop && !bkExpired) return;

  restartBusy = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, update, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    const root = ref(rtdb, `rooms/${code}`);

    if (!prop) { await update(root, { restartBackup: null }); return; } // نسخة التراجع قديمة

    // لو اللعبة بدأت وإحنا في نص تصويت: نلغيه
    if ((d.meta?.status || 'lobby') !== 'lobby') { await update(root, { restart: null }); return; }

    const humans = Object.values(d.players || {}).filter(p => p.online && !p.isBot);
    const votes = d.restart?.votes || {};
    const yes = humans.filter(p => votes[p.uid] === true).length;
    const no = humans.filter(p => votes[p.uid] === false).length;
    const need = Math.floor(humans.length / 2) + 1;
    const timeUp = prop.at && serverNow() - prop.at >= RESTART_VOTE_MS;

    if (yes >= need) {
      const epoch = (d.meta?.scoreEpoch || 0) + 1;
      if (prop.type === 'reset') {
        const scores = {};
        Object.values(d.players || {}).forEach(p => { scores[p.uid] = p.score || 0; });
        const updates = { restart: null, 'meta/scoreEpoch': epoch };
        if (Object.values(scores).some(v => v > 0)) {
          updates.restartBackup = { at: serverTimestamp(), scores };
          Object.keys(d.players || {}).forEach(u => { updates[`players/${u}/score`] = 0; });
        }
        await update(root, updates);
      } else {
        const backup = d.restartBackup;
        if (!backup?.scores || serverNow() - (backup.at || 0) >= RESTART_UNDO_MS) { await update(root, { restart: null }); return; }
        const updates = { restart: null, restartBackup: null, 'meta/scoreEpoch': epoch };
        for (const [u, v] of Object.entries(backup.scores)) {
          if (d.players?.[u]) updates[`players/${u}/score`] = v; // اللي خرج مبنرجّعلوش
        }
        await update(root, updates);
      }
    } else if (timeUp || humans.length - no < need) {
      await update(root, { restart: null }); // ما اتوافقش عليه
    }
  } catch (e) { console.warn('ريستارت النقاط:', e); }
  finally { restartBusy = false; }
}

// ---------- شاشات التصويت والنتيجة ----------

function stopVoteTimer() {
  if (voteTimer) { clearInterval(voteTimer); voteTimer = null; }
}

function ensureVoteTimer(myUid) {
  if (voteTimer) return;
  voteTimer = setInterval(() => tickVote(myUid), 200);
  tickVote(myUid);
}

// بيحدّث العداد والنرد من غير ما يرسم الشاشة من الأول
function tickVote(myUid) {
  const d = roomData;
  if (!d || !currentCode) return;
  const meta = d.meta || {};
  const content = document.querySelector('#room-content');

  if (content && meta.voteStartedAt && !meta.voteResult) {
    const remaining = Math.max(0, VOTE_MS - (serverNow() - meta.voteStartedAt));
    const t = content.querySelector('#vote-timer-text');
    const bar = content.querySelector('#vote-bar');
    if (t) t.textContent = `${Math.ceil(remaining / 1000)} ثانية`;
    if (bar) bar.style.width = `${Math.min(100, (remaining / VOTE_MS) * 100)}%`;
  } else if (content && meta.voteResult && meta.voteResult.kind === 'dice') {
    const res = meta.voteResult;
    const tied = Array.isArray(res.tied) ? res.tied : Object.values(res.tied || {});
    const elapsed = serverNow() - (res.at || serverNow());
    const landed = elapsed >= 3000;
    const idx = Math.floor(Math.max(0, elapsed) / 160) % Math.max(1, tied.length);
    content.querySelectorAll('.dice-card').forEach(c => {
      const id = c.dataset.id;
      const active = landed ? id === res.gameId : id === tied[idx];
      c.style.boxShadow = active ? '0 0 0 3px var(--primary)' : 'none';
      c.style.transform = active ? 'scale(1.06)' : 'scale(1)';
      c.style.opacity = landed && !active ? '0.35' : '1';
    });
    const out = content.querySelector('#dice-result');
    if (out) out.style.visibility = landed ? 'visible' : 'hidden';
  }

  if (meta.hostUid === myUid) { driveVoting(currentCode, d, myUid); driveRestart(currentCode, d, myUid); }
}

function renderExplainScreen(content, data, myUid, players, isHost) {
  const g = GAMES.find(x => x.id === data.meta.explain.gameId);
  if (!g) return;
  const info = getExplain(g);
  const ready = data.meta.ready || {};
  const live = players.filter(p => p.online);
  const humans = live.filter(p => !p.isBot);
  const readyCount = humans.filter(p => ready[p.uid]).length;
  const iAmReady = !!ready[myUid];
  const allReady = humans.length > 0 && readyCount === humans.length;
  const row = (icon, title, text) => text ? `<div style="margin-top:12px;"><div style="font-weight:bold; font-size:14px;">${icon} ${title}</div><div class="small" style="margin-top:4px; line-height:1.7;">${escapeHtml(text)}</div></div>` : '';

  content.innerHTML = `
    <div class="center" style="padding-top:8px;">
      <div style="font-size:48px;">${g.icon}</div>
      <h2 style="font-size:22px; margin-top:4px;">${g.name}</h2>
    </div>
    <div class="card" style="margin-top:12px; text-align:right;">
      ${row('🎯', 'الهدف', info.goal)}
      ${row('🕹️', 'إزاي بنلعب', info.how)}
      ${row('⭐', 'النقاط', info.points)}
    </div>
    <div class="row mt-md" style="flex-wrap:wrap; gap:8px; justify-content:center;">
      ${live.map(p => `
        <div class="center" style="width:64px;">
          ${renderAvatar(p, 'avatar-sm')}
          <div style="font-size:10px; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.name)}</div>
          <div style="font-size:12px;">${p.isBot || ready[p.uid] ? '✅' : '⏳'}</div>
        </div>`).join('')}
    </div>
    ${iAmReady
      ? `<p class="center small muted mt-lg">إنت جاهز ✅ مستنيين الباقيين (${readyCount}/${humans.length})</p>
         <button class="btn btn-secondary btn-block mt-sm" id="btn-unready">مش جاهز، رجّعني</button>`
      : `<button class="btn btn-primary btn-block mt-lg" id="btn-ready">فهمت، جاهز ✅</button>`}
    ${isHost && !allReady ? `<button class="btn btn-secondary btn-block mt-sm" id="btn-force-start">ابدأ دلوقتي (من غير انتظار)</button>` : ''}
    <button class="btn btn-danger btn-block mt-md" id="btn-leave">🚪 خروج من الغرفة</button>
  `;

  content.querySelector('#btn-ready')?.addEventListener('click', () => setReady(currentCode, myUid, true));
  content.querySelector('#btn-unready')?.addEventListener('click', () => setReady(currentCode, myUid, false));
  content.querySelector('#btn-force-start')?.addEventListener('click', () => beginCountdown(currentCode, roomData || data));
  content.querySelector('#btn-leave')?.addEventListener('click', async () => {
    const ok = await confirmLeave();
    if (ok) navigate('home', {}, { replace: true });
  });
}

function renderVoteScreen(content, data, myUid, players, voteOpen, res) {
  const live = players.filter(p => p.online);
  const votes = data.meta?.votes || {};

  if (voteOpen) {
    const playable = orderedGames(data.meta).filter(g => gameStatus(g, live).ok);
    const humans = live.filter(p => !p.isBot);
    const voted = humans.filter(p => votes[p.uid]).length;
    const mine = votes[myUid];
    content.innerHTML = `
      <div class="center" style="padding-top:8px;">
        <h2 style="font-size:22px;">🗳️ صوّتوا على اللعبة</h2>
        <div class="small muted mt-sm" id="vote-timer-text">15 ثانية</div>
        <div style="height:6px; background:rgba(255,255,255,0.12); border-radius:3px; margin:8px 0; overflow:hidden;">
          <div id="vote-bar" style="height:100%; width:100%; background:var(--primary); border-radius:3px;"></div>
        </div>
        <p class="small muted">صوّت ${voted} من ${humans.length}</p>
      </div>
      <div class="games-vote-grid" style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px;">
        ${playable.map(g => {
          const n = Object.entries(votes).filter(([u, v]) => v === g.id && data.players?.[u]).length;
          return `
            <button class="menu-card vote-card" data-game="${g.id}" style="padding:12px; min-height:auto; ${mine === g.id ? 'box-shadow:0 0 0 3px var(--primary);' : ''}">
              <div style="font-size:24px;">${g.icon}</div>
              <div style="font-weight:bold; font-size:14px; margin-top:4px;">${g.name}</div>
              <div style="margin-top:8px; font-size:12px; color:var(--primary); font-weight:bold;">${n > 0 ? `أصوات: ${n}` : ''}${mine === g.id ? ' ✓' : ''}</div>
            </button>`;
        }).join('')}
      </div>
      <button class="btn btn-danger btn-block mt-lg" id="btn-leave">🚪 خروج من الغرفة</button>
    `;
    content.querySelectorAll('.vote-card').forEach(btn => {
      btn.addEventListener('click', () => voteForGame(currentCode, myUid, btn.dataset.game));
    });
  } else {
    const g = GAMES.find(x => x.id === res.gameId);
    const tied = Array.isArray(res.tied) ? res.tied : Object.values(res.tied || {});
    const winnerBox = g ? `<div style="font-size:48px;">${g.icon}</div><div style="font-weight:900; font-size:22px; margin-top:6px;">${g.name}</div>` : '';
    let body;
    if (res.kind === 'dice') {
      body = `
        <h2 style="font-size:22px;">🎲 تعادل! النرد هيختار</h2>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:16px 0;">
          ${tied.map(id => { const x = GAMES.find(y => y.id === id); return x ? `<div class="menu-card dice-card" data-id="${id}" style="padding:12px; transition:all .15s;"><div style="font-size:24px;">${x.icon}</div><div style="font-weight:bold; font-size:14px;">${x.name}</div></div>` : ''; }).join('')}
        </div>
        <div id="dice-result" style="visibility:hidden;">${winnerBox}</div>`;
    } else if (res.kind === 'random') {
      body = `<h2 style="font-size:20px;">محدش صوّت.. اخترنا لعبة عشوائي 🎯</h2><div class="mt-md">${winnerBox}</div>`;
    } else {
      body = `<h2 style="font-size:20px;">🏆 اللعبة اللي كسبت التصويت</h2><div class="mt-md">${winnerBox}</div>`;
    }
    content.innerHTML = `<div class="center" style="padding-top:24px;">${body}</div>`;
  }

  content.querySelector('#btn-leave')?.addEventListener('click', async () => {
    const ok = await confirmLeave();
    if (ok) navigate('home', {}, { replace: true });
  });
}


// زرار "ابدأ التصويت": بيظهر عايم تحت من أول ما تدخل الغرفة، وبينزل معاك وإنت بتنزل، ولما توصل مكانه الأصلي بيستقر فيه بحركة ناعمة
let startIO = null, startChk = null;
function setupStartFloat(root) {
  try { startIO && startIO.disconnect(); } catch (e) {}
  startIO = null;
  const wrap = root.querySelector('#start-wrap'), sent = root.querySelector('#start-sentinel');
  if (!wrap || !sent) return;
  if (!document.getElementById('start-float-css')) {
    const st = document.createElement('style'); st.id = 'start-float-css';
    st.textContent = `
      .start-wrap{position:sticky;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:950;margin-top:18px;padding:4px 0}
      #wc-fab{transition:bottom .6s cubic-bezier(.34,1.56,.64,1)}
      body.start-float #wc-fab{bottom:calc(86px + env(safe-area-inset-bottom,0px))!important}
      .start-wrap .btn{transition:transform .45s cubic-bezier(.34,1.56,.64,1),box-shadow .45s ease}
      .start-wrap.floating .btn{box-shadow:0 10px 28px rgba(124,92,255,.55),0 0 0 3px rgba(124,92,255,.18);transform:translateY(0) scale(1.02);animation:sfIn .6s cubic-bezier(.34,1.56,.64,1) both}
      .start-wrap.settled .btn{box-shadow:none;transform:none;animation:sfSettle .7s cubic-bezier(.34,1.56,.64,1) both}
      @keyframes sfIn{from{opacity:0;transform:translateY(40px) scale(.9)}to{opacity:1;transform:translateY(0) scale(1.02)}}
      @keyframes sfSettle{0%{transform:translateY(-14px) scale(1.04)}55%{transform:translateY(5px) scale(.99)}100%{transform:none}}
      @media (prefers-reduced-motion:reduce){.start-wrap .btn{animation:none!important;transition:none}}`;
    document.head.appendChild(st);
  }
  if (!('IntersectionObserver' in window)) { wrap.classList.remove('floating'); wrap.classList.add('settled'); wrap.style.position = 'static'; return; }
  // العلامة اللي تحت الزرار: لما تظهر فوق منطقة الزرار العايم، يبقى الزرار وصل مكانه الأصلي
  startIO = new IntersectionObserver((es) => {
    const settled = es[0].isIntersecting;
    if (settled && !wrap.classList.contains('settled')) { wrap.classList.remove('floating'); wrap.classList.add('settled'); document.body.classList.remove('start-float'); }
    else if (!settled && !wrap.classList.contains('floating')) { wrap.classList.remove('settled'); wrap.classList.add('floating'); document.body.classList.add('start-float'); }
  }, { rootMargin: '0px 0px -16px 0px', threshold: 0 });
  startIO.observe(sent);
  document.body.classList.add('start-float');   // الزرار عايم من أول ما تدخل، فنرفع زرار الشات فوقه
  // لو الشاشة اتغيرت (بدأت لعبة مثلاً) والزرار اختفى: نرجّع زرار الشات مكانه
  clearInterval(startChk);
  startChk = setInterval(() => { if (!document.body.contains(wrap)) { document.body.classList.remove('start-float'); clearInterval(startChk); try { startIO && startIO.disconnect(); } catch (e) {} } }, 800);
}

async function addBot(code, currentPlayers) {
  if (Object.keys(currentPlayers).length >= 10) return;
  const { rtdb } = await initFirebase();
  const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  const botId = 'bot_' + Math.random().toString(36).substring(2, 9);
  // كمبيوتر باسم بشري وشخصية ثابتة ومستوى (القائد يقدر يغيّره من الكارت)
  const info = makeBot(Object.values(currentPlayers).map(p => p.name), Object.values(currentPlayers).filter(p => p.isBot).map(p => resolveBot(p).personalityId));
  const bot = {
    uid: botId, name: info.name, avatarId: 0, color: info.color, isBot: true,
    personality: info.personality, level: info.level,
    joinedAt: Date.now(), online: true, score: 0
  };
  await set(ref(rtdb, `rooms/${code}/players/${botId}`), bot);
  setTimeout(() => botSay(code, bot, 'greeting'), 1500 + Math.random() * 2000);
}

// القائد بيغيّر مستوى الكمبيوتر (سهل ← متوسط ← صعب ← عبقري ← سهل)
async function cycleBotLevel(code, botUid, current) {
  const next = LEVEL_ORDER[(LEVEL_ORDER.indexOf(current) + 1) % LEVEL_ORDER.length];
  try {
    const { rtdb } = await initFirebase();
    const { ref, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await set(ref(rtdb, `rooms/${code}/players/${botUid}/level`), next);
    Sound.click();
  } catch (e) { showToast('معرفناش نغيّر المستوى، جرّب تاني', 'error'); }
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
