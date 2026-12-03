// شاشة الإعدادات: المظهر + الصوت + الاهتزاز + طريقة اللعب
import { navigate } from '../core/router.js';
import { Sound } from '../core/sound.js';
import { PRESETS, BGS, getTheme, saveTheme, isVibrationOn, setVibration } from '../core/theme.js';

export async function renderSettings(root) {
  const t = getTheme();
  const on = (b) => (b ? 'on' : '');
  root.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:var(--s-sm)">
      <h1 class="page-title" style="margin:0">الإعدادات ⚙️</h1>
      <button class="icon-btn" id="st-back" type="button" aria-label="رجوع">✕</button>
    </div>

    <div class="st-sec">المظهر</div>
    <div class="card">
      <div class="st-lbl">الثيم</div>
      <div class="presets" id="presets">
        ${PRESETS.map((p) => `<button class="preset ${t.preset === p.id ? 'on' : ''}" data-id="${p.id}" type="button"><span class="sw" style="background:${p.sw}"></span><span>${p.name}</span></button>`).join('')}
      </div>
      <div class="st-lbl mt-md">درجة اللون</div>
      <input type="range" class="rng hue" id="r-hue" min="0" max="360" value="${t.hue}">
      <div class="st-lbl mt-md">فتح / غمق اللون</div>
      <input type="range" class="rng lit" id="r-lit" min="35" max="82" value="${t.light}">
    </div>
    <div class="card">
      <div class="st-lbl">شكل الخلفية</div>
      <div class="chips" id="bgs">
        ${BGS.map((b) => `<button class="chip ${t.bg === b.id ? 'on' : ''}" data-id="${b.id}" type="button">${b.name}</button>`).join('')}
      </div>
    </div>

    <div class="st-sec">راحة العين 👁</div>
    <div class="card">
      <div class="st-row" style="padding:0 0 8px"><span>وضع مريح للعين</span><button class="tgl ${on(t.comfort)}" id="tg-cf" type="button" aria-label="وضع مريح"><i></i></button></div>
      <p class="hint">نفس ألوانك بس من غير اللمعان الزيادة: نص أنعم، ألوان أهدى شوية، من غير ظلال وتوهّج، والخلفية المتحركة تقف.</p>
      <div class="st-lbl mt-md">تعتيم الشاشة: <span id="v-dim">${t.dim}%</span></div>
      <input type="range" class="rng" id="r-dim" min="0" max="60" value="${t.dim}">
      <div class="st-lbl mt-md">فلتر دافي (يقلل الأزرق): <span id="v-warm">${t.warm}%</span></div>
      <input type="range" class="rng" id="r-warm" min="0" max="100" value="${t.warm}">
    </div>

    <div class="st-sec">التفضيلات</div>
    <div class="card st-list">
      <div class="st-row"><span>🔊 مؤثرات صوتية</span><button class="tgl ${on(!Sound.isMuted())}" id="tg-snd" type="button" aria-label="مؤثرات صوتية"><i></i></button></div>
      <div class="st-row"><span>📳 الاهتزاز عند اللمس</span><button class="tgl ${on(isVibrationOn())}" id="tg-vib" type="button" aria-label="الاهتزاز"><i></i></button></div>
      <button class="st-row st-link" id="st-howto" type="button"><span>❓ طريقة اللعب</span><span class="muted">‹</span></button>
    </div>
    <p class="hint center mt-md">الإعدادات دي بتتحفظ على جهازك.</p>`;

  const q = (s) => root.querySelector(s);
  q('#st-back').addEventListener('click', () => navigate('account'));
  q('#st-howto').addEventListener('click', () => navigate('howto'));

  q('#presets').addEventListener('click', (e) => {
    const b = e.target.closest('.preset'); if (!b) return;
    const p = PRESETS.find((x) => x.id === b.dataset.id); Sound.click();
    saveTheme({ preset: p.id, skin: p.skin, hue: p.hue });
    q('#r-hue').value = p.hue;
    root.querySelectorAll('.preset').forEach((x) => x.classList.toggle('on', x === b));
  });
  q('#r-hue').addEventListener('input', (e) => { saveTheme({ hue: +e.target.value, preset: 'custom' }); root.querySelectorAll('.preset').forEach((x) => x.classList.remove('on')); });
  q('#r-lit').addEventListener('input', (e) => saveTheme({ light: +e.target.value }));
  q('#bgs').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return; Sound.click();
    saveTheme({ bg: b.dataset.id });
    root.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
  });
  q('#tg-cf').addEventListener('click', (e) => { const v = !getTheme().comfort; saveTheme({ comfort: v }); e.currentTarget.classList.toggle('on', v); Sound.click(); });
  q('#r-dim').addEventListener('input', (e) => { saveTheme({ dim: +e.target.value }); q('#v-dim').textContent = e.target.value + '%'; });
  q('#r-warm').addEventListener('input', (e) => { saveTheme({ warm: +e.target.value }); q('#v-warm').textContent = e.target.value + '%'; });
  q('#tg-snd').addEventListener('click', (e) => {
    Sound.toggleMute(); const el = e.currentTarget; el.classList.toggle('on', !Sound.isMuted());
    if (!Sound.isMuted()) Sound.click();
    window.dispatchEvent(new Event('shella:sound'));
  });
  q('#tg-vib').addEventListener('click', (e) => {
    const el = e.currentTarget; const v = !isVibrationOn(); setVibration(v); el.classList.toggle('on', v);
    if (v) { try { navigator.vibrate && navigator.vibrate(30); } catch (err) {} }
  });
}
