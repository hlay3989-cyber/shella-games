import { getRandomPersonality } from './personalities.js';
import { getPhrase } from './phrases.js';
import { initFirebase } from '../firebase-config.js';

// عشان نمنع البوت من إنه يرد مرتين في نفس المرحلة
const botTimers = new Map(); 

export function runBots(roomCode, gameId, state, players, isHost) {
  if (!isHost) return; // البوتات بتلعب من جهاز القائد بس

  const bots = Object.values(players).filter(p => p.isBot);
  if (bots.length === 0) return;

  bots.forEach(bot => {
    const timerKey = `${roomCode}_${bot.uid}_${gameId}_${state.phase}_${state.round}`;
    if (botTimers.has(timerKey)) return;

    const personality = getRandomPersonality();
    const delay = Math.floor(Math.random() * (personality.delay[1] - personality.delay[0] + 1)) + personality.delay[0];

    // هنشغل البوت بعد تأخير عشوائي يحاكي البشر
    const timer = setTimeout(async () => {
      botTimers.delete(timerKey);
      await executeBotAction(roomCode, gameId, state, bot, personality);
    }, delay);
    
    botTimers.set(timerKey, true);
  });
}

async function executeBotAction(roomCode, gameId, state, bot, personality) {
  const { rtdb } = await initFirebase();
  const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  if (gameId === 'fib') {
    if (state.phase === 'writing') {
      // البوت بيكتب إجابة كدابة
      const fakeAnswers = ['مش عارف', 'القاهرة', 'باريس', 'أكيد مش دي', 'إجابة عبيطة', 'الخرطوم', 'دبي'];
      const answer = fakeAnswers[Math.floor(Math.random() * fakeAnswers.length)];
      await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [bot.uid]: answer });
      if (Math.random() < personality.chatChance) sendBotChat(roomCode, bot, getPhrase('fib_thoughts'));
    }

    if (state.phase === 'voting') {
      // البوت بيختار إجابة (بنسخة من ذكائه، ممكن يختار الصح وممكن يختار غلط)
      const isSmart = Math.random() < personality.accuracy;
      let choice = state.question.correct;
      
      if (!isSmart || !state.options.includes(choice)) {
         const wrongOptions = state.options.filter(o => o !== state.question.correct);
         if (wrongOptions.length > 0) choice = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];
      }
      
      await update(ref(rtdb, `rooms/${roomCode}/gameState/votes`), { [bot.uid]: choice });
    }
  }

  if (gameId === 'killer') {
    if (state.phase === 'question') {
      const isSmart = Math.random() < personality.accuracy;
      let choice = isSmart ? state.question.correct : state.question.options[Math.floor(Math.random() * state.question.options.length)];
      await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [bot.uid]: choice });
    }
  }

  if (gameId === 'price') {
    if (state.phase === 'guessing') {
      // البوت بيخمن سعر قريب
      const noise = (Math.random() - 0.5) * (state.item.price * (1 - personality.accuracy));
      const guess = Math.max(1, Math.round(state.item.price + noise));
      await update(ref(rtdb, `rooms/${roomCode}/gameState/guesses`), { [bot.uid]: guess });
    }
  }
}

// دالة عشان البوت يكتب في الشات
export async function sendBotChat(roomCode, bot, text) {
  const { rtdb } = await initFirebase();
  const { ref, push } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  
  await push(ref(rtdb, `rooms/${roomCode}/chat`), {
    uid: bot.uid,
    name: bot.name,
    text: text,
    avatarId: bot.avatarId || 0,
    color: bot.color || '#555',
    timestamp: Date.now()
  });
        }
