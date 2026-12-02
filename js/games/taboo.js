// "ممنوع الكلام" 🚫 (بالصوت): واحد بيوصف كلمة للباقيين من غير ما يقول الكلمة ولا الكلمات الممنوعة (٤ كلمات تحتها).
// الباقيين بيكتبوا تخميناتهم، ولو حد قال كلمة ممنوعة يدوسوا "🚫 ممنوع!". ٣ ضغطات = الجولة تخلص بصفر.
// الكلمة والممنوعات بتظهر للواصف بس (مسار secrets). ٤ جولات بالدور. لاعبين حقيقيين بس (٤ على الأقل).
import { initFirebase } from '../firebase-config.js';
import { DB, now, esc, shuffle, openKit, writeRoom, END_BONUS } from './kit.js';
import { normAr } from '../content/banks/words.js';
import { rootWrite, dbSet, watchSecret, G, keyOf, finalHtml, fillRank, endRanking, scoreUpdates, timerText } from './party.js';

const SHOW_MS = 5000, PLAY_MS = 60000, REVEAL_MS = 6000, FINAL_MS = 9000, MAXFLAG = 3, GUESS_PTS = 20, DESC_PTS = 15;
const RAW = `بيتزا|جبنة,عجين,إيطاليا,فرن
عربية|سواقة,بنزين,عجل,موتور
موبايل|تليفون,شاشة,اتصال,شاحن
مدرسة|طالب,مدرس,فصل,تعليم
مستشفى|دكتور,مريض,علاج,عيان
مطار|طيارة,سفر,رحلة,مسافر
شاطئ|بحر,رمل,صيف,مايوه
كورة|ملعب,جون,لاعب,فريق
فرح|عروسة,عريس,زفة,مدعوين
مصر|القاهرة,نيل,أهرامات,بلد
قهوة|فنجان,بن,كافيين,شاي
ثلاجة|تلج,بارد,مطبخ,تبريد
نوم|سرير,حلم,مخدة,نعسان
مترو|قطر,محطة,تذكرة,تحت
بنك|فلوس,حساب,قرض,صرافة
سينما|فيلم,تذكرة,شاشة,مشاهدة
أسد|غابة,ملك,زئير,حيوان
قطة|مواء,فرو,بيت,حيوان
شمس|نهار,حر,سما,ضوء
مطر|شتا,سحاب,مياه,مظلة
كمبيوتر|لاب,كيبورد,ماوس,برنامج
انترنت|واي,شبكة,موقع,اتصال
هدية|عيد,ميلاد,لف,تغليف
حلاق|شعر,مقص,قص,دقن
ماتش|كورة,فوز,جمهور,حكم
ساعة|وقت,عقارب,يد,منبه
مفتاح|باب,قفل,فتح,حديد
شنطة|سفر,ضهر,مدرسة,حمل
سوق|بيع,شراء,تاجر,زحمة
نظارة|عين,شمس,نظر,زجاج
فرن|خبز,نار,سخن,مطبخ
نيل|نهر,مصر,مية,فلوكة
مكتبة|كتاب,قراية,استعارة,رف
تلفزيون|شاشة,قناة,مسلسل,ريموت
حمام|ماء,استحمام,صابون,دش
مطبخ|طبخ,أكل,بوتاجاز,شيف
جيتار|موسيقى,أوتار,غنا,عزف
بطل|فوز,قوي,سوبر,كأس
عصير|فاكهة,كوباية,برتقال,مشروب
مسرح|ممثل,عرض,جمهور,ستارة`;
const WORDS = RAW.split('\n').map(l => { const [w, f] = l.split('|'); return { w, f: f.split(',') }; });

export function createTaboo(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, unsubSec = null, ticker = null, state = null, rootEl = null, onEndRef = null, busy = false, doneKey = '', endedGid = null, mySecret = '', flagSeq = 0, mem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const tok = (raw, r) => { const p = String(raw || '').split('|'); return Number(p[0]) === r ? p.slice(1).join('|') : null; };
  const kk = (s) => keyOf(s, normAr);
  const flagsOf = (st) => Object.values(st.votes || {}).reduce((a, v) => { const t = tok(v, st.round); return a + (t ? Math.min(MAXFLAG, Number(t) || 0) : 0); }, 0);

  function setup(gid, round, desc, e) {
    mem[`${gid}:${round}`] = e;
    const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; }); sec[desc] = `${round}|${e.w}|${e.f.join('،')}`; return sec;
  }
  async function startIfNeeded(stateRef, get) {
    const snap = await get(stateRef); if (snap.exists()) return;
    const ids = shuffle(kit.participants().map(p => p.uid)), total = Math.min(4, ids.length), gid = Date.now(), ws = shuffle(WORDS).slice(0, total);
    mem.list = ws;
    await rootWrite(roomCode, G({ gid, phase: 'show', round: 1, total, descs: ids.slice(0, total), endsAt: now() + SHOW_MS }), setup(gid, 1, ids[0], ws[0]));
  }
  const resetRound = { 'gameState/answers': null, 'gameState/votes': null, 'gameState/result': null, 'gameState/word': null, 'gameState/revealEnds': null };

  async function toPlay(st) { const k = `p:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k; await writeRoom(roomCode, G({ phase: 'play', endsAt: now() + PLAY_MS })); }
  async function toReveal(st, winner) {
    const k = `r:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    const e = mem[`${st.gid}:${st.round}`], d = st.descs[st.round - 1], add = {};
    if (!e) { await writeRoom(roomCode, G({ phase: 'reveal', result: { skipped: true }, revealEnds: now() + 4000 })); return; }
    if (winner) { add[winner] = GUESS_PTS; add[d] = DESC_PTS; }
    const last = st.round >= st.total; let ranking = null, bonus = null; if (last) { const r = endRanking(kit, add, END_BONUS); ranking = r.ranking; bonus = r.bonus; }
    await writeRoom(roomCode, { ...scoreUpdates(kit, add), ...G({ phase: 'reveal', word: e.w, result: { winner: winner || null, flags: flagsOf(st), add }, ranking, bonus, revealEnds: now() + REVEAL_MS }) });
  }
  async function advance(st) {
    const k = `a:${st.gid}:${st.round}`; if (doneKey === k) return; doneKey = k;
    if (st.round >= st.total) { const sec = {}; Object.values(kit.live).forEach(p => { if (p && p.uid) sec[p.uid] = null; }); await rootWrite(roomCode, G({ phase: 'final', finalEnds: now() + FINAL_MS }), sec); return; }
    const n = st.round + 1, d = st.descs[n - 1], e = (mem.list || shuffle(WORDS))[n - 1];
    await rootWrite(roomCode, { ...resetRound, ...G({ phase: 'show', round: n, endsAt: now() + SHOW_MS }) }, setup(st.gid, n, d, e));
  }
  function tick() {
    updateTimer(); if (!state || !kit || !kit.amHost() || busy) return;
    const st = state, t = now(), run = (fn) => { busy = true; fn().catch(e => { doneKey = ''; console.warn('game step failed, will retry', e); }).finally(() => { busy = false; }); };
    const d = (st.descs || [])[st.round - 1], live = new Set(kit.participants().map(p => p.uid));
    if (st.phase === 'show') { if (t >= st.endsAt) run(() => toPlay(st)); }
    else if (st.phase === 'play') {
      const e = mem[`${st.gid}:${st.round}`]; let winner = null;
      if (e) Object.entries(st.answers || {}).forEach(([u, raw]) => { if (u === d || !kit.live[u]) return; const g = tok(raw, st.round); if (g && kk(g.split('|').pop()) === kk(e.w)) winner = winner || u; });
      if (winner && flagsOf(st) < MAXFLAG) run(() => toReveal(st, winner)); else if (flagsOf(st) >= MAXFLAG || t >= st.endsAt || !live.has(d)) run(() => toReveal(st, null));
    }
    else if (st.phase === 'reveal') { if (t >= (st.revealEnds || 0)) run(() => advance(st)); }
    else if (st.phase === 'final') { if (t >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } }
  }
  function updateTimer() { const el = rootEl && rootEl.querySelector('#tb-timer'); if (!el || !state) return; const r = timerText(state.phase === 'reveal' ? state.revealEnds : state.endsAt, state.phase === 'reveal', now); el.textContent = r.text; el.style.color = state.phase !== 'reveal' && r.l <= 5 ? 'var(--danger,#ef4444)' : ''; const f = rootEl.querySelector('#tb-flags'); if (f) f.textContent = `🚫 ${flagsOf(state)} / ${MAXFLAG}`; }

  function render() {
    const c = content(); if (!c || !state || !kit) return; const st = state, d = (st.descs || [])[st.round - 1], amD = myUid === d;
    const head = `<div class="row justify-between small muted"><span>الجولة ${st.round} من ${st.total}</span><span id="tb-timer"></span></div>`;
    if (st.phase === 'show' || st.phase === 'play') {
      const sec = tok(mySecret, st.round), parts = sec ? sec.split('|') : [];
      const sig = `p:${st.gid}:${st.round}:${st.phase}:${amD}:${sec || ''}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig;
      const view = amD ? `<p class="small muted">إنت الواصف! 🎤 وصّف من غير ما تقول:</p><div style="font-size:32px;font-weight:700;margin:6px 0;">${esc(parts[0] || '...')}</div><div class="small muted">ممنوع تقول:</div><div style="font-size:18px;color:var(--danger,#ef4444);margin:6px 0;">${esc((parts[1] || '').split('،').join(' • '))}</div>`
        : `<p class="muted">${nameOf(d)} هيوصف كلمة... خمّنوا! 👂</p>${st.phase === 'play' ? `<input id="tb-in" class="input mt-md" placeholder="خمّن الكلمة..." autocomplete="off" maxlength="30" style="text-align:center;"><button class="btn btn-primary btn-block mt-sm" id="tb-send">خمّن</button><button class="btn btn-secondary btn-block mt-md" id="tb-flag">🚫 ممنوع! (قال كلمة ممنوعة)</button>` : ''}`;
      c.innerHTML = `<div class="card center">${head}<div class="small muted" id="tb-flags"></div>${st.phase === 'show' ? '<p class="small muted">استعدوا...</p>' : ''}${view}<p id="tb-note" class="small muted"></p></div>`; updateTimer();
      const inp = c.querySelector('#tb-in'), btn = c.querySelector('#tb-send'), fl = c.querySelector('#tb-flag'), note = c.querySelector('#tb-note');
      if (btn) { const go = () => { const v = inp.value.trim().replace(/\|/g, ' '); if (!v) return; dbSet(roomCode, `answers/${myUid}`, `${st.round}|${Date.now()}|${v}`); inp.value = ''; note.textContent = 'اتبعت ✅ (لو صح الجولة هتخلص)'; }; btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); }
      if (fl) fl.addEventListener('click', () => { const mine = Number(tok((state.votes || {})[myUid], st.round)) || 0; if (flagSeq < mine) flagSeq = mine; flagSeq++; dbSet(roomCode, `votes/${myUid}`, `${st.round}|${flagSeq}`); });
      return;
    }
    if (st.phase === 'reveal') {
      const sig = `r:${st.gid}:${st.round}`; if (c.dataset.sig === sig) { updateTimer(); return; } c.dataset.sig = sig; const r = st.result || {};
      if (r.skipped) { c.innerHTML = `<div class="card center">${head}<p>حصلت مشكلة — نعدّي 😶</p></div>`; updateTimer(); return; }
      c.innerHTML = `<div class="card center">${head}<p class="small muted">الكلمة كانت</p><div style="font-size:30px;font-weight:700;">${esc(st.word || '')}</div><p class="mt-sm">${r.winner ? `🎉 ${nameOf(r.winner)} خمّنها!` : (r.flags >= MAXFLAG ? '🚫 الواصف قال ممنوعات كتير!' : '⏱️ الوقت خلص')}</p>${r.add && r.add[myUid] ? `<p class="success">+${r.add[myUid]}</p>` : ''}</div>`; updateTimer(); return;
    }
    if (st.phase === 'final') { const sig = `f:${st.gid}`; if (c.dataset.sig !== sig) { c.dataset.sig = sig; c.innerHTML = finalHtml(kit, st, myUid, 'tb-rank', 'خلصت اللعبة'); } fillRank(rootEl, 'tb-rank', kit, myUid); }
  }
  return {
    async init(root, onEnd) {
      rootEl = root; onEndRef = onEnd; const c0 = content(); if (c0) c0.dataset.sig = '';
      kit = await openKit(roomCode, myUid, players, isHost, () => fillRank(rootEl, 'tb-rank', kit, myUid));
      const { rtdb } = await initFirebase(); const { ref, onValue, get } = await import(DB); const stateRef = ref(rtdb, `rooms/${roomCode}/gameState`);
      unsubSec = await watchSecret(roomCode, myUid, (v) => { mySecret = v; const c = content(); if (state && c) { c.dataset.sig = ''; render(); } });
      if (kit.amHost()) await startIfNeeded(stateRef, get);
      unsub = onValue(stateRef, (s) => { const st = s.val(); if (!st) { if (kit.amHost()) startIfNeeded(stateRef, get); return; } state = st; render(); });
      ticker = setInterval(tick, 600);
    },
    cleanup() { if (unsub) unsub(); if (unsubSec) unsubSec(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
