// "فقرات الشلة": فريقين (🔴 و🔵) بيتنافسوا في فقرات سريعة: وصف، كلمة معكوسة، فيلم/مسلسل، مين المطرب، وأسئلة سريعة.
// قبل كل فقرة الفريق اللي عليه الدور ممكن "يضاعف الرهان ×2" (لو نجح النقط تتضاعف، ولو فشل بيخسر ١٠).
// فقرة الوصف: واحد من الفريق بيكتب تلميحات من غير ما يقول الكلمة. لو قالها = كارت أصفر (-٢ للفريق)، والتاني = كارت أحمر والفقرة بتفشل.
// القائد (Host) هو اللي بيحسم كل حاجة. اللاعبين بيكتبوا بس في gameState/answers/{uid}.
import { initFirebase } from '../firebase-config.js';
import { normAr } from '../content/banks/words.js';
import { generateQuestion } from '../content/questions-engine.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS } from './kit.js';
import { WORDS_SEG, MOVIES, SINGERS } from './segments-data.js';

const SEQ = ['describe', 'movie', 'reverse', 'music', 'quick', 'describe', 'reverse', 'quick'];
const N = SEQ.length, BET_MS = 7000, QN = 3, QUICK_MS = 10000, REVEAL_MS = 4500, FINAL_MS = 10000, CLUE_MS = 15000, TEAM_BONUS = 15;
const PLAY = { describe: 60000, reverse: 40000, movie: 50000, music: 50000 };
const T = { describe: ['🗣', 'وصف'], reverse: ['🔄', 'الكلمة المعكوسة'], movie: ['🎬', 'فيلم ولا مسلسل؟'], music: ['🎤', 'مين المطرب؟'], quick: ['⚡', 'أسئلة سريعة'] };
const TN = { r: '🔴 الأحمر', b: '🔵 الأزرق' };
const validState = (st) => !!(st && st.gid && st.phase && st.teams && typeof st.r === 'number');
const norm = (s) => normAr(String(s || '')).replace(/\s+/g, '');
const clip = (s, n) => String(s || '').trim().slice(0, n);

export function createSegments(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null, procd = {}, seq = 0, used = { w: new Set(), m: new Set(), s: new Set(), q: [] }, descCount = 0, lastSig = '';
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const live = () => Object.values(kit.live).filter(p => p && p.uid && !p.isBot && p.online !== false);
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const membersOf = (st, team) => Object.keys(st.teams).filter(u => st.teams[u] === team && kit.live[u]);
  const pick = (arr, set) => { let pool = arr.filter((_, i) => !set.has(i)); if (!pool.length) { set.clear(); pool = arr; } const x = pool[Math.floor(Math.random() * pool.length)]; set.add(arr.indexOf(x)); return x; };

  // ---------- تجهيز جولة ----------
  function teamFor(st, r) { let n = 0; for (let i = 0; i < r; i++) if (SEQ[i] !== 'quick') n++; let t = ((n + (st.first === 'r' ? 0 : 1)) % 2 === 0) ? 'r' : 'b'; if (!membersOf(st, t).length) t = t === 'r' ? 'b' : 'r'; return t; }
  function mkQuestion() { const q = generateQuestion(Math.random() < 0.6 ? 'easy' : 'medium', used.q); used.q.push(q.id); return { text: q.text, options: q.options, correct: q.correct }; }
  function roundFields(st, r) {
    const type = SEQ[r], f = { r, type, phase: type === 'quick' ? 'play' : 'bet', mult: 1, hints: null, cards: null, gl: null, res: null, qi: 0, qa: null, answers: null, performer: null, team: null, item: null, q: null };
    if (type === 'quick') { f.q = mkQuestion(); f.itemStart = now(); f.phaseEnds = now() + QUICK_MS; return f; }
    f.team = teamFor(st, r);
    if (type === 'describe') { const m = membersOf(st, f.team).sort(); f.performer = m[descCount++ % m.length]; f.item = { word: pick(WORDS_SEG, used.w) }; }
    else if (type === 'reverse') { const w = pick(WORDS_SEG.filter(x => x.length >= 4), used.w); f.item = { word: w, shown: [...w].reverse().join('') }; }
    else { const e = pick(type === 'movie' ? MOVIES : SINGERS, type === 'movie' ? used.m : used.s); f.item = { a: e.a.map(norm), show: e.show, c: e.c }; }
    f.phaseEnds = now() + BET_MS; return f;
  }

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    const ids = shuffle(Object.values(players || kit.live).filter(p => p && p.uid && !p.isBot).map(p => p.uid));
    if (ids.length < 2) return;
    const teams = {}; ids.forEach((u, i) => { teams[u] = i % 2 === 0 ? 'r' : 'b'; });
    const st = { gid: Date.now(), startedAt: now(), teams, first: Math.random() < 0.5 ? 'r' : 'b', score: { r: 0, b: 0 }, gp: {}, phaseEnds: 0 };
    await set(stateRef, { ...st, ...roundFields(st, 0) });
  }

  // ---------- النقط ----------
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  function addPts(st, up, team, per, teamDelta) { // per: {uid: pts}
    const gp = { ...(st.gp || {}), ...(up._gp || {}) }; const score = { ...(st.score || {}), ...(up._score || {}) };
    Object.entries(per).forEach(([u, p]) => { gp[u] = (gp[u] || 0) + p; if (kit.live[u]) up[`players/${u}/score`] = ((up[`players/${u}/score`] != null ? up[`players/${u}/score`] : Number(kit.live[u].score)) || 0) + p; });
    if (team) score[team] = Math.max(0, (score[team] || 0) + teamDelta);
    up._gp = gp; up._score = score;
  }
  const flush = (up) => { const g = up._gp, s = up._score; delete up._gp; delete up._score; if (g) up['gameState/gp'] = g; if (s) up['gameState/score'] = s; return up; };

  function endRound(st, res, up) { // نهاية فقرة فريق -> reveal
    Object.assign(up, G({ phase: 'reveal', res, phaseEnds: now() + REVEAL_MS }));
    return writeRoom(roomCode, flush(up));
  }
  function success(st, uid, up) {
    const el = now() - st.itemStart; let base;
    if (st.type === 'describe' || st.type === 'reverse') base = 8 + Math.round(12 * Math.max(0, 1 - el / PLAY[st.type]));
    else base = [20, 14, 8][Math.min(2, Math.floor(el / CLUE_MS))];
    const pts = base * (st.mult || 1), per = { [uid]: pts }; if (st.performer) per[st.performer] = Math.round(pts / 2);
    addPts(st, up, st.team, per, pts);
    return endRound(st, { ok: true, uid, pts, why: 'ok' }, up);
  }
  function fail(st, why, up) {
    const pen = (st.mult === 2 ? 10 : 0) + (why === 'red' ? 5 : 0);
    if (pen) addPts(st, up, st.team, {}, -pen);
    return endRound(st, { ok: false, why, pen }, up);
  }

  // ---------- معالجة اللي اللاعبين كتبوه ----------
  function parse(raw) { const m = /^(\d+):(\d+):([a-z]):([\s\S]*)$/.exec(String(raw || '')); return m ? { r: Number(m[1]), kind: m[3], text: m[4] } : null; }
  async function handle(st, uid, a) {
    const up = {}, inTeam = st.teams[uid] === st.team;
    if (st.phase === 'bet' && a.kind === 'b' && inTeam) {
      return writeRoom(roomCode, G({ phase: 'play', mult: a.text === '2' ? 2 : 1, itemStart: now(), phaseEnds: now() + PLAY[st.type] }));
    }
    if (st.phase !== 'play') return;
    if (st.type === 'quick') {
      if (a.kind !== 'o' || (st.qa || {})[uid]) return;
      return writeRoom(roomCode, { [`gameState/qa/${uid}`]: { i: Number(a.text), t: now() } });
    }
    if (!inTeam) return;
    if (a.kind === 'h' && st.type === 'describe' && uid === st.performer) {
      const txt = clip(a.text, 70); if (!txt) return;
      const w = norm(st.item.word), hit = norm(txt).includes(w) || norm(txt).includes(norm([...st.item.word].reverse().join('')));
      const hints = (st.hints || []).slice(-10);
      if (hit) {
        const cards = (st.cards || 0) + 1;
        hints.push({ sys: 1, t: cards >= 2 ? '🟥 كارت أحمر! قلت الكلمة تاني' : '🟨 كارت أصفر! ممنوع تقول الكلمة (-٢)' });
        addPts(st, up, st.team, {}, -2);
        if (cards >= 2) { Object.assign(up, G({ hints, cards })); return fail(st, 'red', up); }
        Object.assign(up, G({ hints, cards })); return writeRoom(roomCode, flush(up));
      }
      hints.push({ t: txt }); return writeRoom(roomCode, G({ hints }));
    }
    if (a.kind === 'g' && uid !== st.performer) {
      const g = norm(clip(a.text, 40)); if (!g) return;
      const ok = st.type === 'describe' || st.type === 'reverse' ? g === norm(st.item.word) : st.item.a.some(x => g === x || (x.length >= 5 && g.includes(x)));
      if (ok) return success(st, uid, up);
      const gl = (st.gl || []).slice(-5); gl.push({ u: uid, t: clip(a.text, 24) });
      return writeRoom(roomCode, G({ gl }));
    }
  }

  function scoreQuestion(st) {
    const up = {}, per = {}, teamAdd = { r: 0, b: 0 }, winners = [];
    Object.entries(st.qa || {}).forEach(([u, x]) => {
      if (!kit.live[u] || st.q.options[x.i] !== st.q.correct) return;
      const p = 5 + Math.round(5 * Math.max(0, 1 - (x.t - st.itemStart) / QUICK_MS)); per[u] = p; teamAdd[st.teams[u]] = (teamAdd[st.teams[u]] || 0) + p; winners.push({ u, p });
    });
    addPts(st, up, null, per, 0);
    const score = { ...(st.score || {}) }; ['r', 'b'].forEach(t => { score[t] = (score[t] || 0) + teamAdd[t]; }); up._score = score;
    Object.assign(up, G({ phase: 'reveal', res: { quick: true, winners, correct: st.q.correct }, phaseEnds: now() + REVEAL_MS }));
    return writeRoom(roomCode, flush(up));
  }

  async function nextStep(st) {
    if (st.type === 'quick' && (st.qi || 0) < QN - 1) {
      return writeRoom(roomCode, G({ phase: 'play', qi: (st.qi || 0) + 1, q: mkQuestion(), qa: null, res: null, itemStart: now(), phaseEnds: now() + QUICK_MS }));
    }
    if (st.r + 1 >= N) return finish(st);
    return writeRoom(roomCode, G(roundFields(st, st.r + 1)));
  }
  async function finish(st) {
    const gp = st.gp || {}, ids = Object.keys(st.teams).filter(u => kit.live[u]).sort((a, b) => (gp[b] || 0) - (gp[a] || 0));
    const sc = st.score || { r: 0, b: 0 }, win = sc.r === sc.b ? null : (sc.r > sc.b ? 'r' : 'b');
    const bonus = {}, up = {};
    if (ids.length >= 2) {
      ids.slice(0, 3).forEach((u, i) => { bonus[u] = (bonus[u] || 0) + END_BONUS[i]; });
      if (win) ids.forEach(u => { if (st.teams[u] === win) bonus[u] = (bonus[u] || 0) + TEAM_BONUS; });
      Object.entries(bonus).forEach(([u, p]) => { up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; });
    }
    Object.assign(up, G({ phase: 'final', ranking: ids, bonus: Object.keys(bonus).length ? bonus : null, winTeam: win || null, finalEnds: now() + FINAL_MS }));
    return writeRoom(roomCode, up);
  }

  // ---------- دورة القائد ----------
  function tick() {
    updateLive();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (busy) return;
    const run = (p) => { busy = true; Promise.resolve(p).finally(() => { busy = false; }); };
    if (live().length < 2 && st.phase !== 'final') { run(finish(st)); return; }
    for (const u of Object.keys(st.teams)) {
      const raw = (st.answers || {})[u];
      if (!raw || procd[u] === raw) continue; procd[u] = raw;
      const a = parse(raw); if (!a || a.r !== st.r) continue;
      run(handle(st, u, a)); return;
    }
    if (st.phase === 'bet') { if (now() >= st.phaseEnds) run(writeRoom(roomCode, G({ phase: 'play', itemStart: now(), phaseEnds: now() + PLAY[st.type] }))); return; }
    if (st.phase === 'reveal') { if (now() >= st.phaseEnds) run(nextStep(st)); return; }
    if (st.phase === 'play') {
      if (st.type === 'quick') {
        const humans = live().map(p => p.uid), all = humans.every(u => (st.qa || {})[u]);
        if (all || now() >= st.phaseEnds) run(scoreQuestion(st));
      } else if (now() >= st.phaseEnds) run(fail(st, 'time', {}));
    }
  }

  // ---------- الواجهة ----------
  const left = (st) => Math.max(0, Math.ceil(((st.phaseEnds || 0) - now()) / 1000));
  function clueCount(st) { return Math.min((st.item.c || []).length, 1 + Math.floor((now() - st.itemStart) / CLUE_MS)); }
  function scoreBar(st) { const s = st.score || {}; return `<div class="sg-score"><span class="sg-t r ${st.team === 'r' && st.type !== 'quick' ? 'act' : ''}">${TN.r} <b>${s.r || 0}</b></span><span class="sg-t b ${st.team === 'b' && st.type !== 'quick' ? 'act' : ''}">${TN.b} <b>${s.b || 0}</b></span></div>`; }
  function sendRaw(kind, text) { seq++; const st = state; return initFirebase().then(async ({ rtdb }) => { const { ref, set } = await import(DB); return set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${st.r}:${seq}:${kind}:${text}`); }); }

  function updateLive() {
    if (!rootEl || !state || !kit) return;
    const st = state, tm = rootEl.querySelector('#sg-timer'); if (tm && st.phase !== 'final') tm.textContent = `⏱ ${left(st)}`;
    const cl = rootEl.querySelector('#sg-clues');
    if (cl && st.item && st.item.c) { const n = clueCount(st); const h = st.item.c.slice(0, n).map((c, i) => `<div class="sg-clue">💡 ${i + 1}. ${esc(c)}</div>`).join(''); if (cl.dataset.n !== String(n)) { cl.dataset.n = String(n); cl.innerHTML = h; } }
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state, me = myUid, myTeam = st.teams[me] || null;
    if (st.phase === 'final') {
      if (c.dataset.sig === `f:${st.gid}`) return; c.dataset.sig = `f:${st.gid}`;
      const gp = st.gp || {}, sc = st.score || {};
      const rows = (st.ranking || []).map((u, i) => `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === me ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${st.teams[u] === 'r' ? '🔴' : '🔵'} ${nameOf(u)}</span><span class="small">${gp[u] || 0}${st.bonus && st.bonus[u] ? ` <strong style="color:var(--success)">+${st.bonus[u]}</strong>` : ''}</span></div>`).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت الفقرات</h2>${scoreBar({ ...st, team: null })}<p style="font-size:18px;margin:8px 0 0">${st.winTeam ? `الفايز: <strong>${TN[st.winTeam]}</strong> 🏆` : '🤝 تعادل'}</p></div><div class="card mt-md">${rows}</div>`;
      return;
    }
    const qkey = `${st.r}:${st.phase}:${st.qi || 0}:${(st.res && 'x') || ''}`;
    if (c.dataset.sig !== `p:${st.gid}:${qkey}`) {
      c.dataset.sig = `p:${st.gid}:${qkey}`;
      const [ico, nm] = T[st.type]; const active = st.type !== 'quick' && myTeam === st.team, isPerf = me === st.performer;
      let body = '';
      if (st.phase === 'bet') {
        body = active ? `<p>🎲 فريقك عليه الدور! تضاعف الرهان؟</p><p class="small muted">لو نجحتوا النقط ×٢، ولو فشلتوا بتخسروا ١٠.</p><div class="row" style="gap:8px;justify-content:center"><button class="btn btn-secondary" id="sg-b1">عادي</button><button class="btn btn-primary" id="sg-b2">🎲 ضاعف ×٢</button></div>` : `<p class="muted">${TN[st.team]} بيقرر الرهان...</p>`;
      } else if (st.phase === 'play' && st.type === 'quick') {
        const done = (st.qa || {})[me];
        body = `<div style="font-size:19px;font-weight:800;margin:6px 0">${esc(st.q.text)}</div><div class="sg-opts">${st.q.options.map((o, i) => `<button class="btn btn-secondary sg-o" data-i="${i}" ${done ? 'disabled' : ''}>${esc(o)}</button>`).join('')}</div><div class="muted small" id="sg-qn" style="margin-top:6px">سؤال ${(st.qi || 0) + 1} / ${QN}</div>`;
      } else if (st.phase === 'play') {
        const guess = active && !isPerf ? `<div class="row" style="gap:6px;margin-top:8px"><input id="sg-in" class="input" maxlength="40" placeholder="اكتب تخمينك" autocomplete="off" style="flex:1"><button class="btn btn-primary" id="sg-go">تخمين</button></div>` : '';
        if (st.type === 'describe') body = isPerf ? `<div class="small muted">الكلمة (وصّفها من غير ما تقولها!)</div><div class="sg-big">${esc(st.item.word)}</div><div class="row" style="gap:6px"><input id="sg-hin" class="input" maxlength="70" placeholder="اكتب تلميح" autocomplete="off" style="flex:1"><button class="btn btn-primary" id="sg-hgo">إرسال</button></div><div id="sg-hints" class="sg-list"></div><div id="sg-gl" class="sg-list"></div>` : `<div class="small muted">${nameOf(st.performer)} بيوصّف كلمة:</div><div id="sg-hints" class="sg-list"></div><div id="sg-gl" class="sg-list"></div>${guess}`;
        else if (st.type === 'reverse') body = `<div class="small muted">الكلمة دي معكوسة، اقراها صح:</div><div class="sg-big">${esc(st.item.shown)}</div><div id="sg-gl" class="sg-list"></div>${guess}`;
        else body = `<div class="small muted">${st.type === 'movie' ? 'خمّن اسم الفيلم أو المسلسل' : 'خمّن اسم المطرب'} (كل تلميح بيقلّل النقط):</div><div id="sg-clues" class="sg-list"></div><div id="sg-gl" class="sg-list"></div>${guess}`;
        if (!active && st.type !== 'quick') body += '<p class="muted small" style="margin-top:8px">👀 دور الفريق التاني</p>';
      } else if (st.phase === 'reveal') {
        const r = st.res || {};
        if (r.quick) body = `<p>✅ الإجابة: <strong>${esc(r.correct)}</strong></p>${(r.winners || []).map(w => `<div class="small">${nameOf(w.u)} +${w.p}</div>`).join('') || '<div class="small muted">محدش جاوب صح</div>'}`;
        else { const ans = st.type === 'describe' || st.type === 'reverse' ? st.item.word : st.item.show; body = r.ok ? `<p class="success">🎉 ${nameOf(r.uid)} جاوب صح! +${r.pts}</p><p>الإجابة: <strong>${esc(ans)}</strong></p>` : `<p style="color:var(--danger,#ef4444)">${r.why === 'red' ? '🟥 كارت أحمر!' : '⏰ الوقت خلص'}${r.pen ? ` (-${r.pen})` : ''}</p><p>الإجابة: <strong>${esc(ans)}</strong></p>`; }
      }
      c.innerHTML = `<div class="card center"><div class="row justify-between small muted"><span>فقرة ${st.r + 1} / ${N}</span><span id="sg-timer" style="font-size:18px;font-weight:700"></span></div>${scoreBar(st)}<h3 style="margin:8px 0">${ico} ${nm}${st.mult === 2 ? ' <span class="sg-x2">×٢</span>' : ''}</h3>${body}</div>`;
      const q = (s) => c.querySelector(s);
      q('#sg-b1') && q('#sg-b1').addEventListener('click', () => sendRaw('b', '1'));
      q('#sg-b2') && q('#sg-b2').addEventListener('click', () => sendRaw('b', '2'));
      c.querySelectorAll('.sg-o').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.sg-o').forEach(x => { x.disabled = true; }); b.classList.add('on'); sendRaw('o', b.dataset.i); }));
      const wire = (inp, btn, kind) => { if (!inp) return; const go = () => { const t = inp.value.trim(); if (!t) return; inp.value = ''; sendRaw(kind, t); }; btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); };
      wire(q('#sg-in'), q('#sg-go'), 'g'); wire(q('#sg-hin'), q('#sg-hgo'), 'h');
    }
    // أجزاء بتتحدّث من غير ما نكسر خانة الكتابة
    const hs = c.querySelector('#sg-hints'); if (hs) hs.innerHTML = (st.hints || []).map(h => `<div class="sg-clue ${h.sys ? 'sys' : ''}">${h.sys ? '' : '💬 '}${esc(h.t)}</div>`).join('') || '<div class="muted small">لسه مفيش تلميحات...</div>';
    const gl = c.querySelector('#sg-gl'); if (gl) gl.innerHTML = (st.gl || []).map(g => `<div class="small muted">${nameOf(g.u)}: ${esc(g.t)} ❌</div>`).join('');
    const sb = c.querySelector('.sg-score'); if (sb) sb.outerHTML = scoreBar(st);
    updateLive();
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => {});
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
