// "حقيقتين وكدبة" 🤔: كل جولة لاعب واحد بيكتب ٣ جمل عن نفسه (٢ حقيقة و١ كدبة) والباقيين يخمنوا الكدبة.
// الجولة = لاعب. مين خمّن صح +١٥. صاحب الجمل +١٠ عن كل واحد ضحك عليه. آخر اللعبة +٣٠/+٢٠/+١٠.
// لاعبين حقيقيين بس (٣ على الأقل). ملحوظة: رقم الكدبة بيتخزن في إجابة اللاعب (مش مخفي تقنيًا)، ومش بيظهر في الشاشة.
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const WRITE_MS = 70000, VOTE_MS = 25000, REVEAL_MS = 8000, FINAL_MS = 9000, FOOL_PTS = 10, FIND_PTS = 15, SLEN = 26;

export function createTruth(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, round) => { const p = String(raw || '').split('|'); return Number(p[0]) === round ? p.slice(1) : null; };
  const clean = (s) => String(s || '').replace(/\|/g, ' ').trim().slice(0, SLEN);
  // answers/{uid} = round|lieIdx|s1|s2|s3
  const parseAns = (raw, round) => { const p = tok(raw, round); if (!p || p.length < 4) return null; const lie = Number(p[0]); const s = [p[1], p[2], p[3]]; if (![0, 1, 2].includes(lie) || s.some(x => !x.trim())) return null; return { lie, s }; };

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(kit.participants().map(p => p.uid)); const total = Math.min(5, ids.length);
    await set(stateRef, { gid: Date.now(), phase: 'write', round: 1, total, tellers: ids.slice(0, total), endsAt: now() + WRITE_MS });
  }
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/stm': null, 'gameState/result': null, 'gameState/revealEnds': null };

  async function toVote(st) {
    const key = `v:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const t = st.tellers[st.round - 1], a = parseAns((st.answers || {})[t], st.round);
    if (!a) { // اللاعب ما كتبش — نعدّي الجولة من غير نقط
      await writeRoom(roomCode, G({ phase: 'reveal', stm: null, result: { skipped: true, tally: [0, 0, 0], voters: {}, lie: -1, add: {} }, revealEnds: now() + 4000 })); return;
    }
    await writeRoom(roomCode, G({ phase: 'vote', stm: a.s, votes: null, endsAt: now() + VOTE_MS }));
  }
  async function toReveal(st) {
    const key = `r:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const t = st.tellers[st.round - 1], a = parseAns((st.answers || {})[t], st.round);
    const tally = [0, 0, 0], voters = {}, add = {}; let fooled = 0;
    Object.entries(st.votes || {}).forEach(([u, v]) => { const p = tok(v, st.round); const i = p ? Number(p[0]) : -1; if ([0, 1, 2].includes(i) && u !== t && kit.live[u]) { tally[i]++; voters[u] = i; if (i === a.lie) add[u] = FIND_PTS; else { fooled++; } } });
    if (fooled) add[t] = fooled * FOOL_PTS;
    const last = st.round >= st.total; let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((x, y) => sc(y) - sc(x));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, p]) => { if (p && kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; });
    Object.assign(up, G({ phase: 'reveal', result: { tally, voters, lie: a.lie, add }, ranking, bonus, revealEnds: now() + REVEAL_MS }));
    await writeRoom(roomCode, up);
  }
  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, G({ phase: 'final', finalEnds: now() + FINAL_MS })); return; }
    await writeRoom(roomCode, { ...resetRound, ...G({ phase: 'write', round: st.round + 1, endsAt: now() + WRITE_MS }) });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const live = new Set(kit.participants().map(p => p.uid));
    if (st.phase === 'write') {
      const tl = st.tellers[st.round - 1];
      if (!live.has(tl) || parseAns((st.answers || {})[tl], st.round) || t >= st.endsAt) run(toVote);
    } else if (st.phase === 'vote') {
      const tl = st.tellers[st.round - 1], voters = [...live].filter(u => u !== tl);
      if (!voters.length || voters.every(u => tok((st.votes || {})[u], st.round) !== null) || t >= st.endsAt) run(toReveal);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#tr-timer'); if (!el || !state) return;
    const end = state.phase === 'reveal' ? state.revealEnds : state.endsAt, l = Math.max(0, Math.ceil(((end || 0) - now()) / 1000));
    el.textContent = state.phase === 'reveal' ? `الجاية بعد ${l}` : `⏱ ${l}`; el.style.color = state.phase !== 'reveal' && l <= 5 ? 'var(--danger,#ef4444)' : '';
  }
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#tr-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#tr-got'); if (g && state && kit && state.phase === 'vote') g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).filter(u => tok(state.votes[u], state.round) !== null).length} من ${Math.max(0, kit.participants().length - 1)}`;
  }
  async function dbSet(path, val) { const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/${path}`), val); }

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, tl = (st.tellers || [])[st.round - 1];
    const head = `<div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="tr-timer"></span></div>`;

    if (st.phase === 'write') {
      const mine = myUid === tl, sent = !!parseAns((st.answers || {})[myUid], st.round);
      const sig = `w:${st.gid}:${st.round}:${mine}:${sent}`; if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:20px;margin:12px 0;">دور ${nameOf(tl)} 🎤</h2>
        ${mine ? (sent ? '<p class="success">✅ اتبعتت، استنى الباقيين يخمنوا...</p>' : `<p class="small muted">اكتب ٣ جمل عن نفسك: ٢ حقيقة و١ كدبة، واختار الكدبة. خليهم مقنعين! 😏</p>
          ${[0, 1, 2].map(i => `<div class="row" style="gap:8px;margin-top:8px;align-items:center;"><input type="radio" name="tr-lie" value="${i}" ${i === 2 ? 'checked' : ''} aria-label="دي الكدبة"><input class="input tr-s" maxlength="${SLEN}" placeholder="جملة ${i + 1}" autocomplete="off" style="flex:1;"></div>`).join('')}
          <p class="small muted mt-sm">🔘 علّم على الجملة اللي هي الكدبة</p><button class="btn btn-primary btn-block mt-sm" id="tr-send">ابعت</button>`)
          : `<p class="muted">${nameOf(tl)} بيكتب ٣ جمل... جهّز نفسك تكشف الكدبة 🕵️</p>`}</div>`;
      updateTimer();
      const btn = c.querySelector('#tr-send');
      if (btn) btn.addEventListener('click', () => {
        const s = [...c.querySelectorAll('.tr-s')].map(x => clean(x.value)); if (s.some(x => !x)) return;
        const lie = Number((c.querySelector('input[name=tr-lie]:checked') || {}).value);
        btn.disabled = true; dbSet(`answers/${myUid}`, `${st.round}|${lie}|${s.join('|')}`);
      });
      return;
    }
    if (st.phase === 'vote') {
      const mine = tok((st.votes || {})[myUid], st.round), mineQ = myUid === tl, my = mine ? Number(mine[0]) : -1;
      const sig = `v:${st.gid}:${st.round}:${my}:${mineQ}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">إيه الكدبة عند ${nameOf(tl)}؟ 🤥</h2>
        ${mineQ ? '<p class="muted">استنى الباقيين... وابقى ثابت 😎</p>' : ''}
        <div class="stack">${(st.stm || []).map((s, i) => `<button class="btn btn-secondary btn-block tr-v" data-i="${i}" ${(mine || mineQ) ? 'disabled' : ''} style="font-size:17px;padding:14px;${my === i ? 'background:var(--primary);color:#fff;' : ''}">${esc(s)}</button>`).join('')}</div>
        <p class="muted small mt-md" id="tr-got"></p></div>`;
      refreshLive(); updateTimer();
      if (!mine && !mineQ) c.querySelectorAll('.tr-v').forEach(x => x.addEventListener('click', () => { c.querySelectorAll('.tr-v').forEach(y => { y.disabled = true; }); dbSet(`votes/${myUid}`, `${st.round}|${x.dataset.i}`); }));
      return;
    }
    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      const r = st.result || {};
      if (r.skipped) { c.innerHTML = `<div class="card center">${head}<p>${nameOf(tl)} ما كتبش حاجة — نعدّي 😶</p></div>`; updateTimer(); return; }
      const a = parseAns((st.answers || {})[tl], st.round), t = r.tally || [0, 0, 0], add = r.add || {};
      const rows = (st.stm || []).map((s, i) => `<div class="card mt-md" style="${i === r.lie ? 'border:2px solid var(--danger,#ef4444);' : 'border:2px solid var(--success);'}"><div style="font-size:17px;">${i === r.lie ? '🤥 كدبة' : '✅ حقيقة'} — ${esc(s)}</div><div class="small muted">${t[i] || 0} صوّتوا ليها</div></div>`).join('');
      const mineAdd = add[myUid];
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;">الكدبة كانت عند ${nameOf(tl)}</h2>${add[tl] ? `<p class="success">${nameOf(tl)} ضحك على ${add[tl] / FOOL_PTS} لاعب (+${add[tl]})</p>` : '<p class="muted">محدش اتضحك عليه 🕵️</p>'}${mineAdd && myUid !== tl ? `<p class="success">لقطتها! +${mineAdd}</p>` : ''}</div>${rows}`;
      updateTimer(); return;
    }
    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const bn = st.bonus && st.bonus[u]; return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span>${bn ? `<strong style="color:var(--success);">+${bn}</strong>` : ''}</div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">أمهر محقق: <strong>${nameOf(rk[0])}</strong> 🕵️</p>` : ''}</div><div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="tr-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => refreshLive());
      const { rtdb } = await initFirebase(); const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => { const st = snap.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
