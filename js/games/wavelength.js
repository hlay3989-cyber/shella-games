// "الموجة" 📊: كل جولة واحد (الملهم) بيشوف مكان سري على مقياس بين طرفين (مثلاً "بارد ↔ ساخن") ويكتب تلميح،
// والباقيين (والكمبيوتر) بيحطوا مؤشر فين تفتكروا المكان. كل ما تقرّب أكتر نقطك أكتر. الملهم بياخد متوسط نقط المخمّنين.
// المكان السري بيتخزن في مسار secrets (الملهم بس بيشوفه). الملهم دايماً لاعب حقيقي. ٤ جولات.
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS } from './kit.js';
import { rootWrite, dbSet, watchSecret, G, finalHtml, fillRank, endRanking, scoreUpdates, timerText } from './party.js';

const CLUE_MS = 40000, GUESS_MS = 25000, REVEAL_MS = 9000, FINAL_MS = 9000, ROUNDS = 4;
const PAIRS = [['بارد', 'ساخن'], ['رخيص', 'غالي'], ['وحش', 'حلو'], ['سهل', 'صعب'], ['مش مشهور', 'مشهور'], ['خطر', 'آمن'], ['مملّ', 'ممتع'], ['ضعيف', 'قوي'], ['قديم', 'جديد'], ['مالوش لازمة', 'ضروري'], ['صغير', 'كبير'], ['بطيء', 'سريع'], ['مقرف', 'لذيذ'], ['شكله وحش', 'شكله حلو'], ['هادي', 'صاخب'], ['عادي جداً', 'غريب جداً'], ['رسمي', 'غير رسمي'], ['مسموح', 'عيب'], ['بيتحب', 'بيتكره'], ['حقيقي', 'خيال'], ['مضحك', 'حزين'], ['لازم يتعمل', 'مش لازم أبداً'], ['فيلم مرعب', 'فيلم كوميدي'], ['أكل خفيف', 'أكل تقيل'], ['شغل شاق', 'شغل مريح']];
const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)));
const ptsOf = (d) => d <= 5 ? 30 : d <= 12 ? 20 : d <= 22 ? 10 : 0;
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;

export function createWavelength(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, unsubSec = null, ticker = null, state = null, rootEl = null, onEndRef = null, busy = false, doneKey = '', endedGid = null, mySecret = '', mem = {}, myVal = 50;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, r) => { const p = String(raw || '').split('|'); return Number(p[0]) === r ? p.slice(1).join('|') : null; };
  const humans = () => kit.participants().filter(p => !p.isBot).map(p => p.uid);

  function setup(gid, round, psy) {
    const target = 5 + Math.floor(Math.random() * 91); mem[`${gid}:${round}`] = target;
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; }); sec[psy] = `${round}|${target}`; return sec;
  }
  async function startIfNeeded(stateRef, get) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const hs = shuffle(humans()), gid = Date.now(), psys = Array.from({ length: ROUNDS }, (_, i) => hs[i % hs.length]), pairs = shuffle(PAIRS).slice(0, ROUNDS);
    await rootWrite(roomCode, G({ gid, phase: 'clue', round: 1, total: ROUNDS, psys, pairs, psy: psys[0], endsAt: now() + CLUE_MS }), setup(gid, 1, psys[0]));
  }
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/clue': null, 'gameState/result': null, 'gameState/target': null, 'gameState/revealEnds': null };

  async function toGuess(st) {
    const k = `g:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    const c = (tok((st.answers || {})[st.psy], st.round) || '').trim();
    if (!c) { await writeRoom(roomCode, G({ phase: 'reveal', result: { skipped: true }, revealEnds: now() + 4000 })); return; }
    await writeRoom(roomCode, G({ phase: 'guess', clue: c.slice(0, 60), votes: null, endsAt: now() + GUESS_MS }));
  }
  async function toReveal(st) {
    const k = `r:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    const target = mem[`${st.gid}:${st.round}`];
    if (target == null) { await writeRoom(roomCode, G({ phase: 'reveal', result: { skipped: true }, revealEnds: now() + 4000 })); return; }
    const guesses = {}, add = {};
    kit.participants().forEach(p => { if (p.uid === st.psy) return; if (p.isBot) guesses[p.uid] = clamp(target + gauss() * 14); else { const v = tok((st.votes || {})[p.uid], st.round); if (v !== null && v !== '' && !isNaN(Number(v))) guesses[p.uid] = clamp(Number(v)); } });
    let sum = 0, n = 0; Object.entries(guesses).forEach(([u, g]) => { const p = ptsOf(Math.abs(g - target)); add[u] = p; sum += p; n++; });
    if (n) add[st.psy] = Math.round(sum / n * 0.6);
    const last = st.round >= st.total; let ranking = null, bonus = null; if (last) { const r = endRanking(kit, add, END_BONUS); ranking = r.ranking; bonus = r.bonus; }
    await writeRoom(roomCode, { ...scoreUpdates(kit, add), ...G({ phase: 'reveal', target, result: { guesses, add }, ranking, bonus, revealEnds: now() + REVEAL_MS }) });
  }
  async function advance(st) {
    const k = `a:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    if (st.round >= st.total) { const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; }); await rootWrite(roomCode, G({ phase: 'final', finalEnds: now() + FINAL_MS }), sec); return; }
    const n = st.round + 1, ps = st.psys[n - 1], psy = kit.live[ps] && !kit.live[ps].isBot ? ps : humans()[0];
    await rootWrite(roomCode, { ...resetRound, ...G({ phase: 'clue', round: n, psy, endsAt: now() + CLUE_MS }) }, setup(st.gid, n, psy));
  }
  function tick() {
    updateTimer(); if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const live = new Set(kit.participants().map(p => p.uid));
    if (st.phase === 'clue') { if (t >= st.endsAt || tok((st.answers || {})[st.psy], st.round) !== null || !live.has(st.psy)) run(toGuess); }
    else if (st.phase === 'guess') { const need = [...live].filter(u => u !== st.psy && !(kit.live[u] || {}).isBot); if (!need.length || need.every(u => tok((st.votes || {})[u], st.round) !== null) || t >= st.endsAt) run(toReveal); }
    else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() { const el = rootEl && rootEl.querySelector('#wl-timer'); if (!el || !state) return; const r = timerText(state.phase === 'reveal' ? state.revealEnds : state.endsAt, state.phase === 'reveal', now); el.textContent = r.text; el.style.color = state.phase !== 'reveal' && r.l <= 5 ? 'var(--danger,#ef4444)' : ''; }
  const bar = (target, marks) => `<div style="position:relative;height:46px;margin:34px 6px 14px;border-radius:23px;background:linear-gradient(90deg,#3b82f6,#a855f7,#ef4444);">
    ${target != null ? `<div style="position:absolute;left:${Math.max(0, target - 22)}%;width:${Math.min(100, target + 22) - Math.max(0, target - 22)}%;top:0;bottom:0;background:rgba(255,255,255,.18);"></div><div style="position:absolute;left:${Math.max(0, target - 12)}%;width:${Math.min(100, target + 12) - Math.max(0, target - 12)}%;top:0;bottom:0;background:rgba(255,255,255,.28);"></div><div style="position:absolute;left:${Math.max(0, target - 5)}%;width:${Math.min(100, target + 5) - Math.max(0, target - 5)}%;top:0;bottom:0;background:rgba(255,255,255,.5);"></div><div style="position:absolute;left:${target}%;top:-8px;bottom:-8px;width:3px;background:#fff;"></div>` : ''}
    ${(marks || []).map(m => `<div style="position:absolute;left:${m.v}%;top:-26px;transform:translateX(-50%);font-size:11px;white-space:nowrap;">${m.l}<div style="width:2px;height:22px;background:${m.me ? '#fde047' : '#fff'};margin:0 auto;"></div></div>`).join('')}</div>`;
  const ends = (st) => { const p = (st.pairs || [])[st.round - 1] || ['', '']; return `<div class="row justify-between" style="font-size:15px;"><strong>◀ ${esc(p[0])}</strong><strong>${esc(p[1])} ▶</strong></div>`; };

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, amP = myUid === st.psy;
    const head = `<div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="wl-timer"></span></div>`;
    if (st.phase === 'clue') {
      const t = tok(mySecret, st.round), sent = tok((st.answers || {})[myUid], st.round), sig = `c:${st.gid}:${st.round}:${amP}:${t || ''}:${sent !== null}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">الملهم: ${nameOf(st.psy)} 💡</h2>${ends(st)}
        ${amP ? `${t !== null ? bar(Number(t)) : ''}<p class="small muted">دي مكان الهدف. اكتب تلميح (كلمة أو جملة قصيرة) يخلّيهم يقرّبوا منه من غير ما تقول الرقم:</p>${sent !== null ? '<p class="success">✅ اتبعت</p>' : '<input id="wl-in" class="input" maxlength="50" placeholder="تلميحك..." autocomplete="off" style="text-align:center;"><button class="btn btn-primary btn-block mt-sm" id="wl-send">ابعت</button>'}` : `<p class="muted mt-md">${nameOf(st.psy)} بيفكر في تلميح... 🤔</p>`}</div>`;
      updateTimer(); const inp = c.querySelector('#wl-in'), btn = c.querySelector('#wl-send');
      if (btn) { const go = () => { const v = inp.value.trim().replace(/\|/g, ' '); if (!v) return; btn.disabled = true; dbSet(roomCode, `answers/${myUid}`, `${st.round}|${v}`); }; btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); }
      return;
    }
    if (st.phase === 'guess') {
      const mine = tok((st.votes || {})[myUid], st.round), sig = `g:${st.gid}:${st.round}:${amP}:${mine !== null}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<p class="small muted">تلميح ${nameOf(st.psy)}:</p><div style="font-size:24px;font-weight:700;margin:6px 0;">${esc(st.clue || '')}</div>${ends(st)}
        ${amP ? '<p class="muted mt-md">إنت الملهم — استنى 🤞</p>' : mine !== null ? `<p class="success mt-md">✅ اتبعت (${esc(mine)})</p>` : '<input id="wl-r" type="range" min="0" max="100" value="50" style="width:100%;margin:22px 0 4px;"><div id="wl-v" class="small muted">50</div><button class="btn btn-primary btn-block mt-sm" id="wl-ok">ثبّت التخمين</button>'}</div>`;
      updateTimer(); const r = c.querySelector('#wl-r'), ok = c.querySelector('#wl-ok'), v = c.querySelector('#wl-v');
      if (r) { r.addEventListener('input', () => { myVal = Number(r.value); v.textContent = r.value; }); ok.addEventListener('click', () => { ok.disabled = true; r.disabled = true; dbSet(roomCode, `votes/${myUid}`, `${st.round}|${r.value}`); }); }
      return;
    }
    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig; const r = st.result || {};
      if (r.skipped) { c.innerHTML = `<div class="card center">${head}<p>الملهم ما كتبش تلميح — نعدّي 😶</p></div>`; updateTimer(); return; }
      const marks = Object.entries(r.guesses || {}).map(([u, v]) => ({ v, l: esc(((kit.live[u] || {}).name || '?').slice(0, 5)), me: u === myUid }));
      const rows = Object.entries(r.add || {}).sort((a, b) => b[1] - a[1]).map(([u, p]) => `<div class="row justify-between small" style="padding:3px 8px;"><span>${nameOf(u)}${u === st.psy ? ' 💡' : ''}</span><strong>+${p}</strong></div>`).join('');
      c.innerHTML = `<div class="card center">${head}<p class="small muted">التلميح: <strong>${esc(st.clue || '')}</strong></p>${ends(st)}${bar(st.target, marks)}</div><div class="card mt-md">${rows}</div>`; updateTimer(); return;
    }
    if (st.phase === 'final') { const sig = `f:${st.gid}`; if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = finalHtml(kit, st, myUid, 'wl-rank', 'خلصت اللعبة'); } fillRank(rootEl, 'wl-rank', kit, myUid); }
  }
  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => fillRank(rootEl, 'wl-rank', kit, myUid));
      const { rtdb } = await initFirebase(); const { ref, onValue, get } = await import(DB); const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      unsubSec = await watchSecret(roomCode, myUid, (v) => { mySecret = v; const c = content(); if (state && c) { c.dataset.sig = ''; render(); } });
      if (kit.amHost()) await startIfNeeded(stateRef, get);
      unsub = onValue(stateRef, (s) => { const st = s.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); if (unsubSec) unsubSec(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
