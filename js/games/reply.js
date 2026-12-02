// "أحلى رد" 😂: كل جولة سؤال مضحك، واتنين من اللاعبين بس بيردوا عليه (بالدور)، والباقيين بيصوّتوا للرد الأطرف (من غير ما يعرفوا صاحبه).
// كل صوت = ١٠ نقط لصاحب الرد. لو الرد خد كل الأصوات = +٢٠ بونص "فوز كاسح". آخر اللعبة: +٣٠/+٢٠/+١٠.
// لاعبين حقيقيين بس (٣ على الأقل). مفيش كمبيوتر في اللعبة دي.
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const WRITE_MS = 40000, VOTE_MS = 18000, REVEAL_MS = 7000, FINAL_MS = 9000, VOTE_PTS = 10, SWEEP_PTS = 20, TLEN = 80;
const PROMPTS = [
  'إيه أغرب حاجة ممكن تلاقيها في شنطة أمك؟', 'لو الموبايل بتاعك بيتكلم، هيقولك إيه الصبح؟', 'إيه أسوأ عذر ممكن تقوله للمدرس عشان ما عملتش الواجب؟',
  'اسم فيلم رعب مصري جديد؟', 'إيه أول حاجة هتعملها لو بقيت رئيس الجمهورية ليوم واحد؟', 'اكتب إعلان لبيع حماتك على الإنترنت',
  'إيه اللي بتقوله القطة لما تبصلك من فوق الدولاب؟', 'اسم مطعم فول وفلافل في المريخ؟', 'إيه أغرب سبب ممكن يخليك تتأخر على الشغل؟',
  'لو الفلوس بتتزرع، هتزرعها فين؟', 'إيه الجملة اللي مستحيل تتقال في فرح مصري؟', 'اكتب اسم كتاب عن حياتك',
  'إيه الحاجة اللي بتخاف منها وإنت لوحدك في البيت الساعة ٣ الفجر؟', 'لو كنت سوبر هيرو، إيه قدرتك الغبية؟', 'إيه رد الفعل لو لقيت ديناصور في الشارع؟',
  'اكتب رسالة استقالة بطريقة مضحكة', 'إيه اللي بيفكر فيه الحمار وهو شايل حمل تقيل؟', 'اسم دواء جديد وإيه فايدته؟',
  'إيه أحسن كدبة ممكن تقولها لأمك عشان تخرج؟', 'لو الجيران عملوا حفلة الساعة ٢ بعد نص الليل، هتقولهم إيه؟', 'إيه الحاجة اللي بتتباع في العالم وإنت مش فاهم مين بيشتريها؟',
  'اكتب نشرة أخبار من كوكب القطط', 'اسم ماركة سجاير للأطفال (مضحك مش حقيقي)؟', 'إيه اللي هتكتبه على شاهد قبرك عشان تضحك الناس؟',
  'لو اتحولت لأكلة، هتبقى إيه ولمين هتتاكل؟', 'إيه أغرب هدية ممكن تجيبها في عيد جواز؟', 'إيه اللي بتقوله الثلاجة لما تتفتح الساعة ٤ الفجر؟',
  'اكتب أغنية مهرجانات عن الغسالة بسطر واحد', 'إيه أول جملة هتقولها لو صحيت لقيت نفسك في فيلم أجنبي؟', 'اسم برنامج تلفزيوني جديد عن الجيران',
  'إيه الحاجة اللي لو اتقالت في المترو الكل هيبصلك؟', 'لو ليك ذيل، هتعمل بيه إيه؟', 'إيه الوظيفة الغريبة اللي هتعملها لو الشغل بقى مرتبه عالي؟',
  'اكتب تقييم ١ نجمة لمطعم من غير ما تقول إنه وحش', 'إيه اللي بتفكر فيه الدجاجة وهي بتعدي الطريق؟', 'اسم عطر جديد ريحته غريبة',
  'إيه أغرب عادة عند أهلك؟', 'لو اتحبست في أسانسير مع الرئيس، هتسأله إيه؟', 'إيه الحاجة اللي مش هتتنازل عنها حتى لو العالم خلص؟',
  'اكتب إعلان عن جهاز بيعمل حاجة غير مفيدة', 'إيه آخر حاجة تتقال قبل ما حد يضحك في عزاء؟', 'لو كل واحد بيتقمص حيوان بالليل، إنت هتبقى إيه؟',
  'اسم فرقة غنائية من اللاعبين اللي في الأوضة', 'إيه اللي بتقوله لما تدخل الحمام وملقتش ورق؟', 'إيه أطرف اسم ممكن تسميه لمولودك؟',
  'اكتب نصيحة جد غبية', 'إيه أحسن رد لما حد يقولك "ممكن أسألك سؤال؟"', 'لو اخترعت لعبة جديدة اسمها إيه وإيه قواعدها بسطر؟',
  'إيه الحاجة اللي بتعملها وإنت متأكد إن محدش شافك؟', 'إيه اللي بيقوله السواق للإشارة الحمرا؟', 'اسم فيلم أكشن عن الشغل في بنك',
  'اكتب سطر من مقدمة مسلسل رمضان جديد', 'لو الخضار بتتكلم، البصلة هتقول إيه؟', 'إيه أغرب شكوى ممكن تقدمها لخدمة العملاء؟',
  'إيه الجملة اللي كل أب مصري بيقولها؟', 'اسم دولة جديدة وإيه عملتها؟', 'إيه أكتر حاجة بتحصل لك وإنت مستعجل؟',
  'لو السوشيال ميديا اتقفلت أسبوع، هتعمل إيه؟', 'إيه الحاجة اللي هتحطها في كبسولة الزمن عشان الناس تتلخبط؟', 'اكتب تعليق على صورة لجبل وإنت زعلان'
];

export function createReply(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, doneKey = '', endedGid = null;
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, round) => { const p = String(raw || '').split('|'); return Number(p[0]) === round ? p.slice(1).join('|') : null; };

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(kit.participants().map(p => p.uid)); const n = ids.length;
    const total = Math.min(5, Math.max(4, n));
    const pairs = Array.from({ length: total }, (_, r) => [ids[r % n], ids[(r + 1) % n]]);
    await set(stateRef, { gid: Date.now(), phase: 'write', round: 1, total, pairs, prompts: shuffle(PROMPTS).slice(0, total), endsAt: now() + WRITE_MS });
  }
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/reps': null, 'gameState/flip': null, 'gameState/result': null, 'gameState/revealEnds': null };

  async function toVote(st) {
    const key = `v:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const [a, b] = st.pairs[st.round - 1];
    const ta = (tok((st.answers || {})[a], st.round) || '').trim().slice(0, TLEN), tb = (tok((st.answers || {})[b], st.round) || '').trim().slice(0, TLEN);
    await writeRoom(roomCode, { ...G({ phase: 'vote', reps: { a: ta || '(سكت 😶)', b: tb || '(سكت 😶)' }, flip: Math.random() < 0.5, votes: null, endsAt: now() + VOTE_MS }) });
  }
  async function toReveal(st) {
    const key = `r:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    const [a, b] = st.pairs[st.round - 1];
    const tally = { a: 0, b: 0 }, voters = {};
    Object.entries(st.votes || {}).forEach(([u, v]) => { const p = String(v).split('|'); if (Number(p[0]) === st.round && (p[1] === 'a' || p[1] === 'b') && u !== a && u !== b && kit.live[u]) { tally[p[1]]++; voters[u] = p[1]; } });
    const total = tally.a + tally.b, add = {};
    add[a] = tally.a * VOTE_PTS; add[b] = tally.b * VOTE_PTS;
    if (total >= 2 && tally.a === total) add[a] += SWEEP_PTS; if (total >= 2 && tally.b === total) add[b] += SWEEP_PTS;
    const last = st.round >= st.total; let ranking = null, bonus = null;
    if (last) {
      const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
      ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((x, y) => sc(y) - sc(x));
      if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    }
    const up = {};
    Object.entries(add).forEach(([u, p]) => { if (p && kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; });
    Object.assign(up, G({ phase: 'reveal', result: { tally, voters, add: { [a]: add[a] || 0, [b]: add[b] || 0 } }, ranking, bonus, revealEnds: now() + REVEAL_MS }));
    await writeRoom(roomCode, up);
  }
  async function advance(st) {
    const key = `a:${st.gid}:${st.round}`; if (doneKey === key) return; doneKey = key;
    if (st.round >= st.total) { await writeRoom(roomCode, G({ phase: 'final', finalEnds: now() + FINAL_MS })); return; }
    await writeRoom(roomCode, { ...resetRound, ...G({ phase: 'write', round: st.round + 1, endsAt: now() + WRITE_MS }) });
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn(st).catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const live = new Set(kit.participants().map(p => p.uid));
    if (st.phase === 'write') {
      const [a, b] = st.pairs[st.round - 1];
      const got = (u) => !live.has(u) || tok((st.answers || {})[u], st.round) !== null;
      if ((got(a) && got(b)) || t >= st.endsAt) run(toVote);
    } else if (st.phase === 'vote') {
      const [a, b] = st.pairs[st.round - 1];
      const voters = [...live].filter(u => u !== a && u !== b);
      if (!voters.length || voters.every(u => tok((st.votes || {})[u], st.round) !== null) || t >= st.endsAt) run(toReveal);
    } else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(advance); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#rp-timer'); if (!el || !state) return;
    const end = state.phase === 'reveal' ? state.revealEnds : state.endsAt, l = Math.max(0, Math.ceil(((end || 0) - now()) / 1000));
    el.textContent = state.phase === 'reveal' ? `الجاية بعد ${l}` : `⏱ ${l}`; el.style.color = state.phase !== 'reveal' && l <= 5 ? 'var(--danger,#ef4444)' : '';
  }
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#rp-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
    const g = rootEl && rootEl.querySelector('#rp-got'); if (g && state && kit) {
      const [a, b] = state.pairs[state.round - 1] || [];
      g.textContent = state.phase === 'write' ? `اتكتب: ${[a, b].filter(u => tok((state.answers || {})[u], state.round) !== null).length} من 2` : `صوّتوا: ${Object.keys(state.votes || {}).filter(u => tok(state.votes[u], state.round) !== null).length} من ${Math.max(0, kit.participants().length - 2)}`;
    }
  }
  async function dbSet(path, val) { const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/${path}`), val); }

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state;
    const [a, b] = (st.pairs || [])[st.round - 1] || [];
    const head = `<div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="rp-timer"></span></div>`;
    const prompt = `<h2 class="page-title" style="font-size:20px;margin:12px 0;">${esc((st.prompts || [])[st.round - 1] || '')}</h2>`;

    if (st.phase === 'write') {
      const mine = myUid === a || myUid === b, sent = tok((st.answers || {})[myUid], st.round);
      const sig = `w:${st.gid}:${st.round}:${mine}:${sent !== null}`;
      if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      c.innerHTML = `<div class="card center">${head}${prompt}
        ${mine ? (sent !== null ? '<p class="success">✅ ردّك اتبعت، مستنيين التاني...</p>' : `<p class="small muted">إنت واحد من اتنين بيردوا! اكتب أطرف رد عندك 😎</p><input id="rp-in" class="input" maxlength="${TLEN}" placeholder="ردّك..." autocomplete="off" style="text-align:center;"><button class="btn btn-primary btn-block mt-sm" id="rp-send">ابعت</button>`)
          : `<p class="muted">${nameOf(a)} و ${nameOf(b)} بيكتبوا ردودهم... وإنت هتصوّت للأطرف 👀</p>`}
        <p class="muted small mt-md" id="rp-got"></p></div>`;
      refreshLive(); updateTimer();
      const inp = c.querySelector('#rp-in'), btn = c.querySelector('#rp-send');
      if (btn) { const go = () => { const v = inp.value.trim(); if (!v) return; btn.disabled = true; dbSet(`answers/${myUid}`, `${st.round}|${v.slice(0, TLEN)}`); }; btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); }
      return;
    }
    if (st.phase === 'vote') {
      const mine = tok((st.votes || {})[myUid], st.round), mineQ = myUid === a || myUid === b;
      const sig = `v:${st.gid}:${st.round}:${mine || ''}:${mineQ}`;
      if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      const sides = st.flip ? ['b', 'a'] : ['a', 'b'];
      c.innerHTML = `<div class="card center">${head}${prompt}
        ${mineQ ? '<p class="muted">ردودك اتعرضت — مستنيين الباقيين يصوّتوا 😬</p>' : '<p class="small muted">صوّت للأطرف:</p>'}
        <div class="stack">${sides.map((k, i) => `<button class="btn btn-secondary btn-block rp-v" data-k="${k}" ${(mine || mineQ) ? 'disabled' : ''} style="font-size:17px;padding:14px;${mine === k ? 'background:var(--primary);color:#fff;' : ''}"><div class="small muted">الرد ${i + 1}</div>${esc((st.reps || {})[k])}</button>`).join('')}</div>
        <p class="muted small mt-md" id="rp-got"></p></div>`;
      refreshLive(); updateTimer();
      if (!mine && !mineQ) c.querySelectorAll('.rp-v').forEach(x => x.addEventListener('click', () => { c.querySelectorAll('.rp-v').forEach(y => { y.disabled = true; }); dbSet(`votes/${myUid}`, `${st.round}|${x.dataset.k}`); }));
      return;
    }
    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) return; c.dataset.sig = sig;
      const r = st.result || {}, t = r.tally || {}, add = r.add || {};
      const side = (k, u) => `<div class="card mt-md" style="${(t[k] || 0) > (t[k === 'a' ? 'b' : 'a'] || 0) ? 'border:2px solid var(--success);' : ''}"><div class="small muted">${nameOf(u)} ${(add[u] || 0) ? `<strong style="color:var(--success);">+${add[u]}</strong>` : ''}</div><div style="font-size:18px;margin:6px 0;">${esc((st.reps || {})[k])}</div><div>${'👍'.repeat(t[k] || 0) || '—'} <span class="small muted">${t[k] || 0} صوت</span></div></div>`;
      c.innerHTML = `<div class="card center">${head}${prompt}</div>${side('a', a)}${side('b', b)}${st.round >= st.total ? '<div class="card center mt-md"><strong>دي كانت الجولة الأخيرة 🏁</strong></div>' : ''}`;
      updateTimer(); return;
    }
    if (st.phase === 'final') {
      const sig = `f:${st.gid}`; if (c.dataset.sig === sig) { refreshLive(); return; } c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const bn = st.bonus && st.bonus[u]; return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span>${bn ? `<strong style="color:var(--success);">+${bn}</strong>` : ''}</div>`; }).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${rk[0] ? `<p style="font-size:18px;">أطرف واحد: <strong>${nameOf(rk[0])}</strong> 😂</p>` : ''}</div><div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="rp-rank"></div></div>`;
      refreshLive();
    }
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => refreshLive());
      const { rtdb } = await initFirebase(); const { ref, onValue, get, set } = await import(DB);
      const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      if (kit.amHost()) await startIfNeeded(stateRef, get, set);
      unsub = onValue(stateRef, (snap) => { const st = snap.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
