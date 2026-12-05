// زرار الإيقاف المؤقت 🛑: أي لاعب في اللعبة يقدر يوقفها، ومحدش يقدر يكمّلها غير القائد أو اللي وقّفها.
// الفكرة: "ساعة اللعبة" بتقف (kit.js بتخصم مدة الإيقاف من الوقت)، فكل المؤقتات في كل الألعاب بتقف لوحدها وبتكمّل من نفس المكان لما اللعبة تتكمّل.
// الحالة متخزنة في rooms/{الكود}/meta/pause = { by, byName, since, total } وكل اللاعبين بيسمعوها.
import { initFirebase } from '../firebase-config.js';
import { serverNow } from './presence.js';
import { pushOverlay } from './router.js';
import { gameClock } from '../games/kit.js';
import { getToolsRow } from './toolsbar.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function startPause(code, { getUid, isHost, getName, onExit, exitLabel }) {
  let st = {}, active = false, unsub = null, btn = null, bar = null, ov = null, dead = false, ref0 = null, setFn = null;

  // بيدوّر على الهيدر (العنصر العريض اللي فيه "ألعاب شيلا") عشان نحط الزرار تحته على الشمال من غير ما يعدّي الخط
  function findHeader() {
    const h = document.querySelector('header');
    if (h) return h;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) {
      if (n.nodeValue && n.nodeValue.includes('ألعاب شيلا')) {
        let el = n.parentElement;
        while (el && el.parentElement && el.parentElement !== document.body && el.getBoundingClientRect().width < window.innerWidth * 0.95) el = el.parentElement;
        return el;
      }
    }
    return null;
  }
  function ensureDom() {
    if (btn) return;
    if (!document.getElementById('pause-css')) {
      const st0 = document.createElement('style'); st0.id = 'pause-css';
      st0.textContent = '#pause-btn{height:38px;width:38px;border-radius:19px;border:1px solid rgba(255,255,255,.25);background:rgba(30,35,60,.92);color:#fff;font-size:17px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:0;padding:0;overflow:hidden;white-space:nowrap;transition:width .32s cubic-bezier(.34,1.56,.64,1),background .25s ease,border-color .25s ease,transform .12s ease}'
        + '#pause-btn:active{transform:scale(.9)}#pause-btn .ic{display:inline-block;transition:transform .32s cubic-bezier(.34,1.56,.64,1)}#pause-btn .tx{display:inline-block;max-width:0;opacity:0;font-size:14px;transition:max-width .32s ease,opacity .25s ease .05s,margin .32s ease}'
        + '#pause-btn.on{width:96px;background:#16a34a;border-color:#4ade80}#pause-btn.on.lock{background:#475569;border-color:#94a3b8}#pause-btn.on .ic{transform:rotate(360deg)}#pause-btn.on .tx{max-width:60px;opacity:1;margin-inline-start:6px}'
        + '#pause-bar{animation:pzIn .3s ease both}#pause-ov{transition:opacity .22s ease}#pause-ov>div{animation:pzPop .35s cubic-bezier(.34,1.56,.64,1) both}@keyframes pzIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}@keyframes pzPop{from{opacity:0;transform:scale(.8)}to{opacity:1;transform:none}}';
      document.head.appendChild(st0);
    }
    btn = document.createElement('button');
    btn.id = 'pause-btn'; btn.innerHTML = '<span class="ic">⏸</span><span class="tx"></span>'; btn.setAttribute('aria-label', 'إيقاف مؤقت');
        btn.addEventListener('click', () => { if (paused()) doResume(); else doPause(); });
    // شريط صغير تحت الهيدر على الشمال (الزرار جوه الصفحة، فمبيغطيش حاجة ومبيعدّيش الخط)
    bar = document.createElement('div');
    bar.id = 'pause-bar'; bar.style.cssText = 'display:none;';
    bar.appendChild(btn);
    getToolsRow().prepend(bar);
    ov = document.createElement('div');
    ov.id = 'pause-ov'; ov.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(5,8,20,.92);color:#fff;display:none;opacity:0;align-items:center;justify-content:center;text-align:center;padding:24px;direction:rtl;';
    document.body.appendChild(ov);
  }
  let rel = null;   // رجوع بتاع التليفون وهي واقفة: يكمّل اللعبة (لو ينفع)
  const paused = () => !!st.by;
  function apply(v) { st = v || {}; gameClock.total = Number(st.total) || 0; gameClock.since = st.by ? Number(st.since) || 0 : 0; paint(); }
  const canResume = () => paused() && (isHost() || st.by === getUid());

  function paint() {
    ensureDom();
    bar.style.display = active ? 'block' : 'none';
    const on = active && paused(), can = canResume();
    btn.className = on ? ('on' + (can ? '' : ' lock')) : '';
    btn.querySelector('.ic').textContent = on ? (can ? '▶' : '⏸') : '⏸';
    btn.querySelector('.tx').textContent = on ? (can ? 'كمّل' : 'واقفة') : '';
    if (active && paused()) {
      if (!rel) rel = pushOverlay(() => { rel = null; if (canResume()) doResume(); else paint(); });
      ov.style.display = 'flex'; requestAnimationFrame(() => { if (ov) ov.style.opacity = '1'; });
      ov.innerHTML = `<div><div style="font-size:60px;">⏸</div><h2 style="margin:10px 0;">اللعبة واقفة مؤقتًا</h2>
        <p style="opacity:.8;">${esc(st.byName || 'لاعب')} وقّفها</p>
        ${canResume() ? '<button id="pause-resume" style="margin-top:14px;padding:12px 28px;border-radius:12px;border:0;background:#22c55e;color:#fff;font-size:18px;cursor:pointer;">▶️ كمّل اللعبة</button>' : '<p style="opacity:.7;margin-top:12px;">مستنيين القائد أو اللي وقّفها يكمّل...</p>'}
        ${onExit ? '<div><button id="pause-exit" style="margin-top:12px;padding:10px 24px;border-radius:12px;border:1px solid rgba(255,255,255,.35);background:transparent;color:#fff;font-size:16px;cursor:pointer;">🚪 ' + esc(exitLabel ? exitLabel() : 'اخرج من اللعبة') + '</button></div>' : ''}</div>`;
      const ex = ov.querySelector('#pause-exit'); if (ex) ex.addEventListener('click', async () => { if (canResume()) { try { await doResume(); } catch (e) {} } onExit(); });
      const r = ov.querySelector('#pause-resume'); if (r) r.addEventListener('click', doResume);
    } else { if (rel) { const r = rel; rel = null; r(); } ov.style.opacity = '0'; ov.style.display = 'none'; }
  }
  async function doPause() {
    if (paused() || !active) return;
    const val = { by: getUid(), byName: String(getName() || 'لاعب').slice(0, 16), since: serverNow(), total: gameClock.total || 0 };
    apply(val);   // فوري عندي من غير ما أستنى السيرفر
    try { await setFn(ref0, val); } catch (e) { apply({ total: val.total }); }
  }
  async function doResume() {
    if (!canResume()) return;
    const total = (st.total || 0) + Math.max(0, serverNow() - (st.since || serverNow()));
    const prev = st; apply({ total });
    try { await setFn(ref0, { total }); } catch (e) { apply(prev); }
  }

  (async () => {
    try {
      const { rtdb } = await initFirebase(); const m = await import(DB); setFn = m.set;
      ref0 = m.ref(rtdb, `rooms/${code}/meta/pause`);
      if (dead) return;
      unsub = m.onValue(ref0, (snap) => {
        apply(snap.val() || {});
      });
    } catch (e) {}
  })();

  return {
    // بيتفعّل بس وقت ما اللعبة شغالة واللاعب جزء منها
    setActive(b) {
      active = !!b; paint();
      if (!active && paused() && isHost()) doResume();   // اللعبة خلصت وهي واقفة: القائد بيفك الإيقاف
    },
    dispose() {
      dead = true; if (rel) { const r = rel; rel = null; try { r(); } catch (e) {} } if (unsub) { try { unsub(); } catch (e) {} } if (bar) bar.remove(); if (ov) ov.remove(); btn = bar = ov = null;
      gameClock.since = 0; gameClock.total = 0;
    }
  };
}
