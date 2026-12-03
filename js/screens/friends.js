// شاشة الأصدقاء: كودك، إضافة صديق، الطلبات، وقايمة الأصدقاء
import { navigate, setCleanup } from '../core/router.js';
import { getProfile, getUid } from '../core/session.js';
import { renderAvatar, showToast, showModal } from '../core/ui.js';
import { Sound } from '../core/sound.js';
import { watchStatus, describe, isHidden, setHidden } from '../core/friendstatus.js';
import { hasLock, onFriendsChange, startFriends, ensureFriendCode, findByCode, getUser, sendRequest, acceptRequest, removeFriendship, otherUid, relationWith } from '../core/friends.js';

const cache = new Map();
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function user(uid) { if (!cache.has(uid)) cache.set(uid, getUser(uid).catch(() => null)); return cache.get(uid); }
function ago(t) { if (!t) return ''; const d = new Date(t); return d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }); }

export async function renderFriends(root) {
  startFriends();
  const me = getUid(), prof = getProfile();
  root.innerHTML = `
    <h1 class="page-title">الأصدقاء 👥</h1>
    <div class="card fr-code">
      <div class="muted small">كود الصداقة بتاعك</div>
      <div class="fr-code-val" id="fr-code">${esc((prof && prof.friendCode) || '......')}</div>
      <div class="row" style="gap:8px;justify-content:center">
        <button class="btn btn-secondary btn-sm" id="fr-copy" style="min-height:40px">نسخ</button>
        <button class="btn btn-secondary btn-sm" id="fr-share" style="min-height:40px">مشاركة</button>
      </div>
    </div>
    <div class="card">
      <div class="st-lbl">أضف صديق بالكود</div>
      <div class="row" style="gap:8px">
        <input id="fr-input" class="input" maxlength="6" placeholder="ABC123" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:4px;text-align:center;font-weight:800">
        <button class="btn btn-primary" id="fr-find" style="min-width:84px">بحث</button>
      </div>
      <div id="fr-found"></div>
    </div>
    <div id="fr-reqs"></div>
    <div id="fr-list"></div>
    <div class="card fr-vis"><div class="fr-vis-t">👁 أظهر حالتي لأصدقائي<div class="muted small">متصل الآن / آخر ظهور. لو قفلتها مش هتشوف حالتهم برضه.</div></div><button class="btn btn-secondary btn-sm" id="fr-hide" type="button"></button></div>`;
  const hb = root.querySelector('#fr-hide'); const paintHide = () => { hb.textContent = isHidden() ? 'مقفول' : 'شغّال'; hb.classList.toggle('btn-primary', !isHidden()); };
  paintHide(); hb.addEventListener('click', () => { setHidden(!isHidden()); paintHide(); renderStatus(); });
  const q = (s) => root.querySelector(s);

  ensureFriendCode().then((c) => { if (c && q('#fr-code')) q('#fr-code').textContent = c; });
  q('#fr-copy').addEventListener('click', async () => { const c = q('#fr-code').textContent; try { await navigator.clipboard.writeText(c); showToast('اتنسخ الكود!', 'success'); } catch (e) {} });
  q('#fr-share').addEventListener('click', async () => {
    const c = q('#fr-code').textContent; const text = `ضيفني في ألعاب شيلا! كود الصداقة بتاعي: ${c}`;
    if (navigator.share) { try { await navigator.share({ text }); } catch (e) {} } else { try { await navigator.clipboard.writeText(text); showToast('اتنسخت الرسالة', 'success'); } catch (e) {} }
  });

  q('#fr-find').addEventListener('click', async () => {
    const box = q('#fr-found'); box.innerHTML = '<div class="muted small mt-sm">بندوّر...</div>';
    try {
      const u = await findByCode(q('#fr-input').value);
      if (u.uid === me) { box.innerHTML = '<div class="muted small mt-sm">ده الكود بتاعك 😄</div>'; return; }
      cache.set(u.uid, Promise.resolve(u));
      const st = relationWith(u.uid).state;
      box.innerHTML = `<div class="fr-row mt-sm">${renderAvatar(u, 'avatar-sm')}<div class="fr-name">${esc(u.name)}</div>
        ${st === 'none' ? '<button class="btn btn-primary btn-sm" id="fr-send" style="min-height:40px">إرسال طلب</button>' : `<span class="muted small">${st === 'friends' ? 'صديقك ✅' : st === 'sent' ? 'الطلب اتبعت' : 'بعتلك طلب'}</span>`}</div>`;
      q('#fr-send')?.addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try { await sendRequest(u.uid); Sound.click(); showToast('اتبعت الطلب ✅', 'success'); box.innerHTML = ''; q('#fr-input').value = ''; }
        catch (err) { showToast(err.message || 'مقدرناش نبعت الطلب', 'error'); e.currentTarget.disabled = false; }
      });
    } catch (e) { box.innerHTML = `<div class="small mt-sm" style="color:var(--danger)">${esc(e.message)}</div>`; }
  });

  let rendering = 0, offs = [];
  const paintOne = (uid, v) => {
    const d = isHidden() ? { k: 'none', text: '' } : describe(v);
    root.querySelectorAll(`[data-su="${uid}"]`).forEach((e) => { e.className = 'pdot ' + d.k; });
    root.querySelectorAll(`[data-sx="${uid}"]`).forEach((e) => { e.textContent = d.text; });
  };
  const vals = {};
  function renderStatus() { Object.keys(vals).forEach((u) => paintOne(u, vals[u])); }
  function watchAll(uids) { offs.forEach((o) => o()); offs = uids.map((u) => watchStatus(u, (v) => { vals[u] = v; paintOne(u, v); })); }
  const tick = setInterval(renderStatus, 30000);
  const off = onFriendsChange(async (fs) => {
    const my = ++rendering;
    const incoming = fs.filter((f) => f.status === 'pending' && f.from !== me);
    const sent = fs.filter((f) => f.status === 'pending' && f.from === me);
    const friends = fs.filter((f) => f.status === 'accepted').sort((a, b) => (b.lastAt || b.createdAt || 0) - (a.lastAt || a.createdAt || 0));
    const all = await Promise.all([...incoming, ...sent, ...friends].map(async (f) => [f.id, await user(otherUid(f, me))]));
    if (my !== rendering || !root.isConnected) return;
    const U = Object.fromEntries(all);
    const row = (f, right, click) => { const u = U[f.id] || { name: '؟' }; return `<div class="fr-row ${click ? 'tap' : ''}" data-id="${f.id}">${renderAvatar(u, 'avatar-sm')}<div class="fr-main"><div class="fr-name">${f.status === 'accepted' ? `<span class="pdot" data-su="${otherUid(f, me)}"></span>` : ''}${esc(u.name)}</div>${f.status === 'accepted' ? `<div class="fr-st" data-sx="${otherUid(f, me)}"></div>` : ''}${hasLock(f.id) ? '<div class="fr-last">🔒 محادثة مقفولة</div>' : f.lastText ? `<div class="fr-last">${f.lastFrom === me ? 'أنت: ' : ''}${esc(f.lastText)}</div>` : ''}</div>${right}</div>`; };
    q('#fr-reqs').innerHTML = (incoming.length ? `<div class="st-sec">طلبات صداقة (${incoming.length})</div><div class="card st-list">${incoming.map((f) => row(f, `<button class="btn btn-primary btn-sm fr-acc" data-id="${f.id}" style="min-height:38px">قبول</button><button class="btn btn-secondary btn-sm fr-rej" data-id="${f.id}" style="min-height:38px">رفض</button>`)).join('')}</div>` : '')
      + (sent.length ? `<div class="st-sec">في انتظار الموافقة</div><div class="card st-list">${sent.map((f) => row(f, `<button class="btn btn-secondary btn-sm fr-rej" data-id="${f.id}" style="min-height:38px">إلغاء</button>`)).join('')}</div>` : '');
    q('#fr-list').innerHTML = `<div class="st-sec">أصدقائي (${friends.length})</div>` + (friends.length
      ? `<div class="card st-list">${friends.map((f) => { const un = f.lastFrom && f.lastFrom !== me && f.lastAt > ((f.read && f.read[me]) || 0); return row(f, `${un ? '<span class="fr-dot">جديد</span>' : '<span class="muted">‹</span>'}`, true); }).join('')}</div>`
      : '<div class="card soon-card"><div class="big">🤝</div><p class="muted small">لسه مفيش أصدقاء. ضيف صاحبك بالكود، أو من جوه الغرفة.</p></div>');
    root.querySelectorAll('.fr-acc').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await acceptRequest(b.dataset.id); Sound.win && Sound.win(); showToast('بقيتوا أصدقاء 🎉', 'success'); } catch (e) { showToast('حصل خطأ', 'error'); b.disabled = false; } }));
    root.querySelectorAll('.fr-rej').forEach((b) => b.addEventListener('click', async () => { try { await removeFriendship(b.dataset.id); } catch (e) { showToast('حصل خطأ', 'error'); } }));
    watchAll(friends.map((f) => otherUid(f, me)));
    root.querySelectorAll('#fr-list .fr-row.tap').forEach((r) => r.addEventListener('click', () => { Sound.click(); navigate('dm', { id: r.dataset.id }); }));
  });
  setCleanup(() => { off(); offs.forEach((o) => o()); clearInterval(tick); });
}
