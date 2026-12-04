// ترميم الحساب: لو بروفايلك اتمسح من السيرفر (Firestore users) بس لسه محفوظ على موبايلك، بنرجّعه لوحده أول ما تفتح الموقع.
// كده أصدقاءك يرجعوا يشوفوا اسمك وصورتك وكود الصداقة بتاعك، والنقاط ترجع زي ما كانت.
import { initFirebase } from '../firebase-config.js';
import { waitForAuth, getProfile } from './session.js';

const FS = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

export async function healProfile() {
  try {
    await waitForAuth();
    const { db, auth } = await initFirebase(); const u = auth.currentUser; const p = getProfile();
    if (!u || !p || p.uid !== u.uid || !p.name) return false;   // مفيش نسخة محفوظة تخصّ الحساب ده
    const { doc, getDoc, setDoc, serverTimestamp } = await import(FS);
    const ref = doc(db, 'users', u.uid);
    const s = await getDoc(ref); if (s.exists()) return false;  // سليم
    const n = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : 0);
    const d = { name: String(p.name).slice(0, 16), color: String(p.color || '#7c5cff').slice(0, 20), avatarId: Number(p.avatarId) || 1, photo: (typeof p.photo === 'string' && p.photo.length <= 60000) ? p.photo : null,
      lifetimeScore: Math.min(n(p.lifetimeScore), 100000), soloScore: n(p.soloScore), groupScore: n(p.groupScore), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    if (p.gender === 'm' || p.gender === 'f') d.gender = p.gender;
    if (typeof p.age === 'number' && p.age >= 3 && p.age <= 99) d.age = p.age;
    if (typeof p.friendCode === 'string' && /^[A-Z0-9]{6}$/.test(p.friendCode)) d.friendCode = p.friendCode;
    await setDoc(ref, d);
    console.log('اتر​جّع البروفايل');
    return true;
  } catch (e) { console.warn('heal:', e && e.message); return false; }
}
