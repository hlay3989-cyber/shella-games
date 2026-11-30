// "قاتل الأسئلة": كل لاعب معاه ٤ قلوب ❤️. كل جولة سؤال: الإجابة الصح بتدّيك ١٥ نقطة،
// والغلط أو عدم الإجابة بيخسّرك قلب. اللي قلوبه تخلص بيطلع 💀. اللعبة بتخلص لما يفضل واحد
// (أو بعد ١٢ جولة). الأول بياخد +٣٠ والتاني +٢٠ والتالت +١٠. الأسئلة بتصعب مع الوقت.
import { initFirebase } from '../firebase-config.js';
import { generateQuestion } from '../content/questions-engine.js';
import { runBots, botsReact } from '../bots/engine.js';
import { DB, now, esc, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const LIVES = 4;
const ANSWER_MS = 18000;
const REVEAL_MS = 5000;
const FINAL_MS = 9000;
const MAX_ROUNDS = 12;
const CORRECT_PTS = 15;
const diffFor = (r) => (r <= 3 ? 'easy' : r <= 8 ? 'medium' : 'hard');
const hearts = (n) => (n > 0 ? '❤️'.repeat(n) : '💀');

export function createKiller(roomCode, myUid, players, isHost) {
  let kit = null;
  let unsub = null;
  let ticker = null;
  let state = null;
  let rootEl = null;
  let onEndRef = null;
  let busy = false;
  let settledKey = '';
  let advancedKey = '';
  let endedGid = null;

  const content = () => rootEl && rootEl.querySelector('#room-content');

  // ---------- القائد: بداية اللعبة ----------
  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const alive = {};
    Object.values(players || kit.live).forEach(p => { if (p && p.uid) alive[p.uid] = LIVES; });
    const q = generateQuestion('easy', []);
    await set(stateRef, {
      gid: Date.now(), phase: 'question', round: 1, question: q, used: [q.id],
      alive, startCount: Object.keys(alive).length, endsAt: now() + ANSWER_MS, answers: {}
    });
  }

  // ---------- القائد: حساب الجولة ----------
  async function settleRound(st) {
    const key = `${st.gid}:${st.round}`;
    if (settledKey === key) return;
    settledKey = key;
    const q = st.question;
    const alive = { ...(st.alive || {}) };
    const out = (st.out || []).slice();
    const result = {};
    const add = {};

    Object.keys(alive).forEach(uid => {
      if (!kit.live[uid]) { out.push(uid); delete alive[uid]; return; } // لاعب خرج من الغرفة
      const ans = (st.answers || {})[uid];
      const ok = ans === q.correct;
      result[uid] = { ans: ans === undefined ? null : ans, ok };
      if (ok) add[uid] = (add[uid] || 0) + CORRECT_PTS;
      else { alive[uid] -= 1; if (alive[uid] <= 0) { delete alive[uid]; out.push(uid); } }
    });

    const aliveIds = Object.keys(alive);
    const n0 = st.startCount || 1;
    const finished = aliveIds.length === 0 || (n0 >= 2 && aliveIds.length <= 1) || st.round >= MAX_ROUNDS;

    let ranking = null, bonus = null;
    if (finished) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      const survivors = aliveIds.sort((a, b) => (alive[b] - alive[a]) || (sc(b) - sc(a)));
      ranking = [...survivors, ...out.slice().reverse()].filter(uid => kit.live[uid]);
      if (n0 >= 2) {
        bonus = {};
        ranking.slice(0, 3).forEach((uid, i) => { bonus[uid] = END_BONUS[i]; add[uid] = (add[uid] || 0) + END_BONUS[i]; });
      }
    }

    const updates = {};
    Object.entries(add).forEach(([uid, pts]) => { if (kit.live[uid]) updates[`players/${uid}/score`] = (Number(kit.live[uid].score) || 0) + pts; });
    updates['gameState/phase'] = 'reveal';
    updates['gameState/alive'] = alive;
    updates['gameState/out'] = out.length ? out : null;
    updates['gameState/result'] = result;
    updates['gameState/finished'] = finished;
    updates['gameState/ranking'] = ranking;
    updates['gameState/bonus'] = bonus;
    updates['gameState/revealEnds'] = now() + REVEAL_MS;
    await writeRoom(roomCode, updates);

    // تعليق الكمبيوتر
    const bots = Object.values(kit.live).filter(p => p.isBot);
    const rightBot = bots.find(b => result[b.uid] && result[b.uid].ok);
    const wrongBot = bots.find(b => result[b.uid] && !result[b.uid].ok);
    if (rightBot && Math.random() < 0.5) setTimeout(() => botsReact(roomCode, { [rightBot.uid]: rightBot }, 'got_right', 1), 700);
    else if (wrongBot && Math.random() < 0.5) setTimeout(() => botsReact(roomCode, { [wrongBot.uid]: wrongBot }, 'got_wrong', 1), 700);
  }

  // ---------- القائد: الجولة اللي بعدها أو النهاية ----------
  async function advance(st) {
    const key = `${st.gid}:${st.round}`;
    if (advancedKey === key) return;
    advancedKey = key;
    if (st.finished) {
      await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS });
      return;
    }
    const next = st.round + 1;
    const q = generateQuestion(diffFor(next), st.used || []);
    await writeRoom(roomCode, {
      'gameState/phase': 'question', 'gameState/round': next, 'gameState/question': q,
      'gameState/used': [...(st.used || []), q.id], 'gameState/answers': null, 'gameState/result': null,
      'gameState/endsAt': now() + ANSWER_MS, 'gameState/revealEnds': null
    });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost() || busy) return;
    const st = state;
    const t = now();
    if (st.phase === 'question') {
      const need = kit.participants(st.alive);
      const a = st.answers || {};
      const allIn = need.length > 0 && need.every(p => a[p.uid] !== undefined);
      if (allIn || t >= st.endsAt) { busy = true; settleRound(st).finally(() => { busy = false; }); }
    } else if (st.phase === 'reveal') {
      if (t >= (st.revealEnds || 0)) { busy = true; advance(st).finally(() => { busy = false; }); }
    } else if (st.phase === 'final') {
      if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); }
    }
  }

  // ---------- الواجهة ----------
  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#kill-timer');
    if (!el || !state) return;
    const end = state.phase === 'question' ? state.endsAt : state.revealEnds;
    const left = Math.max(0, Math.ceil(((end || 0) - now()) / 1000));
    el.textContent = state.phase === 'question' ? `⏱ ${left}` : `الجاية بعد ${left}`;
    el.style.color = state.phase === 'question' && left <= 5 ? 'var(--danger, #ef4444)' : '';
  }

  function boardHtml(st) {
    const ids = [...Object.keys(st.alive || {}), ...(st.out || []).slice().reverse()];
    return ids.map(uid => {
      const p = kit.live[uid] || {};
      const lives = (st.alive || {})[uid] || 0;
      return `<div class="row justify-between" style="padding:5px 8px; border-radius:8px; ${uid === myUid ? 'background:var(--bg-elevated);' : ''} ${lives ? '' : 'opacity:.55;'}">
        <span>${esc(p.name || 'لاعب')}</span><span>${hearts(lives)}</span></div>`;
    }).join('');
  }
  function refreshLive() {
    if (!kit) return;
    const el = rootEl && rootEl.querySelector('#kill-board'); if (el && state) el.innerHTML = boardHtml(state);
    const r = rootEl && rootEl.querySelector('#kill-rank'); if (r) r.innerHTML = rankingHtml(kit, myUid);
    const got = rootEl && rootEl.querySelector('#kill-got');
    if (got && state && state.phase === 'question') got.textContent = `جاوبوا: ${Object.keys(state.answers || {}).length} من ${kit.participants(state.alive).length}`;
  }

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state;
    const myLives = (st.alive || {})[myUid] || 0;
    const playing = myLives > 0;

    if (st.phase === 'question') {
      const mine = (st.answers || {})[myUid];
      const sig = `q:${st.gid}:${st.round}:${mine === undefined ? '' : mine}:${playing ? 1 : 0}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const q = st.question;
      c.innerHTML = `
        <div class="card">
          <div class="row justify-between small muted"><span>الجولة ${st.round}</span><span id="kill-timer"></span></div>
          <div class="center mt-sm" style="font-size:22px;">${playing ? hearts(myLives) : '💀 خرجت من اللعبة'}</div>
          <h2 class="center mt-sm" style="font-size:19px;">${esc(q.text)}</h2>
          <div class="stack mt-md">
            ${q.options.map((opt, i) => `
              <button class="btn btn-secondary btn-block opt-btn" data-i="${i}" ${(!playing || mine !== undefined) ? 'disabled' : ''}
                style="${mine === opt ? 'background:var(--primary); color:#fff;' : ''}">${esc(opt)}</button>`).join('')}
          </div>
          <p class="center muted small mt-md" id="kill-got"></p>
          ${!playing ? '<p class="center muted small">بتتفرج على الباقي 👀</p>' : ''}
        </div>
        <div class="card mt-md"><div id="kill-board"></div></div>`;
      refreshLive(); updateTimer();
      if (playing && mine === undefined) {
        c.querySelectorAll('.opt-btn').forEach(btn => btn.addEventListener('click', async () => {
          c.querySelectorAll('.opt-btn').forEach(b => { b.disabled = true; });
          const { rtdb } = await initFirebase();
          const { ref, update } = await import(DB);
          await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [myUid]: q.options[Number(btn.dataset.i)] });
        }));
      }
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const res = st.result || {};
      const rows = Object.entries(res).map(([uid, r]) => {
        const p = kit.live[uid] || {};
        const lives = (st.alive || {})[uid] || 0;
        return `<div class="row justify-between" style="padding:6px 8px; border-radius:8px; ${uid === myUid ? 'background:var(--bg-elevated);' : ''}">
          <span>${r.ok ? '✅' : '❌'} ${esc(p.name || 'لاعب')}</span>
          <span class="small">${r.ok ? `<strong style="color:var(--success);">+${CORRECT_PTS}</strong>` : (r.ans === null ? 'ما جاوبش' : esc(r.ans))} ${hearts(lives)}</span></div>`;
      }).join('');
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round}</span><span id="kill-timer"></span></div>
          <h2 class="success mt-sm" style="font-size:19px;">الإجابة الصح: ${esc(st.question.correct)}</h2>
        </div>
        <div class="card mt-md">${rows || '<p class="muted center">محدش لسه في اللعبة</p>'}</div>
        ${st.finished ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer();
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(uid => kit.live[uid]);
      const winner = kit.live[rk[0]];
      const rows = rk.map((uid, i) => {
        const p = kit.live[uid] || {};
        const b = st.bonus && st.bonus[uid];
        return `<div class="row justify-between" style="padding:6px 8px; border-radius:8px; ${uid === myUid ? 'background:var(--bg-elevated);' : ''}">
          <span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${esc(p.name || 'لاعب')}</span>
          <span class="small">${hearts((st.alive || {})[uid] || 0)} ${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</span></div>`;
      }).join('');
      c.innerHTML = `
        <div class="card center">
          <h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>
          ${winner ? `<p style="font-size:18px;">الناجي: <strong>${esc(winner.name || '')}</strong> 🎉</p>` : ''}
        </div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="kill-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => refreshLive());
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);

      unsub = onValue(stateRef, (snap) => {
        const st = snap.val();
        if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st;
        if (st.phase === 'question') {
          // الكمبيوتر اللي لسه عايش بس هو اللي بيجاوب
          const aliveBots = {};
          Object.values(kit.live).forEach(p => { if (p && p.isBot && (st.alive || {})[p.uid]) aliveBots[p.uid] = p; });
          runBots(roomCode, 'killer', st, aliveBots, kit.amHost());
        }
        render();
      });
      ticker = setInterval(tick, 700);
    },
    cleanup() {
      if (unsub) unsub();
      clearInterval(ticker);
      if (kit) kit.dispose();
    }
  };
}
