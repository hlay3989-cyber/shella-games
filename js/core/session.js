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
    let timeoutId = setTimeout(() => {
      // لو اتأخر، بنكمل كأنه مستخدم جديد عشان منعلقش الموقع
      console.warn('تسجيل الدخول اتأخر.. هنكمل عادي');
      resolve(null);
    }, 8000); // 8 ثواني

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
        console.warn('فشل تسجيل الدخول:', e.message);
        resolve(null); // بنكمل عادي
      }
    });
  });
}

async function loadProfile() {
  if (!currentUser) return null;
  const ref = doc(db, 'users', currentUser.uid);
  try {
    const snap = await Promise.race([
      getDoc(ref),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000)) // 5 ثواني للبروفايل
    ]);
    
    if (snap.exists()) {
      currentProfile = { uid: currentUser.uid, ...snap.data() };
      notifyProfileChange();
      return currentProfile;
    }
  } catch (e) {
    console.warn('Firestore بطيء:', e.message);
  }
  return null;
}

export function getProfile() { return currentProfile; }
export function hasProfile() { return !!currentProfile && typeof currentProfile.name === 'string' && currentProfile.name.length > 0; }
export function getUid() { return currentUser ? currentUser.uid : null; }

export async function saveProfile(data) {
  if (!currentUser) throw new Error('مفيش اتصال بـ Firebase.. جرب من شبكة تانية.');
  const ref = doc(db, 'users', currentUser.uid);
  let isNew = !currentProfile || !currentProfile.createdAt;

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
