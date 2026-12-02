// "إنسايدر" 🤫 (للأصحاب اللي قاعدين مع بعض ويتكلموا): واحد "المُجيب" عارف الكلمة ومعروف للكل، وواحد "إنسايدر" سري عارف الكلمة كمان
// وبيوجّه الباقيين من غير ما يتكشف. الباقيين بيسألوا المُجيب أسئلة (أيوه/لأ) بالصوت، والمُجيب يدوس على اللي لقط الكلمة.
// بعدها الكل يصوّت مين الإنسايدر. جولتين. الأدوار (والكلمة) بتتخزن في مسار secrets (كل واحد بيقرا بتاعه بس).
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS } from './kit.js';
import { CATALOG, CAT_IDS } from './catalog.js';
import { rootWrite, dbSet, watchSecret, G, finalHtml, fillRank, endRanking, scoreUpdates, timerText } from './party.js';

const SHOW_MS = 9000, PLAY_MS = 110000, VOTE_MS = 30000, REVEAL_MS = 9000, FINAL_MS = 9000, ROUNDS = 2;
const ALLW = [...new Set(CAT_IDS.flatMap(c => CATALOG[c].items.map(i => i.ar)).filter(w => w && w.length <= 14))];

export function createInsider(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, unsubSec = null, ticker = null, state = null, rootEl = null, onEndRef = null, busy = false, doneKey = '', endedGid = null, mySecret = '';
  let mem = {}; // الأدوار في ذاكرة الهوست
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, r) => { const p = String(raw || '').split('|'); return Number(p[0]) === r ? p.slice(1).join('|') : null; };

  function setup(gid, round, master) {
    const ids = kit.participants().map(p => p.uid), others = ids.filter(u => u !== master);
    const insider = shuffle(others)[0], word = shuffle(ALLW)[0];
    mem[`${gid}:${round}`] = { master, insider, word };
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; });
    ids.forEach(u => { sec[u] = `${round}|${u === master ? 'M|' + word : u === insider ? 'I|' + word : 'C'}`; });
    return sec;
  }
  async function startIfNeeded(stateRef, get) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const masters = shuffle(kit.participants().map(p => p.uid)).slice(0, ROUNDS), gid = Date.now();
    await rootWrite(roomCode, G({ gid, phase: 'show', round: 1, total: masters.length, masters, master: masters[0], endsAt: now() + SHOW_MS }), setup(gid, 1, masters[0]));
  }
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/result': null, 'gameState/found': null, 'gameState/word': null, 'gameState/insider': null, 'gameState/revealEnds': null };

  async function toPlay(st) { const k = `p:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k; await writeRoom(roomCode, G({ phase: 'play', endsAt: now() + PLAY_MS })); }
  async function toVote(st) {
    const k = `v:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    const f = tok((st.answers || {})[st.master], st.round); const found = f && f !== '-' && kit.live[f] ? f : null;
    if (!found) { await finish(st, null); return; }
    await writeRoom(roomCode, G({ phase: 'vote', found, votes: null, endsAt: now() + VOTE_MS }));
  }
  async function finish(st, votes) {
    const m = mem[`${st.gid}:${st.round}`]; if (!m) { await writeRoom(roomCode, G({ phase: 'reveal', result: { skipped: true }, revealEnds: now() + 4000 })); return; }
    const tally = {}, voted = {}; let pts = {};
    if (votes) Object.entries(votes).forEach(([u, v]) => { const t = tok(v, st.round); if (t && kit.live[t] && kit.live[u] && t !== u) { tally[t] = (tally[t] || 0) + 1; voted[u] = t; } });
    let top = null, topN = 0, tie = false; Object.entries(tally).forEach(([u, n]) => { if (n > topN) { top = u; topN = n; tie = false; } else if (n === topN) tie = true; });
    const caught = !!votes && !tie && top === m.insider, add = {};
    if (votes) {
      if (caught) { Object.entries(voted).forEach(([u, t]) => { if (t === m.insider) add[u] = 20; }); add[st.master] = (add[st.master] || 0) + 10; }
      else { add[m.insider] = 40; }
    }
    const last = st.round >= st.total; let ranking = null, bonus = null;
    if (last) { const r = endRanking(kit, add, END_BONUS); ranking = r.ranking; bonus = r.bonus; }
    await writeRoom(roomCode, { ...scoreUpdates(kit, add), ...G({ phase: 'reveal', word: m.word, insider: m.insider, result: { found: !!votes, caught, tally, add }, ranking, bonus, revealEnds: now() + REVEAL_MS }) });
  }
  async function advance(st) {
    const k = `a:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    if (st.round >= st.total) { const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; }); await rootWrite(roomCode, G({ phase: 'final', finalEnds: now() + FINAL_MS }), sec); return; }
    const n = st.round + 1, mu = st.masters[n - 1];
    await rootWrite(roomCode, { ...resetRound, ...G({ phase: 'show', round: n, master: kit.live[mu] ? mu : kit.participants()[0].uid, endsAt: now() + SHOW_MS }) }, setup(st.gid, n, kit.live[mu] ? mu : kit.participants()[0].uid));
  }
  function tick() {
    updateTimer(); if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const live = new Set(kit.participants().map(p => p.uid));
    if (st.phase === 'show') { if (t >= st.endsAt) run(toPlay); }
    else if (st.phase === 'play') { if (t >= st.endsAt || tok((st.answers || {})[st.master], st.round) !== null || !live.has(st.master)) run(toVote); }
    else if (st.phase === 'vote') { if (t >= st.endsAt || [...live].every(u => tok((st.votes || {})[u], st.round) !== null)) run((s) => finish(s, s.votes || {})); }
    else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() { const el = rootEl && rootEl.querySelector('#in-timer'); if (!el || !state) return; const r = timerText(state.phase === 'reveal' ? state.revealEnds : state.endsAt, state.phase === 'reveal', now); el.textContent = r.text; el.style.color = state.phase !== 'reveal' && r.l <= 5 ? 'var(--danger,#ef4444)' : ''; }

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, role = tok(mySecret, st.round) || '', amM = myUid === st.master;
    const head = `<div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="in-timer"></span></div>`;
    const roleBox = () => amM ? `<p class="small muted">إنت <strong>المُجيب</strong> 🎤</p>${role.startsWith('M|') ? `<div style="font-size:30px;font-weight:700;">${esc(role.slice(2))}</div><p class="small muted">الكل عارف إنك المُجيب. جاوب أيوه / لأ / ممكن بس.</p>` : ''}`
      : role.startsWith('I|') ? `<p style="color:var(--danger,#ef4444);">🤫 إنت <strong>الإنسايدر</strong> — سرّي!</p><div style="font-size:30px;font-weight:700;">${esc(role.slice(2))}</div><p class="small muted">وجّه الباقيين بأسئلتك من غير ما يشكّوا فيك.</p>`
      : role === 'C' ? '<p>إنت <strong>لاعب عادي</strong> 🙂</p><p class="small muted">اسأل المُجيب أسئلة (أيوه/لأ) عشان توصل للكلمة، وراقب مين بيوجّه الكل!</p>' : '<p class="muted">...</p>';
    if (st.phase === 'show' || st.phase === 'play') {
      const found = tok((st.answers || {})[myUid], st.round);
      const sig = `s:${st.gid}:${st.round}:${st.phase}:${role}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      const picker = st.phase === 'play' && amM ? `<p class="small muted mt-md">لما حد يقول الكلمة صح، دوس عليه:</p><div class="stack">${kit.participants().filter(p => p.uid !== myUid).map(p => `<button class="btn btn-secondary btn-block in-f" data-u="${p.uid}">${esc(p.name)}</button>`).join('')}</div><button class="btn btn-secondary btn-block mt-sm in-f" data-u="-">محدش لقطها (خلّصنا)</button>` : '';
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">${st.phase === 'show' ? 'الأدوار اتوزعت 🎭' : 'اسألوا واعرفوا الكلمة! 🗣️'}</h2><p class="small muted">المُجيب: <strong>${nameOf(st.master)}</strong></p>${roleBox()}${picker}</div>`;
      updateTimer(); c.querySelectorAll('.in-f').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.in-f').forEach(x => { x.disabled = true; }); dbSet(roomCode, `answers/${myUid}`, `${st.round}|${b.dataset.u}`); }));
      return;
    }
    if (st.phase === 'vote') {
      const mine = tok((st.votes || {})[myUid], st.round), sig = `v:${st.gid}:${st.round}:${mine || ''}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">${nameOf(st.found)} لقط الكلمة! 🎉</h2><p>مين الإنسايدر في رأيك؟ 🕵️</p><div class="stack">${kit.participants().filter(p => p.uid !== myUid && p.uid !== st.master).map(p => `<button class="btn btn-secondary btn-block in-v" data-u="${p.uid}" ${mine ? 'disabled' : ''} style="${mine === p.uid ? 'background:var(--primary);color:#fff;' : ''}">${esc(p.name)}</button>`).join('')}</div></div>`;
      updateTimer(); if (!mine) c.querySelectorAll('.in-v').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.in-v').forEach(x => { x.disabled = true; }); dbSet(roomCode, `votes/${myUid}`, `${st.round}|${b.dataset.u}`); }));
      return;
    }
    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig; const r = st.result || {};
      if (r.skipped) { c.innerHTML = `<div class="card center">${head}<p>حصلت مشكلة في الجولة دي — نعدّيها 😶</p></div>`; updateTimer(); return; }
      c.innerHTML = `<div class="card center">${head}<p class="small muted">الكلمة كانت</p><div style="font-size:30px;font-weight:700;">${esc(st.word || '')}</div><p class="mt-sm">الإنسايدر كان: <strong>${nameOf(st.insider)}</strong> 🤫</p>
        <p class="mt-sm">${!r.found ? 'محدش لقط الكلمة ⏱️ — الكل خسر' : r.caught ? 'اتكشف! 🕵️ الفريق كسب' : 'ماتكشفش! 😈 الإنسايدر كسب'}</p>${r.add && r.add[myUid] ? `<p class="success">+${r.add[myUid]}</p>` : ''}</div>`; updateTimer(); return;
    }
    if (st.phase === 'final') { const sig = `f:${st.gid}`; if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = finalHtml(kit, st, myUid, 'in-rank', 'خلصت اللعبة'); } fillRank(rootEl, 'in-rank', kit, myUid); }
  }
  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => fillRank(rootEl, 'in-rank', kit, myUid));
      const { rtdb } = await initFirebase(); const { ref, onValue, get } = await import(DB); const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      unsubSec = await watchSecret(roomCode, myUid, (v) => { mySecret = v; const c = content(); if (state && c) { c.dataset.sig = ''; render(); } });
      if (kit.amHost()) await startIfNeeded(stateRef, get);
      unsub = onValue(stateRef, (s) => { const st = s.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); if (unsubSec) unsubSec(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
