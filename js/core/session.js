import { initFirebase } from '../firebase-config.js';

let currentUser = null;
let currentProfile = null;
const listeners = new Set();

// أداة عشان نستنى تسجيل الدخول يخلص قبل ما نعمل أي حاجة
let authReadyResolve;
const authReadyPromise = new Promise(resolve => { authReadyResolve = resolve; });

export function waitForAuth() {
  return authReadyPromise;
}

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

export async function login() {
  try {
    const { auth } = await initFirebase();
    const { signInAnonymously, onAuthStateChanged } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');

    return new Promise((resolve) => {
      let isDone = false;
      const finish = (user) => { 
        if (!isDone) { 
          isDone = true; 
          authReadyResolve(currentUser); // بنبلغ باقي الموقع إن الدخول خلص
          resolve(user); 
        } 
      };
      const timeoutId = setTimeout(() => finish(null), 4000);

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
  } catch (e) {
    console.warn("Firebase init failed:", e);
    authReadyResolve(null);
    return null;
  }
}

async function loadProfile() {
  if (!currentUser) return null;
  try {
    const { db } = await initFirebase();
    const { doc, getDoc } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
    
    const ref = doc(db, 'users', currentUser.uid);
    const snap = await Promise.race([
      getDoc(ref),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))
    ]);
    
    if (snap.exists()) {
      currentProfile = { uid: currentUser.uid, ...snap.data() };
      notifyProfileChange();
      return currentProfile;
    }
  } catch (e) {
    console.warn('Firestore load failed:', e.message);
  }
  return null;
}

export function getProfile() { return currentProfile; }
export function hasProfile() { return !!currentProfile && typeof currentProfile.name === 'string' && currentProfile.name.length > 0; }
export function getUid() { return currentUser ? currentUser.uid : null; }

export async function saveProfile(data) {
  if (!currentUser) throw new Error('مفيش اتصال بـ Firebase.. جرب تقفل الواي فاي وتفتحه تاني.');
  const { db } = await initFirebase();
  const { doc, setDoc, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');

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
