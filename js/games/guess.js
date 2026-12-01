// "خمّن اللي معاه": الأول بتتفقوا على تصنيف (أجهزة كهربائية / أثاث / أكل / مشروبات) بالتصويت.
// بعدين كل واحد بيبقى معاه حاجة من التصنيف (بتشوفها إنت بس)، ومهمتك تعرف الحاجة اللي مع لاعب تاني معيّن ليك.
// إنت بتكتب أي سؤال (زي "هل هي في المطبخ؟ بتتاكل؟") واللاعب التاني بيرد بـ أيوه / لأ / مش عارف.
// لو اللاعب التاني كمبيوتر بيرد تلقائي. وبعد ما تحس إنك عرفتها بتخمّن من الصور (محاولتين بس).
// النقاط: لو لقيتها = ٤٠ - (٤ × عدد أسئلتك قبل التخمين الصح) وبحد أدنى ١٠. جولتين، وآخر اللعبة +٣٠/+٢٠/+١٠.
// ملحوظة: الحاجات متخزنة في قاعدة البيانات (مخفية في الشاشة بس)، فبلاش غش من أدوات المتصفح 😉.
import { initFirebase } from '../firebase-config.js';
import { CATS, CAT_IDS, answerFor, winnerOfVotes, enOf, autoAnswer } from './cats.js';
import { picHtml, hydrate, preload } from '../images.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const TOTAL = 2, PICK_MS = 14000, ROUND_MS = 100000, REVEAL_MS = 8000, FINAL_MS = 9000, MAXQ = 8, MAXG = 2, CANDS = 12, QLEN = 70;

const num = (a, b) => Number(a) - Number(b);
const listOf = (obj) => Object.keys(obj || {}).sort(num).map(k => ({ n: Number(k), ...obj[k] }));
const ANS = { y: 'أيوه ✅', n: 'لأ ❌', u: 'مش عارف 🤷' };

export function createGuess(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null; const botMem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');

  const inverse = (st) => { const inv = {}; Object.entries(st.targets || {}).forEach(([a, t]) => { inv[t] = a; }); return inv; };
  const qsOf = (st, u) => listOf((st.qa || {})[u]);
  const gsOf = (st, u) => listOf((st.gs || {})[u]);
  const solvedBy = (st, u) => { const truth = st.items[st.targets[u]]; return gsOf(st, u).slice(0, MAXG).find(g => st.cands[g.i] === truth) || null; };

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
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/qa': null, 'gameState/gs': null, 'gameState/cnt': null, 'gameState/result': null, 'gameState/revealEnds': null };

  async function startPlay(st) {
    const key = `p:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const cat = winnerOfVotes(st.votes, st.cats || CAT_IDS);
    const d = dealRound(cat, liveIds());
    await writeRoom(roomCode, { ...resetRound, 'gameState/phase': 'play', 'gameState/cat': cat, 'gameState/round': 1, 'gameState/items': d.items, 'gameState/targets': d.targets, 'gameState/cands': d.cands, 'gameState/endsAt': now() + ROUND_MS });
  }

  async function settle(st) {
    const key = `s:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const result = {}, add = {};
    kit.participants().forEach(p => {
      const target = st.targets[p.uid], truth = st.items[target];
      const hit = solvedBy(st, p.uid);
      const q = hit ? (hit.q || 0) : qsOf(st, p.uid).length;
      const pts = hit ? Math.max(10, 40 - 4 * q) : 0;
      result[p.uid] = { target, truth, solved: !!hit, q: qsOf(st, p.uid).length, g: Math.min(MAXG, gsOf(st, p.uid).length), pts };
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
    await writeRoom(roomCode, { ...resetRound, 'gameState/phase': 'play', 'gameState/round': st.round + 1, 'gameState/items': d.items, 'gameState/targets': d.targets, 'gameState/cands': d.cands, 'gameState/endsAt': now() + ROUND_MS });
  }

  // القائد بيستقبل أسئلة اللاعبين وردودهم ويسجّلها (اللاعبين بيكتبوا في answers/votes بتاعتهم بس)
  function processInputs(st) {
    const up = {}; const inv = inverse(st);
    const qaNow = (u, n) => (((st.qa || {})[u] || {})[n]) || null;
    kit.participants().forEach(p => {
      const u = p.uid, cnt = (st.cnt || {})[u] || {};
      const raw = String((st.answers || {})[u] || '');
      const parts = raw.split('|');
      if (parts[0] === 'Q') {
        const n = Number(parts[1]), text = parts.slice(2).join('|').trim().slice(0, QLEN);
        if (n > (cnt.q || 0) && n <= MAXQ && text && !qaNow(u, n)) {
          const entry = { t: text };
          const tg = kit.live[st.targets[u]];
          if (tg && tg.isBot) entry.a = autoAnswer(st.cat, st.items[tg.uid], text);   // الكمبيوتر بيرد تلقائي
          up[`gameState/qa/${u}/${n}`] = entry; up[`gameState/cnt/${u}/q`] = n;
        }
      } else if (parts[0] === 'G') {
        const k = Number(parts[1]), idx = Number(parts[2]);
        if (k > (cnt.g || 0) && k <= MAXG && idx >= 0 && idx < st.cands.length) {
          up[`gameState/gs/${u}/${k}`] = { i: idx, q: qsOf(st, u).length }; up[`gameState/cnt/${u}/g`] = k;
        }
      }
      // رد اللاعب (كمسؤول) على سؤال اللي بيسأله
      const asker = inv[u];
      const rep = String((st.votes || {})[u] || '').split(':');
      if (asker && rep.length === 3 && rep[0] === asker) {
        const n = Number(rep[1]), a = rep[2], q = qaNow(asker, n);
        if (q && q.a === undefined && ['y', 'n', 'u'].includes(a)) up[`gameState/qa/${asker}/${n}/a`] = a;
      }
    });
    if (Object.keys(up).length) writeRoom(roomCode, up);
  }

  // الكمبيوتر وهو بيسأل: بيسأل أسئلة من القايمة ويتابع إجاباتها، وبعدها بيخمّن
  function botsPlay(st) {
    Object.values(kit.live).filter(p => p && p.isBot).forEach(bot => {
      const target = st.targets[bot.uid]; if (!target) return;
      const mk = `${st.gid}:${st.round}`;
      let m = botMem[bot.uid];
      if (!m || m.key !== mk) {
        const { level, personality } = resolveBot(bot);
        const acc = Math.min(0.95, Math.max(0.25, level.acc + personality.accMod));
        m = botMem[bot.uid] = { key: mk, nextAt: now() + 4000 + Math.random() * 3000, busy: false, plannedQ: 2 + Math.floor(Math.random() * 3) + (acc > 0.8 ? 1 : 0), acc };
      }
      const qs = qsOf(st, bot.uid), gs = gsOf(st, bot.uid);
      const truth = st.items[target];
      if (m.busy || gs.some(g => st.cands[g.i] === truth) || gs.length >= MAXG || now() < m.nextAt) return;
      if (qs.some(q => q.a === undefined)) return;                        // مستني رد اللاعب
      const cat = st.cat, c = CATS[cat];
      const cons = st.cands.map((n, i) => ({ n, i })).filter(x => !gs.some(g => g.i === x.i) &&
        qs.every(q => q.k === undefined || q.a === 'u' || answerFor(cat, x.n, q.k) === (q.a === 'y')));
      const { level, personality } = resolveBot(bot); const [a, b] = level.delay;
      m.nextAt = now() + (a + Math.random() * (b - a)) * 1.2 * personality.speed + 1200;
      m.busy = true;
      if (qs.length < Math.min(MAXQ, m.plannedQ) && cons.length > 1) {
        const asked = qs.map(q => q.k).filter(k => k !== undefined);
        const unasked = c.questions.map((_, i) => i).filter(i => !asked.includes(i));
        const qi = Math.random() < m.acc
          ? unasked.map(i => ({ i, d: Math.abs(cons.filter(x => answerFor(cat, x.n, i)).length - cons.length / 2) })).sort((x, y) => x.d - y.d)[0].i
          : unasked[Math.floor(Math.random() * unasked.length)];
        const n = qs.length + 1, tg = kit.live[target];
        const entry = { t: c.questions[qi][1], k: qi };
        if (tg && tg.isBot) entry.a = answerFor(cat, truth, qi) ? 'y' : 'n';
        writeRoom(roomCode, { [`gameState/qa/${bot.uid}/${n}`]: entry }).finally(() => { m.busy = false; });
      } else {
        const all = st.cands.map((n, i) => ({ n, i })).filter(x => !gs.some(g => g.i === x.i));
        const arr = (cons.length && Math.random() < m.acc) ? cons : all;
        const pick = arr[Math.floor(Math.random() * arr.length)];
        writeRoom(roomCode, { [`gameState/gs/${bot.uid}/${gs.length + 1}`]: { i: pick.i, q: qs.length } }).finally(() => { m.busy = false; });
      }
    });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (st.phase === 'pick') {
      Object.values(kit.live).filter(p => p && p.isBot).forEach(b => {
        const m = botMem['v' + b.uid] = botMem['v' + b.uid] || { key: st.gid, at: now() + 1500 + Math.random() * 5000, sent: false };
        if (m.key !== st.gid) { m.key = st.gid; m.sent = false; m.at = now() + 1500 + Math.random() * 5000; }
        if (!m.sent && now() >= m.at && (st.votes || {})[b.uid] === undefined) { m.sent = true; writeRoom(roomCode, { [`gameState/votes/${b.uid}`]: CAT_IDS[Math.floor(Math.random() * CAT_IDS.length)] }); }
      });
    }
    if (st.phase === 'play') { processInputs(st); botsPlay(st); }
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).finally(() => { busy = false; }); };
    if (st.phase === 'pick') {
      const need = kit.participants(), v = st.votes || {};
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(startPlay);
    } else if (st.phase === 'play') {
      const need = kit.participants();
      const done = (p) => !!solvedBy(st, p.uid) || gsOf(st, p.uid).length >= MAXG;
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
    return kit.participants().filter(p => p.uid !== myUid).map(p =>
      `<div class="row justify-between small" style="padding:4px 8px;"><span>${esc(p.name || 'لاعب')} ${solvedBy(st, p.uid) ? '✅' : ''}</span><span class="muted">${qsOf(st, p.uid).length} أسئلة · ${gsOf(st, p.uid).length}/${MAXG} تخمين</span></div>`).join('');
  }
  function refreshLive() {
    const o = rootEl && rootEl.querySelector('#gs-others'); if (o && state && state.phase === 'play' && kit) o.innerHTML = othersHtml(state);
    const r = rootEl && rootEl.querySelector('#gs-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#gs-got'); if (g && state && state.phase === 'pick') g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).length} من ${kit.participants().length}`;
  }

  async function dbSet(path, val) {
    const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
    await set(ref(rtdb, `rooms/${roomCode}/gameState/${path}`), val);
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
      if (!mine) c.querySelectorAll('.gs-cat').forEach(b => b.addEventListener('click', () => {
        c.querySelectorAll('.gs-cat').forEach(x => { x.disabled = true; });
        dbSet(`votes/${myUid}`, b.dataset.c);
      }));
      return;
    }

    if (st.phase === 'play') {
      const target = st.targets[myUid], truth = st.items[target], cat = CATS[st.cat];
      const myQs = qsOf(st, myUid), myGs = gsOf(st, myUid);
      const solved = !!solvedBy(st, myUid), over = solved || myGs.length >= MAXG;
      const pendingMine = myQs.some(q => q.a === undefined);
      const asker = inverse(st)[myUid];
      const toMe = asker ? qsOf(st, asker) : [];
      const pendingToMe = toMe.find(q => q.a === undefined) || null;
      if (c.dataset.pre !== `${st.gid}:${st.round}`) { c.dataset.pre = `${st.gid}:${st.round}`; preload((st.cands || []).map(n => ({ name: n, en: enOf(n) }))); }
      const sig = `p:${st.gid}:${st.round}:${myQs.map(q => q.n + (q.a || '-')).join(',')}:${myGs.map(g => g.i).join(',')}:${toMe.map(q => q.n + (q.a || '-')).join(',')}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      const oldInp = c.querySelector('#gs-input'); const keepVal = oldInp ? oldInp.value : ''; const hadFocus = oldInp && document.activeElement === oldInp;
      c.dataset.sig = sig;
      const qLeft = MAXQ - myQs.length;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>${cat.icon} ${esc(cat.name)} — الجولة ${st.round} من ${st.total}</span><span id="gs-timer"></span></div>
          <p class="small muted mt-sm">الحاجة اللي معاك (الباقيين بيحاولوا يعرفوها)</p>
          <div style="display:flex;justify-content:center;margin-top:6px;">${picHtml(st.items[myUid], { en: enOf(st.items[myUid]), w: 130, h: 130, noName: true })}</div>
          <div style="font-size:20px;font-weight:700;margin-top:6px;">${esc(st.items[myUid])}</div>
        </div>
        ${pendingToMe ? `<div class="card mt-md" style="border:2px solid var(--primary);">
          <div class="small muted">${nameOf(asker)} بيسألك:</div>
          <div style="font-size:19px;font-weight:700;margin:6px 0 10px;">${esc(pendingToMe.t)}</div>
          <div class="row" style="gap:8px;"><button class="btn btn-primary gs-rep" data-a="y" style="flex:1;">أيوه ✅</button><button class="btn btn-secondary gs-rep" data-a="n" style="flex:1;">لأ ❌</button><button class="btn btn-secondary gs-rep" data-a="u" style="flex:1;">مش عارف</button></div></div>` : ''}
        <div class="card mt-md">
          <div style="padding:8px;border-radius:12px;background:var(--bg-elevated);text-align:center;">مهمتك: اعرف اللي مع <strong>${nameOf(target)}</strong></div>
          ${myQs.length ? `<div class="mt-sm">${myQs.map(q => `<div class="row justify-between small" style="padding:5px 8px;border-bottom:1px solid var(--border,#2a3352);"><span>${esc(q.t)}</span><strong style="color:${q.a === 'y' ? 'var(--success)' : q.a === 'n' ? 'var(--danger,#ef4444)' : 'inherit'};">${q.a ? ANS[q.a] : '⏳ مستني الرد'}</strong></div>`).join('')}</div>` : ''}
          ${over ? `<p class="${solved ? 'success' : 'muted'} center mt-md">${solved ? 'لقيتها! 🎉 مستنيين الباقي...' : 'خلصت تخميناتك، مستنيين الباقي...'}</p>` : `
            <div class="small muted mt-md">اسأل ${esc(kit.live[target] ? (kit.live[target].name || '') : '')} سؤال بيتجاوب بأيوه أو لأ (باقي ${qLeft} أسئلة)</div>
            <div class="row mt-sm" style="gap:6px;"><input id="gs-input" class="input" maxlength="${QLEN}" placeholder="${pendingMine ? 'مستني رد على سؤالك...' : 'مثلاً: هل هي في المطبخ؟'}" autocomplete="off" ${(pendingMine || qLeft <= 0) ? 'disabled' : ''} style="flex:1;"><button class="btn btn-primary" id="gs-ask" ${(pendingMine || qLeft <= 0) ? 'disabled' : ''}>اسأل</button></div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">${cat.questions.map((q, i) => `<button class="btn btn-secondary gs-sug" data-i="${i}" ${(pendingMine || qLeft <= 0) ? 'disabled' : ''} style="font-size:12px;padding:4px 8px;">${esc(q[1])}</button>`).join('')}</div>`}
        </div>
        <div class="card mt-md">
          <div class="small muted" style="margin-bottom:6px;">خمّن الحاجة (${MAXG - Math.min(MAXG, myGs.length)} محاولات)</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">${st.cands.map((n, i) => {
            const used = myGs.some(g => g.i === i);
            return `<button class="gs-g" data-i="${i}" ${(used || over) ? 'disabled' : ''} style="all:unset;cursor:pointer;text-align:center;${used ? 'opacity:.35;' : ''}${over ? 'pointer-events:none;' : ''}">${picHtml(n, { en: enOf(n), w: 96, h: 96, noName: true, style: 'width:100%;height:auto;aspect-ratio:1/1;' })}<div class="small" style="margin-top:3px;${used ? 'text-decoration:line-through;' : ''}">${esc(n)}</div></button>`;
          }).join('')}</div>
        </div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:4px;">الباقيين</div><div id="gs-others"></div></div>`;
      refreshLive(); updateTimer(); hydrate(c);

      const inp = c.querySelector('#gs-input');
      if (inp) { inp.value = keepVal; if (hadFocus && !inp.disabled) inp.focus(); }
      const sendQ = (text) => {
        text = String(text || '').trim().slice(0, QLEN); if (!text || pendingMine || qLeft <= 0) return;
        c.querySelectorAll('#gs-ask, .gs-sug, #gs-input').forEach(b => { b.disabled = true; });
        dbSet(`answers/${myUid}`, `Q|${myQs.length + 1}|${text}`);
      };
      const askBtn = c.querySelector('#gs-ask');
      if (askBtn) { askBtn.addEventListener('click', () => sendQ(inp.value)); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendQ(inp.value); } }); }
      c.querySelectorAll('.gs-sug').forEach(b => b.addEventListener('click', () => sendQ(cat.questions[Number(b.dataset.i)][1])));
      c.querySelectorAll('.gs-g').forEach(b => b.addEventListener('click', () => {
        c.querySelectorAll('.gs-g').forEach(x => { x.style.pointerEvents = 'none'; });
        dbSet(`answers/${myUid}`, `G|${myGs.length + 1}|${b.dataset.i}`);
      }));
      c.querySelectorAll('.gs-rep').forEach(b => b.addEventListener('click', () => {
        c.querySelectorAll('.gs-rep').forEach(x => { x.disabled = true; });
        dbSet(`votes/${myUid}`, `${asker}:${pendingToMe.n}:${b.dataset.a}`);
      }));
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
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
