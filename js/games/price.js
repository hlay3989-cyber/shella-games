import { initFirebase } from '../firebase-config.js';
import { PRICES } from '../content/banks/prices.js';
import { runBots } from '../bots/engine.js';

export function createPrice(roomCode, myUid, players, isHost) {
  let unsub = null;
  let settled = false;
  return {
    async init(root, onEnd) {
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
      
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      { const c0 = root.querySelector('#room-content'); if (c0) c0.dataset.sig = ''; }
      if (isHost) {
        const snap = await get(stateRef);
        if (!snap.exists()) {
          const item = PRICES[Math.floor(Math.random() * PRICES.length)];
          await set(stateRef, {
            phase: 'guessing', round: 1, item, guesses: {}
          });
        }
      }

      unsub = onValue(stateRef, (snap) => {
        const state = snap.val();
        if (!state) return;
        
        runBots(roomCode, 'price', state, players, isHost);
        
        const content = root.querySelector('#room-content');
        if (state.phase === 'guessing') {
          const hasGuessed = state.guesses && state.guesses[myUid];
          // منرسمش الشاشة تاني إلا لو حاجة اتغيرت عندي (عشان الكيبورد ميقفلش ويفضل اللي كتبته)
          const sig = 'g' + state.round + ':' + (hasGuessed ? 1 : 0);
          if (content.dataset.sig !== sig) {
          content.dataset.sig = sig;
          content.innerHTML = `
            <div class="card">
              <h2 class="center" style="font-size: 18px;">كام سعر: ${state.item.item}؟</h2>
              <div class="center muted small mt-sm">(السعر بالجنيه المصري)</div>
              
              ${hasGuessed ? `<p class="success center mt-md">تم التخمين! مستنيين الباقي...</p>` : `
                <input type="number" id="price-guess" class="input mt-md" placeholder="اكتب السعر التقريبي...">
                <button class="btn btn-primary btn-block mt-md" id="btn-submit-price">تخمين</button>
              `}
            </div>
          `;

          if (!hasGuessed) {
            content.querySelector('#btn-submit-price').addEventListener('click', async () => {
              const val = Number(content.querySelector('#price-guess').value);
              if (!val) return;
              const { rtdb } = await initFirebase();
              const { ref, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
              await update(ref(rtdb, `rooms/${roomCode}/gameState/guesses`), { [myUid]: val });
            });
          }

          }

          if (isHost && !settled) {
            const humans = Object.values(players).filter(p => !p.isBot);
            const guessesNow = state.guesses || {};
            if (humans.length > 0 && humans.every(p => guessesNow[p.uid])) {
              settled = true; // عشان النقاط تتحسب مرة واحدة بس
              setTimeout(async () => {
                const { rtdb } = await initFirebase();
                const { ref, update, set } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
                
                let closestUid = null;
                let minDiff = Infinity;
                Object.entries(state.guesses).forEach(([uid, guess]) => {
                  if (!players[uid]) return; // لاعب خرج: تخمينه مش بيتحسب
                  const diff = Math.abs(guess - state.item.price);
                  if (diff < minDiff) { minDiff = diff; closestUid = uid; }
                });

                if (closestUid && players[closestUid]) {
                  await set(ref(rtdb, `rooms/${roomCode}/players/${closestUid}/score`), (players[closestUid]?.score || 0) + 30);
                }
                
                await update(ref(rtdb, `rooms/${roomCode}/gameState`), { phase: 'reveal' });
                setTimeout(() => onEnd(), 4000);
              }, 1000);
            }
          }
        }

        if (state.phase === 'reveal' && content.dataset.sig !== 'reveal') {
          content.dataset.sig = 'reveal';
          content.innerHTML = `
            <div class="card center">
              <h2 class="page-title" style="font-size:20px;">${state.item.item}</h2>
              <p class="muted">السعر الصح: <strong style="color:var(--success); font-size:24px;">${state.item.price} جنيه</strong></p>
              <div class="spinner" style="margin:20px auto;"></div>
            </div>
          `;
        }
      });
    },
    cleanup() { if (unsub) unsub(); }
  };
                  }
