// "فبركها": كل جولة سؤال. الكل بيكتب إجابة كدابة تخدع الباقي، وبعدين الكل بيصوّت على الإجابة الصح.
// الإجابة الصح = +٢٠ ليك. كل واحد اتخدع في كدبتك = +١٠ ليك. ٤ جولات، وآخرها مكافأة +٣٠/+٢٠/+١٠ للأوائل.
import { initFirebase } from '../firebase-config.js';
import { generateQuestion } from '../content/questions-engine.js';
import { runBots, botsReact } from '../bots/engine.js';
import { DB, now, esc, norm, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const TOTAL = 4;
const WRITE_MS = 40000;
const VOTE_MS = 22000;
const REVEAL_MS = 8000;
const FINAL_MS = 9000;
const RIGHT_PTS = 20;
const FOOL_PTS = 10;

export function createFibbage(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const newQ = (used) => generateQuestion('medium', used || [], { noMath: true });

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const q = newQ([]);
    await set(stateRef, { gid: Date.now(), phase: 'writing', round: 1, total: TOTAL, question: q, used: [q.id], endsAt: now() + WRITE_MS });
  }

  // الكتابة خلصت: نجهّز الاختيارات (ونشيل أي كدبة طابقت الصح) وننقل للتصويت
  async function closeWriting(st) {
    const key = `w:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    const correctN = norm(st.question.correct);
    const lies = {};      // النص المطبّع -> {text, authors}
    Object.entries(st.answers || {}).forEach(([uid, txt]) => {
      const n = norm(txt);
      if (!n || n === correctN || !kit.live[uid]) return;
      (lies[n] = lies[n] || { text: String(txt).trim(), authors: [] }).authors.push(uid);
    });
    const list = Object.values(lies);
    const options = shuffle([st.question.correct, ...list.map(l => l.text)]);
    const authors = {};
    list.forEach(l => { authors[options.indexOf(l.text)] = l.authors; }); // بالرقم مش بالنص: النص ممكن فيه نقطة أو / وده بيكسر Firebase
    if (options.length < 2) { // ما فيش كدب خالص، نعدّي للنتيجة من غير نقاط
      await writeRoom(roomCode, { 'gameState/phase': 'reveal', 'gameState/options': options, 'gameState/authors': authors, 'gameState/result': [], 'gameState/revealEnds': now() + 5000, 'gameState/skipped': true });
      return;
    }
    await writeRoom(roomCode, { 'gameState/phase': 'voting', 'gameState/options': options, 'gameState/authors': authors, 'gameState/votes': null, 'gameState/endsAt': now() + VOTE_MS });
  }

  async function closeVoting(st) {
    const key = `v:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    const q = st.question, add = {};
    const authors = st.authors || {};
    const votes = st.votes || {};
    const result = (st.options || []).map(text => {
      const isRight = text === q.correct;
      const voters = Object.entries(votes).filter(([u, v]) => v === text && kit.live[u]).map(([u]) => u);
      const auth = authors[(st.options || []).indexOf(text)] || [];
      if (isRight) voters.forEach(u => { add[u] = (add[u] || 0) + RIGHT_PTS; });
      else voters.forEach(u => { if (!auth.includes(u)) auth.forEach(a => { add[a] = (add[a] || 0) + FOOL_PTS; }); });
      return { text, correct: isRight, authors: auth, voters };
    });
    const last = st.round >= (st.total || TOTAL);
    let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      const ids = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
      ranking = ids;
      if (ids.length >= 2) { bonus = {}; ids.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const updates = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) updates[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    updates['gameState/phase'] = 'reveal';
    updates['gameState/result'] = result;
    updates['gameState/gained'] = add;
    updates['gameState/ranking'] = ranking;
    updates['gameState/bonus'] = bonus;
    updates['gameState/revealEnds'] = now() + REVEAL_MS;
    await writeRoom(roomCode, updates);
    const bots = Object.values(kit.live).filter(p => p.isBot);
    const fooled = bots.find(b => votes[b.uid] && votes[b.uid] !== q.correct);
    const right = bots.find(b => votes[b.uid] === q.correct);
    if (fooled && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [fooled.uid]: fooled }, 'got_wrong', 1), 800);
    else if (right && Math.random() < 0.5) setTimeout(() => botsReact(roomCode, { [right.uid]: right }, 'got_right', 1), 800);
  }

  async function advance(st) {
    const key = `r:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    if (st.round >= (st.total || TOTAL)) {
      await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS });
      return;
    }
    const q = newQ(st.used || []);
    await writeRoom(roomCode, {
      'gameState/phase': 'writing', 'gameState/round': st.round + 1, 'gameState/question': q,
      'gameState/used': [...(st.used || []), q.id], 'gameState/answers': null, 'gameState/votes': null,
      'gameState/options': null, 'gameState/authors': null, 'gameState/result': null, 'gameState/gained': null,
      'gameState/skipped': null, 'gameState/endsAt': now() + WRITE_MS, 'gameState/revealEnds': null
    });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now();
    const run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('fibbage step failed', e); }).finally(() => { busy = false; }); }; // لو الخطوة فشلت نعيدها بدل ما اللعبة تقف
    if (st.phase === 'writing') {
      const need = kit.participants();
      const a = st.answers || {};
      if ((need.length && need.every(p => a[p.uid] !== undefined)) || t >= st.endsAt) run(closeWriting);
    } else if (st.phase === 'voting') {
      const need = kit.participants();
      const v = st.votes || {};
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(closeVoting);
    } else if (st.phase === 'reveal') {
      if (t >= (st.revealEnds || 0)) run(advance);
    } else if (st.phase === 'final') {
      if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); }
    }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#fib-timer');
    if (!el || !state) return;
    const end = (state.phase === 'writing' || state.phase === 'voting') ? state.endsAt : state.revealEnds;
    const left = Math.max(0, Math.ceil(((end || 0) - now()) / 1000));
    el.textContent = (state.phase === 'reveal') ? `الجاية بعد ${left}` : `⏱ ${left}`;
  }

  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#fib-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#fib-got');
    if (g && state && kit) {
      const n = kit.participants().length;
      if (state.phase === 'writing') g.textContent = `كتبوا: ${Object.keys(state.answers || {}).length} من ${n}`;
      if (state.phase === 'voting') g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).length} من ${n}`;
    }
  }

  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state, total = st.total || TOTAL;

    if (st.phase === 'writing') {
      const mine = (st.answers || {})[myUid];
      const sig = `w:${st.gid}:${st.round}:${mine === undefined ? 0 : 1}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${total}</span><span id="fib-timer"></span></div>
          <h2 class="page-title" style="font-size:20px; margin:16px 0;">${esc(st.question.text)}</h2>
          ${mine !== undefined ? `<p class="success">تم إرسال إجابتك! مستنيين الباقي...</p><div class="spinner" style="margin:16px auto;"></div>` : `
            <p class="small muted">اكتب إجابة كدابة تخدع بيها الشلة 😈</p>
            <input id="fib-answer" class="input mt-md" maxlength="35" placeholder="إجابتك الكدابة..." autocomplete="off">
            <p id="fib-err" class="small mt-sm" style="color:var(--danger,#ef4444); min-height:18px;"></p>
            <button class="btn btn-primary btn-block" id="btn-submit-fib">إرسال</button>`}
          <p class="muted small mt-md" id="fib-got"></p>
        </div>`;
      refreshLive(); updateTimer();
      if (mine === undefined) {
        const inp = c.querySelector('#fib-answer'), err = c.querySelector('#fib-err'), btn = c.querySelector('#btn-submit-fib');
        const send = async () => {
          const val = inp.value.trim();
          if (!val) return;
          if (norm(val) === norm(st.question.correct)) { err.textContent = 'دي الإجابة الصح! اكتب حاجة كدابة 😅'; return; }
          btn.disabled = true;
          const { rtdb } = await initFirebase();
          const { ref, update } = await import(DB);
          await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [myUid]: val });
        };
        btn.addEventListener('click', send);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      }
      return;
    }

    if (st.phase === 'voting') {
      const mine = (st.votes || {})[myUid];
      const sig = `v:${st.gid}:${st.round}:${mine === undefined ? '' : mine}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const opts = st.options || [];
      const authors = st.authors || {};
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${total}</span><span id="fib-timer"></span></div>
          <h2 class="page-title" style="font-size:19px; margin:12px 0;">${esc(st.question.text)}</h2>
          <p class="small muted">أنهي إجابة هي الصح؟</p>
          <div class="stack mt-md">
            ${opts.map((o, i) => {
              const own = (authors[i] || []).includes(myUid);
              return `<button class="btn btn-secondary btn-block fib-opt" data-i="${i}" ${(mine !== undefined || own) ? 'disabled' : ''}
                style="${mine === o ? 'background:var(--primary); color:#fff;' : ''}">${esc(o)}${own ? ' (إجابتك)' : ''}</button>`;
            }).join('')}
          </div>
          <p class="muted small mt-md" id="fib-got"></p>
        </div>`;
      refreshLive(); updateTimer();
      if (mine === undefined) {
        c.querySelectorAll('.fib-opt').forEach(b => b.addEventListener('click', async () => {
          c.querySelectorAll('.fib-opt').forEach(x => { x.disabled = true; });
          const { rtdb } = await initFirebase();
          const { ref, update } = await import(DB);
          await update(ref(rtdb, `rooms/${roomCode}/gameState/votes`), { [myUid]: opts[Number(b.dataset.i)] });
        }));
      }
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const res = st.result || [];
      const gained = st.gained || {};
      const mineGain = gained[myUid] || 0;
      const rows = res.map(r => {
        const auth = r.authors || [], vot = r.voters || [];
        return `<div class="card mt-sm" style="border:1px solid ${r.correct ? 'var(--success)' : 'var(--border, #333)'};">
          <div class="row justify-between"><strong>${r.correct ? '✅ ' : '🎭 '}${esc(r.text)}</strong></div>
          ${auth.length ? `<div class="small muted mt-sm">كتبها: ${auth.map(nameOf).join('، ')}</div>` : ''}
          <div class="small mt-sm">${vot.length ? `اختارها: ${vot.map(nameOf).join('، ')}` : '<span class="muted">محدش اختارها</span>'}</div>
        </div>`;
      }).join('');
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${total}</span><span id="fib-timer"></span></div>
          <h2 class="success mt-sm" style="font-size:19px;">الإجابة الصح: ${esc(st.question.correct)}</h2>
          ${st.skipped ? '<p class="muted small">محدش كتب كدبة مختلفة، الجولة دي بدون نقاط</p>' : `<p class="small">${mineGain ? `خدت <strong style="color:var(--success);">+${mineGain}</strong>` : 'ما خدتش نقاط الجولة دي'}</p>`}
        </div>
        ${rows}
        ${st.round >= total ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer();
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => {
        const b = st.bonus && st.bonus[u];
        return `<div class="row justify-between" style="padding:6px 8px; border-radius:8px; ${u === myUid ? 'background:var(--bg-elevated);' : ''}">
          <span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span>
          ${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</div>`;
      }).join('');
      c.innerHTML = `
        <div class="card center">
          <h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>
          ${rk[0] ? `<p style="font-size:18px;">أمهر كدّاب: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}
        </div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="fib-rank"></div></div>`;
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
        state = st;
        if (st.phase === 'writing' || st.phase === 'voting') {
          const bots = {};
          Object.values(kit.live).forEach(p => { if (p && p.isBot) bots[p.uid] = p; });
          runBots(roomCode, 'fib', st, bots, kit.amHost());
        }
        render();
      });
      ticker = setInterval(tick, 700);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
