// زرار الإيقاف المؤقت 🛑: أي لاعب في اللعبة يقدر يوقفها، ومحدش يقدر يكمّلها غير القائد أو اللي وقّفها.
// الفكرة: "ساعة اللعبة" بتقف (kit.js بتخصم مدة الإيقاف من الوقت)، فكل المؤقتات في كل الألعاب بتقف لوحدها وبتكمّل من نفس المكان لما اللعبة تتكمّل.
// الحالة متخزنة في rooms/{الكود}/meta/pause = { by, byName, since, total } وكل اللاعبين بيسمعوها.
import { initFirebase } from '../firebase-config.js';
import { serverNow } from './presence.js';
import { gameClock } from '../games/kit.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function startPause(code, { getUid, isHost, getName }) {
  let st = {}, active = false, unsub = null, btn = null, ov = null, dead = false, ref0 = null, setFn = null;

  function ensureDom() {
    if (btn) return;
    btn = document.createElement('button');
    btn.id = 'pause-btn'; btn.textContent = '⏸'; btn.setAttribute('aria-label', 'إيقاف مؤقت');
    btn.style.cssText = 'position:fixed;bottom:calc(18px + env(safe-area-inset-bottom));right:16px;z-index:9000;width:52px;height:52px;box-shadow:0 4px 14px rgba(0,0,0,.45);border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(15,18,32,.85);color:#fff;font-size:22px;display:none;cursor:pointer;';
    btn.addEventListener('click', doPause);
    ov = document.createElement('div');
    ov.id = 'pause-ov'; ov.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(5,8,20,.92);color:#fff;display:none;align-items:center;justify-content:center;text-align:center;padding:24px;direction:rtl;';
    document.body.appendChild(btn); document.body.appendChild(ov);
  }
  const paused = () => !!st.by;
  const canResume = () => paused() && (isHost() || st.by === getUid());

  function paint() {
    ensureDom();
    btn.style.display = (active && !paused()) ? 'block' : 'none';
    if (active && paused()) {
      ov.style.display = 'flex';
      ov.innerHTML = `<div><div style="font-size:60px;">⏸</div><h2 style="margin:10px 0;">اللعبة واقفة مؤقتًا</h2>
        <p style="opacity:.8;">${esc(st.byName || 'لاعب')} وقّفها</p>
        ${canResume() ? '<button id="pause-resume" style="margin-top:14px;padding:12px 28px;border-radius:12px;border:0;background:#22c55e;color:#fff;font-size:18px;cursor:pointer;">▶️ كمّل اللعبة</button>' : '<p style="opacity:.7;margin-top:12px;">مستنيين القائد أو اللي وقّفها يكمّل...</p>'}</div>`;
      const r = ov.querySelector('#pause-resume'); if (r) r.addEventListener('click', doResume);
    } else ov.style.display = 'none';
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
      dead = true; if (unsub) { try { unsub(); } catch (e) {} } if (btn) btn.remove(); if (ov) ov.remove(); btn = ov = null;
      gameClock.since = 0; gameClock.total = 0;
    }
  };
}
