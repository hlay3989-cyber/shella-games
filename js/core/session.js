import { initFirebase } from '../firebase-config.js';

const CACHE_KEY = 'shella_user_profile';

let currentUser = null;
let currentProfile = null;
const listeners = new Set();

// 1. نحاول نقرا البروفايل من ذاكرة الموبايل أول ما نفتح
try {
  const cached = localStorage.getItem(CACHE_KEY);
  if (cached) currentProfile = JSON.parse(cached);
} catch (e) {}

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

// دالة بنحفظ بيها في ذاكرة الموبايل
function saveToLocal(profile) {
  try {
    if (profile) {
      localStorage.setItem(CACHE_KEY, JSON.stringify(profile));
    } else {
      localStorage.removeItem(CACHE_KEY);
    }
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
          authReadyResolve(currentUser); 
          resolve(user); 
        } 
      };
      // لو Firebase اتأخر، منقفلش الموقع، بس بنكمل بالبيانات المحفوظة
      const timeoutId = setTimeout(() => finish(currentUser), 5000);

      onAuthStateChanged(auth, async (user) => {
        if (isDone) return;
        try {
          if (user) {
            currentUser = user;
            await loadProfile(); // بنجيب أحدث بيانات من السيرفر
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
          finish(currentUser); // لو حصل خطأ بنكمل بالبيانات المحفوظة
        }
      });
    });
  } catch (e) {
    console.warn("Firebase init failed:", e);
    authReadyResolve(currentUser);
    return currentUser;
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
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
    ]);
    
    if (snap.exists()) {
      currentProfile = { uid: currentUser.uid, ...snap.data() };
      saveToLocal(currentProfile); // بنحفظ في الموبايل
      notifyProfileChange();
      return currentProfile;
    }
  } catch (e) {
    console.warn('Firestore load failed, using local cache:', e.message);
  }
  return currentProfile;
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
  
  // بنحفظ في ذاكرة الموبايل فوراً عشان تظهر فوراً
  currentProfile = { ...(currentProfile || {}), ...payload, uid: currentUser.uid };
  saveToLocal(currentProfile);
  notifyProfileChange();

  // وبنحفظ في السيرفر في الخلفية
  await setDoc(ref, payload, { merge: true });
  return currentProfile;
}
