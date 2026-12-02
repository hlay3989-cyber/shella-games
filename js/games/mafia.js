// "مافيا" 🕵️‍♂️ (بالصوت): المافيا بيقتلوا واحد كل ليلة، والدكتور بينقذ واحد، والمخبر بيكشف واحد، والأهالي بيصوّتوا بالنهار على اللي يتعدم.
// ٥-٧ لاعبين = ١ مافيا، ٨ وأكتر = ٢ مافيا. الأدوار في مسار secrets (كل واحد بيشوف دوره بس، والمافيا يعرفوا بعض).
// الحد الأقصى ٤ ليالي، لو لسه ماحدش كسب = تعادل. الفايزين +٤٠ (+١٠ لو لسه عايش).
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom } from './kit.js';
import { rootWrite, dbSet, watchSecret, G, finalHtml, fillRank, scoreUpdates, timerText } from './party.js';

const ROLE_MS = 10000, NIGHT_MS = 22000, DAWN_MS = 7000, DAY_MS = 40000, VOTE_MS = 20000, LYNCH_MS = 7000, FINAL_MS = 10000, MAXC = 4, WIN_PTS = 40, ALIVE_PTS = 10;
const RN = { M: '🔪 مافيا', D: '💉 دكتور', T: '🔍 مخبر', V: '🙂 مواطن' };

export function createMafia(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, unsubSec = null, ticker = null, state = null, rootEl = null, onEndRef = null, busy = false, doneKey = '', endedGid = null, mySec = null, mem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, c) => { const p = String(raw || '').split('|'); return Number(p[0]) === c ? p.slice(1).join('|') : null; };
  const aliveIds = (st) => kit.participants().map(p => p.uid).filter(u => !(st.dead || {})[u]);
  const roleOf = (u) => (mem.roles || {})[u];
  const secStr = (u) => JSON.stringify({ r: mem.roles[u], m: mem.roles[u] === 'M' ? Object.keys(mem.roles).filter(x => mem.roles[x] === 'M') : undefined, inv: mem.inv[u] || undefined });
  const allSecrets = () => { const s = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) s[p.uid] = null; }); Object.keys(mem.roles).forEach(u => { s[u] = secStr(u); }); return s; };
  const winner = (st) => { const al = aliveIds(st), m = al.filter(u => roleOf(u) === 'M').length, o = al.length - m; return m === 0 ? 'town' : m >= o ? 'mafia' : null; };

  async function startIfNeeded(stateRef, get) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(kit.participants().map(p => p.uid)), n = ids.length, nm = n >= 8 ? 2 : 1, roles = {};
    ids.forEach((u, i) => { roles[u] = i < nm ? 'M' : i === nm ? 'D' : i === nm + 1 ? 'T' : 'V'; });
    mem = { roles, inv: {} };
    await rootWrite(roomCode, G({ gid: Date.now(), phase: 'role', cycle: 1, dead: {}, rev: {}, endsAt: now() + ROLE_MS }), allSecrets());
  }
  const resetNight = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/dawn': null, 'gameState/lynch': null };

  async function toNight(st) { const k = `n:${st.gid}:${st.cycle}`; if (doneKey === k) return; doneKey = k; await writeRoom(roomCode, G({ phase: 'night', endsAt: now() + NIGHT_MS })); }
  async function toDawn(st) {
    const k = `d:${st.gid}:${st.cycle}`; if (doneKey === k) return; doneKey = k;
    if (!mem.roles) { await finalize(st, null); return; }
    const al = aliveIds(st), act = (role) => al.filter(u => roleOf(u) === role);
    const pick = (u) => { const t = tok((st.answers || {})[u], st.cycle); return t && al.includes(t) ? t : null; };
    const cnt = {}; act('M').forEach(u => { const t = pick(u); if (t && roleOf(t) !== 'M') cnt[t] = (cnt[t] || 0) + 1; });
    let mx = 0; Object.values(cnt).forEach(n => { mx = Math.max(mx, n); });
    const top = Object.keys(cnt).filter(u => cnt[u] === mx); let victim = top.length ? shuffle(top)[0] : null;
    const doc = act('D')[0], save = doc ? pick(doc) : null; let saved = false;
    if (victim && save === victim) { saved = true; victim = null; }
    const det = act('T')[0]; if (det) { const t = pick(det); if (t) { mem.inv[det] = (mem.inv[det] || []).concat([{ c: st.cycle, u: t, m: roleOf(t) === 'M' }]); } }
    const dead = { ...(st.dead || {}) }, rev = { ...(st.rev || {}) }; if (victim) { dead[victim] = true; rev[victim] = roleOf(victim); }
    const st2 = { ...st, dead }, w = winner(st2);
    await rootWrite(roomCode, G({ phase: 'dawn', dawn: { victim: victim || null, saved }, dead, rev, endsAt: now() + DAWN_MS, win: w }), allSecrets());
  }
  async function toDay(st) { const k = `y:${st.gid}:${st.cycle}`; if (doneKey === k) return; doneKey = k; if (st.win) { await finalize(st, st.win); return; } await writeRoom(roomCode, G({ phase: 'day', endsAt: now() + DAY_MS })); }
  async function toVote(st) { const k = `v:${st.gid}:${st.cycle}`; if (doneKey === k) return; doneKey = k; await writeRoom(roomCode, G({ phase: 'vote', votes: null, endsAt: now() + VOTE_MS })); }
  async function toLynch(st) {
    const k = `l:${st.gid}:${st.cycle}`; if (doneKey === k) return; doneKey = k;
    const al = aliveIds(st), cnt = {};
    al.forEach(u => { const t = tok((st.votes || {})[u], st.cycle); if (t && t !== '-' && al.includes(t) && t !== u) cnt[t] = (cnt[t] || 0) + 1; });
    let mx = 0; Object.values(cnt).forEach(n => { mx = Math.max(mx, n); }); const top = Object.keys(cnt).filter(u => cnt[u] === mx);
    const out = top.length === 1 ? top[0] : null, dead = { ...(st.dead || {}) }, rev = { ...(st.rev || {}) };
    if (out) { dead[out] = true; rev[out] = roleOf(out); }
    const w = winner({ ...st, dead }) || (st.cycle >= MAXC ? 'draw' : null);
    await writeRoom(roomCode, G({ phase: 'lynch', lynch: { out: out || null, tally: cnt }, dead, rev, endsAt: now() + LYNCH_MS, win: w }));
  }
  async function afterLynch(st) {
    const k = `x:${st.gid}:${st.cycle}`; if (doneKey === k) return; doneKey = k;
    if (st.win) { await finalize(st, st.win); return; }
    await writeRoom(roomCode, { ...resetNight, ...G({ phase: 'night', cycle: st.cycle + 1, endsAt: now() + NIGHT_MS, win: null }) });
  }
  async function finalize(st, w) {
    const add = {};
    if (w && mem.roles) Object.keys(mem.roles).forEach(u => { if (!kit.live[u]) return; const team = mem.roles[u] === 'M' ? 'mafia' : 'town'; if (w === 'draw') { if (!(st.dead || {})[u]) add[u] = 10; } else if (team === w) add[u] = WIN_PTS + ((st.dead || {})[u] ? 0 : ALIVE_PTS); });
    const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0), ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; });
    await rootWrite(roomCode, { ...G({ phase: 'final', winner: w || 'none', ranking, bonus: null, roles: mem.roles || null, add, finalEnds: now() + FINAL_MS }) }, sec, scoreUpdates(kit, add));
  }
  function tick() {
    updateTimer(); if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const al = aliveIds(st);
    if (st.phase === 'role') { if (t >= st.endsAt) run(toNight); }
    else if (st.phase === 'night') {
      const need = al.filter(u => ['M', 'D', 'T'].includes(roleOf(u)));
      if (t >= st.endsAt || (need.length && need.every(u => tok((st.answers || {})[u], st.cycle) !== null))) run(toDawn);
    }
    else if (st.phase === 'dawn') { if (t >= st.endsAt) run(toDay); }
    else if (st.phase === 'day') { if (t >= st.endsAt) run(toVote); }
    else if (st.phase === 'vote') { if (t >= st.endsAt || al.every(u => tok((st.votes || {})[u], st.cycle) !== null)) run(toLynch); }
    else if (st.phase === 'lynch') { if (t >= st.endsAt) run(afterLynch); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() { const el = rootEl && rootEl.querySelector('#mf-timer'); if (!el || !state) return; const r = timerText(state.endsAt, false, now); el.textContent = `⏱ ${r.l}`; el.style.color = r.l <= 5 ? 'var(--danger,#ef4444)' : ''; }

  const pickList = (st, ids, cls, mine, extra) => `<div class="stack">${ids.map(u => `<button class="btn btn-secondary btn-block ${cls}" data-u="${u}" ${mine ? 'disabled' : ''} style="${mine === u ? 'background:var(--primary);color:#fff;' : ''}">${nameOf(u)}</button>`).join('')}${extra || ''}</div>`;

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, dead = (st.dead || {})[myUid], my = mySec && mySec.r, al = aliveIds(st);
    const head = `<div class="row justify-between small muted"><span>الليلة ${st.cycle} من ${MAXC}</span><span id="mf-timer"></span></div>`;
    const roleLine = my ? `<p class="small muted">دورك: <strong>${RN[my]}</strong>${dead ? ' (إنت مت 👻 — اتفرج)' : ''}</p>${my === 'M' && mySec.m ? `<p class="small muted">زمايلك: ${mySec.m.filter(u => u !== myUid).map(nameOf).join('، ') || 'محدش'}</p>` : ''}` : '';
    const invLine = my === 'T' && mySec.inv && mySec.inv.length ? `<div class="small" style="margin-top:6px;">${mySec.inv.map(i => `🔍 ${nameOf(i.u)}: ${i.m ? '<strong style="color:var(--danger,#ef4444);">مافيا!</strong>' : 'مواطن'}`).join(' • ')}</div>` : '';
    const deadList = Object.keys(st.rev || {}).length ? `<div class="small muted mt-sm">💀 ${Object.entries(st.rev).map(([u, r]) => `${nameOf(u)} (${RN[r]})`).join(' • ')}</div>` : '';
    if (st.phase === 'role') {
      const sig = `ro:${st.gid}:${my || ''}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:20px;margin:10px 0;">الأدوار اتوزعت 🎭</h2><div style="font-size:28px;font-weight:700;margin:10px 0;">${my ? RN[my] : '...'}</div>${roleLine}<p class="small muted">${my === 'M' ? 'اقتلوا حد كل ليلة من غير ما حد يعرفكم.' : my === 'D' ? 'كل ليلة اختار حد تنقذه.' : my === 'T' ? 'كل ليلة اكشف حد: مافيا ولا لأ.' : 'اكتشفوا المافيا بالنقاش والتصويت.'}</p></div>`; updateTimer(); return;
    }
    if (st.phase === 'night') {
      const mine = tok((st.answers || {})[myUid], st.cycle), sig = `n:${st.gid}:${st.cycle}:${my}:${dead}:${mine || ''}:${(mySec && mySec.inv ? mySec.inv.length : 0)}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      let body = '<p class="muted">الليل... الكل نايم 😴 استنى للصبح.</p>';
      if (!dead && my === 'M') body = `<p>اختار الضحية 🔪 (اتفقوا بالصوت)</p>${pickList(st, al.filter(u => !(mySec.m || []).includes(u)), 'mf-a', mine)}`;
      if (!dead && my === 'D') body = `<p>مين تنقذه الليلة؟ 💉</p>${pickList(st, al, 'mf-a', mine)}`;
      if (!dead && my === 'T') body = `<p>مين تكشفه الليلة؟ 🔍</p>${pickList(st, al.filter(u => u !== myUid), 'mf-a', mine)}${invLine}`;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">🌙 الليل</h2>${roleLine}${body}${deadList}</div>`; updateTimer();
      if (!mine) c.querySelectorAll('.mf-a').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.mf-a').forEach(x => { x.disabled = true; }); dbSet(roomCode, `answers/${myUid}`, `${st.cycle}|${b.dataset.u}`); }));
      return;
    }
    if (st.phase === 'dawn') {
      const sig = `d:${st.gid}:${st.cycle}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig; const d = st.dawn || {};
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">☀️ الصبح</h2>${d.victim ? `<p style="font-size:18px;">💀 ${nameOf(d.victim)} اتقتل! كان ${RN[(st.rev || {})[d.victim]] || ''}</p>` : d.saved ? '<p style="font-size:18px;">💉 الدكتور أنقذ ضحية الليلة! محدش مات.</p>' : '<p style="font-size:18px;">الليلة عدت بسلام 😮‍💨</p>'}${roleLine}${deadList}</div>`; updateTimer(); return;
    }
    if (st.phase === 'day') {
      const sig = `y:${st.gid}:${st.cycle}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">🗣️ النقاش</h2><p>اتكلموا وشكّوا في بعض! مين المافيا؟</p>${roleLine}${invLine}<div class="small mt-sm">لسه عايشين: ${al.map(nameOf).join('، ')}</div>${deadList}</div>`; updateTimer(); return;
    }
    if (st.phase === 'vote') {
      const mine = tok((st.votes || {})[myUid], st.cycle), sig = `v:${st.gid}:${st.cycle}:${mine || ''}:${dead}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">🗳️ التصويت</h2>${dead ? '<p class="muted">إنت ميت — اتفرج 👻</p>' : `<p>مين تعدمه؟</p>${pickList(st, al.filter(u => u !== myUid), 'mf-v', mine, `<button class="btn btn-secondary btn-block mf-v" data-u="-" ${mine ? 'disabled' : ''}>⏭️ محدش</button>`)}`}</div>`; updateTimer();
      if (!mine && !dead) c.querySelectorAll('.mf-v').forEach(b => b.addEventListener('click', () => { c.querySelectorAll('.mf-v').forEach(x => { x.disabled = true; }); dbSet(roomCode, `votes/${myUid}`, `${st.cycle}|${b.dataset.u}`); }));
      return;
    }
    if (st.phase === 'lynch') {
      const sig = `l:${st.gid}:${st.cycle}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig; const l = st.lynch || {};
      c.innerHTML = `<div class="card center">${head}<h2 class="page-title" style="font-size:19px;margin:10px 0;">⚖️ النتيجة</h2>${l.out ? `<p style="font-size:18px;">اتعدم ${nameOf(l.out)}! كان ${RN[(st.rev || {})[l.out]]}</p>` : '<p style="font-size:18px;">تعادل في الأصوات — محدش اتعدم 🤷</p>'}${deadList}</div>`; updateTimer(); return;
    }
    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig !== sig) { c.dataset.sig = sig; const w = st.winner, roles = st.roles || {};
        c.innerHTML = finalHtml(kit, st, myUid, 'mf-rank', 'خلصت اللعبة', `<p style="font-size:18px;">${w === 'town' ? '🙂 الأهالي كسبوا!' : w === 'mafia' ? '🔪 المافيا كسبت!' : w === 'draw' ? '🤝 تعادل' : 'اللعبة اتقفلت'}</p><p class="small muted">${Object.entries(roles).map(([u, r]) => `${nameOf(u)}: ${RN[r]}`).join(' • ')}</p>`); }
      fillRank(rootEl, 'mf-rank', kit, myUid);
    }
  }
  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => fillRank(rootEl, 'mf-rank', kit, myUid));
      const { rtdb } = await initFirebase(); const { ref, onValue, get } = await import(DB); const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      unsubSec = await watchSecret(roomCode, myUid, (v) => { try { mySec = v ? JSON.parse(v) : null; } catch (e) { mySec = null; } const c = content(); if (state && c) { c.dataset.sig = ''; render(); } });
      if (kit.amHost()) await startIfNeeded(stateRef, get);
      unsub = onValue(stateRef, (s) => { const st = s.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); if (unsubSec) unsubSec(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
