// "الجاسوس" (برّا السالفة): بتتفقوا على تصنيف، وبعدين الكل بيعرف "الكلمة السرية" إلا واحد (الجاسوس) مش عارفها.
// بالدور كل واحد بيكتب تلميحة قصيرة عن الكلمة من غير ما يقولها، والجاسوس لازم يمثّل إنه عارف من غير ما حد يشك فيه.
// بعدها الكل بيصوّت مين الجاسوس. لو اتكشف، بيقدر يخمّن الكلمة آخر فرصة.
// النقاط: الجاسوس ماتكشفش = +٤٠ ليه. اتكشف وخمّن الكلمة صح = +٢٥ ليه. اتكشف وغلط = +٢٠ لكل واحد صوّت عليه.
// ملحوظة: الكلمة واسم الجاسوس متخزنين في قاعدة البيانات (مخفيين في الشاشة بس)، فبلاش غش من أدوات المتصفح 😉.
import { initFirebase } from '../firebase-config.js';
import { CATALOG, winnerOfVotes, enOf } from './catalog.js';
import { SPY_EXTRA } from './cats.js';
import { picHtml, hydrate } from '../images.js';
import { normAr } from '../content/banks/words.js';
import { DB, now, esc, shuffle, openKit, writeRoom, rankingHtml } from './kit.js';

const PICK_MS = 14000, HINT_MS = 16000, VOTE_MS = 25000, GUESS_MS = 15000, FINAL_MS = 12000;
const CAT_LIST = [...Object.entries(CATALOG).map(([id, c]) => ({ id, name: c.name, icon: c.icon, words: c.items.map(i => i.ar), pics: true })),
  ...Object.entries(SPY_EXTRA).map(([id, c]) => ({ id, name: c.name, icon: c.icon, words: c.words }))];
const catOf = (id) => CAT_LIST.find(c => c.id === id);

export function createSpy(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    await set(stateRef, { gid: Date.now(), phase: 'pick', cats: CAT_LIST.map(c => c.id), endsAt: now() + PICK_MS });
  }

  async function startHints(st) {
    const key = `p:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const ids = kit.participants().map(p => p.uid);
    const cat = winnerOfVotes(st.votes, st.cats);
    const words = catOf(cat).words, word = words[Math.floor(Math.random() * words.length)];
    const spy = ids[Math.floor(Math.random() * ids.length)];
    const order = shuffle(ids);
    const rounds = order.length <= 5 ? 2 : 1;
    const opts = shuffle([word, ...shuffle(words.filter(w => w !== word)).slice(0, 7)]);
    await writeRoom(roomCode, { 'gameState/phase': 'hint', 'gameState/cat': cat, 'gameState/word': word, 'gameState/spy': spy, 'gameState/order': order, 'gameState/opts': opts,
      'gameState/rounds': rounds, 'gameState/t': 1, 'gameState/votes': null, 'gameState/answers': null, 'gameState/hints': null, 'gameState/endsAt': now() + HINT_MS });
  }

  async function nextHint(st, text) {
    const n = st.order.length, total = n * st.rounds, who = st.order[(st.t - 1) % n];
    const up = { [`gameState/hints/${st.t}`]: { u: who, text }, 'gameState/answers': null };
    if (st.t >= total) { up['gameState/phase'] = 'vote'; up['gameState/endsAt'] = now() + VOTE_MS; up['gameState/votes'] = null; }
    else { up['gameState/t'] = st.t + 1; up['gameState/endsAt'] = now() + HINT_MS; }
    await writeRoom(roomCode, up);
  }

  async function closeVote(st) {
    const key = `v:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const tally = {};
    Object.entries(st.votes || {}).forEach(([v, t]) => { if (kit.live[v] && kit.live[t]) tally[t] = (tally[t] || 0) + 1; });
    const max = Math.max(0, ...Object.values(tally));
    const tops = max ? Object.keys(tally).filter(u => tally[u] === max) : [];
    const caught = tops.length === 1 && tops[0] === st.spy;
    if (caught && kit.live[st.spy]) await writeRoom(roomCode, { 'gameState/phase': 'guess', 'gameState/tally': tally, 'gameState/caught': true, 'gameState/answers': null, 'gameState/endsAt': now() + GUESS_MS });
    else await finish(st, tally, caught, null);
  }

  async function closeGuess(st) {
    const key = `g:${st.gid}`; if (doneKey === key) return; doneKey = key;
    const raw = (st.answers || {})[st.spy];
    const guess = raw && String(raw).startsWith('g:') ? String(raw).slice(2) : null;
    await finish(st, st.tally || {}, true, guess);
  }

  async function finish(st, tally, caught, guess) {
    const add = {}; let outcome;
    const spyHere = !!kit.live[st.spy];
    if (!spyHere) outcome = 'left';
    else if (!caught) { outcome = 'escaped'; add[st.spy] = 40; }
    else if (guess && normAr(guess) === normAr(st.word)) { outcome = 'guessed'; add[st.spy] = 25; }
    else { outcome = 'caught'; Object.entries(st.votes || {}).forEach(([v, t]) => { if (t === st.spy && kit.live[v] && v !== st.spy) add[v] = 20; }); }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/tally': tally, 'gameState/outcome': outcome, 'gameState/guess': guess, 'gameState/gained': add, 'gameState/finalEnds': now() + FINAL_MS });
    await writeRoom(roomCode, up);
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now();
    const run = (p) => { busy = true; p.catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    if (st.phase === 'pick') {
      const need = kit.participants(), v = st.votes || {};
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(startHints(st));
    } else if (st.phase === 'hint') {
      const who = st.order[(st.t - 1) % st.order.length];
      const raw = (st.answers || {})[who];
      if (!kit.live[who]) { run(nextHint(st, '—')); return; }
      if (raw && String(raw).startsWith(`${st.t}:`)) { run(nextHint(st, String(raw).slice(String(st.t).length + 1).slice(0, 30))); return; }
      if (t >= st.endsAt) run(nextHint(st, '(سكت)'));
    } else if (st.phase === 'vote') {
      const need = kit.participants(), v = st.votes || {};
      if (!kit.live[st.spy]) { run(finish(st, {}, false, null)); return; }
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(closeVote(st));
    } else if (st.phase === 'guess') {
      const raw = (st.answers || {})[st.spy];
      if ((raw && String(raw).startsWith('g:')) || t >= st.endsAt) run(closeGuess(st));
    } else if (st.phase === 'final') {
      if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); }
    }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#sp-timer');
    if (!el || !state) return;
    const end = state.phase === 'final' ? state.finalEnds : state.endsAt;
    el.textContent = `⏱ ${Math.max(0, Math.ceil(((end || 0) - now()) / 1000))}`;
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#sp-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#sp-got'); if (g && state && kit) g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).length} من ${kit.participants().length}`;
  }
  const roleBox = (st) => {
    const isSpy = st.spy === myUid, cat = catOf(st.cat);
    return `<div style="padding:12px;border-radius:12px;background:var(--bg-elevated);text-align:center;">
      <div class="small muted">${cat.icon} التصنيف: ${esc(cat.name)}</div>
      ${isSpy ? '<div style="font-size:20px;font-weight:700;margin-top:4px;">🕵️ أنت الجاسوس!<br><span class="small muted">مش عارف الكلمة، مثّل إنك عارف</span></div>' : `<div class="small muted mt-sm">الكلمة السرية</div>${cat.pics ? `<div style="display:flex;justify-content:center;margin-top:6px;">${picHtml(st.word, { en: enOf(st.cat, st.word), w: 110, h: 110, noName: true })}</div>` : ''}<div style="font-size:24px;font-weight:800;color:var(--primary);">${esc(st.word)}</div>`}</div>`;
  };
  const hintsHtml = (st) => Object.entries(st.hints || {}).sort((a, b) => a[0] - b[0]).map(([, h]) => `<div class="row justify-between small" style="padding:4px 8px;"><span>${nameOf(h.u)}</span><strong>${esc(h.text)}</strong></div>`).join('') || '<p class="muted small center">لسه محدش كتب تلميحة</p>';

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
          <div class="row justify-between small muted"><span>اتفقوا على التصنيف</span><span id="sp-timer"></span></div>
          <h2 class="page-title" style="font-size:20px;margin:12px 0;">اختار تصنيف الكلمة</h2>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">${st.cats.map(id => { const k = catOf(id); return `<button class="btn btn-secondary sp-cat" data-c="${id}" ${mine ? 'disabled' : ''} style="${mine === id ? 'background:var(--primary);color:#fff;' : ''}">${k.icon} ${esc(k.name)}</button>`; }).join('')}</div>
          <p class="muted small mt-md" id="sp-got"></p>
        </div>`;
      updateTimer();
      if (!mine) c.querySelectorAll('.sp-cat').forEach(b => b.addEventListener('click', async () => {
        c.querySelectorAll('.sp-cat').forEach(x => { x.disabled = true; });
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        await set(ref(rtdb, `rooms/${roomCode}/gameState/votes/${myUid}`), b.dataset.c);
      }));
      return;
    }

    if (st.phase === 'hint') {
      const n = st.order.length, who = st.order[(st.t - 1) % n], mine = who === myUid;
      const sig = `h:${st.gid}:${st.t}`;
      if (c.dataset.sig === sig) return;
      const keep = c.querySelector('#sp-input') ? c.querySelector('#sp-input').value : '';
      c.dataset.sig = sig;
      c.innerHTML = `
        <div class="card">${roleBox(st)}
          <div class="row justify-between small muted mt-md"><span>التلميحة ${st.t} من ${n * st.rounds}</span><span id="sp-timer"></span></div>
          ${mine ? `<p class="mt-sm"><strong>دورك!</strong> اكتب تلميحة قصيرة${st.spy === myUid ? ' (اتصرف وكأنك عارف 😏)' : ' من غير ما تقول الكلمة نفسها'}</p>
            <input id="sp-input" class="input" maxlength="25" placeholder="تلميحتك..." autocomplete="off" style="text-align:center;font-size:18px;">
            <p id="sp-err" class="small" style="color:var(--danger,#ef4444);min-height:18px;margin:6px 0 0;"></p>
            <button class="btn btn-primary btn-block" id="sp-send">إرسال</button>` : `<p class="muted mt-sm">الدور على <strong>${nameOf(who)}</strong>...</p>`}
        </div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:4px;">التلميحات</div>${hintsHtml(st)}</div>`;
      updateTimer(); hydrate(c);
      if (mine) {
        const inp = c.querySelector('#sp-input'), err = c.querySelector('#sp-err'), btn = c.querySelector('#sp-send');
        inp.value = keep; inp.focus();
        const send = async () => {
          const v = inp.value.trim(); if (!v) return;
          if (st.spy !== myUid && normAr(v).includes(normAr(st.word))) { err.textContent = 'ممنوع تقول الكلمة نفسها!'; return; }
          btn.disabled = true;
          const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
          await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${st.t}:${v}`);
        };
        btn.addEventListener('click', send);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      }
      return;
    }

    if (st.phase === 'vote') {
      const mine = (st.votes || {})[myUid];
      const sig = `v:${st.gid}:${mine || ''}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>مين الجاسوس؟ 🕵️</span><span id="sp-timer"></span></div>
          <div class="stack mt-md">${kit.participants().filter(p => p.uid !== myUid).map(p => `<button class="btn btn-secondary btn-block sp-vote" data-u="${esc(p.uid)}" ${mine ? 'disabled' : ''} style="${mine === p.uid ? 'background:var(--primary);color:#fff;' : ''}">${esc(p.name || 'لاعب')}</button>`).join('')}</div>
          <p class="muted small mt-md" id="sp-got"></p>
        </div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:4px;">التلميحات</div>${hintsHtml(st)}</div>`;
      refreshLive(); updateTimer();
      if (!mine) c.querySelectorAll('.sp-vote').forEach(b => b.addEventListener('click', async () => {
        c.querySelectorAll('.sp-vote').forEach(x => { x.disabled = true; });
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        await set(ref(rtdb, `rooms/${roomCode}/gameState/votes/${myUid}`), b.dataset.u);
      }));
      return;
    }

    if (st.phase === 'guess') {
      const isSpy = st.spy === myUid, mine = (st.answers || {})[myUid];
      const sig = `g:${st.gid}:${isSpy ? 1 : 0}:${mine || ''}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      c.innerHTML = isSpy ? `
        <div class="card center"><div class="row justify-between small muted"><span>اتكشفت! 😱</span><span id="sp-timer"></span></div>
          <h2 class="page-title" style="font-size:19px;margin:10px 0;">آخر فرصة: خمّن الكلمة السرية</h2>
          <div class="stack">${st.opts.map(w => `<button class="btn btn-secondary btn-block sp-g" data-w="${esc(w)}" ${mine ? 'disabled' : ''}>${esc(w)}</button>`).join('')}</div></div>`
        : `<div class="card center"><div class="row justify-between small muted"><span>الجاسوس اتكشف 🎯</span><span id="sp-timer"></span></div>
          <h2 class="page-title" style="font-size:19px;margin:12px 0;">${nameOf(st.spy)} هو الجاسوس!</h2><p class="muted">بيحاول يخمّن الكلمة السرية...</p></div>`;
      updateTimer();
      if (isSpy && !mine) c.querySelectorAll('.sp-g').forEach(b => b.addEventListener('click', async () => {
        c.querySelectorAll('.sp-g').forEach(x => { x.disabled = true; });
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `g:${b.dataset.w}`);
      }));
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const msg = { escaped: '🕵️ الجاسوس نجا ومحدش كشفه!', guessed: '😮 اتكشف بس خمّن الكلمة صح!', caught: '🎉 الشلة كشفت الجاسوس!', left: 'الجاسوس خرج من اللعبة، اللعبة اتلغت بدون نقاط' }[st.outcome] || '';
      const gained = st.gained || {};
      const tally = st.tally || {};
      const rows = Object.keys(kit.live).filter(u => kit.live[u]).map(u => `<div class="row justify-between small" style="padding:4px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${u === st.spy ? '🕵️ ' : ''}${nameOf(u)}</span><span>${tally[u] ? `${tally[u]} صوت ` : ''}${gained[u] ? `<strong style="color:var(--success);">+${gained[u]}</strong>` : ''}</span></div>`).join('');
      c.innerHTML = `
        <div class="card center"><h2 class="page-title" style="font-size:21px;">🏁 ${msg}</h2>
          <p class="mt-sm">الجاسوس: <strong>${nameOf(st.spy)}</strong><br>الكلمة: <strong class="success">${esc(st.word)}</strong>${st.guess ? `<br><span class="small muted">تخمينه: ${esc(st.guess)}</span>` : ''}</p></div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="sp-rank"></div></div>`;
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
