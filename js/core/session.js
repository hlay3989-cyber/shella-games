import { initFirebase } from '../firebase-config.js';

const CACHE_KEY = 'shella_user_profile_v2';

let currentProfile = null;
try {
  const cached = localStorage.getItem(CACHE_KEY);
  if (cached) currentProfile = JSON.parse(cached);
} catch (e) {}

let currentUser = null;
const listeners = new Set();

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

function saveToLocal(profile) {
  try {
    if (profile) localStorage.setItem(CACHE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(CACHE_KEY);
  } catch (e) {}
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
          authReadyResolve(user); 
          resolve(user); 
        } 
      };
      const timeoutId = setTimeout(() => finish(null), 5000);

      onAuthStateChanged(auth, async (user) => {
        if (isDone) return;
        try {
          if (user) {
            currentUser = user;
            await syncProfileFromServer();
            clearTimeout(timeoutId);
            finish(user);
          } else {
            const cred = await signInAnonymously(auth);
            currentUser = cred.user;
            await syncProfileFromServer();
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

export async function linkWithGoogle() {
  const { auth } = await initFirebase();
  const { GoogleAuthProvider, linkWithPopup } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
  
  if (!currentUser) throw new Error('لازم تكون مسجل دخول الأول');
  
  try {
    const provider = new GoogleAuthProvider();
    const result = await linkWithPopup(currentUser, provider);
    currentUser = result.user;
    return true;
  } catch (e) {
    if (e.code === 'auth/credential-already-in-use') {
      throw new Error('حساب جوجل ده مربوط بحساب تاني.');
    }
    throw e;
  }
}

export async function signInWithGoogle() {
  const { auth } = await initFirebase();
  const { GoogleAuthProvider, signInWithPopup } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
  
  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    currentUser = result.user;
    await syncProfileFromServer();
    return true;
  } catch (e) {
    throw e;
  }
}

async function syncProfileFromServer() {
  if (!currentUser) return;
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
      saveToLocal(currentProfile);
      notifyProfileChange();
    }
  } catch (e) {
    console.warn('Firestore load failed:', e.message);
  }
}

export function getProfile() { return currentProfile; }
export function hasProfile() { return !!currentProfile && typeof currentProfile.name === 'string' && currentProfile.name.length > 0; }
export function getUid() { return currentProfile ? currentProfile.uid : (currentUser ? currentUser.uid : null); }

export async function saveProfile(data) {
  let uid = getUid();
  currentProfile = { ...(currentProfile || {}), ...data, uid: uid || 'local_' + Date.now() };
  saveToLocal(currentProfile);
  notifyProfileChange();

  try {
    const { db } = await initFirebase();
    const { doc, setDoc, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
    
    if (currentUser) {
      const ref = doc(db, 'users', currentUser.uid);
      let isNew = !currentProfile.createdAt;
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
    }
  } catch (e) {
    console.warn('تم الحفظ في الموبايل بس، السيرفر فيه مشكلة:', e);
  }
  return currentProfile;
}
