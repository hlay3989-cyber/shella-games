// "الشطرنج": لاعبين اتنين (أبيض وأسود)، الباقي متفرجين. ممكن تلعب ضد صاحبك أو ضد الكمبيوتر (سهل/متوسط/صعب/عبقري).
// القائد هو اللي بيتحقق من الحركة ويطبّقها (الحركة لازم تكون قانونية). اللاعب بيكتب حركته بس في gameState/answers/{uid}.
// ساعة: ١٠ دقايق لكل لاعب. الفوز: كش مات / استسلام / وقت / انسحاب. التعادل: بات / تكرار / ٥٠ حركة / مفيش مواد كفاية.
import { initFirebase } from '../firebase-config.js';

// ستايل الشطرنج في ملف لوحده (css/chess.css): بنحمّله من هنا بنفسنا عشان مفيش حاجة تتنسى في index.html
(() => { try { if (document.getElementById('chess-css')) return; const l = document.createElement('link'); l.id = 'chess-css'; l.rel = 'stylesheet'; l.href = new URL('../../css/chess.css', import.meta.url).href + '?v=6'; document.head.appendChild(l); } catch (e) { /* مش مشكلة */ } })();
import { resolveBot } from '../bots/personalities.js';
import { DB, now, esc, shuffle, openKit, writeRoom } from './kit.js';
import { newPos, posFromState, stateFields, posKey, makeMove, legalMoves, inCheck, outcome, findKing, pickBotMove } from './chess-engine.js';

const CLOCK_MS = 600000, FINAL_MS = 12000;
const WIN_HUMAN = 50, DRAW_HUMAN = 15, WIN_BOT = { easy: 20, medium: 30, hard: 40, genius: 50 }, DRAW_BOT = 10;
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const glyph = (c) => GLYPH[c.toLowerCase()] + '︎';
const WHY = { mate: 'كش مات! ♚', stalemate: 'بات (تعادل)', draw50: 'تعادل (٥٠ حركة)', rep: 'تعادل (تكرار)', material: 'تعادل (مواد غير كافية)', resign: 'استسلام', time: 'خلص الوقت ⏰', left: 'الخصم انسحب' };
// قيم القطع (النقط): بيدق 1، حصان وفيل 3، رخ 5، وزير 9
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const sqn = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
const sqi = (n) => (8 - Number(n[1])) * 8 + 'abcdefgh'.indexOf(n[0]);
// الحركة بصيغة الشطرنج المكتوبة (SAN) عشان الـ PGN
function san(pos, m) {
  const p = pos.b[m.f], P = p.toUpperCase(); let r;
  if (m.fl === 'cast') r = m.t > m.f ? 'O-O' : 'O-O-O';
  else {
    const cap = pos.b[m.t] !== '.' || m.fl === 'ep';
    if (P === 'P') r = (cap ? 'abcdefgh'[m.f & 7] + 'x' : '') + sqn(m.t) + (m.p ? '=' + m.p.toUpperCase() : '');
    else {
      const oth = legalMoves(pos).filter(x => x.t === m.t && x.f !== m.f && pos.b[x.f] === p); let d = '';
      if (oth.length) { const sf = oth.some(x => (x.f & 7) === (m.f & 7)), sr = oth.some(x => (x.f >> 3) === (m.f >> 3)); d = !sf ? 'abcdefgh'[m.f & 7] : !sr ? String(8 - (m.f >> 3)) : sqn(m.f); }
      r = P + d + (cap ? 'x' : '') + sqn(m.t);
    }
  }
  const np = makeMove(pos, m);
  if (inCheck(np)) r += legalMoves(np).length ? '+' : '#';
  return r;
}
// ===== SF-BEGIN: محرك Stockfish (ملفين في js/vendor). لو مش موجودين أو فشلوا، بنرجع للمحرك القديم تلقائي =====
const SF_URL = new URL('../vendor/stockfish-19-lite-single.js', import.meta.url);
let sf = null, sfOk = false, sfFin = null, sfFails = 0, sfNext = 0, sfT0 = 0;
const fenOf = (pos) => {
  const rows = [];
  for (let r = 0; r < 8; r++) { let t = '', n = 0; for (let f = 0; f < 8; f++) { const c = pos.b[r * 8 + f]; if (c === '.') n++; else { if (n) { t += n; n = 0; } t += c; } } if (n) t += n; rows.push(t); }
  return `${rows.join('/')} ${pos.turn} ${pos.cast || '-'} ${pos.ep >= 0 ? sqn(pos.ep) : '-'} ${pos.half || 0} ${pos.full || 1}`;
};
// تحميل Stockfish في الخلفية: اللعب بيكمّل بالمحرك العادي لحد ما يجهز، ولو فشل بنفضل نحاول تاني كل شوية (من غير حد أقصى)
function sfWarm() {
  if (sf || Date.now() < sfNext) return;
  try {
    const w = new Worker(SF_URL); sf = w; sfOk = false; if (!sfT0) sfT0 = Date.now();
    w.onerror = () => { sf = null; sfOk = false; sfFails++; sfNext = Date.now() + Math.min(60000, 8000 * sfFails); if (sfFin) sfFin(null); };
    w.onmessage = (e) => { if (String(e.data) === 'uciok') sfOk = true; };
    w.postMessage('uci');
  } catch (e) { sf = null; sfFails++; sfNext = Date.now() + Math.min(60000, 8000 * sfFails); }
}
// level من 1 لـ 20 → Skill Level من 0 لـ 20. بيرجّع الحركة بصيغة e2e4 أو null لو المحرك لسه مش جاهز
function sfAsk(pos, level) {
  return new Promise((resolve) => {
    if (!sf || !sfOk) { sfWarm(); resolve(null); return; }
    const w = sf; let done = false, ready = false;
    const fin = (v) => { if (done) return; done = true; clearTimeout(to); sfFin = null; w.onmessage = null; resolve(v); };
    const to = setTimeout(() => { try { w.terminate(); } catch (e) {} sf = null; sfOk = false; sfFails++; sfNext = Date.now() + Math.min(60000, 8000 * sfFails); fin(null); }, 15000);
    sfFin = fin;
    const skill = Math.max(0, Math.min(20, Math.round((level - 1) * 20 / 19))), ms = 250 + level * 70;
    w.onmessage = (e) => {
      const l = String(e.data);
      if (l === 'readyok' && !ready) { ready = true; w.postMessage('position fen ' + fenOf(pos)); w.postMessage('go movetime ' + ms); }
      else if (l.startsWith('bestmove')) fin(l.split(' ')[1] || null);
    };
    w.postMessage('setoption name Skill Level value ' + skill); w.postMessage('isready');
  });
}
async function sfPick(pos, level) {
  const u = await sfAsk(pos, level); if (!u || u.length < 4) return null;
  const f = sqi(u.slice(0, 2)), t = sqi(u.slice(2, 4)), pr = u.slice(4, 5);
  return legalMoves(pos).find(x => x.f === f && x.t === t && (x.p || '') === pr) || null;
}
const sfLevelLocal = () => { try { return Number(localStorage.getItem('sf_lvl')) || 8; } catch (e) { return 8; } };
// ===== SF-END =====
// ===== مظهر + مستويات (إعدادات) =====
const LV = [[2, 'طفل 👶'], [5, 'مبتدئ غلبان 🙂'], [8, 'متوسط 😐'], [11, 'ذكي 🧠'], [14, 'محترف 💪'], [17, 'أستاذ كبير 🎓'], [19, 'عبقري 🔥'], [20, 'وحش 👹']];
const lvName = (n) => (LV.find(x => n <= x[0]) || LV[LV.length - 1])[1];
const TMS = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60];
const THEMES = [['purple', 'بنفسجي', '#f1eef9', '#6b5bb0'], ['green', 'أخضر', '#eeeed2', '#769656'], ['wood', 'خشب', '#f0d9b5', '#b58863'], ['blue', 'أزرق', '#dee3e6', '#8ca2ad'], ['dark', 'غامق', '#9aa0a6', '#4b5057']];
const PCS = [['classic', 'كلاسيك', '#ffffff', '#14141c'], ['gold', 'ذهبي وأسود', '#ffd54a', '#1b1b1b'], ['ivory', 'عاجي وبني', '#fff3d6', '#5a3a1c'], ['ice', 'أزرق وأحمر', '#bfe3ff', '#b3202a']];
const lk = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const lkSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const applyLook = (c) => { if (c) { c.dataset.th = lk('ch_th', 'purple'); c.dataset.pc = lk('ch_pc', 'classic'); } };
const lookHtml = () => `<div class="ch-lk"><div class="small muted">شكل الرقعة (ليك إنت بس)</div><div class="ch-chips">${THEMES.map(t => `<button type="button" class="ch-chip ${lk('ch_th', 'purple') === t[0] ? 'on' : ''}" data-lt="${t[0]}"><i style="background:linear-gradient(90deg,${t[2]} 50%,${t[3]} 50%)"></i>${t[1]}</button>`).join('')}</div>
  <div class="small muted" style="margin-top:6px">لون القطع (ليك إنت بس)</div><div class="ch-chips">${PCS.map(t => `<button type="button" class="ch-chip ${lk('ch_pc', 'classic') === t[0] ? 'on' : ''}" data-lp="${t[0]}"><i style="background:linear-gradient(90deg,${t[2]} 50%,${t[3]} 50%)"></i>${t[1]}</button>`).join('')}</div></div>`;
function bindLook(root, c) {
  root.querySelectorAll('[data-lt]').forEach(b => b.addEventListener('click', () => { lkSet('ch_th', b.dataset.lt); applyLook(c); root.querySelectorAll('[data-lt]').forEach(x => x.classList.toggle('on', x === b)); }));
  root.querySelectorAll('[data-lp]').forEach(b => b.addEventListener('click', () => { lkSet('ch_pc', b.dataset.lp); applyLook(c); root.querySelectorAll('[data-lp]').forEach(x => x.classList.toggle('on', x === b)); }));
}
const LVC = [[2, 'طفل', '👶'], [5, 'مبتدئ', '🙂'], [8, 'متوسط', '😐'], [11, 'ذكي', '🧠'], [14, 'محترف', '💪'], [17, 'أستاذ', '🎓'], [19, 'عبقري', '🔥'], [20, 'وحش', '👹']];
const lvSel = (v) => (LVC.find(x => v <= x[0]) || LVC[LVC.length - 1])[0];
const lvHtml = (v) => `<div class="ch-lvs"><div class="small muted">🤖 قوة الذكاء الاصطناعي</div><div class="ch-lvg">${LVC.map(([n, t, e]) => `<button type="button" class="ch-lvc ${lvSel(v) === n ? 'on' : ''}" data-v="${n}"><span>${e}</span><b>${t}</b></button>`).join('')}</div></div>`;
function bindLevel(root, onChange) {
  root.querySelectorAll('.ch-lvc').forEach(b => b.addEventListener('click', () => {
    root.querySelectorAll('.ch-lvc').forEach(x => x.classList.toggle('on', x === b));
    const v = Number(b.dataset.v); lkSet('sf_lvl', String(v)); onChange(v);
  }));
}
const validState = (st) => !!(st && st.gid && st.phase && (st.phase === 'pick' || (st.board && st.white && st.black && st.clock)));
const levelOf = (bot) => { const a = (resolveBot(bot).level || {}).acc || 0.65; return a < 0.55 ? 'easy' : a < 0.75 ? 'medium' : a < 0.88 ? 'hard' : 'genius'; };

export function createChess(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null, botMem = {}, epoch = 0;
  let sel = null, promo = null, builtKey = null;
  let pending = null, premove = null, drag = null, prevBoard = null, skipAnim = false;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const sideUid = (st, t) => (t === 'w' ? st.white : st.black);

  const startFields = (white, black, ms) => { const CLK = ms || CLOCK_MS; const pos = newPos(); return { phase: 'play', white, black, startedAt: now(), ...stateFields(pos), ply: 0, last: null, clock: { w: CLK, b: CLK }, turnStart: now(), hist: [posKey(pos)], check: null, result: null }; };
  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    const all = Object.values(players || kit.live).filter(p => p && p.uid);
    if (all.length < 2) return;
    const humans = shuffle(all.filter(p => !p.isBot)), bots = shuffle(all.filter(p => p.isBot));
    const two = all.length === 2 ? shuffle(humans.concat(bots).slice(0, 2).map(p => p.uid)) : ['', ''];
    await set(stateRef, { gid: Date.now(), phase: 'pick', white: two[0], black: two[1], sf: sfLevelLocal(), tm: 10 });
  }

  // نقط الفوز/التعادل
  function awards(st, winner) {
    const a = {}; const bot = (u) => kit.live[u] && kit.live[u].isBot;
    const both = [st.white, st.black];
    if (winner) {
      const loser = winner === st.white ? st.black : st.white;
      if (!bot(winner)) a[winner] = bot(loser) ? (WIN_BOT[levelOf(kit.live[loser])] || 30) : WIN_HUMAN;
    } else both.forEach(u => { if (!bot(u)) a[u] = bot(sideUid(st, u === st.white ? 'b' : 'w')) ? DRAW_BOT : DRAW_HUMAN; });
    return a;
  }
  function finalFields(st, winner, why) {
    const add = awards(st, winner), up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    return { ...up, 'gameState/phase': 'final', 'gameState/result': { winner: winner || null, why, add }, 'gameState/finalEnds': now() + FINAL_MS, 'gameState/answers': null };
  }
  const finishWin = (st, winner, why) => writeRoom(roomCode, finalFields(st, winner, why));

  async function applyMove(st, m, eng) {
    const pos = posFromState(st), np = makeMove(pos, m);
    const clock = { ...st.clock }; clock[st.turn] = Math.max(0, clock[st.turn] - (now() - st.turnStart));
    const hist = [...(st.hist || []), posKey(np)].slice(-120);
    const capCh = m.fl === 'ep' ? (st.turn === 'w' ? 'p' : 'P') : pos.b[m.t];
    const mvs = (st.mv ? st.mv + ' ' : '') + sqn(m.f) + sqn(m.t) + (m.p || '');
    const out = outcome(np, hist);
    const up = { ...Object.fromEntries(Object.entries(stateFields(np)).map(([k, v]) => ['gameState/' + k, v])), 'gameState/ply': (st.ply || 0) + 1, 'gameState/last': [m.f, m.t], 'gameState/clock': clock, 'gameState/turnStart': now(), 'gameState/hist': hist, 'gameState/answers': null, 'gameState/check': inCheck(np) ? 1 : null, 'gameState/mv': mvs, ...(eng ? { 'gameState/eng': eng } : {}), 'gameState/redo': null, 'gameState/rdn': null, 'gameState/ask': null, 'gameState/cap': (st.cap || '') + (capCh && capCh !== '.' ? capCh : '') };
    if (out) Object.assign(up, finalFields({ ...st, clock }, out.kind === 'mate' ? sideUid(st, st.turn) : null, out.kind));
    await writeRoom(roomCode, up);
  }

  function botMove(st) {
    const uid = sideUid(st, st.turn), bot = kit.live[uid];
    const key = `${st.gid}:${st.ply}:${epoch}`; let m = botMem[uid];   // epoch: بعد الرجوع خطوة نفس الدور بيتلعب تاني
    if (!m || m.key !== key) { const { personality } = resolveBot(bot); m = botMem[uid] = { key, at: now() + (700 + Math.random() * 1100) * (personality.speed || 1), done: false }; }
    if (m.done || now() < m.at) return;
    sfWarm();
    if (!sfOk && sfFails === 0 && sfT0 && Date.now() - sfT0 < 6000) return;   // أول مرة: نستنى المحرك لحد ٦ ثواني قبل ما نلعب بالعادي
    m.done = true; busy = true;
    setTimeout(async () => {
      const ep0 = epoch, pos0 = posFromState(st); let mv = null, eng = 'sf';
      try { mv = await sfPick(pos0, Number(st.sf) || sfLevelLocal()); } catch (e) { console.warn(e); }
      if (!mv) { eng = 'old'; try { mv = pickBotMove(pos0, levelOf(bot)); } catch (e) { console.warn(e); } }
      if (!mv) { const lm = legalMoves(posFromState(st)); mv = lm[0]; }
      (mv && ep0 === epoch ? applyMove(st, mv, eng) : Promise.resolve()).finally(() => { busy = false; });
    }, 30);
  }

  // ===== رجوع وتقدم =====
  const mvList = (st) => (st.mv || '').split(' ').filter(Boolean);
  const undoK = (st, col) => (st.turn === col ? 2 : 1);
  function canUndo(st, col) {
    const n = mvList(st).length, mine = col === 'w' ? (n + 1) >> 1 : n >> 1;
    return mine >= 1 && n >= undoK(st, col);
  }
  async function rewind(st, kind, col) {
    const list = mvList(st); let target, redoNew, rdn = null;
    if (kind === 'undo') {
      const k = undoK(st, col); if (list.length < k) return;
      target = list.slice(0, -k); redoNew = list.slice(-k).concat((st.redo || '').split(' ').filter(Boolean)); rdn = k;
    } else {
      const rl = (st.redo || '').split(' ').filter(Boolean); if (!rl.length) return;
      const n = Math.min(Number(st.rdn) || 2, rl.length); target = list.concat(rl.slice(0, n)); redoNew = rl.slice(n);
    }
    let pos = newPos(); const hist = [posKey(pos)]; let cap = '', last = null;
    for (const u of target) {
      const f = sqi(u.slice(0, 2)), t = sqi(u.slice(2, 4)), pr = u.slice(4);
      const m = legalMoves(pos).find(x => x.f === f && x.t === t && (x.p || '') === pr); if (!m) return;
      const c1 = m.fl === 'ep' ? (pos.turn === 'w' ? 'p' : 'P') : pos.b[m.t]; if (c1 && c1 !== '.') cap += c1;
      last = [m.f, m.t]; pos = makeMove(pos, m); hist.push(posKey(pos));
    }
    const clock = { ...st.clock }; clock[st.turn] = Math.max(0, clock[st.turn] - (now() - st.turnStart));
    epoch++; botMem = {};
    await writeRoom(roomCode, { ...Object.fromEntries(Object.entries(stateFields(pos)).map(([k, v]) => ['gameState/' + k, v])), 'gameState/ply': target.length, 'gameState/last': last, 'gameState/hist': hist.slice(-120), 'gameState/cap': cap, 'gameState/mv': target.join(' '), 'gameState/redo': redoNew.length ? redoNew.join(' ') : null, 'gameState/rdn': redoNew.length ? (rdn || Number(st.rdn) || 2) : null, 'gameState/clock': clock, 'gameState/turnStart': now(), 'gameState/check': inCheck(pos) ? 1 : null, 'gameState/answers': null, 'gameState/ask': null });
  }
  async function handleReq(st, t, u, r) {
    const bad = () => writeRoom(roomCode, { [`gameState/answers/${u}`]: null });
    if (r === 'undo' ? !canUndo(st, t) : !st.redo) return bad();
    const opp = sideUid(st, t === 'w' ? 'b' : 'w');
    if (kit.live[opp] && kit.live[opp].isBot) return rewind(st, r, t);          // البوت بيوافق على طول
    if (st.ask) return bad();
    return writeRoom(roomCode, { 'gameState/ask': { by: u, t: r, at: now() }, [`gameState/answers/${u}`]: null });
  }
  function answerAsk(st, ans, u) {
    const a = st.ask, col = st.white === a.by ? 'w' : 'b';
    if (ans === 'ok') return rewind(st, a.t, col);
    return writeRoom(roomCode, { 'gameState/ask': null, [`gameState/answers/${u}`]: null });
  }

  function tick() {
    updateClocks();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase !== 'play' || busy) return;
    const run = (p) => { busy = true; p.finally(() => { busy = false; }); };
    for (const t of ['w', 'b']) { if (!kit.live[sideUid(st, t)]) { run(finishWin(st, sideUid(st, t === 'w' ? 'b' : 'w'), 'left')); return; } }
    for (const t of ['w', 'b']) { if ((st.answers || {})[sideUid(st, t)] === 'resign') { run(finishWin(st, sideUid(st, t === 'w' ? 'b' : 'w'), 'resign')); return; } }
    if (now() - st.turnStart > st.clock[st.turn]) { run(finishWin(st, sideUid(st, st.turn === 'w' ? 'b' : 'w'), 'time')); return; }
    if (st.ask && now() - st.ask.at > 20000) { run(writeRoom(roomCode, { 'gameState/ask': null })); return; }
    for (const t of ['w', 'b']) {
      const u = sideUid(st, t), r = (st.answers || {})[u];
      if (r === 'undo' || r === 'redo') { run(handleReq(st, t, u, r)); return; }
      if ((r === 'ok' || r === 'no') && st.ask && st.ask.by !== u) { run(answerAsk(st, r, u)); return; }
    }
    const turnUid = sideUid(st, st.turn), tp = kit.live[turnUid];
    if (tp && tp.isBot) { botMove(st); return; }
    const raw = (st.answers || {})[turnUid];
    if (raw && String(raw).startsWith(`${st.ply}:`)) {
      const [, f, t, p] = String(raw).split(':');
      const mv = legalMoves(posFromState(st)).find(x => x.f === Number(f) && x.t === Number(t) && (x.p || '') === (p || ''));
      if (mv) { run(applyMove(st, mv)); return; }
      run(writeRoom(roomCode, { 'gameState/answers': null }));
    }
  }

  const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function clockOf(st, t) { return (st.clock[t] || 0) - (st.phase === 'play' && st.turn === t ? now() - st.turnStart : 0); }
  function updateClocks() {
    if (!rootEl || !state || !state.clock) return;
    if (pending && !pend(state)) { pending = null; render(); }
    ['w', 'b'].forEach((t) => { const el = rootEl.querySelector(`#ch-clk-${t}`); if (el) { const v = clockOf(state, t); el.textContent = fmtClock(v); el.classList.toggle('low', v < 30000); } });
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');

  const colOf = (st) => (myUid === st.white ? 'w' : myUid === st.black ? 'b' : null);
  const isMine = (p, col) => p && p !== '.' && ((p === p.toUpperCase()) === (col === 'w'));
  const pend = (st) => !!(pending && pending.ply === st.ply && Date.now() - pending.at < 3000);
  const boardOf = (st) => (pend(st) ? pending.board : st.board);
  // الحركات المتاحة: قانونية لو دوري، أو "نقلة استباقية" (premove) لو لسه مش دوري
  function movesNow(st, col) {
    const pos = posFromState(st), wait = pend(st);
    if (wait) pos.b = pending.board.split('');
    if (st.turn === col && !wait) return { mv: legalMoves(pos), pre: false };
    return { mv: legalMoves({ ...pos, turn: col, ep: -1 }), pre: true };
  }
  function glide(f, t) {   // تحريك القطعة من مكانها القديم للجديد بنعومة
    const c = content(); if (!c) return;
    const a = c.querySelector(`.ch-sq[data-s="${f}"]`), b = c.querySelector(`.ch-sq[data-s="${t}"]`), pc = b && b.querySelector('.ch-pc');
    if (!a || !pc) return;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    pc.style.transition = 'none'; pc.style.transform = `translate(${ra.left - rb.left}px,${ra.top - rb.top}px)`;
    void pc.offsetWidth; pc.style.transition = 'transform .17s ease-out'; pc.style.transform = '';
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state; applyLook(c);
    if (st.phase === 'pick') { renderPick(c, st); return; }
    if (pending && !pend(st)) pending = null;
    const myColor = colOf(st), flip = myColor === 'b';
    const bk = `${st.gid}:${flip}`;
    if (builtKey !== bk || c.dataset.sig !== `c:${st.gid}`) {
      builtKey = bk; c.dataset.sig = `c:${st.gid}`; sel = null; promo = null; premove = null; pending = null; prevBoard = null;
      const top = flip ? 'w' : 'b', bot = flip ? 'b' : 'w';
      const strip = (t, id) => `<div class="ch-strip" id="${id}"><span class="ch-dot"></span><span class="ch-nm"></span><span class="ch-clk" id="ch-clk-${t}">--:--</span></div>`;
      c.innerHTML = `<div class="card center ch-wrap">
        <div class="ch-bar"><span class="ch-ttl">♟️ شطرنج</span><button type="button" class="ch-dots" id="ch-dots" aria-label="إعدادات">⋯</button></div>
        <div class="ch-menu" id="ch-menu" hidden></div>
        <div class="ch-pl">${strip(top, 'ch-top')}<div class="ch-cap" id="ch-cap-top"></div></div>
        <div class="ch-board" id="ch-board">${Array.from({ length: 64 }, (_, i) => { const sq = flip ? 63 - i : i; return `<button type="button" class="ch-sq ${((sq >> 3) + (sq & 7)) % 2 ? 'dk' : 'lt'}" data-s="${sq}"></button>`; }).join('')}</div>
        <div class="ch-pl">${strip(bot, 'ch-bot')}<div class="ch-cap" id="ch-cap-bot"></div></div>
        <div id="ch-promo" class="ch-promo" hidden></div>
        <div id="ch-msg" class="ch-msg"></div>
        <button class="ch-nopm" id="ch-nopm" type="button" hidden>✖ إلغاء النقلة الاستباقية</button>
        <div class="ch-acts">
          ${myColor ? '<div class="ch-acts-l"><button type="button" class="ch-ab" id="ch-undo" disabled title="رجوع خطوة (لازم الخصم يوافق)">↶</button><button type="button" class="ch-ab" id="ch-redo" disabled title="تقدم خطوة (لازم الخصم يوافق)">↷</button></div>' : '<span></span>'}
          ${myColor ? '<div id="ch-resw"><button class="ch-res" id="ch-resign" type="button"><i class="ch-fill"></i><span>🏳️ استسلام</span></button></div>' : ''}
        </div>
        <div class="ch-mv"><div class="ch-mv-h"><span>📜 النقلات</span><button type="button" id="ch-pgn" class="ch-dots sm" title="انسخ اللعبة (PGN) للمراجعة" hidden>⋯</button></div><div class="ch-mv-l" id="ch-mvl"><span class="muted small">لسه ما فيش نقلات</span></div></div>
      </div>`;
      c.querySelector('#ch-board').addEventListener('pointerdown', onDown);
      c.querySelector('#ch-board').addEventListener('contextmenu', (e) => { e.preventDefault(); premove = null; sel = null; render(); });
      c.querySelector('#ch-nopm').addEventListener('click', () => { premove = null; sel = null; render(); });
      c.querySelector('#ch-pgn').addEventListener('click', copyPgn);
      const ub = c.querySelector('#ch-undo'), rb = c.querySelector('#ch-redo');
      if (ub) ub.addEventListener('click', () => { ub.disabled = true; sendAns('undo'); });
      if (rb) rb.addEventListener('click', () => { rb.disabled = true; sendAns('redo'); });
      const menu = c.querySelector('#ch-menu');
      c.querySelector('#ch-dots').addEventListener('click', () => {
        if (!menu.hidden) { menu.hidden = true; return; }
        const stN = state, hasBot = stN && [stN.white, stN.black].some(u => kit.live[u] && kit.live[u].isBot);
        menu.innerHTML = `<div class="row justify-between"><b>⚙️ الإعدادات</b><button type="button" class="ch-x" id="ch-mx" aria-label="إغلاق" style="width:26px;height:26px;min-width:0;min-height:0;padding:0;border-radius:7px;font-size:12px;line-height:1;background:transparent;border:1px solid rgba(255,255,255,.22);color:inherit;opacity:.75;cursor:pointer;">✕</button></div>${lookHtml()}${hasBot && kit.amHost() ? lvHtml(Number(stN.sf) || sfLevelLocal()) + (!sfOk ? '<div class="small muted">Stockfish لسه بيتحمّل... بيلعب بالمحرك العادي لحد ما يجهز</div>' : '') : ''}`;
        menu.hidden = false; bindLook(menu, c);
        bindLevel(menu, (v) => writeRoom(roomCode, { 'gameState/sf': v }).catch(() => {}));
        menu.querySelector('#ch-mx').addEventListener('click', () => { menu.hidden = true; });
      });
      const rs = c.querySelector('#ch-resign');
      if (rs) {
        let tmr = null;
        const stop = () => { clearTimeout(tmr); tmr = null; rs.classList.remove('hold'); };
        const start = (e) => {
          if (!state || state.phase !== 'play') return; e.preventDefault(); stop(); void rs.offsetWidth; rs.classList.add('hold');
          tmr = setTimeout(() => {
            stop(); const w = c.querySelector('#ch-resw'); if (!w) return;
            w.innerHTML = '<div class="ch-ask"><span>تستسلم؟</span><button type="button" class="ch-y" id="ch-ry">أيوه</button><button type="button" class="ch-n" id="ch-rn">لأ</button></div>';
            w.querySelector('#ch-rn').addEventListener('click', () => { w.innerHTML = '<button class="ch-res" id="ch-resign" type="button"><i class="ch-fill"></i><span>🏳️ استسلام</span></button>'; builtKey = null; c.dataset.sig = ''; render(); });
            w.querySelector('#ch-ry').addEventListener('click', async () => {
              const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
              set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), 'resign');
            });
          }, 2000);
        };
        rs.addEventListener('pointerdown', start);
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => rs.addEventListener(ev, stop));
        rs.addEventListener('contextmenu', (e) => e.preventDefault());
      }
    }
    // نقلة استباقية جاهزة وجه دوري: نفّذها لو لسه قانونية
    if (st.phase === 'play' && premove && myColor && st.turn === myColor && !pend(st)) {
      const pm = premove; premove = null;
      setTimeout(() => {
        const s2 = state; if (!s2 || s2.phase !== 'play' || s2.turn !== myColor) return;
        const m = legalMoves(posFromState(s2)).find(x => x.f === pm.f && x.t === pm.t && (x.p || '') === (pm.p || ''));
        if (m) commit(pm.f, pm.t, pm.p || '', false, true);
      }, 30);
    }
    if (st.phase !== 'play') premove = null;
    const b = boardOf(st), waiting = pend(st), lastM = waiting ? pending.last : (st.last || [-1, -1]);
    const myTurn = !!(myColor && st.turn === myColor && st.phase === 'play' && !waiting);
    const targets = new Map(); let preMode = false;
    if (sel !== null && st.phase === 'play' && myColor) { const r = movesNow(st, myColor); preMode = r.pre; r.mv.filter(m => m.f === sel).forEach(m => targets.set(m.t, true)); }
    const kSq = (st.check && !waiting) ? findKing(b.split(''), st.turn) : -1;
    c.querySelectorAll('.ch-sq').forEach((el) => {
      const s = Number(el.dataset.s), p = b[s];
      const col = p === '.' ? '' : (p === p.toUpperCase() ? 'w' : 'b');
      if (el.dataset.p !== p) { el.dataset.p = p; el.innerHTML = p === '.' ? '' : `<span class="ch-pc ${col}">${glyph(p)}</span>`; }
      el.classList.toggle('sel', s === sel); el.classList.toggle('mv', targets.has(s) && p === '.'); el.classList.toggle('cp', targets.has(s) && p !== '.');
      el.classList.toggle('pm', preMode && targets.has(s));
      el.classList.toggle('last', s === lastM[0] || s === lastM[1]); el.classList.toggle('chk', s === kSq);
      el.classList.toggle('pre', !!premove && (s === premove.f || s === premove.t));
      el.classList.toggle('drag', !!(drag && drag.moved && drag.from === s));
    });
    if (prevBoard !== null && prevBoard !== b && lastM[0] >= 0 && !skipAnim) glide(lastM[0], lastM[1]);
    prevBoard = b; skipAnim = false;
    const setStrip = (id, t) => { const e = c.querySelector('#' + id); if (!e) return; const u = sideUid(st, t); e.querySelector('.ch-nm').innerHTML = `${t === 'w' ? '⚪' : '⚫'} ${nameOf(u)}${u === myUid ? ' (إنت)' : ''}${(kit.live[u] || {}).isBot ? ' 🤖' + (st.eng === 'sf' ? ' <span class="ch-eng ok">Stockfish ✓</span>' : st.eng === 'old' ? ' <span class="ch-eng warn">⚠️ محرك عادي</span>' : '') : ''}`; e.classList.toggle('turn', st.phase === 'play' && st.turn === t); };
    setStrip('ch-top', flip ? 'w' : 'b'); setStrip('ch-bot', flip ? 'b' : 'w');
    const msg = c.querySelector('#ch-msg');
    if (st.phase === 'final') {
      const r = st.result || {}; const mine = (r.add || {})[myUid];
      msg.innerHTML = `${r.why === 'mate' ? '<div class="ch-mate">كش مات! ♚</div>' : ''}<strong>${r.winner ? `🏆 فاز ${nameOf(r.winner)}` : '🤝 تعادل'}</strong>${r.why === 'mate' ? '' : `<br><span class="muted small">${WHY[r.why] || ''}</span>`}${mine ? `<br><span class="success">+${mine} نقطة</span>` : ''}`;
      const rs = c.querySelector('#ch-resw'); if (rs) rs.hidden = true; const ua = c.querySelector('.ch-acts-l'); if (ua) ua.hidden = true;
    } else msg.innerHTML = myTurn ? (st.check ? '<span style="color:var(--danger,#ef4444)">⚠️ كش! دورك</span>' : '🎯 دورك') : (myColor ? `<span class="muted">${premove ? 'نقلتك الاستباقية جاهزة ⚡' : 'مستني حركة الخصم...'}</span>` : '<span class="muted">👀 بتتفرج</span>');
    updateClocks();
    paintCaps(c, st, flip); paintMoves(c, st); paintAct(c, st, myColor);
    const npb = c.querySelector('#ch-nopm'); if (npb) npb.hidden = !premove;
    const pg = c.querySelector('#ch-pgn'); if (pg) pg.hidden = !st.mv;
  }
  // شريط النقلات (بالأسماء زي تشيس دوت كوم)
  let mvKey = '';
  function movesSan(st) {
    let pos = newPos(); const out = [];
    (st.mv || '').split(' ').filter(Boolean).forEach((u) => {
      const f = sqi(u.slice(0, 2)), t = sqi(u.slice(2, 4)), pr = u.slice(4);
      const m = legalMoves(pos).find(x => x.f === f && x.t === t && (x.p || '') === pr); if (!m) return;
      out.push(san(pos, m)); pos = makeMove(pos, m);
    });
    return out;
  }
  function paintMoves(c, st) {
    const el = c.querySelector('#ch-mvl'); if (!el) return;
    const key = `${st.gid}:${st.mv || ''}`; if (key === mvKey) return; mvKey = key;
    const mv = movesSan(st);
    if (!mv.length) { el.innerHTML = '<span class="muted small">لسه ما فيش نقلات</span>'; return; }
    let h = '';
    mv.forEach((m, i) => { if (i % 2 === 0) h += `<span class="n">${i / 2 + 1}</span>`; h += `<span class="m${i === mv.length - 1 ? ' last' : ''}">${esc(m)}</span>`; });
    el.innerHTML = h; el.scrollLeft = el.scrollWidth;
  }
  // القطع المأكولة + فرق النقط
  function paintCaps(c, st, flip) {
    const cap = (st.cap || '').split('').filter(Boolean);
    const by = (white) => cap.filter(ch => (ch === ch.toLowerCase()) === white).sort((a, b) => VAL[b.toLowerCase()] - VAL[a.toLowerCase()]);
    const sum = (a) => a.reduce((n, ch) => n + VAL[ch.toLowerCase()], 0);
    const w = by(true), b = by(false), diff = sum(w) - sum(b);
    const html = (arr, d) => arr.map(ch => `<span>${glyph(ch)}</span>`).join('') + (d > 0 ? `<b class="ch-plus">+${d}</b>` : '');
    const top = c.querySelector('#ch-cap-top'), bot = c.querySelector('#ch-cap-bot');
    if (top) top.innerHTML = flip ? html(w, diff) : html(b, -diff);
    if (bot) bot.innerHTML = flip ? html(b, -diff) : html(w, diff);
  }
  // نسخ اللعبة كـ PGN
  function buildPgn(st) {
    let pos = newPos(); const out = [];
    (st.mv || '').split(' ').filter(Boolean).forEach((u, i) => {
      const f = sqi(u.slice(0, 2)), t = sqi(u.slice(2, 4)), pr = u.slice(4);
      const m = legalMoves(pos).find(x => x.f === f && x.t === t && (x.p || '') === pr); if (!m) return;
      out.push((i % 2 === 0 ? `${i / 2 + 1}. ` : '') + san(pos, m)); pos = makeMove(pos, m);
    });
    const r = st.result || {}, res = st.phase !== 'final' ? '*' : !r.winner ? '1/2-1/2' : r.winner === st.white ? '1-0' : '0-1';
    const d = new Date(), ds = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const nm = (u) => ((kit.live[u] || {}).name || 'لاعب').replace(/"/g, '');
    return `[Event "ألعاب شيلا"]\n[Date "${ds}"]\n[White "${nm(st.white)}"]\n[Black "${nm(st.black)}"]\n[Result "${res}"]\n\n${out.join(' ')} ${res}`;
  }
  async function copyPgn() {
    const st = state; if (!st || !st.mv) return; const txt = buildPgn(st), b = rootEl.querySelector('#ch-pgn');
    let ok = false;
    try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) {
      try { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e2) {}
    }
    if (b) { b.textContent = ok ? '✅' : '⚠️'; b.title = ok ? 'اتنسخت! الصقها في lichess.org/paste' : 'ما اتنسختش'; setTimeout(() => { b.textContent = '⋯'; }, 2500); }
  }

  // القائد بيختار مين يلعب أبيض ومين أسود
  function renderPick(c, st) {
    const ppl = Object.values(kit.live).filter(p => p && p.uid), amHost = kit.amHost();
    const sig = `k:${st.gid}:${st.white}:${st.black}:${st.sf}:${st.tm}:${ppl.map(p => p.uid).join(',')}:${amHost}`;
    if (c.dataset.sig === sig) return; c.dataset.sig = sig; builtKey = null;
    const tm = Number(st.tm) || 10, sfv = Number(st.sf) || sfLevelLocal(), hasBot = ppl.some(p => p.isBot);
    const row = (p) => `<div class="row justify-between ch-pk"><span>${esc(p.name || 'لاعب')}${p.isBot ? ' 🤖' : ''}${p.uid === myUid ? ' (إنت)' : ''}</span>${amHost ? `<span><button type="button" class="ch-cb ${st.white === p.uid ? 'on' : ''}" data-u="${p.uid}" data-c="w">⚪</button><button type="button" class="ch-cb ${st.black === p.uid ? 'on' : ''}" data-u="${p.uid}" data-c="b">⚫</button></span>` : `<span class="muted">${st.white === p.uid ? '⚪ أبيض' : st.black === p.uid ? '⚫ أسود' : '👀 متفرج'}</span>`}</div>`;
    c.innerHTML = `<div class="card center"><h3 style="margin:0 0 6px">♟️ جهّز لعبة الشطرنج</h3>${amHost ? '<p class="small muted">اختار لاعب للأبيض ولاعب للأسود، والباقي هيتفرجوا.</p>' : '<p class="small muted">القائد بيجهز اللعبة...</p>'}${ppl.map(row).join('')}
      ${amHost ? `<button class="btn btn-secondary btn-sm" id="ch-rnd" type="button" style="margin-top:8px">🎲 اختيار عشوائي</button>
      ${hasBot ? lvHtml(sfv) : ''}
      <div class="ch-tm"><span>⏱️ وقت كل لاعب:</span><button type="button" class="ch-st" id="ch-tm-" aria-label="أقل">−</button><b>${tm}</b> دقيقة<button type="button" class="ch-st" id="ch-tm+" aria-label="أكتر">+</button></div>` : ''}
      <div id="ch-lkw">${lookHtml()}</div>
      ${amHost ? '<button class="btn btn-primary btn-block" id="ch-go" type="button" style="margin-top:10px" ' + (st.white && st.black ? '' : 'disabled') + '>▶ ابدأ اللعب</button>' : ''}</div>`;
    bindLook(c.querySelector('#ch-lkw'), c);
    if (!amHost) return;
    const w = (o) => writeRoom(roomCode, Object.fromEntries(Object.entries(o).map(([k, v]) => ['gameState/' + k, v])));
    c.querySelectorAll('.ch-cb').forEach(b => b.addEventListener('click', () => {
      const u = b.dataset.u, col = b.dataset.c; let white = state.white, black = state.black;
      if (col === 'w') { if (black === u) black = ''; white = white === u ? '' : u; } else { if (white === u) white = ''; black = black === u ? '' : u; }
      w({ white, black });
    }));
    c.querySelector('#ch-rnd').addEventListener('click', () => { const ids = shuffle(ppl.map(p => p.uid)); w({ white: ids[0], black: ids[1] }); });
    bindLevel(c, (v) => w({ sf: v }));
    const step = (d) => { const i = Math.max(0, TMS.findIndex(x => x >= tm)); w({ tm: TMS[Math.max(0, Math.min(TMS.length - 1, i + d))] }); };
    c.querySelector('#ch-tm-').addEventListener('click', () => step(-1));
    c.querySelector('#ch-tm\\+').addEventListener('click', () => step(1));
    c.querySelector('#ch-go').addEventListener('click', () => { if (state.white && state.black) w({ ...startFields(state.white, state.black, (Number(state.tm) || 10) * 60000) }); });
  }

  async function sendAns(v) {
    const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
    set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), v);
  }
  function paintAct(c, st, col) {
    const u = c.querySelector('#ch-undo'), r = c.querySelector('#ch-redo'), msg = c.querySelector('#ch-msg');
    const play = st.phase === 'play';
    if (u) u.disabled = !(play && col && !st.ask && canUndo(st, col));
    if (r) r.disabled = !(play && col && !st.ask && st.redo);
    if (play && col && st.ask && msg) {
      const lab = st.ask.t === 'undo' ? 'يرجع خطوة' : 'يتقدم خطوة';
      if (st.ask.by === myUid) msg.innerHTML = `<span class="muted">⏳ مستني موافقة الخصم إنك ${lab}...</span>`;
      else {
        msg.innerHTML = `<div class="ch-ask2"><span>${nameOf(st.ask.by)} عايز ${lab}</span><button type="button" class="ch-y" id="ch-ok">✔ موافق</button><button type="button" class="ch-n" id="ch-no">✖ لأ</button></div>`;
        msg.querySelector('#ch-ok').addEventListener('click', () => sendAns('ok'));
        msg.querySelector('#ch-no').addEventListener('click', () => sendAns('no'));
      }
    }
  }
  async function sendMove(f, t, p) {
    const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
    set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${state.ply}:${f}:${t}:${p || ''}`);
  }
  // نقل القطعة: لو دوري بتتنفذ فوراً على شاشتي (من غير ما أستنى القائد)، ولو مش دوري بتبقى نقلة استباقية
  function commit(f, t, p, pre, viaPre) {
    sel = null; promo = null;
    if (pre) { premove = { f, t, p }; render(); return; }
    premove = null;
    const st = state, pos = posFromState(st), m = legalMoves(pos).find(x => x.f === f && x.t === t && (x.p || '') === (p || ''));
    if (!m) { render(); return; }
    const np = makeMove(pos, m);
    pending = { ply: st.ply, board: np.b.join(''), last: [f, t], at: Date.now() };
    skipAnim = !viaPre; sendMove(f, t, p); render();
  }
  function tryMove(f, t) {
    const st = state, col = colOf(st); if (!col) return false;
    const { mv, pre } = movesNow(st, col), cand = mv.filter(m => m.f === f && m.t === t);
    if (!cand.length) return false;
    if (cand.length > 1) {
      if (pre) { commit(f, t, 'q', true); return true; }
      promo = { f, t }; const pr = rootEl.querySelector('#ch-promo');
      pr.innerHTML = ['q', 'r', 'b', 'n'].map(x => `<button type="button" class="ch-pcb" data-p="${x}"><span class="ch-pc ${col}">${glyph(x)}</span></button>`).join('');
      pr.hidden = false;
      pr.onclick = (ev) => { const bb = ev.target.closest('[data-p]'); if (!bb) return; pr.hidden = true; const pm = promo; promo = null; commit(pm.f, pm.t, bb.dataset.p, false); };
      return true;
    }
    commit(f, t, cand[0].p || '', pre); return true;
  }
  const sqAt = (x, y) => { const e = document.elementFromPoint(x, y); const q = e && e.closest && e.closest('.ch-sq'); return q ? Number(q.dataset.s) : null; };
  function onDown(e) {
    const st = state; if (!st || st.phase !== 'play' || promo) return;
    const col = colOf(st); if (!col) return;
    const s = sqAt(e.clientX, e.clientY); if (s === null) return;
    e.preventDefault();
    if (premove && sel === null && (s === premove.f || s === premove.t)) { premove = null; render(); return; }   // لمسة على النقلة الاستباقية تلغيها
    if (sel !== null && s !== sel && tryMove(sel, s)) return;            // لمسة على الخانة اللي عايز تروحلها
    if (isMine(boardOf(st)[s], col)) {
      drag = { from: s, was: sel === s, moved: false, x: e.clientX, y: e.clientY, ghost: null };
      sel = s; render();
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    } else { if (sel === null) premove = null; sel = null; render(); }
  }
  function onMove(e) {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 7) {
      const src = rootEl.querySelector(`.ch-sq[data-s="${drag.from}"] .ch-pc`);
      if (src) {
        const g = src.cloneNode(true); g.className = src.className + ' ch-ghost'; g.style.fontSize = (parseFloat(getComputedStyle(src).fontSize) * 1.35) + 'px';
        document.body.appendChild(g); drag.ghost = g; drag.moved = true; render();
      }
    }
    if (drag.ghost) {
      drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = (e.clientY - 26) + 'px';
      const h = sqAt(e.clientX, e.clientY);
      rootEl.querySelectorAll('.ch-sq.hov').forEach(x => x.classList.remove('hov'));
      if (h !== null) { const q = rootEl.querySelector(`.ch-sq[data-s="${h}"]`); if (q) q.classList.add('hov'); }
    }
  }
  function onUp(e) {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    const d = drag; drag = null; if (!d) return;
    if (d.ghost) d.ghost.remove();
    rootEl.querySelectorAll('.ch-sq.hov').forEach(x => x.classList.remove('hov'));
    if (d.moved) {
      const t = sqAt(e.clientX, e.clientY);
      if (t !== null && t !== d.from && tryMove(d.from, t)) { skipAnim = true; return; }
      sel = null; render(); return;
    }
    if (d.was) sel = null;
    render();
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => { render(); });
      if (kit.amHost()) sfWarm();
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => {
        const st = snap.val();
        if (!validState(st)) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st; render();
        if (kit.amHost()) setTimeout(tick, 0);   // القائد يعالج الحركة فوراً
      });
      ticker = setInterval(tick, 150);
    },
    cleanup() { try { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); } catch (e) { /* خلاص */ } if (drag && drag.ghost) drag.ghost.remove(); if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
