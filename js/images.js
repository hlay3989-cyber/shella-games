// صور حقيقية للحاجات (من غير ما تحمّل أي صورة على الموقع).
// بنجيب صورة من ويكيبيديا بالاسم وقت اللعب بس، وبنخزّنها في المتصفح عشان ماتتحمّلش تاني.
// لو الصورة مالقيناهاش أو النت ضعيف: بيظهر اسم الحاجة مكتوب (واللعبة تكمّل عادي).
// ملحوظة: الصور مصدرها ويكيبيديا/ويكيميديا (مجانية)، بس جودتها وتنوّعها بيعتمد على الصفحة، فبعض الحاجات ممكن تظهر صورتها مش مثالية.
// ترتيب البحث: (١) اسم إنجليزي للصفحة لو متحدد (٢) بحث بالعربي (٣) بحث بالإنجليزي.

const LS_KEY = 'shila_img_v1';
const mem = new Map();        // الاسم -> رابط الصورة (أو '' لو مالقيناش)
const pending = new Map();    // طلبات شغالة دلوقتي
let disk = null;

function loadDisk() {
  if (disk) return disk;
  try { disk = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { disk = {}; }
  return disk;
}
function saveDisk(k, url) {
  try {
    const d = loadDisk(); d[k] = url;
    const keys = Object.keys(d); if (keys.length > 600) delete d[keys[0]];   // بنحافظ على الحجم صغير
    localStorage.setItem(LS_KEY, JSON.stringify(d));
  } catch (e) {}
}

async function getJson(url, ms = 6000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) return null; return await r.json(); }
  catch (e) { return null; } finally { clearTimeout(t); }
}

// صورة صفحة بعينها (ملخّص ويكيبيديا)
async function fromSummary(lang, title) {
  const j = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`);
  if (!j || j.type === 'disambiguation') return null;   // صفحة "المقصود" بتجيب صور غلط
  return (j.thumbnail && j.thumbnail.source) || null;
}
// بحث بالكلمات وبياخد أول نتيجة ليها صورة
async function fromSearch(lang, q) {
  const j = await getJson(`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=4&gsrsearch=${encodeURIComponent(q)}&prop=pageimages&piprop=thumbnail&pithumbsize=480`);
  const pages = j && j.query && j.query.pages ? Object.values(j.query.pages) : [];
  pages.sort((a, b) => (a.index || 99) - (b.index || 99));
  const hit = pages.find(p => p.thumbnail && p.thumbnail.source);
  return hit ? hit.thumbnail.source : null;
}

// بيشيل كلمات الكمية من أسماء المنتجات ("كيلو طماطم" -> "طماطم")
const cleanAr = (s) => String(s || '').replace(/\b(كيلو|لتر|دستة|علبة|قطعة|رغيف|كوب|طبق|وجبة|ساندوتش)\b/g, '').replace(/\s+/g, ' ').trim() || s;

export async function getImage(name, en) {
  const key = (en || name || '').trim();
  if (!key) return null;
  if (mem.has(key)) return mem.get(key) || null;
  const d = loadDisk(); if (d[key]) { mem.set(key, d[key]); return d[key]; }
  if (pending.has(key)) return pending.get(key);
  const p = (async () => {
    let url = null;
    if (en) url = await fromSummary('en', en);
    if (!url) url = await fromSearch('ar', cleanAr(name));
    if (!url && en) url = await fromSearch('en', en);
    mem.set(key, url || '');
    if (url) saveDisk(key, url);
    pending.delete(key);
    return url;
  })();
  pending.set(key, p);
  return p;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// بيرجّع مكان للصورة (الاسم بيظهر لحد ما الصورة توصل). بعدها نادي hydrate(root).
export function picHtml(name, opts = {}) {
  const w = opts.w || 96, h = opts.h || w;
  return `<div class="shila-pic" data-q="${esc(name)}" data-en="${esc(opts.en || '')}" style="width:${w}px;height:${h}px;border-radius:12px;background:var(--bg-elevated);background-size:cover;background-position:center;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12px;line-height:1.3;padding:4px;box-sizing:border-box;overflow:hidden;color:var(--text-muted,#94a3b8);${opts.style || ''}"><span class="pic-name">${opts.noName ? '' : esc(name)}</span></div>`;
}

// بيملّي كل أماكن الصور اللي في الصفحة. الصور اللي على الشاشة بس هي اللي بتتحمّل (الباقي أول ما تظهر).
let io = null;
function fill(el) {
  const name = el.dataset.q, en = el.dataset.en || '';
  const apply = (url) => {
    if (!url || !el.isConnected) return;
    const img = new Image();
    img.onload = () => { if (!el.isConnected) return; el.style.backgroundImage = `url("${url}")`; const s = el.querySelector('.pic-name'); if (s) s.style.display = 'none'; };
    img.src = url;
  };
  const key = (en || name || '').trim();
  if (mem.get(key)) apply(mem.get(key)); else getImage(name, en).then(apply);
}
export function hydrate(root) {
  if (!root) return;
  if (!io && typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver((entries) => entries.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); } }), { rootMargin: '300px' });
  }
  root.querySelectorAll('.shila-pic:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    if (io) io.observe(el); else fill(el);
  });
}

// بيحمّل الصور بدري (قبل ما تظهر) عشان تبقى جاهزة
export function preload(items) { (items || []).slice(0, 12).forEach(it => { try { getImage(it.name || it, it.en); } catch (e) {} }); }
