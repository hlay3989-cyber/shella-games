import { getProfile, isGoogleLinked, linkWithGoogle, logout, deleteAccount, getUserEmail } from '../core/session.js';
import { navigate } from '../core/router.js';
import { showToast, showModal } from '../core/ui.js';
import { Sound } from '../core/sound.js';

export async function renderAccount(root) {
  const profile = getProfile();
  if (!profile) {
    navigate('profile', {}, { replace: true });
    return;
  }

  const linked = isGoogleLinked();
  const email = getUserEmail();

  root.innerHTML = `
    <h1 class="page-title">إعدادات الحساب</h1>
    <p class="page-subtitle">تحكم في حسابك وبياناتك</p>

    <div class="card mb-md">
      <div class="row" style="align-items: center; margin-bottom: 16px;">
        <div style="font-size: 40px; margin-left: 16px;">👤</div>
        <div>
          <h3 style="margin: 0;">${profile.name}</h3>
          <p class="muted small" style="margin: 0;">${email ? email : 'حساب ضيف (مش مربوط)'}</p>
        </div>
      </div>
      <div class="row justify-between" style="background: var(--bg-elevated); padding: 12px; border-radius: 8px;">
        <span class="small">إجمالي النقاط الدائمة:</span>
        <span style="font-weight: bold; color: var(--warning);">${profile.lifetimeScore || 0} نقطة</span>
      </div>
    </div>

    ${!linked ? `
    <div class="card mb-md" style="border: 1px solid #4285F4;">
      <h3 style="margin-bottom: 8px; font-size: 16px;">🔒 احتفظ بنقاطك للأبد</h3>
      <p class="small muted" style="margin-bottom: 12px;">اربط حسابك بجوجل عشان تقدر تدخل من أي موبايل وتحتفظ بنقاطك.</p>
      <button class="btn btn-secondary btn-block" id="btn-link-google" style="border-color: #4285F4; color: #4285F4;">
        ربط بحساب جوجل
      </button>
    </div>
    ` : `
    <div class="card mb-md" style="border: 1px solid #4ade80;">
      <h3 style="margin-bottom: 8px; font-size: 16px; color: #4ade80;">✅ حسابك آمن ومربوط</h3>
      <p class="small muted">نقاطك محفوظة في السحابة.</p>
    </div>
    `}

    <div class="stack mt-lg">
      ${linked ? `<button class="btn btn-secondary btn-block" id="btn-logout">🚪 تسجيل الخروج</button>` : ''}
      <button class="btn btn-danger btn-block" id="btn-delete-account">🗑️ حذف الحساب نهائياً</button>
      <button class="btn btn-secondary btn-block" id="btn-back">رجوع</button>
    </div>
  `;

  // ربط جوجل
  const googleBtn = root.querySelector('#btn-link-google');
  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      try {
        googleBtn.textContent = 'جاري الربط...';
        googleBtn.disabled = true;
        await linkWithGoogle();
        showToast('تم ربط الحساب بنجاح!', 'success');
        Sound.win();
        renderAccount(root); // إعادة تحميل الشاشة
      } catch (e) {
        showToast(e.message, 'error');
        googleBtn.textContent = 'ربط بحساب جوجل';
        googleBtn.disabled = false;
      }
    });
  }

  // تسجيل الخروج
  const logoutBtn = root.querySelector('#btn-logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      const ok = await showModal({
        title: 'تسجيل الخروج',
        message: 'هل أنت متأكد إنك عايز تسجل خروج؟',
        confirmText: 'خروج',
        danger: true
      });
      if (!ok) return;
      await logout();
      navigate('home', {}, { replace: true });
    });
  }

  // حذف الحساب
  const deleteBtn = root.querySelector('#btn-delete-account');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const ok = await showModal({
        title: '⚠️ حذف الحساب',
        message: 'هل أنت متأكد؟ هتخسر كل نقاطك وبياناتك للأبد ومش هتقدر ترجعها تاني!',
        confirmText: 'حذف نهائي',
        danger: true
      });
      if (!ok) return;

      try {
        deleteBtn.textContent = 'جاري الحذف...';
        deleteBtn.disabled = true;
        await deleteAccount();
        showToast('تم حذف الحساب نهائياً', 'info');
        navigate('home', {}, { replace: true }); // هيروح للبروفايل عشان يسجل من جديد
      } catch (e) {
        showToast(e.message, 'error');
        deleteBtn.textContent = '🗑️ حذف الحساب نهائياً';
        deleteBtn.disabled = false;
      }
    });
  }

  // رجوع
  root.querySelector('#btn-back').addEventListener('click', () => navigate('home'));
        }
