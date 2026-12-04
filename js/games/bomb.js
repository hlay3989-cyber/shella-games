// "القنبلة": القنبلة بتتنقل بين اللاعبين. على دورك هيظهر حرفين، اكتب كلمة فيها الحرفين دول قبل ما الوقت يخلص.
// لو الوقت خلص القنبلة بتنفجر ويضيع منك قلب 💥. كل واحد معاه ٣ قلوب، واللعبة بتخلص أول ما أي لاعب قلوبه تخلص (هو الخسران، والباقي كسبانين).
// الوقت: أول دور ١٥ ثانية وكل دور بينقص ثانية (لحد حد أدنى ٣ ثواني). كل كلمة صح = +٣ نقط. آخر اللعبة: +٣٠/+٢٠/+١٠ للتلاتة الأوائل.
// التحقق من الكلمة: الكلمات اللي في بنك اللعبة بتتقبل علطول، والباقي بيتشيك أونلاين في ويكاموس العربي/ويكيبيديا (لو النت وقع بتتقبل).
import { initFirebase } from '../firebase-config.js';
import { WORDS, normAr, isArabicWord } from '../content/banks/words.js';
import { resolveBot } from '../bots/personalities.js';
import { botsReact } from '../bots/engine.js';
import { DB, now, esc, openKit, writeRoom, END_BONUS, rankingHtml } from './kit.js';

const LIVES = 3, WORD_PTS = 3, MAX_GAME_MS = 600000, FINAL_MS = 9000;
const turnMs = (turns) => Math.max(3000, 15000 - (Math.max(1, turns) - 1) * 1000);   // دور ١ = ١٥ ثانية، دور ٢ = ١٤ ... حد أدنى ٣

// الأزواج اللي ليها كلمات كتير (عشان الحرفين يبقوا ينفعوا)
const PAIRS = (() => {
  const c = {};
  WORDS.forEach(w => { for (let i = 0; i < w.length - 1; i++) { const p = w.slice(i, i + 2); c[p] = (c[p] || 0) + 1; } });
  return Object.entries(c).filter(([, n]) => n >= 5).map(([p]) => p);
})();

// مفتاح المقارنة للتكرار: من غير "ال" التعريف (الكتاب = كتاب)
const wkey = (x) => { const w = normAr(x); return /^ال.{3,}/.test(w) ? w.slice(2) : w; };
// صفوف الكيبورد: لو فيه ٥ حروف ورا بعض كلهم من نفس الصف بتبقى كتابة عشوائية
const MASH = ['ضصثقفغعهخحج', 'شسيبلاتنمكط', 'ئءؤرلاىةوزظ', 'جحخهعغفقثصض', 'طكمنتالبيسش'];
const hasRun = (w, row) => { for (let i = 0; i + 5 <= w.length; i++) if ([...w.slice(i, i + 5)].every(c => row.includes(c))) return true; return false; };
// بيتأكد إن الكلمة تنفع (بيرجّع رسالة خطأ أو null)
export function checkWord(raw, prompt, used) {
  const w = normAr(raw);
  if (!isArabicWord(w) || w.length < 3) return 'اكتب كلمة عربي من ٣ حروف على الأقل';
  if (!w.includes(prompt)) return `الكلمة لازم يكون فيها "${prompt}"`;
  if (/(.)\1\1/.test(w) || new Set(w).size < 3) return 'دي مش كلمة حقيقية 😅';
  if (w === prompt) return 'اكتب كلمة كاملة مش الحرفين بس';
  if (MASH.some(r => hasRun(w, r))) return 'دي مش كلمة، دي كتابة عشوائية 😅';
  const k = wkey(w);
  if ((used || []).some(u => wkey(u) === k)) return 'الكلمة دي اتقالت قبل كده';
  return null;
}
// (متوقف دلوقتي: أي كلمة بتتقبل) كان تحقق أونلاين من إن الكلمة حقيقية: بنسأل قواميس النت (ويكاموس العربي + ويكيبيديا العربي + ويكاموس الإنجليزي للعربي)
// بكل الأشكال المحتملة للكتابة (همزة/تاء مربوطة/ألف مقصورة/ال التعريف). اللي بيتأكد بيتحفظ في الموبايل فمش بيتسأل تاني.
// لو الشبكة وقعت أو اتأخرت بنقبل الكلمة (ما نظلمش اللاعب).
const wordCache = new Map(); const WSET = new Set(WORDS.map(normAr));
const LS_KEY = 'shella_bomb_dict_v1';
try { const o = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); Object.keys(o).forEach(k => wordCache.set(k, o[k] === 1)); } catch (e) { /* مفيش تخزين */ }
const saveCache = () => { try { const o = {}; let n = 0; for (const [k, v] of wordCache) { if (n++ > 4000) break; o[k] = v ? 1 : 0; } localStorage.setItem(LS_KEY, JSON.stringify(o)); } catch (e) { /* عادي */ } };
// كل أشكال كتابة الكلمة المحتملة في القواميس (بحد أقصى ٤٨ عشان طلب واحد)
export function spellVariants(w) {
  const out = new Set([w]);
  const add = (x) => { if (out.size < 48) out.add(x); };
  let cur = [w];
  const expand = (fn) => { const nx = []; cur.forEach(x => { nx.push(x); fn(x).forEach(y => nx.push(y)); }); cur = [...new Set(nx)].slice(0, 48); };
  expand(x => /ه$/.test(x) ? [x.slice(0, -1) + 'ة'] : []);                      // مدرسه → مدرسة
  expand(x => /ي$/.test(x) ? [x.slice(0, -1) + 'ى'] : []);                      // مستشفي → مستشفى
  expand(x => /^ا/.test(x) && !/^ال/.test(x) ? ['أ' + x.slice(1), 'إ' + x.slice(1)] : []);   // اسد → أسد
  expand(x => /^ال./.test(x) ? [x.slice(2)] : []);                              // الكتاب → كتاب
  expand(x => /ا.$/.test(x) && x.length > 4 ? [x.replace(/ا(.)$/, 'أ$1')] : []);
  cur.forEach(add);
  return [...out];
}
const queryHost = (host, titles) => fetch(`https://${host}/w/api.php?action=query&titles=${encodeURIComponent(titles.join('|'))}&redirects=1&format=json&origin=*`)
  .then(r => r.json()).then(j => Object.values((j.query || {}).pages || {}).some(pg => pg && pg.missing === undefined && pg.invalid === undefined && Number(pg.pageid) > 0));
export async function isRealWord(w) {
  return true;   // أي كلمة عربي فيها الحرفين بتتقبل (عامية وأسماء غريبة كمان) — من غير تحقق من النت
  if (WSET.has(w)) return true;
  if (wordCache.has(w)) return wordCache.get(w);
  const titles = spellVariants(w);
  try {
    const ctl = new Promise((res) => setTimeout(() => res('timeout'), 3500));
    const hosts = ['ar.wiktionary.org', 'ar.wikipedia.org'];
    // أول مصدر يقول "موجودة" يكفي (مش لازم نستنى الباقي)
    const any = new Promise((res) => { let left = hosts.length, ok = false, bad = 0; hosts.forEach(h => queryHost(h, titles).then(v => { if (v && !ok) { ok = true; res(true); } }).catch(() => { bad++; }).finally(() => { if (--left === 0 && !ok) res(bad === hosts.length ? 'timeout' : false); })); });
    const r = await Promise.race([any, ctl]);
    if (r === 'timeout') return true;
    wordCache.set(w, r); saveCache(); return r;
  } catch (e) { return true; }
}
const hearts = (n) => (n > 0 ? '❤️'.repeat(n) : '💀');

const validState = (st) => !!(st && st.gid && st.phase && Array.isArray(st.order) && st.order.length && st.lives && (st.phase !== 'play' || (st.prompt && st.endsAt)));

export function createBomb(roomCode, myUid, players, isHost) {
  let kit = null, unsub = null, ticker = null, state = null, rootEl = null, onEndRef = null;
  let busy = false, endedGid = null, botMem = {};
  const content = () => rootEl && rootEl.querySelector('#room-content');
  const newPrompt = (prev) => { let p; do { p = PAIRS[Math.floor(Math.random() * PAIRS.length)]; } while (p === prev && PAIRS.length > 1); return p; };

  async function startIfNeeded(stateRef, get, set) {
    const snap = await get(stateRef);
    // لو فيه حالة سليمة نسيبها، لكن لو هي بقايا ناقصة (من لعبة قبل كده) القائد بيبدأ من الأول
    if (snap.exists() && validState(snap.val())) return;
    const ids = Object.values(players || kit.live).filter(p => p && p.uid).map(p => p.uid);
    const order = ids.slice().sort(() => Math.random() - 0.5);
    const lives = {}; order.forEach(u => { lives[u] = LIVES; });
    await set(stateRef, { gid: Date.now(), phase: 'play', startedAt: now(), order, lives, startCount: order.length, turn: order[0], t: 1, prompt: newPrompt(''), used: [], endsAt: now() + turnMs(1), out: null });
  }

  const nextAlive = (st, lives, from) => {
    const ord = (st.order || []).filter(u => kit.live[u]);
    const i = ord.indexOf(from);
    for (let k = 1; k <= ord.length; k++) { const u = ord[(i + k + ord.length) % ord.length]; if (lives[u] > 0) return u; }
    return null;
  };

  async function finish(st, lives, out, extra) {
    const alive = Object.keys(lives).filter(u => lives[u] > 0 && kit.live[u]);
    const sc = (u) => ((kit.live[u] || {}).score || 0) + ((extra.add || {})[u] || 0);
    alive.sort((a, b) => (lives[b] - lives[a]) || (sc(b) - sc(a)));
    const ranking = [...alive, ...out.slice().reverse()].filter(u => kit.live[u]);
    const add = { ...(extra.add || {}) }; let bonus = null;
    if ((st.startCount || 1) >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
    const up = {};
    Object.entries(add).forEach(([u, pts]) => { if (kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + pts; });
    Object.assign(up, { 'gameState/phase': 'final', 'gameState/lives': lives, 'gameState/out': out.length ? out : null, 'gameState/ranking': ranking, 'gameState/bonus': bonus, 'gameState/last': extra.last || null, 'gameState/finalEnds': now() + FINAL_MS });
    await writeRoom(roomCode, up);
  }

  // دور خلص: كلمة صح (ok) أو القنبلة انفجرت (boom)
  async function endTurn(st, kind, word) {
    const lives = { ...(st.lives || {}) }, out = (st.out || []).slice(), add = {};
    const who = st.turn;
    if (kind === 'ok') { add[who] = WORD_PTS; } else { lives[who] = (lives[who] || 1) - 1; if (lives[who] <= 0) { lives[who] = 0; out.push(who); } }
    // اللي خرجوا من الغرفة
    Object.keys(lives).forEach(u => { if (lives[u] > 0 && !kit.live[u]) { lives[u] = 0; out.push(u); } });
    const alive = Object.keys(lives).filter(u => lives[u] > 0);
    const over = (out.length >= 1 && (st.startCount || 1) >= 2) || alive.length === 0 || (now() - st.startedAt) > MAX_GAME_MS;
    const last = { uid: who, kind, word: word || null };
    if (over) { await finish(st, lives, out, { add, last }); return; }
    const nxt = nextAlive(st, lives, who) || alive[0];
    const t = (st.t || 1) + 1;
    const up = {};
    if (add[who] && kit.live[who]) up[`players/${who}/score`] = (Number(kit.live[who].score) || 0) + add[who];
    Object.assign(up, { 'gameState/lives': lives, 'gameState/out': out.length ? out : null, 'gameState/turn': nxt, 'gameState/t': t, 'gameState/prompt': newPrompt(st.prompt),
      'gameState/used': kind === 'ok' ? [...(st.used || []), normAr(word)] : (st.used || []), 'gameState/answers': null, 'gameState/last': last, 'gameState/endsAt': now() + turnMs(t) });
    await writeRoom(roomCode, up);
    const b = kit.live[who];
    if (b && b.isBot && Math.random() < 0.5) setTimeout(() => botsReact(roomCode, { [b.uid]: b }, kind === 'ok' ? 'got_right' : 'got_wrong', 1), 600);
  }

  function botTurn(st) {
    const bot = kit.live[st.turn];
    if (!bot || !bot.isBot) return;
    const mk = `${st.gid}:${st.t}`;
    let m = botMem[bot.uid];
    if (!m || m.key !== mk) {
      const { level, personality } = resolveBot(bot);
      const acc = Math.min(0.95, Math.max(0.25, level.acc + personality.accMod));
      const [a, b] = level.delay;
      const pool = WORDS.filter(w => w.includes(st.prompt) && !(st.used || []).some(u => wkey(u) === wkey(w)));
      const can = pool.length && Math.random() < acc;
      m = botMem[bot.uid] = { key: mk, at: now() + (a + Math.random() * (b - a)) * 1.6 * personality.speed, word: can ? pool[Math.floor(Math.random() * pool.length)] : null, sent: false };
    }
    if (m.word && !m.sent && now() >= m.at && now() < st.endsAt - 800) {
      m.sent = true;
      writeRoom(roomCode, { 'gameState/answers': { [bot.uid]: `${st.t}:${m.word}` } });
    }
  }

  function tick() {
    updateTimer();
    if (!state || !kit || !kit.amHost()) return;
    const st = state;
    if (st.phase === 'final') { if (now() >= (st.finalEnds || 0) && endedGid !== st.gid) { endedGid = st.gid; if (onEndRef) onEndRef(); } return; }
    if (st.phase !== 'play') return;
    botTurn(st);
    if (busy) return;
    const run = (kind, word) => { busy = true; endTurn(st, kind, word).finally(() => { busy = false; }); };
    if (!kit.live[st.turn]) { run('boom'); return; }   // اللاعب اللي عليه الدور خرج
    const raw = (st.answers || {})[st.turn];
    if (raw && String(raw).startsWith(`${st.t}:`)) {
      const word = String(raw).slice(String(st.t).length + 1);
      if (!checkWord(word, st.prompt, st.used)) { run('ok', word); return; }
      // كلمة مش مقبولة: نتجاهلها
      busy = true; writeRoom(roomCode, { 'gameState/answers': null }).finally(() => { busy = false; });
      return;
    }
    if (now() >= st.endsAt) run('boom');
  }

  function updateTimer() {
    const el = rootEl && rootEl.querySelector('#bm-timer');
    if (!el || !state || state.phase !== 'play') return;
    const left = Math.max(0, ((state.endsAt || 0) - now()) / 1000);
    el.textContent = `💣 ${Math.ceil(left)}`;
    el.style.color = left <= 3 ? 'var(--danger,#ef4444)' : '';
  }

  const nameOf = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  function boardHtml(st) {
    const ids = [...(st.order || []).filter(u => (st.lives || {})[u] > 0), ...(st.out || []).slice().reverse()].filter(u => kit.live[u]);
    return ids.map(u => `<div class="row justify-between" style="padding:5px 8px;border-radius:8px;${u === st.turn && st.phase === 'play' ? 'background:var(--primary);color:#fff;' : u === myUid ? 'background:var(--bg-elevated);' : ''}${(st.lives || {})[u] > 0 ? '' : 'opacity:.5;'}">
      <span>${u === st.turn && st.phase === 'play' ? '💣 ' : ''}${nameOf(u)}</span><span>${hearts((st.lives || {})[u] || 0)}</span></div>`).join('');
  }
  function lastHtml(st) {
    const l = st.last; if (!l) return '';
    return l.kind === 'ok' ? `<div class="small success">✅ ${nameOf(l.uid)}: ${esc(l.word)}</div>` : `<div class="small" style="color:var(--danger,#ef4444);">💥 القنبلة انفجرت في ${nameOf(l.uid)}</div>`;
  }
  function refreshLive() {
    const r = rootEl && rootEl.querySelector('#bm-rank'); if (r && kit) r.innerHTML = rankingHtml(kit, myUid);
  }

  function render() {
    const c = content();
    if (!c || !state || !kit) return;
    const st = state;

    if (st.phase === 'play') {
      const mine = st.turn === myUid;
      const sig = `p:${st.gid}:${st.t}:${JSON.stringify(st.lives || {})}`;
      if (c.dataset.sig === sig) return;
      const keep = c.querySelector('#bm-input') ? c.querySelector('#bm-input').value : '';
      c.dataset.sig = sig;
      c.innerHTML = `
        <div class="card center">
          <div class="row justify-between small muted"><span>${hearts((st.lives || {})[myUid] || 0)}</span><span id="bm-timer" style="font-size:18px;font-weight:700;"></span></div>
          <div style="font-size:42px;margin:8px 0;">💣</div>
          <div class="small muted">اكتب كلمة فيها الحرفين</div>
          <div style="font-size:44px;font-weight:800;letter-spacing:4px;margin:6px 0;color:var(--primary);">${esc(st.prompt)}</div>
          ${mine ? `
            <input id="bm-input" class="input" maxlength="20" placeholder="اكتب كلمتك بسرعة!" autocomplete="off" style="text-align:center;font-size:20px;">
            <p id="bm-err" class="small" style="color:var(--danger,#ef4444);min-height:18px;margin:6px 0 0;"></p>
            <button class="btn btn-primary btn-block" id="bm-send">إرسال</button>` : `<p class="muted">الدور على <strong>${nameOf(st.turn)}</strong>...</p>`}
          <div class="mt-sm">${lastHtml(st)}</div>
        </div>
        <div class="card mt-md"><div id="bm-board">${boardHtml(st)}</div></div>`;
      updateTimer();
      if (mine) {
        const inp = c.querySelector('#bm-input'), err = c.querySelector('#bm-err'), btn = c.querySelector('#bm-send');
        inp.value = keep; inp.focus();
        const send = async () => {
          const e = checkWord(inp.value, st.prompt, st.used);
          if (e) { err.textContent = e; return; }
          btn.disabled = true; err.textContent = '🔎 بتأكد من الكلمة...';
          const real = await isRealWord(normAr(inp.value));
          if (!real) { err.textContent = 'مش لاقي الكلمة دي في القاموس، جرّب كلمة تانية'; btn.disabled = false; return; }
          const { rtdb } = await initFirebase();
          const { ref, set } = await import(DB);
          await set(ref(rtdb, `rooms/${roomCode}/gameState/answers/${myUid}`), `${st.t}:${normAr(inp.value)}`);
        };
        btn.addEventListener('click', send);
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); send(); } });
      }
      return;
    }

    if (st.phase === 'final') {
      const sig = `f:${st.gid}`;
      if (c.dataset.sig === sig) { refreshLive(); return; }
      c.dataset.sig = sig;
      const rk = (st.ranking || []).filter(u => kit.live[u]);
      const rows = rk.map((u, i) => { const b = st.bonus && st.bonus[u];
        return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nameOf(u)}</span><span class="small">${hearts((st.lives || {})[u] || 0)} ${b ? `<strong style="color:var(--success);">+${b}</strong>` : ''}</span></div>`; }).join('');
      c.innerHTML = `
        <div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 خلصت اللعبة</h2>${(st.out || [])[0] && kit.live[st.out[0]] ? `<p style="font-size:18px;">الخسران: <strong>${nameOf(st.out[0])}</strong> 💥</p>` : ''}</div>
        <div class="card mt-md">${rows}</div>
        <div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="bm-rank"></div></div>`;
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
        if (!validState(st)) { if (kit.amHost()) startIfNeeded(stateRef, get, set); return; }
        state = st; render();
      });
      ticker = setInterval(tick, 500);
    },
    cleanup() { if (unsub) unsub(); clearInterval(ticker); if (kit) kit.dispose(); }
  };
}
