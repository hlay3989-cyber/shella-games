// محرك الكمبيوتر: كل الحسابات على جهاز القائد بس.
// كل كمبيوتر ليه شخصية ومستوى ثابتين، بيفكر قبل ما يرد (تأخير واقعي)، وبيغلط غلطات بشرية،
// وبيكتب في الدردشة بأسلوبه ويرد على كلام اللاعبين.

import { resolveBot } from './personalities.js';
import { getPhrase, getReply } from './phrases.js';
import { initFirebase } from '../firebase-config.js';

const DB_URL = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const botTimers = new Map();   // عشان نفس الحركة ما تتنفذش مرتين
const lastSpoke = new Map();   // آخر مرة كل كمبيوتر اتكلم فيها

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rnd(arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- التفكير والدقة ----------

// وقت التفكير: حسب المستوى والشخصية وطول السؤال، وأحياناً بيتأخر زي البني آدم
function thinkDelay(bot, textLen = 0) {
  const { personality, level } = resolveBot(bot);
  const [a, b] = level.delay;
  let d = a + Math.random() * (b - a);
  d *= personality.speed;
  d += Math.min(textLen, 120) * 20;                         // وقت القراءة
  if (Math.random() < 0.15) d += 1500 + Math.random() * 2000; // لحظة تردد
  return Math.round(Math.min(d, 16000));
}

// احتمال الإجابة الصح (مفيش حد بيوصل 100% حتى العبقري)
function accuracyOf(bot) {
  const { personality, level } = resolveBot(bot);
  return clamp(level.acc + personality.accMod, 0.2, 0.95);
}

// الأرقام اللي الناس بتخمنها غالباً مدوّرة
function niceRound(v) {
  const step = v < 50 ? 1 : v < 200 ? 5 : v < 1000 ? 10 : v < 10000 ? 50 : 100;
  return Math.max(1, Math.round(v / step) * step);
}

// ---------- الدردشة ----------

export async function sendBotChat(roomCode, bot, text) {
  if (!text) return;
  const now = Date.now();
  if (now - (lastSpoke.get(bot.uid) || 0) < 2500) return; // مفيش رغي ورا بعض
  lastSpoke.set(bot.uid, now);
  try {
    const { rtdb } = await initFirebase();
    const { ref, push } = await import(DB_URL);
    await push(ref(rtdb, `rooms/${roomCode}/chat`), {
      uid: bot.uid,
      name: bot.name,
      text: String(text).slice(0, 200),
      avatarId: bot.avatarId || 0,
      color: bot.color || '#555',
      timestamp: Date.now()
    });
  } catch (e) { /* مش مشكلة لو الرسالة ماوصلتش */ }
}

// كمبيوتر بيقول جملة حسب الموقف
export function botSay(roomCode, bot, situation) {
  const { personalityId } = resolveBot(bot);
  return sendBotChat(roomCode, bot, getPhrase(situation, personalityId, bot.uid));
}

// واحد أو أكتر من الكمبيوتر يتفاعل مع موقف (بعد تأخير عشوائي) - الألعاب هتستخدمه
export function botsReact(roomCode, players, situation, max = 1) {
  const bots = shuffle(Object.values(players || {}).filter(p => p.isBot));
  let said = 0;
  for (const bot of bots) {
    if (said >= max) break;
    const { personality } = resolveBot(bot);
    if (Math.random() > personality.chat) continue;
    said++;
    setTimeout(() => botSay(roomCode, bot, situation), 600 + Math.random() * 3000);
  }
}

function maybeSay(roomCode, bot, situation, chance) {
  if (Math.random() > chance) return;
  setTimeout(() => botSay(roomCode, bot, situation), 500 + Math.random() * 2500);
}

// بيسمع الدردشة ويرد على كلام البشر (القائد بس). بيرجّع دالة بتوقف الاستماع.
export async function startBotChat(roomCode, ctx) {
  const { rtdb } = await initFirebase();
  const { ref, query, limitToLast, get, onChildAdded } = await import(DB_URL);
  const q = query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(1));

  // آخر رسالة موجودة دلوقتي: مش هنرد على القديم
  let lastKey = null;
  try { const s = await get(q); s.forEach(c => { lastKey = c.key; }); } catch (e) {}

  let stopped = false;
  const timers = new Set();

  const unsub = onChildAdded(q, (snap) => {
    if (stopped) return;
    if (lastKey && snap.key <= lastKey) return;
    const m = snap.val();
    if (!m || !m.text || String(m.uid).startsWith('bot_')) return;
    if (!ctx.isHost()) return;

    const bots = Object.values(ctx.getPlayers() || {}).filter(p => p.isBot && p.online !== false);
    if (!bots.length) return;

    const now = Date.now();
    let replied = 0;
    for (const bot of shuffle(bots)) {
      if (replied >= 2) break;
      if (now - (lastSpoke.get(bot.uid) || 0) < 6000) continue;
      const { personality, personalityId } = resolveBot(bot);
      const reply = getReply(m.text, bot.name, personalityId, bot.uid);
      if (!reply) continue;
      const chance = reply.direct ? 1 : Math.min(0.9, 0.25 + personality.chat * 0.5);
      if (Math.random() > chance) continue;
      replied++;
      const delay = 1200 + Math.random() * 2500 + Math.min(reply.text.length, 80) * 30; // وقت "الكتابة"
      const t = setTimeout(() => {
        timers.delete(t);
        if (!stopped && ctx.isHost()) sendBotChat(roomCode, bot, reply.text);
      }, delay);
      timers.add(t);
    }
  });

  return () => {
    stopped = true;
    try { if (typeof unsub === 'function') unsub(); } catch (e) {}
    timers.forEach(clearTimeout);
    timers.clear();
  };
}

// ---------- لعب الكمبيوتر ----------

export function runBots(roomCode, gameId, state, players, isHost) {
  if (!isHost) return;

  const bots = Object.values(players).filter(p => p.isBot);
  if (bots.length === 0) return;

  bots.forEach(bot => {
    const timerKey = `${roomCode}_${bot.uid}_${gameId}_${state.phase}_${state.round}`;
    if (botTimers.has(timerKey)) return;

    const textLen = (state.question && state.question.text ? state.question.text.length : 0);
    const delay = thinkDelay(bot, textLen);
    botTimers.set(timerKey, true);

    setTimeout(async () => {
      try { await executeBotAction(roomCode, gameId, state, bot); } catch (e) { console.warn('حركة الكمبيوتر فشلت:', e); }
    }, delay);
  });
}

async function executeBotAction(roomCode, gameId, state, bot) {
  const { rtdb } = await initFirebase();
  const { ref, update } = await import(DB_URL);
  const { personality, personalityId } = resolveBot(bot);
  const acc = accuracyOf(bot);
  const chat = personality.chat;

  // فبركها: بيكتب إجابة كدابة، وبعدين بيصوّت
  if (gameId === 'fib') {
    if (state.phase === 'writing') {
      const q = state.question || {};
      const existing = Object.values(state.answers || {}).map(String);
      // الإجابات الغلط من نفس نوع السؤال (أقرب لإجابة بني آدم)
      let pool = (q.options || []).filter(o => o !== q.correct && !existing.includes(o) && String(o).length <= 35);
      if (pool.length === 0) pool = ['مش عارف', 'حاجة غريبة', 'أكيد مش دي'].filter(o => o !== q.correct);
      await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [bot.uid]: pick(pool) });
      maybeSay(roomCode, bot, 'thinking', chat * 0.5);
    }

    if (state.phase === 'voting') {
      const q = state.question || {};
      const own = (state.answers || {})[bot.uid];
      const options = (state.options || []).filter(o => o !== own);
      if (options.length === 0) return;
      const wrong = options.filter(o => o !== q.correct);
      const smart = Math.random() < acc && options.includes(q.correct);
      const choice = smart ? q.correct : (wrong.length ? pick(wrong) : options[0]);
      await update(ref(rtdb, `rooms/${roomCode}/gameState/votes`), { [bot.uid]: choice });
      maybeSay(roomCode, bot, smart ? 'confident' : 'unsure', chat * 0.5);
    }
  }

  // قاتل الأسئلة
  if (gameId === 'killer') {
    if (state.phase === 'question') {
      const q = state.question;
      const wrong = q.options.filter(o => o !== q.correct);
      const smart = Math.random() < acc || wrong.length === 0;
      const choice = smart ? q.correct : pick(wrong);
      await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [bot.uid]: choice });
      maybeSay(roomCode, bot, smart ? 'confident' : 'unsure', chat * 0.4);
    }
  }

  // السعر الصح
  if (gameId === 'price') {
    if (state.phase === 'guessing') {
      const { level } = resolveBot(bot);
      const price = Number(state.item.price) || 100;
      // الغلط بيكبر مع قلة المستوى ومع جرأة الشخصية، وبيتوزع حوالين السعر الحقيقي
      const spread = level.noise * (1 + personality.risk * 0.6) * 1.6;
      const e = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
      const guess = niceRound(price * (1 + e * spread));
      await update(ref(rtdb, `rooms/${roomCode}/gameState/guesses`), { [bot.uid]: guess });
      maybeSay(roomCode, bot, Math.abs(e) < 0.3 ? 'confident' : 'unsure', chat * 0.4);
    }
  }
}
