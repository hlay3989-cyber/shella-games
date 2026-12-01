// زرار الإيقاف المؤقت 🛑: أي لاعب في اللعبة يقدر يوقفها، ومحدش يقدر يكمّلها غير القائد أو اللي وقّفها.
// الفكرة: "ساعة اللعبة" بتقف (kit.js بتخصم مدة الإيقاف من الوقت)، فكل المؤقتات في كل الألعاب بتقف لوحدها وبتكمّل من نفس المكان لما اللعبة تتكمّل.
// الحالة متخزنة في rooms/{الكود}/meta/pause = { by, byName, since, total } وكل اللاعبين بيسمعوها.
import { initFirebase } from '../firebase-config.js';
import { serverNow } from './presence.js';
import { gameClock } from '../games/kit.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function startPause(code, { getUid, isHost, getName }) {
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
      st0.textContent = '#pause-btn{transition:transform .15s ease,background .2s ease,opacity .2s ease}#pause-btn:active{transform:scale(.88)}#pause-bar{animation:pzIn .25s ease both}#pause-ov{transition:opacity .25s ease}@keyframes pzIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}';
      document.head.appendChild(st0);
    }
    btn = document.createElement('button');
    btn.id = 'pause-btn'; btn.textContent = '⏸'; btn.setAttribute('aria-label', 'إيقاف مؤقت');
    btn.style.cssText = 'width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(30,35,60,.9);color:#fff;font-size:17px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;';
    btn.addEventListener('click', doPause);
    // شريط صغير تحت الهيدر على الشمال (الزرار جوه الصفحة، فمبيغطيش حاجة ومبيعدّيش الخط)
    bar = document.createElement('div');
    bar.id = 'pause-bar'; bar.style.cssText = 'display:none;direction:ltr;justify-content:flex-start;padding:6px 12px 0;';
    bar.appendChild(btn);
    const hd = findHeader();
    if (hd && hd.parentElement) hd.insertAdjacentElement('afterend', bar);
    else { bar.style.cssText += 'position:fixed;top:150px;left:0;z-index:9000;'; document.body.appendChild(bar); }
    ov = document.createElement('div');
    ov.id = 'pause-ov'; ov.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(5,8,20,.92);color:#fff;display:none;opacity:0;align-items:center;justify-content:center;text-align:center;padding:24px;direction:rtl;';
    document.body.appendChild(ov);
  }
  const paused = () => !!st.by;
  const canResume = () => paused() && (isHost() || st.by === getUid());

  function paint() {
    ensureDom();
    bar.style.display = (active && !paused()) ? 'flex' : 'none';
    if (active && paused()) {
      ov.style.display = 'flex'; requestAnimationFrame(() => { if (ov) ov.style.opacity = '1'; });
      ov.innerHTML = `<div><div style="font-size:60px;">⏸</div><h2 style="margin:10px 0;">اللعبة واقفة مؤقتًا</h2>
        <p style="opacity:.8;">${esc(st.byName || 'لاعب')} وقّفها</p>
        ${canResume() ? '<button id="pause-resume" style="margin-top:14px;padding:12px 28px;border-radius:12px;border:0;background:#22c55e;color:#fff;font-size:18px;cursor:pointer;">▶️ كمّل اللعبة</button>' : '<p style="opacity:.7;margin-top:12px;">مستنيين القائد أو اللي وقّفها يكمّل...</p>'}</div>`;
      const r = ov.querySelector('#pause-resume'); if (r) r.addEventListener('click', doResume);
    } else { ov.style.opacity = '0'; ov.style.display = 'none'; }
  }
  async function doPause() {
    if (paused() || !active) return;
    btn.disabled = true; setTimeout(() => { if (btn) btn.disabled = false; }, 1200);
    try { await setFn(ref0, { by: getUid(), byName: String(getName() || 'لاعب').slice(0, 16), since: serverNow(), total: gameClock.total || 0 }); } catch (e) {}
  }
  async function doResume() {
    if (!canResume()) return;
    const total = (st.total || 0) + Math.max(0, serverNow() - (st.since || serverNow()));
    try { await setFn(ref0, { total }); } catch (e) {}
  }

  (async () => {
    try {
      const { rtdb } = await initFirebase(); const m = await import(DB); setFn = m.set;
      ref0 = m.ref(rtdb, `rooms/${code}/meta/pause`);
      if (dead) return;
      unsub = m.onValue(ref0, (snap) => {
        st = snap.val() || {};
        gameClock.total = Number(st.total) || 0; gameClock.since = st.by ? Number(st.since) || 0 : 0;
        paint();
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
      dead = true; if (unsub) { try { unsub(); } catch (e) {} } if (bar) bar.remove(); if (ov) ov.remove(); btn = bar = ov = null;
      gameClock.since = 0; gameClock.total = 0;
    }
  };
}
