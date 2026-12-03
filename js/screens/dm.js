// الشات الخاص مع صديق
import { navigate, setCleanup } from '../core/router.js';
import { getUid } from '../core/session.js';
import { renderAvatar, showToast, showModal } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';
import { hasLock, setLock, checkLock, removeLock, editMessage, deleteWithMark, clearChatForMe, deleteAllMine, cleanupMine, startFriends, onFriendsChange, getFriendships, otherUid, getUser, sendMessage, subscribeMessages, markRead, removeFriendship, deleteMessage } from '../core/friends.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (t) => { try { return new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };

const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const MAX_SEC = 30, MAX_CHARS = 115000;
let curAudio = null;
const unlocked = new Set(); // المحادثات اللي اتفتحت بالباسورد (بتتقفل تاني لما تخرج)
function wireVoice(v, m) {
  const btn = v.querySelector('.dm-vp'), bar = v.querySelector('.dm-vbar i'), tm = v.querySelector('.dm-vt');
  let a = null; const total = m.dur || 1;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!a) {
      a = new Audio(m.audio);
      a.addEventListener('timeupdate', () => { bar.style.width = Math.min(100, a.currentTime / total * 100) + '%'; tm.textContent = fmt(a.currentTime); });
      a.addEventListener('ended', () => { btn.textContent = '▶'; bar.style.width = '0'; tm.textContent = fmt(total); });
      a.addEventListener('pause', () => { btn.textContent = '▶'; });
      a.addEventListener('play', () => { btn.textContent = '⏸'; });
      a.addEventListener('error', () => { showToast('مقدرتش أشغّل الصوت', 'error'); btn.textContent = '▶'; });
    }
    if (a.paused) { if (curAudio && curAudio !== a) { try { curAudio.pause(); } catch (err) {} } curAudio = a; a.play().catch(() => showToast('مقدرتش أشغّل الصوت', 'error')); } else a.pause();
  });
}
// بيصغّر الصورة (أقصى 900px) ويضغطها JPEG لحد ما تبقى أقل من حوالي 95 كيلوبايت
async function shrink(file) {
  const bmp = await (window.createImageBitmap ? createImageBitmap(file) : new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }));
  let side = 900, q = 0.7;
  for (let i = 0; i < 6; i++) {
    const sc = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length <= 120000) return url;
    side = Math.round(side * 0.8); q = Math.max(0.4, q - 0.08);
  }
  throw new Error('big');
}
function micErr(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'PermissionDeniedError') return 'المايك متقفل للموقع. من إعدادات المتصفح اسمح بالميكروفون';
  if (n === 'NotFoundError') return 'مفيش ميكروفون شغال على جهازك';
  return 'المايك مش شغال';
}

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

  if (hasLock(id) && !unlocked.has(id)) {
    root.innerHTML = `<div class="dm-lock"><div class="dm-lock-ico">🔒</div><h3>المحادثة مقفولة</h3><p class="muted small">اكتب الباسورد عشان تفتح محادثتك مع ${esc(friend.name)}</p>
      <input class="input" id="lk-in" type="password" autocomplete="off" placeholder="الباسورد" style="text-align:center;letter-spacing:4px;max-width:260px;margin:0 auto">
      <button class="btn btn-primary" id="lk-go" style="margin-top:12px;min-width:160px">فتح</button>
      <button class="btn btn-block" id="lk-back" style="margin-top:6px;color:var(--text-muted)">رجوع</button></div>`;
    const inp0 = root.querySelector('#lk-in');
    const tryOpen = async () => {
      if (await checkLock(id, inp0.value)) { unlocked.add(id); renderDm(root, params); }
      else { showToast('الباسورد غلط', 'error'); inp0.value = ''; inp0.classList.remove('shake'); void inp0.offsetWidth; inp0.classList.add('shake'); }
    };
    root.querySelector('#lk-go').addEventListener('click', tryOpen);
    inp0.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryOpen(); });
    root.querySelector('#lk-back').addEventListener('click', () => navigate('friends'));
    setTimeout(() => inp0.focus(), 200);
    return;
  }

  root.innerHTML = `
    <div class="dm-head">
      <button class="icon-btn" id="dm-back" type="button" aria-label="رجوع">›</button>
      ${renderAvatar(friend, 'avatar-sm')}
      <div class="dm-title">${esc(friend.name)}</div>
      <button class="icon-btn" id="dm-menu" type="button" aria-label="المزيد">⋯</button>
    </div>
    <div class="dm-msgs" id="dm-msgs"></div>
    <form class="dm-bar" id="dm-form" autocomplete="off">
      <div class="dm-replybar" id="dm-rb" hidden><div class="dm-rq" id="dm-rq"></div><button class="dm-x" id="dm-rbx" type="button" aria-label="إلغاء الرد">✕</button></div>
      <button class="dm-send dm-cam" id="dm-cam" type="button" aria-label="صورة">📷</button><input type="file" id="dm-file" accept="image/*" hidden>
      <input class="input" id="dm-in" maxlength="500" placeholder="اكتب رسالة..." enterkeyhint="send">
      <button class="dm-send" id="dm-go" type="submit" aria-label="إرسال" hidden>➤</button>
      <button class="dm-send dm-mic" id="dm-mic" type="button" aria-label="تسجيل صوتي">🎤</button>
      <div class="dm-rec" id="dm-rec" hidden><button class="dm-x" id="dm-rx" type="button" aria-label="إلغاء">🗑</button><span class="dm-rdot"></span><span id="dm-rt">0:00</span><span class="muted small" style="flex:1">بيسجّل...</span><button class="dm-send" id="dm-rs" type="button" aria-label="إرسال التسجيل">➤</button></div>
    </form>`;
  const box = root.querySelector('#dm-msgs'), inp = root.querySelector('#dm-in');
  root.querySelector('#dm-back').addEventListener('click', () => navigate('friends'));
  // نافذة اختيارات صغيرة من تحت
  function choose(title, buttons) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'sheet-back';
      wrap.innerHTML = `<div class="sheet"><div class="sheet-grip"></div>${title ? `<div style="font-weight:800;margin:0 0 10px;text-align:center">${esc(title)}</div>` : ''}${buttons.map((b) => `<button class="btn ${b.danger ? 'btn-danger' : 'btn-secondary'} btn-block" data-a="${b.a}" style="margin-top:8px;min-height:48px">${b.label}</button>`).join('')}<button class="btn btn-block" data-a="" style="margin-top:8px;min-height:44px;color:var(--text-muted)">إلغاء</button></div>`;
      const done = (v) => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 280); resolve(v); };
      wrap.addEventListener('click', (e) => { if (e.target === wrap) return done(null); const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a || null); });
      document.getElementById('modals').appendChild(wrap); requestAnimationFrame(() => wrap.classList.add('in'));
    });
  }
  function askPw() {
    const wrap = document.createElement('div'); wrap.className = 'sheet-back';
    wrap.innerHTML = `<div class="sheet"><div class="sheet-grip"></div><div style="font-weight:800;margin-bottom:6px;text-align:center">باسورد المحادثة</div>
      <p class="hint center" style="margin-bottom:8px">الباسورد محفوظ على جهازك بس. لو نسيته أو مسحت بيانات المتصفح هتتشال ومحدش يقدر يرجّعه.</p>
      <input class="input" id="pw1" type="password" autocomplete="off" placeholder="الباسورد (4 حروف/أرقام على الأقل)" style="margin-bottom:8px">
      <input class="input" id="pw2" type="password" autocomplete="off" placeholder="اكتبه تاني للتأكيد">
      <button class="btn btn-primary btn-block" data-x="ok" style="margin-top:10px">🔒 حفظ</button>
      <button class="btn btn-block" data-x="no" style="margin-top:6px;color:var(--text-muted)">إلغاء</button></div>`;
    const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 280); };
    wrap.addEventListener('click', async (e) => {
      if (e.target === wrap) return close();
      const b = e.target.closest('[data-x]'); if (!b) return;
      if (b.dataset.x === 'no') return close();
      const p1 = wrap.querySelector('#pw1').value, p2 = wrap.querySelector('#pw2').value;
      if (p1.length < 4) { showToast('الباسورد لازم 4 على الأقل', 'info'); return; }
      if (p1 !== p2) { showToast('الباسورد مش متطابق', 'error'); return; }
      try { await setLock(id, p1); unlocked.add(id); showToast('اتقفلت المحادثة بالباسورد 🔒', 'success'); close(); } catch (err) { showToast('مقدرناش نحفظه', 'error'); }
    });
    document.getElementById('modals').appendChild(wrap); requestAnimationFrame(() => wrap.classList.add('in'));
  }
  root.querySelector('#dm-menu').addEventListener('click', async () => {
    const a = await choose(friend.name, [
      { a: 'clear', label: '🧹 مسح الشات عندي (هو يفضل شايفه)' },
      { a: 'mine', label: '🗑 مسح كل رسايلي عند الاتنين', danger: true },
      { a: 'lock', label: hasLock(id) ? '🔐 تغيير / إزالة باسورد الشات' : '🔒 تعيين باسورد للشات' },
      { a: 'unfriend', label: '🚫 إلغاء الصداقة', danger: true }
    ]);
    if (a === 'clear') {
      if (await showModal({ title: 'مسح الشات عندك', message: 'هتفضل المحادثة فاضية عندك بس. وصاحبك هيفضل شايف كل حاجة.', confirmText: 'مسح' })) { try { await clearChatForMe(id); showToast('اتمسح الشات عندك', 'success'); } catch (e) { showToast('حصل خطأ', 'error'); } }
    } else if (a === 'mine') {
      if (await showModal({ title: 'مسح كل رسايلك', message: 'كل رسايلك (نص وصور وصوت) هتتمسح عندك وعند صاحبك، ومفيش رجوع. تكمل؟', confirmText: 'امسح الكل', danger: true })) { try { const n = await deleteAllMine(id); showToast(`اتمسح ${n} رسالة`, 'success'); } catch (e) { console.warn(e); showToast('حصل خطأ', 'error'); } }
    } else if (a === 'lock') {
      if (hasLock(id)) {
        const k = await choose('باسورد الشات', [{ a: 'change', label: '✏️ تغيير الباسورد' }, { a: 'remove', label: '🔓 إزالة الباسورد', danger: true }]);
        if (k === 'remove') { removeLock(id); unlocked.delete(id); showToast('اتشال الباسورد', 'success'); }
        else if (k === 'change') askPw();
      } else askPw();
    } else if (a === 'unfriend') {
      if (await showModal({ title: 'إلغاء الصداقة', message: `تلغي صداقتك مع ${friend.name}؟ الرسائل هتتقفل.`, confirmText: 'إلغاء الصداقة', danger: true })) { try { await removeFriendship(id); navigate('friends', {}, { replace: true }); } catch (e) { showToast('حصل خطأ', 'error'); } }
    }
  });

  const nameOf = (uid) => (uid === me ? 'أنت' : friend.name);
  const snip = (m) => (m.audio ? '🎤 رسالة صوتية' : m.img && (!m.text || m.text === '📷 صورة') ? '📷 صورة' : String(m.text || '').slice(0, 80));
  const bubble = (m) => m.deleted ? `<div class="dm-m ${m.from === me ? 'me' : 'them'} gone" data-id="${m.id}" data-mine="0"><div class="dm-t dm-exp">🚫 رسالة محذوفة</div><div class="dm-time">${hm(m.at)}</div></div>` : `<div class="dm-m ${m.from === me ? 'me' : 'them'}" data-id="${m.id}" data-mine="${m.from === me ? 1 : 0}">
    ${m.reply ? `<div class="dm-quote" data-go="${esc(m.reply.id)}"><b>${esc(nameOf(m.reply.from))}</b><span>${esc(m.reply.text)}</span></div>` : ''}
    ${m.img ? `<img class="dm-img" src="${m.img}" alt="صورة" loading="lazy">` : ''}
    ${m.audio ? `<div class="dm-voice" data-i="${m.id}"><button class="dm-vp" type="button">▶</button><div class="dm-vbar"><i></i></div><span class="dm-vt">${fmt(m.dur)}</span></div>`
      : (m.expired ? `<div class="dm-t dm-exp">${esc(m.text)}</div>` : m.img && (!m.text || m.text === '📷 صورة') ? '' : `<div class="dm-t">${esc(m.text)}</div>`)}
    <div class="dm-time">${m.edited ? '✏️ معدّلة · ' : ''}${hm(m.at)}</div></div>`;
  const clearedAt = () => { const ff = getFriendships().find((x) => x.id === id); return (ff && ff.cleared && ff.cleared[me]) || 0; };
  let raw = [], lastCl = clearedAt();
  let all = [], replyTo = null;

  let first = true;
  function paint() {
    const msgs = raw.filter((m) => (m.at || 0) > clearedAt());
    all = msgs;
    const near = first || box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    box.innerHTML = msgs.length ? msgs.map(bubble).join('')
      : '<div class="muted small center" style="margin-top:40px">ابدأ الكلام مع ' + esc(friend.name) + ' 👋</div>';
    box.querySelectorAll('.dm-voice').forEach((v) => { const m = msgs.find((x) => x.id === v.dataset.i); if (m) wireVoice(v, m); });
    if (near) box.scrollTop = box.scrollHeight;
    first = false; markRead(id);
  }
  const unsubMsgs = await subscribeMessages(id, (msgs) => { raw = msgs; paint(); });
  setTimeout(() => cleanupMine(id), 4000);
  const offF = onFriendsChange((fs) => { const cl = clearedAt(); if (cl !== lastCl) { lastCl = cl; paint(); } if (!fs.find((x) => x.id === id) && root.isConnected) { showToast('الصداقة اتلغت', 'info'); navigate('friends', {}, { replace: true }); } });
  setCleanup(() => { unlocked.delete(id); try { unsubMsgs && unsubMsgs(); } catch (e) {} offF(); try { if (curAudio) curAudio.pause(); } catch (e) {} if (rec) { rec.send = false; try { rec.mr.stop(); } catch (e) {} } });

  // ----- رد على رسالة / مسح / عرض الصورة -----
  const rb = root.querySelector('#dm-rb'), rq = root.querySelector('#dm-rq');
  function setReply(m) {
    replyTo = m ? { id: m.id, from: m.from, text: snip(m).slice(0, 80) } : null;
    rb.hidden = !replyTo; rq.innerHTML = replyTo ? `<b>${esc(nameOf(replyTo.from))}</b><span>${esc(replyTo.text)}</span>` : '';
    if (replyTo) inp.focus();
  }
  root.querySelector('#dm-rbx').addEventListener('click', () => setReply(null));
  function askEdit(oldText) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'sheet-back';
      wrap.innerHTML = `<div class="sheet"><div class="sheet-grip"></div><div style="font-weight:800;margin-bottom:8px;text-align:center">تعديل الرسالة</div>
        <textarea class="input" id="ed-t" maxlength="500" rows="3" style="min-height:90px;resize:none"></textarea>
        <button class="btn btn-primary btn-block" data-m="1" style="margin-top:8px">✏️ عدّل وأظهر علامة "معدّلة"</button>
        <button class="btn btn-secondary btn-block" data-m="0" style="margin-top:8px">🫥 عدّل بدون علامة</button>
        <button class="btn btn-block" data-m="x" style="margin-top:8px;color:var(--text-muted)">إلغاء</button></div>`;
      const ta = wrap.querySelector('#ed-t'); ta.value = oldText;
      const done = (v) => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 280); resolve(v); };
      wrap.addEventListener('click', (e) => {
        if (e.target === wrap) return done(null);
        const b = e.target.closest('[data-m]'); if (!b) return;
        if (b.dataset.m === 'x') return done(null);
        const v = ta.value.trim(); if (!v) { showToast('اكتب نص', 'info'); return; }
        done({ text: v, mark: b.dataset.m === '1' });
      });
      document.getElementById('modals').appendChild(wrap); requestAnimationFrame(() => { wrap.classList.add('in'); ta.focus(); });
    });
  }
  function openMenu(m) {
    const mine = m.from === me;
    const wrap = document.createElement('div'); wrap.className = 'sheet-back';
    wrap.innerHTML = `<div class="sheet"><div class="sheet-grip"></div>
      <button class="btn btn-secondary btn-block" data-a="reply" style="margin-top:0">↩️ رد</button>
      ${m.text && !m.audio && !m.deleted ? '<button class="btn btn-secondary btn-block" data-a="copy" style="margin-top:8px">📋 نسخ</button>' : ''}
      ${mine && m.text && !m.audio && !m.expired ? '<button class="btn btn-secondary btn-block" data-a="edit" style="margin-top:8px">✏️ تعديل</button>' : ''}
      ${mine ? '<button class="btn btn-danger btn-block" data-a="del" style="margin-top:8px">🗑 مسح</button>' : ''}</div>`;
    const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 280); };
    wrap.addEventListener('click', async (e) => {
      if (e.target === wrap) return close();
      const a = e.target.closest('[data-a]'); if (!a) return; close();
      if (a.dataset.a === 'reply') setReply(m);
      else if (a.dataset.a === 'copy') { try { await navigator.clipboard.writeText(m.text); showToast('اتنسخت', 'success'); } catch (err) {} }
      else if (a.dataset.a === 'edit') {
        const t = await askEdit(m.text); if (t === null) return;
        try { await editMessage(id, m.id, t.text, t.mark); showToast('اتعدّلت', 'success'); } catch (err) { showToast('مقدرناش نعدّلها', 'error'); }
      }
      else if (a.dataset.a === 'del') {
        const ch = await choose('مسح الرسالة (مفيش رجوع)', [
          { a: 'mark', label: '🚫 مسح وإظهار "رسالة محذوفة" للطرف التاني' },
          { a: 'silent', label: '🫥 مسح بدون أي أثر', danger: true }
        ]);
        if (!ch) return;
        try { if (ch === 'mark') await deleteWithMark(id, m.id); else await deleteMessage(id, m.id); } catch (err) { showToast('مقدرناش نمسحها', 'error'); }
      }
    });
    document.getElementById('modals').appendChild(wrap); requestAnimationFrame(() => wrap.classList.add('in'));
  }
  function viewImg(src) {
    const v = document.createElement('div'); v.className = 'dm-view'; v.innerHTML = `<img src="${src}" alt="">`; v.addEventListener('click', () => v.remove()); document.body.appendChild(v);
  }
  box.addEventListener('click', (e) => {
    if (e.target.closest('.dm-vp')) return;
    const img = e.target.closest('.dm-img'); if (img) { viewImg(img.src); return; }
    const q = e.target.closest('.dm-quote');
    if (q) { const t = box.querySelector(`.dm-m[data-id="${CSS.escape(q.dataset.go)}"]`); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash'); } else showToast('الرسالة الأصلية قديمة', 'info'); return; }
    const m = e.target.closest('.dm-m'); if (!m || m.classList.contains('gone')) return;
    const msg = all.find((x) => x.id === m.dataset.id); if (msg) openMenu(msg);
  });
  // سحب الرسالة جنب = رد
  let sx = 0, sy = 0, sEl = null;
  box.addEventListener('touchstart', (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; sEl = e.target.closest('.dm-m'); }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (!sEl) return; const t = e.changedTouches[0]; const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 30) { const msg = all.find((x) => x.id === sEl.dataset.id); if (msg) { vibrate(15); setReply(msg); } }
    sEl = null;
  }, { passive: true });

  // ----- إرسال صورة (بتتصغّر الأول عشان تبقى خفيفة) -----
  const file = root.querySelector('#dm-file');
  root.querySelector('#dm-cam').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f0 = file.files && file.files[0]; file.value = ''; if (!f0) return;
    try {
      showToast('بنجهّز الصورة...', 'info');
      const url = await shrink(f0);
      const cap = inp.value.trim(); inp.value = ''; sync();
      const rp = replyTo; setReply(null);
      await sendMessage(id, cap || '📷 صورة', { img: url, reply: rp || undefined });
    } catch (err) { console.warn(err); showToast(err.message === 'big' ? 'الصورة كبيرة، جرّب صورة تانية' : 'الصورة ماتبعتتش (' + (err.code || err.message || '?') + ')', 'error'); }
  });

  // زرار الميكروفون يتبدل بزرار الإرسال لما تكتب
  const go = root.querySelector('#dm-go'), mic = root.querySelector('#dm-mic'), recBox = root.querySelector('#dm-rec');
  const camBtn = root.querySelector('#dm-cam');
  function sync() { const has = !!inp.value.trim(); go.hidden = !has; mic.hidden = has; }
  inp.addEventListener('input', sync); sync();

  let rec = null;
  async function startRec() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { showToast('المتصفح ده مش بيدعم التسجيل، افتح الموقع من Chrome', 'error'); return; }
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { showToast(micErr(e), 'error'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    let mr; try { mr = new MediaRecorder(stream, Object.assign(mime ? { mimeType: mime } : {}, { audioBitsPerSecond: 16000 })); } catch (e) { stream.getTracks().forEach((t) => t.stop()); showToast('التسجيل مش شغال على الجهاز ده', 'error'); return; }
    const chunks = []; const r = rec = { mr, stream, chunks, t0: Date.now(), send: false, timer: null };
    mr.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop()); clearInterval(r.timer);
      recBox.hidden = true; inp.hidden = false; camBtn.hidden = false; sync(); if (rec === r) rec = null;
      if (!r.send) return;
      const dur = Math.min(MAX_SEC, (Date.now() - r.t0) / 1000);
      if (dur < 0.7) { showToast('التسجيل قصير أوي', 'info'); return; }
      const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' });
      const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(blob); });
      if (!url) { showToast('فشل تجهيز التسجيل', 'error'); return; }
      if (url.length > MAX_CHARS) { showToast('التسجيل كبير، قصّره شوية', 'error'); return; }
      try { Sound.click(); const rp = replyTo; setReply(null); await sendMessage(id, '🎤 رسالة صوتية', { audio: url, dur, reply: rp || undefined }); }
      catch (e) { console.warn(e); showToast('الرسالة الصوتية ماتبعتتش (' + (e.code || e.message || '?') + ')', 'error'); }
    };
    mr.start(250);
    inp.hidden = true; go.hidden = true; mic.hidden = true; camBtn.hidden = true; recBox.hidden = false;
    const tt = root.querySelector('#dm-rt');
    r.timer = setInterval(() => { const s = (Date.now() - r.t0) / 1000; tt.textContent = fmt(s); if (s >= MAX_SEC) stopRec(true); }, 200);
  }
  function stopRec(send) { if (!rec) return; rec.send = !!send; try { rec.mr.state !== 'inactive' && rec.mr.stop(); } catch (e) {} }
  mic.addEventListener('click', startRec);
  root.querySelector('#dm-rx').addEventListener('click', () => stopRec(false));
  root.querySelector('#dm-rs').addEventListener('click', () => stopRec(true));

  root.querySelector('#dm-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const t = inp.value.trim(); if (!t) return;
    inp.value = ''; sync(); Sound.click();
    const rp = replyTo; setReply(null);
    try { await sendMessage(id, t, rp ? { reply: rp } : null); } catch (err) { inp.value = t; showToast('الرسالة ماتبعتتش، جرّب تاني', 'error'); }
  });
}
