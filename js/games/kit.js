// أدوات مشتركة للألعاب: لاعبين لحظيين، القائد الحالي، وقت السيرفر، ودوال صغيرة.
// (الألعاب الجديدة كلها بتستخدمه عشان كل لعبة تبقى قصيرة وفيها نفس الأمان)
import { initFirebase } from '../firebase-config.js';
import { serverNow } from '../core/presence.js';

export const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
// ساعة اللعبة: بتقف أثناء الإيقاف المؤقت (pause.js بيحدّث total و since)، فكل المؤقتات بتقف وتكمّل من مكانها
export const gameClock = { total: 0, since: 0 };
export const now = () => { const t = serverNow(); return t - gameClock.total - (gameClock.since ? Math.max(0, t - gameClock.since) : 0); };
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (n) => { try { return Number(n).toLocaleString('ar-EG'); } catch (e) { return String(n); } };
export const toNum = (s) => Number(String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬,،\s]/g, '').replace('٫', '.'));
export const shuffle = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
export const norm = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase();

// بيراقب اللاعبين (بالنقاط) والقائد لحظياً. لو القائد اتغيّر وسط اللعبة، اللي بعده بيكمل.
export async function openKit(roomCode, myUid, initialPlayers, initialIsHost, onPlayers) {
  const { rtdb } = await initFirebase();
  const { ref, onValue } = await import(DB);
  const kit = {
    live: initialPlayers || {},
    hostUid: initialIsHost ? myUid : null,
    unsubs: [],
    amHost() { return kit.hostUid ? kit.hostUid === myUid : !!initialIsHost; },
    // اللي بيلعبوا فعلاً: الكمبيوتر دايماً، والبشر لو متصلين
    participants(only) {
      return Object.values(kit.live).filter(p => p && p.uid && (p.isBot || p.online !== false) && !p.out && (!only || only[p.uid]));
    },
    byScore() { return Object.values(kit.live).filter(p => p && p.uid).sort((a, b) => (b.score || 0) - (a.score || 0)); },
    dispose() { kit.unsubs.forEach(u => { try { u(); } catch (e) {} }); kit.unsubs = []; }
  };
  kit.unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/meta/hostUid`), (s) => { kit.hostUid = s.val() || kit.hostUid; }));
  kit.unsubs.push(onValue(ref(rtdb, `rooms/${roomCode}/players`), (s) => { kit.live = s.val() || kit.live; if (onPlayers) onPlayers(); }));
  return kit;
}

// بيكتب مسارات متعددة في الغرفة مرة واحدة (نقاط + حالة اللعبة)
export async function writeRoom(roomCode, updates) {
  const { rtdb } = await initFirebase();
  const { ref, update } = await import(DB);
  try { await update(ref(rtdb, `rooms/${roomCode}`), updates); }
  catch (e) { await new Promise(r => setTimeout(r, 700)); await update(ref(rtdb, `rooms/${roomCode}`), updates); } // تعثّر النت لحظة: نعيد مرة قبل ما نرجّع الخطأ
}

// مكافأة آخر اللعبة: ٣٠ / ٢٠ / ١٠ للتلاتة الأوائل (بس لو كانوا ٢ أو أكتر)
export const END_BONUS = [30, 20, 10];

export function rankingHtml(kit, myUid) {
  return kit.byScore().map((p, i) => `
    <div class="row justify-between" style="padding:6px 8px; border-radius:8px; ${p.uid === myUid ? 'background:var(--bg-elevated);' : ''}">
      <span>${i + 1}. ${esc(p.name || 'لاعب')}</span><strong>${fmt(p.score || 0)}</strong>
    </div>`).join('');
}
