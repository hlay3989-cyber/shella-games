// "المزاد": ٧ جولات. كل جولة منتج بيتباع بمزايدة سرية، والكل بيكتب أعلى سعر مستعد يدفعه (من فلوس اللعبة).
// صاحب أعلى مزايدة بياخد المنتج ويدفع سعره، وبيتكشف السعر الحقيقي: الربح = السعر الحقيقي - اللي دفعه.
// كل واحد بيبدأ بـ ٣٠٬٠٠٠ جنيه. الثروة في الآخر = الفلوس اللي فضلت + سعر المنتجات اللي كسبتها.
// النقاط: من يكسب جولة بربح = +١٠. آخر اللعبة: +٣٠/+٢٠/+١٠ للأغنى. (الأسعار تقريبية)
import { initFirebase } from '../firebase-config.js';
import { PRICES } from '../content/banks/prices.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { picHtml, hydrate, preload } from '../images.js';
import { DB, now, esc, fmt, toNum, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const START_CASH = 30000, BID_MS = 22000, REVEAL_MS = 7000, FINAL_MS = 9000, WIN_PTS = 10;

// ٧ منتجات: ٣ صغيرة (أقل من ٢٠٠)، ٢ متوسطة، ٢ كبيرة (١٢٠٠٠ - ٣٠٠٠٠)
function pickItems() {
  const small = shuffle(PRICES.filter(p => p.price >= 40 && p.price < 200)).slice(0, 3);
  const mid = shuffle(PRICES.filter(p => p.price >= 200 && p.price <= 1500)).slice(0, 2);
  const big = shuffle(PRICES.filter(p => p.price >= 12000 && p.price <= 30000)).slice(0, 2);
  return shuffle([...small, ...mid, ...big]);
}

export function createAuction(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null; const botMem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const items = pickItems(), cash = {}, assets = {};
    Object.values(players || kit.live).forEach(p => { if (p && p.uid) { cash[p.uid] = START_CASH; assets[p.uid] = 0; } });
    await set(stateRef, { gid: Date.now(), phase: 'bidding', round: 1, total: items.length, items, cash, assets, endsAt: now() + BID_MS });
  }

  const wealth = (st, u) => ((st.cash || {})[u] || 0) + ((st.assets || {})[u] || 0);

  async function settle(st) {
    const key = `s:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    const item = st.items[st.round - 1];
    const cash = { ...(st.cash || {}) }, assets = { ...(st.assets || {}) };
    const bids = {};
    kit.participants().forEach(p => {
      const b = Number((st.answers || {})[p.uid]);
      bids[p.uid] = (isFinite(b) && b > 0 && b <= (cash[p.uid] || 0)) ? Math.floor(b) : 0;
    });
    const top = Math.max(0, ...Object.values(bids));
    const tied = top > 0 ? Object.keys(bids).filter(u => bids[u] === top) : [];
    const winner = tied.length ? tied[Math.floor(Math.random() * tied.length)] : null;
    const add = {};
    let profit = 0;
    if (winner) {
      cash[winner] -= top; assets[winner] = (assets[winner] || 0) + item.price; profit = item.price - top;
      if (profit > 0) add[winner] = WIN_PTS;
    }
    const last = st.round >= st.total;
    let ranking = null, bonus = null;
    if (last) {
      const w = (u) => (cash[u] || 0) + (assets[u] || 0);
      ranking = Object.keys(cash).filter(u => kit.live[u]).sort((a, b) => w(b) - w(a));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'reveal', 'gameState/cash': cash, 'gameState/assets': assets,
      'gameState/result': { winner, top, price: item.price, profit, bids, tied: tied.length > 1 }, 'gameState/ranking': ranking, 'gameState/bonus': bonus, 'gameState/revealEnds': now() + REVEAL_MS });
    await writeRoom(roomCode, up);
    const w = winner && kit.live[winner];
    if (w && w.isBot && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [w.uid]: w }, profit > 0 ? 'got_right' : 'got_wrong', 1), 800);
  }

  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS }); return; }
    await writeRoom(roomCode, { 'gameState/phase': 'bidding', 'gameState/round': st.round + 1, 'gameState/answers': null, 'gameState/result': null, 'gameState/endsAt': now() + BID_MS, 'gameState/revealEnds': null });
  }

  function botsBid(st) {
    const item = st.items[st.round - 1];
    Object.values(kit.live).filter(p => p && p.isBot).forEach(bot => {
      const mk = `${st.gid}:${st.round}`;
      let m = botMem[bot.uid];
      if (!m || m.key !== mk) {
        const { level, personality } = resolveBot(bot);
        const cash = (st.cash || {})[bot.uid] || 0;
        // تقدير بنسبة غلط حسب المستوى، وبيدفع أقل من تقديره (بيدور على ربح) والجريء بيزايد أكتر
        const est = item.price * (1 + (Math.random() * 2 - 1) * level.noise * 1.6);
        let bid = est * (0.55 + personality.risk * 0.3 + Math.random() * 0.15);
        if (Math.random() < 0.12) bid = 0;                        // أحياناً بيعدّي
        bid = Math.min(Math.floor(bid), Math.floor(cash * (0.5 + personality.risk * 0.4)));
        const [a, b] = level.delay;
        m = botMem[bot.uid] = { key: mk, at: now() + (a + Math.random() * (b - a)) * 1.5 * personality.speed, bid, sent: false };
      }
      if (!m.sent && now() >= m.at && now() < st.endsAt - 500) { m.sent = true; writeRoom(roomCode, { [`gameState/answers/${bot.uid}`]: Math.max(0, m.bid) }); }
    });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (st.phase === 'bidding') botsBid(st);
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    if (st.phase === 'bidding') {
      const need = kit.participants(), a = st.answers || {};
      if ((need.length && need.every(p => a[p.uid] !== undefined)) || t >= st.endsAt) run(settle);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#au-timer');
    if (!el || !state) return;
    const left = Math.max(0, Math.ceil((((state.phase === 'bidding') ? state.endsAt : state.revealEnds) - now()) / 1000));
    el.textContent = state.phase === 'bidding' ? `⏱ ${left}` : `الجاية بعد ${left}`;
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#au-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#au-got'); if (g && state && state.phase === 'bidding') g.textContent = `زايدوا: ${Object.keys(state.answers || {}).length} من ${kit.participants().length}`;
  }
  const wealthRows = (st) => Object.keys(st.cash || {}).filter(u => kit.live[u]).sort((a, b) => wealth(st, b) - wealth(st, a)).map(u =>
    `<div class="row justify-between small" style="padding:4px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${nameOf(u)}</span><span>💵 ${fmt(st.cash[u])} + 📦 ${fmt((st.assets || {})[u] || 0)}</span></div>`).join('');

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state, item = st.items[st.round - 1];

    if (st.phase === 'bidding') {
      const mine = (st.answers || {})[myUid];
      const sig = `b:${st.gid}:${st.round}:${mine === undefined ? '' : mine}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      const keep = c.querySelector('#au-input') ? c.querySelector('#au-input').value : '';
      c.dataset.sig = sig;
      const cash = (st.cash || {})[myUid] || 0;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>المنتج ${st.round} من ${st.total}</span><span id="au-timer"></span></div>
          <div style="display:flex;justify-content:center;margin:8px 0;">${picHtml(item.item, { w: 170, h: 170, noName: true })}</div>
          <h2 class="page-title" style="font-size:21px;">${esc(item.item)}</h2>
          <p class="small muted">فلوسك: <strong>${fmt(cash)}</strong> جنيه</p>
          ${mine !== undefined ? `<p class="success mt-md">مزايدتك: ${fmt(mine)} جنيه ✅<br><span class="muted small">مستنيين الباقي...</span></p>` : `
            <p class="small muted mt-sm">اكتب أعلى سعر مستعد تدفعه. لو كسبت هتدفع مزايدتك وتاخد المنتج بسعره الحقيقي. (٠ = مش هزايد)</p>
            <input id="au-input" class="input mt-sm" inputmode="numeric" placeholder="مزايدتك بالجنيه" autocomplete="off" style="text-align:center;font-size:20px;">
            <p id="au-err" class="small" style="color:var(--danger,#ef4444);min-height:18px;margin:6px 0 0;"></p>
            <button class="btn btn-primary btn-block" id="au-send">زايد</button>`}
          <p class="muted small mt-md" id="au-got"></p>
        </div>
        <div class="card mt-md">${wealthRows(st)}</div>`;
      refreshLive(); updateTimer(); hydrate(c); if (st.items[st.round]) preload([st.items[st.round].item]);
      if (mine === undefined) {
        const inp = c.querySelector('#au-input'), err = c.querySelector('#au-err'), btn = c.querySelector('#au-send');
        inp.value = keep;
        const send = async () => {
          const v = toNum(inp.value || '0');
          if (!isFinite(v) || v < 0) { err.textContent = 'اكتب رقم صح'; return; }
          if (v > cash) { err.textContent = `أقصى مزايدة ${fmt(cash)} (فلوسك)`; return; }
          btn.disabled = true;
          const { rtdb } = await initFirebase();
          const { ref, set } = await import(DB);
          await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), Math.floor(v));
        };
        btn.addEventListener('click', send);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      }
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const r = st.result || {}, bids = r.bids || {};
      const rows = Object.entries(bids).sort((a, b) => b[1] - a[1]).map(([u, b]) => `<div class="row justify-between small" style="padding:4px 8px;${u === r.winner ? 'font-weight:700;' : ''}"><span>${u === r.winner ? '🏆 ' : ''}${nameOf(u)}</span><span>${b ? fmt(b) : 'ما زايدش'}</span></div>`).join('');
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>المنتج ${st.round} من ${st.total}</span><span id="au-timer"></span></div>
          <div style="display:flex;justify-content:center;">${picHtml(item.item, { w: 110, h: 110, noName: true })}</div>
          <h2 class="page-title" style="font-size:20px;margin:8px 0;">${esc(item.item)}</h2>
          <p>السعر الحقيقي: <strong class="success">${fmt(r.price)}</strong> جنيه</p>
          ${r.winner ? `<p class="mt-sm">${nameOf(r.winner)} كسبه بـ ${fmt(r.top)}${r.tied ? ' (تعادل واتحسم بالقرعة)' : ''}<br>
            <strong style="color:${r.profit >= 0 ? 'var(--success)' : 'var(--danger,#ef4444)'};">${r.profit >= 0 ? 'ربح' : 'خسارة'} ${fmt(Math.abs(r.profit))} جنيه</strong>${r.profit > 0 ? ` <span class="small">(+${WIN_PTS} نقطة)</span>` : ''}</p>` : '<p class="muted mt-sm">محدش زايد، المنتج ماتباعش</p>'}
        </div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md">${wealthRows(st)}</div>
        ${st.round >= st.total ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer(); hydrate(c);
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const b = st.bonus && st.bonus[u];
        return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span><span class="small">${fmt(wealth(st, u))} ${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</span></div>`; }).join('');
      c.innerHTML = `
        <div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلص المزاد</h2>${rk[0] ? `<p style="font-size:18px;">الأغنى: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="au-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => refreshLive());
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => {
        const st = snap.val();
        if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st; render();
      });
      ticker = setInterval(tick, 700);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
