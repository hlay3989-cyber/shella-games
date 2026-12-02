// دردشة الغرفة على طريقة ماسنجر: فقاعات مدورة، "بيكتب...", "شاف الرسالة" بصور صغيرة،
// ردود، رسائل صوتية، إيموجي، وألوانها بتتاخد من ألوان الموقع نفسه. الكيبورد ما بينزلش بعد الإرسال.
// الملف لوحده (CSS جواه) فمش محتاج تعديل في ملفات الستايل.
import { initFirebase } from '../firebase-config.js';
import { getProfile, getUid } from './session.js';
import { Sound } from './sound.js';

const DB_URL = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const MAX_TEXT = 500;
const MAX_VOICE_SEC = 30;
const TYPING_TTL = 7000;     // المؤشر بيختفي لو ما اتجددش خلال ٧ ثواني
const NAME_COLORS = ['#53bdeb', '#e8a317', '#ff7eb3', '#7fe36f', '#c792ea', '#ff8a65', '#4dd0e1', '#f06292'];

let state = null;

const CSS = `
.wc-win{--bg:#0f1220;--head:#1a1f35;--in:#262b45;--out:#7c5cff;--outtx:#fff;--tx:#eef0ff;--sub:#8e93b5;--inp:#262b45;--bar:#161a2e;--acc:#7c5cff;--quote-in:rgba(255,255,255,.08);--quote-out:rgba(255,255,255,.18);
  position:fixed;z-index:1000;left:0;right:0;top:0;height:100vh;height:100dvh;display:none;flex-direction:column;background:var(--bg);color:var(--tx);font-family:inherit;direction:rtl}
.wc-win.light{--quote-in:rgba(0,0,0,.06);--quote-out:rgba(255,255,255,.22)}
.wc-win.open{display:flex}
@media (min-width:700px){.wc-win{left:18px;right:auto;top:auto;bottom:86px;width:390px;height:580px;max-height:calc(100dvh - 110px);border-radius:16px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.5)}}
.wc-fab{position:fixed;bottom:18px;left:18px;z-index:900;width:58px;height:58px;border-radius:50%;border:0;background:var(--wc-fab,#7c5cff);color:#fff;font-size:26px;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer;display:flex;align-items:center;justify-content:center}
.wc-badge{position:absolute;top:-4px;right:-4px;min-width:22px;height:22px;padding:0 5px;border-radius:11px;background:#ef4444;color:#fff;font-size:12px;font-weight:700;display:none;align-items:center;justify-content:center}
.wc-head{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--head);color:var(--tx);flex:none;border-bottom:1px solid rgba(127,127,127,.15)}
.wc-head .wc-back{background:none;border:0;color:var(--acc);font-size:22px;cursor:pointer;padding:4px 8px}
.wc-head .wc-title{font-weight:700;font-size:16px;line-height:1.2}
.wc-head .wc-subt{font-size:12px;color:var(--sub)}
.wc-body{min-width:0}.wc-mark{font-size:11px;margin-top:3px;color:#fbbf24}.wc-text.del{opacity:.55;text-decoration:line-through}.wc-del{font-style:italic;opacity:.75;font-size:14px}.wc-orig{font-size:11px;opacity:.85;border-inline-start:2px solid #fbbf24;padding-inline-start:6px;margin-top:4px;white-space:pre-wrap}.wc-row.gone{display:none}
.wc-av.img,.wc-seen i.img{background:none!important;padding:0;overflow:hidden}.wc-av.img>*,.wc-seen i.img>*{width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;border-radius:50%;margin:0}.wc-av.img>*{font-size:13px}.wc-seen i.img>*{font-size:8px}
.wc-vbar{display:none;flex:none;direction:ltr;padding:0 8px;background:var(--head);border-bottom:1px solid rgba(127,127,127,.15)}.wc-vbar.has{display:flex}
.wc-msgs{flex:1;overflow-y:auto;overflow-x:hidden;padding:10px 10px 6px;display:flex;flex-direction:column;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;position:relative}
.wc-day{align-self:center;color:var(--sub);font-size:12px;padding:2px 10px;margin:10px 0 4px}
.wc-row{display:flex;gap:6px;max-width:86%;margin-top:2px;touch-action:pan-y;align-items:flex-end;transition:transform .15s}
.wc-row.first{margin-top:8px}
.wc-row.mine{margin-inline-end:auto}
.wc-row.theirs{margin-inline-start:auto;flex-direction:row-reverse}
.wc-av{width:28px;height:28px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:13px}
.wc-av.ghost{visibility:hidden}
.wc-bub{position:relative;padding:8px 13px;border-radius:19px;min-width:44px;max-width:100%;word-break:break-word;user-select:text;-webkit-user-select:text}
.mine .wc-bub{background:var(--out);color:var(--outtx)}
.theirs .wc-bub{background:var(--in)}
.mine:not(.first) .wc-bub{border-start-start-radius:5px}
.mine:not(.last) .wc-bub{border-end-start-radius:5px}
.theirs:not(.first) .wc-bub{border-start-end-radius:5px}
.theirs:not(.last) .wc-bub{border-end-end-radius:5px}
.wc-name{font-size:12px;font-weight:700;margin-bottom:2px}
.wc-text{font-size:15px;line-height:1.4;white-space:pre-wrap}
.wc-text a{color:inherit;text-decoration:underline}
.wc-meta{display:none;justify-content:flex-end;font-size:10.5px;opacity:.7;margin-top:2px}
.wc-row.showtime .wc-meta{display:flex}
.wc-quote{border-inline-start:3px solid var(--acc);background:var(--quote-in);border-radius:10px;padding:4px 8px;margin-bottom:4px;font-size:13px;cursor:pointer;overflow:hidden}
.mine .wc-quote{background:var(--quote-out);border-color:rgba(255,255,255,.7)}
.wc-quote b{display:block;font-size:12px}
.wc-quote span{opacity:.85;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-flash .wc-bub{outline:2px solid var(--acc)}
.wc-seen{display:none;align-self:flex-end;gap:2px;margin:2px 4px 0;direction:ltr;flex-wrap:wrap;justify-content:flex-end}
.wc-seen.on{display:flex}
.wc-seen.mine{align-self:flex-start;justify-content:flex-start}
.wc-seen i{width:14px;height:14px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:8px;color:#fff;font-weight:700}
.wc-typing{display:none;align-items:flex-end;gap:6px;margin:8px 0 2px;margin-inline-start:auto;flex-direction:row-reverse;max-width:86%}
.wc-typing.on{display:flex}
.wc-typing .wc-bub{padding:11px 14px;display:flex;gap:4px;align-items:center;background:var(--in)}
.wc-typing .wc-bub i{width:7px;height:7px;border-radius:50%;background:var(--sub);animation:wcj 1.1s infinite}
.wc-typing .wc-bub i:nth-child(2){animation-delay:.18s}.wc-typing .wc-bub i:nth-child(3){animation-delay:.36s}
@keyframes wcj{0%,60%,100%{transform:translateY(0);opacity:.5}30%{transform:translateY(-5px);opacity:1}}
.wc-typing-who{font-size:11px;color:var(--sub);margin:0 4px 4px;align-self:flex-end}
.wc-voice{display:flex;align-items:center;gap:8px;min-width:200px}
.wc-vplay{width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.25);color:inherit;font-size:15px;cursor:pointer;flex:none}
.theirs .wc-vplay{background:var(--acc);color:var(--outtx)}
.wc-wave{flex:1;display:flex;align-items:center;gap:2px;height:30px;cursor:pointer;direction:ltr}
.wc-wave i{display:block;width:3px;border-radius:2px;background:currentColor;opacity:.4}
.wc-wave i.on{opacity:1}
.wc-vtime{font-size:11px;opacity:.75;min-width:32px;text-align:center}
.wc-vspeed{border:0;border-radius:10px;background:rgba(127,127,127,.3);color:inherit;font-size:11px;padding:2px 6px;cursor:pointer;display:none}
.wc-voice.playing .wc-vspeed{display:block}
.wc-down{position:absolute;bottom:12px;left:12px;width:40px;height:40px;border-radius:50%;border:0;background:var(--head);color:var(--tx);font-size:18px;box-shadow:0 2px 8px rgba(0,0,0,.4);display:none;cursor:pointer;z-index:3}
.wc-down b{position:absolute;top:-6px;right:-4px;background:var(--acc);color:var(--outtx);border-radius:9px;min-width:18px;height:18px;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 4px}
.wc-replybar{display:none;align-items:center;gap:8px;padding:6px 10px;background:var(--bar);border-top:1px solid rgba(127,127,127,.2);flex:none}
.wc-replybar.on{display:flex}
.wc-replybar .wc-quote{flex:1;margin:0;cursor:default}
.wc-x{background:none;border:0;color:var(--sub);font-size:20px;cursor:pointer;padding:4px 8px}
.wc-emojis{display:none;grid-template-columns:repeat(8,1fr);gap:2px;padding:6px;background:var(--bar);max-height:170px;overflow-y:auto;flex:none}
.wc-emojis.on{display:grid}
.wc-emojis button{background:none;border:0;font-size:24px;padding:4px;cursor:pointer;border-radius:8px}
.wc-emojis button:active{background:rgba(127,127,127,.25)}
.wc-inbar{display:flex;align-items:flex-end;gap:6px;padding:6px 8px calc(6px + env(safe-area-inset-bottom));background:var(--bar);flex:none}
.wc-field{flex:1;display:flex;align-items:flex-end;background:var(--inp);border-radius:22px;padding:2px 4px;min-height:44px}
.wc-field textarea{flex:1;border:0;outline:0;background:transparent;color:var(--tx);font:inherit;font-size:16px;line-height:1.35;resize:none;max-height:120px;padding:10px 6px;direction:auto;min-height:24px}
.wc-field textarea::placeholder{color:var(--sub)}
.wc-emo{background:none;border:0;font-size:22px;cursor:pointer;padding:8px 6px;color:var(--sub)}
.wc-go{width:46px;height:46px;border-radius:50%;border:0;background:var(--acc);color:var(--outtx);font-size:20px;cursor:pointer;flex:none;display:flex;align-items:center;justify-content:center}
.wc-rec{display:none;flex:1;align-items:center;gap:10px;background:var(--inp);border-radius:22px;padding:0 6px;min-height:44px}
.wc-recording .wc-field{display:none}
.wc-recording .wc-rec{display:flex}
.wc-dot{width:10px;height:10px;border-radius:50%;background:#ef4444;animation:wcb 1s infinite}
@keyframes wcb{50%{opacity:.2}}
.wc-rect{font-variant-numeric:tabular-nums}
.wc-reclabel{flex:1;color:var(--sub);font-size:13px}
.wc-menu{position:absolute;z-index:10;background:var(--head);color:var(--tx);border-radius:12px;box-shadow:0 4px 18px rgba(0,0,0,.5);overflow:hidden;min-width:130px}
.wc-menu button{display:block;width:100%;background:none;border:0;color:inherit;font:inherit;font-size:15px;padding:11px 16px;text-align:start;cursor:pointer}
.wc-menu button:active{background:rgba(127,127,127,.2)}
.wc-toast{position:absolute;bottom:70px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.85);color:#fff;padding:9px 14px;border-radius:12px;font-size:13px;line-height:1.5;z-index:11;max-width:88%;text-align:center}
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
function colorFor(m) { return m.color && /^#[0-9a-f]{3,8}$/i.test(m.color) ? m.color : NAME_COLORS[hashStr(m.uid || m.name) % NAME_COLORS.length]; }
function nameColor(uid) { return NAME_COLORS[hashStr(uid) % NAME_COLORS.length]; }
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

// زرار ما بياخدش الفوكس من خانة الكتابة (عشان الكيبورد يفضل مفتوح)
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

// ---------- ألوان الموقع ----------
// بنقرا ألوان الموقع الحالية (المتغيرات --primary وغيرها، أو لون الخلفية) ونبني منها ألوان الشات
function toRgb(color) {
  if (!color) return null;
  const d = document.createElement('div');
  d.style.color = color; d.style.display = 'none';
  document.body.appendChild(d);
  const c = getComputedStyle(d).color; d.remove();
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
  if (!m) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
const lum = (c) => (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
const mix = (a, b, t) => `rgb(${Math.round(a.r + (b.r - a.r) * t)},${Math.round(a.g + (b.g - a.g) * t)},${Math.round(a.b + (b.b - a.b) * t)})`;

function applyTheme(win, fab) {
  try {
    const cs = getComputedStyle(document.documentElement);
    const bs = getComputedStyle(document.body);
    const first = (names) => { for (const n of names) { const v = cs.getPropertyValue(n).trim(); if (v) return v; } return null; };
    const primary = toRgb(first(['--primary', '--accent', '--brand', '--color-primary', '--main'])) || { r: 124, g: 92, b: 255, a: 1 };
    let bg = toRgb(first(['--bg', '--background', '--bg-color', '--surface-0', '--bg-primary']));
    if (!bg || bg.a < 0.5) bg = toRgb(bs.backgroundColor);
    let txt = toRgb(first(['--text', '--fg', '--foreground', '--text-color', '--text-primary'])) || toRgb(bs.color);
    if (!bg || bg.a < 0.5) {
      // الخلفية متدرجة أو شفافة: بنستنتج من لون الكلام
      bg = txt && lum(txt) > 0.5 ? { r: 15, g: 18, b: 32 } : { r: 245, g: 246, b: 250 };
    }
    if (!txt) txt = lum(bg) < 0.5 ? { r: 238, g: 240, b: 255 } : { r: 20, g: 24, b: 40 };
    const dark = lum(bg) < 0.5;
    const card = toRgb(first(['--card', '--surface', '--card-bg', '--panel', '--bg-card', '--surface-1']));
    const white = { r: 255, g: 255, b: 255 }, black = { r: 0, g: 0, b: 0 };
    const s = win.style;
    s.setProperty('--bg', `rgb(${bg.r},${bg.g},${bg.b})`);
    const head = card && card.a > 0.5 ? `rgb(${card.r},${card.g},${card.b})` : mix(bg, dark ? white : black, 0.07);
    s.setProperty('--head', head);
    s.setProperty('--bar', mix(bg, dark ? white : black, 0.04));
    s.setProperty('--in', mix(bg, dark ? white : black, dark ? 0.14 : 0.08));
    s.setProperty('--inp', mix(bg, dark ? white : black, dark ? 0.14 : 0.06));
    s.setProperty('--tx', `rgb(${txt.r},${txt.g},${txt.b})`);
    s.setProperty('--sub', mix(txt, bg, 0.45));
    const pc = `rgb(${primary.r},${primary.g},${primary.b})`;
    s.setProperty('--out', pc); s.setProperty('--acc', pc);
    s.setProperty('--outtx', lum(primary) > 0.62 ? '#111' : '#fff');
    win.classList.toggle('light', !dark);
    if (fab) fab.style.setProperty('--wc-fab', pc);
  } catch (e) { /* بنسيب الألوان الافتراضية */ }
}

function micErrorText(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'PermissionDeniedError') return 'المايك متقفل للموقع. اضغط على 🔒 جنب الرابط ← الأذونات ← الميكروفون ← سماح، وبعدين حدّث الصفحة';
  if (n === 'NotFoundError') return 'مفيش ميكروفون شغال على جهازك';
  if (n === 'NotReadableError') return 'تطبيق تاني شاغل المايك، اقفله وجرب تاني';
  if (n === 'SecurityError') return 'المتصفح منع المايك، افتح الموقع من Chrome بـ https';
  return 'المايك مش شغال: ' + (n || 'خطأ غير معروف');
}

// ---------- البناء ----------
export function initChat(roomCode) {
  cleanupChat();
  if (!document.getElementById('wc-style')) {
    const st = el('style'); st.id = 'wc-style'; st.textContent = CSS; document.head.appendChild(st);
  }

  const S = state = {
    roomCode, stopped: false, unsubs: [], unread: 0, pending: 0, replyTo: null,
    lastMsg: null, lastDay: null, rows: new Map(), initial: new Set(), lastSend: 0,
    rec: null, audios: new Set(), cleanups: [],
    players: {}, reads: {}, hostUid: null, editing: null, typingSeen: new Map(), typingTimer: null,
    lastTypingWrite: 0, typingOff: null, lastReadKey: null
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
    <div class="wc-vbar"></div>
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
  applyTheme(win, fab);
  S.fab = fab; S.win = win;

  const msgs = $('.wc-msgs', win), input = $('textarea', win), go = $('.wc-go', win);
  const downBtn = $('.wc-down', win), replyBar = $('.wc-replybar', win), emojiPanel = $('.wc-emojis', win);
  const subt = $('.wc-subt', win);
  S.msgs = msgs;

  // مؤشر "بيكتب..." بيفضل آخر عنصر في القايمة
  const typingEl = el('div', 'wc-typing');
  typingEl.innerHTML = '<div class="wc-av"></div><div><div class="wc-typing-who"></div><div class="wc-bub"><i></i><i></i><i></i></div></div>';
  msgs.appendChild(typingEl);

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

  // شريط الصوت: بيتنقل جوه الشات تحت الهيدر (ياخد مكانه ويزق الرسايل) ويرجع مكانه لما الشات يتقفل
  const voiceSlot = $('.wc-vbar', win);
  let voiceHome = null, voiceNext = null, voiceTimer = null;
  const pullVoice = () => {
    const bar = document.getElementById('voice-bar');
    if (!bar || bar.parentElement === voiceSlot) return;
    voiceHome = bar.parentElement; voiceNext = bar.nextSibling;
    voiceSlot.appendChild(bar); voiceSlot.classList.add('has');
  };
  const pushVoice = () => {
    clearInterval(voiceTimer); voiceTimer = null;
    const bar = voiceSlot.querySelector('#voice-bar');
    if (bar) {
      if (voiceHome && voiceHome.isConnected) voiceHome.insertBefore(bar, voiceNext && voiceNext.parentElement === voiceHome ? voiceNext : null);
      else bar.remove(); // voice.js بيعمله من جديد لو اتشال
    }
    voiceSlot.classList.remove('has');
  };

  // فتح/قفل
  const open = () => {
    pullVoice(); clearInterval(voiceTimer); voiceTimer = setInterval(pullVoice, 1200);
    applyTheme(win, fab);
    win.classList.add('open'); fab.style.display = 'none';
    S.unread = 0; updateBadge();
    fitViewport(); scrollToBottom(true); markReadNow();
    if (window.matchMedia('(pointer:fine)').matches) setTimeout(() => input.focus({ preventScroll: true }), 50);
  };
  S.cleanups.push(() => pushVoice());
  const close = () => { pushVoice(); win.classList.remove('open'); fab.style.display = ''; stopAllAudio(); emojiPanel.classList.remove('on'); input.blur(); stopTyping(); };
  fab.addEventListener('click', open);
  $('.wc-back', win).addEventListener('click', close);
  S.isOpen = () => win.classList.contains('open');

  function updateBadge() {
    badge.textContent = S.unread > 99 ? '99+' : String(S.unread);
    badge.style.display = S.unread > 0 ? 'flex' : 'none';
  }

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

  function nearBottom(px = 120) { return msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < px; }
  function scrollToBottom(force) {
    if (force || nearBottom()) { msgs.scrollTop = msgs.scrollHeight; S.pending = 0; refreshDown(); markReadNow(); }
  }
  function refreshDown() {
    const far = !nearBottom(250);
    downBtn.style.display = far ? 'block' : 'none';
    downBtn.innerHTML = '⬇' + (S.pending ? `<b>${S.pending}</b>` : '');
  }
  msgs.addEventListener('scroll', () => { if (nearBottom()) { S.pending = 0; markReadNow(); } refreshDown(); }, { passive: true });
  downBtn.addEventListener('click', () => { scrollToBottom(true); });

  // ----- قاعدة البيانات: كاتب/قاريء -----
  const dbp = (async () => {
    const { rtdb } = await initFirebase();
    const mod = await import(DB_URL);
    return { rtdb, ...mod };
  })();

  // مؤشر الكتابة: بنكتب رقم بيتجدد كل ٢٫٥ ثانية، وبنمسحه لما نبعت أو نسكت
  async function writeTyping(on) {
    try {
      const { rtdb, ref, set, remove, onDisconnect } = await dbp;
      const r = ref(rtdb, `rooms/${roomCode}/typing/${getUid()}`);
      if (on) { await set(r, Date.now()); try { onDisconnect(r).remove(); } catch (e) {} }
      else await remove(r);
    } catch (e) { /* مش مشكلة */ }
  }
  function noteTyping() {
    const now = Date.now();
    if (now - S.lastTypingWrite > 2500) { S.lastTypingWrite = now; writeTyping(true); }
    clearTimeout(S.typingOff);
    S.typingOff = setTimeout(stopTyping, 4000);
  }
  function stopTyping() {
    clearTimeout(S.typingOff); S.typingOff = null;
    if (S.lastTypingWrite) { S.lastTypingWrite = 0; writeTyping(false); }
  }
  S.cleanups.push(() => { if (S.lastTypingWrite) writeTyping(false); });

  // "اتقرأت": بنكتب آخر رسالة شفناها (بس لو الشات مفتوح واحنا تحت)
  let readTimer = null;
  function markReadNow() {
    if (!S.isOpen() || document.hidden) return;
    const keys = [...S.rows.keys()];
    const last = keys[keys.length - 1];
    if (!last || last === S.lastReadKey || !nearBottom(200)) return;
    S.lastReadKey = last;
    clearTimeout(readTimer);
    readTimer = setTimeout(async () => {
      try { const { rtdb, ref, set } = await dbp; await set(ref(rtdb, `rooms/${roomCode}/reads/${getUid()}`), last); } catch (e) {}
    }, 300);
  }
  const onVis = () => { if (!document.hidden) markReadNow(); };
  document.addEventListener('visibilitychange', onVis);
  S.cleanups.push(() => document.removeEventListener('visibilitychange', onVis));

  // ----- "شافها" بصور صغيرة (زي ماسنجر) -----
  // بنجمّع طلبات تحديث "تم القراءة" عشان ما نعيد الرسم مع كل تغيير في اللاعبين
  let seenTimer = null;
  function renderSeenSoon() { if (seenTimer) return; seenTimer = setTimeout(() => { seenTimer = null; if (!S.stopped) renderSeen(); }, 300); }
  // صور البروفايل (نفس اللي في باقي الموقع) بدل أول حرف من الاسم
  let avUi = null;
  const firstChar = (n) => Array.from(String(n || '؟').replace('🤖', '').trim())[0] || '؟';
  function paintAv(node, pl, name) {
    if (avUi) { try { node.innerHTML = avUi(pl, 'avatar-sm'); node.classList.add('img'); return; } catch (e) {} }
    node.classList.remove('img'); node.textContent = firstChar(name);
  }
  const avData = (m) => Object.assign({}, m, S.players[m.uid] || {});
  function repaintAvatars() {
    S.rows.forEach(r => { if (r._av && r._m) paintAv(r._av, avData(r._m), r._m.name); });
    S.rows.forEach(r => { if (r._seen) r._seen._sig = null; });
    renderSeen();
  }
  import('./ui.js').then(u => { if (u.renderAvatar && !S.stopped) { avUi = u.renderAvatar; repaintAvatars(); } }).catch(() => {});

  function renderSeen() {
    const me = getUid();
    const rowsArr = [...S.rows.entries()]; // مرتبة زمنياً
    // لكل قاريء: آخر رسالة key <= اللي قراها
    const perKey = new Map();
    Object.entries(S.reads).forEach(([uid, key]) => {
      if (uid === me || !key) return;
      let target = null;
      for (const [k] of rowsArr) { if (k <= key) target = k; else break; }
      if (!target) return;
      if (!perKey.has(target)) perKey.set(target, []);
      perKey.get(target).push(uid);
    });
    rowsArr.forEach(([k, row]) => {
      const box = row._seen; if (!box) return;
      const uids = perKey.get(k) || [];
      const sigK = uids.join(',') + '|' + uids.map(u => { const p = S.players[u] || {}; return (p.name || '') + ':' + (p.avatarId || '') + ':' + (p.photo ? String(p.photo).length : 0) + (avUi ? 'i' : ''); }).join(',');
      if (box._sig === sigK) return;            // مفيش تغيير: ما نلمسش الشاشة (بيخفف الهنج)
      box._sig = sigK;
      box.textContent = '';
      uids.forEach(uid => {
        const p = S.players[uid] || {};
        const dot = el('i', null, '');
        dot.style.background = (p.color && /^#[0-9a-f]{3,8}$/i.test(p.color)) ? p.color : nameColor(uid);
        paintAv(dot, Object.assign({ uid }, p), p.name);
        dot.title = p.name || '';
        box.appendChild(dot);
      });
      box.classList.toggle('on', uids.length > 0);
    });
    if (nearBottom(200)) msgs.scrollTop = msgs.scrollHeight;
  }

  // ----- مؤشر "فلان بيكتب..." -----
  function renderTyping() {
    const now = Date.now();
    const who = [];
    S.typingSeen.forEach((t, uid) => { if (uid !== getUid() && now - t < TYPING_TTL) who.push(uid); });
    if (!who.length) { typingEl.classList.remove('on'); return; }
    const first = S.players[who[0]] || {};
    const names = who.map(u => (S.players[u] || {}).name || 'لاعب');
    const av = $('.wc-av', typingEl);
    const sg = who[0] + ':' + (first.avatarId || '') + ':' + (first.photo ? String(first.photo).length : 0) + (avUi ? 'i' : '');
    if (av._sg !== sg) { av._sg = sg; paintAv(av, Object.assign({ uid: who[0] }, first), first.name); } // بنرسم الصورة بس لو اتغيّرت (مش كل ثانية)
    av.style.background = (first.color && /^#[0-9a-f]{3,8}$/i.test(first.color)) ? first.color : nameColor(who[0]);
    $('.wc-typing-who', typingEl).textContent = names.length > 2 ? 'كذا واحد بيكتبوا...' : names.join(' و ') + (names.length > 1 ? ' بيكتبوا...' : ' بيكتب...');
    const stick = nearBottom(200);
    const wasOn = typingEl.classList.contains('on');
    typingEl.classList.add('on');
    if (msgs.lastElementChild !== typingEl) msgs.appendChild(typingEl);
    if (stick && !wasOn) msgs.scrollTop = msgs.scrollHeight;
  }
  S.typingTimer = setInterval(renderTyping, 1000);

  // كتابة
  function onInput() {
    input.style.height = 'auto';
    if (input.value) input.style.height = Math.min(input.scrollHeight, 120) + 'px'; else input.style.height = '';
    go.textContent = input.value.trim() ? '➤' : '🎤';
    go.style.transform = input.value.trim() ? 'scaleX(-1)' : '';
    if (input.value.trim()) noteTyping(); else stopTyping();
  }
  input.addEventListener('input', onInput);
  input.addEventListener('blur', () => setTimeout(stopTyping, 1500));
  input.addEventListener('focus', () => { emojiPanel.classList.remove('on'); setTimeout(() => { fitViewport(); scrollToBottom(true); }, 250); });
  input.addEventListener('keydown', (e) => {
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
  function clearReply() { const wasEdit = !!S.editing; S.replyTo = null; S.editing = null; replyBar.classList.remove('on'); if (wasEdit) { input.value = ''; onInput(); } }
  keepFocusTap($('.wc-x', replyBar), clearReply, input);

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
    const { rtdb, ref, push } = await dbp;
    await push(ref(rtdb, `rooms/${roomCode}/chat`), data);
    return true;
  }
  async function sendText() {
    const text = input.value.trim().slice(0, MAX_TEXT);
    if (!text) return;
    if (S.editing) { // وضع التعديل: نحفظ على نفس الرسالة بدل ما نبعت جديدة
      const ed = S.editing; clearReply(); stopTyping(); Sound.click();
      if (text !== ed.text) await doEdit(ed, text);
      return;
    }
    input.value = ''; onInput(); stopTyping();
    Sound.click();
    try { await pushMessage({ text }); } catch (e) { toast('الرسالة ما اتبعتتش، جرّب تاني'); }
  }

  keepFocusTap(go, () => {
    if (S.rec) { finishRecording(true); return; }
    if (input.value.trim()) sendText(); else startRecording();
  }, input);

  // ----- تسجيل الصوت -----
  async function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      toast(window.isSecureContext === false ? 'التسجيل بيحتاج رابط https' : 'المتصفح ده مش بيدعم تسجيل الصوت، افتح الموقع من Chrome', 5000); return;
    }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { console.warn('المايك:', e); toast(micErrorText(e), 6500); return; }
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
      catch (e) { console.warn(e); toast('الرسالة الصوتية ما اتبعتتش. اتأكد إن قواعد Realtime Database اتنشرت (Publish)', 6000); }
    };
    mr.start(250);
    win.classList.add('wc-recording'); go.textContent = '➤'; go.style.transform = 'scaleX(-1)';
    const t = $('.wc-rect', win);
    rec.timer = setInterval(() => {
      const s = (Date.now() - rec.started) / 1000;
      t.textContent = fmtSec(s);
      noteTyping();
      if (s >= MAX_VOICE_SEC) finishRecording(true);
    }, 200);
  }
  function finishRecording(send) {
    const r = S.rec; if (!r) return;
    r.send = !!send;
    stopTyping();
    try { r.mr.state !== 'inactive' && r.mr.stop(); } catch (e) {}
  }
  S.finishRecording = finishRecording;
  keepFocusTap($('.wc-cancel', win), () => finishRecording(false), null);

  function toast(t, ms = 2600) {
    const old = $('.wc-toast', win); if (old) old.remove();
    const d = el('div', 'wc-toast', t); win.appendChild(d); setTimeout(() => d.remove(), ms);
  }

  // ----- قايمة الضغط المطوّل -----
  function showMenu(row, m, x, y) {
    closeMenu();
    const menu = el('div', 'wc-menu');
    const me = getUid(), host = isHost();
    if (!m.deleted) {
      const b1 = el('button', null, '↩  رد'); b1.onclick = () => { closeMenu(); setReply(m); };
      menu.appendChild(b1);
      if (!m.audio) {
        const b2 = el('button', null, '📋  نسخ');
        b2.onclick = async () => { closeMenu(); try { await navigator.clipboard.writeText(m.text); toast('اتنسخت'); } catch (e) { toast('النسخ مش متاح'); } };
        menu.appendChild(b2);
      }
      if (m.uid === me && !m.audio) {
        const be = el('button', null, '✏️  تعديل'); be.onclick = () => { closeMenu(); startEdit(m); };
        menu.appendChild(be);
      }
      if (m.uid === me) {
        const bd = el('button', null, '🗑  حذف');
        bd.onclick = () => { if (!bd._c) { bd._c = true; bd.textContent = '⚠️  اضغط تاني للتأكيد'; return; } closeMenu(); doDelete(m.key); };
        menu.appendChild(bd);
      }
    }
    if (host && (m.edited || m.deleted)) {
      const bp = el('button', null, m.pub ? '🙈  إخفاء العلامة عن الباقي' : (m.deleted ? '📢  إظهار "محذوفة" للجميع' : '📢  إظهار "معدّلة" للجميع'));
      bp.onclick = () => { closeMenu(); doPub(m.key, !m.pub); };
      menu.appendChild(bp);
    }
    if (!menu.children.length) return;
    win.appendChild(menu);
    const wr = win.getBoundingClientRect();
    menu.style.left = Math.min(Math.max(8, x - wr.left - 60), wr.width - 150) + 'px';
    menu.style.top = Math.min(Math.max(50, y - wr.top - 20), Math.max(50, wr.height - menu.offsetHeight - 70)) + 'px';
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

  function wireGestures(row, m) {
    let sx = 0, sy = 0, dx = 0, hold = null, swiping = false, moved = false;
    const clearHold = () => { if (hold) { clearTimeout(hold); hold = null; } };
    row.addEventListener('touchstart', (e) => {
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; swiping = false; moved = false;
      hold = setTimeout(() => { hold = null; if (!moved) { if (navigator.vibrate) navigator.vibrate(15); showMenu(row, row._m || m, sx, sy); } }, 480);
    }, { passive: true });
    row.addEventListener('touchmove', (e) => {
      const t = e.touches[0]; dx = t.clientX - sx; const dy = t.clientY - sy;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { moved = true; clearHold(); }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) { swiping = true; row.style.transform = `translateX(${Math.max(-70, Math.min(70, dx))}px)`; }
    }, { passive: true });
    const end = () => {
      clearHold();
      if (swiping && Math.abs(dx) > 55) { if (navigator.vibrate) navigator.vibrate(10); { const cm = row._m || m; if (!cm.deleted) setReply(cm); } }
      row.style.transform = ''; swiping = false;
    };
    row.addEventListener('touchend', end);
    row.addEventListener('touchcancel', end);
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); showMenu(row, row._m || m, e.clientX, e.clientY); });
    // كليك على الرسالة: بيظهر/يخبي وقتها (زي ماسنجر)
    row.addEventListener('click', (e) => { if (e.target.closest('a,button,.wc-wave,.wc-quote')) return; if (!moved) row.classList.toggle('showtime'); });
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
    paint(0);
    function ensure() {
      if (audio) return audio;
      if (!String(m.audio).startsWith('data:audio/')) return null;
      audio = new Audio(m.audio); S.audios.add(audio);
      audio.addEventListener('timeupdate', () => { paint(Math.min(1, audio.currentTime / total)); tm.textContent = fmtSec(audio.currentTime); });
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

  // ----- تعديل / حذف / إظهار للجميع -----
  const isHost = () => !!S.hostUid && S.hostUid === getUid();
  // القائد بيشوف علامة (معدّلة/محذوفة) + الأصل. الباقي بيشوف النص الجديد عادي، والمحذوفة بتختفي عندهم، إلا لو القائد داس "إظهار للجميع" (pub).
  function modeOf(m) {
    if (m.deleted) return m.pub === true ? 'del-pub' : isHost() ? 'del-host' : 'gone';
    return 'ok';
  }
  function paintBody(row, m) {
    const body = row._body; if (!body) return;
    const mode = modeOf(m), host = isHost(), pub = m.pub === true;
    row.classList.toggle('gone', mode === 'gone');
    body.textContent = '';
    if (mode === 'del-pub') {
      body.appendChild(el('div', 'wc-del', '🚫 رسالة محذوفة'));
    } else if (mode === 'del-host') { // القائد مش بيشوف محتوى المحذوفة: بس علامة وهو اللي يقرر يظهرها للناس ولا لا
      body.appendChild(el('div', 'wc-del', '🗑 رسالة محذوفة'));
      body.appendChild(el('div', 'wc-mark', 'إنت بس اللي شايف إنها اتحذفت'));
    } else {
      if (m.audio) body.appendChild(buildVoice(m));
      else { const tx = el('div', 'wc-text'); tx.dir = 'auto'; linkify(tx, String(m.text || '')); body.appendChild(tx); }
      if (m.edited && (host || pub)) body.appendChild(el('div', 'wc-mark', pub ? '✏️ معدّلة' : '✏️ معدّلة · إنت بس اللي شايف'));
    }
  }
  const repaintAll = () => S.rows.forEach(r => { if (r._m) paintBody(r, r._m); });
  async function dbUpdate(key, up) {
    const { rtdb, ref, update } = await dbp;
    await update(ref(rtdb, `rooms/${roomCode}/chat/${key}`), up);
  }
  function startEdit(m) {
    clearReply();
    S.editing = { key: m.key, text: String(m.text || '') };
    $('b', replyBar).textContent = '✏️ تعديل الرسالة';
    $('span', replyBar).textContent = S.editing.text.slice(0, 80);
    replyBar.classList.add('on');
    input.value = S.editing.text; onInput();
    input.focus({ preventScroll: true });
  }
  async function doEdit(ed, text) {
    // النص القديم مش بيتخزن خالص
    try { await dbUpdate(ed.key, { text, edited: Date.now() }); } catch (e) { toast('التعديل ما اتحفظش، جرّب تاني'); }
  }
  async function doDelete(key) {
    const row = S.rows.get(key); const cur = (row && row._m) || {};
    const up = { deleted: true, text: '🗑' }; // المحتوى بيتمسح فعلاً (حتى القائد ميقدرش يرجّعه)
    if (cur.audio) up.audio = null;
    try { await dbUpdate(key, up); } catch (e) { toast('الحذف ما تمش، جرّب تاني'); } }
  async function doPub(key, on) { try { await dbUpdate(key, { pub: !!on }); toast(on ? 'ظهرت للجميع' : 'اتخفت عن الباقي'); } catch (e) { toast('ما تمش، جرّب تاني'); } }

  // ----- رسم رسالة -----
  let prevRow = null;
  function renderMessage(key, m, isInitial) {
    if (S.rows.has(key)) return;
    m.key = key;
    const ts = Number(m.timestamp) || Date.now();
    const mine = m.uid === getUid();

    const newDay = S.lastDay !== dayKey(ts);
    const gap = S.lastMsg && ts - S.lastMsg.ts > 15 * 60 * 1000;
    if (newDay || gap) {
      msgs.insertBefore(el('div', 'wc-day', `${dayLabel(ts)} ${timeStr(ts)}`), typingEl);
      S.lastDay = dayKey(ts); S.lastMsg = null;
    }
    const grouped = !!(S.lastMsg && S.lastMsg.uid === m.uid && ts - S.lastMsg.ts < 180000);
    const row = el('div', `wc-row ${mine ? 'mine' : 'theirs'}${grouped ? '' : ' first'} last`);
    row.dataset.key = key;
    if (grouped && prevRow) prevRow.classList.remove('last');

    if (!mine) {
      const av = el('div', 'wc-av' + (grouped ? ' ghost' : ''), '');
      av.style.background = colorFor(m);
      row._av = av; paintAv(av, avData(m), m.name);
      row.appendChild(av);
    }
    const bub = el('div', 'wc-bub');
    if (!mine && !grouped) { const n = el('div', 'wc-name', m.name || 'لاعب'); n.style.color = nameColor(m.uid || m.name); bub.appendChild(n); }

    if (m.reply && m.reply.text) {
      const q = el('div', 'wc-quote'); q.appendChild(el('b', null, m.reply.name || '')); q.appendChild(el('span', null, m.reply.text));
      q.addEventListener('click', () => {
        const target = S.rows.get(m.reply.key);
        if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.classList.add('wc-flash'); setTimeout(() => target.classList.remove('wc-flash'), 1200); }
      });
      bub.appendChild(q);
    }
    const body = el('div', 'wc-body'); bub.appendChild(body);
    bub.appendChild(el('div', 'wc-meta', timeStr(ts)));
    row._body = body; row._m = m;
    paintBody(row, m);
    row.appendChild(bub);
    wireGestures(row, m);

    const seen = el('div', 'wc-seen' + (mine ? ' mine' : ''));
    row._seen = seen;

    const stick = nearBottom() || mine || isInitial;
    msgs.insertBefore(row, typingEl);
    msgs.insertBefore(seen, typingEl);
    S.rows.set(key, row);
    S.lastMsg = { uid: m.uid, ts };
    prevRow = row;

    // لو اللي بيكتب بعت رسالته، نشيل مؤشره فوراً
    if (!mine && S.typingSeen.has(m.uid)) { S.typingSeen.delete(m.uid); renderTyping(); }

    if (stick) { msgs.scrollTop = msgs.scrollHeight; if (!isInitial) markReadNow(); }
    else { S.pending++; refreshDown(); }

    if (!isInitial && !mine && !S.isOpen()) { S.unread++; updateBadge(); }
    if (!isInitial) renderSeen();
  }

  // ----- الاستماع -----
  (async () => {
    try {
      const { rtdb, ref, query, limitToLast, get, onChildAdded, onChildChanged, onValue } = await dbp;
      if (S.stopped) return;

      // اللاعبين (للأسماء والألوان وعدد المتصلين)
      S.unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/players`), (snap) => {
        S.players = snap.val() || {};
        const avSig = JSON.stringify(Object.values(S.players).map(p => p && [p.uid, p.avatarId, p.photo ? String(p.photo).length : 0]));
        if (avSig !== S._avSig) { S._avSig = avSig; repaintAvatars(); }
        const online = Object.values(S.players).filter(p => p && p.online !== false).length;
        subt.innerHTML = `الغرفة <bdi>${String(roomCode).replace(/[^A-Za-z0-9]/g, '')}</bdi> · ${online} متصل`;
        renderSeenSoon(); renderTyping();
      }));
      // مين القائد (عشان نعرف نظهر علامة معدّلة/محذوفة)
      S.unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/meta/hostUid`), (snap) => { S.hostUid = snap.val() || null; repaintAll(); }));
      // مين بيكتب
      S.unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/typing`), (snap) => {
        const v = snap.val() || {};
        const now = Date.now();
        // بنقيس من وقت ما "إحنا" شفنا التغيير (مش من ساعة الجهاز التاني)
        Object.keys(v).forEach(uid => { const prev = S._typingVals && S._typingVals[uid]; if (prev !== v[uid]) S.typingSeen.set(uid, now); });
        [...S.typingSeen.keys()].forEach(uid => { if (!(uid in v)) S.typingSeen.delete(uid); });
        S._typingVals = v;
        renderTyping();
      }));
      // مين قرا لحد فين
      S.unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/reads`), (snap) => { S.reads = snap.val() || {}; renderSeenSoon(); }));

      const q = query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(25));
      try { const snap = await get(q); snap.forEach(c => { S.initial.add(c.key); }); } catch (e) {}
      if (S.stopped) return;
      S.unsubs.push(onChildAdded(q, (snap) => {
        if (S.stopped) return;
        const m = snap.val();
        if (!m || typeof m !== 'object') return;
        renderMessage(snap.key, m, S.initial.has(snap.key));
      }));
      S.unsubs.push(onChildChanged(q, (snap) => { // تعديل / حذف / إظهار للجميع
        if (S.stopped) return;
        const m = snap.val(); if (!m || typeof m !== 'object') return;
        m.key = snap.key;
        const row = S.rows.get(snap.key); if (!row) return;
        row._m = m; paintBody(row, m);
        if (S.editing && S.editing.key === snap.key && m.deleted) clearReply();
      }));
      renderSeen();
    } catch (e) { console.warn('الدردشة ما اشتغلتش:', e); }
  })();
}

export function cleanupChat() {
  const S = state;
  state = null;
  if (S) {
    S.stopped = true;
    S.unsubs.forEach(u => { try { if (typeof u === 'function') u(); } catch (e) {} });
    clearInterval(S.typingTimer); clearTimeout(S.typingOff);
    try { S.finishRecording && S.finishRecording(false); } catch (e) {}
    S.audios.forEach(a => { try { a.pause(); } catch (e) {} });
    S.cleanups.forEach(f => { try { f(); } catch (e) {} });
  }
  ['wc-fab', 'wc-win', 'chat-fab', 'chat-window'].forEach(id => { const x = document.getElementById(id); if (x) x.remove(); });
}
