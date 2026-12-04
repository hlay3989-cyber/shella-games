// "كذّاب" (نسخة المسدس 🔫 بالكروت): كل لاعب بيتوزّع عليه ٩ كروت (٦ أنواع، والنوع ممكن يتكرر) وشايف كروته هو بس.
// بالدور واحد "بيدّعي" على كروته هو: "معايا كارتين 👑 وكارت 💎" (أي تشكيلة، وممكن يكدب أو يصدق).
// كل اللاعبين التانيين بيختاروا: "مصدّق" 😏 ولا "شك" 🤨. بعدين كروت المدّعي بتتكشف:
//   • لو المدّعي صادق (معاه فعلاً الكروت اللي قالها أو أكتر): كل واحد شك فيه بيضغط على الزناد على نفسه مرة.
//   • لو المدّعي كدّاب: هو اللي بيضغط على الزناد على نفسه بعدد اللي شكوا فيه (مرة لكل واحد).
//   • لو محدش شك: محدش بيضرب.
// كل لاعب معاه مسدس بـ٦ خانات وفيها طلقة واحدة بس، ومش هتيجي في أول ضغطتين (يعني محدش بيخرج من أول ضربة)، وكل ضغطة بتقرّب للطلقة.
// كل لاعب معاه كارت واحد بس: 🛡️ حماية. بيستخدمه مرة واحدة لما يكون عليه الدور يضرب، والضغطة دي ما تتحسبش عليه.
// النقاط: الشاك الصح (كان المدّعي كدّاب) +٥. آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل (الأخير اللي عايش الأول).
// ملحوظة: الكروت ومكان الطلقة بيتخزنوا في قاعدة البيانات (مخفيين في الشاشة بس)، فمحدش يفتح أدوات المتصفح عشان يغش 😉.
import { initFirebase } from '../firebase-config.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const HAND = 9, INTRO_MS = 5000, BID_MS = 30000, DOUBT_MS = 9000, REVEAL_MS = 6000, PRE_MS = 7000, PULL_MS = 4800, REDIR_MS = 9000, FINAL_MS = 9000, MAX_GAME_MS = 270000, DOUBT_PTS = 5;
const COLS = ['', '#dc2626', '#2563eb', '#16a34a', '#ea580c', '#7c3aed', '#0f172a'];
const TNAME = ['', 'واحد', 'اتنين', 'تلاتة', 'أربعة', 'خمسة', 'ستة'];
// كارت أرقام بس (من غير رسومات): sm = صغير جوه السطر، غير كده = كبير
const card = (t, o) => { o = o || {}; const c = COLS[t]; return `<span class="lr-k${o.sm ? ' lr-sm' : ''}${o.flip ? ' lr-flip' : ''}" style="color:${c};${o.d ? `animation-delay:${o.d}ms;` : ''}"><i class="lr-c1">${t}</i><b>${t}</b><i class="lr-c2">${t}</i></span>`; };
const back = (o) => `<span class="lr-k lr-bk${o && o.sm ? ' lr-sm' : ''}"></span>`;
const cnt = (hand, t) => (hand || []).filter(x => x === t).length;
const encBid = (c) => Object.entries(c).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(',');
const decBid = (str) => { const c = {}; String(str || '').split(',').forEach(p => { const [k, v] = p.split(':'); const t = Number(k), n = Number(v); if (Number.isInteger(t) && t >= 1 && t <= 6 && Number.isInteger(n) && n >= 1 && n <= HAND) c['t' + t] = n; }); const tot = Object.values(c).reduce((x, y) => x + y, 0); return tot >= 1 && tot <= HAND ? c : null; };
const bidTxt = (c) => Object.entries(c || {}).map(([k, v]) => `${v} × ${card(Number(k.slice(1)), { sm: 1 })}`).join('  +  ');
const bidOk = (hand, c) => Object.entries(c || {}).every(([k, v]) => cnt(hand, Number(k.slice(1))) >= v);
const CARD = { skip: ['🛡️', 'حماية', 'تحميك من ضغطة زناد واحدة (مرة واحدة بس)'] };
const roll = (n) => Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6));
const parse = (raw) => { const p = String(raw || '').split('|'); const s = Number(p[0]); if (!p[0] || isNaN(s)) return null; return { s, type: p[1] || '', a: p[2], b: p[3] }; };
const binomGE = (n, need) => { if (need <= 0) return 1; if (need > n) return 0; let pr = 0; const C = (a, b) => { let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; }; for (let k = need; k <= n; k++) pr += C(n, k) * Math.pow(1 / 6, k) * Math.pow(5 / 6, n - k); return pr; };

const CSS = `<style>
@keyframes lrSpin{from{transform:rotate(0)}to{transform:rotate(1080deg)}}
@keyframes lrDrop{0%{transform:translateY(-46px);opacity:0}40%{opacity:1}100%{transform:translateY(0);opacity:1}}
@keyframes lrFade{0%,45%{opacity:1}70%,100%{opacity:0}}
@keyframes lrShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}
.lr-k{position:relative;display:inline-block;width:46px;height:64px;border-radius:8px;background:#fff;border:1px solid #cbd5e1;box-shadow:0 2px 5px rgba(0,0,0,.35);vertical-align:middle;font-style:normal;animation:lrDeal .45s ease-out both}
.lr-k b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:800}
.lr-k i{position:absolute;font-size:11px;font-weight:800;font-style:normal;line-height:1}.lr-c1{top:4px;right:5px}.lr-c2{bottom:4px;left:5px}
.lr-sm{width:26px;height:36px;border-radius:5px;animation:none;box-shadow:0 1px 2px rgba(0,0,0,.4)}.lr-sm b{font-size:18px}.lr-sm i{display:none}
.lr-bk{background:repeating-linear-gradient(45deg,#1e3a8a 0 4px,#2b4fb5 4px 8px);border:2px solid #fff;animation:none}
.lr-flip{animation:lrFlip .6s ease-out both}
.lr-hc{display:inline-flex;flex-direction:column;align-items:center;margin:3px;padding:3px;border-radius:10px;border:2px solid transparent}
.lr-hc .lr-n2{font-weight:800;font-size:13px;margin-top:2px}
@keyframes lrDeal{from{transform:translateY(-30px) rotate(-10deg);opacity:0}to{transform:none;opacity:1}}
@keyframes lrFlip{0%{transform:rotateY(90deg) scale(.8);opacity:0}100%{transform:none;opacity:1}}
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
  let selC = {}, selS = -1, pullTimer = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const presentIds = () => new Set(kit.participants().map(p => p.uid));
  const aliveList = (st) => (st.order || []).filter(u => (st.alive || {})[u]);
  const cardsOf = (st, u) => ((st.cards || {})[u]) || {};

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle([...new Set([...Object.values(players || {}), ...kit.participants()].filter(p => p && p.uid).map(p => p.uid))]);
    const alive = {}, gun = {}, cards = {}, dice = {};
    ids.forEach(u => { alive[u] = true; gun[u] = { pos: 2 + Math.floor(Math.random() * 4), n: 0 }; cards[u] = { skip: 1 }; dice[u] = roll(HAND); });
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
    const dice = {}; left.forEach(u => { dice[u] = roll(HAND); });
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
    const mine = st.dice[u] || [], have = {}; for (let t = 1; t <= 6; t++) if (cnt(mine, t)) have[t] = cnt(mine, t);
    const types = Object.keys(have).sort((a, b) => have[b] - have[a]);
    const c = {}; const r = Math.random();
    const k = r < 0.55 ? 1 : r < 0.9 ? 2 : 3;                        // كام نوع هيدّعي عليه
    types.slice(0, k).forEach(t => { c['t' + t] = Math.max(1, have[t] - (Math.random() < 0.3 ? 1 : 0)); });
    if (Math.random() < 0.38) {                                      // كدبة: يزوّد رقم أو يجيب نوع مش معاه
      const keys = Object.keys(c);
      if (keys.length && Math.random() < 0.6) c[keys[0]] += 1; else { const miss = [1, 2, 3, 4, 5, 6].filter(t => !have[t]); if (miss.length) c['t' + miss[Math.floor(Math.random() * miss.length)]] = 1; }
    }
    if (!Object.keys(c).length) c.t1 = 1;
    let tot = Object.values(c).reduce((x, y) => x + y, 0); while (tot > HAND) { const kk = Object.keys(c)[0]; c[kk]--; tot--; if (!c[kk]) delete c[kk]; }
    return { s: st.s, type: 'B', a: encBid(Object.fromEntries(Object.entries(c).map(([kk, v]) => [kk.slice(1), v]))) };
  }
  function botDoubt(st, u) {
    // احتمال إن كروت المدّعي (٩ كروت من ٦ أنواع) فيها الكلام ده
    const c = st.bid.c || {}; let p = 1; Object.values(c).forEach(v => { p *= binomGE(HAND, v); });
    const tot = Object.values(c).reduce((x, y) => x + y, 0); if (tot > HAND) p = 0;
    const mine = st.dice[u] || [];   // كروتي أنا مش بتأثر على كروت التاني، بس بنقلّل احتمال التكرار شوية لو عندي كتير من النوع
    Object.keys(c).forEach(k => { if (cnt(mine, Number(k.slice(1))) >= 4) p *= 0.85; });
    const { personality } = resolveBot(kit.live[u]); const thr = 0.28 + (personality.risk || 0) * 0.1;
    return { s: st.s, type: 'D', a: (p < thr || (p < 0.5 && Math.random() < 0.25)) ? '1' : '0' };
  }

  // القائد بيطبّق الحركات. كل حركة مربوطة برقم الخطوة s، والمعالجة بتتعمل مرة بس لكل خطوة (procKey).
  function processInputs(st) {
    const pk = `${st.gid}:${st.s}`; if (procKey === pk) return;
    const t = now(), s = st.s, stage = st.stage, present = presentIds();
    const alive = st.alive || {}; let up = null;
    const stageDone = t >= (st.stageEnds || 0);

    if (stage === 'intro') { if (stageDone) up = G({ stage: 'bid', at: t, stageEnds: t + BID_MS, s: s + 1 }); }
    else if (stage === 'bid') {
      const u = st.turn;
      if (!alive[u] || !present.has(u)) { up = roundEnd(st, alive, st.out || [], {}, G({})); up = { ...up, ...G({ s: s + 1 }) }; }
      else {
        const a = inp(st, u, () => botBid(st, u)); let c = null;
        if (a && a.type === 'B') c = decBid(a.a);
        if (c === null && stageDone) { const h = st.dice[u] || []; const t = h.length ? h[Math.floor(Math.random() * h.length)] : 1; c = { ['t' + t]: 1 }; }
        if (c !== null) up = G({ bid: { uid: u, c }, stage: 'doubt', doubters: null, answers: null, at: t, stageEnds: t + DOUBT_MS, s: s + 1 });
      }
    } else if (stage === 'doubt') {
      const voters = aliveList(st).filter(u => u !== st.bid.uid && present.has(u));
      const ans = {}; voters.forEach(u => { const a = inp(st, u, () => botDoubt(st, u)); if (a && a.type === 'D') ans[u] = a.a === '1'; });
      if (voters.every(u => ans[u] !== undefined) || stageDone) {
        const doubters = voters.filter(u => ans[u]);
        const hand = (st.dice[st.bid.uid] || []).slice();
        const ok = bidOk(hand, st.bid.c);
        const queue = !doubters.length ? [] : (ok ? doubters : doubters.map(() => st.bid.uid));
        const add = {}; if (!ok) doubters.forEach(u => { add[u] = DOUBT_PTS; });
        up = G({ stage: 'reveal', reveal: { hand, ok, doubters }, queue, qi: 0, at: t, stageEnds: t + REVEAL_MS, s: s + 1, answers: null });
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
    if (!up) return; procKey = pk; writeRoom(roomCode, up).catch(e => { procKey = ''; console.warn('liar step failed, will retry', e); });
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
    const e2 = document.getElementById('lr-ov-t'); if (e2) { e2.textContent = `⏱ ${left}`; e2.style.color = el.style.color; }
  }
  function refreshLive() { const r = rootEl && rootEl.querySelector('#lr-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid); }
  async function send(val) { const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), val); }

  // كروت اللاعب (مجمّعة بالنوع). لو فيه ادّعاء بنلوّن: أخضر = موجود، أحمر = ناقص
  function handHtml(hand, claim, flip) {
    let i = 0;
    const rows = [1, 2, 3, 4, 5, 6].map(t => {
      const n = cnt(hand, t), need = claim ? (claim['t' + t] || 0) : 0; if (!n && !need) return '';
      const bad = need && n < need, good = need && n >= need, col = bad ? '#ef4444' : good ? '#22c55e' : 'transparent';
      return `<span class="lr-hc" style="border-color:${col};">${card(t, { flip, d: (i++) * 140 })}<span class="lr-n2">×${n}${need ? ` <span style="color:${col};font-weight:600;">(قال ${need})</span>` : ''}</span></span>`;
    }).join('');
    return rows || '—';
  }
  // الكشف: بيظهر الكروت اللي اتّدعى عليها بس. باقي الكروت بتفضل ضهر (مخفية)
  function revealHtml(hand, claim) {
    let i = 0, shown = 0;
    const rows = Object.keys(claim || {}).map(k => { const t = Number(k.slice(1)), need = claim[k], n = cnt(hand, t); shown += n; const ok = n >= need, col = ok ? '#22c55e' : '#ef4444';
      return `<span class="lr-hc" style="border-color:${col};">${card(t, { flip: 1, d: (i++) * 140 })}<span class="lr-n2">معاه ×${n} <span style="color:${col};font-weight:600;">(قال ${need})</span></span></span>`; }).join('');
    const rest = Math.max(0, (hand.length || HAND) - shown);
    return `${rows}<div class="small muted" style="margin-top:6px;">${back({ sm: 1 })} باقي كروته (×${rest}) مخفية</div>`;
  }
  function ringHtml(st, showDice) {
    const ids = [...(st.order || []).filter(u => (st.alive || {})[u]), ...(st.out || []).slice().reverse()].filter(u => kit.live[u]);
    return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px;">${ids.map(u => {
      const al = (st.alive || {})[u], me = u === myUid, g = (st.gun || {})[u] || { n: 0 };
      const d = (st.dice || {})[u] || [];
      const hideN = d.length || HAND;
      const diceTxt = !al ? '💀' : `${back({ sm: 1 })}<span class="small muted"> ×${hideN}</span>`;
      return `<div style="text-align:center;padding:6px;border-radius:12px;${u === st.turn && st.stage === 'bid' ? 'border:2px solid var(--primary);' : 'border:1px solid var(--border,#2a3352);'}${al ? '' : 'opacity:.45;'}">
        <div class="small">${esc((kit.live[u] || {}).name || 'لاعب')}${me ? ' (إنت)' : ''}</div>
        <div style="margin:3px 0;min-height:28px;">${diceTxt}</div>
        <div class="small muted">🔫 ${al ? `${g.n}/6` : 'خرج'}</div></div>`; }).join('')}</div>`;
  }
  const cardsHtml = (st) => { const c = cardsOf(st, myUid); return `<div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">كارت الحماية بتاعك (بيشتغل مرة واحدة)</div><div class="row" style="gap:6px;">${Object.keys(CARD).map(k => `<div style="flex:1;text-align:center;padding:6px;border-radius:10px;border:1px solid var(--border,#2a3352);${c[k] ? '' : 'opacity:.35;'}"><div style="font-size:22px;">${CARD[k][0]}</div><div class="small"><strong>${CARD[k][1]}</strong></div><div class="small muted" style="font-size:11px;">${CARD[k][2]}</div></div>`).join('')}</div></div>`; };

  // شاشة الكروت (فوق كل حاجة): عرض كروتي، أو وضع الادّعاء
  let ovEl = null, ovMode = null;
  function closeCards() { ovMode = null; if (ovEl) { ovEl.remove(); ovEl = null; } }
  function openCards(mode) {
    if (!state) return; ovMode = mode; selC = mode === 'claim' ? selC : selC;
    if (!ovEl) { ovEl = document.createElement('div'); ovEl.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(8,12,24,.97);color:#fff;overflow:auto;padding:14px;display:flex;flex-direction:column;align-items:center;'; document.body.appendChild(ovEl); }
    paintCards(); updateTimer();
  }
  function paintCards() {
    if (!ovEl || !state) return; const mine = (state.dice || {})[myUid] || [], claimMode = ovMode === 'claim';
    const tot = () => Object.values(selC).reduce((x, y) => x + y, 0);
    const slots = [1, 2, 3, 4, 5, 6].map(t => { const n = cnt(mine, t), sel = selC['t' + t] || 0;
      return `<div style="text-align:center;padding:8px 4px;border-radius:12px;border:2px solid ${claimMode && sel ? 'var(--primary,#6366f1)' : '#334155'};${n ? '' : 'opacity:.5;'}">
        ${card(t)}<div style="margin-top:4px;font-weight:800;">معاك ×${n}</div>
        ${claimMode ? `<div class="row" style="gap:6px;justify-content:center;align-items:center;margin-top:6px;"><button class="btn btn-secondary lr-mm" data-t="${t}" type="button">−</button><strong class="lr-n" style="min-width:22px;font-size:20px;">${sel}</strong><button class="btn btn-secondary lr-pp" data-t="${t}" type="button">+</button></div>` : ''}</div>`; }).join('');
    ovEl.innerHTML = `<div style="width:100%;max-width:460px;">
      <div class="row justify-between" style="align-items:center;margin-bottom:10px;"><strong style="font-size:18px;color:#fff;">${claimMode ? '🎤 اختار ادّعاءك' : '🃏 كروتك (إنت بس اللي شايفها)'}</strong><span id="lr-ov-t" class="small" style="color:#fff;"></span></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">${slots}</div>
      ${claimMode ? `<div class="small center" id="lr-sum" style="color:#cbd5e1;margin:12px 0 6px;min-height:20px;"></div><button class="btn btn-primary btn-block" id="lr-bid" type="button" style="font-size:18px;">ادّعي!</button>` : ''}
      <button class="btn btn-secondary btn-block" id="lr-ov-x" type="button" style="margin-top:10px;">${claimMode ? 'رجوع (من غير ادّعاء)' : 'إغلاق'}</button></div>`;
    const sumEl = ovEl.querySelector('#lr-sum'), bidBtn = ovEl.querySelector('#lr-bid');
    const paint = () => { ovEl.querySelectorAll('.lr-n').forEach((e, i) => { e.textContent = selC['t' + (i + 1)] || 0; });
      if (sumEl) { sumEl.innerHTML = tot() ? `بتدّعي على ${tot()} ${tot() === 1 ? 'كارت' : 'كروت'}: ${bidTxt(selC)}` : 'اختار كارت واحد على الأقل'; bidBtn.disabled = !tot(); } };
    ovEl.querySelectorAll('.lr-pp').forEach(b => b.addEventListener('click', () => { if (tot() >= HAND) return; const k = 't' + b.dataset.t; selC[k] = (selC[k] || 0) + 1; paint(); }));
    ovEl.querySelectorAll('.lr-mm').forEach(b => b.addEventListener('click', () => { const k = 't' + b.dataset.t; if (selC[k]) { selC[k]--; if (!selC[k]) delete selC[k]; } paint(); }));
    ovEl.querySelector('#lr-ov-x').addEventListener('click', closeCards);
    if (bidBtn) bidBtn.addEventListener('click', () => { bidBtn.disabled = true; const s0 = state.s; send(`${s0}|B|${encBid(Object.fromEntries(Object.entries(selC).map(([k, v]) => [k.slice(1), v])))}`); closeCards(); });
    paint(); updateTimer();
  }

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
    if (selS !== st.round) { selS = st.round; selC = {}; }
    let panel = '';
    const claim = bid ? `<div style="font-size:19px;"><strong>${nameOf(bid.uid)}</strong> بيقول إن معاه:</div><div style="font-size:26px;margin:6px 0;">${bidTxt(bid.c)}</div><div class="small muted">(من ${HAND} كروت معاه)</div>` : '';
    if (stage === 'intro') {
      panel = `<div class="card center"><h3>🔫 بيحطوا الطلقة في المسدسات...</h3><p class="small muted">كل مسدس فيه ٦ خانات وطلقة واحدة بس، ومحدش يعرف مكانها!</p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:8px;">${(st.order || []).filter(u => kit.live[u]).map(u => `<div>${cylSvg(true)}<div class="small">${nameOf(u)}</div></div>`).join('')}</div></div>`;
    } else if (stage === 'bid') {
      if (st.turn === me && myA) {
        panel = `<div class="card center" style="border:2px solid var(--primary);"><div style="font-weight:700;font-size:18px;">🎤 دورك تدّعي!</div>
          <p class="small muted">كروتك مخفية عن الكل. افتحها واختار تدّعي بإيه براحتك.</p>
          <button class="btn btn-primary btn-block" id="lr-open-claim" type="button" style="font-size:18px;">🃏 افتح كروتك وادّعي</button></div>`;
      } else panel = `<div class="card center muted">🎤 ${nameOf(st.turn)} بيدّعي...</div>`;
    } else if (stage === 'doubt') {
      if (me === bid.uid) panel = `<div class="card center">${claim}<p class="muted mt-sm">اللاعبين بيقرروا يصدّقوك ولا يشكّوا فيك... 😬</p></div>`;
      else if (!myA) panel = `<div class="card center">${claim}<p class="muted">إنت خارج اللعبة 💀</p></div>`;
      else panel = `<div class="card" style="border:2px solid var(--primary);"><div class="center">${claim}</div>
        ${answered ? `<p class="center mt-md">${myAns.a === '1' ? '🤨 شكّيت' : '😏 صدّقت'} — مستني الباقيين...</p>` : `<div class="row mt-md" style="gap:8px;"><button class="btn btn-secondary lr-d" data-a="0" style="flex:1;font-size:17px;">😏 مصدّق</button><button class="btn btn-primary lr-d" data-a="1" style="flex:1;font-size:17px;background:#dc2626;">🤨 شك!</button></div><p class="small muted center mt-sm">لو شكيت وطلع صادق هتضرب نفسك، ولو طلع كدّاب هو اللي هيضرب!</p>`}</div>`;
    } else if (stage === 'reveal') {
      const r = st.reveal || {};
      panel = `<div class="card center">${claim}<h3 style="margin:8px 0;">الكروت اللي ${nameOf(bid.uid)} ادّعى عليها:</h3><div>${revealHtml(r.hand || [], bid.c)}</div>
        <p style="font-size:19px;">${r.ok ? `✅ ${nameOf(bid.uid)} كان صادق!` : `❌ ${nameOf(bid.uid)} كدّاب!`}</p>
        <p class="small">${(r.doubters || []).length ? `اللي شكّوا: ${(r.doubters).map(nameOf).join('، ')}<br>${r.ok ? 'كل واحد منهم هيضرب نفسه مرة 🔫' : `${nameOf(bid.uid)} هيضرب نفسه ${(r.doubters).length} مرة 🔫 (والشاكّين +${DOUBT_PTS})`}` : 'محدش شك.. محدش هيضرب 😮‍💨'}</p></div>`;
    } else if (stage === 'pre') {
      const u = st.shooter, mine = u === me, cc = cardsOf(st, me);
      panel = `<div class="card center"><h3>🔫 دور ${mine ? 'إنت' : nameOf(u)} يضرب نفسه (${st.qi + 1} من ${(st.queue || []).length})</h3>${cylSvg(false, ((st.gun || {})[u] || {}).n)}
        ${mine ? `<p class="small muted">عندك كارت حماية 🛡️ — تحب تستخدمه؟</p><div class="row" style="gap:6px;">${['skip'].map(k => `<button class="btn btn-secondary lr-c" data-k="${k}" ${cc[k] ? '' : 'disabled'} style="flex:1;">${CARD[k][0]} ${CARD[k][1]}</button>`).join('')}</div><button class="btn btn-primary btn-block mt-sm lr-c" data-k="N">اضرب 🔫</button>` : '<p class="muted">بيفكر يستخدم كارت ولا يضرب...</p>'}</div>`;
    } else if (stage === 'pull') {
      const u = st.shooter;
      panel = `<div class="card center" id="lr-pull"><h3>🔫 ${u === me ? 'إنت' : nameOf(u)} بيضغط على الزناد...</h3><div style="display:flex;justify-content:center;">${cylSvg(true)}</div><div id="lr-res" style="font-size:26px;font-weight:800;min-height:40px;margin-top:6px;">...</div></div>`;
    } else if (stage === 'redirect') {
      const u = st.shooter, mine = u === me;
      panel = `<div class="card center" style="border:2px solid #dc2626;"><h2>💥 الطلقة جت على ${mine ? 'إنت' : nameOf(u)}!</h2>
        ${mine ? `<p>عندك كارت 🔀 حوّلها! اختار مين ياخدها بدالك (أو سيبها تيجي عليك):</p><div class="stack">${aliveList(st).filter(x => x !== me).map(x => `<button class="btn btn-secondary btn-block lr-r" data-u="${esc(x)}">🎯 ${nameOf(x)}</button>`).join('')}</div>` : '<p class="muted">بيفكر يحوّلها لحد تاني... 😬</p>'}</div>`;
    }
    const dm = st.lastDeath && (now() - st.lastDeath.at) < 9000 && stage !== 'pull' ? `<div class="card center mt-md" style="border:1px solid #dc2626;">💀 ${nameOf(st.lastDeath.u)} خرج من اللعبة${st.lastDeath.by ? ` (${nameOf(st.lastDeath.by)} حوّلها عليه 😈)` : ''}</div>` : '';
    c.innerHTML = `${CSS}<div class="card center"><div class="row justify-between small muted" style="align-items:center;"><span>الجولة ${st.round}</span>${myA ? '<button class="btn btn-secondary" id="lr-open-view" type="button">🃏 كروتي</button>' : ''}<span id="lr-timer"></span></div></div>
      <div class="mt-md">${panel}</div>${dm}
      <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">اللاعبين والمسدسات (الأسود = ضغطات عدّت)</div>${ringHtml(st, stage === 'reveal')}</div>${cardsHtml(st)}`;
    updateTimer();

    if (stage === 'pull') {
      const el = c.querySelector('#lr-res'); const wait = Math.max(0, 2300 - (now() - (st.at || now())));
      pullTimer = setTimeout(() => { if (!el) return; if (st.res === 'bang') { el.textContent = '💥 بانج!!'; el.style.color = '#ef4444'; const p = c.querySelector('#lr-pull'); if (p) p.classList.add('lr-bang'); } else { el.textContent = '😮‍💨 كليك.. فاضية'; el.style.color = '#22c55e'; } }, wait);
    }
    const ob = c.querySelector('#lr-open-view'); if (ob) ob.addEventListener('click', () => openCards('view'));
    const oc = c.querySelector('#lr-open-claim'); if (oc) oc.addEventListener('click', () => openCards('claim'));
    if (ovMode === 'claim' && !(stage === 'bid' && st.turn === me && myA)) closeCards();
    else if (ovMode) paintCards();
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
    cleanup() { if (unsub) unsub(); clearInterval(ticker); closeCards(); if (pullTimer) clearTimeout(pullTimer); if (kit) kit.dispose(); }
  };
}
