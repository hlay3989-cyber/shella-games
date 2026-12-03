// "الشطرنج": لاعبين اتنين (أبيض وأسود)، الباقي متفرجين. ممكن تلعب ضد صاحبك أو ضد الكمبيوتر (سهل/متوسط/صعب/عبقري).
// القائد هو اللي بيتحقق من الحركة ويطبّقها (الحركة لازم تكون قانونية). اللاعب بيكتب حركته بس في gameState/answers/{uid}.
// ساعة: ١٠ دقايق لكل لاعب. الفوز: كش مات / استسلام / وقت / انسحاب. التعادل: بات / تكرار / ٥٠ حركة / مفيش مواد كفاية.
import { initFirebase } from '../firebase-config.js';
import { resolveBot } from '../bots/personalities.js';
import { DB, now, esc, shuffle, openKit, writeRoom } from './kit.js';
import { newPos, posFromState, stateFields, posKey, makeMove, legalMoves, inCheck, outcome, findKing, pickBotMove } from './chess-engine.js';

const CLOCK_MS = 600000, FINAL_MS = 12000;
const WIN_HUMAN = 50, DRAW_HUMAN = 15, WIN_BOT = { easy: 20, medium: 30, hard: 40, genius: 50 }, DRAW_BOT = 10;
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const glyph = (c) => GLYPH[c.toLowerCase()] + '︎';
const WHY = { mate: 'كش مات! ♚', stalemate: 'بات (تعادل)', draw50: 'تعادل (٥٠ حركة)', rep: 'تعادل (تكرار)', material: 'تعادل (مواد غير كافية)', resign: 'استسلام', time: 'خلص الوقت ⏰', left: 'الخصم انسحب' };
const validState = (st) => !!(st && st.gid && st.phase && (st.phase === 'pick' || (st.board && st.white && st.black && st.clock)));
const levelOf = (bot) => { const a = (resolveBot(bot).level || {}).acc || 0.65; return a < 0.55 ? 'easy' : a < 0.75 ? 'medium' : a < 0.88 ? 'hard' : 'genius'; };

export function createChess(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null, botMem = {};
  let sel = null, promo = null, builtKey = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const sideUid = (st, t) => (t === 'w' ? st.white : st.black);

  const startFields = (white, black) => { const pos = newPos(); return { phase: 'play', white, black, startedAt: now(), ...stateFields(pos), ply: 0, last: null, clock: { w: CLOCK_MS, b: CLOCK_MS }, turnStart: now(), hist: [posKey(pos)], check: null, result: null }; };
  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    const all = Object.values(players || kit.live).filter(p => p && p.uid);
    if (all.length < 2) return;
    if (all.length > 2) { await set(stateRef, { gid: Date.now(), phase: 'pick', white: '', black: '' }); return; } // أكتر من اتنين: القائد يختار
    const humans = shuffle(all.filter(p => !p.isBot)), bots = shuffle(all.filter(p => p.isBot));
    const two = shuffle(humans.concat(bots).slice(0, 2).map(p => p.uid));
    await set(stateRef, { gid: Date.now(), ...startFields(two[0], two[1]) });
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

  async function applyMove(st, m) {
    const pos = posFromState(st), np = makeMove(pos, m);
    const clock = { ...st.clock }; clock[st.turn] = Math.max(0, clock[st.turn] - (now() - st.turnStart));
    const hist = [...(st.hist || []), posKey(np)].slice(-120);
    const out = outcome(np, hist);
    const up = { ...Object.fromEntries(Object.entries(stateFields(np)).map(([k, v]) => ['gameState/' + k, v])), 'gameState/ply': (st.ply || 0) + 1, 'gameState/last': [m.f, m.t], 'gameState/clock': clock, 'gameState/turnStart': now(), 'gameState/hist': hist, 'gameState/answers': null, 'gameState/check': inCheck(np) ? 1 : null };
    if (out) Object.assign(up, finalFields({ ...st, clock }, out.kind === 'mate' ? sideUid(st, st.turn) : null, out.kind));
    await writeRoom(roomCode, up);
  }

  function botMove(st) {
    const uid = sideUid(st, st.turn), bot = kit.live[uid];
    const key = `${st.gid}:${st.ply}`; let m = botMem[uid];
    if (!m || m.key !== key) { const { personality } = resolveBot(bot); m = botMem[uid] = { key, at: now() + (700 + Math.random() * 1100) * (personality.speed || 1), done: false }; }
    if (m.done || now() < m.at) return;
    m.done = true; busy = true;
    setTimeout(() => {
      let mv = null; try { mv = pickBotMove(posFromState(st), levelOf(bot)); } catch (e) { console.warn(e); }
      if (!mv) { const lm = legalMoves(posFromState(st)); mv = lm[0]; }
      (mv ? applyMove(st, mv) : Promise.resolve()).finally(() => { busy = false; });
    }, 30);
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
    ['w', 'b'].forEach((t) => { const el = rootEl.querySelector(`#ch-clk-${t}`); if (el) { const v = clockOf(state, t); el.textContent = fmtClock(v); el.classList.toggle('low', v < 30000); } });
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state;
    if (st.phase === 'pick') { renderPick(c, st); return; }
    const myColor = myUid === st.white ? 'w' : myUid === st.black ? 'b' : null, flip = myColor === 'b';
    const bk = `${st.gid}:${flip}`;
    if (builtKey !== bk || c.dataset.sig !== `c:${st.gid}`) {
      builtKey = bk; c.dataset.sig = `c:${st.gid}`; sel = null; promo = null;
      const top = flip ? 'w' : 'b', bot = flip ? 'b' : 'w';
      const strip = (t, id) => `<div class="ch-strip" id="${id}"><span class="ch-dot"></span><span class="ch-nm"></span><span class="ch-clk" id="ch-clk-${t}">--:--</span></div>`;
      c.innerHTML = `<div class="card center ch-wrap">
        ${strip(top, 'ch-top')}
        <div class="ch-board" id="ch-board">${Array.from({ length: 64 }, (_, i) => { const sq = flip ? 63 - i : i; return `<button type="button" class="ch-sq ${((sq >> 3) + (sq & 7)) % 2 ? 'dk' : 'lt'}" data-s="${sq}"></button>`; }).join('')}</div>
        ${strip(bot, 'ch-bot')}
        <div id="ch-promo" class="ch-promo" hidden></div>
        <div id="ch-msg" class="ch-msg"></div>
        ${myColor ? '<button class="btn btn-secondary btn-sm" id="ch-resign" type="button" style="margin-top:6px">🏳️ استسلام</button>' : ''}
      </div>`;
      c.querySelector('#ch-board').addEventListener('click', onSquare);
      const rs = c.querySelector('#ch-resign');
      if (rs) rs.addEventListener('click', async () => {
        if (!state || state.phase !== 'play') return;
        if (rs.dataset.ask !== '1') { rs.dataset.ask = '1'; rs.textContent = 'اضغط تاني للتأكيد 🏳️'; setTimeout(() => { rs.dataset.ask = ''; rs.textContent = '🏳️ استسلام'; }, 3000); return; }
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), 'resign');
      });
    }
    // تحديث الخانات
    const b = st.board, lastM = st.last || [-1, -1], myTurn = myColor && st.turn === myColor && st.phase === 'play';
    const lm = myTurn ? legalMoves(posFromState(st)) : [];
    const targets = new Map(); if (sel !== null) lm.filter(m => m.f === sel).forEach(m => targets.set(m.t, true));
    const kSq = st.check ? findKing(b.split(''), st.turn) : -1;
    c.querySelectorAll('.ch-sq').forEach((el) => {
      const s = Number(el.dataset.s), p = b[s];
      const txt = p === '.' ? '' : glyph(p); const col = p === '.' ? '' : (p === p.toUpperCase() ? 'w' : 'b');
      if (el.dataset.p !== p) { el.dataset.p = p; el.innerHTML = p === '.' ? '' : `<span class="ch-pc ${col}">${txt}</span>`; }
      el.classList.toggle('sel', s === sel); el.classList.toggle('mv', targets.has(s) && p === '.'); el.classList.toggle('cp', targets.has(s) && p !== '.');
      el.classList.toggle('last', s === lastM[0] || s === lastM[1]); el.classList.toggle('chk', s === kSq);
    });
    const setStrip = (id, t) => { const e = c.querySelector('#' + id); if (!e) return; const u = sideUid(st, t); e.querySelector('.ch-nm').innerHTML = `${t === 'w' ? '⚪' : '⚫'} ${nameOf(u)}${u === myUid ? ' (إنت)' : ''}${(kit.live[u] || {}).isBot ? ' 🤖' : ''}`; e.classList.toggle('turn', st.phase === 'play' && st.turn === t); };
    setStrip('ch-top', flip ? 'w' : 'b'); setStrip('ch-bot', flip ? 'b' : 'w');
    const msg = c.querySelector('#ch-msg');
    if (st.phase === 'final') {
      const r = st.result || {}; const mine = (r.add || {})[myUid];
      msg.innerHTML = `<strong>${r.winner ? `🏆 الفايز: ${nameOf(r.winner)}` : '🤝 تعادل'}</strong><br><span class="muted small">${WHY[r.why] || ''}</span>${mine ? `<br><span class="success">+${mine} نقطة</span>` : ''}`;
      const rs = c.querySelector('#ch-resign'); if (rs) rs.hidden = true;
    } else msg.innerHTML = myTurn ? (st.check ? '<span style="color:var(--danger,#ef4444)">⚠️ كش! دورك</span>' : '🎯 دورك') : (myColor ? '<span class="muted">مستني حركة الخصم...</span>' : '<span class="muted">👀 بتتفرج</span>');
    updateClocks();
  }

  // القائد بيختار مين يلعب أبيض ومين أسود
  function renderPick(c, st) {
    const ppl = Object.values(kit.live).filter(p => p && p.uid), amHost = kit.amHost();
    const sig = `k:${st.gid}:${st.white}:${st.black}:${ppl.map(p => p.uid).join(',')}:${amHost}`;
    if (c.dataset.sig === sig) return; c.dataset.sig = sig; builtKey = null;
    const row = (p) => `<div class="row justify-between ch-pk"><span>${esc(p.name || 'لاعب')}${p.isBot ? ' 🤖' : ''}${p.uid === myUid ? ' (إنت)' : ''}</span>${amHost ? `<span><button type="button" class="ch-cb ${st.white === p.uid ? 'on' : ''}" data-u="${p.uid}" data-c="w">⚪</button><button type="button" class="ch-cb ${st.black === p.uid ? 'on' : ''}" data-u="${p.uid}" data-c="b">⚫</button></span>` : `<span>${st.white === p.uid ? '⚪ أبيض' : st.black === p.uid ? '⚫ أسود' : '👀'}</span>`}</div>`;
    c.innerHTML = `<div class="card center"><h3 style="margin:0 0 6px">♟️ مين يلعب شطرنج؟</h3>${amHost ? '<p class="small muted">اختار لاعب للأبيض ولاعب للأسود، والباقي هيتفرجوا.</p>' : '<p class="small muted">القائد بيختار اللاعبين...</p>'}${ppl.map(row).join('')}
      ${amHost ? '<button class="btn btn-secondary btn-sm" id="ch-rnd" type="button" style="margin-top:8px">🎲 اختيار عشوائي</button><button class="btn btn-primary btn-block" id="ch-go" type="button" style="margin-top:8px" ' + (st.white && st.black ? '' : 'disabled') + '>ابدأ اللعب</button>' : ''}</div>`;
    if (!amHost) return;
    const w = (o) => writeRoom(roomCode, Object.fromEntries(Object.entries(o).map(([k, v]) => ['gameState/' + k, v])));
    c.querySelectorAll('.ch-cb').forEach(b => b.addEventListener('click', () => {
      const u = b.dataset.u, col = b.dataset.c; let white = state.white, black = state.black;
      if (col === 'w') { if (black === u) black = ''; white = white === u ? '' : u; } else { if (white === u) white = ''; black = black === u ? '' : u; }
      w({ white, black });
    }));
    c.querySelector('#ch-rnd').addEventListener('click', () => { const ids = shuffle(ppl.map(p => p.uid)); w({ white: ids[0], black: ids[1] }); });
    c.querySelector('#ch-go').addEventListener('click', () => { if (state.white && state.black) w(startFields(state.white, state.black)); });
  }

  async function sendMove(f, t, p) {
    const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
    set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${state.ply}:${f}:${t}:${p || ''}`);
  }
  function onSquare(e) {
    const el = e.target.closest('.ch-sq'); if (!el || !state || state.phase !== 'play') return;
    const st = state, myColor = myUid === st.white ? 'w' : myUid === st.black ? 'b' : null;
    if (!myColor || st.turn !== myColor || promo) return;
    const s = Number(el.dataset.s), p = st.board[s], lm = legalMoves(posFromState(st));
    if (sel !== null) {
      const cand = lm.filter(m => m.f === sel && m.t === s);
      if (cand.length) {
        if (cand.length > 1) { // ترقية: اختار القطعة
          promo = { f: sel, t: s }; const pr = rootEl.querySelector('#ch-promo');
          pr.innerHTML = ['q', 'r', 'b', 'n'].map(x => `<button type="button" class="ch-pcb" data-p="${x}"><span class="ch-pc ${myColor}">${glyph(x)}</span></button>`).join('');
          pr.hidden = false;
          pr.onclick = (ev) => { const bb = ev.target.closest('[data-p]'); if (!bb) return; pr.hidden = true; const pm = promo; promo = null; sel = null; sendMove(pm.f, pm.t, bb.dataset.p); render(); };
          return;
        }
        const m = cand[0]; sel = null; sendMove(m.f, m.t, ''); render(); return;
      }
    }
    sel = (p !== '.' && ((p === p.toUpperCase()) === (myColor === 'w')) && lm.some(m => m.f === s)) ? (sel === s ? null : s) : null;
    render();
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => { render(); });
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
