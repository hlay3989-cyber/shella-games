// شاشة اختيار مسار الصوت: بلوتوث / سماعة المكالمات (الأذن) / المكبر (الصوت العالي).
// بتشتغل عن طريق اختيار المايك (Speakerphone / Headset earpiece / Bluetooth headset)، وده اللي أندرويد بيربط بيه مسار الصوت كله.
import { listInputs } from './audiodev.js';
export const KIND_TXT = { bt: 'بلوتوث', ear: 'سماعة المكالمات', spk: 'المكبر', auto: 'السماعة' };
export const currentRouteName = async (kind) => KIND_TXT[kind] || KIND_TXT.auto;

let styled = false;
function css() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `.ar-back{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.45);opacity:0;transition:opacity .22s;display:flex;align-items:flex-end;justify-content:center}
.ar-back.in{opacity:1}
.ar-sheet{width:min(520px,100%);background:rgba(24,26,40,.97);border-radius:26px 26px 0 0;padding:14px 16px calc(env(safe-area-inset-bottom) + 18px);color:#fff;transform:translateY(100%);transition:transform .32s cubic-bezier(.2,.9,.25,1.05);box-shadow:0 -10px 40px rgba(0,0,0,.5)}
.ar-back.in .ar-sheet{transform:none}
.ar-grip{width:42px;height:4px;border-radius:4px;background:rgba(255,255,255,.3);margin:0 auto 12px}
.ar-t{font-weight:800;font-size:17px;text-align:center;margin-bottom:12px}
.ar-opts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.ar-o{display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 6px;border-radius:18px;border:1.5px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:#fff;font:inherit;font-size:13px;cursor:pointer;transition:transform .15s,background .2s,border-color .2s;opacity:0;transform:translateY(14px) scale(.96);animation:arIn .38s cubic-bezier(.2,.9,.3,1.2) forwards}
.ar-o:nth-child(2){animation-delay:.06s}.ar-o:nth-child(3){animation-delay:.12s}
@keyframes arIn{to{opacity:1;transform:none}}
.ar-o:active{transform:scale(.94)}
.ar-o .ai{font-size:28px}
.ar-o.sel{background:rgba(124,92,255,.35);border-color:#a78bfa;box-shadow:0 0 0 3px rgba(167,139,250,.25)}
.ar-o.na{opacity:.45}
.ar-o small{font-size:11px;opacity:.75;min-height:14px;text-align:center}
.ar-note{margin-top:10px;font-size:12.5px;line-height:1.7;opacity:.8;text-align:center}
.ar-ref{margin-top:12px;width:100%;padding:12px;border-radius:14px;border:0;background:rgba(255,255,255,.12);color:#fff;font:inherit;font-weight:700;cursor:pointer}`;
  document.head.appendChild(s);
}

// getKind(): المسار الحالي | setKind(kind): بيحوّل | onRefresh(): تحديث الصوت
export async function openRoute({ getKind, setKind, onRefresh }) {
  css();
  if (document.querySelector('.ar-back')) return;
  let ins = await listInputs();
  const w = document.createElement('div'); w.className = 'ar-back';
  const close = () => { w.classList.remove('in'); setTimeout(() => w.remove(), 280); };
  function draw() {
    const cur = getKind();
    const has = (k) => ins.some(i => i.kind === k);
    const card = (k, ico, name) => `<button type="button" class="ar-o ${cur === k ? 'sel' : ''} ${has(k) ? '' : 'na'}" data-k="${k}"><span class="ai">${ico}</span><span>${name}</span><small>${cur === k ? 'شغّالة دلوقتي' : has(k) ? '' : (k === 'bt' ? 'مش موصّل' : 'مش ظاهرة')}</small></button>`;
    w.innerHTML = `<div class="ar-sheet"><div class="ar-grip"></div><div class="ar-t">🔈 الصوت يطلع من فين؟</div>
      <div class="ar-opts">${card('bt', '🎧', 'بلوتوث')}${card('ear', '📞', 'سماعة المكالمات')}${card('spk', '🔊', 'المكبر')}</div>
      <div class="ar-note">الاختيار ده بيغيّر المايك المستخدم كمان (مايك البلوتوث أو مايك التليفون). لو الصوت ما اتغيّرش دوس 🔄.</div>
      <button type="button" class="ar-ref" id="ar-ref">🔄 تحديث الصوت</button></div>`;
  }
  draw(); document.body.appendChild(w); void w.offsetWidth; w.classList.add('in');
  w.addEventListener('click', async (e) => {
    if (e.target === w) { close(); return; }
    if (e.target.closest('#ar-ref')) { try { await onRefresh(); } catch (er) { /* خلاص */ } close(); return; }
    const c = e.target.closest('[data-k]'); if (!c) return;
    const k = c.dataset.k; if (!ins.some(i => i.kind === k)) return;
    try { await setKind(k); } catch (er) { /* خلاص */ }
    ins = await listInputs(); draw(); setTimeout(close, 450);
  });
}
