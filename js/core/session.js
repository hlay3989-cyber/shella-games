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
  return new Promise((resolve) => {
    let isDone = false;
    const finish = (user) => {
      if (!isDone) {
        isDone = true;
        resolve(user);
      }
    };

    // لو Firebase مردش في 5 ثواني، بنكمل عادي جداً
    const timeoutId = setTimeout(() => {
      console.warn('تسجيل الدخول اتأخر.. هنكمل عادي');
      finish(null);
    }, 5000);

    onAuthStateChanged(auth, async (user) => {
      if (isDone) return;
      try {
        if (user) {
          currentUser = user;
          await loadProfile();
          clearTimeout(timeoutId);
          finish(user);
        } else {
          const cred = await signInAnonymously(auth);
          currentUser = cred.user;
          await loadProfile();
          clearTimeout(timeoutId);
          finish(cred.user);
        }
      } catch (e) {
        clearTimeout(timeoutId);
        finish(null);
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
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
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
  if (!currentUser) throw new Error('مفيش اتصال بـ Firebase.. جرب تقفل الواي فاي وتفتحه تاني.');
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
