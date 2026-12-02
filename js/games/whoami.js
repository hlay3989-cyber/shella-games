// "مين أنا؟": كل لاعب معاه حاجة مش شايفها، وشايف حاجات الباقيين. بالدور كل واحد بيسأل سؤال عن حاجته (واللاعب اللي بعده بيجاوب أيوه/لأ/مش عارف)
// لحد ما يعرفها. أول واحد يجاوب الإجابة النهائية صح بيكسب الجولة، وساعتها الكل بيشوف الحاجات كانت إيه.
// الفرق بين السؤال العادي والإجابة النهائية: السؤال بيتكتب فوق، والإجابة النهائية من خانة مخصوصة تحت (بتتختار من القايمة وبتتأكد).
// لما أول واحد يعرف حاجته: الباقيين كل واحد معاه سؤالين بس، وبعدها لازم يختار إجابته النهائية (لو غلط بيخسر الجولة). وفيه زرار استسلام بيتأكد منك الأول.
// لاعبين حقيقيين بس. من غير قلوب ولا حد أقصى للأسئلة (قبل ما حد يعرف). كل لاعب معاه 3 كروت (مرة واحدة لكل كارت):
//   🔁 ٣ أسئلة ورا بعض  |  💡 تلميح (اللاعب اللي بيجاوب بيكتبلك تلميح)  |  🤐 سكوت (لما تتسأل، بتسكّت نفسك وتعدّي الدور للي بعده)
// ملحوظة: الحاجات متخزنة في قاعدة البيانات (مخفية في الشاشة بس).
import { initFirebase } from '../firebase-config.js';
import { CATALOG, CAT_IDS, itemsOf, enOf, winnerOfVotes } from './catalog.js';
import { normAr } from '../content/banks/words.js';
import { picHtml, hydrate, preload } from '../images.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const TOTAL = 2, PICK_MS = 14000, ROUND_MS = 1200000, TURN_MS = 25000, ANS_MS = 15000, REVEAL_MS = 9000, FINAL_MS = 9000, QLEN = 70, WIN_PTS = 40, PTS = [40, 25, 15, 10], Q2 = 2;
const ANS = { y: 'أيوه ✅', n: 'لأ ❌', u: 'مش عارف 🤷', m: '🤐 سكت' };
const SUGG = ['هل أنا حاجة بتتاكل؟', 'هل أنا في البيت؟', 'هل أنا كبير؟', 'هل أنا غالي؟', 'هل أنا مشهور في مصر؟', 'هل أنا أجنبي؟', 'هل أنا بتحرك؟', 'هل أنا بشر؟'];
const CARDS = { q3: '🔁 ٣ أسئلة', hint: '💡 تلميح', mute: '🤐 سكوت' };

const parse = (raw) => { const p = String(raw || '').split('|'); const s = Number(p[0]); if (!p[0] || isNaN(s)) return null; return { s, type: p[1] || '', p: p.slice(2).join('|') }; };

export function createWhoAmI(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null, procKey = '';
  let picked = '', pickedS = -1, findVal = '', confirmS = false;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  const liveIds = () => kit.participants().map(p => p.uid);
  const presentIds = () => new Set(liveIds());
  const logOf = (st) => Object.keys(st.log || {}).sort((a, b) => a - b).map(k => ({ n: Number(k), ...st.log[k] }));
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const myCards = (st, u) => (st.cards || {})[u] || {};

  function pickAns(order, i, live) { for (let k = 1; k < order.length; k++) { const u = order[(i + k) % order.length]; if (live.has(u)) return u; } return order[(i + 1) % order.length]; }
  const activeOf = (st, done) => (st.order || []).filter(u => presentIds().has(u) && !(done || st.done || {})[u]);
  function turnUpdate(st, done) {   // الدور على اللي بعده (بيتخطى اللي خلصوا أو استسلموا)
    const act = new Set(activeOf(st, done)), order = st.order; let i = st.ci || 0;
    for (let k = 0; k < order.length; k++) { i = (i + 1) % order.length; if (act.has(order[i])) break; }
    return G({ ci: i, turn: order[i], ans: pickAns(order, i, presentIds()), stage: 'ask', extra: 0, turnEnds: now() + TURN_MS, s: (st.s || 0) + 1 });
  }
  const resetRound = { 'gameState/done': null, 'gameState/wins': null, 'gameState/p2': null, 'gameState/qleft': null, 'gameState/answers': null, 'gameState/votes': null, 'gameState/log': null, 'gameState/result': null, 'gameState/revealEnds': null };
  function deal(cat, uids) {
    const pool = shuffle(itemsOf(cat).map(i => i.ar)); const items = {}, cards = {};
    uids.forEach((u, i) => { items[u] = pool[i % pool.length]; cards[u] = { q3: 1, hint: 1, mute: 1 }; });
    const order = shuffle(uids), live = new Set(uids);
    return G({ items, cards, order, ci: 0, turn: order[0], ans: pickAns(order, 0, live), stage: 'ask', extra: 0, ln: 0, s: 1, turnEnds: now() + TURN_MS, endsAt: now() + ROUND_MS });
  }

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef); if (snap.exists()) return;
    await set(stateRef, { gid: Date.now(), phase: 'pick', round: 0, total: TOTAL, cats: CAT_IDS, endsAt: now() + PICK_MS });
  }
  async function startPlay(st) {
    const key = `p:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const cat = winnerOfVotes(st.votes, st.cats || CAT_IDS);
    await writeRoom(roomCode, { ...resetRound, ...deal(cat, liveIds()), 'gameState/phase': 'play', 'gameState/cat': cat, 'gameState/round': 1 });
  }
  async function settle(st) {
    const key = `s:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const wins = st.wins || []; const add = {}; wins.forEach((u, i) => { add[u] = PTS[Math.min(i, PTS.length - 1)]; });
    const last = st.round >= st.total; let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, G({ phase: 'reveal', result: { wins, done: st.done || {} }, ranking, bonus, revealEnds: now() + REVEAL_MS }));
    await writeRoom(roomCode, up);
  }
  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, G({ phase: 'final', finalEnds: now() + FINAL_MS })); return; }
    await writeRoom(roomCode, { ...resetRound, ...deal(st.cat, liveIds()), 'gameState/phase': 'play', 'gameState/round': st.round + 1 });
  }

  // القائد بيستقبل حركات اللاعبين (answers/votes) ويطبقها. كل حركة مربوطة برقم الخطوة s فمفيش حركة قديمة بتتنفذ.
  function processInputs(st) {
    const t = now(), s = st.s || 0, pk = `${st.gid}:${st.round}:${s}`, stage = st.stage;
    const present = presentIds(); const done = { ...(st.done || {}) };
    // استسلام: أي لاعب لسه شغال يقدر يستسلم في أي وقت (بيبعت X|surr بعد ما يتأكد)
    if (stage !== 'intro') {
      const sur = (st.order || []).filter(u => !done[u] && present.has(u) && String((st.answers || {})[u] || '') === 'X|surr');
      if (sur.length) {
        sur.forEach(u => { done[u] = 'surr'; });
        let up = { 'gameState/done': done };
        if (activeOf(st, done).length && (sur.includes(st.turn) || done[st.turn])) up = { ...up, ...turnUpdate(st, done) };
        writeRoom(roomCode, up); return;
      }
      if (!activeOf(st, done).length) { busy = true; settle(st).finally(() => { busy = false; }); return; }
    }
    if (procKey === pk) return;
    const A = parse((st.answers || {})[st.turn]); const V = parse((st.votes || {})[st.ans]);
    const items = itemsOf(st.cat).map(i => i.ar);
    const ln = st.ln || 0; let up = null, after = null;
    const logSet = (n, o) => ({ [`gameState/log/${n}`]: o });
    const qleft = (u) => ((st.qleft || {})[u]);
    // لاعب خلّص (كسب أو خسر): بنسجّل حالته وبنكمّل الدور، ولو مفيش حد باقي الجولة بتخلص
    const finishPlayer = (who, kind, base) => {
      const nd = { ...done, [who]: kind }; const wins = kind === 'win' ? [...(st.wins || []), who] : (st.wins || []);
      let u2 = { ...base, 'gameState/done': nd, 'gameState/wins': wins.length ? wins : null };
      if (kind === 'win' && !st.p2) { u2['gameState/p2'] = true; const ql = {}; activeOf(st, nd).forEach(x => { ql[x] = Q2; }); u2['gameState/qleft'] = ql; }
      if (activeOf(st, nd).length) u2 = { ...u2, ...turnUpdate(st, nd) }; else after = { ...st, done: nd, wins };
      return u2;
    };
    if (!liveIds().includes(st.turn) || done[st.turn]) up = turnUpdate(st, done);
    else if (stage === 'ask') {
      const must = st.p2 && (qleft(st.turn) || 0) <= 0;      // خلصت أسئلتك: لازم إجابة نهائية
      if (A && A.s === s) {
        const text = A.p.trim().slice(0, QLEN);
        if (A.type === 'Q' && text && !must) up = { ...logSet(ln + 1, { u: st.turn, k: 'q', t: text }), ...G({ ln: ln + 1, stage: 'answer', turnEnds: t + ANS_MS, s: s + 1 }), ...(st.p2 ? { [`gameState/qleft/${st.turn}`]: (qleft(st.turn) || 0) - 1 } : {}) };
        else if (A.type === 'F' && items.includes(A.p)) up = { ...logSet(ln + 1, { u: st.turn, k: 'f', t: A.p }), ...G({ ln: ln + 1, stage: 'final', turnEnds: t + ANS_MS, s: s + 1 }) };
        else if (A.type === 'C' && A.p === 'q3' && !st.p2 && myCards(st, st.turn).q3 && !st.extra) up = { [`gameState/cards/${st.turn}/q3`]: null, ...G({ extra: 2, s: s + 1 }) };
        else if (A.type === 'C' && A.p === 'hint' && !must && myCards(st, st.turn).hint) up = { [`gameState/cards/${st.turn}/hint`]: null, ...G({ stage: 'hint', turnEnds: t + ANS_MS, s: s + 1 }) };
      }
      if (!up && t >= (st.turnEnds || 0)) up = must ? finishPlayer(st.turn, 'out', {}) : turnUpdate(st, done);   // خلص وقتك من غير إجابة نهائية = خسرت
    } else if (stage === 'answer') {
      const cur = (st.log || {})[ln] || {};
      if (V && V.s === s && ['Y', 'N', 'U'].includes(V.type)) {
        const a = V.type.toLowerCase(); const base = logSet(ln, { ...cur, a });
        up = st.extra > 0 ? { ...base, ...G({ stage: 'ask', extra: st.extra - 1, turnEnds: t + TURN_MS, s: s + 1 }) } : { ...base, ...turnUpdate(st, done) };
      } else if (V && V.s === s && V.type === 'M' && myCards(st, st.ans).mute) up = { ...logSet(ln, { ...cur, a: 'm' }), [`gameState/cards/${st.ans}/mute`]: null, ...turnUpdate(st, done) };
      else if (t >= (st.turnEnds || 0)) {
        const base = logSet(ln, { ...cur, a: 'u' });
        up = st.extra > 0 ? { ...base, ...G({ stage: 'ask', extra: st.extra - 1, turnEnds: t + TURN_MS, s: s + 1 }) } : { ...base, ...turnUpdate(st, done) };
      }
    } else if (stage === 'hint') {
      if (V && V.s === s && V.type === 'H' && V.p.trim()) up = { ...logSet(ln + 1, { u: st.ans, k: 'h', t: V.p.trim().slice(0, QLEN) }), ...G({ ln: ln + 1, stage: 'ask', turnEnds: t + TURN_MS, s: s + 1 }) };
      else if (t >= (st.turnEnds || 0)) up = { ...logSet(ln + 1, { u: st.ans, k: 'h', t: 'ما لقيتش تلميح 😅' }), ...G({ ln: ln + 1, stage: 'ask', turnEnds: t + TURN_MS, s: s + 1 }) };
    } else if (stage === 'final') {
      const cur = (st.log || {})[ln] || {}; let ok = null;
      if (V && V.s === s && (V.type === 'Y' || V.type === 'N')) ok = V.type === 'Y';
      else if (t >= (st.turnEnds || 0)) ok = cur.t === st.items[st.turn];   // لو محدش رد، القائد بيراجع بنفسه
      if (ok === true) up = finishPlayer(st.turn, 'win', logSet(ln, { ...cur, a: 'y' }));
      else if (ok === false) up = st.p2 ? finishPlayer(st.turn, 'out', logSet(ln, { ...cur, a: 'n' })) : { ...logSet(ln, { ...cur, a: 'n' }), ...turnUpdate(st, done) };
    }
    if (!up) return; procKey = pk;
    if (after) { busy = true; writeRoom(roomCode, up).then(() => settle(after)).catch(e => { procKey = ''; console.warn('whoami step failed, will retry', e); }).finally(() => { busy = false; }); }
    else writeRoom(roomCode, up).catch(e => { procKey = ''; console.warn('whoami write failed, will retry', e); });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('whoami step failed, will retry', e); }).finally(() => { busy = false; }); };
    if (st.phase === 'pick') {
      const need = kit.participants(), v = st.votes || {};
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(startPlay);
    } else if (st.phase === 'play') {
      if (t >= st.endsAt) run(settle); else processInputs(st);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#wm-timer'); if (!el || !state) return;
    const L = (x) => Math.max(0, Math.ceil(((x || 0) - now()) / 1000));
    if (state.phase === 'reveal') el.textContent = `الجاية بعد ${L(state.revealEnds)}`;
    else if (state.phase === 'play') { const l = L(state.turnEnds); el.textContent = `⏱ ${l}`; el.style.color = l <= 5 ? 'var(--danger,#ef4444)' : ''; }
    else el.textContent = `⏱ ${L(state.endsAt)}`;
  }
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#wm-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#wm-got'); if (g && state && state.phase === 'pick') g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).length} من ${kit.participants().length}`;
  }
  async function dbSet(path, val) {
    const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
    await set(ref(rtdb, `rooms/${roomCode}/gameState/${path}`), val);
  }

  function logHtml(st) {
    const L = logOf(st).slice(-8);
    if (!L.length) return '<p class="muted small center">لسه محدش سأل</p>';
    return L.map(e => {
      if (e.k === 'h') return `<div class="small" style="padding:5px 8px;border-bottom:1px solid var(--border,#2a3352);">💡 تلميح من ${nameOf(e.u)}: <strong>${esc(e.t)}</strong></div>`;
      if (e.k === 'f') return `<div class="small" style="padding:6px 8px;margin:3px 0;border-radius:8px;border:2px solid #f59e0b;">🎯 ${nameOf(e.u)} قال إجابته النهائية: <strong>"${esc(e.t)}"</strong> ${e.a === 'y' ? '— ✅ صح!' : e.a === 'n' ? '— ❌ غلط' : '— ⏳ مستني الرد'}</div>`;
      return `<div class="row justify-between small" style="padding:5px 8px;border-bottom:1px solid var(--border,#2a3352);"><span>${nameOf(e.u)}: ${esc(e.t)}</span><strong>${e.a ? ANS[e.a] : '⏳'}</strong></div>`;
    }).join('');
  }
  function boardHtml(st) {
    return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;">${kit.participants().map(p => {
      const me = p.uid === myUid, it = st.items[p.uid], turn = p.uid === st.turn;
      return `<div style="text-align:center;padding:6px;border-radius:12px;${turn ? 'border:2px solid var(--primary);' : 'border:1px solid var(--border,#2a3352);'}">
        <div class="small" style="margin-bottom:4px;">${turn ? '🎤 ' : ''}${esc(p.name || 'لاعب')}${me ? ' (إنت)' : ''} ${({ win: '✅', out: '❌', surr: '🏳️' })[(st.done || {})[p.uid]] || ''}</div>
        ${me ? '<div style="height:78px;display:flex;align-items:center;justify-content:center;font-size:38px;">❓</div><div class="small muted">مش شايفها</div>'
          : `<div style="display:flex;justify-content:center;">${picHtml(it, { en: enOf(st.cat, it), w: 78, h: 78, noName: true })}</div><div class="small" style="margin-top:3px;">${esc(it)}</div>`}
      </div>`; }).join('')}</div>`;
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state;

    if (st.phase === 'pick') {
      const mine = (st.votes || {})[myUid]; const sig = `k:${st.gid}:${mine || ''}`;
      if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">
        <div class="row justify-between small muted"><span>اتفقوا على الفئة</span><span id="wm-timer"></span></div>
        <h2 class="page-title" style="font-size:20px;margin:12px 0;">اختار فئة اللعبة</h2>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">${(st.cats || CAT_IDS).map(id => `<button class="btn btn-secondary wm-cat" data-c="${id}" ${mine ? 'disabled' : ''} style="${mine === id ? 'background:var(--primary);color:#fff;' : ''}">${CATALOG[id].icon} ${esc(CATALOG[id].name)}</button>`).join('')}</div>
        <p class="muted small mt-md">الفئة اللي ياخد أكتر أصوات هي اللي هتتلعب</p><p class="muted small" id="wm-got"></p></div>`;
      refreshLive(); updateTimer();
      if (!mine) c.querySelectorAll('.wm-cat').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.wm-cat').forEach(x => { x.disabled = true; }); dbSet(`votes/${myUid}`, b.dataset.c); }));
      return;
    }

    if (st.phase === 'play') {
      const cat = CATALOG[st.cat], s = st.s || 0, ln = st.ln || 0, log = logOf(st);
      const myTurn = st.turn === myUid, iAns = st.ans === myUid, stage = st.stage;
      const cards = myCards(st, myUid), curQ = (st.log || {})[ln] || {};
      const myDone = (st.done || {})[myUid], p2 = !!st.p2, qL = (st.qleft || {})[myUid], must = p2 && (qL || 0) <= 0;
      if (pickedS !== s) { picked = ''; pickedS = s; }
      if (c.dataset.pre !== `${st.gid}:${st.round}`) { c.dataset.pre = `${st.gid}:${st.round}`; preload(Object.values(st.items).map(n => ({ name: n, en: enOf(st.cat, n) }))); }
      const sig = `p:${st.gid}:${st.round}:${s}:${stage}:${ln}:${st.turn}:${Object.keys(cards).join('')}:${log.map(e => e.a || '-').join('')}:${kit.participants().length}:${JSON.stringify(st.done || {})}:${qL}:${p2 ? 1 : 0}:${confirmS ? 1 : 0}`;
      if (c.dataset.sig === sig) { return; }
      const oldInp = c.querySelector('#wm-input'); const keepVal = oldInp ? oldInp.value : ''; const hadFocus = oldInp && document.activeElement === oldInp;
      const oldFind = c.querySelector('#wm-find'); if (oldFind) findVal = oldFind.value;
      c.dataset.sig = sig;

      let action = '';
      if (myTurn && stage === 'ask') {
        action = `<div class="card mt-md" style="border:2px solid var(--primary);">
          <div style="font-weight:700;">🎤 دورك! ${must ? '<span style="color:#f59e0b;">خلصت أسئلتك — لازم تختار إجابتك النهائية تحت دلوقتي ⬇️</span>' : `اسأل سؤال عن حاجتك ${p2 ? `<span class="small">(فاضل لك ${qL} ${qL === 1 ? 'سؤال' : 'سؤالين'} بس)</span>` : ''}`} ${st.extra > 0 ? `<span class="small">(🔁 فاضل ${st.extra} أسئلة ورا بعض)</span>` : ''}</div>
          ${must ? '' : `<div class="row mt-sm" style="gap:6px;"><input id="wm-input" class="input" maxlength="${QLEN}" placeholder="مثلاً: هل أنا في المطبخ؟" autocomplete="off" style="flex:1;"><button class="btn btn-primary" id="wm-ask">اسأل</button></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">${SUGG.map((q, i) => `<button class="btn btn-secondary wm-sug" data-i="${i}" style="font-size:12px;padding:4px 8px;">${esc(q)}</button>`).join('')}</div>`}
          <div class="small muted mt-md">كروتك (كل كارت مرة واحدة):</div>
          <div class="row mt-sm" style="gap:6px;">${['q3', 'hint'].map(k => `<button class="btn btn-secondary wm-card" data-k="${k}" ${(!cards[k] || (k === 'q3' && (st.extra > 0 || p2)) || must) ? 'disabled' : ''} style="flex:1;font-size:13px;">${CARDS[k]}</button>`).join('')}<span class="small muted" style="align-self:center;">${cards.mute ? '🤐 سكوت متاح' : '🤐 اتستخدم'}</span></div></div>`;
      } else if (myTurn && stage === 'answer') action = `<div class="card mt-md center">⏳ مستني ${nameOf(st.ans)} يرد على سؤالك...</div>`;
      else if (myTurn && stage === 'hint') action = `<div class="card mt-md center">💡 ${nameOf(st.ans)} بيكتبلك تلميح...</div>`;
      else if (myTurn && stage === 'final') action = `<div class="card mt-md center">🎯 مستني ${nameOf(st.ans)} يقول إجابتك صح ولا غلط...</div>`;
      else if (iAns && stage === 'answer') {
        action = `<div class="card mt-md" style="border:2px solid var(--primary);"><div class="small muted">${nameOf(st.turn)} بيسألك (إنت شايف حاجته 👆):</div>
          <div style="font-size:19px;font-weight:700;margin:6px 0 10px;">${esc(curQ.t || '')}</div>
          <div class="row" style="gap:8px;"><button class="btn btn-primary wm-rep" data-a="Y" style="flex:1;">أيوه ✅</button><button class="btn btn-secondary wm-rep" data-a="N" style="flex:1;">لأ ❌</button><button class="btn btn-secondary wm-rep" data-a="U" style="flex:1;">مش عارف</button></div>
          <button class="btn btn-secondary btn-block mt-sm wm-rep" data-a="M" ${cards.mute ? '' : 'disabled'}>🤐 كارت السكوت — ما أجاوبش وعدّي الدور ${cards.mute ? '' : '(اتستخدم)'}</button></div>`;
      } else if (iAns && stage === 'hint') {
        action = `<div class="card mt-md" style="border:2px solid #f59e0b;"><div class="small muted">${nameOf(st.turn)} طلب تلميح عن حاجته (إنت شايفها 👆)</div>
          <div class="row mt-sm" style="gap:6px;"><input id="wm-hint" class="input" maxlength="${QLEN}" placeholder="اكتب تلميح من غير ما تقول الاسم" autocomplete="off" style="flex:1;"><button class="btn btn-primary" id="wm-hsend">ابعت</button></div></div>`;
      } else if (iAns && stage === 'final') {
        action = `<div class="card mt-md" style="border:2px solid #f59e0b;"><div class="small muted">🎯 ${nameOf(st.turn)} بيقول إجابته النهائية:</div>
          <div style="font-size:21px;font-weight:700;margin:6px 0;">"${esc(curQ.t || '')}"</div><div class="small muted">إنت شايف حاجته — الجواب ده صح؟</div>
          <div class="row mt-sm" style="gap:8px;"><button class="btn btn-primary wm-rep" data-a="Y" style="flex:1;">✅ صح</button><button class="btn btn-secondary wm-rep" data-a="N" style="flex:1;">❌ غلط</button></div></div>`;
      } else action = `<div class="card mt-md center muted">${nameOf(st.turn)} بيلعب دوره${stage === 'answer' ? ` وبيستنى رد ${nameOf(st.ans)}` : ''}...</div>`;

      if (myDone && !(iAns && ['answer', 'hint', 'final'].includes(stage))) action = `<div class="card mt-md center">${({ win: '🏆 إنت عرفت حاجتك! بتكمّل تجاوب على أسئلة الباقيين', out: '❌ خسرت الجولة دي — بتكمّل تجاوب على أسئلة الباقيين', surr: '🏳️ استسلمت — بتكمّل تجاوب على أسئلة الباقيين' })[myDone]}</div>`;
      const banner = p2 ? `<div class="card mt-md" style="border:2px solid #f59e0b;"><strong>🔔 فيه حد عرف حاجته!</strong><div class="small">كل واحد باقي معاه سؤالين بس، وبعدهم لازم يختار إجابته النهائية — ولو غلط بيخسر الجولة.</div></div>` : '';
      // خانة الإجابة النهائية (تحت خالص، شكلها مختلف عن السؤال العادي)
      const can = myTurn && stage === 'ask' && !myDone;
      const q = normAr(findVal);
      const fin = `<div class="card mt-md" style="border:2px dashed #f59e0b;">
        <div style="font-weight:700;">🎯 الإجابة النهائية ${p2 ? '<span class="small" style="color:#f59e0b;">(⚠️ لو غلط هتخسر الجولة!)</span>' : '<span class="small muted">(مش سؤال! لو غلط الدور بيعدّي)</span>'}</div>
        ${can ? '' : '<div class="small muted">بتتفتح في دورك بس</div>'}
        <input id="wm-find" class="input mt-sm" placeholder="🔍 دوّر على الاسم..." autocomplete="off" value="${esc(findVal)}" ${can ? '' : 'disabled'} style="width:100%;">
        <div id="wm-list" style="max-height:200px;overflow:auto;margin-top:6px;display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">${cat.items.map(i => `<button class="btn btn-secondary wm-f" data-n="${esc(i.ar)}" ${can ? '' : 'disabled'} style="font-size:13px;${picked === i.ar ? 'background:#f59e0b;color:#000;' : ''}${(!q || normAr(i.ar).includes(q)) ? '' : 'display:none;'}">${esc(i.ar)}</button>`).join('')}</div>
        <button class="btn btn-primary btn-block mt-sm" id="wm-final" ${can && picked ? '' : 'disabled'} style="background:#f59e0b;color:#000;">${picked ? `اللي معايا: ${esc(picked)} ✅ أأكّد` : 'اختار الاسم الأول'}</button></div>`;

      c.innerHTML = `
        <div class="card center"><div class="row justify-between small muted"><span>${cat.icon} ${esc(cat.name)} — الجولة ${st.round} من ${st.total}</span><span id="wm-timer"></span></div>
          <p class="small mt-sm">${myTurn ? '🎤 <strong>دورك</strong>' : `🎤 الدور على <strong>${nameOf(st.turn)}</strong>`} — اللي بيجاوب: <strong>${nameOf(st.ans)}</strong></p></div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">الحاجات (إنت شايف بتوع الباقيين بس!)</div>${boardHtml(st)}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:4px;">الأسئلة والردود</div>${logHtml(st)}</div>
        ${banner}${action}${fin}${myDone ? '' : (confirmS
          ? `<div class="card mt-md center" style="border:2px solid #dc2626;"><div style="font-weight:700;">🏳️ متأكد إنك عايز تستسلم؟</div><div class="small muted">هتخسر الجولة دي وهتكمّل تجاوب للباقيين بس.</div><div class="row mt-sm" style="gap:8px;"><button class="btn btn-secondary" id="wm-surr-no" style="flex:1;">لأ، كمّل</button><button class="btn btn-primary" id="wm-surr-yes" style="flex:1;background:#dc2626;">أيوه، استسلم</button></div></div>`
          : `<div class="center mt-md"><button class="btn btn-secondary" id="wm-surr" style="font-size:13px;">🏳️ استسلام</button></div>`)}`;
      updateTimer(); hydrate(c);

      const inp = c.querySelector('#wm-input'); if (inp) { inp.value = keepVal; if (hadFocus) inp.focus(); }
      const send = (t) => { t = String(t || '').trim().slice(0, QLEN); if (!t) return; c.querySelectorAll('#wm-ask,.wm-sug,.wm-card,#wm-final').forEach(b => { b.disabled = true; }); dbSet(`answers/${myUid}`, `${s}|Q|${t}`); };
      const ask = c.querySelector('#wm-ask');
      if (ask) { ask.addEventListener('click', () => send(inp.value)); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(inp.value); } }); }
      c.querySelectorAll('.wm-sug').forEach(b => b.addEventListener('click', () => send(SUGG[Number(b.dataset.i)])));
      c.querySelectorAll('.wm-card').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.wm-card').forEach(x => { x.disabled = true; }); dbSet(`answers/${myUid}`, `${s}|C|${b.dataset.k}`); }));
      c.querySelectorAll('.wm-rep').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.wm-rep').forEach(x => { x.disabled = true; }); dbSet(`votes/${myUid}`, `${s}|${b.dataset.a}`); }));
      const hs = c.querySelector('#wm-hsend'), hi = c.querySelector('#wm-hint');
      if (hs) hs.addEventListener('click', () => { const t = hi.value.trim(); if (!t) return; hs.disabled = true; dbSet(`votes/${myUid}`, `${s}|H|${t.slice(0, QLEN)}`); });
      const find = c.querySelector('#wm-find');
      if (find) find.addEventListener('input', () => { findVal = find.value; const qq = normAr(findVal); c.querySelectorAll('.wm-f').forEach(b => { b.style.display = (!qq || normAr(b.dataset.n).includes(qq)) ? '' : 'none'; }); });
      c.querySelectorAll('.wm-f').forEach(b => b.addEventListener('click', () => {
        picked = b.dataset.n; c.querySelectorAll('.wm-f').forEach(x => { x.style.background = x === b ? '#f59e0b' : ''; x.style.color = x === b ? '#000' : ''; });
        const fb = c.querySelector('#wm-final'); fb.disabled = false; fb.textContent = `اللي معايا: ${picked} ✅ أأكّد`;
      }));
      const sb = c.querySelector('#wm-surr'); if (sb) sb.addEventListener('click', () => { confirmS = true; c.dataset.sig = ''; render(); });
      const sn = c.querySelector('#wm-surr-no'); if (sn) sn.addEventListener('click', () => { confirmS = false; c.dataset.sig = ''; render(); });
      const sy = c.querySelector('#wm-surr-yes'); if (sy) sy.addEventListener('click', () => { sy.disabled = true; confirmS = false; dbSet(`answers/${myUid}`, 'X|surr'); });
      const fb = c.querySelector('#wm-final');
      if (fb) fb.addEventListener('click', () => { if (!picked) return; fb.disabled = true; dbSet(`answers/${myUid}`, `${s}|F|${picked}`); });
      return;
    }

    if (st.phase === 'reveal') {
      confirmS = false;
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      const wins = (st.result || {}).wins || [], dn = (st.result || {}).done || {};
      const stTxt = (u) => { const k = wins.indexOf(u); if (k >= 0) return `<strong style="color:var(--success);">🏆 المركز ${k + 1} (+${PTS[Math.min(k, PTS.length - 1)]})</strong>`; return dn[u] === 'surr' ? '🏳️ استسلم' : dn[u] === 'out' ? '❌ غلط' : '⏰ ما عرفش'; };
      const rows = kit.participants().map(p => `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${p.uid === myUid ? 'background:var(--bg-elevated);' : ''}"><span style="display:flex;align-items:center;gap:8px;">${picHtml(st.items[p.uid], { en: enOf(st.cat, st.items[p.uid]), w: 48, h: 48, noName: true })}<span>${nameOf(p.uid)}: <strong>${esc(st.items[p.uid] || '')}</strong></span></span><span class="small">${stTxt(p.uid)}</span></div>`).join('');
      c.innerHTML = `<div class="card center"><div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="wm-timer"></span></div>
        <h2 class="page-title" style="font-size:19px;margin-top:8px;">${wins.length ? `🏆 ${nameOf(wins[0])} عرف حاجته الأول!` : 'محدش عرف حاجته'}</h2><p class="small muted">الحاجات كانت...</p></div>
        <div class="card mt-md">${rows}</div>${st.round >= st.total ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer(); hydrate(c); return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const b = st.bonus && st.bonus[u]; return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span>${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">الأشطر: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div>
        <div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="wm-rank"></div></div>`;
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
