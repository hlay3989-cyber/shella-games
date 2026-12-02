import { getProfile, saveProfile, hasProfile, waitForAuth, isGoogleLinked, getUserEmail, linkWithGoogle, loginWithGoogleAndMerge } from '../core/session.js';
import { navigate } from '../core/router.js';
import { showToast, showModal, AVATAR_COLORS, generateAvatarSVG } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';

export async function renderProfile(root) {
  const isFirstTime = !hasProfile();
  const current = getProfile() || {};
  
  const selected = {
    name: current.name || '',
    avatarId: current.avatarId ?? 1,
    color: current.color || AVATAR_COLORS[0],
    photo: current.photo || null,
    age: current.age || '',
    gender: current.gender || ''
  };
  await waitForAuth();
  const linked = isGoogleLinked();
  
  root.innerHTML = `
    <h1 class="page-title">${isFirstTime ? 'يلا نعرّف نفسك' : 'البروفايل'}</h1>
    <p class="page-subtitle">${isFirstTime ? 'اختار اسمك وصورتك عشان أصحابك يعرفوك' : 'عدل بياناتك الشخصية'}</p>
    
    <div class="card" id="google-card" style="border:1px solid #4285F4;">
      ${linked
        ? `<div class="small" style="color:#4ade80;">✅ حسابك مربوط بجوجل ${escapeAttr(getUserEmail() || '')}</div>`
        : `<div style="font-weight:bold;margin-bottom:6px;">📧 سجّل بإيميلك (جوجل)</div>
           <p class="small muted" style="margin:0 0 10px;">عشان تحتفظ بنقاطك وتدخل من أي موبايل. لو عندك حساب قديم هيتفتح لك هو.</p>
           <button class="btn btn-secondary btn-block" id="btn-google" style="border-color:#4285F4;color:#4285F4;">ربط / دخول بحساب جوجل</button>`}
    </div>

    <div class="card center">
      <div id="avatar-preview" style="margin:0 auto 16px;width:96px;height:96px;"></div>
      <div class="hint">اختار صورتك من تحت</div>
    </div>
    
    <div class="card">
      <label class="label">اسمك (حد أقصى 16 حرف)</label>
      <input id="name-input" class="input" maxlength="16" placeholder="مثلاً: أحمد" value="${escapeAttr(selected.name)}">
    </div>
    
    <div class="card">
      <label class="label">إنت ذكر ولا أنثى؟ (مهم)</label>
      <div class="row" style="gap:8px;">
        <button class="btn ${selected.gender === 'm' ? 'btn-primary' : 'btn-secondary'}" id="g-m" style="flex:1;">👦 ذكر</button>
        <button class="btn ${selected.gender === 'f' ? 'btn-primary' : 'btn-secondary'}" id="g-f" style="flex:1;">👧 أنثى</button>
      </div>
      <div class="hint">عشان الذكاء الاصطناعي يكلّمك بالصيغة الصح.</div>
    </div>

    <div class="card">
      <label class="label">سنك (مهم)</label>
      <input id="age-input" class="input" type="number" inputmode="numeric" min="3" max="99" placeholder="مثلاً: 25" value="${escapeAttr(selected.age)}">
      <div class="hint">الذكاء الاصطناعي بيتعامل مع كل واحد حسب سنه (مع الأطفال بيبقى ألطف). السن بيظهر لباقي اللاعبين في الغرفة.</div>
    </div>

    <div class="card">
      <label class="label">اختار شخصيتك</label>
      <div class="avatar-grid" id="avatar-grid"></div>
    </div>
    
    <div class="card">
      <label class="label">اختار لون خلفيتك</label>
      <div class="color-grid" id="color-grid"></div>
    </div>
    
    <div class="card">
      <label class="label">أو ارفع صورة من جهازك (اختياري)</label>
      <input type="file" id="photo-input" accept="image/*" style="display:none">
      <div class="row">
        <button class="btn btn-secondary btn-block" id="btn-photo">📷 اختار صورة</button>
        ${selected.photo ? '<button class="btn btn-secondary" id="btn-remove-photo">حذف</button>' : ''}
      </div>
      <div class="hint">هنقصّها مربع ونصغّرها تلقائياً</div>
    </div>
    
    <button class="btn btn-primary btn-lg btn-block mt-lg" id="btn-save">${isFirstTime ? 'يلا نبدأ!' : 'حفظ التعديلات'}</button>
    ${!isFirstTime ? '<button class="btn btn-secondary btn-block mt-sm" id="btn-back">رجوع</button>' : ''}
  `;
  
  const previewEl = root.querySelector('#avatar-preview');
  const avatarGridEl = root.querySelector('#avatar-grid');
  const colorGridEl = root.querySelector('#color-grid');
  const nameInput = root.querySelector('#name-input');
  const ageInput = root.querySelector('#age-input');
  const gM = root.querySelector('#g-m'), gF = root.querySelector('#g-f');
  const paintGender = () => {
    gM.className = 'btn ' + (selected.gender === 'm' ? 'btn-primary' : 'btn-secondary');
    gF.className = 'btn ' + (selected.gender === 'f' ? 'btn-primary' : 'btn-secondary');
  };
  gM.addEventListener('click', () => { selected.gender = 'm'; paintGender(); Sound.click(); });
  gF.addEventListener('click', () => { selected.gender = 'f'; paintGender(); Sound.click(); });
  const photoInput = root.querySelector('#photo-input');
  
  function updatePreview() {
    if (selected.photo) {
      previewEl.innerHTML = `<div class="avatar avatar-lg"><img src="${selected.photo}" alt=""></div>`;
    } else {
      previewEl.innerHTML = `<div class="avatar avatar-lg">${generateAvatarSVG(selected.avatarId, selected.color)}</div>`;
    }
  }
  
  function renderAvatarGrid() {
    avatarGridEl.innerHTML = '';
    for (let i = 0; i < 24; i++) {
      const btn = document.createElement('button');
      btn.className = 'avatar-option' + (i === selected.avatarId ? ' selected' : '');
      btn.innerHTML = generateAvatarSVG(i, selected.color);
      btn.addEventListener('click', () => {
        selected.avatarId = i;
        selected.photo = null;
        avatarGridEl.querySelectorAll('.avatar-option').forEach(el => el.classList.remove('selected'));
        btn.classList.add('selected');
        updatePreview();
        Sound.click();
      });
      avatarGridEl.appendChild(btn);
    }
  }
  
  function renderColorGrid() {
    colorGridEl.innerHTML = '';
    AVATAR_COLORS.forEach(color => {
      const btn = document.createElement('button');
      btn.className = 'color-option' + (color === selected.color ? ' selected' : '');
      btn.style.background = color;
      btn.addEventListener('click', () => {
        selected.color = color;
        colorGridEl.querySelectorAll('.color-option').forEach(el => el.classList.remove('selected'));
        btn.classList.add('selected');
        if (!selected.photo) { renderAvatarGrid(); updatePreview(); }
        Sound.click();
      });
      colorGridEl.appendChild(btn);
    });
  }
  
  renderAvatarGrid();
  renderColorGrid();
  updatePreview();
  
  root.querySelector('#btn-photo').addEventListener('click', () => photoInput.click());
  
  photoInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('اختار صورة بس', 'error'); return; }
    try {
      const dataUrl = await resizeImage(file, 128, 0.7);
      selected.photo = dataUrl;
      updatePreview();
      showToast('تم تجهيز الصورة', 'success');
    } catch (err) { showToast('الصورة دي مش شغالة', 'error'); }
  });
  
  const removeBtn = root.querySelector('#btn-remove-photo');
  if (removeBtn) {
    removeBtn.addEventListener('click', () => {
      selected.photo = null;
      photoInput.value = '';
      updatePreview();
      showToast('اتشالت', 'info');
    });
  }
  
  const gBtn = root.querySelector('#btn-google');
  if (gBtn) {
    gBtn.addEventListener('click', async () => {
      gBtn.disabled = true; gBtn.textContent = 'ثواني...';
      const done = () => {
        if (hasProfile()) { showToast('تم تسجيل الدخول', 'success'); navigate('home', {}, { replace: true }); return; }
        const gc = root.querySelector('#google-card');
        if (gc) gc.innerHTML = `<div class="small" style="color:#4ade80;">✅ حسابك مربوط بجوجل ${escapeAttr(getUserEmail() || '')}</div>`;
      };
      try {
        await linkWithGoogle();
        showToast('تم ربط الحساب', 'success');
        done();
      } catch (e) {
        if (e && e.message === 'ACCOUNT_EXISTS') {
          const ok = await showModal({ title: 'الحساب موجود', message: 'حساب جوجل ده عنده بيانات قبل كده. تسجّل دخول بيه؟', confirmText: 'تسجيل الدخول', cancelText: 'إلغاء' });
          if (ok) {
            try { await loginWithGoogleAndMerge(); done(); return; }
            catch (err) { showToast((err && err.message) || 'فشل تسجيل الدخول', 'error'); }
          }
        } else {
          showToast((e && e.message) || 'فشل الربط، جرّب تاني', 'error');
        }
        gBtn.disabled = false; gBtn.textContent = 'ربط / دخول بحساب جوجل';
      }
    });
  }

  root.querySelector('#btn-save').addEventListener('click', async () => {
    const name = nameInput.value.trim();
    if (name.length < 1) { showToast('اكتب اسمك الأول', 'error'); return; }
    if (selected.gender !== 'm' && selected.gender !== 'f') { showToast('اختار ذكر ولا أنثى', 'error'); return; }
    const age = Math.floor(Number(ageInput.value));
    if (!(age >= 3 && age <= 99)) { showToast('اكتب سنك (من ٣ لـ ٩٩)', 'error'); ageInput.focus(); return; }
    try {
      await saveProfile({ name, age, gender: selected.gender, avatarId: selected.avatarId, color: selected.color, photo: selected.photo });
      vibrate(30);
      Sound.success();
      showToast(isFirstTime ? 'أهلاً بيك!' : 'تم الحفظ', 'success');
      navigate('home', {}, { replace: true });
    } catch (e) { showToast('مقدرناش نحفظ، جرّب تاني', 'error'); }
  });
  
  const backBtn = root.querySelector('#btn-back');
  if (backBtn) backBtn.addEventListener('click', () => navigate('home'));
}

function resizeImage(file, maxSize = 128, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = Math.min(img.width, img.height);
        const startX = (img.width - size) / 2;
        const startY = (img.height - size) / 2;
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, startX, startY, size, size, 0, 0, maxSize, maxSize);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function escapeAttr(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        }
