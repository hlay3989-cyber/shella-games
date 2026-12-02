// "خمّن اللي معاه": الأول بتتفقوا على تصنيف (أجهزة كهربائية / أثاث / أكل / مشروبات) بالتصويت.
// بعدين كل واحد بيبقى معاه حاجة من التصنيف (بتشوفها إنت بس)، ومهمتك تعرف الحاجة اللي مع لاعب تاني معيّن ليك.
// إنت بتكتب أي سؤال (زي "هل هي في المطبخ؟ بتتاكل؟") واللاعب التاني بيرد بـ أيوه / لأ / مش عارف.
// لاعبين حقيقيين بس (من غير كمبيوتر). وبعد ما تحس إنك عرفتها بتخمّن من الصور (محاولتين بس) وفيه بحث بالاسم.
// النقاط: لو لقيتها = ٤٠ - (٤ × عدد أسئلتك قبل التخمين الصح) وبحد أدنى ١٠. جولتين، وآخر اللعبة +٣٠/+٢٠/+١٠.
// ملحوظة: الحاجات متخزنة في قاعدة البيانات (مخفية في الشاشة بس)، فبلاش غش من أدوات المتصفح 😉.
import { initFirebase } from '../firebase-config.js';
import { CATALOG, CAT_IDS, winnerOfVotes, enOf } from './catalog.js';
import { normAr } from '../content/banks/words.js';
import { picHtml, hydrate, preload } from '../images.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const TOTAL = 2, PICK_MS = 14000, ROUND_MS = 900000, ASK_MS = 40000, ANS_MS = 25000, REVEAL_MS = 8000, FINAL_MS = 9000, MAXQ = 20, MAXG = 2, CANDS = 36, QLEN = 70;

const num = (a, b) => Number(a) - Number(b);
const listOf = (obj) => Object.keys(obj || {}).sort(num).map(k => ({ n: Number(k), ...obj[k] }));
const SUGG = ['هل هي بتتاكل؟','هل هي في البيت؟','هل هي كبيرة؟','هل هي غالية؟','هل هي بتتحرك؟','هل هي مشهورة في مصر؟','هل هي أجنبية؟','هل هي ليها لون معين؟'];
const ANS = { y: 'أيوه ✅', n: 'لأ ❌', u: 'مش عارف 🤷' };

export function createGuess(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');

  const inverse = (st) => { const inv = {}; Object.entries(st.targets || {}).forEach(([a, t]) => { inv[t] = a; }); return inv; };
  const qsOf = (st, u) => listOf((st.qa || {})[u]);
  const gsOf = (st, u) => listOf((st.gs || {})[u]);
  const solvedBy = (st, u) => { const truth = st.items[st.targets[u]]; return gsOf(st, u).slice(0, MAXG).find(g => st.cands[g.i] === truth) || null; };

  function dealRound(cat, uids) {
    const pool = shuffle(CATALOG[cat].items.map(i => i.ar));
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
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/qa': null, 'gameState/gs': null, 'gameState/cnt': null, 'gameState/qat': null, 'gameState/result': null, 'gameState/revealEnds': null };

  async function startPlay(st) {
    const key = `p:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const cat = winnerOfVotes(st.votes, st.cats || CAT_IDS);
    const d = dealRound(cat, liveIds());
    await writeRoom(roomCode, { ...resetRound, 'gameState/phase': 'play', 'gameState/cat': cat, 'gameState/round': 1, 'gameState/items': d.items, 'gameState/targets': d.targets, 'gameState/cands': d.cands, 'gameState/endsAt': now() + ROUND_MS, 'gameState/roundAt': now() });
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
  }

  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS }); return; }
    const d = dealRound(st.cat, liveIds());
    await writeRoom(roomCode, { ...resetRound, 'gameState/phase': 'play', 'gameState/round': st.round + 1, 'gameState/items': d.items, 'gameState/targets': d.targets, 'gameState/cands': d.cands, 'gameState/endsAt': now() + ROUND_MS, 'gameState/roundAt': now() });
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
          const entry = { t: text, at: now() };
          up[`gameState/qa/${u}/${n}`] = entry; up[`gameState/cnt/${u}/q`] = n; up[`gameState/qat/${u}`] = now();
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
        if (q && q.a === undefined && ['y', 'n', 'u'].includes(a)) { up[`gameState/qa/${asker}/${n}/a`] = a; up[`gameState/qat/${asker}`] = now(); }
      }
    });
    // الوقت الوحيد: وقت كل سؤال. لو اللي بيجاوب اتأخر، السؤال بيتعدّي بـ "مش عارف". ولو السائل اتأخر، سؤاله بيفوت.
    kit.participants().forEach(p => {
      const u = p.uid, qs = qsOf(st, u); const pend = qs.find(q => q.a === undefined);
      const over = !!solvedBy(st, u) || gsOf(st, u).length >= MAXG;
      if (pend) { if (pend.at && now() - pend.at > ANS_MS && up[`gameState/qa/${u}/${pend.n}/a`] === undefined) { up[`gameState/qa/${u}/${pend.n}/a`] = 'u'; up[`gameState/qat/${u}`] = now(); } return; }
      if (over || (up[`gameState/qa/${u}/${qs.length + 1}`])) return;
      const last = (st.qat || {})[u] || st.roundAt || 0;
      if (now() - last > ASK_MS && !(String((st.answers || {})[u] || '').startsWith(`Q|${qs.length + 1}|`))) {
        if (qs.length < MAXQ) { up[`gameState/qa/${u}/${qs.length + 1}`] = { t: '⏰ الوقت خلص', a: 'u', at: now() }; up[`gameState/cnt/${u}/q`] = qs.length + 1; up[`gameState/qat/${u}`] = now(); }
        else { const gs = gsOf(st, u), left = st.cands.map((n, i) => i).filter(i => !gs.some(g => g.i === i)); if (left.length) { up[`gameState/gs/${u}/${gs.length + 1}`] = { i: left[Math.floor(Math.random() * left.length)], q: qs.length }; up[`gameState/cnt/${u}/g`] = gs.length + 1; up[`gameState/qat/${u}`] = now(); } }
      }
    });
    if (Object.keys(up).length) writeRoom(roomCode, up);
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (st.phase === 'play') { processInputs(st); }
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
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
    if (!el || !state || !kit) return;
    const L = (x) => Math.max(0, Math.ceil(x / 1000));
    const st = state; let txt = '', left = 99;
    if (st.phase === 'reveal') txt = `الجاية بعد ${L((st.revealEnds || 0) - now())}`;
    else if (st.phase === 'pick') { left = L((st.endsAt || 0) - now()); txt = `⏱ ${left}`; }
    else if (st.phase === 'play') {
      const asker = inverse(st)[myUid], pendTo = asker ? qsOf(st, asker).find(q => q.a === undefined) : null;
      const mine = qsOf(st, myUid), pend = mine.find(q => q.a === undefined);
      if (pendTo) { left = L(ANS_MS - (now() - (pendTo.at || now()))); txt = `⏱ رد خلال ${left}`; }
      else if (pend) { left = L(ANS_MS - (now() - (pend.at || now()))); txt = `⏳ مستني الرد (${left})`; }
      else if (!(solvedBy(st, myUid) || gsOf(st, myUid).length >= MAXG)) { left = L(ASK_MS - (now() - (((st.qat || {})[myUid]) || st.roundAt || now()))); txt = `⏱ سؤالك خلال ${left}`; }
    }
    el.textContent = txt; el.style.color = left <= 8 ? 'var(--danger,#ef4444)' : '';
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
          <div class="stack">${(st.cats || CAT_IDS).map(id => `<button class="btn btn-secondary btn-block gs-cat" data-c="${id}" ${mine ? 'disabled' : ''} style="${mine === id ? 'background:var(--primary);color:#fff;' : ''}">${CATALOG[id].icon} ${esc(CATALOG[id].name)}</button>`).join('')}</div>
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
      const target = st.targets[myUid], truth = st.items[target], cat = CATALOG[st.cat];
      const myQs = qsOf(st, myUid), myGs = gsOf(st, myUid);
      const solved = !!solvedBy(st, myUid), over = solved || myGs.length >= MAXG;
      const pendingMine = myQs.some(q => q.a === undefined);
      const asker = inverse(st)[myUid];
      const toMe = asker ? qsOf(st, asker) : [];
      const pendingToMe = toMe.find(q => q.a === undefined) || null;
      if (c.dataset.pre !== `${st.gid}:${st.round}`) { c.dataset.pre = `${st.gid}:${st.round}`; preload((st.cands || []).slice(0, 12).map(n => ({ name: n, en: enOf(st.cat, n) }))); }
      const sig = `p:${st.gid}:${st.round}:${myQs.map(q => q.n + (q.a || '-')).join(',')}:${myGs.map(g => g.i).join(',')}:${toMe.map(q => q.n + (q.a || '-')).join(',')}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      const oldInp = c.querySelector('#gs-input'); const keepVal = oldInp ? oldInp.value : ''; const hadFocus = oldInp && document.activeElement === oldInp;
      c.dataset.sig = sig;
      const qLeft = MAXQ - myQs.length;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>${cat.icon} ${esc(cat.name)} — الجولة ${st.round} من ${st.total}</span><span id="gs-timer"></span></div>
          <p class="small muted mt-sm">الحاجة اللي معاك (الباقيين بيحاولوا يعرفوها)</p>
          <div style="display:flex;justify-content:center;margin-top:6px;">${picHtml(st.items[myUid], { en: enOf(st.cat, st.items[myUid]), w: 130, h: 130, noName: true })}</div>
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
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">${SUGG.map((q, i) => `<button class="btn btn-secondary gs-sug" data-i="${i}" ${(pendingMine || qLeft <= 0) ? 'disabled' : ''} style="font-size:12px;padding:4px 8px;">${esc(q)}</button>`).join('')}</div>`}
        </div>
        <div class="card mt-md">
          <div class="small muted" style="margin-bottom:6px;">خمّن الحاجة (${MAXG - Math.min(MAXG, myGs.length)} محاولات)</div>
          <input id="gs-find" class="input" placeholder="🔍 دوّر بالاسم..." autocomplete="off" style="width:100%;margin-bottom:8px;" ${over ? 'disabled' : ''}>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">${st.cands.map((n, i) => {
            const used = myGs.some(g => g.i === i);
            return `<button class="gs-g" data-n="${esc(n)}" data-i="${i}" ${(used || over) ? 'disabled' : ''} style="all:unset;cursor:pointer;text-align:center;${used ? 'opacity:.35;' : ''}${over ? 'pointer-events:none;' : ''}">${picHtml(n, { en: enOf(st.cat, n), w: 96, h: 96, noName: true, style: 'width:100%;height:auto;aspect-ratio:1/1;' })}<div class="small" style="margin-top:3px;${used ? 'text-decoration:line-through;' : ''}">${esc(n)}</div></button>`;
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
      c.querySelectorAll('.gs-sug').forEach(b => b.addEventListener('click', () => sendQ(SUGG[Number(b.dataset.i)])));
      const find = c.querySelector('#gs-find');
      if (find) find.addEventListener('input', () => { const q = normAr(find.value); c.querySelectorAll('.gs-g').forEach(b => { b.style.display = (!q || normAr(b.dataset.n).includes(q)) ? '' : 'none'; }); });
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
        <span style="display:flex;align-items:center;gap:8px;">${picHtml(r.truth, { en: enOf(st.cat, r.truth), w: 44, h: 44, noName: true })}<span>${r.solved ? '✅' : '❌'} ${nameOf(u)} ← ${nameOf(r.target)}: <strong>${esc(r.truth)}</strong></span></span>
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
