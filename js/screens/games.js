// صفحة الألعاب: كروت، ضغطة على اللعبة تفتح نافذة معلوماتها، وتحتها "إنشاء غرفة"
import { getProfile, hasProfile } from '../core/session.js';
import { createRoom, getRoomPublic, setRoomPublic } from '../core/presence.js';
import { navigate } from '../core/router.js';
import { showToast } from '../core/ui.js';
import { Sound, vibrate } from '../core/sound.js';
import { GAMES } from '../games/index.js';
import { getExplain } from '../games/explain.js';

// تقسيم الألعاب (عدّل الأرقام هنا لو عايز تنقل لعبة من قائمة لقائمة)
const KIDS = ['memory', 'whack', 'bomb', 'wordle', 'guess', 'justone', 'wavelength', 'whoami', 'killer'];
let tab = 'kids';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peopleTxt = (g) => g.minHuman <= 1 ? 'تقدر تلعب لوحدك أو مع أصحابك' : `من ${g.minHuman} لاعبين`;

export async function renderGames(root) {
  if (!hasProfile()) { navigate('profile', {}, { replace: true }); return; }
  const list = GAMES.filter((g) => (tab === 'kids') === KIDS.includes(g.id));
  root.innerHTML = `
    <h1 class="page-title">الألعاب 🎮</h1>
    <div class="seg" id="seg">
      <button class="seg-b ${tab === 'kids' ? 'on' : ''}" data-t="kids">🧸 أطفال</button>
      <button class="seg-b ${tab === 'adults' ? 'on' : ''}" data-t="adults">🕵️ كبار</button>
      <span class="seg-pill" style="transform:translateX(${tab === 'kids' ? '0' : '-100%'})"></span>
    </div>
    <div class="game-grid">
      ${list.map((g) => `
        <button class="game-card" data-id="${g.id}" type="button">
          <div class="gc-ico">${g.icon}</div>
          <div class="gc-name">${esc(g.name)}</div>
          <div class="gc-meta">👥 ${g.minHuman <= 1 ? 'فردي أو جماعي' : g.minHuman + '+ لاعبين'}</div>
        </button>`).join('')}
    </div>`;
  root.querySelectorAll('.seg-b').forEach((b) => b.addEventListener('click', () => { if (tab === b.dataset.t) return; tab = b.dataset.t; Sound.click(); renderGames(root); }));
  root.querySelectorAll('.game-card').forEach((c) => c.addEventListener('click', () => { Sound.click(); vibrate(10); openSheet(GAMES.find((g) => g.id === c.dataset.id)); }));
}

function openSheet(g) {
  if (!g) return;
  const ex = getExplain(g);
  const host = document.getElementById('modals');
  const wrap = document.createElement('div');
  wrap.className = 'sheet-back';
  wrap.innerHTML = `
    <div class="sheet" role="dialog">
      <div class="sheet-grip"></div>
      <div class="sheet-head"><div class="sheet-ico">${g.icon}</div><div><div class="sheet-title">${esc(g.name)}</div><div class="muted small">${peopleTxt(g)}${g.allowBots ? ' • فيه كمبيوتر' : ' • للبشر فقط'}</div></div></div>
      <div class="sheet-body">
        ${ex.goal ? `<div class="sh-blk"><b>🎯 الهدف</b><p>${esc(ex.goal)}</p></div>` : ''}
        ${ex.how ? `<div class="sh-blk"><b>🕹️ إزاي نلعب</b><p>${esc(ex.how)}</p></div>` : ''}
        ${ex.points ? `<div class="sh-blk"><b>🏆 النقاط</b><p>${esc(ex.points)}</p></div>` : ''}
      </div>
      <div class="seg vis" id="sh-vis" style="margin-top:var(--s-sm)">
        <button class="seg-b ${getRoomPublic() ? 'on' : ''}" data-v="1" type="button">🌍 عامة</button>
        <button class="seg-b ${getRoomPublic() ? '' : 'on'}" data-v="0" type="button">🔒 خاصة</button>
        <span class="seg-pill" style="transform:translateX(${getRoomPublic() ? '0' : '-100%'})"></span>
      </div>
      <p class="hint center" id="sh-vis-t">${getRoomPublic() ? 'الغرفة هتظهر للناس في قايمة الغرف الشغالة' : 'الغرفة مش هتظهر لحد، بالكود بس'}</p>
      <button class="btn btn-primary btn-lg btn-block" id="sh-create">🎲 إنشاء غرفة</button>
    </div>`;
  const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 280); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  host.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
  wrap.querySelector('#sh-vis').addEventListener('click', (e) => {
    const b = e.target.closest('.seg-b'); if (!b) return; const pub = b.dataset.v === '1'; setRoomPublic(pub); Sound.click();
    wrap.querySelectorAll('#sh-vis .seg-b').forEach((x) => x.classList.toggle('on', x === b));
    wrap.querySelector('#sh-vis .seg-pill').style.transform = `translateX(${pub ? '0' : '-100%'})`;
    wrap.querySelector('#sh-vis-t').textContent = pub ? 'الغرفة هتظهر للناس في قايمة الغرف الشغالة' : 'الغرفة مش هتظهر لحد، بالكود بس';
  });
  const btn = wrap.querySelector('#sh-create');
  btn.addEventListener('click', async () => {
    Sound.click(); vibrate(20);
    btn.disabled = true; btn.textContent = 'جاري إنشاء الغرفة...';
    try {
      const code = await createRoom(getProfile(), g.id, getRoomPublic());
      wrap.remove();
      showToast('اتعملت الغرفة!', 'success');
      navigate('room', { code });
    } catch (e) {
      console.error(e);
      showToast(e.message || 'مقدرناش نعمل غرفة', 'error');
      btn.disabled = false; btn.textContent = '🎲 إنشاء غرفة';
    }
  });
}
