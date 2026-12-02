// "الشفرة" 🔠 (Codenames): فريقين (أحمر/أزرق)، ٢٠ كارت كلمات. "قائد" كل فريق شايف الخريطة السرية ويدّي تلميحة (كلمة + رقم)
// والفريق يدوس على الكروت اللي يفتكرها بتاعتهم. كارت الفريق التاني أو المحايد = الدور يروح، وكارت القاتل ☠️ = فريقك يخسر.
// خريطة الكروت (للقائدين بس) في مسار secrets. لاعبين حقيقيين بس (٤ على الأقل).
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom } from './kit.js';
import { CATALOG, CAT_IDS } from './catalog.js';
import { normAr } from '../content/banks/words.js';
import { rootWrite, dbSet, watchSecret, G, finalHtml, fillRank, scoreUpdates, timerText } from './party.js';

const CLUE_MS = 45000, GUESS_MS = 50000, FINAL_MS = 10000, MAXT = 14, WIN_PTS = 40, LEAD_PTS = 10;
const ALLW = [...new Set(CAT_IDS.flatMap(c => CATALOG[c].items.map(i => i.ar)).filter(w => w && w.length <= 12 && !/\s/.test(w)))];
const TN = { R: '🔴 الأحمر', B: '🔵 الأزرق' }, TC = { R: '#ef4444', B: '#3b82f6' };

export function createCodenames(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, unsubSec = null, ticker = null, state = null, rootEl = null, onEndRef = null, busy = false, doneKey = '', endedGid = null, myKey = '', mem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, t) => { const p = String(raw || '').split('|'); return Number(p[0]) === t ? p.slice(1) : null; };
  const other = (t) => t === 'R' ? 'B' : 'R';
  const remaining = (st, t) => (mem.key || '').split('').filter((x, i) => x === t && !(st.rev || {})[i]).length;
  const remPub = (st, t) => (st.left || {})[t];

  async function startIfNeeded(stateRef, get) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(kit.participants().map(p => p.uid)), teams = {}; ids.forEach((u, i) => { teams[u] = i % 2 ? 'B' : 'R'; });
    const lead = { R: ids.find(u => teams[u] === 'R'), B: ids.find(u => teams[u] === 'B') };
    const first = Math.random() < 0.5 ? 'R' : 'B', words = shuffle(ALLW).slice(0, 20);
    const key = shuffle([...Array(first === 'R' ? 7 : 6).fill('R'), ...Array(first === 'B' ? 7 : 6).fill('B'), ...Array(6).fill('N'), 'A']).join('');
    mem = { key, words };
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; }); sec[lead.R] = key; sec[lead.B] = key;
    await rootWrite(roomCode, G({ gid: Date.now(), phase: 'clue', turn: 1, team: first, teams, lead, words, rev: {}, left: { R: first === 'R' ? 7 : 6, B: first === 'B' ? 7 : 6 }, clue: null, seen: {}, endsAt: now() + CLUE_MS }), sec);
  }
  const resetTurn = { 'gameState/answers': null, 'gameState/votes': null };

  async function nextTurn(st, rev, left) {
    const t = other(st.team), turn = st.turn + 1;
    if (turn > MAXT) { const w = left.R < left.B ? 'R' : left.B < left.R ? 'B' : 'draw'; await finish(st, w, rev, left, 'time'); return; }
    await writeRoom(roomCode, { ...resetTurn, ...G({ phase: 'clue', turn, team: t, clue: null, rev, left, guessesLeft: null, endsAt: now() + CLUE_MS }) });
  }
  async function toGuess(st) {
    const k = `g:${st.gid}:${st.turn}`; if (doneKey === k) return; doneKey = k;
    const a = tok((st.answers || {})[st.lead[st.team]], st.turn); const w = a && String(a[0] || '').trim(), n = a && Math.max(1, Math.min(9, Number(a[1]) || 1));
    if (!w) { await nextTurn(st, st.rev || {}, st.left); return; }
    await writeRoom(roomCode, G({ phase: 'guess', clue: { w, n }, guessesLeft: n + 1, endsAt: now() + GUESS_MS }));
  }
  async function handleTap(st) {
    const team = st.team, ops = Object.keys(st.teams).filter(u => st.teams[u] === team && u !== st.lead[team] && kit.live[u]);
    let best = null; const seen = { ...(st.seen || {}) };
    ops.forEach(u => { const p = tok((st.votes || {})[u], st.turn); if (!p) return; const ts = Number(p[0]); if (!(ts > (seen[u] || 0))) return; if (!best || ts < best.ts) best = { u, ts, v: p[1] }; });
    if (!best) return false;
    const k = `t:${st.gid}:${best.u}:${best.ts}`; if (doneKey === k) return false; doneKey = k;
    seen[best.u] = best.ts;
    if (best.v === 'end') { await nextTurn({ ...st, seen }, st.rev || {}, st.left); await writeRoom(roomCode, G({ seen })); return true; }
    const i = Number(best.v), rev = { ...(st.rev || {}) };
    if (!(i >= 0 && i < 20) || rev[i] || !mem.key) { await writeRoom(roomCode, G({ seen })); return true; }
    const type = mem.key[i]; rev[i] = type; const left = { ...st.left }; if (type === 'R' || type === 'B') left[type] = Math.max(0, left[type] - 1);
    if (type === 'A') { await finish({ ...st, seen }, other(team), rev, left, 'assassin'); return true; }
    if (left.R === 0 || left.B === 0) { await finish({ ...st, seen }, left.R === 0 ? 'R' : 'B', rev, left, 'done'); return true; }
    if (type === team && st.guessesLeft > 1) { await writeRoom(roomCode, G({ rev, left, seen, guessesLeft: st.guessesLeft - 1, endsAt: now() + 30000 })); return true; }
    await nextTurn({ ...st, seen }, rev, left); await writeRoom(roomCode, G({ seen })); return true;
  }
  async function finish(st, w, rev, left, why) {
    const add = {}; Object.keys(st.teams).forEach(u => { if (!kit.live[u]) return; if (w === 'draw') add[u] = 10; else if (st.teams[u] === w) add[u] = WIN_PTS + (st.lead[w] === u ? LEAD_PTS : 0); });
    const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0), ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; });
    await rootWrite(roomCode, G({ phase: 'final', winner: w, why, rev, left, key: mem.key || null, ranking, bonus: null, endsAt: now() + FINAL_MS, finalEnds: now() + FINAL_MS }), sec, scoreUpdates(kit, add));
  }
  function tick() {
    updateTimer(); if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn().catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    if (st.phase === 'clue') { if (!mem.key) { run(() => finish(st, 'draw', st.rev || {}, st.left, 'lost')); return; } if (t >= st.endsAt || tok((st.answers || {})[st.lead[st.team]], st.turn) !== null || !kit.live[st.lead[st.team]]) run(() => toGuess(st)); }
    else if (st.phase === 'guess') { if (t >= st.endsAt) run(() => nextTurn(st, st.rev || {}, st.left)); else run(async () => { await handleTap(st); }); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() { const el = rootEl && rootEl.querySelector('#cn-timer'); if (!el || !state) return; const r = timerText(state.endsAt, false, now); el.textContent = `⏱ ${r.l}`; el.style.color = r.l <= 5 ? 'var(--danger,#ef4444)' : ''; }

  function board(st, canTap) {
    const key = myKey || st.key || '';
    return `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px;">${st.words.map((w, i) => {
      const r = (st.rev || {})[i], kt = key[i];
      const bg = r ? (r === 'R' ? '#ef4444' : r === 'B' ? '#3b82f6' : r === 'A' ? '#111' : '#9ca3af') : 'var(--bg-elevated,#1a1f35)';
      const bd = !r && kt ? `3px solid ${kt === 'R' ? '#ef4444' : kt === 'B' ? '#3b82f6' : kt === 'A' ? '#000' : '#6b7280'}` : '3px solid transparent';
      return `<button class="btn cn-c" data-i="${i}" ${(!canTap || r) ? 'disabled' : ''} style="padding:10px 2px;font-size:13px;min-height:54px;background:${bg};color:${r ? '#fff' : 'inherit'};border:${bd};border-radius:10px;opacity:1;">${r === 'A' ? '☠️ ' : ''}${esc(w)}</button>`; }).join('')}</div>`;
  }
  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, myTeam = (st.teams || {})[myUid], amLead = st.lead && st.lead[myTeam] === myUid, curLead = st.lead && st.lead[st.team];
    const head = `<div class="row justify-between small muted"><span>الدور ${st.turn || ''} من ${MAXT}</span><span id="cn-timer"></span></div>`;
    const score = `<div class="row justify-between" style="margin:8px 0;"><span style="color:${TC.R};">🔴 باقي ${remPub(st, 'R')}</span><span style="color:${TC.B};">🔵 باقي ${remPub(st, 'B')}</span></div>`;
    const teamLine = `<p class="small muted">فريقك: <strong style="color:${TC[myTeam]};">${TN[myTeam] || ''}</strong>${amLead ? ' — إنت القائد 👑' : ''}</p>`;
    if (st.phase === 'clue') {
      const sent = tok((st.answers || {})[myUid], st.turn), mineTurn = st.team === myTeam, iLead = myUid === curLead;
      const sig = `c:${st.gid}:${st.turn}:${iLead}:${sent !== null}:${myKey}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}${score}${teamLine}<h2 class="page-title" style="font-size:18px;margin:6px 0;color:${TC[st.team]};">دور ${TN[st.team]}: القائد ${nameOf(curLead)} بيفكر في تلميحة... 💭</h2>
        ${iLead ? (sent !== null ? '<p class="success">✅ اتبعتت</p>' : '<p class="small muted">اكتب كلمة واحدة + عدد الكروت (من غير ما تكون من الكلمات على اللوحة):</p><div class="row" style="gap:8px;"><input id="cn-w" class="input" maxlength="20" placeholder="التلميحة" autocomplete="off" style="flex:1;text-align:center;"><input id="cn-n" class="input" type="number" min="1" max="9" value="1" style="width:70px;text-align:center;"></div><button class="btn btn-primary btn-block mt-sm" id="cn-send">ابعت</button>') : ''}</div><div class="card mt-md">${board(st, false)}</div>`;
      updateTimer(); const btn = c.querySelector('#cn-send');
      if (btn) btn.addEventListener('click', () => { const w = c.querySelector('#cn-w').value.trim().split(/\s+/)[0].replace(/\|/g, ''), n = Math.max(1, Math.min(9, Number(c.querySelector('#cn-n').value) || 1)); if (!w) return; if (st.words.some((x, i) => !(st.rev || {})[i] && normAr(x) === normAr(w))) { btn.textContent = 'التلميحة دي على اللوحة!'; return; } btn.disabled = true; dbSet(roomCode, `answers/${myUid}`, `${st.turn}|${w}|${n}`); });
      return;
    }
    if (st.phase === 'guess') {
      const canTap = st.team === myTeam && !amLead, sig = `g:${st.gid}:${st.turn}:${Object.values(st.rev || {}).filter(Boolean).length}:${canTap}:${myKey}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}${score}${teamLine}<h2 class="page-title" style="font-size:18px;margin:6px 0;color:${TC[st.team]};">${TN[st.team]}: <strong>${esc(st.clue.w)}</strong> — ${st.clue.n}</h2><p class="small muted">${canTap ? `دوس على الكارت اللي تفتكره بتاعكم (فاضل لك ${st.guessesLeft} محاولات)` : 'استنى الفريق يخمّن...'}</p>${board(st, canTap)}${canTap ? '<button class="btn btn-secondary btn-block mt-sm" id="cn-end">⏭️ كفاية كده (خلّص الدور)</button>' : ''}</div>`;
      updateTimer(); c.querySelectorAll('.cn-c').forEach(b => b.addEventListener('click', () => dbSet(roomCode, `votes/${myUid}`, `${st.turn}|${Date.now()}|${b.dataset.i}`)));
      const e = c.querySelector('#cn-end'); if (e) e.addEventListener('click', () => dbSet(roomCode, `votes/${myUid}`, `${st.turn}|${Date.now()}|end`));
      return;
    }
    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig !== sig) { c.dataset.sig = sig; const w = st.winner;
        c.innerHTML = finalHtml(kit, st, myUid, 'cn-rank', 'خلصت اللعبة', `<p style="font-size:18px;color:${TC[w] || 'inherit'};">${w === 'draw' ? '🤝 تعادل' : w === 'lost' ? '' : `${TN[w]} كسب!`}</p><p class="small muted">${st.why === 'assassin' ? '☠️ حد ضغط على كارت القاتل' : st.why === 'time' ? '⏱ الأدوار خلصت' : ''}</p>`) + `<div class="card mt-md">${board({ ...st, key: st.key }, false)}</div>`; }
      fillRank(rootEl, 'cn-rank', kit, myUid);
    }
  }
  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => fillRank(rootEl, 'cn-rank', kit, myUid));
      const { rtdb } = await initFirebase(); const { ref, onValue, get } = await import(DB); const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      unsubSec = await watchSecret(roomCode, myUid, (v) => { myKey = v || ''; const c = content(); if (state && c) { c.dataset.sig = ''; render(); } });
      if (kit.amHost()) await startIfNeeded(stateRef, get);
      unsub = onValue(stateRef, (s) => { const st = s.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); if (unsubSec) unsubSec(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
