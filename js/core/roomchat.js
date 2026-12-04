// شات الأصدقاء جوه الغرفة: زرار فوق جنب "ألعاب شيلا"، بيفتح لوحة فيها أصدقاءك ومحادثاتهم من غير ما تخرج من الغرفة.
// (لوحة خفيفة: نصوص وإرسال. الصور والرسائل الصوتية بتتشاف في صفحة المحادثة الكاملة بعد ما تخرج.)
import { getUid } from './session.js';
import { pushOverlay } from './router.js';
import { renderAvatar } from './ui.js';
import { Sound } from './sound.js';
import { watchStatus, describe } from './friendstatus.js';
import { startCall } from './callui.js';
import { showToast } from './ui.js';
import { onFriendsChange, getFriendships, otherUid, getUser, sendMessage, subscribeMessages, markRead, unreadCount, hasLock } from './friends.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (t) => { try { return new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
let stOffs = [], release = null, btn = null, panel = null, inRoom = false, offList = null, offMsgs = null, openId = null;

function ensureBtn() {
  if (btn) return btn;
  const host = document.querySelector('.header-actions'); if (!host) return null;
  btn = document.createElement('button'); btn.type = 'button'; btn.className = 'icon-btn rc-btn'; btn.setAttribute('aria-label', 'الأصدقاء');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M17 14.2c2.2.2 3.8 1.7 4.2 4.3"/></svg><span class="rc-dot" hidden></span>';
  btn.style.display = 'none'; host.insertBefore(btn, host.firstChild);
  btn.addEventListener('click', () => { Sound.click && Sound.click(); panel ? close() : open(); });
  onFriendsChange(() => { const n = unreadCount(); const d = btn.querySelector('.rc-dot'); d.hidden = !n; });
  return btn;
}

function stClear() { stOffs.forEach((o) => { try { o(); } catch (e) { /* خلاص */ } }); stOffs = []; }
function stPaint(root, uid, v) { const d = describe(v); root.querySelectorAll(`[data-su="${uid}"]`).forEach((e) => { e.className = 'pdot ' + d.k; }); root.querySelectorAll(`[data-sx="${uid}"]`).forEach((e) => { e.textContent = d.text; }); }
function close(viaBack) {
  if (!panel) return; const p = panel; panel = null; openId = null;
  if (release) { const r = release; release = null; if (viaBack !== true) { try { r(); } catch (e) { /* خلاص */ } } }   // زرار الرجوع بيقفل الشات بس ومبيخرجش من الغرفة
  try { offList && offList(); offMsgs && offMsgs(); } catch (e) { /* خلاص */ } offList = offMsgs = null; stClear();
  p.classList.remove('in'); setTimeout(() => p.remove(), 280);
}

function open() {
  panel = document.createElement('div'); panel.className = 'rc-back';
  panel.innerHTML = '<div class="rc-sheet"><div class="rc-grip"></div><div class="rc-body" id="rc-body"></div></div>';
  document.body.appendChild(panel); void panel.offsetWidth; panel.classList.add('in');
  release = pushOverlay(() => close(true));
  panel.addEventListener('click', (e) => { if (e.target === panel) close(); });
  showList();
}

async function showList() {
  openId = null; try { offMsgs && offMsgs(); } catch (e) { /* خلاص */ } offMsgs = null; try { offList && offList(); } catch (e) { /* خلاص */ }
  const body = panel && panel.querySelector('#rc-body'); if (!body) return;
  const me = getUid(); let seq = 0;
  offList = onFriendsChange(async (fs) => {
    const my = ++seq; if (!panel || openId) return;
    const fr = fs.filter((f) => f.status === 'accepted').sort((a, b) => (b.lastAt || b.createdAt || 0) - (a.lastAt || a.createdAt || 0));
    const us = await Promise.all(fr.map((f) => getUser(otherUid(f, me)).catch(() => null)));
    if (my !== seq || !panel || openId) return;
    body.innerHTML = `<div class="rc-h"><b>👥 أصدقائي</b><button type="button" class="rc-x" aria-label="قفل">✕</button></div>` + (fr.length ? fr.map((f, i) => {
      const u = us[i] || { name: 'صديق' }, un = f.lastFrom && f.lastFrom !== me && (f.lastAt || 0) > ((f.read && f.read[me]) || 0);
      const ou = otherUid(f, me);
      return `<button type="button" class="rc-row" data-id="${f.id}">${renderAvatar(u, 'avatar-sm')}<span class="rc-nm"><b><i class="pdot" data-su="${ou}"></i>${esc(u.name)}</b><small data-sx="${ou}"></small><small>${esc(f.lastText || 'ابدأ الكلام')}</small></span>${un ? '<i class="rc-un"></i>' : ''}</button>`;
    }).join('') : '<div class="muted small center" style="padding:30px 0">لسه مفيش أصدقاء. ضيف من صفحة الأصدقاء.</div>');
    body.querySelector('.rc-x').addEventListener('click', close);
    stClear(); fr.forEach((f) => { const ou = otherUid(f, me); stOffs.push(watchStatus(ou, (v) => stPaint(body, ou, v))); });
    body.querySelectorAll('.rc-row').forEach((r) => r.addEventListener('click', () => showChat(r.dataset.id, us[fr.findIndex((f) => f.id === r.dataset.id)])));
  });
}

async function showChat(id, friend) {
  if (hasLock(id)) { const { showToast } = await import('./ui.js'); showToast('المحادثة دي بباسورد. افتحها من صفحة الأصدقاء بعد ما تخرج', 'info'); return; }
  try { offList && offList(); } catch (e) { /* خلاص */ } offList = null; openId = id;
  const body = panel && panel.querySelector('#rc-body'); if (!body) return; const me = getUid(); let peerSt;
  const ff = getFriendships().find((x) => x.id === id), peer = ff ? otherUid(ff, me) : '';
  stClear();
  body.innerHTML = `<div class="rc-h"><button type="button" class="rc-x" id="rc-bk" aria-label="رجوع">›</button><span style="flex:1;text-align:center;line-height:1.3"><b><i class="pdot" data-su="${peer}"></i>${esc((friend && friend.name) || 'صديق')}</b><br><small data-sx="${peer}" style="opacity:.7"></small></span><button type="button" class="rc-x" id="rc-call" aria-label="اتصل">📞</button><button type="button" class="rc-x" id="rc-cl" aria-label="قفل">✕</button></div>
    <div class="rc-msgs" id="rc-msgs"></div>
    <div class="rc-in"><input id="rc-i" class="input" maxlength="500" placeholder="اكتب رسالة..." autocomplete="off"><button type="button" class="btn btn-primary" id="rc-s">إرسال</button></div>`;
  if (peer) stOffs.push(watchStatus(peer, (v) => { peerSt = v; stPaint(body, peer, v); }));
  body.querySelector('#rc-call').addEventListener('click', () => {
    if (!peer) return; const d = describe(peerSt);
    if (d.k === 'off') { showToast('صاحبك مش فاتح الموقع دلوقتي، المكالمة مش هتوصله', 'info'); return; }
    close(); startCall(peer, id, friend || { name: 'صديق' });   // نقفل اللوحة عشان شاشة المكالمة تظهر، وإنت لسه في الغرفة
  });
  body.querySelector('#rc-bk').addEventListener('click', showList); body.querySelector('#rc-cl').addEventListener('click', close);
  const box = body.querySelector('#rc-msgs'), inp = body.querySelector('#rc-i');
  const send = async () => { const v = inp.value.trim(); if (!v) return; inp.value = ''; try { await sendMessage(id, v); } catch (e) { inp.value = v; } };
  body.querySelector('#rc-s').addEventListener('click', send); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  const cleared = () => { const f = getFriendships().find((x) => x.id === id); return (f && f.cleared && f.cleared[me]) || 0; };
  let first = true;
  offMsgs = await subscribeMessages(id, (msgs) => {
    const list = msgs.filter((m) => (m.at || 0) > cleared());
    const near = first || box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.innerHTML = list.length ? list.map((m) => {
      const t = m.deleted ? '🚫 رسالة محذوفة' : m.audio ? '🎤 رسالة صوتية' : m.img ? '📷 صورة' : esc(m.text);
      return `<div class="rc-m ${m.from === me ? 'me' : 'them'}"><div class="rc-t">${t}</div><div class="rc-tm">${hm(m.at)}</div></div>`;
    }).join('') : '<div class="muted small center" style="margin-top:30px">ابدأ الكلام 👋</div>';
    if (near) box.scrollTop = box.scrollHeight; first = false; markRead(id);
  });
}

export function initRoomChat() {
  const sync = (name) => { inRoom = name === 'room'; const b = ensureBtn(); if (b) b.style.display = inRoom ? '' : 'none'; if (!inRoom) close(true); };
  window.addEventListener('shella:route', (e) => sync(e.detail && e.detail.name));
  setTimeout(() => { try { const h = location.hash || ''; sync(/^#\/room\//.test(h) ? 'room' : ''); } catch (e) { /* خلاص */ } }, 600);
}
