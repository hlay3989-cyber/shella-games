import { getProfile, saveProfile, hasProfile, linkWithGoogle, isGoogleLinked } from '../core/session.js';
import { navigate } from '../core/router.js';
import { showToast, AVATAR_COLORS, generateAvatarSVG } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';

export async function renderProfile(root) {
  const isFirstTime = !hasProfile();
  const current = getProfile() || {};
  const linked = isGoogleLinked();
  
  const selected = {
    name: current.name || '',
    avatarId: current.avatarId ?? 1,
    color: current.color || AVATAR_COLORS[0],
    photo: current.photo || null
  };
  
  root.innerHTML = `
    <h1 class="page-title">${isFirstTime ? 'يلا نعرّف نفسك' : 'بروفايلك'}</h1>
    <p class="page-subtitle">${isFirstTime ? 'اختار اسمك وصورتك عشان أصحابك يعرفوك' : 'تقدر تعدّل بياناتك في أي وقت'}</p>
    
    <div class="card center">
      <div id="avatar-preview" style="margin:0 auto 16px;width:96px;height:96px;"></div>
      <div class="hint">اختار صورتك من تحت</div>
    </div>
    
    <div class="card">
      <label class="label">اسمك (حد أقصى 16 حرف)</label>
      <input id="name-input" class="input" maxlength="16" placeholder="مثلاً: أحمد" value="${escapeAttr(selected.name)}">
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

    ${!isFirstTime ? `
    <div class="card" style="border: 1px solid ${linked ? '#4ade80' : '#4285F4'};">
      <h3 style="margin-bottom: 8px; font-size: 16px; color: ${linked ? '#4ade80' : 'inherit'};">
        ${linked ? '✅ حسابك مربوط بجوجل' : '🔒 احتفظ بنقاطك للأبد'}
      </h3>
      <p class="small muted" style="margin-bottom: 12px;">
        ${linked 
          ? 'نقاطك واسمك محفوظين للأبد، وتقدر تدخل من أي موبايل بنفس الحساب.' 
          : 'اربط حسابك بجوجل عشان تقدر تدخل من أي موبايل وتحتفظ بنقاطك واسمك.'}
      </p>
      ${!linked ? `
      <button class="btn btn-secondary btn-block" id="btn-link-google" style="border-color: #4285F4; color: #4285F4;">
        ربط بحساب جوجل
      </button>
      ` : ''}
    </div>
    ` : ''}
    
    <button class="btn btn-primary btn-lg btn-block mt-lg" id="btn-save">${isFirstTime ? 'يلا نبدأ!' : 'حفظ التعديلات'}</button>
    ${!isFirstTime ? '<button class="btn btn-secondary btn-block mt-sm" id="btn-back">رجوع</button>' : ''}
  `;
  
  const previewEl = root.querySelector('#avatar-preview');
  const avatarGridEl = root.querySelector('#avatar-grid');
  const colorGridEl = root.querySelector('#color-grid');
  const nameInput = root.querySelector('#name-input');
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
        if (!selected.photo) {
          renderAvatarGrid();
          updatePreview();
        }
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
    } catch (err) {
      showToast('الصورة دي مش شغالة', 'error');
    }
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
  
  root.querySelector('#btn-save').addEventListener('click', async () => {
    const name = nameInput.value.trim();
    if (name.length < 1) { showToast('اكتب اسمك الأول', 'error'); return; }
    
    try {
      await saveProfile({ name, avatarId: selected.avatarId, color: selected.color, photo: selected.photo });
      vibrate(30);
      Sound.success();
      showToast(isFirstTime ? 'أهلاً بيك!' : 'تم الحفظ', 'success');
      navigate('home', {}, { replace: true });
    } catch (e) {
      showToast('مقدرناش نحفظ، جرّب تاني', 'error');
    }
  });
  
  const backBtn = root.querySelector('#btn-back');
  if (backBtn) backBtn.addEventListener('click', () => navigate('home'));

  const googleBtn = root.querySelector('#btn-link-google');
  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      try {
        googleBtn.textContent = 'جاري الربط...';
        googleBtn.disabled = true;
        await linkWithGoogle();
        showToast('تم ربط الحساب بنجاح!', 'success');
        Sound.win();
        // إعادة رسم الشاشة عشان تتحول للأخضر
        renderProfile(root);
      } catch (e) {
        showToast(e.message || 'فشل الربط، جرب تاني', 'error');
        googleBtn.textContent = 'ربط بحساب جوجل';
        googleBtn.disabled = false;
      }
    });
  }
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
