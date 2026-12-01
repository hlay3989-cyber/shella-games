// "سباق الكلمة": كلمة سرية من ٤ حروف، والكل بيخمّن نفس الكلمة في ٦ محاولات.
// 🟩 حرف صح في مكانه، 🟨 حرف موجود في مكان تاني، ⬛ مش موجود. ٣ جولات.
// النقاط: لو لقيتها = ١٠ + (٧ - عدد محاولاتك) × ٥ ، ومن لقاها بأقل محاولات ياخد +١٠. الآخر مكافأة ٣٠/٢٠/١٠.
// فيه تلميحات بتظهر مع الوقت (الحرف الأول، الأخير، التالت).
// ملحوظة: مفيش قاموس للتحقق من الكلمة، أي ٤ حروف عربي بتتقبل كمحاولة.
import { initFirebase } from '../firebase-config.js';
import { WORDS5, normAr, isArabicWord } from '../content/banks/words.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const TOTAL = 2, ROUND_MS = 170000, REVEAL_MS = 8000, FINAL_MS = 9000, MAX_TRIES = 12, LEN = 5;
const COLORS = { g: '#22c55e', y: '#eab308', x: '#475569' };

// بيحسب لون كل حرف (الحروف المكررة بتتحسب صح)
export function feedback(guess, word) {
  const res = Array(guess.length).fill('x');
  const left = {};
  for (let i = 0; i < word.length; i++) { if (guess[i] === word[i]) res[i] = 'g'; else left[word[i]] = (left[word[i]] || 0) + 1; }
  for (let i = 0; i < guess.length; i++) { if (res[i] === 'g') continue; if (left[guess[i]] > 0) { res[i] = 'y'; left[guess[i]]--; } }
  return res;
}
// تلميحات بتظهر كل ما محاولاتك تخلص: بعد ٦ محاولات الحرف الأول، بعد ٩ الحرف الأخير، بعد ١١ الحرف التالت (مفيش تلميح بالوقت)
export function hintText(word, tries) {
  const show = [];
  if (tries >= 6) show.push(0);
  if (tries >= 9) show.push(word.length - 1);
  if (tries >= 11) show.push(2);
  return Array.from(word).map((ch, i) => (show.includes(i) ? ch : '＿')).join(' ');
}
const attemptsOf = (s) => (s ? String(s).split(',').filter(Boolean) : []);

export function createWordle(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const botMem = {};          // حالة كل كمبيوتر: {key, nextAt}
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const pickWord = (used) => { const pool = WORDS5.filter(w => !used.includes(w)); const a = pool.length ? pool : WORDS5; return a[Math.floor(Math.random() * a.length)]; };

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const w = pickWord([]);
    await set(stateRef, { gid: Date.now(), phase: 'play', round: 1, total: TOTAL, word: w, used: [w], endsAt: now() + ROUND_MS });
  }

  async function settle(st) {
    const key = `s:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    const result = {}, add = {};
    let best = 99;
    kit.participants().forEach(p => {
      const at = attemptsOf((st.answers || {})[p.uid]);
      const idx = at.findIndex(g => g === st.word);
      const solved = idx >= 0;
      const n = solved ? idx + 1 : at.length;
      result[p.uid] = { n, solved, pts: solved ? 10 + (MAX_TRIES + 1 - n) * 3 : 0 };
      if (solved && n < best) best = n;
    });
    Object.entries(result).forEach(([u, r]) => { if (r.solved && r.n === best) r.pts += 10; if (r.pts) add[u] = r.pts; });
    const last = st.round >= (st.total || TOTAL);
    let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'reveal', 'gameState/result': result, 'gameState/gained': add, 'gameState/ranking': ranking, 'gameState/bonus': bonus, 'gameState/revealEnds': now() + REVEAL_MS });
    await writeRoom(roomCode, up);
    const bots = Object.values(kit.live).filter(p => p.isBot);
    const ok = bots.find(b => result[b.uid] && result[b.uid].solved), no = bots.find(b => result[b.uid] && !result[b.uid].solved);
    if (ok && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [ok.uid]: ok }, 'got_right', 1), 900);
    else if (no && Math.random() < 0.6) setTimeout(() => botsReact(roomCode, { [no.uid]: no }, 'got_wrong', 1), 900);
  }

  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    if (st.round >= (st.total || TOTAL)) { await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS }); return; }
    const w = pickWord(st.used || []);
    await writeRoom(roomCode, { 'gameState/phase': 'play', 'gameState/round': st.round + 1, 'gameState/word': w, 'gameState/used': [...(st.used || []), w],
      'gameState/answers': null, 'gameState/result': null, 'gameState/gained': null, 'gameState/endsAt': now() + ROUND_MS, 'gameState/revealEnds': null });
  }

  // الكمبيوتر بيخمّن بالتدريج (القائد بس هو اللي بيشغّله)
  function botsPlay(st) {
    Object.values(kit.live).filter(p => p && p.isBot).forEach(bot => {
      const mk = `${st.gid}:${st.round}`;
      const m = botMem[bot.uid] = (botMem[bot.uid] && botMem[bot.uid].key === mk) ? botMem[bot.uid] : { key: mk, nextAt: now() + 4000 + Math.random() * 5000, busy: false };
      const at = attemptsOf((st.answers || {})[bot.uid]);
      if (m.busy || at.includes(st.word) || at.length >= MAX_TRIES || now() < m.nextAt) return;
      const { level, personality } = resolveBot(bot);
      const acc = Math.min(0.95, Math.max(0.25, level.acc + personality.accMod));
      // "كلمات متوافقة مع كل التلميحات اللي ظهرت قدام الكمبيوتر"
      const cands = WORDS5.filter(w => !at.includes(w) && at.every(g => feedback(g, w).join('') === feedback(g, st.word).join('')));
      let guess;
      if (at.length >= 1 && cands.length && Math.random() < acc) guess = (cands.includes(st.word) && Math.random() < acc * 0.6) ? st.word : cands[Math.floor(Math.random() * cands.length)];
      else guess = WORDS5[Math.floor(Math.random() * WORDS5.length)];
      if (at.length === 0 && Math.random() < (acc - 0.3) * 0.15) guess = st.word; // حظ
      m.busy = true;
      const [a, b] = level.delay;
      m.nextAt = now() + (a + Math.random() * (b - a)) * 2.2 * personality.speed + 1500;
      writeRoom(roomCode, { [`gameState/answers/${bot.uid}`]: [...at, guess].join(',') }).finally(() => { m.busy = false; });
    });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (st.phase === 'play') botsPlay(st);
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).finally(() => { busy = false; }); };
    if (st.phase === 'play') {
      const need = kit.participants();
      const done = (p) => { const at = attemptsOf((st.answers || {})[p.uid]); return at.includes(st.word) || at.length >= MAX_TRIES; };
      if ((need.length && need.every(done)) || t >= st.endsAt) run(settle);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }

  function updateTimer() {
    if (!state) return;
    const el = rootEl && rootEl.querySelector('#wd-timer');
    if (el) {
      const left = Math.max(0, Math.ceil((((state.phase === 'play') ? state.endsAt : state.revealEnds) - now()) / 1000));
      el.textContent = state.phase === 'play' ? `⏱ ${left}` : `الجاية بعد ${left}`;
      el.style.color = state.phase === 'play' && left <= 10 ? 'var(--danger,#ef4444)' : '';
    }
    const h = rootEl && rootEl.querySelector('#wd-hint');
    if (h && state.phase === 'play') h.textContent = hintText(state.word, attemptsOf((state.answers || {})[myUid]).length);
  }

  const cell = (ch, c) => `<div style="width:46px;height:46px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#fff;background:${c ? COLORS[c] : 'transparent'};border:2px solid ${c ? COLORS[c] : 'var(--border,#475569)'};">${esc(ch || '')}</div>`;
  const miniRow = (fbk) => `<span style="display:inline-flex;gap:2px;margin-inline-start:3px;">${fbk.map(c => `<span style="width:10px;height:10px;border-radius:2px;background:${COLORS[c]}"></span>`).join('')}</span>`;
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');

  function othersHtml(st) {
    return kit.participants().filter(p => p.uid !== myUid).map(p => {
      const at = attemptsOf((st.answers || {})[p.uid]);
      const solved = at.includes(st.word);
      return `<div class="row justify-between small" style="padding:4px 6px;"><span>${esc(p.name || 'لاعب')} ${solved ? '✅' : ''}</span><span>${at.length ? at.map(g => miniRow(feedback(g, st.word))).join('') : '<span class="muted">لسه</span>'}</span></div>`;
    }).join('');
  }
  function refreshLive() {
    const o = rootEl && rootEl.querySelector('#wd-others'); if (o && state && state.phase === 'play' && kit) o.innerHTML = othersHtml(state);
    const r = rootEl && rootEl.querySelector('#wd-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
  }

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state, total = st.total || TOTAL;

    if (st.phase === 'play') {
      const at = attemptsOf((st.answers || {})[myUid]);
      const solved = at.includes(st.word), over = solved || at.length >= MAX_TRIES;
      const sig = `p:${st.gid}:${st.round}:${at.join(',')}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      const keep = c.querySelector('#wd-input') ? c.querySelector('#wd-input').value : '';
      c.dataset.sig = sig;
      const rows = [];
      for (let r = 0; r < MAX_TRIES; r++) {
        const g = at[r]; const f = g ? feedback(g, st.word) : null;
        rows.push(`<div style="display:flex;gap:6px;justify-content:center;margin-bottom:6px;direction:rtl;">${Array.from({ length: LEN }, (_, i) => cell(g ? g[i] : '', f ? f[i] : null)).join('')}</div>`);
      }
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${total}</span><span id="wd-timer"></span></div>
          <p class="small muted mt-sm">كلمة من ${LEN} حروف — ${MAX_TRIES} محاولة (التلميحات بتظهر لما محاولاتك تقرّب تخلص)</p>
          <div id="wd-hint" style="font-size:24px;font-weight:700;letter-spacing:6px;color:var(--primary);direction:rtl;"></div>
          <div class="mt-sm">${rows.join('')}</div>
          ${over ? `<p class="${solved ? 'success' : 'muted'} mt-sm">${solved ? 'لقيتها! 🎉 مستنيين الباقي...' : 'خلصت محاولاتك، مستنيين الباقي...'}</p>` : `
            <input id="wd-input" class="input mt-sm" maxlength="8" placeholder="اكتب كلمة من ${LEN} حروف" autocomplete="off" style="text-align:center;font-size:20px;">
            <p id="wd-err" class="small" style="color:var(--danger,#ef4444);min-height:18px;margin:6px 0 0;"></p>
            <button class="btn btn-primary btn-block" id="wd-send">تخمين</button>`}
        </div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:4px;">الباقيين</div><div id="wd-others"></div></div>`;
      refreshLive(); updateTimer();
      if (!over) {
        const inp = c.querySelector('#wd-input'), err = c.querySelector('#wd-err'), btn = c.querySelector('#wd-send');
        inp.value = keep;
        const send = async () => {
          const g = normAr(inp.value);
          if (g.length !== LEN || !isArabicWord(g)) { err.textContent = `اكتب كلمة من ${LEN} حروف عربي`; return; }
          if (at.includes(g)) { err.textContent = 'جرّبت الكلمة دي قبل كده'; return; }
          btn.disabled = true;
          const { rtdb } = await initFirebase();
          const { ref, set } = await import(DB);
          await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), [...at, g].join(','));
        };
        btn.addEventListener('click', send);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      }
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const res = st.result || {}, gained = st.gained || {};
      const rows = Object.entries(res).map(([u, r]) => `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}">
        <span>${r.solved ? '✅' : '❌'} ${nameOf(u)}</span><span class="small">${r.solved ? `${r.n} محاولات` : 'ما لقاهاش'} ${r.pts ? `<strong style="color:var(--success);">+${r.pts}</strong>` : ''}</span></div>`).join('');
      c.innerHTML = `
        <div class="card center"><div class="row justify-between small muted"><span>الجولة ${st.round} من ${total}</span><span id="wd-timer"></span></div>
          <h2 class="success mt-sm" style="font-size:22px;">الكلمة: ${esc(st.word)}</h2></div>
        <div class="card mt-md">${rows || '<p class="muted center">—</p>'}</div>
        ${st.round >= total ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer();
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
        <div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">أسرع دماغ: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="wd-rank"></div></div>`;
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
