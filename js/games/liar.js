// "كذّاب" (نسخة المسدس 🔫): كل لاعب معاه ٣ زهور مخفية وشايف زهوره بس. بالدور واحد "بيدّعي": "على الترابيزة (كل الزهور) فيه ك زهر من رقم ر".
// كل اللاعبين التانيين بيختاروا: "مصدّق" 😏 ولا "شك" 🤨. بعدين الزهور كلها بتتكشف:
//   • لو المدّعي صادق (العدد فعلاً ك أو أكتر): كل واحد شك فيه بيضغط على الزناد على نفسه مرة.
//   • لو المدّعي كدّاب: هو اللي بيضغط على الزناد على نفسه بعدد اللي شكوا فيه (مرة لكل واحد).
//   • لو محدش شك: محدش بيضرب.
// كل لاعب معاه مسدس بـ٦ خانات وفيها طلقة واحدة بس في مكان مجهول، وكل ضغطة بتقرّب للطلقة. اللي بتجيله الطلقة بيطلع من اللعبة 💀. آخر واحد عايش يكسب.
// كل لاعب معاه ٣ كروت (مرة واحدة لكل كارت) بيستخدمها لما يكون عليه الدور في الضرب:
//   🛡️ عدّيها: الضغطة دي ما تتحسبش.   ⏭️ تخطّي الجيم: الجولة كلها تتلغي ومحدش يضرب.   🔀 حوّلها: لو الطلقة جت عليك، تختار لاعب تاني ياخدها بدالك.
// النقاط: الشاك الصح (كان المدّعي كدّاب) +٥. آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل (الأخير اللي عايش الأول). أقصى مدة حوالي ٤ دقايق ونص.
// ملحوظة: الزهور ومكان الطلقة بيتخزنوا في قاعدة البيانات (مخفيين في الشاشة بس)، فمحدش يفتح أدوات المتصفح عشان يغش 😉.
import { initFirebase } from '../firebase-config.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const DICE = 3, INTRO_MS = 5000, BID_MS = 16000, DOUBT_MS = 9000, REVEAL_MS = 6000, PRE_MS = 7000, PULL_MS = 4800, REDIR_MS = 9000, FINAL_MS = 9000, MAX_GAME_MS = 270000, DOUBT_PTS = 5;
const FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const CARD = { skip: ['🛡️', 'عدّيها', 'الضغطة دي ما تتحسبش عليك'], pass: ['⏭️', 'تخطّي الجيم', 'الجولة كلها تتلغي ومحدش يضرب'], redirect: ['🔀', 'حوّلها', 'لو الطلقة جت عليك تختار حد تاني ياخدها'] };
const roll = (n) => Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6));
const parse = (raw) => { const p = String(raw || '').split('|'); const s = Number(p[0]); if (!p[0] || isNaN(s)) return null; return { s, type: p[1] || '', a: p[2], b: p[3] }; };
const binomGE = (n, need) => { if (need <= 0) return 1; if (need > n) return 0; let pr = 0; const C = (a, b) => { let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; }; for (let k = need; k <= n; k++) pr += C(n, k) * Math.pow(1 / 6, k) * Math.pow(5 / 6, n - k); return pr; };

const CSS = `<style>
@keyframes lrSpin{from{transform:rotate(0)}to{transform:rotate(1080deg)}}
@keyframes lrDrop{0%{transform:translateY(-46px);opacity:0}40%{opacity:1}100%{transform:translateY(0);opacity:1}}
@keyframes lrFade{0%,45%{opacity:1}70%,100%{opacity:0}}
@keyframes lrShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}
.lr-cyl{width:78px;height:78px}.lr-spin{transform-origin:50px 50px;animation:lrSpin 3.4s cubic-bezier(.2,.7,.2,1) 1.1s both}
.lr-bullet{animation:lrDrop 1s ease-out both,lrFade 4.4s linear both}.lr-bang{animation:lrShake .5s 2}
</style>`;
function cylSvg(animate, pulls) {
  const holes = [0, 1, 2, 3, 4, 5].map(k => { const a = k * 60 * Math.PI / 180, x = 50 + 25 * Math.sin(a), y = 50 - 25 * Math.cos(a); const used = !animate && k < (pulls || 0);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="${used ? '#475569' : '#0b1020'}" stroke="#94a3b8" stroke-width="1.5"/>`; }).join('');
  return `<svg class="lr-cyl" viewBox="0 0 100 100"><g class="${animate ? 'lr-spin' : ''}"><circle cx="50" cy="50" r="46" fill="#1e293b" stroke="#64748b" stroke-width="3"/>${holes}<circle cx="50" cy="50" r="7" fill="#64748b"/>
    ${animate ? '<circle class="lr-bullet" cx="50" cy="25" r="7" fill="#ef4444"/>' : ''}</g></svg>`;
}

export function createLiar(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null, procKey = ''; const botMem = {};
  let selQ = 1, selF = 1, selS = -1, pullTimer = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const presentIds = () => new Set(kit.participants().map(p => p.uid));
  const aliveList = (st) => (st.order || []).filter(u => (st.alive || {})[u]);
  const totalDice = (st) => aliveList(st).length * DICE;
  const cardsOf = (st, u) => ((st.cards || {})[u]) || {};

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(Object.values(players || kit.live).filter(p => p && p.uid).map(p => p.uid));
    const alive = {}, gun = {}, cards = {}, dice = {};
    ids.forEach(u => { alive[u] = true; gun[u] = { pos: Math.floor(Math.random() * 6), n: 0 }; cards[u] = { skip: 1, pass: 1, redirect: 1 }; dice[u] = roll(DICE); });
    await set(stateRef, { gid: Date.now(), phase: 'play', stage: 'intro', s: 1, round: 1, startedAt: now(), startCount: ids.length, order: ids, alive, gun, cards, dice, turn: ids[0], at: now(), stageEnds: now() + INTRO_MS, out: null });
  }

  function nextAliveAfter(st, from, alive) {
    const ord = st.order || []; const i = ord.indexOf(from);
    for (let k = 1; k <= ord.length; k++) { const u = ord[((i < 0 ? -1 : i) + k + ord.length) % ord.length]; if (alive[u]) return u; }
    return null;
  }
  // جولة جديدة (أو نهاية اللعبة)
  function roundEnd(st, alive, out, add, extra) {
    const present = presentIds(); const al = { ...alive }; const o = out.slice();
    Object.keys(al).forEach(u => { if (al[u] && !present.has(u)) { al[u] = false; o.push(u); } });
    const left = Object.keys(al).filter(u => al[u]);
    const over = (left.length <= 1 && st.startCount >= 2) || left.length === 0 || (now() - st.startedAt) > MAX_GAME_MS;
    const up = { ...extra };
    Object.entries(add).forEach(([u, p]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; });
    if (over) {
      const pulls = (u) => ((st.gun[u] || {}).n || 0);
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      const rankAlive = left.sort((a, b) => pulls(a) - pulls(b) || sc(b) - sc(a));
      const ranking = [...rankAlive, ...o.slice().reverse()].filter(u => kit.live[u]);
      let bonus = null;
      if (st.startCount >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; if (kit.live[u]) up[`players/${u}/score`] = (Number(up[`players/${u}/score`] !== undefined ? up[`players/${u}/score`] : kit.live[u].score) || 0) + END_BONUS[i]; }); }
      return { ...up, ...G({ alive: al, out: o.length ? o : null, phase: 'final', ranking, bonus, finalEnds: now() + FINAL_MS, s: st.s + 1 }) };
    }
    const dice = {}; left.forEach(u => { dice[u] = roll(DICE); });
    return { ...up, ...G({ alive: al, out: o.length ? o : null, dice, round: st.round + 1, stage: 'bid', turn: nextAliveAfter(st, st.bid ? st.bid.uid : st.turn, al), bid: null, doubters: null, queue: null, qi: null, shooter: null, res: null, reveal: null, answers: null, at: now(), stageEnds: now() + BID_MS, s: st.s + 1 }) };
  }

  // قراءة حركة لاعب (إنسان من answers، أو كمبيوتر بيقرر بنفسه)
  function inp(st, u, decide) {
    const bot = kit.live[u] && kit.live[u].isBot;
    if (!bot) { const a = parse((st.answers || {})[u]); return a && a.s === st.s ? a : null; }
    const k = `${st.gid}:${st.s}:${u}`; let m = botMem[k];
    if (!m) { const { level, personality } = resolveBot(kit.live[u]); const [a, b] = level.delay; m = botMem[k] = { at: now() + 1200 + (a + Math.random() * (b - a)) * 0.7 * personality.speed, v: decide(), };
      Object.keys(botMem).forEach(x => { if (!x.startsWith(st.gid + ':')) delete botMem[x]; }); }
    return now() >= m.at ? m.v : null;
  }
  function botBid(st, u) {
    const mine = st.dice[u] || [], total = totalDice(st), others = total - mine.length;
    const cnt = [0, 0, 0, 0, 0, 0, 0]; mine.forEach(d => cnt[d]++);
    let f = 1; for (let i = 1; i <= 6; i++) if (cnt[i] > cnt[f]) f = i;
    let q = Math.round(cnt[f] + others / 6 + (Math.random() < 0.4 ? 1 : 0) - (Math.random() < 0.2 ? 1 : 0));
    q = Math.max(1, Math.min(total, q)); return { s: st.s, type: 'B', a: String(q), b: String(f) };
  }
  function botDoubt(st, u) {
    const mine = st.dice[u] || [], bid = st.bid, others = totalDice(st) - mine.length;
    const have = mine.filter(d => d === bid.f).length, p = binomGE(others, bid.q - have);
    const { personality } = resolveBot(kit.live[u]); const thr = 0.38 + (personality.risk || 0) * 0.1;
    return { s: st.s, type: 'D', a: (p < thr || (p < 0.55 && Math.random() < 0.3)) ? '1' : '0' };
  }

  // القائد بيطبّق الحركات. كل حركة مربوطة برقم الخطوة s، والمعالجة بتتعمل مرة بس لكل خطوة (procKey).
  function processInputs(st) {
    const pk = `${st.gid}:${st.s}`; if (procKey === pk) return;
    const t = now(), s = st.s, stage = st.stage, present = presentIds();
    const alive = st.alive || {}; let up = null;
    const stageDone = t >= (st.stageEnds || 0);

    if (stage === 'intro') { if (stageDone) up = G({ stage: 'bid', at: t, stageEnds: t + BID_MS, s: s + 1 }); }
    else if (stage === 'bid') {
      const u = st.turn, total = totalDice(st);
      if (!alive[u] || !present.has(u)) { up = roundEnd(st, alive, st.out || [], {}, G({})); up = { ...up, ...G({ s: s + 1 }) }; }
      else {
        const a = inp(st, u, () => botBid(st, u)); let q = null, f = null;
        if (a && a.type === 'B') { q = Number(a.a); f = Number(a.b); if (!(Number.isInteger(q) && Number.isInteger(f) && q >= 1 && q <= total && f >= 1 && f <= 6)) { q = null; } }
        if (q === null && stageDone) { q = Math.max(1, Math.round(total / 6 + Math.random() * 2)); f = 1 + Math.floor(Math.random() * 6); }
        if (q !== null) up = G({ bid: { uid: u, q, f }, stage: 'doubt', doubters: null, answers: null, at: t, stageEnds: t + DOUBT_MS, s: s + 1 });
      }
    } else if (stage === 'doubt') {
      const voters = aliveList(st).filter(u => u !== st.bid.uid && present.has(u));
      const ans = {}; voters.forEach(u => { const a = inp(st, u, () => botDoubt(st, u)); if (a && a.type === 'D') ans[u] = a.a === '1'; });
      if (voters.every(u => ans[u] !== undefined) || stageDone) {
        const doubters = voters.filter(u => ans[u]);
        const actual = aliveList(st).reduce((n, u) => n + (st.dice[u] || []).filter(d => d === st.bid.f).length, 0);
        const ok = actual >= st.bid.q;
        const queue = !doubters.length ? [] : (ok ? doubters : doubters.map(() => st.bid.uid));
        const add = {}; if (!ok) doubters.forEach(u => { add[u] = DOUBT_PTS; });
        up = G({ stage: 'reveal', reveal: { actual, ok, doubters }, queue, qi: 0, at: t, stageEnds: t + REVEAL_MS, s: s + 1, answers: null });
        Object.entries(add).forEach(([u, p]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; });
        const b = kit.live[st.bid.uid]; if (b && b.isBot && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [b.uid]: b }, ok ? 'got_right' : 'got_wrong', 1), 1500);
      }
    } else if (stage === 'reveal') {
      if (stageDone) up = nextPull(st, 0, alive, st.out || []);
    } else if (stage === 'pre') {
      const u = st.shooter, a = inp(st, u, () => botPre(st, u));
      if (a && a.type === 'C' && (a.a === 'skip' || a.a === 'pass') && cardsOf(st, u)[a.a]) {
        const c = { [`gameState/cards/${u}/${a.a}`]: null };
        if (a.a === 'skip') up = { ...c, ...nextPull(st, st.qi + 1, alive, st.out || []) };
        else up = { ...c, ...roundEnd(st, alive, st.out || [], {}, G({})) };
      } else if ((a && a.type === 'N') || stageDone || !present.has(u)) up = startPull(st, st.qi);
    } else if (stage === 'pull') {
      if (stageDone) {
        const u = st.shooter;
        if (st.res === 'bang') {
          const others = aliveList(st).filter(x => x !== u);
          if (cardsOf(st, u).redirect && others.length && present.has(u)) up = G({ stage: 'redirect', at: t, stageEnds: t + REDIR_MS, s: s + 1, answers: null });
          else up = die(st, u, alive);
        } else up = nextPull(st, st.qi + 1, alive, st.out || []);
      }
    } else if (stage === 'redirect') {
      const u = st.shooter, a = inp(st, u, () => botRedirect(st, u));
      if (a && a.type === 'R' && alive[a.a] && a.a !== u) up = { [`gameState/cards/${u}/redirect`]: null, ...die(st, a.a, alive, u) };
      else if (stageDone || !present.has(u)) up = die(st, u, alive);
    }
    if (!up) return; procKey = pk; writeRoom(roomCode, up);
  }
  function botPre(st, u) {
    const c = cardsOf(st, u), left = (st.queue || []).length - st.qi, n = (st.gun[u] || {}).n || 0;
    const risk = (n + 1) / 6; const r = Math.random();
    if (c.pass && r < risk * 0.5 && left > 1) return { s: st.s, type: 'C', a: 'pass' };
    if (c.skip && r < risk * 0.9) return { s: st.s, type: 'C', a: 'skip' };
    return { s: st.s, type: 'N' };
  }
  function botRedirect(st, u) {
    const others = aliveList(st).filter(x => x !== u); const hum = others.filter(x => !(kit.live[x] || {}).isBot);
    const pool = hum.length && Math.random() < 0.6 ? hum : others;
    return { s: st.s, type: 'R', a: pool[Math.floor(Math.random() * pool.length)] };
  }
  // ابدأ الضغطة رقم qi (لو اللي هيضرب خرج بنعدّي)
  function nextPull(st, qi, alive, out) {
    const queue = st.queue || []; let i = qi;
    while (i < queue.length && !alive[queue[i]]) i++;
    if (i >= queue.length) return roundEnd(st, alive, out, {}, G({}));
    const u = queue[i], c = cardsOf(st, u);
    if (c.skip || c.pass) return G({ stage: 'pre', qi: i, shooter: u, at: now(), stageEnds: now() + PRE_MS, s: st.s + 1, answers: null });
    return startPull(st, i);
  }
  function startPull(st, qi) {
    const u = st.queue[qi], g = st.gun[u] || { pos: 0, n: 0 }, bang = g.n === g.pos;
    return { [`gameState/gun/${u}/n`]: g.n + 1, ...G({ stage: 'pull', qi, shooter: u, res: bang ? 'bang' : 'click', at: now(), stageEnds: now() + PULL_MS, s: st.s + 1, answers: null }) };
  }
  function die(st, victim, alive, by) {
    const al = { ...alive, [victim]: false }; const out = (st.out || []).concat(victim);
    // الضغطات الباقية للي مات بتتشال
    const queue = (st.queue || []).filter((x, i) => i <= st.qi || x !== victim);
    const st2 = { ...st, queue };
    const up = nextPull(st2, st.qi + 1, al, out);
    return { ...up, ...G({ alive: al, out, queue, lastDeath: { u: victim, by: by || null, at: now() } }) };
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase === 'play') processInputs(st);
  }
  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#lr-timer'); if (!el || !state) return;
    const left = Math.max(0, Math.ceil(((state.stageEnds || 0) - now()) / 1000)); el.textContent = `⏱ ${left}`;
    el.style.color = left <= 3 ? 'var(--danger,#ef4444)' : '';
  }
  function refreshLive() { const r = rootEl && rootEl.querySelector('#lr-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid); }
  async function send(val) { const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), val); }

  function ringHtml(st, showDice) {
    const ids = [...(st.order || []).filter(u => (st.alive || {})[u]), ...(st.out || []).slice().reverse()].filter(u => kit.live[u]);
    return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px;">${ids.map(u => {
      const al = (st.alive || {})[u], me = u === myUid, g = (st.gun || {})[u] || { n: 0 };
      const d = (st.dice || {})[u] || [];
      const diceTxt = !al ? '💀' : (me || showDice) ? d.map(x => `<span style="font-size:22px;${showDice && st.bid && x === st.bid.f ? 'background:#f59e0b;border-radius:6px;color:#000;' : ''}">${FACE[x]}</span>`).join('') : '🎲🎲🎲';
      return `<div style="text-align:center;padding:6px;border-radius:12px;${u === st.turn && st.stage === 'bid' ? 'border:2px solid var(--primary);' : 'border:1px solid var(--border,#2a3352);'}${al ? '' : 'opacity:.45;'}">
        <div class="small">${esc((kit.live[u] || {}).name || 'لاعب')}${me ? ' (إنت)' : ''}</div>
        <div style="margin:3px 0;min-height:28px;">${diceTxt}</div>
        <div class="small muted">🔫 ${al ? `${g.n}/6` : 'خرج'}</div></div>`; }).join('')}</div>`;
  }
  const cardsHtml = (st) => { const c = cardsOf(st, myUid); return `<div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">كروتك</div><div class="row" style="gap:6px;">${Object.keys(CARD).map(k => `<div style="flex:1;text-align:center;padding:6px;border-radius:10px;border:1px solid var(--border,#2a3352);${c[k] ? '' : 'opacity:.35;'}"><div style="font-size:22px;">${CARD[k][0]}</div><div class="small"><strong>${CARD[k][1]}</strong></div><div class="small muted" style="font-size:11px;">${CARD[k][2]}</div></div>`).join('')}</div></div>`; };

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state;
    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const b = st.bonus && st.bonus[u]; return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)} ${(st.alive || {})[u] ? '🔫' : '💀'}</span>${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">آخر واحد صمد: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div><div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="lr-rank"></div></div>`;
      refreshLive(); return;
    }
    const s = st.s, stage = st.stage, bid = st.bid, me = myUid, myA = (st.alive || {})[me];
    const myAns = parse((st.answers || {})[me]); const answered = myAns && myAns.s === s;
    const sig = `p:${st.gid}:${s}:${answered ? myAns.type + myAns.a : ''}:${Object.keys(st.alive || {}).filter(u => st.alive[u]).length}`;
    if (c.dataset.sig === sig) return;
    c.dataset.sig = sig; if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
    if (selS !== st.round) { selS = st.round; selQ = 1; selF = 1; }
    const total = totalDice(st);
    let panel = '';
    const claim = bid ? `<div style="font-size:20px;"><strong>${nameOf(bid.uid)}</strong> بيقول: فيه <strong>${bid.q}</strong> × <span style="font-size:30px;">${FACE[bid.f]}</span></div><div class="small muted">(على الترابيزة كلها: ${total} زهرة)</div>` : '';
    if (stage === 'intro') {
      panel = `<div class="card center"><h3>🔫 بيحطوا الطلقة في المسدسات...</h3><p class="small muted">كل مسدس فيه ٦ خانات وطلقة واحدة بس، ومحدش يعرف مكانها!</p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:8px;">${(st.order || []).filter(u => kit.live[u]).map(u => `<div>${cylSvg(true)}<div class="small">${nameOf(u)}</div></div>`).join('')}</div></div>`;
    } else if (stage === 'bid') {
      if (st.turn === me && myA) {
        panel = `<div class="card" style="border:2px solid var(--primary);"><div style="font-weight:700;">🎤 دورك تدّعي! (إنت شايف زهورك بس)</div>
          <div class="small muted mt-sm">العدد (من ${total} زهرة)</div>
          <div class="row" style="gap:8px;align-items:center;justify-content:center;margin:6px 0;"><button class="btn btn-secondary" id="lr-m">−</button><strong id="lr-q" style="font-size:28px;min-width:40px;text-align:center;">${selQ}</strong><button class="btn btn-secondary" id="lr-p">+</button></div>
          <div class="small muted">الرقم</div><div class="row" style="gap:6px;justify-content:center;margin-top:6px;flex-wrap:wrap;">${[1, 2, 3, 4, 5, 6].map(f => `<button class="btn btn-secondary lr-f" data-f="${f}" style="font-size:26px;padding:4px 10px;${selF === f ? 'background:var(--primary);color:#fff;' : ''}">${FACE[f]}</button>`).join('')}</div>
          <button class="btn btn-primary btn-block mt-md" id="lr-bid">ادّعي!</button></div>`;
      } else panel = `<div class="card center muted">🎤 ${nameOf(st.turn)} بيدّعي...</div>`;
    } else if (stage === 'doubt') {
      if (me === bid.uid) panel = `<div class="card center">${claim}<p class="muted mt-sm">اللاعبين بيقرروا يصدّقوك ولا يشكّوا فيك... 😬</p></div>`;
      else if (!myA) panel = `<div class="card center">${claim}<p class="muted">إنت خارج اللعبة 💀</p></div>`;
      else panel = `<div class="card" style="border:2px solid var(--primary);"><div class="center">${claim}</div>
        ${answered ? `<p class="center mt-md">${myAns.a === '1' ? '🤨 شكّيت' : '😏 صدّقت'} — مستني الباقيين...</p>` : `<div class="row mt-md" style="gap:8px;"><button class="btn btn-secondary lr-d" data-a="0" style="flex:1;font-size:17px;">😏 مصدّق</button><button class="btn btn-primary lr-d" data-a="1" style="flex:1;font-size:17px;background:#dc2626;">🤨 شك!</button></div><p class="small muted center mt-sm">لو شكيت وطلع صادق هتضرب نفسك، ولو طلع كدّاب هو اللي هيضرب!</p>`}</div>`;
    } else if (stage === 'reveal') {
      const r = st.reveal || {};
      panel = `<div class="card center">${claim}<h3 style="margin:8px 0;">الزهور كلها اتكشفت: فيه <strong>${r.actual}</strong> × ${FACE[bid.f]}</h3>
        <p style="font-size:19px;">${r.ok ? `✅ ${nameOf(bid.uid)} كان صادق!` : `❌ ${nameOf(bid.uid)} كدّاب!`}</p>
        <p class="small">${(r.doubters || []).length ? `اللي شكّوا: ${(r.doubters).map(nameOf).join('، ')}<br>${r.ok ? 'كل واحد منهم هيضرب نفسه مرة 🔫' : `${nameOf(bid.uid)} هيضرب نفسه ${(r.doubters).length} مرة 🔫 (والشاكّين +${DOUBT_PTS})`}` : 'محدش شك.. محدش هيضرب 😮‍💨'}</p></div>`;
    } else if (stage === 'pre') {
      const u = st.shooter, mine = u === me, cc = cardsOf(st, me);
      panel = `<div class="card center"><h3>🔫 دور ${mine ? 'إنت' : nameOf(u)} يضرب نفسه (${st.qi + 1} من ${(st.queue || []).length})</h3>${cylSvg(false, ((st.gun || {})[u] || {}).n)}
        ${mine ? `<p class="small muted">تحب تستخدم كارت؟</p><div class="row" style="gap:6px;">${['skip', 'pass'].map(k => `<button class="btn btn-secondary lr-c" data-k="${k}" ${cc[k] ? '' : 'disabled'} style="flex:1;">${CARD[k][0]} ${CARD[k][1]}</button>`).join('')}</div><button class="btn btn-primary btn-block mt-sm lr-c" data-k="N">اضرب 🔫</button>` : '<p class="muted">بيفكر يستخدم كارت ولا يضرب...</p>'}</div>`;
    } else if (stage === 'pull') {
      const u = st.shooter;
      panel = `<div class="card center" id="lr-pull"><h3>🔫 ${u === me ? 'إنت' : nameOf(u)} بيضغط على الزناد...</h3><div style="display:flex;justify-content:center;">${cylSvg(true)}</div><div id="lr-res" style="font-size:26px;font-weight:800;min-height:40px;margin-top:6px;">...</div></div>`;
    } else if (stage === 'redirect') {
      const u = st.shooter, mine = u === me;
      panel = `<div class="card center" style="border:2px solid #dc2626;"><h2>💥 الطلقة جت على ${mine ? 'إنت' : nameOf(u)}!</h2>
        ${mine ? `<p>عندك كارت 🔀 حوّلها! اختار مين ياخدها بدالك (أو سيبها تيجي عليك):</p><div class="stack">${aliveList(st).filter(x => x !== me).map(x => `<button class="btn btn-secondary btn-block lr-r" data-u="${esc(x)}">🎯 ${nameOf(x)}</button>`).join('')}</div>` : '<p class="muted">بيفكر يحوّلها لحد تاني... 😬</p>'}</div>`;
    }
    const dm = st.lastDeath && (now() - st.lastDeath.at) < 9000 && stage !== 'pull' ? `<div class="card center mt-md" style="border:1px solid #dc2626;">💀 ${nameOf(st.lastDeath.u)} خرج من اللعبة${st.lastDeath.by ? ` (${nameOf(st.lastDeath.by)} حوّلها عليه 😈)` : ''}</div>` : '';
    c.innerHTML = `${CSS}<div class="card center"><div class="row justify-between small muted"><span>الجولة ${st.round}</span><span id="lr-timer"></span></div></div>
      <div class="mt-md">${panel}</div>${dm}
      <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">اللاعبين والمسدسات (الأسود = ضغطات عدّت)</div>${ringHtml(st, stage === 'reveal')}</div>${cardsHtml(st)}`;
    updateTimer();

    if (stage === 'pull') {
      const el = c.querySelector('#lr-res'); const wait = Math.max(0, 2300 - (now() - (st.at || now())));
      pullTimer = setTimeout(() => { if (!el) return; if (st.res === 'bang') { el.textContent = '💥 بانج!!'; el.style.color = '#ef4444'; const p = c.querySelector('#lr-pull'); if (p) p.classList.add('lr-bang'); } else { el.textContent = '😮‍💨 كليك.. فاضية'; el.style.color = '#22c55e'; } }, wait);
    }
    const q = c.querySelector('#lr-q');
    if (q) {
      c.querySelector('#lr-m').addEventListener('click', () => { selQ = Math.max(1, selQ - 1); q.textContent = selQ; });
      c.querySelector('#lr-p').addEventListener('click', () => { selQ = Math.min(total, selQ + 1); q.textContent = selQ; });
      c.querySelectorAll('.lr-f').forEach(b => b.addEventListener('click', () => { selF = Number(b.dataset.f); c.querySelectorAll('.lr-f').forEach(x => { x.style.background = x === b ? 'var(--primary)' : ''; x.style.color = x === b ? '#fff' : ''; }); }));
      c.querySelector('#lr-bid').addEventListener('click', (e) => { e.target.disabled = true; send(`${s}|B|${selQ}|${selF}`); });
    }
    c.querySelectorAll('.lr-d').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.lr-d').forEach(x => { x.disabled = true; }); send(`${s}|D|${b.dataset.a}`); }));
    c.querySelectorAll('.lr-c').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.lr-c').forEach(x => { x.disabled = true; }); send(`${s}|${b.dataset.k === 'N' ? 'N' : 'C|' + b.dataset.k}`); }));
    c.querySelectorAll('.lr-r').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.lr-r').forEach(x => { x.disabled = true; }); send(`${s}|R|${b.dataset.u}`); }));
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => refreshLive());
      const { rtdb } = await initFirebase(); const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => { const st = snap.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; } state = st; render(); });
      ticker = setInterval(tick, 500);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (pullTimer) clearTimeout(pullTimer); if (kit) kit.dispose(); }
  };
}
