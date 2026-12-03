// نظام الأصدقاء والرسائل الخاصة (Firestore). الرسائل بتتخزن، فبتوصل حتى لو صاحبك قافل.
import { initFirebase } from '../firebase-config.js';
import { getProfile, getUid, waitForAuth, onProfileChange } from './session.js';

const FS = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const fsm = () => import(FS);

let list = [];                 // كل علاقات الصداقة بتاعتي
const listeners = new Set();
let unsub = null, started = false;

function emit() { listeners.forEach((f) => { try { f(list); } catch (e) {} }); }
export function onFriendsChange(cb) { listeners.add(cb); cb(list); return () => listeners.delete(cb); }
export function getFriendships() { return list; }
export const otherUid = (f, me) => f.users.find((u) => u !== me);

export function relationWith(uid) {
  const me = getUid(); const f = list.find((x) => x.users.includes(uid));
  if (!f) return { state: 'none' };
  if (f.status === 'accepted') return { state: 'friends', f };
  return { state: f.from === me ? 'sent' : 'incoming', f };
}
export function unreadCount(me = getUid()) {
  return list.filter((f) => f.status === 'accepted' && f.lastFrom && f.lastFrom !== me && (f.lastAt || 0) > ((f.read && f.read[me]) || 0)).length;
}
export function incomingCount(me = getUid()) { return list.filter((f) => f.status === 'pending' && f.from !== me).length; }

// بيبدأ يسمع على علاقات الصداقة بتاعتي (مرة واحدة)
export async function startFriends() {
  if (started) return; started = true;
  try {
    await waitForAuth();
    const uid = getUid(); if (!uid) { started = false; return; }
    const { db } = await initFirebase();
    const { collection, query, where, onSnapshot } = await fsm();
    unsub = onSnapshot(query(collection(db, 'friendships'), where('users', 'array-contains', uid)),
      (snap) => { list = snap.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); },
      (e) => { console.warn('friends:', e.message); });
    ensureFriendCode();
  } catch (e) { started = false; console.warn(e); }
}
export function stopFriends() { try { unsub && unsub(); } catch (e) {} unsub = null; started = false; list = []; emit(); }

// كود صداقة قصير لكل لاعب (بيتعمل مرة واحدة)
export async function ensureFriendCode() {
  const p = getProfile(); if (!p || !p.uid) return null;
  if (p.friendCode) return p.friendCode;
  try {
    const { db } = await initFirebase();
    const { doc, updateDoc, collection, query, where, getDocs, limit } = await fsm();
    for (let i = 0; i < 6; i++) {
      let c = ''; for (let k = 0; k < 6; k++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      const q = await getDocs(query(collection(db, 'users'), where('friendCode', '==', c), limit(1)));
      if (!q.empty) continue;
      await updateDoc(doc(db, 'users', p.uid), { friendCode: c });
      p.friendCode = c; return c;
    }
  } catch (e) { console.warn('friendCode:', e.message); }
  return null;
}

export async function findByCode(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) throw new Error('الكود 6 حروف/أرقام');
  const { db } = await initFirebase();
  const { collection, query, where, getDocs, limit } = await fsm();
  const q = await getDocs(query(collection(db, 'users'), where('friendCode', '==', code), limit(1)));
  if (q.empty) throw new Error('مفيش لاعب بالكود ده');
  const d = q.docs[0]; return { uid: d.id, ...d.data() };
}

export async function getUser(uid) {
  const { db } = await initFirebase();
  const { doc, getDoc } = await fsm();
  const s = await getDoc(doc(db, 'users', uid));
  return s.exists() ? { uid, ...s.data() } : null;
}

export async function sendRequest(otherId) {
  const me = getUid(); if (!me || !otherId || me === otherId) throw new Error('مش ممكن');
  const rel = relationWith(otherId);
  if (rel.state === 'friends') throw new Error('انتوا أصدقاء بالفعل');
  if (rel.state === 'sent') throw new Error('الطلب اتبعت قبل كده');
  if (rel.state === 'incoming') return acceptRequest(rel.f.id);
  const { db } = await initFirebase();
  const { doc, setDoc } = await fsm();
  const a = me < otherId ? me : otherId, b = me < otherId ? otherId : me;
  await setDoc(doc(db, 'friendships', pairId(me, otherId)), { users: [a, b], from: me, status: 'pending', createdAt: Date.now() });
}
export async function acceptRequest(id) {
  const { db } = await initFirebase(); const { doc, updateDoc } = await fsm();
  await updateDoc(doc(db, 'friendships', id), { status: 'accepted' });
}
export async function removeFriendship(id) {
  const { db } = await initFirebase(); const { doc, deleteDoc } = await fsm();
  await deleteDoc(doc(db, 'friendships', id));
}

export async function sendMessage(id, text) {
  const me = getUid(); text = String(text || '').trim().slice(0, 500); if (!text) return;
  const { db } = await initFirebase();
  const { doc, collection, addDoc, updateDoc } = await fsm();
  const at = Date.now();
  await addDoc(collection(db, 'friendships', id, 'msgs'), { from: me, text, at });
  await updateDoc(doc(db, 'friendships', id), { lastAt: at, lastFrom: me, lastText: text.slice(0, 60), [`read.${me}`]: at });
}
export async function markRead(id) {
  const me = getUid(); const f = list.find((x) => x.id === id);
  if (!f || !(f.lastAt && f.lastFrom !== me && f.lastAt > ((f.read && f.read[me]) || 0))) return;
  try { const { db } = await initFirebase(); const { doc, updateDoc } = await fsm(); await updateDoc(doc(db, 'friendships', id), { [`read.${me}`]: Date.now() }); } catch (e) {}
}
export async function subscribeMessages(id, cb) {
  const { db } = await initFirebase();
  const { collection, query, orderBy, limit, onSnapshot } = await fsm();
  return onSnapshot(query(collection(db, 'friendships', id, 'msgs'), orderBy('at', 'desc'), limit(100)),
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() })).reverse()), (e) => console.warn('msgs:', e.message));
}
export async function deleteMessage(fid, mid) {
  const { db } = await initFirebase(); const { doc, deleteDoc } = await fsm();
  await deleteDoc(doc(db, 'friendships', fid, 'msgs', mid));
}
