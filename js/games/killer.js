import { initFirebase } from '../firebase-config.js';
import { generateQuestion } from '../content/questions-engine.js';
import { runBots } from '../bots/engine.js';

export function createKiller(roomCode, myUid, players, isHost) {
  let unsub = null;
  return {
    async init(root, onEnd) {
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
      
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (isHost) {
        const snap = await get(stateRef);
        if (!snap.exists()) {
          const q = generateQuestion('medium', []);
          await set(stateRef, {
            phase: 'question', round: 1, question: q, answers: {}
          });
        }
      }

      unsub = onValue(stateRef, (snap) => {
        const state = snap.val();
        if (!state) return;
        
        runBots(roomCode, 'killer', state, players, isHost);
        
        const content = root.querySelector('#room-content');
        if (state.phase === 'question') {
          const hasAnswered = state.answers && state.answers[myUid];
          content.innerHTML = `
            <div class="card">
              <h2 class="center" style="font-size: 18px;">${state.question.text}</h2>
              <div class="stack mt-md">
                ${state.question.options.map(opt => `
                  <button class="btn btn-secondary btn-block opt-btn" data-opt="${opt}" ${hasAnswered ? 'disabled' : ''} style="${hasAnswered === opt ? 'background:var(--primary); color:#fff;' : ''}">
                    ${opt}
                  </button>
                `).join('')}
              </div>
            </div>
          `;

          if (!hasAnswered) {
            content.querySelectorAll('.opt-btn').forEach(btn => {
              btn.addEventListener('click', async () => {
                const { rtdb } = await initFirebase();
                const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
                await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [myUid]: btn.dataset.opt });
              });
            });
          }

          if (isHost) {
            const humans = Object.values(players).filter(p => !p.isBot);
            if (humans.every(p => state.answers[p.uid])) {
              setTimeout(async () => {
                const { rtdb } = await initFirebase();
                const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
                const updates = {};
                Object.entries(state.answers).forEach(([uid, ans]) => {
                  if (ans === state.question.correct) {
                    updates[`rooms/${roomCode}/players/${uid}/score`] = (players[uid]?.score || 0) + 15;
                  }
                });
                await update(ref(rtdb), updates);
                await update(ref(rtdb, `rooms/${roomCode}/gameState`), { phase: 'reveal' });
                setTimeout(() => {
                   onEnd();
                }, 3000);
              }, 1000);
            }
          }
        }

        if (state.phase === 'reveal') {
          content.innerHTML = `
            <div class="card center">
              <h2 class="success">الإجابة الصح: ${state.question.correct}</h2>
              <div class="spinner" style="margin:20px auto;"></div>
            </div>
          `;
        }
      });
    },
    cleanup() { if (unsub) unsub(); }
  };
                      }
