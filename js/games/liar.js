// "كذّاب" (Liar's Dice): كل لاعب معاه ٣ زهور مخفية. بالدور كل واحد بيزايد: "فيه على الأقل ك زهر من رقم ر" على مستوى كل الزهور
// (الزيادة لازم تكون عدد أكبر، أو نفس العدد برقم أكبر). ولو مش مصدق اللي قبله يقول "كذّاب!" وتتكشف كل الزهور.
// اللي غلط (المزايد لو كدب، أو اللي قال كذّاب لو كان المزايد صادق) بيخسر زهرة. اللي زهوره تخلص بيخرج، وآخر واحد يكسب.
// الكاشف الصح = +٥ نقط. آخر اللعبة: +٣٠/+٢٠/+١٠. أقصى مدة حوالي ٤ دقايق ونص.
// ملحوظة: الزهور بتتخزن في قاعدة البيانات (مخفية في الشاشة بس)، فمحدش يفتح أدوات المتصفح عشان يغش 😉.
import { initFirebase } from '../firebase-config.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const DICE = 3, TURN_MS = 18000, REVEAL_MS = 7000, FINAL_MS = 9000, MAX_GAME_MS = 270000, CATCH_PTS = 5;
const FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const roll = (n) => Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6));
const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);

export function validBid(q, f, prev, total) {
  if (!Number.isInteger(q) || !Number.isInteger(f) || q < 1 || q > total || f < 1 || f > 6) return false;
  if (!prev) return true;
  return q > prev.q || (q === prev.q && f > prev.f);
}

export function createLiar(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null; const botMem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');

  function rollAll(counts) { const d = {}; Object.entries(counts).forEach(([u, n]) => { if (n > 0) d[u] = roll(n); }); return d; }

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const ids = Object.values(players || kit.live).filter(p => p && p.uid).map(p => p.uid).sort(() => Math.random() - 0.5);
    const counts = {}; ids.forEach(u => { counts[u] = DICE; });
    await set(stateRef, { gid: Date.now(), phase: 'bid', round: 1, startedAt: now(), startCount: ids.length, order: ids, counts, dice: rollAll(counts), turn: ids[0], t: 1, bid: null, endsAt: now() + TURN_MS });
  }

  const nextAlive = (st, counts, from) => {
    const ord = (st.order || []).filter(u => kit.live[u]); const i = ord.indexOf(from);
    for (let k = 1; k <= ord.length; k++) { const u = ord[((i < 0 ? -1 : i) + k + ord.length) % ord.length]; if (counts[u] > 0) return u; }
    return null;
  };

  async function applyBid(st, q, f) {
    const counts = st.counts, t = (st.t || 1) + 1;
    await writeRoom(roomCode, { 'gameState/bid': { uid: st.turn, q, f }, 'gameState/turn': nextAlive(st, counts, st.turn), 'gameState/t': t, 'gameState/answers': null, 'gameState/endsAt': now() + TURN_MS });
  }

  // نهاية الجولة: loser بيخسر زهرة
  async function resolve(st, kind, loser, extra) {
    const counts = { ...st.counts }; const add = {};
    counts[loser] = Math.max(0, (counts[loser] || 1) - 1);
    if (extra && extra.winner && kit.live[extra.winner]) add[extra.winner] = CATCH_PTS;
    const out = (st.out || []).slice();
    if (counts[loser] === 0) out.push(loser);
    Object.keys(counts).forEach(u => { if (counts[u] > 0 && !kit.live[u]) { counts[u] = 0; out.push(u); } });
    const alive = Object.keys(counts).filter(u => counts[u] > 0);
    const over = (alive.length <= 1 && (st.startCount || 1) >= 2) || alive.length === 0 || (now() - st.startedAt) > MAX_GAME_MS;
    let ranking = null, bonus = null;
    if (over) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      alive.sort((a, b) => (counts[b] - counts[a]) || (sc(b) - sc(a)));
      ranking = [...alive, ...out.slice().reverse()].filter(u => kit.live[u]);
      if ((st.startCount || 1) >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'reveal', 'gameState/counts': counts, 'gameState/out': out.length ? out : null, 'gameState/finished': over, 'gameState/ranking': ranking, 'gameState/bonus': bonus,
      'gameState/reveal': { kind, loser, caller: (extra || {}).caller || null, bidder: st.bid ? st.bid.uid : null, bid: st.bid || null, actual: (extra || {}).actual === undefined ? null : extra.actual, dice: st.dice }, 'gameState/revealEnds': now() + REVEAL_MS, 'gameState/answers': null });
    await writeRoom(roomCode, up);
    const l = kit.live[loser];
    if (l && l.isBot && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [l.uid]: l }, 'got_wrong', 1), 900);
  }

  async function advance(st) {
    if (st.finished) { await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS }); return; }
    const counts = st.counts, r = st.reveal || {};
    const first = counts[r.loser] > 0 ? r.loser : nextAlive(st, counts, r.loser);
    await writeRoom(roomCode, { 'gameState/phase': 'bid', 'gameState/round': st.round + 1, 'gameState/dice': rollAll(counts), 'gameState/turn': first, 'gameState/t': (st.t || 1) + 1,
      'gameState/bid': null, 'gameState/answers': null, 'gameState/reveal': null, 'gameState/endsAt': now() + TURN_MS, 'gameState/revealEnds': null });
  }

  // ---- الكمبيوتر ----
  function botMove(st, bot) {
    const { level, personality } = resolveBot(bot);
    const acc = Math.min(0.95, Math.max(0.25, level.acc + personality.accMod));
    const own = st.dice[bot.uid] || [], total = sum(st.counts), others = total - own.length;
    const mine = (f) => own.filter(x => x === f).length;
    const exp = (f) => mine(f) + others / 6;
    const prev = st.bid;
    const cands = [];
    for (let f = 1; f <= 6; f++) { const q = (!prev) ? 1 : (f > prev.f ? prev.q : prev.q + 1); if (validBid(q, f, prev, total)) cands.push({ q, f, m: exp(f) - q }); }
    if (!prev) {
      const best = [1, 2, 3, 4, 5, 6].sort((a, b) => mine(b) - mine(a) || Math.random() - 0.5)[0];
      const q = Math.max(1, Math.min(total, Math.floor(exp(best))));
      return { q, f: best };
    }
    const pm = exp(prev.f) - prev.q;                       // لو سالب كتير يبقى المزايدة السابقة مبالغ فيها
    const callP = 1 / (1 + Math.exp(-(-pm - 0.6) * (1.2 + acc)));
    if (!cands.length || Math.random() < callP * (0.6 + acc * 0.5)) return { liar: true };
    cands.sort((a, b) => b.m - a.m);
    if (cands[0].m < -1.6 && Math.random() < acc) return { liar: true };
    const pick = Math.random() < (1 - acc) * 0.5 ? cands[Math.floor(Math.random() * cands.length)] : cands[Math.min(cands.length - 1, Math.random() < 0.3 ? 1 : 0)];
    return { q: pick.q, f: pick.f };
  }
  function botTurn(st) {
    const bot = kit.live[st.turn];
    if (!bot || !bot.isBot) return;
    const mk = `${st.gid}:${st.t}`;
    let m = botMem[bot.uid];
    if (!m || m.key !== mk) {
      const { level, personality } = resolveBot(bot); const [a, b] = level.delay;
      m = botMem[bot.uid] = { key: mk, at: now() + (a + Math.random() * (b - a)) * 1.3 * personality.speed, mv: botMove(st, bot), sent: false };
    }
    if (!m.sent && now() >= m.at && now() < st.endsAt - 800) {
      m.sent = true;
      writeRoom(roomCode, { [`gameState/answers/${bot.uid}`]: m.mv.liar ? `${st.t}:L` : `${st.t}:${m.mv.q}:${m.mv.f}` });
    }
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase === 'reveal') { if (!busy && t >= (st.revealEnds || 0)) { busy = true; advance(st).finally(() => { busy = false; }); } return; }
    if (st.phase !== 'bid') return;
    botTurn(st);
    if (busy) return;
    const done = (p) => { busy = true; p.finally(() => { busy = false; }); };
    const total = sum(st.counts);
    if (!kit.live[st.turn]) { done(resolve(st, 'timeout', st.turn)); return; }
    const raw = (st.answers || {})[st.turn];
    if (raw && String(raw).startsWith(`${st.t}:`)) {
      const parts = String(raw).split(':');
      if (parts[1] === 'L' && st.bid) {
        const actual = Object.values(st.dice).reduce((n, d) => n + d.filter(x => x === st.bid.f).length, 0);
        const bidTrue = actual >= st.bid.q;
        const loser = bidTrue ? st.turn : st.bid.uid, winner = bidTrue ? st.bid.uid : st.turn;
        done(resolve(st, 'liar', loser, { caller: st.turn, actual, winner })); return;
      }
      const q = Number(parts[1]), f = Number(parts[2]);
      if (validBid(q, f, st.bid, total)) { done(applyBid(st, q, f)); return; }
      done(writeRoom(roomCode, { 'gameState/answers': null })); return;
    }
    if (t >= st.endsAt) done(resolve(st, 'timeout', st.turn));
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#lr-timer');
    if (!el || !state) return;
    const left = Math.max(0, Math.ceil((((state.phase === 'bid') ? state.endsAt : state.revealEnds) - now()) / 1000));
    el.textContent = state.phase === 'bid' ? `⏱ ${left}` : `الجاية بعد ${left}`;
    el.style.color = state.phase === 'bid' && left <= 5 ? 'var(--danger,#ef4444)' : '';
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const diceStr = (arr) => (arr || []).map(x => `<span style="font-size:30px;">${FACE[x]}</span>`).join(' ');
  const bidStr = (b) => b ? `${b.q} × ${FACE[b.f]}` : '—';
  function refreshLive() { const r = rootEl && rootEl.querySelector('#lr-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid); }
  function boardHtml(st) {
    const ids = [...(st.order || []).filter(u => st.counts[u] > 0), ...(st.out || []).slice().reverse()].filter(u => kit.live[u]);
    return ids.map(u => `<div class="row justify-between small" style="padding:5px 8px;border-radius:8px;${u === st.turn && st.phase === 'bid' ? 'background:var(--primary);color:#fff;' : u === myUid ? 'background:var(--bg-elevated);' : ''}${st.counts[u] > 0 ? '' : 'opacity:.5;'}">
      <span>${nameOf(u)}${st.bid && st.bid.uid === u && st.phase === 'bid' ? ' 💬' : ''}</span><span>${st.counts[u] > 0 ? '🎲'.repeat(st.counts[u]) : '💀'}</span></div>`).join('');
  }

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state;

    if (st.phase === 'bid') {
      const mine = st.turn === myUid, total = sum(st.counts);
      const sig = `b:${st.gid}:${st.t}:${JSON.stringify(st.counts)}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      let selQ = st.bid ? st.bid.q : 1, selF = st.bid ? Math.min(6, st.bid.f + 1) : 1;
      if (st.bid && selF <= st.bid.f) { selQ = st.bid.q + 1; selF = 1; }
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} — كل الزهور: ${total}</span><span id="lr-timer"></span></div>
          <p class="small muted mt-sm">زهورك (محدش شايفها غيرك)</p>
          <div>${st.counts[myUid] > 0 ? diceStr(st.dice[myUid]) : '💀'}</div>
          <div class="mt-md" style="padding:10px;border-radius:12px;background:var(--bg-elevated);">
            <div class="small muted">آخر مزايدة${st.bid ? ` (${nameOf(st.bid.uid)})` : ''}</div>
            <div style="font-size:26px;font-weight:700;">${st.bid ? `${st.bid.q} × ${FACE[st.bid.f]}` : 'لسه محدش زايد'}</div>
          </div>
          ${mine ? `
            <p class="mt-md"><strong>دورك!</strong></p>
            <div class="row" style="justify-content:center;align-items:center;gap:14px;">
              <button class="btn btn-secondary" id="lr-minus">−</button><div style="font-size:26px;min-width:90px;" id="lr-q"></div><button class="btn btn-secondary" id="lr-plus">+</button>
            </div>
            <div class="row mt-sm" style="justify-content:center;gap:6px;flex-wrap:wrap;">${[1, 2, 3, 4, 5, 6].map(f => `<button class="btn btn-secondary lr-f" data-f="${f}" style="font-size:24px;padding:4px 10px;">${FACE[f]}</button>`).join('')}</div>
            <p id="lr-err" class="small" style="color:var(--danger,#ef4444);min-height:18px;margin:6px 0 0;"></p>
            <button class="btn btn-primary btn-block" id="lr-bid">زايد</button>
            ${st.bid ? '<button class="btn btn-block mt-sm" id="lr-liar" style="background:var(--danger,#ef4444);color:#fff;">كذّاب! 🤥</button>' : ''}` : `<p class="muted mt-md">الدور على <strong>${nameOf(st.turn)}</strong>...</p>`}
        </div>
        <div class="card mt-md">${boardHtml(st)}</div>`;
      updateTimer();
      if (mine) {
        const qEl = c.querySelector('#lr-q'), err = c.querySelector('#lr-err');
        const paint = () => { qEl.innerHTML = `${selQ} × ${FACE[selF]}`; c.querySelectorAll('.lr-f').forEach(b => { b.style.background = Number(b.dataset.f) === selF ? 'var(--primary)' : ''; }); };
        paint();
        c.querySelector('#lr-minus').addEventListener('click', () => { selQ = Math.max(1, selQ - 1); paint(); });
        c.querySelector('#lr-plus').addEventListener('click', () => { selQ = Math.min(total, selQ + 1); paint(); });
        c.querySelectorAll('.lr-f').forEach(b => b.addEventListener('click', () => { selF = Number(b.dataset.f); paint(); }));
        const send = async (val) => {
          const { rtdb } = await initFirebase();
          const { ref, set } = await import(DB);
          c.querySelectorAll('button').forEach(b => { b.disabled = true; });
          await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${st.t}:${val}`);
        };
        c.querySelector('#lr-bid').addEventListener('click', () => {
          if (!validBid(selQ, selF, st.bid, total)) { err.textContent = 'لازم تزوّد العدد، أو تختار نفس العدد برقم أكبر'; return; }
          send(`${selQ}:${selF}`);
        });
        const lb = c.querySelector('#lr-liar'); if (lb) lb.addEventListener('click', () => send('L'));
      }
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const r = st.reveal || {};
      const rows = Object.entries(r.dice || {}).map(([u, d]) => `<div class="row justify-between" style="padding:4px 8px;${u === r.loser ? 'color:var(--danger,#ef4444);' : ''}"><span>${nameOf(u)}</span><span>${(d || []).map(x => `<span style="font-size:24px;${r.bid && x === r.bid.f ? 'background:var(--primary);border-radius:6px;padding:0 2px;color:#fff;' : ''}">${FACE[x]}</span>`).join(' ')}</span></div>`).join('');
      const msg = r.kind === 'liar'
        ? `${nameOf(r.caller)} قال كذّاب على ${nameOf(r.bidder)} (${bidStr(r.bid)}) — اللي طلع فعلاً: <strong>${r.actual}</strong><br><strong>${r.loser === r.caller ? 'المزايدة كانت صح، ' : 'المزايدة كانت كدب، '}${nameOf(r.loser)} خسر زهرة 🎲</strong>`
        : `⏰ الوقت خلص على ${nameOf(r.loser)} وخسر زهرة 🎲`;
      c.innerHTML = `
        <div class="card center"><div class="row justify-between small muted"><span>الجولة ${st.round}</span><span id="lr-timer"></span></div>
          <p class="mt-sm" style="line-height:1.8;">${msg}</p></div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md">${boardHtml(st)}</div>
        ${st.finished ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer();
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const b = st.bonus && st.bonus[u];
        return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span><span class="small">${st.counts[u] > 0 ? '🎲'.repeat(st.counts[u]) : '💀'} ${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</span></div>`; }).join('');
      c.innerHTML = `
        <div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">آخر واحد صمد: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="lr-rank"></div></div>`;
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
        if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st; render();
      });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
