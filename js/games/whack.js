// "ضرب الخلد": خُلد بيطلع من الحفر لثواني قليلة، اضرب بسرعة! 🐹 = +١، ⭐ ذهبي = +٣، 💣 قنبلة = −٢ (متضربهاش!).
// كل لاعب بيشوف نفس الخلد، واللي يضغط عليه جهازه بيسجّل له النقطة فوراً على حسابه (مفيش سباق ولا مقارنة وقت بين اللاعبين).
// كل جهاز بيكتب مجموعه في gameState/answers/{uid} كنص "نقط,ضربات"، والقائد بيجمع المجاميع في gameState/pts للكل.
// القائد كمان هو اللي بيطلّع الخلد (وبيلعب بدل الكمبيوتر). الجولة ٦٠ ثانية. آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل.
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS } from './kit.js';

const ROUND_MS = 60000, FINAL_MS = 9000, MAX_ALIVE = 3, ROOM_X = 2;
const KEEP_MS = 1800;     // الخلد بيفضل في الحالة بعد ما يختفي عشان اللي نته بطيء يلحق يشوفه (والعرض نفسه بمدّته الأصلية على كل جهاز)
const FIN_GRACE = 1800;    // القائد بيستنى آخر ضربات لسه في الطريق قبل ما يقفل الجولة
const KINDS = { n: { e: '🐹', v: 1 }, g: { e: '⭐', v: 3 }, b: { e: '💣', v: -2 } };
const validState = (st) => !!(st && st.gid && st.phase && st.endsAt);

export function createWhack(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let acc = { gid: null, pts: {}, hits: {} }, busy = false, endedGid = null, seq = 0, nextSpawn = 0, botPlan = {}, botDone = new Set(), seenGid = null;
  let tapped = new Set(), seenLocal = {}, myPts = 0, myHits = 0, myTaps = 0, mySig = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const css = () => {
    if (document.getElementById('wm-css')) return; const s = document.createElement('style'); s.id = 'wm-css';
    s.textContent = '.wm-fx{position:absolute;left:50%;top:14%;transform:translateX(-50%);font-weight:900;font-size:26px;pointer-events:none;z-index:3;animation:wmFx .75s ease-out forwards;text-shadow:0 2px 6px rgba(0,0,0,.6)}.wm-fx.up{color:#2fbf71}.wm-fx.dn{color:#e5484d}@keyframes wmFx{0%{transform:translate(-50%,10px) scale(.6);opacity:0}25%{opacity:1;transform:translate(-50%,-4px) scale(1.2)}100%{transform:translate(-50%,-30px) scale(1);opacity:0}}.wm-me{font-weight:900;font-size:20px}';
    document.head.appendChild(s);
  };

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    await set(stateRef, { gid: Date.now(), phase: 'play', startedAt: now(), endsAt: now() + ROUND_MS + 3000, begin: now() + 3000, moles: null, pts: {}, hits: {}, last: null, answers: null });
  }

  // مجموع كل لاعب بشري بييجي من جهازه هو "نقط,ضربات"
  const parseScore = (v) => { if (typeof v !== 'string') return null; const [a, b] = v.split(','); const p = Number(a), h = Number(b); return isFinite(p) && isFinite(h) && Math.abs(p) <= 5000 && h >= 0 && h <= 5000 ? { p: Math.round(p), h: Math.round(h) } : null; };
  function collect(st) {   // بيرجّع true لو فيه اختلاف
    let changed = false;
    for (const [u, v] of Object.entries(st.answers || {})) {
      const s = parseScore(v); if (!s || !kit.live[u] || kit.live[u].isBot) continue;
      if (acc.pts[u] !== s.p || acc.hits[u] !== s.h) { acc.pts[u] = s.p; acc.hits[u] = s.h; changed = true; }
    }
    return changed;
  }

  async function finish(st) {
    collect(st);
    const pts = acc.pts, hits = acc.hits;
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
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/pts': pts, 'gameState/hits': hits, 'gameState/ranking': all, 'gameState/winners': winners, 'gameState/bonus': Object.keys(bonus).length ? bonus : null, 'gameState/finalEnds': now() + FINAL_MS, 'gameState/moles': null, 'gameState/answers': null });
    await writeRoom(roomCode, up);
  }

  function spawn(st, t) {
    const moles = st.moles || {}, used = new Set(Object.values(moles).map(m => m.h));
    const free = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(h => !used.has(h));
    if (!free.length) return null;
    const el = Math.max(0, (t - st.begin) / 1000);
    const r = Math.random();
    const k = r < 0.14 ? 'b' : r < 0.24 ? 'g' : 'n';
    const life = Math.max(800, 1500 - el * 10) * (k === 'g' ? 0.8 : 1);
    const id = `${t.toString(36).slice(-4)}${++seq}`;   // فريد حتى لو القائد اتغيّر
    return { id, m: { h: shuffle(free)[0], k, born: t, dies: t + life } };
  }

  async function hostTick(st) {
    const t = now();
    if (acc.gid !== st.gid) acc = { gid: st.gid, pts: { ...(st.pts || {}) }, hits: { ...(st.hits || {}) } };   // المجموع بيتحسب عند القائد نفسه، فمفيش نقطة بتضيع من حالة قديمة
    if (t >= st.endsAt + FIN_GRACE) return finish(st);
    if (t < st.begin) return;
    let changed = collect(st);
    const moles = { ...(st.moles || {}) };
    // الكمبيوتر بيلعب بنفس القواعد: كل خلد ممكن يضربه مرة
    Object.entries(moles).forEach(([id, m]) => {
      Object.values(kit.live).filter(p => p && p.isBot).forEach((b) => {
        const key = id + b.uid;
        if (!botPlan[key]) botPlan[key] = { r: 450 + Math.random() * 800, will: m.k === 'b' ? Math.random() < 0.04 : Math.random() < 0.5 };
        const bp = botPlan[key];
        if (bp.will && !botDone.has(key) && t >= m.born + bp.r && bp.r <= m.dies - m.born) {
          botDone.add(key); acc.pts[b.uid] = (acc.pts[b.uid] || 0) + KINDS[m.k].v; if (m.k !== 'b') acc.hits[b.uid] = (acc.hits[b.uid] || 0) + 1; changed = true;
        }
      });
    });
    // اللي خلص وقته
    for (const id of Object.keys(moles)) if (t > moles[id].dies + KEEP_MS) { delete moles[id]; changed = true; }
    // طلّع جديد (مش في آخر ثانية)
    if (t >= nextSpawn && t < st.endsAt - 800 && Object.values(moles).filter(x => t <= x.dies).length < MAX_ALIVE) {
      const s = spawn({ ...st, moles }, t);
      if (s) { moles[s.id] = s.m; changed = true; }
      const el = (t - st.begin) / 1000;
      nextSpawn = t + Math.max(380, 850 - el * 8) * (0.8 + Math.random() * 0.5);
    }
    if (!changed) return;
    await writeRoom(roomCode, { 'gameState/moles': Object.keys(moles).length ? moles : null, 'gameState/pts': acc.pts, 'gameState/hits': acc.hits });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.gid !== seenGid) { seenGid = st.gid; botPlan = {}; botDone = new Set(); nextSpawn = 0; seq = 0; }
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase !== 'play' || busy) return;
    busy = true; hostTick(st).catch(() => {}).finally(() => { busy = false; });
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#wm-timer');
    if (!el || !state || state.phase !== 'play') return;
    const t = now();
    el.textContent = t < state.begin ? `يلا… ${Math.ceil((state.begin - t) / 1000)}` : t >= state.endsAt ? '⏳ بنجمع النقط…' : `⏱ ${Math.ceil((state.endsAt - t) / 1000)}`;
    paintHoles();
  }

  // وقت ظهور كل خلد على جهازي (ساعة الجهاز نفسه). كل جهاز بيعرض الخلد مدّته الكاملة من لحظة ما يوصله.
  function noteMoles(st) {
    const p = performance.now(), alive = (st && st.moles) || {};
    Object.keys(alive).forEach((id) => { if (seenLocal[id] == null) seenLocal[id] = p; });
    Object.keys(seenLocal).forEach((id) => { if (!alive[id]) delete seenLocal[id]; });
  }
  const visible = (id, m) => seenLocal[id] != null && (performance.now() - seenLocal[id]) < (m.dies - m.born) && !tapped.has(id);

  function paintHoles() {
    const c = content(); if (!c || !state) return;
    noteMoles(state);
    const byHole = {};
    Object.entries(state.moles || {}).forEach(([id, m]) => { if (visible(id, m)) byHole[m.h] = { id, ...m }; });
    c.querySelectorAll('.wm-hole').forEach((b) => {
      const h = Number(b.dataset.h), m = byHole[h], sp = b.querySelector('.wm-m');
      if (m) { b.dataset.id = m.id; sp.textContent = KINDS[m.k].e; b.classList.add('up'); b.classList.toggle('bomb', m.k === 'b'); b.classList.toggle('gold', m.k === 'g'); }
      else { b.dataset.id = ''; b.classList.remove('up', 'bomb', 'gold'); }
    });
  }

  function scoreboard() {
    const pts = { ...((state && state.pts) || {}), [myUid]: myPts };   // نقطي أنا من جهازي فوراً
    const ids = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    return ids.map(u => `<div class="row justify-between" style="padding:3px 8px;${u === myUid ? 'background:var(--bg-elevated);border-radius:8px;' : ''}"><span>${nameOf(u)}</span><b>${pts[u] || 0}</b></div>`).join('');
  }

  function tap(b) {
    const id = b.dataset.id; if (!id || tapped.has(id) || !state || state.phase !== 'play') return;
    const t = now(); if (t < state.begin || t >= state.endsAt) return;
    const m = (state.moles || {})[id]; noteMoles(state); if (!m || !visible(id, m)) return;
    tapped.add(id);                       // كل خلد بيتحسب مرة واحدة بس
    const v = KINDS[m.k].v; myPts += v; myTaps++; if (v > 0) myHits++;
    b.classList.remove('up'); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 250);
    const fx = document.createElement('div'); fx.className = 'wm-fx ' + (v > 0 ? 'up' : 'dn'); fx.textContent = (v > 0 ? '+' : '−') + Math.abs(v); b.appendChild(fx); setTimeout(() => fx.remove(), 800);
    try { navigator.vibrate && navigator.vibrate(v > 0 ? 20 : [40, 30, 40]); } catch (e) { /* ممكن مفيش اهتزاز */ }
    const me = rootEl && rootEl.querySelector('#wm-me'); if (me) me.textContent = `نقطك: ${myPts}`;
    const sb = rootEl && rootEl.querySelector('#wm-sb'); if (sb) sb.innerHTML = scoreboard();
    writeRoom(roomCode, { [`gameState/answers/${myUid}`]: `${myPts},${myHits}` }).catch(() => {});
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state;
    if (st.phase === 'final') {
      if (c.dataset.sig === `f:${st.gid}`) return; c.dataset.sig = `f:${st.gid}`;
      const pts = st.pts || {};
      const win = new Set(st.winners || []);
      const rows = (st.ranking || []).map((u, i) => { const w = win.has(u); return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}${w ? '' : 'opacity:.6;'}"><span>${w ? (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.') : '—'} ${nameOf(u)}</span><span class="small">${pts[u] != null ? pts[u] : 0} نقطة ${st.bonus && st.bonus[u] ? `<strong style="color:var(--success)">+${st.bonus[u]}</strong>` : ''}</span></div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت الجولة</h2><p>${(st.winners || [])[0] ? `الفايز: <strong>${nameOf(st.winners[0])}</strong> 🏆` : 'مفيش حد سجّل نقط'}</p></div><div class="card mt-md">${rows}</div><div class="card mt-md small muted center">ضغطاتك: ${myTaps} · نقطك: ${(pts[myUid] != null ? pts[myUid] : myPts)}</div>`;
      return;
    }
    if (c.dataset.sig !== `g:${st.gid}`) {
      css();
      c.dataset.sig = `g:${st.gid}`; tapped = new Set(); seenLocal = {}; myTaps = 0;
      // لو دخلت/رجعت في نص الجولة، بنكمّل من اللي القائد سجّله لك
      myPts = Number((st.pts || {})[myUid]) || 0; myHits = Number((st.hits || {})[myUid]) || 0;
      c.innerHTML = `<div class="card center"><div class="row justify-between small muted"><span>🐹 +1 &nbsp; ⭐ +3 &nbsp; 💣 −2</span><span id="wm-timer" style="font-size:18px;font-weight:700;"></span></div>
        <div class="wm-me" id="wm-me" style="margin-top:6px">نقطك: ${myPts}</div>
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
        state = st; noteMoles(st); render();   // وقت الظهور بيتسجّل لحظة وصول الحالة
      });
      ticker = setInterval(tick, 80);
    },
    _hostTick: (st) => hostTick(st), _setState: (s) => { state = s; }, _kit: (k) => { kit = k; },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
