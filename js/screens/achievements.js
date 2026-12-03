// شاشة الإنجازات والجوائز: رتبتك حسب نقاطك + ميداليات لكل إنجاز بشريط تقدم
import { getProfile, isGoogleLinked } from '../core/session.js';
import { navigate } from '../core/router.js';
import { showToast } from '../core/ui.js';
import { Sound } from '../core/sound.js';
import { getFriendships } from '../core/friends.js';
import { getTheme } from '../core/theme.js';

const RANKS = [
  { at: 0, name: 'مبتدئ', emoji: '🌱' }, { at: 100, name: 'لاعب', emoji: '🎮' }, { at: 500, name: 'متمرّس', emoji: '⚡' },
  { at: 1500, name: 'محترف', emoji: '🔥' }, { at: 5000, name: 'خبير', emoji: '💎' }, { at: 15000, name: 'أسطورة', emoji: '👑' }
];
const SEEN = 'shella_ach_seen';
const num = (v) => Number(v) || 0;
const fmt = (n) => { try { return n.toLocaleString('ar-EG'); } catch (e) { return String(n); } };

function build() {
  const p = getProfile() || {}, life = num(p.lifetimeScore), solo = num(p.soloScore), grp = num(p.groupScore);
  const friends = getFriendships().filter((f) => f.status === 'accepted').length;
  const th = getTheme();
  const A = [];
  [[100, '🌟', 'أول 100 نقطة'], [500, '🥉', '500 نقطة'], [1000, '🥈', '1000 نقطة'], [5000, '🥇', '5000 نقطة'], [10000, '🏆', '10000 نقطة']]
    .forEach(([t, e, n]) => A.push({ id: 'pts' + t, emoji: e, title: n, desc: `اجمع ${fmt(t)} نقطة في كل الألعاب`, cur: life, max: t }));
  [[200, '🎯', 'لاعب فردي'], [1000, '🏹', 'قناص فردي']].forEach(([t, e, n]) => A.push({ id: 'solo' + t, emoji: e, title: n, desc: `${fmt(t)} نقطة من اللعب الفردي`, cur: solo, max: t }));
  [[200, '👥', 'روح الجماعة'], [1000, '🎉', 'نجم الغرفة']].forEach(([t, e, n]) => A.push({ id: 'grp' + t, emoji: e, title: n, desc: `${fmt(t)} نقطة من اللعب الجماعي`, cur: grp, max: t }));
  [[1, '🤝', 'أول صديق'], [3, '🧑‍🤝‍🧑', 'شلّة صغيرة'], [10, '🎊', 'اجتماعي']].forEach(([t, e, n]) => A.push({ id: 'fr' + t, emoji: e, title: n, desc: `بقى عندك ${t} ${t === 1 ? 'صديق' : 'أصدقاء'}`, cur: friends, max: t }));
  A.push({ id: 'google', emoji: '🔒', title: 'حسابك في أمان', desc: 'اربط حسابك بجوجل', cur: isGoogleLinked() ? 1 : 0, max: 1 });
  A.push({ id: 'theme', emoji: '🎨', title: 'ذوقك خاص', desc: 'غيّر ثيم الموقع من الإعدادات', cur: (th.preset && th.preset !== 'purple') || th.bg !== 'space' ? 1 : 0, max: 1 });
  A.push({ id: 'comfort', emoji: '👁', title: 'عينك غالية', desc: 'فعّل الوضع المريح للعين', cur: th.comfort ? 1 : 0, max: 1 });
  return { A, life };
}

export async function renderAchievements(root) {
  const { A, life } = build();
  let ri = 0; RANKS.forEach((r, i) => { if (life >= r.at) ri = i; });
  const rk = RANKS[ri], nx = RANKS[ri + 1];
  const pct = nx ? Math.min(100, Math.round(((life - rk.at) / (nx.at - rk.at)) * 100)) : 100;
  const done = A.filter((a) => a.cur >= a.max).length;

  root.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:var(--s-sm)">
      <h1 class="page-title" style="margin:0">الإنجازات 🏅</h1>
      <button class="icon-btn" id="ac-back" type="button" aria-label="رجوع">✕</button>
    </div>
    <div class="card ach-rank">
      <div class="ach-rk-ico">${rk.emoji}</div>
      <div class="ach-rk-tx"><div class="muted small">رتبتك</div><div class="ach-rk-name">${rk.name}</div></div>
      <div class="ach-rk-pts">${fmt(life)} <span class="muted small">نقطة</span></div>
      <div class="ach-bar"><i style="width:${pct}%"></i></div>
      <div class="muted small" style="margin-top:6px">${nx ? `باقي ${fmt(nx.at - life)} نقطة وتبقى «${nx.name}» ${nx.emoji}` : 'وصلت لأعلى رتبة! 👑'}</div>
    </div>
    <div class="st-sec">الميداليات (${done} / ${A.length})</div>
    <div class="ach-grid">
      ${A.map((a, i) => { const ok = a.cur >= a.max; const p = Math.min(100, Math.round((a.cur / a.max) * 100)); return `
        <div class="ach ${ok ? 'ok' : ''}" style="animation-delay:${i * 35}ms">
          <div class="ach-e">${ok ? a.emoji : '🔒'}</div>
          <div class="ach-t">${a.title}</div>
          <div class="ach-d">${a.desc}</div>
          <div class="ach-bar sm"><i style="width:${p}%"></i></div>
          <div class="ach-n">${ok ? 'تم ✓' : `${fmt(Math.min(a.cur, a.max))} / ${fmt(a.max)}`}</div>
        </div>`; }).join('')}
    </div>`;
  root.querySelector('#ac-back').addEventListener('click', () => navigate('account'));

  // تهنئة بالإنجازات الجديدة (مرة واحدة لكل إنجاز)
  try {
    const seen = new Set(JSON.parse(localStorage.getItem(SEEN) || '[]'));
    const fresh = A.filter((a) => a.cur >= a.max && !seen.has(a.id));
    if (fresh.length) {
      fresh.forEach((a) => seen.add(a.id));
      localStorage.setItem(SEEN, JSON.stringify([...seen]));
      if (seen.size > fresh.length) { Sound.win && Sound.win(); showToast(`🎉 إنجاز جديد: ${fresh[0].title}${fresh.length > 1 ? ` (+${fresh.length - 1})` : ''}`, 'success'); }
    }
  } catch (e) {}
}
