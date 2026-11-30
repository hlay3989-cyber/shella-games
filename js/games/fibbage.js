import { initFirebase } from '../firebase-config.js';
import { showToast } from '../core/ui.js';
import { Sound } from '../core/sound.js';
import { generateQuestion } from '../content/questions-engine.js';
import { runBots } from '../bots/engine.js';

export function createFibbage(roomCode, myUid, players, isHost) {
  let unsub = null;
  const refPath = `rooms/${roomCode}/gameState`;

  return {
    async init(root, onEnd) {
      const { rtdb } = await initFirebase();
      const { ref, onValue } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
      { const c0 = root.querySelector('#room-content'); if (c0) c0.dataset.sig = ''; }

      if (isHost) {
        const stateRef = ref(rtdb, refPath);
        const { get, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
        const snap = await get(stateRef);
        if (!snap.exists()) {
          const q = generateQuestion('medium', [], { noMath: true });
          await set(stateRef, {
            phase: 'writing',
            round: 1,
            maxRounds: 3,
            question: q,
            answers: {},
            votes: {}
          });
        }
      }

      unsub = onValue(ref(rtdb, refPath), (snap) => {
        const state = snap.val();
        if (!state) return;
        runBots(roomCode, 'fib', state, players, isHost);
        renderGame(root, state, myUid, players, isHost, roomCode, onEnd);
      });
    },
    cleanup() {
      if (unsub) unsub();
    }
  };
}

function renderGame(root, state, myUid, players, isHost, roomCode, onEnd) {
  const content = root.querySelector('#room-content');
  const playerArray = Object.values(players);
  
  if (state.phase === 'writing') {
    const hasAnswered = state.answers && state.answers[myUid] !== undefined;
    
    // منرسمش الشاشة تاني إلا لو حاجة اتغيرت عندي (عشان الكيبورد ميقفلش)
    const sig = 'w' + state.round + ':' + (hasAnswered ? 1 : 0);
    if (content.dataset.sig !== sig) {
    content.dataset.sig = sig;
    content.innerHTML = `
      <div class="card center">
        <div class="tiny muted">الجولة ${state.round} من ${state.maxRounds}</div>
        <h2 class="page-title" style="font-size: 20px; margin: 16px 0;">${state.question.text}</h2>
        
        ${hasAnswered ? `
          <p class="success">تم إرسال إجابتك! مستنيين الباقي...</p>
          <div class="spinner" style="margin: 20px auto;"></div>
        ` : `
          <p class="small muted">اكتب إجابة كدابة عشان تخدع الشلة (أو اكتب الإجابة الصح لو عارفها)</p>
          <input id="fib-answer" class="input mt-md" maxlength="35" placeholder="إجابتك الكدابة..." autocomplete="off">
          <button class="btn btn-primary btn-block mt-md" id="btn-submit-fib">إرسال</button>
        `}
      </div>
    `;

    if (!hasAnswered) {
      content.querySelector('#btn-submit-fib').addEventListener('click', async () => {
        const val = content.querySelector('#fib-answer').value.trim();
        if (!val) return;
        const { rtdb } = await initFirebase();
        const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
        await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [myUid]: val });
        Sound.success();
      });
    }

    }

    if (isHost) {
      const humans = playerArray.filter(p => !p.isBot);
      const allAnswered = humans.every(p => state.answers && state.answers[p.uid]);
      
      if (allAnswered && humans.length > 0) {
        setTimeout(async () => {
          const allOptions = [state.question.correct, ...Object.values(state.answers)];
          const uniqueOptions = [...new Set(allOptions)].sort(() => 0.5 - Math.random());
          
          const { rtdb } = await initFirebase();
          const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
          await update(ref(rtdb, `rooms/${roomCode}/gameState`), {
            phase: 'voting',
            options: uniqueOptions
          });
        }, 1500);
      }
    }
  }

  if (state.phase === 'voting') {
    const hasVoted = state.votes && state.votes[myUid];
    
    // منرسمش الشاشة تاني إلا لو حاجة اتغيرت عندي
    const sig2 = 'v' + state.round + ':' + (hasVoted ? 1 : 0) + ':' + (state.options || []).join('|');
    if (content.dataset.sig !== sig2) {
    content.dataset.sig = sig2;
    content.innerHTML = `
      <div class="card">
        <h2 class="center" style="font-size: 18px;">${state.question.text}</h2>
        <p class="center tiny muted mt-sm">اختار الإجابة الصح</p>
        
        <div class="stack mt-md">
          ${state.options.map((opt, idx) => {
            const isMyAnswer = state.answers && state.answers[myUid] === opt;
            return `
              <button class="btn btn-secondary btn-block vote-opt" data-opt="${opt}" ${hasVoted || isMyAnswer ? 'disabled' : ''} style="${hasVoted === opt ? 'border-color: var(--primary);' : ''}">
                ${opt} ${isMyAnswer ? '(إجابتك)' : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    if (!hasVoted) {
      content.querySelectorAll('.vote-opt').forEach(btn => {
        btn.addEventListener('click', async () => {
          const opt = btn.dataset.opt;
          const { rtdb } = await initFirebase();
          const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
          await update(ref(rtdb, `rooms/${roomCode}/gameState/votes`), { [myUid]: opt });
          Sound.click();
        });
      });
    }

    }

    if (isHost) {
      const humans = playerArray.filter(p => !p.isBot);
      const validVoters = humans.filter(p => state.answers[p.uid] !== state.question.correct); 
      const allVoted = validVoters.every(p => state.votes && state.votes[p.uid]);

      if ((allVoted || validVoters.length === 0) && humans.length > 0) {
        setTimeout(async () => {
          const points = {};
          playerArray.forEach(p => points[p.uid] = 0);

          Object.entries(state.votes || {}).forEach(([voterUid, votedOpt]) => {
            if (votedOpt === state.question.correct) {
              points[voterUid] = (points[voterUid] || 0) + 20;
            } else {
              const fooledUid = Object.keys(state.answers).find(uid => state.answers[uid] === votedOpt);
              if (fooledUid && fooledUid !== voterUid) {
                points[fooledUid] = (points[fooledUid] || 0) + 10;
              }
            }
          });

          const { rtdb } = await initFirebase();
          const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
          const updates = {};
          Object.entries(points).forEach(([uid, pts]) => {
            if (!players[uid]) return; // لاعب خرج: منكتبش نقاط لمكانه
            const currentP = players[uid]?.score || 0;
            updates[`rooms/${roomCode}/players/${uid}/score`] = currentP + pts;
          });

          await update(ref(rtdb), updates);
          
          const nextRound = state.round + 1;
          if (nextRound > state.maxRounds) {
             await update(ref(rtdb, `rooms/${roomCode}/gameState`), { phase: 'finished' });
             if (isHost) onEnd();
          } else {
             const q = generateQuestion('medium', [state.question.id], { noMath: true });
             await update(ref(rtdb, `rooms/${roomCode}/gameState`), {
               phase: 'writing', round: nextRound, question: q, answers: null, votes: null, options: null
             });
          }
        }, 3000);
      }
    }
  }
        }
