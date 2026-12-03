// "فقرات الشلة": القائد هو المقدّم والحكم (مش بيلعب). هو بس اللي شايف الإجابات، واللاعبين بيجاوبوا بالصوت (لازم الميكروفون شغال).
// 5 فقرات × سؤالين: كلمات معكوسة ← أسئلة الحلقة ← هات لي أغنية لفنان ← جزء من أغنية (لمين؟) ← مكان مشهور في صورة.
// القائد بيدّي النقط أو يخصمها براحته لأي لاعب (والنقط ممكن تبقى بالسالب). أول واحد يوصل ١٠ نقط يكسب، أو أعلى واحد في الآخر.
import { initFirebase } from '../firebase-config.js';
import { generateQuestion } from '../content/questions-engine.js';
import { picHtml, hydrate } from '../images.js';
import { DB, now, esc, openKit, writeRoom, END_BONUS } from './kit.js';
import { WORDS_SEG, ARTISTS, SONGS, PLACES, QUIZ } from './segments-data.js';

const PLAN = ['reverse', 'reverse', 'quiz', 'quiz', 'artist', 'artist', 'songpart', 'songpart', 'place', 'place'];
const TARGET = 10, FINAL_MS = 10000, ROOM_PTS = 10;
const T = { reverse: ['🔄', 'الكلمات المعكوسة'], quiz: ['❓', 'أسئلة الحلقة'], artist: ['🎤', 'هات لي أغنية لفنان'], songpart: ['🎧', 'الأغنية دي لمين؟'], place: ['📍', 'المكان ده فين؟'] };
const validState = (st) => !!(st && st.gid && st.phase && typeof st.i === 'number');

export function createSegments(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let endedGid = null, used = { w: new Set(), q: new Set(), a: new Set(), s: new Set(), p: new Set(), g: [] };
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const judge = () => kit.hostUid || (isHost ? myUid : null);
  const contestants = () => Object.values(kit.live).filter(p => p && p.uid && !p.isBot && p.online !== false && p.uid !== judge()).map(p => p.uid);
  const pickI = (arr, set) => { let idx = arr.map((_, i) => i).filter(i => !set.has(i)); if (!idx.length) { set.clear(); idx = arr.map((_, i) => i); } const i = idx[Math.floor(Math.random() * idx.length)]; set.add(i); return arr[i]; };
  const W_ = (o) => writeRoom(roomCode, Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k.includes('/') ? k : 'gameState/' + k, v])));

  // سؤال/عنصر جديد (القائد بس اللي بيعمله)
  function makeItem(i) {
    const type = PLAN[i], it = { i, type, reveal: false, show: '', ans: '', pic: null, en: null, extra: null };
    if (type === 'reverse') { const w = pickI(WORDS_SEG.filter(x => x.length >= 4), used.w); it.show = [...w].reverse().join(''); it.ans = w; }
    else if (type === 'quiz') {
      if (Math.random() < 0.65) { const q = pickI(QUIZ, used.q); it.show = q[0]; it.ans = q[1]; }
      else { try { const q = generateQuestion(Math.random() < 0.5 ? 'easy' : 'medium', used.g); used.g.push(q.id); it.show = q.text; it.ans = q.correct; } catch (e) { const q = pickI(QUIZ, used.q); it.show = q[0]; it.ans = q[1]; } }
    }
    else if (type === 'artist') { const a = pickI(ARTISTS, used.a); it.show = a; it.ans = 'أي أغنية للفنان ده'; }
    else if (type === 'songpart') { const s = pickI(SONGS, used.s); it.show = ''; it.ans = `«${s.t}» — ${s.a}`; it.extra = 'شغّل أو غنّي جزء من الأغنية وخلّيهم يعرفوا صاحبها'; }
    else { const p = pickI(PLACES, used.p); it.show = 'المكان ده فين؟'; it.pic = p[0]; it.en = p[1]; it.ans = `${p[0]} — ${p[2]}`; }
    return it;
  }
  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    if (snap.exists() && validState(snap.val())) return;
    await set(stateRef, { gid: Date.now(), phase: 'play', startedAt: now(), pts: {}, ...makeItem(0), answers: null });
  }

  // ---------- أفعال القائد ----------
  async function addPts(st, uid, d) {
    if (!kit.live[uid]) return;
    const pts = { ...(st.pts || {}) }; pts[uid] = (pts[uid] || 0) + d;
    const up = { 'gameState/pts': pts };
    up[`players/${uid}/score`] = Math.max(0, (Number(kit.live[uid].score) || 0) + ROOM_PTS * d);
    await writeRoom(roomCode, up);
    if (pts[uid] >= TARGET) await finish({ ...st, pts });
  }
  const showAnswer = () => W_({ reveal: true });
  async function next(st) { if (st.i + 1 >= PLAN.length) return finish(st); return W_({ ...makeItem(st.i + 1) }); }
  async function finish(st) {
    const pts = st.pts || {}, ids = contestants().sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    const bonus = {}, up = {};
    if (ids.length >= 2) ids.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + END_BONUS[i]; });
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/ranking': ids, 'gameState/bonus': Object.keys(bonus).length ? bonus : null, 'gameState/finalEnds': now() + FINAL_MS });
    await writeRoom(roomCode, up);
  }
  function tick() {
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.phase === 'final' && now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); }
  }

  // ---------- الواجهة ----------
  function scoreboard(st) {
    const pts = st.pts || {}, ids = contestants().sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    return ids.map(u => { const p = pts[u] || 0; return `<div class="sg-row ${u === myUid ? 'me' : ''}"><span>${nameOf(u)}</span><span class="sg-bar"><i style="width:${Math.max(0, Math.min(100, p * 100 / TARGET))}%"></i></span><b>${p}</b></div>`; }).join('') || '<div class="muted small">مستنيين لاعبين...</div>';
  }
  function itemHtml(st, isJudge) {
    const [ico, nm] = T[st.type], seg = Math.floor(st.i / 2) + 1, k = (st.i % 2) + 1;
    let body = '';
    if (st.pic) body += `<div style="display:flex;justify-content:center;margin:8px 0">${picHtml(st.pic, { en: st.en, w: 220, h: 220, noName: true })}</div><div style="font-weight:800">${esc(st.show)}</div>`;
    else if (st.type === 'reverse') body += `<div class="sg-big">${esc(st.show)}</div><div class="muted small">اقرا الكلمة صح وقولها بصوتك</div>`;
    else if (st.type === 'quiz') body += `<div style="font-size:20px;font-weight:800;margin:10px 0;line-height:1.6">${esc(st.show)}</div><div class="muted small">جاوب بصوتك</div>`;
    else if (st.type === 'artist') body += `<div class="muted">هات لي أغنية لـ</div><div class="sg-big" style="font-size:30px">${esc(st.show)}</div><div class="muted small">غنّيها بصوتك 🎙</div>`;
    else body += `<div style="font-size:42px;margin:10px 0">🎧</div><div style="font-weight:800">اسمعوا كويس!</div><div class="muted small">القائد هيغنّي أو يشغّل جزء من أغنية، والأغنية دي لمين؟</div>`;
    if (isJudge) body += `<div class="sg-ans">🔒 الإجابة (إنت بس اللي شايفها): <b>${esc(st.ans)}</b>${st.extra ? `<div class="small muted">${esc(st.extra)}</div>` : ''}</div>`;
    else if (st.reveal) body += `<div class="sg-ans">✅ الإجابة: <b>${esc(st.ans)}</b></div>`;
    return `<div class="card center"><div class="row justify-between small muted"><span>فقرة ${seg}/5 · سؤال ${k}/2</span><span>🎙 جاوب بالصوت</span></div><h3 style="margin:6px 0">${ico} ${nm}</h3>${body}</div>`;
  }

  function render() {
    const c = content(); if (!c || !state || !kit) return;
    const st = state, isJudge = kit.amHost();
    if (st.phase === 'final') {
      if (c.dataset.sig === `f:${st.gid}`) return; c.dataset.sig = `f:${st.gid}`;
      const pts = st.pts || {};
      const rows = (st.ranking || []).map((u, i) => `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span><span class="small">${pts[u] || 0} نقطة ${st.bonus && st.bonus[u] ? `<strong style="color:var(--success)">+${st.bonus[u]}</strong>` : ''}</span></div>`).join('');
      c.innerHTML = `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2><p>الفايز: <strong>${(st.ranking || [])[0] ? nameOf(st.ranking[0]) : '-'}</strong> 🏆</p></div><div class="card mt-md">${rows}</div>`;
      return;
    }
    const sig = `p:${st.gid}:${st.i}:${isJudge}:${st.reveal ? 1 : 0}:${contestants().join(',')}`;
    if (c.dataset.sig !== sig) {
      c.dataset.sig = sig;
      let ctl = '';
      if (isJudge) {
        const ids = contestants();
        ctl = `<div class="card mt-md"><div class="small muted" style="margin-bottom:6px">إنت المقدّم 🎙 اضغط على نقط اللاعب:</div>
          ${ids.map(u => `<div class="sg-jrow"><span>${nameOf(u)} <b data-p="${u}">0</b></span><span>${[-2, -1, 1, 2].map(d => `<button class="btn ${d > 0 ? 'btn-primary' : 'btn-secondary'} btn-sm" data-u="${u}" data-d="${d}">${d > 0 ? '+' : '−'}${Math.abs(d)}</button>`).join('')}</span></div>`).join('') || '<div class="muted small">مفيش لاعبين</div>'}
          <div class="row" style="gap:8px;margin-top:10px"><button class="btn btn-secondary btn-sm" id="sg-show" style="flex:1">👁 اظهر الإجابة للكل</button><button class="btn btn-secondary btn-sm" id="sg-skip" style="flex:1">${st.i + 1 >= PLAN.length ? '🏁 إنهاء' : '⏭ التالي'}</button></div></div>`;
      }
      c.innerHTML = itemHtml(st, isJudge) + ctl + `<div class="card mt-md"><div class="small muted" style="margin-bottom:6px">أول واحد يوصل ${TARGET} نقط يكسب</div><div id="sg-sb"></div></div>`;
      c.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => addPts(state, b.dataset.u, Number(b.dataset.d))));
      const q = (s) => c.querySelector(s);
      q('#sg-show') && q('#sg-show').addEventListener('click', showAnswer);
      q('#sg-skip') && q('#sg-skip').addEventListener('click', () => next(state));
      hydrate(c);
    }
    const sb = c.querySelector('#sg-sb'); if (sb) sb.innerHTML = scoreboard(st);
    c.querySelectorAll('[data-p]').forEach((el) => { el.textContent = (st.pts || {})[el.dataset.p] || 0; });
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
      ticker = setInterval(tick, 500);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
