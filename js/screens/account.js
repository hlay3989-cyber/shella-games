import { getProfile, isGoogleLinked, linkWithGoogle, loginWithGoogleAndMerge, logout, deleteAccount, getUserEmail, waitForAuth } from '../core/session.js';
import { navigate } from '../core/router.js';
import { showToast, showModal } from '../core/ui.js';
import { Sound } from '../core/sound.js';

export async function renderAccount(root) {
  // نعرض هيكل تحميل لحد ما Firebase يخلّص استرجاع تسجيل دخولك (عشان منظهرش ضيف بالغلط)
  root.innerHTML = `
    <h1 class="page-title">إعدادات الحساب</h1>
    <div class="skeleton" style="height:120px; margin-bottom:16px;"></div>
    <div class="skeleton" style="height:100px;"></div>
  `;
  await waitForAuth();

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
          <h3 style="margin: 0;">${escapeHtml(profile.name)}</h3>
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

  const googleBtn = root.querySelector('#btn-link-google');
  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      try {
        googleBtn.textContent = 'جاري الربط...';
        googleBtn.disabled = true;
        await linkWithGoogle();
        showToast('تم ربط الحساب بنجاح!', 'success');
        Sound.win();
        renderAccount(root);
      } catch (e) {
        if (e.message === 'ACCOUNT_EXISTS') {
          // الحساب موجود بالفعل! هنعرض عليه يسجل دخول بيه
          googleBtn.textContent = 'ربط بحساب جوجل';
          googleBtn.disabled = false;
          
          const confirmLogin = await showModal({
            title: 'الحساب موجود بالفعل',
            message: 'حساب جوجل ده مربوط بحساب تاني. هل عايز تسجل دخول بالحساب القديم ده؟ (هيتم دمج النقاط اللي معاك حالياً مع الحساب القديم تلقائياً)',
            confirmText: 'تسجيل الدخول',
            cancelText: 'إلغاء'
          });
          
          if (confirmLogin) {
            try {
              googleBtn.textContent = 'جاري الدمج...';
              googleBtn.disabled = true;
              await loginWithGoogleAndMerge();
              showToast('تم تسجيل الدخول ودمج النقاط!', 'success');
              Sound.win();
              renderAccount(root); // هيعرض البيانات الجديدة
            } catch (err) {
              showToast(err.message || 'فشل تسجيل الدخول', 'error');
              googleBtn.textContent = 'ربط بحساب جوجل';
              googleBtn.disabled = false;
            }
          }
        } else {
          showToast(e.message || 'فشل الربط، جرب تاني', 'error');
          googleBtn.textContent = 'ربط بحساب جوجل';
          googleBtn.disabled = false;
        }
      }
    });
  }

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

  const deleteBtn = root.querySelector('#btn-delete-account');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const ok = await showModal({
        title: '⚠️ حذف الحساب',
        message: 'هل أنت متأكد؟ هتخسر كل نقاطك وبياناتك للأبد!',
        confirmText: 'حذف نهائي',
        danger: true
      });
      if (!ok) return;

      try {
        deleteBtn.textContent = 'جاري الحذف...';
        deleteBtn.disabled = true;
        await deleteAccount();
        showToast('تم حذف الحساب', 'info');
        navigate('home', {}, { replace: true });
      } catch (e) {
        showToast(e.message, 'error');
        deleteBtn.textContent = '🗑️ حذف الحساب نهائياً';
        deleteBtn.disabled = false;
      }
    });
  }

  root.querySelector('#btn-back').addEventListener('click', () => navigate('home'));
          }

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
