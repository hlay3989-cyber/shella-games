// الشات الخاص مع صديق
import { navigate, setCleanup } from '../core/router.js';
import { getUid } from '../core/session.js';
import { renderAvatar, showToast, showModal } from '../core/ui.js';
import { Sound } from '../core/sound.js';
import { startFriends, onFriendsChange, getFriendships, otherUid, getUser, sendMessage, subscribeMessages, markRead, removeFriendship, deleteMessage } from '../core/friends.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (t) => { try { return new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };

export async function renderDm(root, params) {
  const id = params && params.id;
  if (!id) { navigate('friends', {}, { replace: true }); return; }
  const me = getUid();
  root.innerHTML = '<div class="skeleton" style="height:60px"></div>';
  startFriends();
  let f = getFriendships().find((x) => x.id === id);
  for (let i = 0; i < 25 && !f; i++) { await new Promise((r) => setTimeout(r, 200)); f = getFriendships().find((x) => x.id === id); }
  if (!f || f.status !== 'accepted') { showToast('المحادثة مش متاحة', 'info'); navigate('friends', {}, { replace: true }); return; }
  const friend = (await getUser(otherUid(f, me))) || { name: 'صديق' };

  root.innerHTML = `
    <div class="dm-head">
      <button class="icon-btn" id="dm-back" type="button" aria-label="رجوع">›</button>
      ${renderAvatar(friend, 'avatar-sm')}
      <div class="dm-title">${esc(friend.name)}</div>
      <button class="icon-btn" id="dm-menu" type="button" aria-label="المزيد">⋯</button>
    </div>
    <div class="dm-msgs" id="dm-msgs"></div>
    <form class="dm-bar" id="dm-form" autocomplete="off">
      <input class="input" id="dm-in" maxlength="500" placeholder="اكتب رسالة..." enterkeyhint="send">
      <button class="dm-send" type="submit" aria-label="إرسال">➤</button>
    </form>`;
  const box = root.querySelector('#dm-msgs'), inp = root.querySelector('#dm-in');
  root.querySelector('#dm-back').addEventListener('click', () => navigate('friends'));
  root.querySelector('#dm-menu').addEventListener('click', async () => {
    const ok = await showModal({ title: 'إلغاء الصداقة', message: `تلغي صداقتك مع ${friend.name}؟ الرسائل هتتقفل.`, confirmText: 'إلغاء الصداقة', danger: true });
    if (ok) { try { await removeFriendship(id); navigate('friends', {}, { replace: true }); } catch (e) { showToast('حصل خطأ', 'error'); } }
  });

  let first = true;
  const unsubMsgs = await subscribeMessages(id, (msgs) => {
    const near = first || box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    box.innerHTML = msgs.length ? msgs.map((m) => `<div class="dm-m ${m.from === me ? 'me' : 'them'}" data-id="${m.id}" data-mine="${m.from === me ? 1 : 0}"><div class="dm-t">${esc(m.text)}</div><div class="dm-time">${hm(m.at)}</div></div>`).join('')
      : '<div class="muted small center" style="margin-top:40px">ابدأ الكلام مع ' + esc(friend.name) + ' 👋</div>';
    if (near) box.scrollTop = box.scrollHeight;
    first = false; markRead(id);
  });
  const offF = onFriendsChange((fs) => { if (!fs.find((x) => x.id === id) && root.isConnected) { showToast('الصداقة اتلغت', 'info'); navigate('friends', {}, { replace: true }); } });
  setCleanup(() => { try { unsubMsgs && unsubMsgs(); } catch (e) {} offF(); });

  box.addEventListener('click', async (e) => {
    const m = e.target.closest('.dm-m'); if (!m || m.dataset.mine !== '1') return;
    const ok = await showModal({ title: 'مسح الرسالة', message: 'تمسح الرسالة دي؟', confirmText: 'مسح', danger: true });
    if (ok) { try { await deleteMessage(id, m.dataset.id); } catch (err) { showToast('مقدرناش نمسحها', 'error'); } }
  });
  root.querySelector('#dm-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const t = inp.value.trim(); if (!t) return;
    inp.value = ''; Sound.click();
    try { await sendMessage(id, t); } catch (err) { inp.value = t; showToast('الرسالة ماتبعتتش، جرّب تاني', 'error'); }
  });
}
