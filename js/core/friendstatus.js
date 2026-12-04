// حالة الاتصال (متصل / آخر ظهور) بتاعتي وبتاعة أصدقائي. بتتخزّن في Realtime Database (مجاني وخفيف) مش في Firestore.
// بتتكتب مرة لما تفتح الموقع، ومرة لما تقفل أو تغيّر التبويب. مفيش كتابة كل ثانية.
import { initFirebase } from '../firebase-config.js';
import { getUid, waitForAuth } from './session.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const HIDE_KEY = 'hidestatus';
let started = false, rt = null, m = null, myRef = null;
const subs = new Map();   // uid -> { n, off, last, cbs:Set }

// الحالة (متصل / آخر ظهور) دايماً ظاهرة لأصدقائك، ومفيش خيار لإخفائها
export const isHidden = () => false;
export function setHidden() { try { localStorage.removeItem(HIDE_KEY); } catch (e) { /* خلاص */ } push(); }
try { localStorage.removeItem(HIDE_KEY); } catch (e) { /* خلاص */ }

function push() {
  if (!myRef || !m) return;
  const away = document.visibilityState === 'hidden';
  const val = isHidden() ? { h: 1, t: m.serverTimestamp() } : { on: 1, a: away ? 1 : 0, t: m.serverTimestamp() };
  m.set(myRef, val).catch(() => {});
}

export async function initStatus() {
  if (started) return; started = true;
  try {
    await waitForAuth(); const uid = getUid(); if (!uid) { started = false; return; }
    const f = await initFirebase(); rt = f.rtdb; m = await import(DB);
    myRef = m.ref(rt, `presence/${uid}`);
    m.onValue(m.ref(rt, '.info/connected'), (s) => {
      if (!s.val()) return;
      // لما الاتصال يقطع (قفلت الموقع أو النت وقع) السيرفر نفسه بيكتب "مش متصل" + وقت آخر ظهور
      m.onDisconnect(myRef).set(isHidden() ? { h: 1, t: m.serverTimestamp() } : { on: 0, t: m.serverTimestamp() }).then(push).catch(() => {});
    });
    document.addEventListener('visibilitychange', push);
    window.addEventListener('pagehide', () => { try { m.set(myRef, isHidden() ? { h: 1, t: Date.now() } : { on: 0, t: Date.now() }); } catch (e) { /* خلاص */ } });
    window.addEventListener('pageshow', push);
  } catch (e) { started = false; }
}

// بيتابع حالة صديق (بيرجّع دالة لإلغاء المتابعة)
export function watchStatus(uid, cb) {
  let s = subs.get(uid);
  if (!s) {
    s = { cbs: new Set(), last: undefined, off: null }; subs.set(uid, s);
    (async () => {
      try {
        if (!rt) { await initStatus(); let i = 0; while (!rt && i++ < 40) await new Promise((r) => setTimeout(r, 150)); }
        if (!rt || !subs.has(uid)) return;
        s.off = m.onValue(m.ref(rt, `presence/${uid}`), (snap) => { s.last = snap.val() || null; s.cbs.forEach((f) => f(s.last)); }, () => {});
      } catch (e) { /* خلاص */ }
    })();
  }
  s.cbs.add(cb); if (s.last !== undefined) cb(s.last);
  return () => { s.cbs.delete(cb); if (!s.cbs.size) { try { s.off && s.off(); } catch (e) { /* خلاص */ } subs.delete(uid); } };
}

// تحويل الحالة لنص ولون
export function describe(v) {
  if (!v || v.h) return { k: 'none', text: '' };
  if (v.on && !v.a) return { k: 'on', text: 'متصل الآن' };
  if (v.on && v.a) return { k: 'away', text: 'فاتح الموقع (في الخلفية)' };
  const t = v.t; if (!t) return { k: 'off', text: 'مش متصل' };
  const d = Date.now() - t, min = Math.floor(d / 60000);
  let txt;
  if (min < 1) txt = 'دلوقتي'; else if (min < 60) txt = `من ${min} دقيقة`; else if (min < 1440) txt = `من ${Math.floor(min / 60)} ساعة`;
  else { const days = Math.floor(min / 1440); txt = days === 1 ? 'امبارح' : `من ${days} يوم`; }
  let hm = ''; try { hm = new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }); } catch (e) { /* خلاص */ }
  return { k: 'off', text: `آخر ظهور ${txt}${min >= 60 && min < 1440 ? ' (' + hm + ')' : ''}` };
}
