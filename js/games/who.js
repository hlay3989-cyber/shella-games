// "مين فينا؟": لاعبين حقيقيين بس (٥ على الأقل، من غير كمبيوتر).
// كل جولة واحد من اللاعبين (بالدور) بيكتب سؤال زي "مين أكتر واحد فينا بينسى؟" (أو بيختار من اقتراحات). وبعدين الكل بيصوّت على واحد من اللاعبين (ممكن نفسك 😅).
// اللي أخد أكتر أصوات هو "الفايز باللقب". لو صوّتك راح لنفس الفايز (أو للفايزين لو تعادلوا) = +١٠.
// عدد الجولات = عدد اللاعبين (٦ بحد أقصى). آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل في النقاط.
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const MAXR = 6, WRITE_MS = 30000, QLEN = 80, VOTE_MS = 16000, REVEAL_MS = 7000, FINAL_MS = 9000, MATCH_PTS = 10;

const PROMPTS = [
  'مين أكتر واحد فينا بينسى مواعيده؟', 'مين أكتر واحد هيفضل صاحي لحد الفجر؟', 'مين أكتر واحد بيتأخر على أي معاد؟',
  'مين أكتر واحد بياكل كتير؟', 'مين أكتر واحد هيبقى مليونير؟', 'مين أكتر واحد بيضحك على أي حاجة؟',
  'مين أكتر واحد بيعمل مقالب؟', 'مين أكتر واحد بيحب النوم؟', 'مين أكتر واحد بيتفرج على مسلسلات كتير؟',
  'مين أكتر واحد صوته حلو في الغنا؟', 'مين أكتر واحد بيزعل بسرعة؟', 'مين أكتر واحد بيصرف فلوسه بسرعة؟',
  'مين أكتر واحد هيتجوز الأول؟', 'مين أكتر واحد بيسوق بسرعة جنون؟', 'مين أكتر واحد بيحب يتصور؟',
  'مين أكتر واحد بيكتب رسايل طويلة؟', 'مين أكتر واحد بيسيب الموبايل مفصول؟', 'مين أكتر واحد هيعيش في بلد تانية؟',
  'مين أكتر واحد بيحب يقعد لوحده؟', 'مين أكتر واحد بيتكلم كتير؟', 'مين أكتر واحد هيكسب اللعبة دي؟',
  'مين أكتر واحد بيخاف من الصراصير؟', 'مين أكتر واحد بيحب الأكل الحار؟', 'مين أكتر واحد بيعمل دايت ومش بيكمّله؟',
  'مين أكتر واحد ذكي فينا؟', 'مين أكتر واحد بيحب يتفلسف؟', 'مين أكتر واحد بيرد على الواتساب بعد يومين؟',
  'مين أكتر واحد بيحب القهوة؟', 'مين أكتر واحد بيضيع حاجته دايماً؟', 'مين أكتر واحد هيبقى مشهور؟',
  'مين أكتر واحد بيحب يسهر برة؟', 'مين أكتر واحد شاطر في الألعاب؟', 'مين أكتر واحد بيعيط في الأفلام؟',
  'مين أكتر واحد بيحب يتحدى؟', 'مين أكتر واحد بيعمل حاجات مجنونة؟', 'مين أكتر واحد بيتسرع في الكلام؟',
  'مين أكتر واحد بيحب الشوكولاتة؟', 'مين أكتر واحد هيفتح مشروع؟', 'مين أكتر واحد بيحب الرياضة؟',
  'مين أكتر واحد هادي وساكت؟', 'مين أكتر واحد بيكسف بسرعة؟', 'مين أكتر واحد بيحب يطبخ؟',
  'مين أكتر واحد بيحب يسافر؟', 'مين أكتر واحد بيعمل كل حاجة في آخر لحظة؟', 'مين أكتر واحد صريح؟'
];

export function createWho(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists()) return;
    const order = shuffle(kit.participants().map(p => p.uid));
    const total = Math.min(MAXR, order.length);
    await set(stateRef, { gid: Date.now(), phase: 'write', round: 1, total, order, asker: order[0], fallback: shuffle(PROMPTS).slice(0, MAXR), endsAt: now() + WRITE_MS });
  }

  // بعد ما السائل يكتب (أو الوقت يخلص) السؤال بيتثبّت وبيبدأ التصويت
  async function startVote(st) {
    const key = `w:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const raw = String((st.answers || {})[st.asker] || '').split('|');
    const text = (Number(raw[0]) === st.round ? raw.slice(1).join('|').trim().slice(0, QLEN) : '') || st.fallback[st.round - 1];
    await writeRoom(roomCode, { 'gameState/phase': 'vote', 'gameState/text': text, 'gameState/votes': null, 'gameState/endsAt': now() + VOTE_MS });
  }

  async function settle(st) {
    const key = `s:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    const tally = {}, matched = [];
    Object.entries(st.votes || {}).forEach(([v, t]) => { if (kit.live[v] && kit.live[t]) tally[t] = (tally[t] || 0) + 1; });
    const max = Math.max(0, ...Object.values(tally));
    const top = max ? Object.keys(tally).filter(u => tally[u] === max) : [];
    const add = {};
    Object.entries(st.votes || {}).forEach(([v, t]) => { if (kit.live[v] && top.includes(t)) { matched.push(v); add[v] = MATCH_PTS; } });
    const last = st.round >= st.total;
    let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((a, b) => sc(b) - sc(a));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'reveal', 'gameState/result': { tally, top, matched }, 'gameState/ranking': ranking, 'gameState/bonus': bonus, 'gameState/revealEnds': now() + REVEAL_MS });
    await writeRoom(roomCode, up);
  }

  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`;
    if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, { 'gameState/phase': 'final', 'gameState/finalEnds': now() + FINAL_MS }); return; }
    const nr = st.round + 1;
    await writeRoom(roomCode, { 'gameState/phase': 'write', 'gameState/round': nr, 'gameState/asker': st.order[(nr - 1) % st.order.length], 'gameState/text': null, 'gameState/answers': null, 'gameState/votes': null, 'gameState/result': null, 'gameState/endsAt': now() + WRITE_MS, 'gameState/revealEnds': null });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state, t = now();
    if (busy) return;
    const run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    if (st.phase === 'write') {
      const done = Number(String((st.answers || {})[st.asker] || '').split('|')[0]) === st.round || !kit.participants().some(p => p.uid === st.asker);
      if (done || t >= st.endsAt) run(startVote);
    } else if (st.phase === 'vote') {
      const need = kit.participants(), v = st.votes || {};
      if ((need.length && need.every(p => v[p.uid] !== undefined)) || t >= st.endsAt) run(settle);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#wh-timer');
    if (!el || !state) return;
    const left = Math.max(0, Math.ceil((((state.phase === 'vote' || state.phase === 'write') ? state.endsAt : state.revealEnds) - now()) / 1000));
    el.textContent = (state.phase === 'vote' || state.phase === 'write') ? `⏱ ${left}` : `الجاية بعد ${left}`;
  }
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#wh-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#wh-got'); if (g && state && state.phase === 'vote') g.textContent = `صوّتوا: ${Object.keys(state.votes || {}).length} من ${kit.participants().length}`;
  }

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state, text = st.text;

    if (st.phase === 'write') {
      const iAsk = st.asker === myUid, sig = `w:${st.gid}:${st.round}:${iAsk}`;
      if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      const an = esc((kit.live[st.asker] || {}).name || 'لاعب');
      c.innerHTML = iAsk ? `<div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="wh-timer"></span></div>
          <h2 class="page-title" style="font-size:19px;margin:12px 0;">🎤 دورك تسأل الشلة!</h2>
          <p class="small muted">اكتب سؤال يبدأ بـ "مين" (مثلاً: مين أكتر واحد فينا بيتأخر؟) أو اختار اقتراح</p>
          <div class="row mt-sm" style="gap:6px;"><input id="wh-q" class="input" maxlength="${QLEN}" placeholder="مين أكتر واحد فينا..." autocomplete="off" style="flex:1;"><button class="btn btn-primary" id="wh-send">ابعت</button></div>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px;">${shuffle(PROMPTS).slice(0, 4).map(p => `<button class="btn btn-secondary wh-sug" style="font-size:13px;">${esc(p)}</button>`).join('')}</div></div>`
        : `<div class="card center"><div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="wh-timer"></span></div>
          <h2 class="page-title" style="font-size:19px;margin:16px 0;">✍️ ${an} بيكتب السؤال...</h2><p class="muted small">كل جولة واحد من الشلة بيسأل</p></div>`;
      updateTimer();
      const send = async (t) => { t = String(t || '').trim().slice(0, QLEN); if (!t) return; c.querySelectorAll('button,input').forEach(x => { x.disabled = true; }); const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${st.round}|${t}`); };
      const sb = c.querySelector('#wh-send'); if (sb) sb.addEventListener('click', () => send(c.querySelector('#wh-q').value));
      c.querySelectorAll('.wh-sug').forEach(b => b.addEventListener('click', () => send(b.textContent)));
      return;
    }

    if (st.phase === 'vote') {
      const mine = (st.votes || {})[myUid];
      const sig = `v:${st.gid}:${st.round}:${mine || ''}:${kit.participants().map(p => p.uid).join(',')}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total} · السؤال من ${esc((kit.live[st.asker] || {}).name || 'لاعب')}</span><span id="wh-timer"></span></div>
          <h2 class="page-title" style="font-size:20px;margin:14px 0;">${esc(text)}</h2>
          <div class="stack">
            ${kit.participants().map(p => `<button class="btn btn-secondary btn-block wh-opt" data-u="${esc(p.uid)}" ${mine ? 'disabled' : ''}
              style="${mine === p.uid ? 'background:var(--primary);color:#fff;' : ''}">${esc(p.name || 'لاعب')}${p.uid === myUid ? ' (أنت)' : ''}</button>`).join('')}
          </div>
          <p class="muted small mt-md" id="wh-got"></p>
        </div>`;
      refreshLive(); updateTimer();
      if (!mine) c.querySelectorAll('.wh-opt').forEach(b => b.addEventListener('click', async () => {
        c.querySelectorAll('.wh-opt').forEach(x => { x.disabled = true; });
        const { rtdb } = await initFirebase();
        const { ref, set } = await import(DB);
        await set(ref(rtdb, `rooms/${roomCode}/gameState/votes/${myUid}`), b.dataset.u);
      }));
      return;
    }

    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`;
      if (c.dataset.sig === sig) return;
      c.dataset.sig = sig;
      const r = st.result || {}, tally = r.tally || {}, top = r.top || [], matched = r.matched || [];
      const max = Math.max(1, ...Object.values(tally));
      const rows = Object.keys(kit.live).filter(u => kit.live[u] && !(kit.live[u].online === false && !kit.live[u].isBot)).sort((a, b) => (tally[b] || 0) - (tally[a] || 0)).map(u => {
        const n = tally[u] || 0, voters = Object.entries(st.votes || {}).filter(([, t]) => t === u).map(([v]) => nameOf(v));
        return `<div style="padding:6px 8px;"><div class="row justify-between"><span>${top.includes(u) ? '👑 ' : ''}${nameOf(u)}</span><strong>${n}</strong></div>
          <div style="height:8px;border-radius:4px;background:var(--bg-elevated);margin-top:4px;"><div style="height:8px;border-radius:4px;width:${(n / max) * 100}%;background:${top.includes(u) ? 'var(--primary)' : 'var(--border,#475569)'};"></div></div>
          ${voters.length ? `<div class="small muted mt-sm">${voters.join('، ')}</div>` : ''}</div>`;
      }).join('');
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="wh-timer"></span></div>
          <h2 class="page-title" style="font-size:18px;margin:10px 0;">${esc(text)}</h2>
          <p>${top.length ? `الفايز باللقب: <strong>${top.map(nameOf).join(' و ')}</strong> 👑` : 'محدش صوّت'}</p>
          <p class="small mt-sm">${matched.includes(myUid) ? `<strong style="color:var(--success);">+${MATCH_PTS}</strong> صوّتك طلع مع الأغلبية` : 'صوّتك ماطلعش مع الأغلبية'}</p>
        </div>
        <div class="card mt-md">${rows}</div>
        ${st.round >= st.total ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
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
        <div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">أكتر واحد فاهم الشلة: <strong>${nameOf(rk[0])}</strong> 🎉</p>` : ''}</div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="wh-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => { refreshLive(); });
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
