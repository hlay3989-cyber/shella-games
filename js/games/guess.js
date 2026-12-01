// "خمّن اللي معاه": الأول بتتفقوا على تصنيف (أجهزة كهربائية / أثاث / أكل / مشروبات) بالتصويت.
// بعدين كل واحد بيبقى معاه حاجة من التصنيف (بتشوفها إنت بس)، ومهمتك تعرف الحاجة اللي مع واحد تاني معيّن ليك.
// بتسأل أسئلة (نعم/لا) والرد بييجي تلقائي، وبعدها بتخمّن من قايمة اختيارات (محاولتين بس).
// النقاط: لو لقيتها = ٤٠ - (٥ × عدد أسئلتك قبل التخمين الصح) وبحد أدنى ١٠. ٣ جولات، وآخر اللعبة +٣٠/+٢٠/+١٠.
// ملحوظة: الحاجات متخزنة في قاعدة البيانات (مخفية في الشاشة بس)، فبلاش غش من أدوات المتصفح 😉.
import { initFirebase } from '../firebase-config.js';
import { CATS, CAT_IDS, answerFor, winnerOfVotes, enOf } from './cats.js';
import { picHtml, hydrate, preload } from '../images.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const TOTAL = 3, PICK_MS = 14000, ROUND_MS = 75000, REVEAL_MS = 8000, FINAL_MS = 9000, MAXQ = 6, MAXG = 2, CANDS = 12;

// بيفك نص الحركات: "q3,q5,g2" -> {qs:[3,5], gs:[2], order:[...]}
const parse = (s) => {
  const out = { qs: [], gs: [], order: [] };
  String(s || '').split(',').filter(Boolean).forEach(tok => {
    const k = tok[0], n = Number(tok.slice(1));
    if (!isFinite(n)) return;
    if (k === 'q' && !out.qs.includes(n)) { out.qs.push(n); out.order.push(tok); }
    if (k === 'g' && !out.gs.includes(n)) { out.gs.push(n); out.order.push(tok); }
  });
  return out;
};

export function createGuess(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null; const botMem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');

  function dealRound(cat, uids) {
    const pool = shuffle(CATS[cat].items.map(i => i[0]));
    const items = {}; uids.forEach((u, i) => { items[u] = pool[i % pool.length]; });
    const order = shuffle(uids), targets = {};
    order.forEach((u, i) => { targets[u] = order[(i + 1) % order.length]; });
    const mine = Object.values(items);
    const cands = shuffle([...mine, ...pool.filter(n => !mine.includes(n))].slice(0, Math.max(CANDS, mine.length)));
    return { items, targets, cands };
  }
  const liveIds = () => kit.participants().map(p => p.uid);

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    await set(stateRef, { gid: Date.now(), phase: 'pick', round: 0, total: TOTAL, cats: CAT_IDS, endsAt: now() + PICK_MS });
  }

  async function startPlay(st) {
    const key = `p:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const cat = winnerOfVotes(st.votes, st.cats || CAT_IDS);
    const d = dealRound(cat, liveIds());
    await writeRoom(roomCode, { 'gameState/phase': 'play', 'gameState/cat': cat, 'gameState/round': 1, 'gameState/items': d.items, 'gameState/targets': d.targets, 'gameState/cands': d.cands, 'gameState/answers': null, 'gameState/endsAt': now() + ROUND_MS });
  }

  async function settle(st) {
    const key = `s:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const result = {}, add = {};
    kit.participants().forEach(p => {
      const mv = parse((st.answers || {})[p.uid]);
      const target = st.targets[p.uid], truth = st.items[target];
      let solved = false, qBefore = 0, qCount = 0;
      for (const tok of mv.order) {
        if (tok[0] === 'q') { qCount++; continue; }
        if (mv.gs.indexOf(Number(tok.slice(1))) >= MAXG) continue;
        if (st.cands[Number(tok.slice(1))] === truth) { solved = true; qBefore = qCount; break; }
      }
      const pts = solved ? Math.max(10, 40 - 5 * qBefore) : 0;
      result[p.uid] = { target, truth, solved, q: mv.qs.length, g: Math.min(MAXG, mv.gs.length), pts };
      if (pts) add[p.uid] = pts;
    });
    const last = st.round >= st.total;
    let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'reveal', 'gameState/result': result, 'gameState/ranking': ranking, 'gameState/bonus': bonus, 'gameState/revealEnds': now() + REVEAL_MS });
    await writeRoom(roomCode, up);
    const bots = Object.values(kit.live).filter(p => p.isBot);
    const ok = bots.find(b => result[b.uid] && result[b.uid].solved), no = bots.find(b => result[b.uid] && !result[b.uid].solved);
    if (ok && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [ok.uid]: ok }, 'got_right', 1), 900);
    else if (no && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [no.uid]: no }, 'got_wrong', 1), 900);
  }

  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS }); return; }
    const d = dealRound(st.cat, liveIds());
    await writeRoom(roomCode, { 'gameState/phase': 'play', 'gameState/round': st.round + 1, 'gameState/items': d.items, 'gameState/targets': d.targets, 'gameState/cands': d.cands, 'gameState/answers': null, 'gameState/result': null, 'gameState/endsAt': now() + ROUND_MS, 'gameState/revealEnds': null });
  }

  // ---- الكمبيوتر ----
  function botsPlay(st) {
    Object.values(kit.live).filter(p => p && p.isBot).forEach(bot => {
      const target = st.targets[bot.uid]; if (!target) return;
      const mk = `${st.gid}:${st.round}`;
      let m = botMem[bot.uid];
      if (!m || m.key !== mk) {
        const { level, personality } = resolveBot(bot);
        const acc = Math.min(0.95, Math.max(0.25, level.acc + personality.accMod));
        m = botMem[bot.uid] = { key: mk, nextAt: now() + 3000 + Math.random() * 3000, busy: false, plannedQ: 2 + Math.floor(Math.random() * 3) + (acc > 0.8 ? 1 : 0), acc };
      }
      const mv = parse((st.answers || {})[bot.uid]);
      const solved = mv.gs.some(g => st.cands[g] === st.items[target]);
      if (m.busy || solved || mv.gs.length >= MAXG || now() < m.nextAt) return;
      const cat = st.cat, c = CATS[cat], truth = st.items[target];
      // الحاجات اللي لسه ممكنة بعد الأسئلة اللي اتسألت
      let cons = st.cands.map((n, i) => ({ n, i })).filter(x => mv.qs.every(q => answerFor(cat, x.n, q) === answerFor(cat, truth, q)) && !mv.gs.includes(x.i));
      let tok;
      if (mv.qs.length < Math.min(MAXQ, m.plannedQ) && cons.length > 1) {
        const unasked = c.questions.map((_, i) => i).filter(i => !mv.qs.includes(i));
        let qi;
        if (Math.random() < m.acc) { // السؤال اللي بيقسم الاحتمالات أقرب لنص
          qi = unasked.map(i => ({ i, d: Math.abs(cons.filter(x => answerFor(cat, x.n, i)).length - cons.length / 2) })).sort((a, b) => a.d - b.d)[0].i;
        } else qi = unasked[Math.floor(Math.random() * unasked.length)];
        tok = `q${qi}`;
      } else {
        const all = st.cands.map((n, i) => ({ n, i })).filter(x => !mv.gs.includes(x.i));
        const arr = (cons.length && Math.random() < m.acc) ? cons : all;
        const pick = arr[Math.floor(Math.random() * arr.length)];
        tok = `g${pick.i}`;
      }
      m.busy = true;
      const { level, personality } = resolveBot(bot); const [a, b] = level.delay;
      m.nextAt = now() + (a + Math.random() * (b - a)) * 1.2 * personality.speed + 1200;
      writeRoom(roomCode, { [`gameState/answers/${bot.uid}`]: [...mv.order, tok].join(',') }).finally(() => { m.busy = false; });
    });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (st.phase === 'pick') {
      // الكمبيوتر بيصوّت عشوائي
      Object.values(kit.live).filter(p => p && p.isBot).forEach(b => {
        const m = botMem['v' + b.uid] = botMem['v' + b.uid] || { key: st.gid, at: now() + 1500 + Math.random() * 5000, sent: false };
        if (m.key !== st.gid) { m.key = st.gid; m.sent = false; m.at = now() + 1500 + Math.random() * 5000; }
        if (!m.sent && now() >= m.at && (st.votes || {})[b.uid] === undefined) { m.sent = true; writeRoom(roomCode, { [`gameState/votes/${b.uid}`]: CAT_IDS[Math.floor(Math.random() * CAT_IDS.length)] }); }
      });
    }
    if (st.phase === 'play') botsPlay(st);
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).finally(() => { busy = false; }); };
    if (st.phase === 'pick') {
      const need = kit.participants(), v = st.votes || {};
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(startPlay);
    } else if (st.phase === 'play') {
      const need = kit.participants();
      const done = (p) => { const mv = parse((st.answers || {})[p.uid]); const tg = st.targets[p.uid]; return mv.gs.some(g => st.cands[g] === st.items[tg]) || mv.gs.length >= MAXG; };
      if ((need.length && need.every(done)) || t >= st.endsAt) run(settle);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#gs-timer');
    if (!el || !state) return;
    const end = (state.phase === 'reveal') ? state.revealEnds : state.endsAt;
    const left = Math.max(0, Math.ceil(((end || 0) - now()) / 1000));
    el.textContent = state.phase === 'reveal' ? `الجاية بعد ${left}` : `⏱ ${left}`;
    el.style.color = state.phase === 'play' && left <= 10 ? 'var(--danger,#ef4444)' : '';
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  function othersHtml(st) {
    return kit.participants().filter(p => p.uid !== myUid).map(p => {
      const mv = parse((st.answers || {})[p.uid]);
      const solved = mv.gs.some(g => st.cands[g] === st.items[st.targets[p.uid]]);
      return `<div class="row justify-between small" style="padding:4px 8px;"><span>${esc(p.name || 'لاعب')} ${solved ? '✅' : ''}</span><span class="muted">${mv.qs.length} أسئلة · ${mv.gs.length}/${MAXG} تخمين</span></div>`;
    }).join('');
  }
  function refreshLive() {
    const o = rootEl && rootEl.querySelector('#gs-others'); if (o && state && state.phase === 'play' && kit) o.innerHTML = othersHtml(state);
    const r = rootEl && rootEl.querySelector('#gs-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#gs-got'); if (g && state && state.phase === 'pick') g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).length} من ${kit.participants().length}`;
  }

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state;

    if (st.phase === 'pick') {
      const mine = (st.votes || {})[myUid];
      const sig = `k:${st.gid}:${mine || ''}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>اتفقوا على التصنيف</span><span id="gs-timer"></span></div>
          <h2 class="page-title" style="font-size:20px;margin:12px 0;">اختار تصنيف اللعبة</h2>
          <div class="stack">${(st.cats || CAT_IDS).map(id => `<button class="btn btn-secondary btn-block gs-cat" data-c="${id}" ${mine ? 'disabled' : ''} style="${mine === id ? 'background:var(--primary);color:#fff;' : ''}">${CATS[id].icon} ${esc(CATS[id].name)}</button>`).join('')}</div>
          <p class="muted small mt-md">التصنيف اللي ياخد أكتر أصوات هو اللي هيتلعب</p><p class="muted small" id="gs-got"></p>
        </div>`;
      refreshLive(); updateTimer();
      if (!mine) c.querySelectorAll('.gs-cat').forEach(b => b.addEventListener('click', async () => {
        c.querySelectorAll('.gs-cat').forEach(x => { x.disabled = true; });
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        await set(ref(rtdb, `rooms/${roomCode}/gameState/votes/${myUid}`), b.dataset.c);
      }));
      return;
    }

    if (st.phase === 'play') {
      const mv = parse((st.answers || {})[myUid]);
      const target = st.targets[myUid], truth = st.items[target];
      const solved = mv.gs.some(g => st.cands[g] === truth);
      const over = solved || mv.gs.length >= MAXG;
      const cat = CATS[st.cat];
      if (!c.dataset.pre || c.dataset.pre !== `${st.gid}:${st.round}`) { c.dataset.pre = `${st.gid}:${st.round}`; preload((st.cands || []).map(n => ({ name: n, en: enOf(n) }))); }
      const sig = `p:${st.gid}:${st.round}:${mv.order.join(',')}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const qLeft = MAXQ - mv.qs.length;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>${cat.icon} ${esc(cat.name)} — الجولة ${st.round} من ${st.total}</span><span id="gs-timer"></span></div>
          <p class="small muted mt-sm">الحاجة اللي معاك (الباقيين بيحاولوا يعرفوها)</p>
          <div style="display:flex;justify-content:center;margin-top:6px;">${picHtml(st.items[myUid], { en: enOf(st.items[myUid]), w: 150, h: 150, noName: true })}</div><div style="font-size:20px;font-weight:700;margin-top:6px;">${esc(st.items[myUid])}</div>
          <div class="mt-md" style="padding:10px;border-radius:12px;background:var(--bg-elevated);">مهمتك: اعرف اللي مع <strong>${nameOf(target)}</strong></div>
          ${solved ? '<p class="success mt-md">لقيتها! 🎉 مستنيين الباقي...</p>' : over ? '<p class="muted mt-md">خلصت تخميناتك، مستنيين الباقي...</p>' : ''}
        </div>
        <div class="card mt-md">
          <div class="small muted" style="margin-bottom:6px;">اسأل (باقي لك ${qLeft} أسئلة)</div>
          <div class="stack">${cat.questions.map((q, i) => {
            const asked = mv.qs.includes(i);
            const ans = asked ? answerFor(st.cat, truth, i) : null;
            return `<button class="btn btn-secondary btn-block gs-q" data-i="${i}" ${(asked || qLeft <= 0 || over) ? 'disabled' : ''} style="text-align:right;${asked ? (ans ? 'border-color:var(--success);' : 'opacity:.7;') : ''}"><span>${esc(q[1])}</span>${asked ? `<strong style="float:left;color:${ans ? 'var(--success)' : 'var(--danger,#ef4444)'};">${ans ? 'أيوه ✅' : 'لأ ❌'}</strong>` : ''}</button>`;
          }).join('')}</div>
        </div>
        <div class="card mt-md">
          <div class="small muted" style="margin-bottom:6px;">خمّن (${MAXG - Math.min(MAXG, mv.gs.length)} محاولات)</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">${st.cands.map((n, i) => {
            const used = mv.gs.includes(i);
            return `<button class="gs-g" data-i="${i}" ${(used || over) ? 'disabled' : ''} style="all:unset;cursor:pointer;text-align:center;${used ? 'opacity:.35;' : ''}${over ? 'pointer-events:none;' : ''}">${picHtml(n, { en: enOf(n), w: 96, h: 96, noName: true, style: 'width:100%;height:auto;aspect-ratio:1/1;' })}<div class="small" style="margin-top:3px;${used ? 'text-decoration:line-through;' : ''}">${esc(n)}</div></button>`;
          }).join('')}</div>
        </div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:4px;">الباقيين</div><div id="gs-others"></div></div>`;
      refreshLive(); updateTimer(); hydrate(c);
      const send = async (tok) => {
        c.querySelectorAll('button').forEach(b => { b.disabled = true; b.style.pointerEvents = 'none'; });
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), [...mv.order, tok].join(','));
      };
      c.querySelectorAll('.gs-q').forEach(b => b.addEventListener('click', () => send(`q${b.dataset.i}`)));
      c.querySelectorAll('.gs-g').forEach(b => b.addEventListener('click', () => send(`g${b.dataset.i}`)));
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const rows = Object.entries(st.result || {}).map(([u, r]) => `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}">
        <span style="display:flex;align-items:center;gap:8px;">${picHtml(r.truth, { en: enOf(r.truth), w: 44, h: 44, noName: true })}<span>${r.solved ? '✅' : '❌'} ${nameOf(u)} ← ${nameOf(r.target)}: <strong>${esc(r.truth)}</strong></span></span>
        <span class="small">${r.solved ? `<strong style="color:var(--success);">+${r.pts}</strong>` : 'ما لقاهاش'}</span></div>`).join('');
      c.innerHTML = `
        <div class="card center"><div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="gs-timer"></span></div><h2 class="page-title" style="font-size:19px;margin-top:8px;">الحاجات كانت...</h2></div>
        <div class="card mt-md">${rows}</div>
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
        return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span>${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</div>`; }).join('');
      c.innerHTML = `
        <div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">أشطر محقق: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="gs-rank"></div></div>`;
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
