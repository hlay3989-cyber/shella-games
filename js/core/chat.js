// دردشة الغرفة بشكل واتساب: فقاعات، وقت، ردود، رسائل صوتية، إيموجي، وكيبورد ما بينزلش بعد الإرسال.
// الملف ده لوحده (CSS جواه) فمش محتاج تعديل في ملفات الستايل.
import { initFirebase } from '../firebase-config.js';
import { getProfile, getUid } from './session.js';
import { Sound } from './sound.js';

const DB_URL = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const MAX_TEXT = 500;
const MAX_VOICE_SEC = 30;
const NAME_COLORS = ['#53bdeb', '#e8a317', '#ff7eb3', '#7fe36f', '#c792ea', '#ff8a65', '#4dd0e1', '#f06292'];

let state = null; // كل حاجة شغالة حالياً (عشان الإيقاف النضيف)

// ---------- ستايل ----------
const CSS = `
.wc-win{--bg:#0b141a;--head:#202c33;--in:#202c33;--out:#005c4b;--tx:#e9edef;--sub:#8696a0;--inp:#2a3942;--bar:#1f2c34;--acc:#00a884;--quote-in:#1a2329;--quote-out:#025144;
  position:fixed;z-index:1000;left:0;right:0;top:0;height:100vh;height:100dvh;display:none;flex-direction:column;background:var(--bg);color:var(--tx);font-family:inherit;direction:rtl}
@media (prefers-color-scheme: light){.wc-win{--bg:#efeae2;--head:#008069;--in:#fff;--out:#d9fdd3;--tx:#111b21;--sub:#667781;--inp:#fff;--bar:#f0f2f5;--quote-in:#f5f6f6;--quote-out:#cfe9ba}}
.wc-win.open{display:flex}
@media (min-width:700px){.wc-win{left:18px;right:auto;top:auto;bottom:86px;width:390px;height:580px;max-height:calc(100dvh - 110px);border-radius:14px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.5)}}
.wc-fab{position:fixed;bottom:18px;left:18px;z-index:900;width:56px;height:56px;border-radius:50%;border:0;background:#00a884;color:#fff;font-size:26px;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer;display:flex;align-items:center;justify-content:center}
.wc-badge{position:absolute;top:-4px;right:-4px;min-width:22px;height:22px;padding:0 5px;border-radius:11px;background:#ef4444;color:#fff;font-size:12px;font-weight:700;display:none;align-items:center;justify-content:center}
.wc-head{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--head);color:#fff;flex:none}
.wc-head .wc-back{background:none;border:0;color:#fff;font-size:22px;cursor:pointer;padding:4px 8px}
.wc-head .wc-title{font-weight:700;font-size:16px;line-height:1.2}
.wc-head .wc-subt{font-size:12px;opacity:.75}
.wc-msgs{flex:1;overflow-y:auto;overflow-x:hidden;padding:10px 10px 6px;display:flex;flex-direction:column;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;position:relative}
.wc-day{align-self:center;background:var(--bar);color:var(--sub);font-size:12px;padding:3px 12px;border-radius:8px;margin:8px 0}
.wc-row{display:flex;gap:6px;max-width:88%;margin-top:2px;touch-action:pan-y;align-items:flex-end;transition:transform .15s}
.wc-row.first{margin-top:8px}
.wc-row.mine{margin-inline-end:auto}
.wc-row.theirs{margin-inline-start:auto;flex-direction:row-reverse}
.wc-av{width:28px;height:28px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:13px}
.wc-av.ghost{visibility:hidden}
.wc-bub{position:relative;padding:5px 9px 4px;border-radius:9px;min-width:64px;max-width:100%;word-break:break-word;box-shadow:0 1px 1px rgba(0,0,0,.2);user-select:text;-webkit-user-select:text}
.mine .wc-bub{background:var(--out)}
.theirs .wc-bub{background:var(--in)}
.mine.first .wc-bub{border-start-start-radius:0}
.theirs.first .wc-bub{border-start-end-radius:0}
.wc-name{font-size:12.5px;font-weight:700;margin-bottom:1px}
.wc-text{font-size:15px;line-height:1.35;white-space:pre-wrap}
.wc-text a{color:#53bdeb;text-decoration:underline}
.wc-meta{display:flex;justify-content:flex-end;font-size:11px;color:var(--sub);margin-top:1px;gap:4px}
.wc-quote{border-inline-start:4px solid var(--acc);background:var(--quote-in);border-radius:6px;padding:4px 8px;margin-bottom:4px;font-size:13px;cursor:pointer;overflow:hidden}
.mine .wc-quote{background:var(--quote-out)}
.wc-quote b{display:block;font-size:12px}
.wc-quote span{opacity:.85;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-flash .wc-bub{outline:2px solid var(--acc)}
.wc-voice{display:flex;align-items:center;gap:8px;min-width:200px}
.wc-vplay{width:36px;height:36px;border-radius:50%;border:0;background:var(--acc);color:#fff;font-size:15px;cursor:pointer;flex:none}
.wc-wave{flex:1;display:flex;align-items:center;gap:2px;height:30px;cursor:pointer;direction:ltr}
.wc-wave i{display:block;width:3px;border-radius:2px;background:var(--sub);opacity:.55}
.wc-wave i.on{background:var(--acc);opacity:1}
.wc-vtime{font-size:11px;color:var(--sub);min-width:32px;text-align:center}
.wc-vspeed{border:0;border-radius:10px;background:rgba(127,127,127,.25);color:var(--tx);font-size:11px;padding:2px 6px;cursor:pointer;display:none}
.wc-voice.playing .wc-vspeed{display:block}
.wc-down{position:absolute;bottom:12px;left:12px;width:40px;height:40px;border-radius:50%;border:0;background:var(--head);color:var(--tx);font-size:18px;box-shadow:0 2px 8px rgba(0,0,0,.4);display:none;cursor:pointer;z-index:3}
.wc-down b{position:absolute;top:-6px;right:-4px;background:var(--acc);color:#fff;border-radius:9px;min-width:18px;height:18px;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 4px}
.wc-replybar{display:none;align-items:center;gap:8px;padding:6px 10px;background:var(--bar);border-top:1px solid rgba(127,127,127,.2);flex:none}
.wc-replybar.on{display:flex}
.wc-replybar .wc-quote{flex:1;margin:0;cursor:default;background:var(--quote-in)}
.wc-x{background:none;border:0;color:var(--sub);font-size:20px;cursor:pointer;padding:4px 8px}
.wc-emojis{display:none;grid-template-columns:repeat(8,1fr);gap:2px;padding:6px;background:var(--bar);max-height:170px;overflow-y:auto;flex:none}
.wc-emojis.on{display:grid}
.wc-emojis button{background:none;border:0;font-size:24px;padding:4px;cursor:pointer;border-radius:8px}
.wc-emojis button:active{background:rgba(127,127,127,.25)}
.wc-inbar{display:flex;align-items:flex-end;gap:6px;padding:6px 8px calc(6px + env(safe-area-inset-bottom));background:var(--bar);flex:none}
.wc-field{flex:1;display:flex;align-items:flex-end;background:var(--inp);border-radius:22px;padding:2px 4px;min-height:44px}
.wc-field textarea{flex:1;border:0;outline:0;background:transparent;color:var(--tx);font:inherit;font-size:16px;line-height:1.35;resize:none;max-height:120px;padding:10px 6px;direction:auto;min-height:24px}
.wc-emo{background:none;border:0;font-size:22px;cursor:pointer;padding:8px 6px;color:var(--sub)}
.wc-go{width:46px;height:46px;border-radius:50%;border:0;background:var(--acc);color:#fff;font-size:20px;cursor:pointer;flex:none;display:flex;align-items:center;justify-content:center}
.wc-rec{display:none;flex:1;align-items:center;gap:10px;background:var(--inp);border-radius:22px;padding:0 6px;min-height:44px}
.wc-recording .wc-field{display:none}
.wc-recording .wc-rec{display:flex}
.wc-dot{width:10px;height:10px;border-radius:50%;background:#ef4444;animation:wcb 1s infinite}
@keyframes wcb{50%{opacity:.2}}
.wc-rect{font-variant-numeric:tabular-nums}
.wc-reclabel{flex:1;color:var(--sub);font-size:13px}
.wc-menu{position:absolute;z-index:10;background:var(--head);color:#fff;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.5);overflow:hidden;min-width:130px}
.wc-menu button{display:block;width:100%;background:none;border:0;color:inherit;font:inherit;font-size:15px;padding:11px 16px;text-align:start;cursor:pointer}
.wc-menu button:active{background:rgba(255,255,255,.12)}
.wc-toast{position:absolute;bottom:70px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.8);color:#fff;padding:8px 14px;border-radius:10px;font-size:13px;z-index:11;max-width:85%;text-align:center}
`;

const EMOJIS = '😀 😂 🤣 😊 😍 😘 😎 🤩 🥳 😅 😉 🙂 🤔 😏 😈 🙈 😭 😡 😱 🥺 😴 🤯 🤪 😇 👍 👎 👏 🙏 💪 🔥 ❤️ 💔 🎉 🏆 🥇 ⭐ 💯 ✅ ❌ 👀 🤝 🫡 😜 😬 🤦 🤷 🙌 💀'.split(' ');

// ---------- أدوات ----------
const $ = (sel, root = document) => root.querySelector(sel);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function hashStr(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
function colorFor(m) { return NAME_COLORS[hashStr(m.uid || m.name) % NAME_COLORS.length]; }
function timeStr(ts) { try { return new Date(ts).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
function dayKey(ts) { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }
function dayLabel(ts) {
  const d = new Date(ts), n = new Date();
  const y = new Date(); y.setDate(n.getDate() - 1);
  if (dayKey(ts) === dayKey(n.getTime())) return 'اليوم';
  if (dayKey(ts) === dayKey(y.getTime())) return 'أمس';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
}
function fmtSec(s) { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

// بيحط النص مع روابط قابلة للضغط (من غير innerHTML عشان الأمان)
function linkify(target, text) {
  const re = /(https?:\/\/[^\s<]+)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) target.appendChild(document.createTextNode(text.slice(last, m.index)));
    const a = el('a', null, m[1]);
    a.href = m[1]; a.target = '_blank'; a.rel = 'noopener noreferrer';
    target.appendChild(a);
    last = m.index + m[1].length;
  }
  if (last < text.length) target.appendChild(document.createTextNode(text.slice(last)));
}

// زرار ما بياخدش الفوكس من خانة الكتابة (ده اللي بيخلي الكيبورد يفضل مفتوح)
function keepFocusTap(btn, fn, input) {
  const stop = (e) => e.preventDefault();
  btn.addEventListener('pointerdown', stop);
  btn.addEventListener('mousedown', stop);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    fn(e);
    if (input) try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
  });
}

// ---------- البناء ----------
export function initChat(roomCode) {
  cleanupChat();
  if (!document.getElementById('wc-style')) {
    const st = el('style'); st.id = 'wc-style'; st.textContent = CSS; document.head.appendChild(st);
  }

  const S = state = {
    roomCode, stopped: false, unsub: null, unread: 0, pending: 0, replyTo: null,
    lastMsg: null, lastDay: null, rows: new Map(), initial: new Set(), lastSend: 0,
    rec: null, audios: new Set(), cleanups: []
  };

  const fab = el('button', 'wc-fab'); fab.id = 'wc-fab'; fab.setAttribute('aria-label', 'الدردشة');
  fab.innerHTML = '💬<span class="wc-badge"></span>';
  const badge = $('.wc-badge', fab);

  const win = el('div', 'wc-win'); win.id = 'wc-win'; win.dir = 'rtl';
  win.innerHTML = `
    <div class="wc-head">
      <button class="wc-back" aria-label="رجوع">➜</button>
      <div><div class="wc-title">دردشة الغرفة</div><div class="wc-subt">الغرفة ${roomCode}</div></div>
    </div>
    <div class="wc-msgs"></div>
    <button class="wc-down" aria-label="لآخر الرسائل">⬇</button>
    <div class="wc-replybar"><div class="wc-quote"><b></b><span></span></div><button class="wc-x" aria-label="إلغاء الرد">✖</button></div>
    <div class="wc-emojis"></div>
    <div class="wc-inbar">
      <div class="wc-field">
        <button class="wc-emo" aria-label="إيموجي">😊</button>
        <textarea rows="1" maxlength="${MAX_TEXT}" placeholder="اكتب رسالة" enterkeyhint="send" autocomplete="off" autocorrect="on"></textarea>
      </div>
      <div class="wc-rec"><button class="wc-x wc-cancel" aria-label="إلغاء">🗑</button><span class="wc-dot"></span><span class="wc-rect">0:00</span><span class="wc-reclabel">بيسجّل...</span></div>
      <button class="wc-go" aria-label="إرسال">🎤</button>
    </div>`;
  document.body.appendChild(fab);
  document.body.appendChild(win);
  S.fab = fab; S.win = win;

  const msgs = $('.wc-msgs', win), input = $('textarea', win), go = $('.wc-go', win);
  const downBtn = $('.wc-down', win), replyBar = $('.wc-replybar', win), emojiPanel = $('.wc-emojis', win);
  S.msgs = msgs;

  // إيموجي
  EMOJIS.forEach(e => { const b = el('button', null, e); b.type = 'button'; keepFocusTap(b, () => insertAtCaret(e), input); emojiPanel.appendChild(b); });
  keepFocusTap($('.wc-emo', win), () => emojiPanel.classList.toggle('on'), input);
  function insertAtCaret(t) {
    const s = input.selectionStart ?? input.value.length, e2 = input.selectionEnd ?? s;
    if (input.value.length + t.length > MAX_TEXT) return;
    input.value = input.value.slice(0, s) + t + input.value.slice(e2);
    input.selectionStart = input.selectionEnd = s + t.length;
    onInput();
  }

  // فتح/قفل
  const open = () => {
    win.classList.add('open'); fab.style.display = 'none';
    S.unread = 0; updateBadge();
    fitViewport(); scrollToBottom(true);
    if (window.matchMedia('(pointer:fine)').matches) setTimeout(() => input.focus({ preventScroll: true }), 50);
  };
  const close = () => { win.classList.remove('open'); fab.style.display = ''; stopAllAudio(); emojiPanel.classList.remove('on'); input.blur(); };
  fab.addEventListener('click', open);
  $('.wc-back', win).addEventListener('click', close);
  S.isOpen = () => win.classList.contains('open');
  S.open = open;

  function updateBadge() {
    badge.textContent = S.unread > 99 ? '99+' : String(S.unread);
    badge.style.display = S.unread > 0 ? 'flex' : 'none';
  }

  // الكيبورد على الموبايل: نظبط ارتفاع الشات على المساحة المرئية بس
  function fitViewport() {
    const vv = window.visualViewport;
    if (!vv || window.innerWidth >= 700 || !S.isOpen()) { win.style.height = ''; win.style.top = ''; return; }
    win.style.height = vv.height + 'px';
    win.style.top = vv.offsetTop + 'px';
    if (nearBottom(200)) scrollToBottom(true);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
    S.cleanups.push(() => { window.visualViewport.removeEventListener('resize', fitViewport); window.visualViewport.removeEventListener('scroll', fitViewport); });
  }

  // السحب لتحت/آخر الرسائل
  function nearBottom(px = 120) { return msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < px; }
  function scrollToBottom(force) {
    if (force || nearBottom()) { msgs.scrollTop = msgs.scrollHeight; S.pending = 0; refreshDown(); }
  }
  function refreshDown() {
    const far = !nearBottom(250);
    downBtn.style.display = far ? 'block' : 'none';
    downBtn.innerHTML = '⬇' + (S.pending ? `<b>${S.pending}</b>` : '');
  }
  msgs.addEventListener('scroll', () => { if (nearBottom()) S.pending = 0; refreshDown(); }, { passive: true });
  downBtn.addEventListener('click', () => { scrollToBottom(true); });

  // كتابة
  function onInput() {
    input.style.height = 'auto';
    if (input.value) input.style.height = Math.min(input.scrollHeight, 120) + 'px';
    else input.style.height = '';
    go.textContent = input.value.trim() ? '➤' : '🎤';
    go.style.transform = input.value.trim() ? 'scaleX(-1)' : '';
  }
  input.addEventListener('input', onInput);
  input.addEventListener('focus', () => { emojiPanel.classList.remove('on'); setTimeout(() => { fitViewport(); scrollToBottom(true); }, 250); });
  input.addEventListener('keydown', (e) => {
    // على الكمبيوتر Enter بيبعت (Shift+Enter سطر جديد). على الموبايل Enter سطر جديد زي واتساب.
    if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); sendText(); }
  });

  // الرد على رسالة
  function setReply(m) {
    S.replyTo = { key: m.key, name: m.name, text: m.audio ? '🎤 رسالة صوتية' : String(m.text).slice(0, 80) };
    $('b', replyBar).textContent = m.name;
    $('span', replyBar).textContent = S.replyTo.text;
    replyBar.classList.add('on');
    input.focus({ preventScroll: true });
  }
  function clearReply() { S.replyTo = null; replyBar.classList.remove('on'); }
  keepFocusTap($('.wc-x', replyBar), clearReply, input);
  S.setReply = setReply;

  // الإرسال
  async function pushMessage(extra) {
    const now = Date.now();
    if (now - S.lastSend < 350) return false;
    S.lastSend = now;
    const p = getProfile() || {};
    const data = Object.assign({
      uid: getUid(), name: String(p.name || 'لاعب').slice(0, 16),
      avatarId: p.avatarId || 0, color: p.color || '#555', timestamp: now
    }, extra);
    if (S.replyTo) { data.reply = { name: String(S.replyTo.name).slice(0, 16), text: S.replyTo.text, key: S.replyTo.key }; }
    clearReply();
    const { rtdb } = await initFirebase();
    const { ref, push } = await import(DB_URL);
    await push(ref(rtdb, `rooms/${roomCode}/chat`), data);
    return true;
  }
  async function sendText() {
    const text = input.value.trim().slice(0, MAX_TEXT);
    if (!text) return;
    input.value = ''; onInput();
    Sound.click();
    try { await pushMessage({ text }); } catch (e) { toast('الرسالة ما اتبعتتش، جرّب تاني'); }
  }

  // زرار واحد: لو في كلام يبعت، ولو فاضي يسجّل صوت
  keepFocusTap(go, () => {
    if (S.rec) { finishRecording(true); return; }
    if (input.value.trim()) sendText(); else startRecording();
  }, input);

  // ----- تسجيل الصوت -----
  async function startRecording() {
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast('المتصفح ده مش بيدعم تسجيل الصوت'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { toast('مقدرتش أوصل للمايك. اسمح له من إعدادات المتصفح'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    let mr;
    try { mr = new MediaRecorder(stream, Object.assign(mime ? { mimeType: mime } : {}, { audioBitsPerSecond: 16000 })); }
    catch (e) { stream.getTracks().forEach(t => t.stop()); toast('التسجيل مش شغال على الجهاز ده'); return; }
    const chunks = [];
    const rec = S.rec = { mr, stream, chunks, started: Date.now(), send: false, timer: null };
    mr.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    mr.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      clearInterval(rec.timer);
      win.classList.remove('wc-recording'); go.textContent = input.value.trim() ? '➤' : '🎤';
      if (S.rec === rec) S.rec = null;
      if (!rec.send) return;
      const dur = Math.min(MAX_VOICE_SEC, (Date.now() - rec.started) / 1000);
      if (dur < 0.7) { toast('التسجيل قصير أوي'); return; }
      const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' });
      const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(blob); });
      if (!dataUrl) { toast('فشل تجهيز التسجيل'); return; }
      if (dataUrl.length > 115000) { toast('التسجيل كبير، قصّره شوية'); return; }
      try { Sound.click(); await pushMessage({ text: '🎤 رسالة صوتية', audio: dataUrl, dur: Math.round(dur) }); }
      catch (e) { toast('الرسالة الصوتية ما اتبعتتش'); }
    };
    mr.start(250);
    win.classList.add('wc-recording'); go.textContent = '➤'; go.style.transform = 'scaleX(-1)';
    const t = $('.wc-rect', win);
    rec.timer = setInterval(() => {
      const s = (Date.now() - rec.started) / 1000;
      t.textContent = fmtSec(s);
      if (s >= MAX_VOICE_SEC) finishRecording(true);
    }, 200);
  }
  function finishRecording(send) {
    const r = S.rec; if (!r) return;
    r.send = !!send;
    try { r.mr.state !== 'inactive' && r.mr.stop(); } catch (e) {}
  }
  S.finishRecording = finishRecording;
  keepFocusTap($('.wc-cancel', win), () => finishRecording(false), null);

  // رسالة صغيرة
  function toast(t) {
    const old = $('.wc-toast', win); if (old) old.remove();
    const d = el('div', 'wc-toast', t); win.appendChild(d); setTimeout(() => d.remove(), 2600);
  }

  // ----- قايمة الضغط المطوّل -----
  function showMenu(row, m, x, y) {
    closeMenu();
    const menu = el('div', 'wc-menu');
    const b1 = el('button', null, '↩  رد'); b1.onclick = () => { closeMenu(); setReply(m); };
    menu.appendChild(b1);
    if (!m.audio) {
      const b2 = el('button', null, '📋  نسخ');
      b2.onclick = async () => { closeMenu(); try { await navigator.clipboard.writeText(m.text); toast('اتنسخت'); } catch (e) { toast('النسخ مش متاح'); } };
      menu.appendChild(b2);
    }
    win.appendChild(menu);
    const wr = win.getBoundingClientRect();
    const left = Math.min(Math.max(8, x - wr.left - 60), wr.width - 150);
    const top = Math.min(Math.max(50, y - wr.top - 20), wr.height - 130);
    menu.style.left = left + 'px'; menu.style.top = top + 'px';
    S.menu = menu;
    const outside = (e) => { if (!menu.contains(e.target)) closeMenu(); };
    S.menuOutside = outside;
    setTimeout(() => { if (S.menu === menu) document.addEventListener('pointerdown', outside, true); }, 0);
  }
  function closeMenu() {
    if (S.menu) { S.menu.remove(); S.menu = null; }
    if (S.menuOutside) { document.removeEventListener('pointerdown', S.menuOutside, true); S.menuOutside = null; }
  }
  S.cleanups.push(closeMenu);
  S.showMenu = showMenu;

  // سحب الرسالة للرد + ضغط مطوّل
  function wireGestures(row, m) {
    let sx = 0, sy = 0, dx = 0, hold = null, swiping = false, moved = false;
    const clearHold = () => { if (hold) { clearTimeout(hold); hold = null; } };
    row.addEventListener('touchstart', (e) => {
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; swiping = false; moved = false;
      hold = setTimeout(() => { hold = null; if (!moved) { if (navigator.vibrate) navigator.vibrate(15); showMenu(row, m, sx, sy); } }, 480);
    }, { passive: true });
    row.addEventListener('touchmove', (e) => {
      const t = e.touches[0]; dx = t.clientX - sx; const dy = t.clientY - sy;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { moved = true; clearHold(); }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) { swiping = true; row.style.transform = `translateX(${Math.max(-70, Math.min(70, dx))}px)`; }
    }, { passive: true });
    const end = () => {
      clearHold();
      if (swiping && Math.abs(dx) > 55) { if (navigator.vibrate) navigator.vibrate(10); setReply(m); }
      row.style.transform = ''; swiping = false;
    };
    row.addEventListener('touchend', end);
    row.addEventListener('touchcancel', end);
    // كمبيوتر: كليك يمين
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); showMenu(row, m, e.clientX, e.clientY); });
  }

  // ----- الصوت -----
  function stopAllAudio(except) { S.audios.forEach(a => { if (a !== except) { try { a.pause(); } catch (e) {} } }); }
  function buildVoice(m) {
    const box = el('div', 'wc-voice');
    const play = el('button', 'wc-vplay', '▶'); play.type = 'button';
    const wave = el('div', 'wc-wave');
    const bars = [];
    const seed = hashStr(String(m.audio).slice(40, 80) + m.dur);
    for (let i = 0; i < 28; i++) { const b = document.createElement('i'); b.style.height = (6 + ((seed >> (i % 16)) + i * 7) % 20) + 'px'; wave.appendChild(b); bars.push(b); }
    const tm = el('span', 'wc-vtime', fmtSec(m.dur || 0));
    const sp = el('button', 'wc-vspeed', '1x'); sp.type = 'button';
    box.append(play, wave, tm, sp);
    let audio = null;
    const total = m.dur || 1;
    const paint = (frac) => bars.forEach((b, i) => b.classList.toggle('on', i / bars.length < frac));
    function ensure() {
      if (audio) return audio;
      if (!String(m.audio).startsWith('data:audio/')) return null;
      audio = new Audio(m.audio); S.audios.add(audio);
      audio.addEventListener('timeupdate', () => { const f = Math.min(1, audio.currentTime / total); paint(f); tm.textContent = fmtSec(audio.currentTime); });
      audio.addEventListener('ended', () => { play.textContent = '▶'; box.classList.remove('playing'); paint(0); tm.textContent = fmtSec(total); });
      audio.addEventListener('pause', () => { play.textContent = '▶'; });
      audio.addEventListener('play', () => { play.textContent = '⏸'; box.classList.add('playing'); });
      audio.addEventListener('error', () => { toast('مقدرتش أشغّل الصوت على جهازك'); play.textContent = '▶'; });
      return audio;
    }
    play.addEventListener('click', () => {
      const a = ensure(); if (!a) return;
      if (a.paused) { stopAllAudio(a); a.play().catch(() => toast('مقدرتش أشغّل الصوت على جهازك')); } else a.pause();
    });
    wave.addEventListener('click', (e) => {
      const a = ensure(); if (!a) return;
      const r = wave.getBoundingClientRect(); const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      try { a.currentTime = f * total; } catch (err) {}
    });
    sp.addEventListener('click', () => {
      const a = ensure(); if (!a) return;
      const next = a.playbackRate === 1 ? 1.5 : a.playbackRate === 1.5 ? 2 : 1;
      a.playbackRate = next; sp.textContent = next + 'x';
    });
    return box;
  }

  // ----- رسم رسالة -----
  function renderMessage(key, m, isInitial) {
    if (S.rows.has(key)) return;
    m.key = key;
    const ts = Number(m.timestamp) || Date.now();
    const mine = m.uid === getUid();

    if (S.lastDay !== dayKey(ts)) { msgs.appendChild(el('div', 'wc-day', dayLabel(ts))); S.lastDay = dayKey(ts); S.lastMsg = null; }
    const grouped = S.lastMsg && S.lastMsg.uid === m.uid && ts - S.lastMsg.ts < 180000;
    const row = el('div', `wc-row ${mine ? 'mine' : 'theirs'}${grouped ? '' : ' first'}`);
    row.dataset.key = key;

    if (!mine) {
      const av = el('div', 'wc-av' + (grouped ? ' ghost' : ''), String(m.name || '؟').trim().slice(0, 1));
      av.style.background = m.color || colorFor(m);
      row.appendChild(av);
    }
    const bub = el('div', 'wc-bub');
    if (!mine && !grouped) { const n = el('div', 'wc-name', m.name || 'لاعب'); n.style.color = colorFor(m); bub.appendChild(n); }

    if (m.reply && m.reply.text) {
      const q = el('div', 'wc-quote'); q.appendChild(el('b', null, m.reply.name || '')); q.appendChild(el('span', null, m.reply.text));
      q.addEventListener('click', () => {
        const target = S.rows.get(m.reply.key);
        if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.classList.add('wc-flash'); setTimeout(() => target.classList.remove('wc-flash'), 1200); }
      });
      bub.appendChild(q);
    }
    if (m.audio) bub.appendChild(buildVoice(m));
    else { const tx = el('div', 'wc-text'); tx.dir = 'auto'; linkify(tx, String(m.text || '')); bub.appendChild(tx); }
    bub.appendChild(el('div', 'wc-meta', timeStr(ts)));
    row.appendChild(bub);
    wireGestures(row, m);

    const stick = nearBottom() || mine || isInitial;
    msgs.appendChild(row);
    S.rows.set(key, row);
    S.lastMsg = { uid: m.uid, ts };

    if (stick) { msgs.scrollTop = msgs.scrollHeight; }
    else { S.pending++; refreshDown(); }

    if (!isInitial && !mine && !S.isOpen()) { S.unread++; updateBadge(); }
  }

  // ----- الاستماع -----
  (async () => {
    try {
      const { rtdb } = await initFirebase();
      const { ref, query, limitToLast, get, onChildAdded } = await import(DB_URL);
      if (S.stopped) return;
      const q = query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(40));
      try { const snap = await get(q); snap.forEach(c => { S.initial.add(c.key); }); } catch (e) {}
      if (S.stopped) return;
      S.unsub = onChildAdded(q, (snap) => {
        if (S.stopped) return;
        const m = snap.val();
        if (!m || typeof m !== 'object') return;
        renderMessage(snap.key, m, S.initial.has(snap.key));
      });
    } catch (e) { console.warn('الدردشة ما اشتغلتش:', e); }
  })();
}

export function cleanupChat() {
  const S = state;
  state = null;
  if (S) {
    S.stopped = true;
    try { if (typeof S.unsub === 'function') S.unsub(); } catch (e) {}
    try { S.finishRecording && S.finishRecording(false); } catch (e) {}
    S.audios.forEach(a => { try { a.pause(); } catch (e) {} });
    S.cleanups.forEach(f => { try { f(); } catch (e) {} });
  }
  ['wc-fab', 'wc-win', 'chat-fab', 'chat-window'].forEach(id => { const x = document.getElementById(id); if (x) x.remove(); });
}
