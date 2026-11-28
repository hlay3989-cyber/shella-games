import { getProfile, hasProfile } from '../core/session.js';
import { createRoom, joinRoom, isValidRoomCode } from '../core/presence.js';
import { navigate } from '../core/router.js';
import { showToast } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';

export async function renderHome(root) {
  if (!hasProfile()) {
    navigate('profile', {}, { replace: true });
    return;
  }
  
  root.innerHTML = `
    <h1 class="page-title">أهلاً يا ${escapeHtml(getProfile().name)} 👋</h1>
    <p class="page-subtitle">إيه رأيك نلعب إيه النهاردة؟</p>
    
    <div class="menu-grid">
      <button class="menu-card" id="btn-create">
        <div class="menu-card-icon">🎲</div>
        <div class="menu-card-title">اعمل غرفة</div>
        <div class="menu-card-desc">اعمل غرفة جديدة وابعت الكود لأصحابك</div>
      </button>
      
      <button class="menu-card" id="btn-join">
        <div class="menu-card-icon">🚪</div>
        <div class="menu-card-title">ادخل غرفة</div>
        <div class="menu-card-desc">معاك كود الغرفة؟ ادخل العب مع أصحابك</div>
      </button>
    </div>
    
    <div class="section mt-lg">
      <h2 class="section-title">الإعدادات</h2>
      <button class="list-item" id="btn-account" style="width:100%;text-align:right;cursor:pointer;margin-bottom:8px">
        <div style="font-size:24px">⚙️</div>
        <div class="list-item-content">
          <div class="list-item-title">الحساب</div>
          <div class="list-item-desc">إعدادات الحساب، الخروج، أو الحذف</div>
        </div>
      </button>
      <button class="list-item" id="btn-howto" style="width:100%;text-align:right;cursor:pointer;margin-bottom:8px">
        <div style="font-size:24px">📖</div>
        <div class="list-item-content">
          <div class="list-item-title">إزاي نلعب؟</div>
          <div class="list-item-desc">اعرف قواعد الموقع والألعاب</div>
        </div>
      </button>
      <button class="list-item" id="btn-profile" style="width:100%;text-align:right;cursor:pointer">
        <div style="font-size:24px">👤</div>
        <div class="list-item-content">
          <div class="list-item-title">تعديل البروفايل</div>
          <div class="list-item-desc">عدّل اسمك وصورتك</div>
        </div>
      </button>
    </div>
  `;
  
  root.querySelector('#btn-create').addEventListener('click', async () => {
    Sound.click();
    vibrate(20);
    try {
      const profile = getProfile();
      const code = await createRoom(profile);
      showToast('اتعملت الغرفة!', 'success');
      navigate('room', { code });
    } catch (e) {
      console.error("Room creation error:", e);
      let msg = 'مقدرناش نعمل غرفة';
      if (String(e.message).includes('permission_denied')) msg = 'مشكلة في الصلاحيات';
      else if (e.message === 'ROOM_FULL') msg = 'الغرفة مليانة';
      else if (e.message) msg = e.message;
      showToast(msg, 'error');
    }
  });
  
  root.querySelector('#btn-join').addEventListener('click', () => {
    Sound.click();
    showJoinModal();
  });
  
  root.querySelector('#btn-account').addEventListener('click', () => navigate('account'));
  root.querySelector('#btn-howto').addEventListener('click', () => navigate('howto'));
  root.querySelector('#btn-profile').addEventListener('click', () => navigate('profile'));
}

function showJoinModal() {
  const container = document.getElementById('modals');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal">
      <h3>كود الغرفة</h3>
      <p>اكتب كود الغرفة اللي صاحبك باعتهولك (4 حروف/أرقام)</p>
      <input id="join-code-input" class="input code-input" maxlength="4" placeholder="ABCD" autocomplete="off" autocapitalize="characters" style="margin-bottom:16px">
      <div class="modal-actions">
        <button class="btn btn-secondary" data-act="cancel">إلغاء</button>
        <button class="btn btn-primary" data-act="confirm">ادخل</button>
      </div>
    </div>
  `;
  
  const input = backdrop.querySelector('#join-code-input');
  const cleanup = () => { backdrop.style.opacity = '0'; setTimeout(() => backdrop.remove(), 200); };
  
  backdrop.addEventListener('click', async (e) => {
    if (e.target === backdrop) return cleanup();
    const act = e.target.dataset.act;
    if (act === 'cancel') return cleanup();
    if (act === 'confirm') {
      const code = (input.value || '').toUpperCase().trim();
      if (!isValidRoomCode(code)) { showToast('الكود لازم 4 حروف/أرقام', 'error'); return; }
      try {
        await joinRoom(code, getProfile());
        cleanup();
        showToast('دخلت الغرفة!', 'success');
        navigate('room', { code });
      } catch (e) {
        if (e.message === 'ROOM_NOT_FOUND') showToast('الغرفة مش موجودة', 'error');
        else if (e.message === 'ROOM_FULL') showToast('الغرفة مليانة', 'error');
        else showToast(e.message || 'حصل خطأ', 'error');
      }
    }
  });
  
  container.appendChild(backdrop);
  setTimeout(() => input.focus(), 100);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
