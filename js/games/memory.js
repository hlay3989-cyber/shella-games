// "الذاكرة": كروت مقلوبة، كل واحد بالدور يقلب كرتين. لو متشابهين ياخدهم (+١٠ نقط) ويلعب تاني، ولو مختلفين الدور يعدّي.
// لعبة واحدة: بتخلص لما كل الكروت تتجمّع. آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل (حسب عدد الأزواج).
// القائد هو اللي بيحسم (القلب، التطابق، الدور، الكمبيوتر). اللاعب بيكتب اختياره بس في gameState/answers/{uid}.
import { initFirebase } from '../firebase-config.js';
import { resolveBot } from '../bots/personalities.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const PAIR_PTS = 10, TURN_MS = 15000, HOLD_MS = 1200, FINAL_MS = 9000, MAX_GAME_MS = 600000;
const EMOJIS = ['🐶', '🐱', '🐰', '🦁', '🐸', '🐵', '🐼', '🦊', '🍎', '🍌', '🍉', '🍓', '⚽', '🚗', '⭐', '🎈', '🍕', '🎸'];

const validState = (st) => !!(st && st.gid && st.phase && Array.isArray(st.order) && st.order.length && Array.isArray(st.cards) && st.cards.length);

export function createMemory(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null, botMem = {}, seen = {}, seenGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    const ids = Object.values(players || kit.live).filter(p => p && p.uid).map(p => p.uid);
    const order = shuffle(ids);
    const pairs = order.length >= 4 ? 10 : 8;
    const cards = shuffle(shuffle(EMOJIS).slice(0, pairs).flatMap(e => [e, e]));
    await set(stateRef, { gid: Date.now(), phase: 'play', startedAt: now(), order, startCount: order.length, cards, matched: null, flipped: null, holdUntil: null, turn: order[0], t: 1, turnEnds: now() + TURN_MS, last: null });
  }

  const nextPlayer = (st, from) => {
    const ord = (st.order || []).filter(u => kit.live[u]);
    if (!ord.length) return null;
    const i = ord.indexOf(from);
    return ord[(i + 1 + ord.length) % ord.length] || ord[0];
  };
  const matchedCount = (st) => Object.keys(st.matched || {}).length;
  const pairsOf = (st) => { const c = {}; Object.values(st.matched || {}).forEach(u => { c[u] = (c[u] || 0) + 0.5; }); return c; };

  async function finish(st) {
    const c = pairsOf(st);
    const ranking = Object.keys(c).concat((st.order || []).filter(u => !(u in c))).filter(u => kit.live[u]);
    ranking.sort((a, b) => ((c[b] || 0) - (c[a] || 0)) || (((kit.live[b] || {}).score || 0) - ((kit.live[a] || {}).score || 0)));
    const bonus = {}; const up = {};
    if ((st.startCount || 1) >= 2) ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + END_BONUS[i]; });
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/ranking': ranking, 'gameState/bonus': Object.keys(bonus).length ? bonus : null, 'gameState/finalEnds': now() + FINAL_MS, 'gameState/flipped': null, 'gameState/holdUntil': null });
    await writeRoom(roomCode, up);
  }

  // اللاعب (أو الكمبيوتر) قلب كارت
  async function applyFlip(st, idx) {
    const flipped = (st.flipped || []).slice();
    if (!Number.isInteger(idx) || idx < 0 || idx >= st.cards.length || (st.matched || {})[idx] || flipped.includes(idx) || flipped.length >= 2) return;
    seen[idx] = st.cards[idx];
    flipped.push(idx);
    if (flipped.length === 1) { await writeRoom(roomCode, { 'gameState/flipped': flipped, 'gameState/turnEnds': now() + TURN_MS, 'gameState/answers': null }); return; }
    await writeRoom(roomCode, { 'gameState/flipped': flipped, 'gameState/holdUntil': now() + HOLD_MS, 'gameState/answers': null });
  }

  // بعد ما الكرتين فضلوا ظاهرين شوية: نحسم
  async function resolve(st) {
    const [a, b] = st.flipped, who = st.turn;
    if (st.cards[a] === st.cards[b]) {
      const matched = { ...(st.matched || {}), [a]: who, [b]: who };
      const up = { 'gameState/matched': matched, 'gameState/flipped': null, 'gameState/holdUntil': null, 'gameState/last': { uid: who, kind: 'match' }, 'gameState/turnEnds': now() + TURN_MS };
      if (kit.live[who]) up[`players/${who}/score`] = (Number(kit.live[who].score) || 0) + PAIR_PTS;
      await writeRoom(roomCode, up);
      if (Object.keys(matched).length >= st.cards.length) await finish({ ...st, matched });
    } else {
      const nxt = nextPlayer(st, who) || who;
      await writeRoom(roomCode, { 'gameState/flipped': null, 'gameState/holdUntil': null, 'gameState/turn': nxt, 'gameState/t': (st.t || 1) + 1, 'gameState/turnEnds': now() + TURN_MS, 'gameState/last': { uid: who, kind: 'miss' } });
    }
  }

  function botTurn(st) {
    const bot = kit.live[st.turn];
    if (!bot || !bot.isBot || st.holdUntil) return;
    const fl = st.flipped || [];
    const mk = `${st.gid}:${st.t}:${fl.length}:${matchedCount(st)}`;
    let m = botMem[bot.uid];
    if (!m || m.key !== mk) {
      const { level, personality } = resolveBot(bot);
      const acc = Math.min(0.95, Math.max(0.2, level.acc + personality.accMod));
      const wait = (1100 + Math.random() * 900) * personality.speed;
      m = botMem[bot.uid] = { key: mk, at: now() + wait, acc, done: false };
    }
    if (m.done || now() < m.at) return;
    m.done = true;
    const free = st.cards.map((_, i) => i).filter(i => !(st.matched || {})[i] && !fl.includes(i));
    let pick = null;
    if (fl.length === 1) {
      const want = st.cards[fl[0]];
      const known = free.find(i => seen[i] === want);
      if (known !== undefined && Math.random() < m.acc) pick = known;
      else { const unseen = free.filter(i => seen[i] === undefined); pick = (unseen.length ? unseen : free)[Math.floor(Math.random() * (unseen.length || free.length))]; }
    } else {
      const by = {}; free.forEach(i => { if (seen[i] !== undefined) (by[seen[i]] = by[seen[i]] || []).push(i); });
      const pairKnown = Object.values(by).find(a => a.length >= 2);
      if (pairKnown && Math.random() < m.acc) pick = pairKnown[0];
      else { const unseen = free.filter(i => seen[i] === undefined); pick = (unseen.length ? unseen : free)[Math.floor(Math.random() * (unseen.length || free.length))]; }
    }
    if (pick !== null && pick !== undefined) { busy = true; applyFlip(st, pick).finally(() => { busy = false; }); }
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.gid !== seenGid) { seenGid = st.gid; seen = {}; botMem = {}; }
    (st.flipped || []).forEach(i => { seen[i] = st.cards[i]; });
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase !== 'play' || busy) return;
    const run = (p) => { busy = true; p.finally(() => { busy = false; }); };

    if ((st.flipped || []).length === 2) { if (now() >= (st.holdUntil || 0)) run(resolve(st)); return; }
    if (now() - st.startedAt > MAX_GAME_MS) { run(finish(st)); return; }
    if (!kit.live[st.turn]) { run(writeRoom(roomCode, { 'gameState/flipped': null, 'gameState/turn': nextPlayer(st, st.turn) || st.turn, 'gameState/t': (st.t || 1) + 1, 'gameState/turnEnds': now() + TURN_MS })); return; }
    botTurn(st);
    if (busy) return;
    const raw = (st.answers || {})[st.turn];
    if (raw && String(raw).startsWith(`${st.t}:`)) {
      const idx = Number(String(raw).slice(String(st.t).length + 1));
      run(applyFlip(st, idx)); return;
    }
    if (now() >= (st.turnEnds || 0)) {
      run(writeRoom(roomCode, { 'gameState/flipped': null, 'gameState/turn': nextPlayer(st, st.turn) || st.turn, 'gameState/t': (st.t || 1) + 1, 'gameState/turnEnds': now() + TURN_MS, 'gameState/answers': null, 'gameState/last': { uid: st.turn, kind: 'skip' } }));
    }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#mm-timer');
    if (!el || !state || state.phase !== 'play') return;
    el.textContent = `⏱ ${Math.ceil(Math.max(0, ((state.turnEnds || 0) - now()) / 1000))}`;
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  function refreshLive() { const r = rootEl && rootEl.querySelector('#mm-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid); }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state;
    if (st.phase === 'play') {
      const mine = st.turn === myUid, fl = st.flipped || [], mt = st.matched || {};
      if (c.dataset.sig !== `g:${st.gid}`) {
        c.dataset.sig = `g:${st.gid}`;
        const cols = st.cards.length > 16 ? 5 : 4;
        c.innerHTML = `
          <div class="card center">
            <div class="row justify-between small muted"><span id="mm-pairs"></span><span id="mm-timer" style="font-size:18px;font-weight:700;"></span></div>
            <div id="mm-turn" style="font-weight:800;margin:6px 0;"></div>
            <div class="mm-grid" id="mm-grid" style="grid-template-columns:repeat(${cols},1fr)">
              ${st.cards.map((e, i) => `<button type="button" class="mm-card" data-i="${i}"><span class="mm-in"><span class="mm-back">❓</span><span class="mm-front">${e}</span></span></button>`).join('')}
            </div>
            <div class="small" id="mm-last" style="min-height:20px;margin-top:8px;"></div>
          </div>
          <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="mm-rank"></div></div>`;
        c.querySelector('#mm-grid').addEventListener('click', async (e) => {
          const b = e.target.closest('.mm-card'); if (!b || !state || state.phase !== 'play') return;
          const s = state, i = Number(b.dataset.i);
          if (s.turn !== myUid || (s.flipped || []).length >= 2 || (s.flipped || []).includes(i) || (s.matched || {})[i] || s.holdUntil) return;
          b.classList.add('up');
          const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
          set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${s.t}:${i}`);
        });
      }
      c.querySelectorAll('.mm-card').forEach((b) => {
        const i = Number(b.dataset.i), m = mt[i], up = fl.includes(i);
        b.classList.toggle('up', !!m || up); b.classList.toggle('done', !!m); b.classList.toggle('mine', m === myUid);
        b.disabled = !!m;
      });
      c.querySelector('#mm-pairs').textContent = `✅ ${Math.floor(matchedCount(st) / 2)} / ${st.cards.length / 2}`;
      c.querySelector('#mm-turn').innerHTML = mine ? '🎯 دورك! اقلب كارتين' : `الدور على <strong>${nameOf(st.turn)}</strong>...`;
      const l = st.last;
      c.querySelector('#mm-last').innerHTML = !l ? '' : l.kind === 'match' ? `<span class="success">🎉 ${nameOf(l.uid)} لقى زوج! +${PAIR_PTS}</span>` : l.kind === 'skip' ? `<span class="muted">⏰ ${nameOf(l.uid)} ضيّع دوره</span>` : '<span class="muted">مش متشابهين، الدور عدّى</span>';
      updateTimer(); refreshLive();
      return;
    }
    if (st.phase === 'final') {
      if (c.dataset.sig === `f:${st.gid}`) { refreshLive(); return; }
      c.dataset.sig = `f:${st.gid}`;
      const cnt = pairsOf(st);
      const rows = (st.ranking || []).filter(u => kit.live[u]).map((u, i) => { const b = st.bonus && st.bonus[u];
        return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span><span class="small">${cnt[u] || 0} زوج ${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</span></div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2></div><div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="mm-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => { refreshLive(); });
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => {
        const st = snap.val();
        if (!validState(st)) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st; render();
      });
      ticker = setInterval(tick, 400);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
