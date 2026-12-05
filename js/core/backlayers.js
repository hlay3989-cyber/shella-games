// قانون عام: أي شاشة/نافذة بتتفتح فوق الصفحة (شات، قايمة، نافذة تأكيد، شاشة كروت...) زرار الرجوع بيقفلها الأول
// بدل ما يخرّجك من اللعبة أو الغرفة. بيراقب الصفحة تلقائياً فمش محتاج تعديل في كل لعبة.
// لو عايز عنصر معيّن يتجاهله: حط عليه data-no-back. ولو عايز تحدد زرار القفل: حط عليه data-back-close.
import { pushOverlay, isGuardBusy, setGuardDismiss } from './router.js';

const SKIP = '#pause-ov,#spect-bar,#tools-row,#voice-bar,.wc-fab,[data-no-back]';
const KW = /modal|overlay|sheet|popup|dialog|drawer|panel|menu|lightbox|wc-win/i;
const CLOSE_TXT = /^\s*(كمل|ابقى|خليك|✕|✖|×|x|إغلاق|اغلاق|اقفل|إلغاء|الغاء|رجوع|تراجع|لا|خليك|close|cancel|back)(?![\p{L}\p{N}])/iu;
const CLOSE_CLS = /close|cancel|back|dismiss/i;
const tracked = new Map();
const pending = new Set();
const attrTargets = new Set();   // عناصر اتغيّرت خصائصها (class/hidden/style) مش اتضافت جديدة
let timer = 0;

function cand(el) {   // مرشّح؟ (فحص رخيص قبل getComputedStyle)
  if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return false;
  if (el.matches(SKIP) || el.closest(SKIP)) return false;
  return el.parentElement === document.body || KW.test((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')) || (el.style && el.style.position === 'fixed');
}
function isLayer(el) {
  if (!el.isConnected) return false;
  const cs = getComputedStyle(el);
  if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
  const r = el.getBoundingClientRect(), area = r.width * r.height;
  if (area <= 0) return false;
  return area >= innerWidth * innerHeight * 0.35 || (KW.test((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')) && area > 8000);
}
// لوحة عادية (مش ثابتة على الشاشة) اتفتحت جوه اللعبة (زي إعدادات الشطرنج): ليها زرار ✕ وحجمها محترم
const X_ONLY = /^\s*(✕|✖|×|x|✗)\s*$/i;
function hasX(el) { const d = el.querySelector('[data-back-close]'); if (d) return true; for (const b of el.querySelectorAll('button,[role=button]')) if (X_ONLY.test(b.textContent || '') || /close|إغلاق|اغلاق/i.test(b.getAttribute('aria-label') || '')) return true; return false; }
function inlineVisible(el) {
  if (!el.isConnected || el.hidden) return false;
  const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  const r = el.getBoundingClientRect(); return r.height >= 100 && r.width >= innerWidth * 0.5;
}
function inlineLayer(el) { return !el.matches(SKIP) && !el.closest(SKIP) && inlineVisible(el) && hasX(el); }
function closeBtn(el) {
  const d = el.querySelector('[data-back-close]'); if (d) return d;
  const bs = el.querySelectorAll('button,[role=button],a,.btn,span[onclick]');
  for (const b of bs) { if (X_ONLY.test(b.textContent || '')) return b; }
  for (const b of bs) { const t = (b.getAttribute('aria-label') || b.textContent || '').replace(/[\u064B-\u0652\u0640]/g, '').trim(); if (t.length <= 24 && CLOSE_TXT.test(t)) return b; }
  for (const b of bs) { if (CLOSE_CLS.test(typeof b.className === 'string' ? b.className : '')) return b; }
  return null;
}
function closeEl(el) {
  const b = closeBtn(el);
  if (b) b.click(); else el.remove();
  setTimeout(() => { if ((cand(el) && isLayer(el)) || inlineLayer(el)) track(el); }, 350);   // لو لسه مفتوح (مثلاً سؤال تاني) نمسكه تاني
}
function track(el) {
  if (tracked.has(el) || isGuardBusy()) return;   // نافذة سؤال الخروج بيتعامل معاها الراوتر
  for (const t of tracked.keys()) if (t.contains(el) || el.contains(t)) return;   // طبقة جوه طبقة: بنمسك الخارجية
  const info = { popped: false, inline: !isLayer(el) };
  info.release = pushOverlay(() => { info.popped = true; tracked.delete(el); closeEl(el); });
  tracked.set(el, info);
}
function sweep() {
  for (const [el, info] of [...tracked]) {
    if (!el.isConnected || !(info.inline ? inlineVisible(el) : isLayer(el))) { tracked.delete(el); if (!info.popped) info.release(); }
  }
}
function flush() {
  timer = 0;
  const items = [...pending]; pending.clear();
  for (const n of items) { if (cand(n) && isLayer(n)) track(n); else if (attrTargets.has(n) && inlineLayer(n)) track(n); }
  attrTargets.clear();
  sweep();
}
export function initBackLayers() {
  if (window.__backLayers) return; window.__backLayers = true;
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'childList') m.addedNodes.forEach(n => { if (n.nodeType === 1) pending.add(n); });
      else if (m.target.nodeType === 1) { pending.add(m.target); attrTargets.add(m.target); }
    }
    if (!timer) timer = setTimeout(flush, 60);
  });
  setGuardDismiss(() => {   // رجوع وسؤال الخروج مفتوح = كمّل لعب
    const kids = [...document.body.children].reverse();
    for (const el of kids) { if (cand(el) && isLayer(el)) { const b = closeBtn(el); if (b) { b.click(); return; } } }
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
}
