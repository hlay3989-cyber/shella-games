// الشريط السفلي: الرئيسية | الألعاب | (صورتك) | الأصدقاء | حسابي
import { navigate, getCurrentScreen } from './router.js';
import { renderAvatar } from './ui.js';
import { onProfileChange } from './session.js';
import { Sound, vibrate } from './sound.js';
import { initReqBanner } from './reqbanner.js';
import { initCalls } from './callui.js';
import { initStatus } from './friendstatus.js';
import { initRoomChat } from './roomchat.js';
import { tagMember } from './gate.js';
import { startFriends, onFriendsChange, unreadCount, incomingCount } from './friends.js';

const ICONS = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>',
  games: '<svg viewBox="0 0 24 24"><rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.5" r=".8"/><circle cx="18" cy="13.5" r=".8"/></svg>',
  friends: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M17 14.2c2.2.2 3.8 1.7 4.2 4.3"/></svg>',
  account: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><circle cx="9" cy="10.5" r="2"/><path d="M5.8 16c.5-1.6 1.7-2.3 3.2-2.3s2.7.7 3.2 2.3M14.5 9.5h3.5M14.5 13h3.5"/></svg>'
};
// الترتيب بيطلع من اليمين للشمال (الصفحة عربي)
const ITEMS = [
  { id: 'home', label: 'الرئيسية', route: 'home' },
  { id: 'games', label: 'الألعاب', route: 'games' },
  { id: 'me', center: true, label: 'أنا', route: 'profile' },
  { id: 'friends', label: 'الأصدقاء', route: 'friends' },
  { id: 'account', label: 'حسابي', route: 'account' }
];
const HIDDEN_ON = ['room', 'dm']; // جوه الغرفة الشريط بيختفي عشان ما يغطيش اللعب

let nav = null, lastPts = null;

function paint(name) {
  if (!nav) return;
  const hide = HIDDEN_ON.includes(name);
  nav.classList.toggle('hide', hide);
  document.body.classList.toggle('has-nav', !hide);
  const active = { home: 'home', games: 'games', profile: 'me', friends: 'friends', account: 'account', settings: 'account', achievements: 'account', dm: 'friends' }[name];
  nav.querySelectorAll('[data-id]').forEach((el) => {
    const on = el.dataset.id === active;
    if (on && !el.classList.contains('active')) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    el.classList.toggle('active', on);
  });
}

function setPoints(profile) {
  const v = Number(profile && profile.lifetimeScore) || 0;
  const el = document.getElementById('points-val'); if (!el) return;
  let txt = String(v); try { txt = v.toLocaleString('ar-EG'); } catch (e) {}
  el.textContent = txt;
  if (lastPts !== null && v !== lastPts) { const p = document.getElementById('points-pill'); if (p) { p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump'); } }
  lastPts = v;
}

export function initNav() {
  if (nav) return;
  nav = document.createElement('nav');
  nav.className = 'bottom-nav'; nav.setAttribute('aria-label', 'التنقل');
  nav.innerHTML = ITEMS.map((it) => it.center
    ? `<button class="nav-center" data-id="${it.id}" type="button" aria-label="${it.label}"><span class="nav-avatar" id="nav-avatar"><span class="q">؟</span></span><span class="nav-lbl">${it.label}</span></button>`
    : `<button class="nav-item" data-id="${it.id}" type="button"><span class="nav-ico">${ICONS[it.id]}</span><span class="nav-lbl">${it.label}</span></button>`).join('');
  document.body.appendChild(nav);

  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const it = ITEMS.find((x) => x.id === b.dataset.id); if (!it) return;
    vibrate(12);
    if (getCurrentScreen() === it.route) return;
    navigate(it.route);
  });
  const pill = document.getElementById('points-pill');
  if (pill) pill.addEventListener('click', () => { Sound.click(); navigate('account'); });

  let started = false;
  initReqBanner();
  initCalls();
  initStatus();
  initRoomChat();
  onFriendsChange(() => {
    const total = unreadCount() + incomingCount();
    const it = nav.querySelector('[data-id="friends"]'); if (!it) return;
    let b = it.querySelector('.nav-badge');
    if (!total) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; it.appendChild(b); }
    b.textContent = total > 9 ? '9+' : String(total);
  });
  window.addEventListener('shella:route', (e) => paint(e.detail && e.detail.name));
  onProfileChange((profile) => {
    const av = document.getElementById('nav-avatar');
    if (av) av.innerHTML = (profile && profile.name) ? renderAvatar(profile, 'avatar-md') : '<span class="q">؟</span>';
    setPoints(profile);
    if (profile && profile.name) tagMember(profile.name);
    if (profile && profile.name && !started) { started = true; startFriends(); }
  });
  paint(getCurrentScreen() || 'home');
}
