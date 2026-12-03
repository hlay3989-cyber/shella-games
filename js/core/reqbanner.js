// مستطيل بيطلع من جنب الشاشة لما حد يبعتلك طلب صداقة: صورته واسمه + قبول/رفض، 10 ثواني وبعدين يرجع مكانه
import { onFriendsChange, getUser, acceptRequest, removeFriendship } from './friends.js';
import { getUid } from './session.js';
import { renderAvatar, showToast } from './ui.js';
import { Sound, vibrate } from './sound.js';

const SHOW_MS = 10000;
const seen = new Set();
const queue = [];
let busy = false, started = false;

export function initReqBanner() {
  if (started) return; started = true;
  onFriendsChange((list) => {
    const me = getUid(); if (!me) return;
    // أي طلب اختفى أو اتقبل بنشيله من "اتشاف" عشان لو اتبعت تاني يظهر من غير ريفرش
    const pend = new Set(list.filter((f) => f.status === 'pending' && f.from !== me).map((f) => f.id));
    seen.forEach((id) => { if (!pend.has(id)) seen.delete(id); });
    list.forEach((f) => {
      if (f.status !== 'pending' || f.from === me || seen.has(f.id)) return;
      seen.add(f.id);
      if (Date.now() - (f.createdAt || 0) > 120000) return; // طلبات قديمة: مكانها شاشة الأصدقاء
      queue.push(f); next();
    });
  });
}

async function next() {
  if (busy || !queue.length) return; busy = true;
  const f = queue.shift();
  let u = null; try { u = await getUser(f.from); } catch (e) {}
  const el = document.createElement('div'); el.className = 'req-ban';
  el.innerHTML = `<div class="req-av">${u && u.name ? renderAvatar(u, 'avatar-md') : '<span class="req-q">👤</span>'}</div>
    <div class="req-tx"><b>${esc((u && u.name) || 'لاعب')}</b><span>باعتلك طلب صداقة</span></div>
    <button class="req-b ok" type="button" aria-label="قبول">✓</button><button class="req-b no" type="button" aria-label="رفض">✕</button>
    <i class="req-bar"></i>`;
  document.body.appendChild(el);
  void el.offsetWidth; el.classList.add('in'); Sound.click && Sound.click(); vibrate(20);
  el.querySelector('.req-bar').style.animationDuration = SHOW_MS + 'ms';
  let done = false;
  const out = () => { if (done) return; done = true; el.classList.remove('in'); el.classList.add('out'); setTimeout(() => { el.remove(); busy = false; next(); }, 800); };
  const t = setTimeout(out, SHOW_MS);
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('.req-b'); if (!b || done) return; clearTimeout(t); out();
    try {
      if (b.classList.contains('ok')) { await acceptRequest(f.id); showToast('بقيتوا أصدقاء 🎉', 'success'); }
      else { await removeFriendship(f.id); showToast('اترفض الطلب', 'info'); }
    } catch (err) { showToast('حصلت مشكلة، جرّب من شاشة الأصدقاء', 'error'); }
  });
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
