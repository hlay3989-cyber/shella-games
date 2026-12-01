// أدوات مشتركة للألعاب الجديدة (إنسايدر، ممنوع الكلام، الموجة، مافيا، الشفرة).
import { initFirebase } from '../firebase-config.js';
import { DB, esc, rankingHtml } from './kit.js';

// كتابة حالة اللعبة + أسرار اللاعبين (مسار secrets) في تحديث واحد من الجذر
export async function rootWrite(roomCode, gs, secrets, extra) {
  const { rtdb } = await initFirebase(); const { ref, update } = await import(DB);
  const up = {};
  Object.entries(gs || {}).forEach(([k, v]) => { up[`rooms/${roomCode}/${k}`] = v; });
  Object.entries(secrets || {}).forEach(([u, v]) => { up[`secrets/${roomCode}/${u}`] = v; });
  Object.entries(extra || {}).forEach(([k, v]) => { up[`rooms/${roomCode}/${k}`] = v; });
  await update(ref(rtdb), up);
}
export async function dbSet(roomCode, path, val) { const { rtdb } = await initFirebase(); const { ref, set } = await import(DB); await set(ref(rtdb, `rooms/${roomCode}/gameState/${path}`), val); }
export async function watchSecret(roomCode, uid, cb) { const { rtdb } = await initFirebase(); const { ref, onValue } = await import(DB); return onValue(ref(rtdb, `secrets/${roomCode}/${uid}`), (s) => cb(s.val() || '')); }
export async function readSecret(roomCode, uid) { const { rtdb } = await initFirebase(); const { ref, get } = await import(DB); const s = await get(ref(rtdb, `secrets/${roomCode}/${uid}`)); return s.val() || ''; }
export const G = (o) => { const r = {}; Object.entries(o).forEach(([k, v]) => { r[`gameState/${k}`] = v; }); return r; };
export const keyOf = (s, norm) => { let k = norm(String(s || '').trim()); if (k.length > 3 && k.startsWith('ال')) k = k.slice(2); return k; };

// ترتيب النهاية + بونص
export function finalHtml(kit, st, myUid, rankId, title, sub) {
  const rk = (st.ranking || []).filter(u => kit.live[u]);
  const nm = (u) => esc((kit.live[u] || {}).name || 'لاعب');
  const rows = rk.map((u, i) => { const bn = st.bonus && st.bonus[u]; return `<div class="row justify-between" style="padding:6px 8px;border-radius:8px;${u === myUid ? 'background:var(--bg-elevated);' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${nm(u)}</span>${bn ? `<strong style="color:var(--success);">+${bn}</strong>` : ''}</div>`; }).join('');
  return `<div class="card center"><h2 class="page-title" style="font-size:22px;">🏁 ${title || 'خلصت اللعبة'}</h2>${sub || ''}</div><div class="card mt-md">${rows}</div><div class="card mt-md"><div class="small muted" style="margin-bottom:6px;">النقاط</div><div id="${rankId}"></div></div>`;
}
export function fillRank(root, id, kit, myUid) { const r = root && root.querySelector('#' + id); if (r && kit) r.innerHTML = rankingHtml(kit, myUid); }
// حساب الترتيب النهائي + بونص آخر اللعبة (بيعدّل add)
export function endRanking(kit, add, END_BONUS) {
  const sc = (u) => ((kit.live[u] || {}).score || 0) + (add[u] || 0);
  const ranking = Object.values(kit.live).filter(p => p && p.uid).map(p => p.uid).sort((x, y) => sc(y) - sc(x));
  let bonus = null;
  if (ranking.length >= 2) { bonus = {}; ranking.slice(0, 3).forEach((u, i) => { bonus[u] = END_BONUS[i]; add[u] = (add[u] || 0) + END_BONUS[i]; }); }
  return { ranking, bonus };
}
export function scoreUpdates(kit, add) { const up = {}; Object.entries(add).forEach(([u, p]) => { if (p && kit.live[u]) up[`players/${u}/score`] = (Number(kit.live[u].score) || 0) + p; }); return up; }
export const timerText = (end, reveal, now) => { const l = Math.max(0, Math.ceil(((end || 0) - now()) / 1000)); return { l, text: reveal ? `الجاية بعد ${l}` : `⏱ ${l}` }; };
