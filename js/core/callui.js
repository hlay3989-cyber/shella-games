// شاشة المكالمة (على شكل ماسنجر): خلفية الشات نفسها + صورة الصديق في دايرة في النص + أزرار.
import { waitForAuth, getUid } from './session.js';
import { getUser } from './friends.js';
import { renderAvatar, showToast } from './ui.js';
import { vibrate } from './sound.js';
import { openCall, listenIncoming, declineCall, micError, findActiveCall, canPickOutput } from './calls.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let cur = null, started = false, ringing = null;   // cur: المكالمة الحالية، ringing: مكالمة جاية في انتظار الرد

// نفس خلفية الشات اللي اختارها المستخدم (الصورة + التغبيش + الإضاءة + التكبير)
function chatLook(fid) {
  let bg = '', p = { blur: 0, dim: 100, bz: 100, bx: 50, by: 50 };
  try {
    bg = localStorage.getItem('dmbg_' + fid) || localStorage.getItem('dmbg_all') || '';
    const all = JSON.parse(localStorage.getItem('dmprefs') || '{}');
    p = { ...p, ...(all.all || {}), ...((all.chats || {})[fid] || {}) };
  } catch (e) { /* افتراضي */ }
  return { bg, p };
}

// نغمة الرنين (WebAudio، من غير ملفات)
function ringtone(kind) {
  let ctx = null, timer = null, stopped = false;
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* بدون صوت */ }
  const beep = () => {
    if (!ctx || stopped) return;
    const t0 = ctx.currentTime;
    (kind === 'in' ? [[0, 660], [0.28, 880], [0.56, 660], [0.84, 880]] : [[0, 440], [0.4, 440]]).forEach(([dt, f]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(kind === 'in' ? 0.25 : 0.12, t0 + dt + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + (kind === 'in' ? 0.22 : 0.35));
      o.connect(g); g.connect(ctx.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.4);
    });
    if (kind === 'in') vibrate([400, 200, 400]);
  };
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  beep(); timer = setInterval(beep, kind === 'in' ? 2200 : 3000);
  return () => { stopped = true; clearInterval(timer); try { ctx && ctx.close(); } catch (e) { /* خلاص */ } };
}

function build(friend, fid, incoming) {
  const { bg, p } = chatLook(fid);
  const el = document.createElement('div'); el.className = 'call-ov'; if (incoming) el.dataset.ringing = '1';
  el.innerHTML = `
    <div class="call-bg" style="${bg ? `background-image:url('${bg.replace(/'/g, '%27')}');filter:blur(${Math.max(p.blur, 6)}px) brightness(${Math.min(p.dim, 100) / 100});background-position:${p.bx}% ${p.by}%;transform-origin:${p.bx}% ${p.by}%;transform:scale(${Math.max(1.1, p.bz / 100)})` : ''}"></div>
    <div class="call-scrim"></div>
    <div class="call-mid">
      <div class="call-av"><i></i><i></i><i></i><div class="call-avi">${renderAvatar(friend, 'avatar-md')}</div></div>
      <div class="call-name">${esc(friend.name || 'صديق')}</div>
      <div class="call-st" id="call-st">${incoming ? 'بيتصل بيك…' : 'بيرن…'}</div>
    </div>
    <div class="call-btns" id="call-btns"></div>`;
  document.body.appendChild(el);
  void el.offsetWidth; el.classList.add('in');
  return el;
}

function setButtons(el, kind, h) {
  const box = el.querySelector('#call-btns');
  if (kind === 'incoming') {
    box.innerHTML = `<div class="call-b-wrap"><button class="call-b no" type="button" id="cb-no" aria-label="رفض">📞</button><span>رفض</span></div>
      <div class="call-b-wrap"><button class="call-b ok" type="button" id="cb-ok" aria-label="رد">📞</button><span>رد</span></div>`;
    box.querySelector('#cb-no').addEventListener('click', h.decline); box.querySelector('#cb-ok').addEventListener('click', h.accept);
  } else {
    box.innerHTML = `<div class="call-b-wrap"><button class="call-b sm" type="button" id="cb-mute" aria-label="كتم المايك">🎤</button><span>المايك</span></div>
      <div class="call-b-wrap"><button class="call-b no" type="button" id="cb-end" aria-label="إنهاء">📞</button><span>إنهاء</span></div>
      <div class="call-b-wrap"><button class="call-b sm" type="button" id="cb-deaf" aria-label="كتم الصوت">🔊</button><span>الصوت</span></div>
      <div class="call-b-wrap"><button class="call-b sm" type="button" id="cb-ref" aria-label="تحديث الصوت">🔄</button><span>تحديث الصوت</span></div>
      ${canPickOutput() ? '<div class="call-b-wrap"><button class="call-b sm" type="button" id="cb-out" aria-label="السماعة">🎧</button><span>السماعة</span></div>' : ''}`;
    box.querySelector('#cb-ref').addEventListener('click', async () => { try { await h.refresh(); showToast('اتحدّث الصوت. لو لسه مش سامع، قفّل البلوتوث وافتحه', 'info'); } catch (e) { /* خلاص */ } });
    const ob = box.querySelector('#cb-out');
    if (ob) ob.addEventListener('click', async () => {
      const list = await h.outputs(); if (!list.length) { showToast('مفيش سماعات تانية ظاهرة', 'info'); return; }
      const old = el.querySelector('.call-outs'); if (old) { old.remove(); return; }
      const m = document.createElement('div'); m.className = 'call-outs';
      m.style.cssText = 'position:absolute;bottom:130px;left:50%;transform:translateX(-50%);background:rgba(20,20,30,.92);border-radius:14px;padding:6px;min-width:220px;z-index:5';
      m.innerHTML = list.map((o) => `<button type="button" data-id="${esc(o.id)}" style="display:block;width:100%;text-align:right;background:none;border:0;color:#fff;padding:10px 12px;font:inherit">${esc(o.label || 'سماعة')}</button>`).join('');
      m.addEventListener('click', async (e) => { const b = e.target.closest('button'); if (!b) return; await h.setOutput(b.dataset.id); m.remove(); });
      el.appendChild(m);
    });
    let m = false, d = false;
    box.querySelector('#cb-mute').addEventListener('click', (e) => { m = !m; h.mute(m); e.currentTarget.textContent = m ? '🔇' : '🎤'; e.currentTarget.classList.toggle('off', m); });
    box.querySelector('#cb-deaf').addEventListener('click', (e) => { d = !d; h.deaf(d); e.currentTarget.textContent = d ? '🔈' : '🔊'; e.currentTarget.classList.toggle('off', d); });
    box.querySelector('#cb-end').addEventListener('click', h.end);
  }
}

// تشغيل المكالمة (للمتصل أو المستقبل) وربطها بالشاشة
async function run({ role, friend, fid, peerUid, callId, offer, resume }) {
  if (cur) return;
  const el = build(friend, fid, role === 'callee');
  const st = el.querySelector('#call-st');
  let stopRing = null, tmr = null, wake = null, api = null, since = 0;
  cur = { el, stop: () => { if (stopRing) { stopRing(); stopRing = null; } } };
  const closeUi = (msg) => {
    if (stopRing) { stopRing(); stopRing = null; } clearInterval(tmr); try { wake && wake.release(); } catch (e) { /* خلاص */ }
    if (msg) { st.textContent = msg; el.classList.add('done'); }
    setTimeout(() => { el.classList.remove('in'); setTimeout(() => { el.remove(); }, 400); cur = null; }, msg ? 1400 : 0);
  };
  const handlers = {
    end: () => api && api.hangup(), refresh: () => api && api.refresh(), outputs: async () => (api ? api.outputs() : []), setOutput: (id) => api && api.setOutput(id), mute: (v) => api && api.mute(v), deaf: (v) => api && api.deaf(v),
    decline: () => { delete el.dataset.ringing; closeUi(); declineCall(callId); },
    accept: async () => {
      if (stopRing) { stopRing(); stopRing = null; } delete el.dataset.ringing;
      st.textContent = 'بيوصّل…'; setButtons(el, 'call', handlers);
      try { api = await open(); await api.accept(); } catch (e) { showToast(micError(e), 'error'); declineCall(callId); closeUi(); }
    }
  };
  const open = () => openCall({
    role, callId, peerUid, fid, offer,
    cb: {
      state(s, info) {
        if (s === 'needtap') { st.textContent = 'اضغط على الشاشة عشان الصوت يشتغل'; el.addEventListener('click', () => api && api.tap(), { once: true }); }
        else if (s === 'reconnecting') { st.textContent = 'بيعيد الاتصال…'; }
        else if (s === 'ringing') st.textContent = 'بيرن…';
        else if (s === 'connecting') st.textContent = 'بيوصّل…';
        else if (s === 'active') {
          if (stopRing) { stopRing(); stopRing = null; }
          if (!since) { since = info.since || Date.now(); el.classList.add('live'); clearInterval(tmr); tmr = setInterval(() => { const x = Math.round((Date.now() - since) / 1000); st.textContent = Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0'); }, 500); }
          try { navigator.wakeLock && navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {}); } catch (e) { /* خلاص */ }
        } else if (s === 'ended') {
          const r = info.reason;
          closeUi(r === 'declined' ? 'المكالمة اترفضت' : r === 'missed' ? (role === 'caller' ? 'محدش رد' : 'فاتتك المكالمة') : r === 'failed' ? 'الاتصال فصل' : 'المكالمة خلصت');
        }
      }
    }
  });
  if (resume) {
    setButtons(el, 'call', handlers); st.textContent = 'بيرجّع المكالمة…';
    try { api = await open(); const ok = await api.resume(); if (!ok) closeUi('المكالمة خلصت'); } catch (e) { showToast(micError(e), 'error'); closeUi(); }
  } else if (role === 'caller') {
    setButtons(el, 'call', handlers);
    try { api = await open(); stopRing = ringtone('out'); await api.start(); } catch (e) { showToast(micError(e), 'error'); closeUi(); }
  } else { stopRing = ringtone('in'); setButtons(el, 'incoming', handlers); }
}

// من شاشة الشات: اتصل بصاحبك
export async function startCall(peerUid, fid, friend) {
  if (cur || ringing) { showToast('إنت في مكالمة بالفعل', 'info'); return; }
  if (!navigator.mediaDevices || !window.RTCPeerConnection) { showToast('المتصفح ده مش بيدعم المكالمات', 'error'); return; }
  run({ role: 'caller', friend, fid, peerUid });
}

// بيشتغل مرة واحدة في التطبيق: يسمع على أي مكالمة جاية
export async function initCalls() {
  if (started) return; started = true;
  try { await waitForAuth(); } catch (e) { return; }
  if (!getUid()) return;
  try {   // لو الصفحة اتعملها ريفرش في نص مكالمة: نرجّعها
    const a = await findActiveCall();
    if (a && !cur) { let u = null; try { u = await getUser(a.peer); } catch (e) { /* خلاص */ } run({ role: 'caller', friend: u || { name: 'صديق' }, fid: a.fid, peerUid: a.peer, callId: a.id, resume: true }); }
  } catch (e) { /* خلاص */ }
  listenIncoming(async (id, d) => {
    if (ringing === id) return;
    if (cur || ringing) { declineCall(id); return; }   // مشغول
    ringing = id;
    let u = null; try { u = await getUser(d.a); } catch (e) { /* خلاص */ }
    if (ringing !== id) return;
    await run({ role: 'callee', friend: u || { name: 'صديق' }, fid: d.fid, peerUid: d.a, callId: id, offer: d.offer });
    // لما الشاشة تتقفل نسمح بمكالمات جاية تاني
    const t = setInterval(() => { if (!cur) { clearInterval(t); if (ringing === id) ringing = null; } }, 500);
  }, (id) => {
    // المتصل قفل قبل ما نرد
    if (ringing === id && cur && cur.el.dataset.ringing) { const st = cur.el.querySelector('#call-st'); if (st) { delete cur.el.dataset.ringing; if (cur.stop) cur.stop(); st.textContent = 'فاتتك المكالمة'; cur.el.classList.add('done'); const el = cur.el; setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); cur = null; }, 1400); } }
  });
}
