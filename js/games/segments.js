// "فقرات الشلة": القائد هو المقدّم والحكم (مش بيلعب)، واللاعبين بيجاوبوا بصوتهم (لازم الميكروفون شغال).
// الفقرات بتتكرر بالترتيب (كل فقرة سؤالين): كلمات معكوسة ← أسئلة الحلقة ← هات لي أغنية ← الأغنية دي لمين ← مكان مشهور.
// قبل كل فقرة شاشة تعريف والقائد بيضغط "ابدأ". اللاعب بيضغط الجرس 🔔 وأول واحد يضغط هو اللي بيجاوب (ما عدا الكلمات المعكوسة).
// القائد بيدّي نقط أو بيخصم براحته (النقط ممكن تبقى بالسالب). أول واحد يوصل ١٠ نقط يكسب واللعبة بتخلص.
import { initFirebase } from '../firebase-config.js';
import { generateQuestion } from '../content/questions-engine.js';
import { renderAvatar } from '../core/ui.js';
import { picHtml, hydrate } from '../images.js';
import { DB, now, esc, openKit, writeRoom, END_BONUS } from './kit.js';
import { WORDS_SEG, WORDS_SONG, SONGS, PLACES, QUIZ } from './segments-data.js';

// الفقرات بالترتيب: الكلمات المعكوسة ٤ أسئلة، والباقي سؤالين لكل فقرة (الدورة الكاملة ١٢ سؤال وبتتكرر)
const SEGS = [['reverse', 4], ['quiz', 2], ['word', 2], ['songpart', 2], ['place', 2]];
const CYCLE_LEN = SEGS.reduce((a, s) => a + s[1], 0);
function locate(i) {
  let p = i % CYCLE_LEN;
  for (let j = 0; j < SEGS.length; j++) { if (p < SEGS[j][1]) return { type: SEGS[j][0], k: p, n: SEGS[j][1], seg: Math.floor(i / CYCLE_LEN) * SEGS.length + j + 1 }; p -= SEGS[j][1]; }
  return { type: 'reverse', k: 0, n: 4, seg: 1 };
}
// ذاكرة الأسئلة اللي اتسألت: كل موبايل بيحفظ اللي سمعه (وبيشاركه مع الباقيين في الغرفة) فالسؤال ما يتكررش حتى مع قائد تاني
const SEEN_LS = 'shella_seg_seen_v1', SEEN_MAX = 1000;
const hsh = (str) => { let h = 5381; for (const c of String(str)) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h.toString(36).padStart(5, '0').slice(-5); };
const loadSeen = () => { try { return new Set(String(localStorage.getItem(SEEN_LS) || '').split(',').filter(Boolean)); } catch (e) { return new Set(); } };
const TARGET = 10, FINAL_MS = 10000, ROOM_PTS = 10, BELL_SHOW_MS = 5000;
const T = {
  reverse: ['🔄', 'الكلمات المعكوسة', 'القائد هيقرا كلمة بالعكس، وإنتوا خمّنوها بصوتكم!'],
  quiz: ['❓', 'أسئلة الحلقة', 'القائد هيسأل، اضغطوا الجرس 🔔 قبل ما تجاوبوا بصوتكم.'],
  word: ['🎵', 'هات لي أغنية فيها كلمة', 'القائد هيقول كلمة، وأول واحد يضغط الجرس يقول اسم أغنية فيها الكلمة دي.'],
  songpart: ['🎧', 'الأغنية دي لمين؟', 'القائد هيغنّي أو يشغّل جزء من أغنية، اضغط الجرس وقول صاحبها.'],
  place: ['📍', 'المكان ده فين؟', 'هتظهر صورة معلم مشهور، اضغط الجرس وقول مكانه.']
};
const validState = (st) => !!(st && st.gid && st.phase && typeof st.i === 'number');

export function createSegments(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let endedGid = null, lastFx = 0, revTimer = null, busy = false;
  const used = { g: [] };
  let seenAll = loadSeen(), recorded = '', chCache = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const live = (u) => kit.live[u] || {};
  const nameOf = (u) => esc(live(u).name || 'لاعب');
  const judge = () => kit.hostUid || (isHost ? myUid : null);
  const contestants = () => Object.values(kit.live).filter(p => p && p.uid && !p.isBot && p.online !== false && p.uid !== judge()).map(p => p.uid);
  // بيختار عنصر ما اتسألش قبل كده (حسب ذاكرة كل اللاعبين). لو الكل اتسأل، بنفتح الدور من الأول لنوع ده بس.
  const pickFresh = (arr, pre, keyOf, res) => {
    let c = arr.map((x) => ({ x, key: pre + hsh(keyOf(x)) })).filter(o => !seenAll.has(o.key));
    if (!c.length) { c = arr.map((x) => ({ x, key: pre + hsh(keyOf(x)) })); [...seenAll].forEach(k => { if (k[0] === pre) seenAll.delete(k); }); }
    const o = c[Math.floor(Math.random() * c.length)]; seenAll.add(o.key); res.key = res.key ? res.key + ',' + o.key : o.key; return o.x;
  };
  async function loadGroupSeen() {   // بيجيب اللي سمعه كل اللاعبين في الغرفة (لو القواعد في Firebase مفتوحة لده)
    try {
      const { rtdb } = await initFirebase(); const { ref, get } = await import(DB);
      const ids = Object.values(kit.live).filter(p => p && p.uid && !p.isBot && p.uid !== myUid).map(p => p.uid);
      const rs = await Promise.all(ids.map(u => Promise.race([get(ref(rtdb, `segSeen/${u}`)).then(s => s.val()), new Promise(r => setTimeout(() => r(null), 2500))]).catch(() => null)));
      rs.forEach(v => { if (typeof v === 'string') v.split(',').filter(Boolean).forEach(k => seenAll.add(k)); });
    } catch (e) { /* مفيش مشكلة: بنكمّل بذاكرة الموبايل ده */ }
  }
  let saveT = null;
  function recordSeen(st) {   // كل موبايل بيسجّل اللي ظهر قدامه (حتى لو السؤال مخفي عنه)
    const sig = st.gid + ':' + st.i; if (!st.key || recorded === sig) return; recorded = sig;
    String(st.key).split(',').forEach(k => seenAll.add(k));
    clearTimeout(saveT); saveT = setTimeout(async () => {
      try {
        const arr = [...seenAll].slice(-SEEN_MAX); seenAll = new Set(arr); const str = arr.join(',');
        localStorage.setItem(SEEN_LS, str);
        const { rtdb } = await initFirebase(); const { ref, set } = await import(DB);
        await set(ref(rtdb, `segSeen/${myUid}`), str);
      } catch (e) { /* لو القواعد ما اتحدّثتش بيفضل محفوظ على الموبايل بس */ }
    }, 1500);
  }
  const W_ = (o) => writeRoom(roomCode, Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k.includes('/') ? k : 'gameState/' + k, v])));

  // عنصر (سؤال) جديد — القائد بس اللي بيعمله
  function makeItem(i) {
    const L = locate(i), type = L.type, it = { i, type, k: L.k, n: L.n, seg: L.seg, reveal: false, show: '', ans: '', pic: null, en: null, extra: null, bell: null, answers: null, key: '' };
    if (type === 'reverse') { const w = pickFresh(WORDS_SEG.filter(x => x.length >= 4), 'w', x => x, it); it.show = [...w].reverse().join(''); it.ans = w; }
    else if (type === 'quiz') {
      const bank = () => { const q = pickFresh(QUIZ, 'q', x => x[0], it); it.show = q[0]; it.ans = q[1]; };
      if (Math.random() < 0.7) bank();
      else { try { const q = generateQuestion(Math.random() < 0.5 ? 'easy' : 'medium', used.g); const k = 'g' + hsh(q.id); if (seenAll.has(k)) throw new Error('seen'); used.g.push(q.id); seenAll.add(k); it.key = k; it.show = q.text; it.ans = q.correct; } catch (e) { bank(); } }
    }
    else if (type === 'word') { const w = pickFresh(WORDS_SONG, 'a', x => x[0], it); it.show = w[0]; it.ans = `أي أغنية فيها كلمة «${w[0]}»`; it.extra = w[1] && w[1].length ? 'مثال: ' + w[1].join(' · ') : null; }
    else if (type === 'songpart') { const s = pickFresh(SONGS, 's', x => x.t, it); it.ans = `«${s.t}» — ${s.a}`; it.extra = 'شغّل أو غنّي جزء من الأغنية وخلّيهم يعرفوا صاحبها'; }
    else { const p = pickFresh(PLACES, 'p', x => x[0], it); it.show = 'المكان ده فين؟'; it.pic = p[0]; it.en = p[1]; it.ans = `${p[0]} — ${p[2]}`; }
    it.phase = it.k === 0 ? 'intro' : 'play';
    return it;
  }
  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    await loadGroupSeen();
    await set(stateRef, { gid: Date.now(), startedAt: now(), pts: {}, fx: null, ...makeItem(0) });
  }

  // ---------- أفعال القائد ----------
  async function addPts(st, uid, d) {
    if (!live(uid).uid) return;
    const pts = { ...(st.pts || {}) }; pts[uid] = (pts[uid] || 0) + d;
    const up = { pts, fx: { u: uid, d, n: Date.now() }, bell: null, answers: null };
    up[`players/${uid}/score`] = Math.max(0, (Number(live(uid).score) || 0) + ROOM_PTS * d);
    await W_(up);
    if (pts[uid] >= TARGET) await finish({ ...st, pts });
  }
  const showAnswer = () => W_({ reveal: true });
  const resetBell = () => W_({ bell: null, answers: null });
  const startSeg = () => W_({ phase: 'play' });
  async function next(st) { return W_({ ...makeItem(st.i + 1) }); }
  async function finish(st) {
    const pts = st.pts || {}, ids = contestants().sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    const bonus = {}, up = {};
    if (ids.length >= 2) ids.slice(0, 3).forEach((u, i) => { if ((pts[u] || 0) > 0) { bonus[u] = END_BONUS[i]; up[`players/${u}/score`] = (Number(live(u).score) || 0) + END_BONUS[i]; } });
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/ranking': ids, 'gameState/bonus': Object.keys(bonus).length ? bonus : null, 'gameState/finalEnds': now() + FINAL_MS });
    await writeRoom(roomCode, up);
  }
  // اللاعب بيضغط الجرس
  function ring() {
    const st = state; if (!st || st.phase !== 'play' || st.bell || st.type === 'reverse' || myUid === judge()) return;
    try { navigator.vibrate && navigator.vibrate(30); } catch (e) { /* مفيش اهتزاز */ }
    writeRoom(roomCode, { [`gameState/answers/${myUid}`]: now() }).catch(() => {});
  }
  async function hostTick(st) {
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase === 'play' && !st.bell && st.answers) {
      const c = Object.entries(st.answers).filter(([u]) => live(u).uid && u !== judge()).sort((a, b) => (Number(a[1]) || 0) - (Number(b[1]) || 0))[0];
      if (c) await W_({ bell: { u: c[0], at: Number(c[1]) || now(), until: now() + BELL_SHOW_MS } });
    }
  }
  function tick() {
    paintBell();
    if (!state || !kit || !kit.amHost() || busy) return;
    busy = true; hostTick(state).catch(() => {}).finally(() => { busy = false; });
  }

  // ---------- الواجهة ----------
  const av = (u) => `<div class="sg-av">${renderAvatar(live(u), 'avatar-md')}</div>`;
  function circles(st, isJudge) {
    const ids = contestants(), n = Math.min(Math.max(ids.length, 1), 5);
    return `<div class="sg-pls" style="--n:${n}">${ids.map(u => `<div class="sg-pl ${u === myUid ? 'me' : ''}" data-u="${u}">
      <div class="sg-pt" data-p="${u}">${(st.pts || {})[u] || 0}</div>
      <div class="sg-ac">${av(u)}${isJudge ? `<button type="button" class="sg-pm minus" data-u="${u}" data-d="-1" aria-label="خصم">−</button><button type="button" class="sg-pm plus" data-u="${u}" data-d="1" aria-label="إضافة">+</button>` : ''}</div>
      <div class="sg-nm">${nameOf(u)}</div></div>`).join('') || '<div class="muted small">مستنيين لاعبين...</div>'}</div>`;
  }
  function itemHtml(st, isJudge) {
    const [ico, nm] = T[st.type], seg = st.seg || (Math.floor(st.i / 2) + 1), k = st.k + 1, nn = st.n || 2;
    let body = '';
    if (st.type === 'reverse') {
      body = isJudge ? `<div class="muted small">اقرا الكلمة دي بالعكس بصوتك، والشلة تخمّن:</div><div class="sg-rev" id="sg-rev">${[...st.show].map(ch => `<span class="sg-rl on">${esc(ch)}</span>`).join('')}</div>
        <div class="sg-ans" style="margin:8px 0">✅ الكلمة الصح (إنت بس اللي شايفها): <b>${esc(st.ans)}</b></div>
        <div class="row" style="gap:8px;justify-content:center"><button class="btn btn-secondary btn-sm" id="sg-rev-go" type="button">▶ اعرضها حرف حرف (بطيء)</button><button class="btn btn-secondary btn-sm" id="sg-rev-hide" type="button">🙈 اخفيها</button></div>`
        : `<div style="font-size:44px;margin:12px 0">🎧</div><div style="font-weight:800">اسمعوا القائد وخمّنوا الكلمة!</div><div class="muted small">قولوا إجابتكم بصوتكم</div>`;
    } else if (st.pic) body = `<div style="display:flex;justify-content:center;margin:8px 0">${picHtml(st.pic, { en: st.en, w: 220, h: 220, noName: true })}</div><div style="font-weight:800">${esc(st.show)}</div>`;
    else if (st.type === 'quiz') body = isJudge ? `<div class="muted small">اقرا السؤال بصوتك (إنت بس اللي شايفه):</div><div style="font-size:20px;font-weight:800;margin:10px 0;line-height:1.6">${esc(st.show)}</div>`
      : `<div style="font-size:44px;margin:12px 0">🎧</div><div style="font-weight:800">اسمعوا السؤال من القائد!</div><div class="muted small">اضغطوا الجرس وجاوبوا بصوتكم</div>`;
    else if (st.type === 'word') body = isJudge ? `<div class="muted small">قول الكلمة دي بصوتك، واللاعبين يجيبوا أغنية فيها الكلمة:</div><div class="sg-big">${esc(st.show)}</div>` : `<div style="font-size:44px;margin:12px 0">🎧</div><div style="font-weight:800">اسمعوا الكلمة من القائد!</div><div class="muted small">اضغطوا الجرس وقولوا أغنية فيها الكلمة</div>`;
    else body = `<div style="font-size:44px;margin:12px 0">🎧</div><div style="font-weight:800">اسمعوا كويس!</div>`;
    if (isJudge && st.type !== 'reverse') body += `<div class="sg-ans">🔒 الإجابة (إنت بس اللي شايفها): <b>${esc(st.ans)}</b>${st.extra ? `<div class="small muted">${esc(st.extra)}</div>` : ''}</div>`;
    else if (st.reveal) body += `<div class="sg-ans">✅ الإجابة: <b>${esc(st.ans)}</b></div>`;
    return `<div class="card center"><div class="row justify-between small muted"><span>فقرة ${seg} · سؤال ${k}/${nn}</span><span>🎙 جاوب بالصوت</span></div><h3 style="margin:6px 0">${ico} ${nm}</h3>${body}</div>`;
  }

  // ---------- اختيارات للمقدّم (بتظهر له هو بس، شبه الإجابة عشان تلخبط) ----------
  const pickN = (arr, n) => shuffleArr(arr).slice(0, n);
  const shuffleArr = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
  function numChoices(ans) {
    const m = String(ans).match(/\d+(\.\d+)?/); if (!m) return null;
    const n = parseFloat(m[0]); if (!isFinite(n) || n <= 0) return null;
    let cand = [];
    if (Number.isInteger(n) && n >= 1000 && n <= 2100) cand = [-10, -5, -3, -2, -1, 1, 2, 3, 5, 10].map(d => n + d);
    else if (n < 30) cand = [-4, -3, -2, -1, 1, 2, 3, 4].map(d => n + d);
    else { const dg = Math.pow(10, Math.max(0, String(Math.floor(n)).length - 2)); cand = [0.5, 0.75, 0.9, 1.1, 1.25, 1.5, 2].map(f => Math.round(n * f / dg) * dg); }
    cand = [...new Set(cand.filter(x => x > 0 && x !== n))];
    if (cand.length < 3) return null;
    return pickN(cand, 3).map(x => String(ans).replace(m[0], String(x)));
  }
  function choicesFor(st) {
    const key = st.gid + ':' + st.i; if (chCache[key]) return chCache[key];
    const ans = String(st.ans || ''); let wrong = [], right = ans;
    if (st.type === 'quiz') {
      wrong = numChoices(ans) || [];
      if (wrong.length < 3) {
        const stem = (q) => String(q).split(' ').slice(0, 2).join(' ');
        const L = ans.length || 1;
        let pool = QUIZ.filter(q => q[1] !== ans && stem(q[0]) === stem(st.show) && q[1].length <= L * 2 + 3 && q[1].length >= L / 2 - 2).map(q => q[1]);
        if (pool.length < 3) pool = pool.concat(QUIZ.filter(q => q[1] !== ans && q[1].length <= L * 1.6 + 2 && q[1].length >= L * 0.5 - 1 && !/\d/.test(q[1])).map(q => q[1]));
        wrong = pickN([...new Set(pool)], 3);
      }
    } else if (st.type === 'songpart') {
      const art = ans.split(' — ')[1] || ''; right = art;
      const ar = /[A-Za-z]/.test((ans.match(/«(.*)»/) || [])[1] || '') ? 'en' : 'ar';
      const isEn = (t) => /[A-Za-z]/.test(t);
      wrong = pickN([...new Set(SONGS.filter(x => x.a !== art && (ar === 'en') === isEn(x.t)).map(x => x.a))], 3);
    } else if (st.type === 'place') {
      const nm = ans.split(' — ')[0]; right = nm; const loc = ans.split(' — ')[1] || ''; const country = loc.split('،').pop().trim();
      const near = PLACES.filter(p => p[0] !== nm && String(p[2]).includes(country)).map(p => p[0]);
      wrong = pickN(near, 3); if (wrong.length < 3) wrong = wrong.concat(pickN(PLACES.filter(p => p[0] !== nm && !wrong.includes(p[0])).map(p => p[0]), 3 - wrong.length));
    } else if (st.type === 'reverse') {
      wrong = pickN(WORDS_SEG.filter(w => w !== ans && Math.abs(w.length - ans.length) <= 1), 3);
    }
    const nz = (x) => String(x).replace(/[\s\u064B-\u0652ـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
    wrong = wrong.filter((w, i) => nz(w) !== nz(right) && !nz(w).includes(nz(right)) && !nz(right).includes(nz(w)) && !(String(w).split(' ')[0] === String(right).split(' ')[0] && String(w).split(' ').length > 1 && Math.abs(String(w).length - String(right).length) <= 3) && wrong.findIndex(z => nz(z) === nz(w)) === i);   // نشيل الاختيارات اللي هي نفس الإجابة بصياغة تانية
    if (wrong.length < 2) return (chCache[key] = null);
    return (chCache[key] = shuffleArr([right, ...wrong.slice(0, 3)]).map(x => ({ t: x, ok: x === right })));
  }
  function showChoices(st) {
    const box = rootEl && rootEl.querySelector('#sg-chbox'); if (!box) return;
    if (box.dataset.on === '1') { box.dataset.on = ''; box.innerHTML = ''; return; }
    const ch = choicesFor(st); box.dataset.on = '1';
    box.innerHTML = ch ? `<div class="card mt-md"><div class="small muted" style="margin-bottom:6px">اختيارات تقراها للاعبين (إنت بس اللي شايفها):</div>${ch.map((c, i) => `<div style="padding:7px 10px;margin:4px 0;border-radius:10px;background:var(--bg-elevated);${c.ok ? 'border:1px solid #2fbf71;' : ''}">${i + 1}) ${esc(c.t)}${c.ok ? ' <span class="small" style="color:#2fbf71">✓ الصح</span>' : ''}</div>`).join('')}</div>` : '<div class="card mt-md small muted">مفيش اختيارات مناسبة للسؤال ده 🙈</div>';
  }

  // أنيميشن النقطة (+١ أخضر / −١ أحمر)
  function fx(st) {
    const e = st.fx; if (!e || e.n === lastFx) return; lastFx = e.n;
    const c = content(); const pl = c && c.querySelector(`.sg-pl[data-u="${e.u}"]`); if (!pl) return;
    const f = document.createElement('div'); f.className = 'sg-fx ' + (e.d > 0 ? 'up' : 'dn'); f.textContent = (e.d > 0 ? '+' : '−') + Math.abs(e.d);
    pl.appendChild(f); pl.classList.remove('flash-up', 'flash-dn'); void pl.offsetWidth; pl.classList.add(e.d > 0 ? 'flash-up' : 'flash-dn');
    setTimeout(() => { f.remove(); pl.classList.remove('flash-up', 'flash-dn'); }, 1300);
  }
  function revealWord(st) {
    clearInterval(revTimer);
    const box = rootEl && rootEl.querySelector('#sg-rev'); if (!box) return;
    box.innerHTML = [...st.show].map(ch => `<span class="sg-rl">${esc(ch)}</span>`).join('');
    const ls = box.querySelectorAll('.sg-rl'); let i = 0;
    revTimer = setInterval(() => { if (i >= ls.length) { clearInterval(revTimer); return; } ls[i++].classList.add('on'); }, 1300);
  }
  function paintBell() {
    const c = content(); if (!c || !state || state.phase !== 'play') return;
    const st = state, b = st.bell, t = now();
    const pop = c.querySelector('#sg-pop');
    if (pop) {
      const show = !!(kit.amHost() && b && t < (b.until || 0));
      if (show && !pop.classList.contains('on')) pop.innerHTML = `<div class="sg-pop-in">${av(b.u)}<div><b>${nameOf(b.u)}</b><div class="small">ضغط الجرس الأول 🔔</div></div></div>`;
      pop.classList.toggle('on', show);
    }
    const bb = c.querySelector('#sg-bell');
    if (bb) {
      bb.classList.toggle('locked', !!b); bb.classList.toggle('mine', !!(b && b.u === myUid));
      const lbl = c.querySelector('#sg-bell-l'); if (lbl) lbl.textContent = b ? (b.u === myUid ? 'إنت الأول! جاوب 🎙' : `${(live(b.u).name || 'لاعب')} ضغط الأول`) : 'اضغط الجرس عشان تجاوب';
    }
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state, isJudge = kit.amHost();
    recordSeen(st);
    if (st.phase === 'final') {
      if (c.dataset.sig === `f:${st.gid}`) return; c.dataset.sig = `f:${st.gid}`;
      const pts = st.pts || {}, w = (st.ranking || [])[0];
      const rows = (st.ranking || []).map((u, i) => `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span><span class="small">${pts[u] || 0} نقطة ${st.bonus && st.bonus[u] ? `<strong style="color:var(--success)">+${st.bonus[u]}</strong>` : ''}</span></div>`).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${w ? `<div class="sg-win">${av(w)}</div><p>الفايز: <strong>${nameOf(w)}</strong> 🏆</p>` : ''}</div><div class="card mt-md">${rows}</div>`;
      return;
    }
    const sig = `${st.gid}:${st.i}:${st.phase}:${isJudge}:${st.reveal ? 1 : 0}:${contestants().join(',')}`;
    if (c.dataset.sig !== sig) {
      c.dataset.sig = sig; clearInterval(revTimer);
      if (st.phase === 'intro') {
        const [ico, nm, ds] = T[st.type];
        c.innerHTML = `<div class="card center sg-intro"><div class="sg-intro-ico">${ico}</div><h2 style="margin:6px 0">فقرة ${nm}</h2><p class="muted">${ds}</p>
          ${isJudge ? '<button class="btn btn-primary" id="sg-start" type="button" style="margin-top:12px">ابدأ الفقرة ▶</button>' : '<div class="muted small" style="margin-top:12px">استنوا القائد يبدأ الفقرة…</div>'}</div>
          <div class="card mt-md">${circles(st, false)}</div>`;
        const b = c.querySelector('#sg-start'); if (b) b.addEventListener('click', startSeg);
      } else {
        let ctl = '';
        if (isJudge) ctl = `<div class="row" style="gap:8px;margin-top:10px"><button class="btn btn-secondary btn-sm" id="sg-show" type="button" style="flex:1">👁 اظهر الإجابة للكل</button>${st.type !== 'reverse' ? '<button class="btn btn-secondary btn-sm" id="sg-reset" type="button" style="flex:1">🔔 افتح الجرس</button>' : ''}<button class="btn btn-secondary btn-sm" id="sg-skip" type="button" style="flex:1">⏭ التالي</button></div>${st.type !== 'word' ? '<div class="row" style="margin-top:8px"><button class="btn btn-secondary btn-sm" id="sg-ch" type="button" style="flex:1">💡 اختيارات (للمقدّم)</button></div><div id="sg-chbox"></div>' : ''}`;
        const bell = !isJudge && st.type !== 'reverse' ? `<button class="sg-bell" id="sg-bell" type="button"><span class="sg-bell-i">🔔</span></button><div class="sg-bell-l" id="sg-bell-l"></div>` : '';
        c.innerHTML = itemHtml(st, isJudge) + ctl + `<div class="sg-bellbox">${bell}</div><div class="card mt-md">${circles(st, isJudge)}</div><div class="sg-pop" id="sg-pop"></div>`;
        c.querySelectorAll('.sg-pm').forEach(b => b.addEventListener('click', () => addPts(state, b.dataset.u, Number(b.dataset.d))));
        const q = (s) => c.querySelector(s);
        q('#sg-show') && q('#sg-show').addEventListener('click', showAnswer);
        q('#sg-reset') && q('#sg-reset').addEventListener('click', resetBell);
        q('#sg-ch') && q('#sg-ch').addEventListener('click', () => showChoices(state));
        q('#sg-skip') && q('#sg-skip').addEventListener('click', () => next(state));
        q('#sg-bell') && q('#sg-bell').addEventListener('pointerdown', (e) => { e.preventDefault(); ring(); });
        q('#sg-rev-go') && q('#sg-rev-go').addEventListener('click', () => revealWord(state));
        q('#sg-rev-hide') && q('#sg-rev-hide').addEventListener('click', () => { clearInterval(revTimer); const r = q('#sg-rev'); if (r) r.innerHTML = ''; });
        hydrate(c);
      }
    }
    c.querySelectorAll('[data-p]').forEach((el) => { el.textContent = (st.pts || {})[el.dataset.p] || 0; });
    fx(st); paintBell();
  }

  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd;
      if (!document.getElementById('sg-css')) { const st = document.createElement('style'); st.id = 'sg-css';
        // الجرس عند القائد: بيطلع بنعومة، وبيختفي بسرعة لما يدّي نقطة
        st.textContent = '.sg-pop{opacity:0;transition:transform .16s ease-in,opacity .14s ease-in}.sg-pop.on{opacity:1;transition:transform .45s cubic-bezier(.16,1,.3,1),opacity .2s}'; document.head.appendChild(st); }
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
      ticker = setInterval(tick, 300);
    },
    _choices: (st) => choicesFor(st), _record: (st) => recordSeen(st), _make: (i) => makeItem(i), _add: (st, u, d) => addPts(st, u, d), _next: (st) => next(st), _tick: () => hostTick(state), _start: () => startSeg(),
    cleanup() { if (unsub) unsub(); clearInterval(ticker); clearInterval(revTimer); if (kit) kit.dispose(); }
  };
}
