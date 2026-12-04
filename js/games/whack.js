// "ضرب الخلد": خُلد بيطلع من الحفر لثواني قليلة، اضرب بسرعة! 🐹 = +١، ⭐ ذهبي = +٢، 💣 قنبلة = −٢ (متضربهاش!).
// القائد هو اللي بيطلّع الخلد ويحسم مين ضربه الأول. اللاعب بيكتب ضربته بس في gameState/answers/{uid}/{id}.
// الجولة ٦٠ ثانية. آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل.
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS } from './kit.js';

const ROUND_MS = 60000, FINAL_MS = 9000, MAX_ALIVE = 3, FAIR_MS = 120, ROOM_X = 2, GRACE_MS = 900, TOL_MS = 200;   // GRACE: القائد بيستنى ضربات لسه في الطريق بعد ما الخلد يختفي (تأخير النت)
const KINDS = { n: { e: '🐹', v: 1 }, g: { e: '⭐', v: 2 }, b: { e: '💣', v: -2 } };
const validState = (st) => !!(st && st.gid && st.phase && st.endsAt);

export function createWhack(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let acc = { gid: null, pts: {}, hits: {}, played: {} }, busy = false, endedGid = null, seq = 0, nextSpawn = 0, seenAt = {}, botPlan = {}, seenGid = null, tapped = new Set();
  let myTaps = 0, myTapsGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    await set(stateRef, { gid: Date.now(), phase: 'play', startedAt: now(), endsAt: now() + ROUND_MS + 3000, begin: now() + 3000, moles: null, pts: {}, last: null, answers: null });
  }

  async function finish(st) {
    const pts = (acc.gid === st.gid ? acc.pts : st.pts) || {}, hits = (acc.gid === st.gid ? acc.hits : st.hits) || {};
    // الترتيب بالنقط، ومين ما ضربش ولا حاجة (صفر أو أقل) مالوش مركز ولا مكافأة
    const all = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid);
    all.sort((a, b) => ((pts[b] || 0) - (pts[a] || 0)) || ((hits[b] || 0) - (hits[a] || 0)));
    const up = {}, bonus = {};
    const winners = all.filter(u => (pts[u] || 0) > 0);
    all.forEach((u) => {
      let add = Math.max(0, pts[u] || 0) * ROOM_X;
      const i = winners.indexOf(u);
      if (i >= 0 && i < 3 && all.length >= 2) { bonus[u] = END_BONUS[i]; add += END_BONUS[i]; }
      if (kit.live[u] && !kit.live[u].isBot) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + add;
    });
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/pts': pts, 'gameState/hits': hits, 'gameState/played': (acc.gid === st.gid ? acc.played : st.played) || null, 'gameState/ranking': all, 'gameState/winners': winners, 'gameState/bonus': Object.keys(bonus).length ? bonus : null, 'gameState/finalEnds': now() + FINAL_MS, 'gameState/moles': null, 'gameState/answers': null });
    await writeRoom(roomCode, up);
  }

  function spawn(st, t) {
    const moles = st.moles || {}, used = new Set(Object.values(moles).map(m => m.h));
    const free = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(h => !used.has(h));
    if (!free.length) return null;
    const el = Math.max(0, (t - st.begin) / 1000);
    const r = Math.random();
    const k = r < 0.14 ? 'b' : r < 0.24 ? 'g' : 'n';
    const life = Math.max(700, 1400 - el * 10) * (k === 'g' ? 0.8 : 1);
    const id = `${st.gid % 100000}_${++seq}`;
    return { id, m: { h: shuffle(free)[0], k, born: t, dies: t + life } };
  }

  async function hostTick(st) {
    const t = now();
    if (t >= st.endsAt) return finish(st);
    if (t < st.begin) return;
    if (acc.gid !== st.gid) acc = { gid: st.gid, pts: { ...(st.pts || {}) }, hits: { ...(st.hits || {}) }, played: { ...(st.played || {}) } };   // المجموع بيتحسب عند القائد نفسه، فمفيش نقطة بتضيع من حالة قديمة
    const moles = { ...(st.moles || {}) }, pts = acc.pts, hits = acc.hits, up = {};
    let changed = false, last = null;
    const ans = st.answers || {};
    // الضربات
    for (const id of Object.keys(moles)) {
      const m = moles[id];
      const claims = [];
      for (const [u, v] of Object.entries(ans)) { const tp = parseTaps(v); if (tp[id] && kit.live[u] && tp[id] <= m.dies + TOL_MS) claims.push({ u, t: tp[id] }); }
      if (claims.length) { if (!seenAt[id]) seenAt[id] = t; }
      // الكمبيوتر
      Object.values(kit.live).filter(p => p && p.isBot).forEach((b) => {
        const key = id + b.uid;
        if (!botPlan[key]) botPlan[key] = { at: m.born + 450 + Math.random() * 750, will: m.k === 'b' ? Math.random() < 0.04 : Math.random() < 0.5 };
        const bp = botPlan[key];
        if (bp.will && t >= bp.at && bp.at <= m.dies) claims.push({ u: b.uid, t: bp.at });
      });
      if (!claims.length) continue;
      const humanWait = claims.every(c => !(kit.live[c.u] || {}).isBot) && t - (seenAt[id] || t) < FAIR_MS;
      if (humanWait) continue;
      claims.forEach((c) => { if (!(kit.live[c.u] || {}).isBot) acc.played[c.u] = 1; });
      claims.sort((a, b) => a.t - b.t);
      const w = claims[0];
      pts[w.u] = (pts[w.u] || 0) + KINDS[m.k].v;
      if (m.k !== 'b') hits[w.u] = (hits[w.u] || 0) + 1;
      last = { uid: w.u, k: m.k, h: m.h, n: Date.now() };
      delete moles[id]; changed = true; acc.played[w.u] = 1;
    }
    // اللي مات
    for (const id of Object.keys(moles)) if (t > moles[id].dies + GRACE_MS) { delete moles[id]; changed = true; }
    // طلّع جديد
    if (t >= nextSpawn && Object.values(moles).filter(x => t <= x.dies).length < MAX_ALIVE) {
      const s = spawn({ ...st, moles }, t);
      if (s) { moles[s.id] = s.m; changed = true; }
      const el = (t - st.begin) / 1000;
      nextSpawn = t + Math.max(380, 850 - el * 8) * (0.8 + Math.random() * 0.5);
    }
    if (!changed) return;
    Object.assign(up, { 'gameState/moles': Object.keys(moles).length ? moles : null, 'gameState/pts': pts, 'gameState/hits': hits, 'gameState/played': acc.played });
    if (last) up['gameState/last'] = last;
    await writeRoom(roomCode, up);
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.gid !== seenGid) { seenGid = st.gid; seenAt = {}; botPlan = {}; nextSpawn = 0; seq = 0; }
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase !== 'play' || busy) return;
    busy = true; hostTick(st).catch(() => {}).finally(() => { busy = false; });
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#wm-timer');
    if (!el || !state || state.phase !== 'play') return;
    const t = now();
    el.textContent = t < state.begin ? `يلا… ${Math.ceil((state.begin - t) / 1000)}` : `⏱ ${Math.ceil(Math.max(0, (state.endsAt - t) / 1000))}`;
    paintHoles();
  }

  function paintHoles() {
    const c = content(); if (!c || !state) return;
    const t = now(), byHole = {};
    Object.entries(state.moles || {}).forEach(([id, m]) => { if (t < m.dies + 150) byHole[m.h] = { id, ...m }; });
    c.querySelectorAll('.wm-hole').forEach((b) => {
      const h = Number(b.dataset.h), m = byHole[h], sp = b.querySelector('.wm-m');
      if (m && !tapped.has(m.id)) { b.dataset.id = m.id; sp.textContent = KINDS[m.k].e; b.classList.add('up'); b.classList.toggle('bomb', m.k === 'b'); b.classList.toggle('gold', m.k === 'g'); }
      else { b.dataset.id = ''; b.classList.remove('up', 'bomb', 'gold'); }
    });
  }

  function scoreboard() {
    const pts = (state && state.pts) || {};
    const ids = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    return ids.map(u => `<div class="row justify-between" style="padding:3px 8px;${u === myUid ? 'background:var(--bg-elevated);border-radius:8px;' : ''}"><span>${nameOf(u)}</span><b>${pts[u] || 0}</b></div>`).join('');
  }

  // الضربات بتتبعت كنص واحد في answers/{uid}: "id:وقت;id:وقت" (قواعد Firebase بتقبل نص أو رقم بس، وأقصاه 100 حرف)
  let myTaps2 = {};
  const parseTaps = (v) => { const o = {}; if (typeof v !== 'string') return o; v.split(';').forEach((x) => { const i = x.lastIndexOf(':'); if (i > 0) { const t = Number(x.slice(i + 1)); if (t) o[x.slice(0, i)] = t; } }); return o; };
  function tap(b) {
    const id = b.dataset.id; if (!id || tapped.has(id) || !state || state.phase !== 'play') return;
    tapped.add(id); myTaps++; b.classList.remove('up'); b.classList.add('hit');
    setTimeout(() => b.classList.remove('hit'), 250);
    try { navigator.vibrate && navigator.vibrate(20); } catch (e) { /* ممكن مفيش اهتزاز */ }
    const alive = (state && state.moles) || {};
    Object.keys(myTaps2).forEach((k) => { if (!alive[k]) delete myTaps2[k]; });   // نشيل الضربات القديمة
    myTaps2[id] = now();
    const keep = Object.entries(myTaps2).sort((a, c) => c[1] - a[1]).slice(0, 4); myTaps2 = Object.fromEntries(keep);
    writeRoom(roomCode, { [`gameState/answers/${myUid}`]: keep.map(([i, t]) => i + ':' + t).join(';') }).catch(() => {});
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state;
    if (st.phase === 'final') {
      if (c.dataset.sig === `f:${st.gid}`) return; c.dataset.sig = `f:${st.gid}`;
      const pts = st.pts || {};
      const win = new Set(st.winners || []);
      const rows = (st.ranking || []).map((u, i) => { const w = win.has(u); return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}${w ? '' : 'opacity:.6;'}"><span>${w ? (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.') : '—'} ${nameOf(u)}</span><span class="small">${w ? `${pts[u] || 0} نقطة` : ((st.played || {})[u] || pts[u] ? `${pts[u] || 0} نقطة` : 'ما لعبش')} ${st.bonus && st.bonus[u] ? `<strong style="color:var(--success)">+${st.bonus[u]}</strong>` : ''}</span></div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت الجولة</h2><p>${(st.winners || [])[0] ? `الفايز: <strong>${nameOf(st.winners[0])}</strong> 🏆` : 'مفيش حد سجّل نقط'}</p></div><div class="card mt-md">${rows}</div><div class="card mt-md small muted center">ضغطاتك على الخلد: ${myTaps} · اللي اتحسب لك: ${(st.hits || {})[myUid] || 0}${(st.pts || {})[myUid] != null ? ' · نقطك: ' + (st.pts[myUid] || 0) : ''}</div>`;
      return;
    }
    if (c.dataset.sig !== `g:${st.gid}`) {
      c.dataset.sig = `g:${st.gid}`; tapped = new Set(); myTaps = 0; myTaps2 = {};
      c.innerHTML = `<div class="card center"><div class="row justify-between small muted"><span>🐹 +1 &nbsp; ⭐ +2 &nbsp; 💣 −2</span><span id="wm-timer" style="font-size:18px;font-weight:700;"></span></div>
        <div class="wm-grid">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(h => `<button type="button" class="wm-hole" data-h="${h}" data-id=""><span class="wm-m"></span></button>`).join('')}</div>
        <div class="small muted" style="margin-top:6px">اضرب الخلد بسرعة! 💣 متضربهاش</div></div>
        <div class="card mt-md"><div id="wm-sb"></div></div>`;
      c.querySelectorAll('.wm-hole').forEach(b => b.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(b); }));
    }
    const sb = c.querySelector('#wm-sb'); if (sb) sb.innerHTML = scoreboard();
    paintHoles(); updateTimer();
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => { render(); });
      const { rtdb } = await initFirebase();
      const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => {
        const st = snap.val();
        if (!validState(st)) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st; render();
      });
      ticker = setInterval(tick, 80);
    },
    _hostTick: (st) => hostTick(st), _setState: (s) => { state = s; }, _kit: (k) => { kit = k; },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
