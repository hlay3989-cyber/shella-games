// "واحدة بس" 1️⃣ (تعاونية): كل جولة لاعب بيخمّن كلمة سرية، والباقيين كل واحد يديله تلميح من كلمة واحدة.
// التلميحات المتكررة بتتشال تلقائي، والمخمّن بيشوف الباقي بس. صح = المخمّن +٢٥ ولكل تلميح اتحسب +١٠.
// الكلمة السرية متخزنة في مسار secrets (كل لاعب بيقرا بتاعه بس) عشان ما تظهرش للمخمّن. لاعبين حقيقيين بس (٣ على الأقل).
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';
import { CATALOG, CAT_IDS } from './catalog.js';
import { normAr } from '../content/banks/words.js';

const CLUE_MS = 40000, GUESS_MS = 30000, REVEAL_MS = 7000, FINAL_MS = 9000, GUESS_PTS = 25, CLUE_PTS = 10;
const key = (s) => { let k = normAr(String(s || '').trim()); if (k.length > 3 && k.startsWith('ال')) k = k.slice(2); return k; };
const ALLW = [...new Set(CAT_IDS.flatMap(c => CATALOG[c].items.map(i => i.ar)).filter(w => w && w.length <= 14))];

export function createJustOne(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, unsubSec = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null, mySecret = '', wordMem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, round) => { const p = String(raw || '').split('|'); return Number(p[0]) === round ? p.slice(1).join('|') : null; };
  const wmKey = (gid, r) => `${gid}:${r}`;

  // بيكتب حالة اللعبة + أسرار اللاعبين في تحديث واحد من الجذر
  async function rootWrite(gs, secrets, extra) {
    const { rtdb } = await initFirebase(); const { ref, update } = await import(DB);
    const up = {};
    Object.entries(gs).forEach(([k, v]) => { up[`rooms/${roomCode}/${k}`] = v; });
    Object.entries(secrets || {}).forEach(([u, v]) => { up[`secrets/${roomCode}/${u}`] = v; });
    Object.entries(extra || {}).forEach(([k, v]) => { up[`rooms/${roomCode}/${k}`] = v; });
    await update(ref(rtdb), up);
  }
  function roundSetup(gid, round, guesser, word) {
    wordMem[wmKey(gid, round)] = word;
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; });
    kit.participants().forEach(p => { if (p.uid !== guesser) sec[p.uid] = `${round}|${word}`; });
    return sec;
  }
  async function startIfNeeded(stateRef, get) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(kit.participants().map(p => p.uid)); const total = Math.min(5, ids.length), gid = Date.now();
    const words = shuffle(ALLW).slice(0, total), guessers = ids.slice(0, total);
    await rootWrite(G({ gid, phase: 'clue', round: 1, total, guessers, endsAt: now() + CLUE_MS }), roundSetup(gid, 1, guessers[0], words[0]), { 'gameState/wordsHint': null });
    wordMem.list = words; // احتياطي
  }
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/clues': null, 'gameState/cmap': null, 'gameState/result': null, 'gameState/word': null, 'gameState/revealEnds': null };

  async function getWord(st) {
    const k = wmKey(st.gid, st.round); if (wordMem[k]) return wordMem[k];
    if (st.guessers[st.round - 1] === myUid) return null;
    const { rtdb } = await initFirebase(); const { ref, get } = await import(DB);
    const s = await get(ref(rtdb, `secrets/${roomCode}/${myUid}`)); const v = tok(s.val(), st.round); if (v) wordMem[k] = v; return v;
  }
  async function toGuess(st) {
    const dk = `g:${st.gid}:${st.round}`; if (doneKey === dk) return; doneKey = dk;
    const word = await getWord(st), gz = st.guessers[st.round - 1];
    if (!word) { await writeRoom(roomCode, G({ phase: 'reveal', result: { skipped: true }, revealEnds: now() + 4000 })); return; }
    const wk = key(word), items = [], cnt = {};
    Object.entries(st.answers || {}).forEach(([u, raw]) => { const t = tok(raw, st.round); if (t === null || u === gz || !kit.live[u]) return; const c = t.trim().split(/\s+/)[0].slice(0, 20); if (!c) return; items.push([u, c, key(c)]); cnt[key(c)] = (cnt[key(c)] || 0) + 1; });
    const cmap = {}, ok = [];
    items.forEach(([u, c, k]) => { if (!k || k === wk || wk.includes(k) && k.length >= 3 || k.includes(wk)) cmap[u] = 'bad'; else if (cnt[k] > 1) cmap[u] = 'dup'; else { cmap[u] = 'ok'; ok.push(c); } });
    await writeRoom(roomCode, G({ phase: 'guess', clues: shuffle(ok), cmap, votes: null, endsAt: now() + GUESS_MS }));
  }
  async function toReveal(st) {
    const dk = `r:${st.gid}:${st.round}`; if (doneKey === dk) return; doneKey = dk;
    const word = await getWord(st), gz = st.guessers[st.round - 1];
    const g = tok((st.votes || {})[gz], st.round) || '', good = !!word && g && key(g) === key(word) && g !== '-';
    const add = {};
    if (good) { add[gz] = GUESS_PTS; Object.entries(st.cmap || {}).forEach(([u, s]) => { if (s === 'ok') add[u] = CLUE_PTS; }); }
    const last = st.round >= st.total; let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((x, y) => sc(y) - sc(x));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, p]) => { if (p && kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; });
    Object.assign(up, G({ phase: 'reveal', word, result: { guess: g === '-' ? '' : g, ok: !!good, add }, ranking, bonus, revealEnds: now() + REVEAL_MS }));
    await writeRoom(roomCode, up);
  }
  async function advance(st) {
    const dk = `a:${st.gid}:${st.round}`; if (doneKey === dk) return; doneKey = dk;
    if (st.round >= st.total) {
      const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; });
      await rootWrite(G({ phase: 'final', finalEnds: now() + FINAL_MS }), sec); return;
    }
    const n = st.round + 1, ws = wordMem.list || shuffle(ALLW), word = ws[n - 1] || shuffle(ALLW)[0];
    await rootWrite({ ...resetRound, ...G({ phase: 'clue', round: n, endsAt: now() + CLUE_MS }) }, roundSetup(st.gid, n, st.guessers[n - 1], word));
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const live = new Set(kit.participants().map(p => p.uid)), gz = (st.guessers || [])[st.round - 1];
    if (st.phase === 'clue') {
      const need = [...live].filter(u => u !== gz);
      if (!need.length || need.every(u => tok((st.answers || {})[u], st.round) !== null) || t >= st.endsAt) run(toGuess);
    } else if (st.phase === 'guess') {
      if (!live.has(gz) || tok((st.votes || {})[gz], st.round) !== null || t >= st.endsAt) run(toReveal);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#jo-timer'); if (!el || !state) return;
    const end = state.phase === 'reveal' ? state.revealEnds : state.endsAt, l = Math.max(0, Math.ceil(((end || 0) - now()) / 1000));
    el.textContent = state.phase === 'reveal' ? `الجاية بعد ${l}` : `⏱ ${l}`; el.style.color = state.phase !== 'reveal' && l <= 5 ? 'var(--danger,#ef4444)' : '';
  }
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#jo-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#jo-got'); if (g && state && kit && state.phase === 'clue') { const gz = state.guessers[state.round - 1]; g.textContent = `اتبعت: ${Object.keys(state.answers || {}).filter(u => u !== gz && tok(state.answers[u], state.round) !== null).length} من ${Math.max(0, kit.participants().length - 1)}`; }
  }
  async function dbSet(path, val) { const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/${path}`), val); }

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, gz = (st.guessers || [])[st.round - 1], amG = myUid === gz;
    const head = `<div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="jo-timer"></span></div>`;
    if (st.phase === 'clue') {
      const sent = tok((st.answers || {})[myUid], st.round), word = tok(mySecret, st.round);
      const sig = `c:${st.gid}:${st.round}:${amG}:${sent !== null}:${word || ''}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">المخمّن: ${nameOf(gz)}</h2>
        ${amG ? '<p class="muted">استنى الباقيين يكتبوا تلميحاتهم... 🙈 (ماتبصش على شاشة حد!)</p>'
          : word ? `<p class="small muted">الكلمة السرية:</p><div style="font-size:30px;font-weight:700;margin:6px 0;">${esc(word)}</div>
            ${sent !== null ? '<p class="success">✅ تلميحك اتبعت</p>' : '<p class="small muted">اكتب تلميح من كلمة واحدة بس — لو حد كتب زيك هيتشال التلميحين!</p><input id="jo-in" class="input" maxlength="20" placeholder="تلميحك..." autocomplete="off" style="text-align:center;"><button class="btn btn-primary btn-block mt-sm" id="jo-send">ابعت</button>'}`
          : '<p class="muted">بنجيب الكلمة...</p>'}
        <p class="muted small mt-md" id="jo-got"></p></div>`;
      refreshLive(); updateTimer();
      const inp = c.querySelector('#jo-in'), btn = c.querySelector('#jo-send');
      if (btn) { const go = () => { const v = inp.value.trim().split(/\s+/)[0]; if (!v) return; btn.disabled = true; dbSet(`answers/${myUid}`, `${st.round}|${v.slice(0, 20)}`); }; btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); }
      return;
    }
    if (st.phase === 'guess') {
      const sent = tok((st.votes || {})[myUid], st.round), cl = st.clues || [];
      const sig = `g:${st.gid}:${st.round}:${amG}:${sent !== null}`; if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      const chips = cl.length ? cl.map(x => `<span class="card" style="display:inline-block;padding:8px 14px;margin:4px;font-size:18px;">${esc(x)}</span>`).join('') : '<p class="muted">كل التلميحات اتلغت! خمّن بحظك 😅</p>';
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">${amG ? 'خمّن الكلمة!' : `${nameOf(gz)} بيخمّن...`}</h2>${chips}
        ${amG ? (sent !== null ? '<p class="success mt-md">✅ اتبعت</p>' : '<input id="jo-g" class="input mt-md" maxlength="30" placeholder="تخمينك..." autocomplete="off" style="text-align:center;"><button class="btn btn-primary btn-block mt-sm" id="jo-gs">خمّن</button><button class="btn btn-secondary btn-block mt-sm" id="jo-pass">عدّي</button>') : '<p class="muted mt-md">ادعي له 🤞</p>'}</div>`;
      updateTimer();
      const inp = c.querySelector('#jo-g'), btn = c.querySelector('#jo-gs'), pass = c.querySelector('#jo-pass');
      if (btn) { const go = () => { const v = inp.value.trim(); if (!v) return; btn.disabled = true; dbSet(`votes/${myUid}`, `${st.round}|${v.slice(0, 30)}`); }; btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); }
      if (pass) pass.addEventListener('click', () => { pass.disabled = true; dbSet(`votes/${myUid}`, `${st.round}|-`); });
      return;
    }
    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      const r = st.result || {};
      if (r.skipped) { c.innerHTML = `<div class="card center">${head}<p>حصلت مشكلة في الجولة دي — نعدّيها 😶</p></div>`; updateTimer(); return; }
      const cm = st.cmap || {}, add = r.add || {};
      const rows = Object.keys(cm).map(u => { const t = tok((st.answers || {})[u], st.round) || ''; const s = cm[u]; return `<div class="row justify-between" style="padding:4px 8px;"><span>${nameOf(u)}: <strong>${esc(t.trim().split(/\s+/)[0] || '')}</strong></span><span class="small muted">${s === 'ok' ? '✅' + (add[u] ? ` +${add[u]}` : '') : s === 'dup' ? '🚫 مكرر' : '🚫 ممنوع'}</span></div>`; }).join('');
      c.innerHTML = `<div class="card center">${head}<p class="small muted">الكلمة كانت</p><div style="font-size:30px;font-weight:700;">${esc(st.word || '')}</div>
        <p class="mt-sm ${r.ok ? 'success' : ''}">${nameOf(gz)} خمّن: <strong>${esc(r.guess || '— (عدّى)')}</strong> ${r.ok ? `🎉 +${add[gz] || 0}` : '❌'}</p></div><div class="card mt-md">${rows || '<p class="muted center">مفيش تلميحات</p>'}</div>`;
      updateTimer(); return;
    }
    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const bn = st.bonus && st.bonus[u]; return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span>${bn ? `<strong style="color:var(--success);">+${bn}</strong>` : ''}</div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2></div><div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="jo-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => refreshLive());
      const { rtdb } = await initFirebase(); const { ref, onValue, get } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      unsubSec = onValue(ref(rtdb, `secrets/${roomCode}/${myUid}`), (s) => { mySecret = s.val() || ''; if (state) { const c = content(); if (c) c.dataset.sig = ''; render(); } });
      if (kit.amHost()) await startIfNeeded(stateRef, get);
      unsub = onValue(stateRef, (snap) => { const st = snap.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); if (unsubSec) unsubSec(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
