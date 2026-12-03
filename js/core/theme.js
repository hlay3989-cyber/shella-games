// نظام الثيمات: درجة اللون بشريط، وضع (ليلي/أسود/أبيض)، وأشكال الخلفية. بيتحفظ في الموبايل.
const KEY = 'shella_ui';
export const PRESETS = [
  { id: 'purple', name: 'بنفسجي', skin: 'dark', hue: 252, sw: '#7c5cff' },
  { id: 'pink', name: 'بمبي', skin: 'dark', hue: 330, sw: '#ff5ca8' },
  { id: 'black', name: 'أسود داكن', skin: 'black', hue: 252, sw: '#000' },
  { id: 'white', name: 'أبيض', skin: 'light', hue: 252, sw: '#f5f5fa' }
];
export const BGS = [
  { id: 'space', name: 'فضاء ✨' }, { id: 'kids', name: 'أطفال 🧸' }, { id: 'adults', name: 'كبار 🎩' }, { id: 'none', name: 'سادة' }
];
const TILES = {
  space: ['✨', '🪐', '⭐', '🌙', '☄️', '🔭'],
  kids: ['🎮', '🧸', '🎈', '🧩', '🪀', '🎨', '🪆', '🚂'],
  adults: ['🃏', '🎲', '♟️', '🕵️', '🎩', '🎭', '♠️', '🥃']
};
const DEF = { skin: 'dark', hue: 252, light: 68, bg: 'space', preset: 'purple', comfort: false, dim: 0, warm: 0 };
let st = { ...DEF };

export function getTheme() { return { ...st }; }
export function saveTheme(patch) { st = { ...st, ...patch }; apply(); try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} return getTheme(); }

function tileUrl(id) {
  const ems = TILES[id]; if (!ems) return 'none';
  const S = 120, cols = 3, rows = Math.ceil(ems.length / cols) || 1;
  const pos = ems.map((e, i) => { const x = (i % cols) * S + 30 + (Math.floor(i / cols) % 2) * 28, y = Math.floor(i / cols) * S + 70; return `<text x='${x}' y='${y}' font-size='34' transform='rotate(${(i * 37) % 40 - 20} ${x} ${y})'>${e}</text>`; }).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${cols * S}' height='${rows * S}'>${pos}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function apply() {
  const r = document.documentElement, set = (k, v) => r.style.setProperty(k, v);
  const cf = !!st.comfort, S = cf ? 55 : 100;
  const h = st.hue, light = st.skin === 'light', L = light ? Math.max(30, st.light - 16) : (cf ? Math.min(st.light, 66) : st.light);
  r.setAttribute('data-theme', light ? 'light' : 'dark'); r.setAttribute('data-skin', st.skin);
  const A = (h + 78) % 360, AL = light ? 52 : (cf ? 64 : 68);
  set('--primary', `hsl(${h} ${S}% ${L}%)`);
  set('--primary-hover', `hsl(${h} ${S}% ${Math.max(20, L - 6)}%)`);
  set('--primary-soft', `hsl(${h} ${S}% ${L}% / .16)`);
  set('--accent', `hsl(${A} ${S}% ${AL}%)`);
  set('--accent-soft', `hsl(${A} ${S}% 65% / .15)`);
  set('--gradient-brand', `linear-gradient(135deg, hsl(${h} ${S}% ${L}%) 0%, hsl(${A} ${S}% ${AL}%) 100%)`);
  let bg;
  if (cf && !light) {
    bg = `hsl(${h} 9% 12%)`; set('--bg', bg); set('--bg-elevated', `hsl(${h} 9% 15%)`); set('--surface', `hsl(${h} 8% 18%)`); set('--surface-hover', `hsl(${h} 8% 22%)`); set('--border', `hsl(${h} 8% 26%)`); set('--border-strong', `hsl(${h} 8% 34%)`);
    set('--gradient-bg', bg); set('--header-bg', `hsl(${h} 9% 12% / .88)`);
  } else if (cf && light) {
    bg = `hsl(${h} 14% 91%)`; set('--bg', bg); set('--bg-elevated', `hsl(${h} 14% 95%)`); set('--surface', `hsl(${h} 14% 94%)`); set('--surface-hover', `hsl(${h} 12% 89%)`); set('--border', `hsl(${h} 12% 82%)`); set('--border-strong', `hsl(${h} 10% 72%)`);
    set('--text', '#2c2c3a'); set('--text-muted', '#5e5e72'); set('--text-dim', '#8a8a9a');
    set('--gradient-bg', bg); set('--header-bg', `hsl(${h} 14% 93% / .9)`);
  } else if (st.skin === 'black') {
    bg = '#000'; set('--bg', '#000'); set('--bg-elevated', '#0b0b0d'); set('--surface', '#111114'); set('--surface-hover', '#1a1a1e'); set('--border', '#26262c'); set('--border-strong', '#34343c');
    set('--gradient-bg', 'radial-gradient(ellipse at top, #0d0d12 0%, #000 60%)'); set('--header-bg', 'rgba(0,0,0,.8)');
  } else if (light) {
    bg = `hsl(${h} 40% 97%)`; set('--bg', bg); set('--bg-elevated', '#fff'); set('--surface', '#fff'); set('--surface-hover', `hsl(${h} 30% 95%)`); set('--border', `hsl(${h} 22% 88%)`); set('--border-strong', `hsl(${h} 18% 78%)`);
    set('--text', '#1a1a2e'); set('--text-muted', '#666680'); set('--text-dim', '#9999aa');
    set('--gradient-bg', `radial-gradient(ellipse at top, hsl(${h} 100% 94%) 0%, ${bg} 60%)`); set('--header-bg', 'rgba(255,255,255,.85)');
  } else {
    bg = `hsl(${h} 25% 5%)`; set('--bg', bg); set('--bg-elevated', `hsl(${h} 22% 8%)`); set('--surface', `hsl(${h} 20% 10%)`); set('--surface-hover', `hsl(${h} 18% 14%)`); set('--border', `hsl(${h} 16% 19%)`); set('--border-strong', `hsl(${h} 15% 27%)`);
    set('--gradient-bg', `radial-gradient(ellipse at top, hsl(${h} 55% 14%) 0%, ${bg} 60%)`); set('--header-bg', `hsl(${h} 25% 5% / .78)`);
  }
  if (!light) { if (cf) { set('--text', '#d9d9e0'); set('--text-muted', '#9d9daa'); set('--text-dim', '#70707e'); } else { set('--text', '#f0f0f5'); set('--text-muted', '#8888a0'); set('--text-dim', '#55556a'); } }
  set('--bgtile', tileUrl(st.bg));
  document.body && document.body.classList.toggle('has-pattern', st.bg !== 'none');
  document.body && document.body.classList.toggle('comfort', cf);
  // فلتر تعتيم + دفا (بيقلل الأزرق) فوق الشاشة كلها
  let v = document.getElementById('comfort-veil');
  if (!v && document.body) { v = document.createElement('div'); v.id = 'comfort-veil'; document.body.appendChild(v); }
  if (v) { const d = 1 - st.dim / 100, k = st.warm / 100; v.style.background = `rgb(${Math.round(255 * d)},${Math.round((255 - 70 * k) * d)},${Math.round((255 - 190 * k) * d)})`; v.style.display = (st.dim > 0 || st.warm > 0) ? 'block' : 'none'; }
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', bg);
}

let vibOn = true;
export function isVibrationOn() { return vibOn; }
export function setVibration(v) { vibOn = !!v; try { localStorage.setItem('shella_vib', v ? '1' : '0'); } catch (e) {} }

export function initTheme() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') st = { ...DEF, ...s }; } catch (e) {}
  try { vibOn = localStorage.getItem('shella_vib') !== '0'; } catch (e) {}
  // الاهتزاز: لو اتقفل بنمنعه من كل حتة في الموقع
  try { const orig = navigator.vibrate && navigator.vibrate.bind(navigator); if (orig) navigator.vibrate = (p) => (vibOn ? orig(p) : false); } catch (e) {}
  // طبقة الأشكال اللي بتتحرك ببطء ورا المحتوى
  if (!document.getElementById('bg-pattern')) { const d = document.createElement('div'); d.id = 'bg-pattern'; document.body.prepend(d); }
  apply();
}
