import { getProfile, hasProfile } from '../core/session.js';
import { createRoom, joinRoom, isValidRoomCode, subscribeToPublicRooms, getRoomPublic, setRoomPublic } from '../core/presence.js';
import { navigate } from '../core/router.js';
import { showToast } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';
import { initFirebase } from '../firebase-config.js';

let unsubRooms = null;

export async function renderHome(root) {
  if (!hasProfile()) {
    navigate('profile', {}, { replace: true });
    return;
  }
  
  if (unsubRooms) { unsubRooms(); unsubRooms = null; }
  
  root.innerHTML = `
    <h1 class="page-title">أهلاً يا ${escapeHtml(getProfile().name)} 👋</h1>
    <p class="page-subtitle">إيه رأيك نلعب إيه النهاردة؟</p>
    
    <div class="seg vis" id="home-vis">
      <button class="seg-b ${getRoomPublic() ? 'on' : ''}" data-v="1" type="button">🌍 غرفة عامة</button>
      <button class="seg-b ${getRoomPublic() ? '' : 'on'}" data-v="0" type="button">🔒 غرفة خاصة</button>
      <span class="seg-pill" style="transform:translateX(${getRoomPublic() ? '0' : '-100%'})"></span>
    </div>
    <p class="hint center" id="home-vis-t" style="margin:-6px 0 8px">${getRoomPublic() ? 'هتظهر للناس في قايمة الغرف الشغالة' : 'مش هتظهر لحد، بالكود بس'}</p>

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
      <h2 class="section-title">🔥 غرف شغالة دلوقتي</h2>
      <div id="public-rooms-container">
        <div class="skeleton" style="height:70px; margin-bottom:8px;"></div>
      </div>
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
  
  root.querySelector('#home-vis').addEventListener('click', (e) => {
    const b = e.target.closest('.seg-b'); if (!b) return; const pub = b.dataset.v === '1'; setRoomPublic(pub); Sound.click();
    root.querySelectorAll('#home-vis .seg-b').forEach((x) => x.classList.toggle('on', x === b));
    root.querySelector('#home-vis .seg-pill').style.transform = `translateX(${pub ? '0' : '-100%'})`;
    root.querySelector('#home-vis-t').textContent = pub ? 'هتظهر للناس في قايمة الغرف الشغالة' : 'مش هتظهر لحد، بالكود بس';
  });
  root.querySelector('#btn-create').addEventListener('click', async (e) => {
    Sound.click();
    vibrate(20);
    const btn = e.currentTarget;
    const originalHTML = btn.innerHTML;
    
    btn.innerHTML = '<div class="center" style="padding:20px;"><div class="spinner" style="width:24px;height:24px;margin:0 auto 8px;"></div><div style="font-size:14px;">جاري إنشاء الغرفة...</div></div>';
    btn.disabled = true;
    
    try {
      const profile = getProfile();
      const code = await createRoom(profile, null, getRoomPublic());
      showToast('اتعملت الغرفة!', 'success');
      navigate('room', { code });
    } catch (e) {
      console.error(e);
      showToast(e.message || 'مقدرناش نعمل غرفة', 'error');
      btn.innerHTML = originalHTML;
      btn.disabled = false;
    }
  });
  
  root.querySelector('#btn-join').addEventListener('click', () => {
    Sound.click();
    showJoinModal();
  });
  
  root.querySelector('#btn-account').addEventListener('click', () => navigate('account'));
  root.querySelector('#btn-howto').addEventListener('click', () => navigate('howto'));
  root.querySelector('#btn-profile').addEventListener('click', () => navigate('profile'));

  unsubRooms = await subscribeToPublicRooms((rooms) => {
    const container = root.querySelector('#public-rooms-container');
    if (!container) return;

    if (rooms.length === 0) {
      container.innerHTML = `
        <div class="card center" style="padding: 24px;">
          <p class="muted">مفيش غرف شغالة دلوقتي.. كن أول واحد يعمل غرفة!</p>
        </div>
      `;
      return;
    }

    container.innerHTML = rooms.map(r => `
      <div class="list-item" style="margin-bottom: 8px; ${r.isEmpty ? 'opacity: 0.7;' : ''}">
        <div style="font-size: 24px; background: var(--surface-hover); padding: 8px; border-radius: 8px;">
          ${r.isEmpty ? '🗑️' : '🎮'}
        </div>
        <div class="list-item-content">
          <div class="list-item-title">${r.isPrivate ? '🔒 ' : ''}غرفة ${r.hostName} ${r.isEmpty ? '<span style="color:var(--danger); font-size:10px;">(فاضية)</span>' : ''}</div>
          <div class="list-item-desc">${r.isEmpty ? 'هتتمسح قريباً' : r.playerCount + ' لاعبين'} - كود: <span style="font-family: monospace; font-weight: bold; color: var(--primary);">${r.code}</span></div>
        </div>
        ${r.isEmpty ? `
          <button class="btn btn-danger btn-sm delete-room-btn" data-code="${r.code}" style="min-height: 36px; padding: 8px 16px;">
            حذف
          </button>
        ` : `
          <button class="btn btn-primary btn-sm join-public-btn" data-code="${r.code}" style="min-height: 36px; padding: 8px 16px;">
            دخول
          </button>
        `}
      </div>
    `).join('');

    container.querySelectorAll('.join-public-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const code = btn.dataset.code;
        const originalText = btn.textContent;
        btn.textContent = '...';
        btn.disabled = true;
        try {
          await joinRoom(code, getProfile());
          showToast('دخلت الغرفة!', 'success');
          navigate('room', { code });
        } catch (e) {
          showToast(e.message || 'الغرفة اتقفلت أو مليانة', 'error');
          btn.textContent = originalText;
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('.delete-room-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const code = btn.dataset.code;
        btn.textContent = '...';
        btn.disabled = true;
        try {
          const { rtdb } = await initFirebase();
          const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
          await remove(ref(rtdb, `rooms/${code}`));
          showToast('تم حذف الغرفة', 'success');
        } catch(e) {
          showToast('فشل الحذف', 'error');
          btn.textContent = 'حذف';
          btn.disabled = false;
        }
      });
    });
  });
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
  const confirmBtn = backdrop.querySelector('[data-act="confirm"]');
  const cleanup = () => { backdrop.style.opacity = '0'; setTimeout(() => backdrop.remove(), 200); };
  
  backdrop.addEventListener('click', async (e) => {
    if (e.target === backdrop) return cleanup();
    const act = e.target.dataset.act;
    if (act === 'cancel') return cleanup();
    if (act === 'confirm') {
      const code = (input.value || '').toUpperCase().trim();
      if (!isValidRoomCode(code)) { showToast('الكود لازم 4 حروف/أرقام', 'error'); return; }
      
      confirmBtn.textContent = '...';
      confirmBtn.disabled = true;
      
      try {
        await joinRoom(code, getProfile());
        cleanup();
        showToast('دخلت الغرفة!', 'success');
        navigate('room', { code });
      } catch (e) {
        if (e.message === 'ROOM_NOT_FOUND') showToast('الغرفة مش موجودة', 'error');
        else if (e.message === 'ROOM_FULL') showToast('الغرفة مليانة', 'error');
        else showToast(e.message || 'حصل خطأ', 'error');
        confirmBtn.textContent = 'ادخل';
        confirmBtn.disabled = false;
      }
    }
  });
  
  container.appendChild(backdrop);
  setTimeout(() => input.focus(), 100);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
                 }
