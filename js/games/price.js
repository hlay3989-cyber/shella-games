// "السعر الصح": ٧ جولات. كل جولة منتج، والكل يخمّن سعره. الأقرب بياخد ٣٠، التاني ٢٠، التالت ١٠،
// ومن يقرّب لحد ٥٪ من السعر الصح بياخد ٥ زيادة. الكمبيوتر بيلعب ويعلّق، والنقاط بيحسبها القائد بس.
import { initFirebase } from '../firebase-config.js';
import { PRICES } from '../content/banks/prices.js';
import { runBots, botsReact } from '../bots/engine.js';
import { serverNow } from '../core/presence.js';
import { picHtml, hydrate } from '../images.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const TOTAL_ROUNDS = 7;
const GUESS_MS = 25000;      // وقت التخمين
const REVEAL_MS = 7000;      // وقت عرض النتيجة
const FINAL_MS = 9000;       // وقت الترتيب النهائي
const RANK_PTS = [30, 20, 10];
const CLOSE_BONUS = 5;       // لو الفرق أقل من ٥٪
const CLOSE_PCT = 0.05;

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// أرقام عربي (٠-٩) لإنجليزي، عشان التخمين يتقبل أي كيبورد
const toNum = (s) => Number(String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬,،\s]/g, '').replace('٫', '.'));
const fmt = (n) => { try { return Number(n).toLocaleString('ar-EG'); } catch (e) { return String(n); } };
const shuffle = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

export function createPrice(roomCode, myUid, players, isHost) {
  const unsubs = [];
  let ticker = null;
  let live = players || {};          // اللاعبين (وفيها النقاط الحالية)، بتتحدث لحظياً
  let hostUid = isHost ? myUid : null;
  let state = null;
  let settledKey = '';               // عشان نفس الجولة تتحسب مرة واحدة
  let advancedKey = '';
  let rootEl = null;
  let busy = false;

  const amHost = () => (hostUid ? hostUid === myUid : isHost);
  const content = () => rootEl && rootEl.querySelector('#room-content');

  function participants() {
    return Object.values(live).filter(p => p && p.uid && (p.isBot || p.online !== false));
  }

  // ---------- القائد: بداية اللعبة ----------
  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const order = shuffle(PRICES.map((_, i) => i)).slice(0, TOTAL_ROUNDS);
    await set(stateRef, {
      gid: Date.now(), phase: 'guessing', round: 1, total: TOTAL_ROUNDS,
      order, item: PRICES[order[0]], endsAt: serverNow() + GUESS_MS, guesses: {}
    });
  }

  // ---------- القائد: حساب الجولة ----------
  async function settleRound(st) {
    const key = `${st.gid}:${st.round}`;
    if (settledKey === key) return;
    settledKey = key;
    const { rtdb } = await initFirebase();
    const { ref, update } = await import(DB);

    const price = Number(st.item.price);
    const entries = Object.entries(st.guesses || {})
      .filter(([uid, g]) => live[uid] && Number(g) > 0)
      .map(([uid, g]) => ({ uid, guess: Number(g), diff: Math.abs(Number(g) - price) }))
      .sort((a, b) => a.diff - b.diff);

    const result = {};
    const updates = {};
    entries.forEach((e, i) => {
      let pts = RANK_PTS[i] || 0;
      if (e.diff <= price * CLOSE_PCT) pts += CLOSE_BONUS;
      result[e.uid] = { guess: e.guess, diff: e.diff, pts, rank: i + 1 };
      if (pts > 0) updates[`players/${e.uid}/score`] = (Number((live[e.uid] || {}).score) || 0) + pts;
    });
    updates['gameState/result'] = result;
    updates['gameState/phase'] = 'reveal';
    updates['gameState/revealEnds'] = serverNow() + REVEAL_MS;
    await update(ref(rtdb, `rooms/${roomCode}`), updates);

    // الكمبيوتر يعلّق
    const winner = entries[0] && entries[0].uid;
    if (winner && live[winner] && live[winner].isBot) setTimeout(() => botsReact(roomCode, { [winner]: live[winner] }, 'got_right', 1), 800);
    else if (winner) setTimeout(() => botsReact(roomCode, live, 'others_right', 1), 800);
  }

  // ---------- القائد: الجولة اللي بعدها أو النهاية ----------
  async function advance(st) {
    const key = `${st.gid}:${st.round}`;
    if (advancedKey === key) return;
    advancedKey = key;
    const { rtdb } = await initFirebase();
    const { ref, update } = await import(DB);
    if (st.round >= st.total) {
      await update(ref(rtdb, `rooms/${roomCode}/gameState`), { phase: 'final', finalEnds: serverNow() + FINAL_MS });
      return;
    }
    const next = st.round + 1;
    const item = PRICES[(st.order || [])[next - 1]] || PRICES[Math.floor(Math.random() * PRICES.length)];
    await update(ref(rtdb, `rooms/${roomCode}/gameState`), {
      phase: 'guessing', round: next, item, endsAt: serverNow() + GUESS_MS, guesses: null, result: null, revealEnds: null
    });
  }

  // ---------- القائد: المراقب (كل ثانية) ----------
  function tick() {
    updateTimer();
    if (!state || !amHost() || busy) return;
    const st = state;
    const now = serverNow();
    if (st.phase === 'guessing') {
      const need = participants();
      const g = st.guesses || {};
      const allIn = need.length > 0 && need.every(p => g[p.uid]);
      if (allIn || now >= st.endsAt) { busy = true; settleRound(st).finally(() => { busy = false; }); }
    } else if (st.phase === 'reveal') {
      if (now >= (st.revealEnds || 0)) { busy = true; advance(st).finally(() => { busy = false; }); }
    } else if (st.phase === 'final') {
      if (now >= (st.finalEnds || 0) && advancedKey !== 'end:' + st.gid) {
        advancedKey = 'end:' + st.gid;
        if (typeof onEndRef === 'function') onEndRef();
      }
    }
  }
  let onEndRef = null;

  // ---------- الواجهة ----------
  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#price-timer');
    if (!el || !state) return;
    const left = Math.max(0, Math.ceil(((state.phase === 'guessing' ? state.endsAt : state.phase === 'reveal' ? state.revealEnds : state.finalEnds) - serverNow()) / 1000));
    el.textContent = state.phase === 'guessing' ? `⏱ ${left} ثانية` : state.phase === 'reveal' ? `الجولة الجاية بعد ${left}` : '';
    if (state.phase === 'guessing') el.style.color = left <= 5 ? 'var(--danger, #ef4444)' : '';
  }

  function rankingHtml() {
    const list = Object.values(live).filter(p => p && p.uid).sort((a, b) => (b.score || 0) - (a.score || 0));
    return list.map((p, i) => `
      <div class="row justify-between" style="padding:6px 8px; border-radius:8px; ${p.uid === myUid ? 'background:var(--bg-elevated);' : ''}">
        <span>${i + 1}. ${esc(p.name || 'لاعب')}</span>
        <strong>${fmt(p.score || 0)}</strong>
      </div>`).join('');
  }
  function renderRanking() {
    const el = rootEl && rootEl.querySelector('#price-rank');
    if (el) el.innerHTML = rankingHtml();
  }

  function render() {
    const c = content();
    if (!c || !state) return;
    const st = state;
    const inGame = !!live[myUid];

    if (st.phase === 'guessing') {
      const mine = st.guesses && st.guesses[myUid];
      const sig = `g:${st.gid}:${st.round}:${mine ? 1 : 0}:${inGame ? 1 : 0}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const got = Object.keys(st.guesses || {}).length;
      c.innerHTML = `
        <div class="card">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="price-timer"></span></div>
          <div style="display:flex;justify-content:center;margin-top:8px;">${picHtml(st.item.item, { w: 170, h: 170, noName: true })}</div>
          <h2 class="center mt-sm" style="font-size:20px;">كام سعر: ${esc(st.item.item)}؟</h2>
          <div class="center muted small mt-sm">(السعر بالجنيه المصري)</div>
          ${!inGame ? `<p class="center muted mt-md">إنت متفرج في الجولة دي 👀</p>` : mine ? `
            <p class="success center mt-md">تخمينك: <strong>${fmt(mine)}</strong> جنيه. مستنيين الباقي...</p>
          ` : `
            <input type="text" inputmode="decimal" id="price-guess" class="input mt-md" placeholder="اكتب السعر التقريبي..." autocomplete="off">
            <button class="btn btn-primary btn-block mt-md" id="btn-submit-price">تخمين</button>
          `}
          <p class="center muted small mt-md" id="price-got"></p>
        </div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">الترتيب الحالي</div><div id="price-rank"></div></div>`;
      renderRanking(); updateTimer(); hydrate(c);
      if (inGame && !mine) {
        const input = c.querySelector('#price-guess');
        const submit = async () => {
          const val = toNum(input.value);
          if (!(val > 0) || val >= 1e9) { input.focus(); return; }
          c.querySelector('#btn-submit-price').disabled = true;
          const { rtdb } = await initFirebase();
          const { ref, update } = await import(DB);
          await update(ref(rtdb, `rooms/${roomCode}/gameState/guesses`), { [myUid]: Math.round(val) });
        };
        c.querySelector('#btn-submit-price').addEventListener('click', submit);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      }
      const gotEl = c.querySelector('#price-got');
      if (gotEl) gotEl.textContent = `خمّنوا: ${got} من ${participants().length}`;
      return;
    }

    // عدّاد "مين خمّن" بيتحدث من غير ما يعيد رسم الشاشة
    if (st.phase === 'guessing') return;

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) { renderRanking(); return; }
      c.dataset.sig = sig;
      const res = st.result || {};
      const rows = Object.entries(res).sort((a, b) => a[1].rank - b[1].rank).map(([uid, r]) => {
        const p = live[uid] || {};
        return `<div class="row justify-between" style="padding:6px 8px; border-radius:8px; ${uid === myUid ? 'background:var(--bg-elevated);' : ''}">
          <span>${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : ''} ${esc(p.name || 'لاعب')}</span>
          <span class="small">${fmt(r.guess)} <span class="muted">(فرق ${fmt(r.diff)})</span> ${r.pts ? `<strong style="color:var(--success);">+${r.pts}</strong>` : ''}</span>
        </div>`;
      }).join('') || '<p class="muted center">محدش خمّن في الوقت</p>';
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="price-timer"></span></div>
          <div style="display:flex;justify-content:center;margin-top:8px;">${picHtml(st.item.item, { w: 110, h: 110, noName: true })}</div>
          <h2 style="font-size:18px; margin-top:8px;">${esc(st.item.item)}</h2>
          <p class="muted">السعر الصح: <strong style="color:var(--success); font-size:26px;">${fmt(st.item.price)} جنيه</strong></p>
        </div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">الترتيب الحالي</div><div id="price-rank"></div></div>`;
      renderRanking(); updateTimer(); hydrate(c);
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const list = Object.values(live).filter(p => p && p.uid).sort((a, b) => (b.score || 0) - (a.score || 0));
      const top = list[0];
      c.innerHTML = `
        <div class="card center">
          <h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>
          ${top ? `<p style="font-size:18px;">الأول: <strong>${esc(top.name || '')}</strong> 🎉</p>` : ''}
        </div>
        <div class="card mt-md"><div id="price-rank"></div></div>`;
      renderRanking();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root;
      onEndRef = onEnd;
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      const c0 = content(); if (c0) c0.dataset.sig = '';

      // القائد الحالي (لو القائد اتغيّر في النص، اللي بعده يكمل)
      unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/meta/hostUid`), (s) => { hostUid = s.val() || hostUid; }));
      // النقاط واللاعبين لحظياً
      unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/players`), (s) => { live = s.val() || live; renderRanking(); }));

      if (amHost()) await startIfNeeded(stateRef, get, set);

      unsubs.push(onValue(stateRef, (snap) => {
        const st = snap.val();
        if (!st) { if (amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st;
        if (st.phase === 'guessing') {
          runBots(roomCode, 'price', st, live, amHost());
          // عدّاد المخمّنين
          const gotEl = rootEl && rootEl.querySelector('#price-got');
          if (gotEl) gotEl.textContent = `خمّنوا: ${Object.keys(st.guesses || {}).length} من ${participants().length}`;
        }
        render();
      }));

      ticker = setInterval(tick, 700);
    },
    cleanup() {
      unsubs.forEach(u => { try { u(); } catch (e) {} });
      clearInterval(ticker);
    }
  };
}
