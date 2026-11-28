// =============================================
// إدارة الجلسة: تسجيل دخول مجهول + تحميل/حفظ البروفايل
// =============================================

import { auth, db } from '../firebase-config.js';
import { signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

let currentUser = null;
let currentProfile = null;
const listeners = new Set();

export function onProfileChange(cb) {
  listeners.add(cb);
  if (currentProfile) cb(currentProfile);
  return () => listeners.delete(cb);
}

function notifyProfileChange() {
  listeners.forEach(cb => {
    try { cb(currentProfile); } catch (e) { console.error(e); }
  });
}

export function login() {
  return new Promise((resolve, reject) => {
    // مؤقت 10 ثواني عشان لو النت واقف ميعلقش
    let timeoutId = setTimeout(() => {
      reject(new Error('انتهت مهلة الاتصال بـ Firebase. اتأكد من النت أو من إعدادات Firebase.'));
    }, 10000);

    const unsub = onAuthStateChanged(auth, async (user) => {
      clearTimeout(timeoutId);
      unsub();
      try {
        if (user) {
          currentUser = user;
          await loadProfile();
          resolve(user);
        } else {
          const cred = await signInAnonymously(auth);
          currentUser = cred.user;
          await loadProfile();
          resolve(cred.user);
        }
      } catch (e) {
        reject(e);
      }
    });
  });
}

async function loadProfile() {
  if (!currentUser) return null;
  const ref = doc(db, 'users', currentUser.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    currentProfile = { uid: currentUser.uid, ...snap.data() };
    notifyProfileChange();
    return currentProfile;
  }
  return null;
}

export function getProfile() { return currentProfile; }
export function hasProfile() { return !!currentProfile && typeof currentProfile.name === 'string' && currentProfile.name.length > 0; }
export function getUid() { return currentUser ? currentUser.uid : null; }

export async function saveProfile(data) {
  if (!currentUser) throw new Error('مش مسجل دخول');
  const ref = doc(db, 'users', currentUser.uid);
  const snap = await getDoc(ref);
  const isNew = !snap.exists();
  
  const payload = {
    name: String(data.name || '').trim().slice(0, 16),
    avatarId: Number(data.avatarId) || 1,
    color: String(data.color || '#7c5cff'),
    photo: data.photo || null,
    updatedAt: serverTimestamp()
  };
  
  if (isNew) {
    payload.createdAt = serverTimestamp();
    payload.lifetimeScore = 0;
  }
  
  await setDoc(ref, payload, { merge: true });
  currentProfile = { ...(currentProfile || {}), ...payload, uid: currentUser.uid };
  notifyProfileChange();
  return currentProfile;
}
