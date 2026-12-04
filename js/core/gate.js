// بوابة الدخول: الموقع مش بيفتح غير بكلمة السر (بتتكتب مرة واحدة بس وبتتحفظ على الجهاز).
// الكلمة الصح محفوظة في Firebase عند الإدارة (gate/pass) ومحدش يقدر يقراها من الموقع. القواعد هي اللي بتقارن.
// أصحابك اللي دخلوا بيتسجّلوا في members/{uid}. لو عايز تطرد حد: امسح اسمه من members في Firebase.
import { initFirebase } from '../firebase-config.js';
import { waitForAuth, getUid } from './session.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const KEY = 'shella_gate_ok';
let passed = false;

// توحيد الكتابة: همزات وتشكيل ومسافات (عشان "أم السيد" و"ام السيد" يبقوا واحد)
export function normPass(s) {
  return String(s || '').replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();
}

function overlay() {
  const o = document.createElement('div'); o.id = 'gate-ov';
  o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0f1117;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;font-family:inherit;direction:rtl';
  document.body.appendChild(o); return o;
}

export async function passGate() {
  if (passed) return true;
  const ov = overlay();
  ov.innerHTML = '<div style="text-align:center;opacity:.8">🔒 بنتأكد…</div>';
  let uid = null, rtdb = null, m = null, chk = 'الفحص ماحصلش (مفيش اتصال أو تسجيل دخول)';
  try { await waitForAuth(); uid = getUid(); const f = await initFirebase(); rtdb = f.rtdb; m = await import(DB); } catch (e) { /* هنتعامل تحت */ }
  const done = () => { passed = true; try { localStorage.setItem(KEY, uid || '1'); } catch (e) { /* خلاص */ } ov.remove(); return true; };
  if (uid && rtdb) {
    try { const s = await m.get(m.ref(rtdb, `members/${uid}`)); if (s.exists()) return done(); chk = 'القاعدة ردّت: مفيش اسمك في members'; }
    catch (e) { chk = 'فشل الفحص: ' + String((e && (e.code || e.message)) || e).slice(0, 90); try { if (localStorage.getItem(KEY) === uid) return done(); } catch (e2) { /* خلاص */ } }   // النت واقع لحظة: لو دخل قبل كده نسيبه
  }
  let tries = 0, lockUntil = 0;
  ov.innerHTML = `<div style="width:min(360px,100%);text-align:center">
    <div style="font-size:54px">🔒</div><h2 style="margin:8px 0 4px">ألعاب شيلا</h2>
    <p style="opacity:.8;margin:0 0 16px">الموقع خاص بالشلة. اكتب كلمة السر عشان تدخل (مرة واحدة بس).</p>
    <input id="gate-i" type="password" autocomplete="off" placeholder="كلمة السر" style="width:100%;box-sizing:border-box;padding:14px;border-radius:14px;border:1px solid #444a6a;background:#171a26;color:#fff;font:inherit;font-size:18px;text-align:center">
    <button id="gate-b" type="button" style="margin-top:12px;width:100%;padding:14px;border-radius:14px;border:0;background:#6d4aff;color:#fff;font:inherit;font-size:18px;font-weight:700">دخول</button>
    <div id="gate-m" style="margin-top:12px;min-height:22px;color:#fca5a5"></div>
    <div style="margin-top:18px;padding-top:14px;border-top:1px solid #2c3048;font-size:13px;opacity:.85">مش عارف كلمة السر؟ ابعت الكود ده لصاحبك يدخلك:
      <div id="gate-c" dir="ltr" style="margin:8px 0;padding:8px;border-radius:10px;background:#1a1d2b;word-break:break-all;user-select:all;font-family:monospace;font-size:13px">${uid || '(مفيش اتصال)'}</div>
      <button id="gate-cp" type="button" style="padding:10px 16px;border-radius:12px;border:1px solid #444a6a;background:transparent;color:#fff;font:inherit">📋 انسخ كودي</button>
      <div dir="rtl" style="margin-top:10px;font-size:11px;opacity:.6">تشخيص: ${chk}</div></div></div>`;
  const inp = ov.querySelector('#gate-i'), msg = ov.querySelector('#gate-m'), btn = ov.querySelector('#gate-b');
  return new Promise((resolve) => {
    const go = async () => {
      if (!uid || !rtdb) { msg.textContent = 'مفيش اتصال بالسيرفر. اتأكد من النت وافتح الموقع تاني.'; return; }
      if (Date.now() < lockUntil) { msg.textContent = `استنى ${Math.ceil((lockUntil - Date.now()) / 1000)} ثانية وحاول تاني`; return; }
      const p = normPass(inp.value); if (!p) return;
      btn.disabled = true; msg.textContent = '';
      try {
        await m.set(m.ref(rtdb, `members/${uid}`), { p, at: Date.now() });
        done(); resolve(true);
      } catch (e) {
        btn.disabled = false; tries++;
        if (tries >= 5) { lockUntil = Date.now() + 30000; tries = 0; msg.textContent = 'محاولات كتير. استنى 30 ثانية.'; }
        else msg.textContent = /PERMISSION|permission/.test(String(e && (e.code || e.message))) ? 'الكلمة غلط ❌' : 'حصل خطأ، حاول تاني';
      }
    };
    const cp = ov.querySelector('#gate-cp');
    if (cp) cp.addEventListener('click', async () => {
      const t = uid || ''; let ok = false;
      try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { try { const r = document.createRange(); r.selectNodeContents(ov.querySelector('#gate-c')); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); ok = document.execCommand('copy'); } catch (e2) { /* خلاص */ } }
      cp.textContent = ok ? '✅ اتنسخ، ابعته لصاحبك' : 'اضغط على الكود وانسخه بإيدك'; setTimeout(() => { cp.textContent = '📋 انسخ كودي'; }, 3000);
    });
    btn.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    setTimeout(() => inp.focus(), 100);
  });
}

// بيسجّل اسمك جنب كودك في members عشان تعرف مين دخل (بتشوفه من Firebase)
export async function tagMember(name) {
  try {
    if (!passed || !name) return; const uid = getUid(); if (!uid) return;
    const { rtdb } = await initFirebase(); const m = await import(DB);
    await m.set(m.ref(rtdb, `members/${uid}/n`), String(name).slice(0, 30));
  } catch (e) { /* مش مهم */ }
}
