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

export function waitForAuth() { return authReadyPromise; }

export function onProfileChange(cb) {
  listeners.add(cb);
  if (currentProfile) cb(currentProfile);
  return () => listeners.delete(cb);
}

function notifyProfileChange() {
  listeners.forEach(cb => { try { cb(currentProfile); } catch (e) { console.error(e); } });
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
        if (!isDone) { isDone = true; authReadyResolve(user); resolve(user); } 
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
        } catch (e) { clearTimeout(timeoutId); finish(null); }
      });
    });
  } catch (e) { authReadyResolve(null); return null; }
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
      // الحساب موجود قبل كده.. بنرمي رسالة مخصصة عشان الواجهة تتعامل معاها
      throw new Error('ACCOUNT_EXISTS');
    }
    throw e;
  }
}

// دالة جديدة: تسجيل دخول بجوجل ودمج نقاط الحساب الحالي مع القديم
export async function loginWithGoogleAndMerge() {
  const { auth, db } = await initFirebase();
  const { GoogleAuthProvider, signInWithPopup } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
  const { doc, getDoc, setDoc, deleteDoc, increment, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');

  const oldUser = currentUser;
  const oldProfile = currentProfile;
  
  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    const newUser = result.user; // ده الحساب الأصلي بتاع جوجل
    
    // لو فيه حساب قديم ونقاط، بندمجهم
    if (oldUser && oldUser.uid !== newUser.uid && oldProfile) {
      try {
        const newUserRef = doc(db, 'users', newUser.uid);
        const newUserSnap = await getDoc(newUserRef);
        
        if (newUserSnap.exists()) {
          // الحساب القديم موجود، بنضيف نقاط الحساب الحالي عليه
          const pointsToAdd = oldProfile.lifetimeScore || 0;
          if (pointsToAdd > 0) {
            await setDoc(newUserRef, {
              lifetimeScore: increment(pointsToAdd),
              updatedAt: serverTimestamp()
            }, { merge: true });
          }
        } else {
          // الحساب القديم مكنش فيه بيانات (مستحيل يحصل بس للاحتياط)
          const newData = { ...oldProfile, uid: newUser.uid, updatedAt: serverTimestamp() };
          await setDoc(newUserRef, newData);
        }
        
        // بنمسح الحساب المؤقت بتاعنا عشان ميبقاش فيه داتا مكررة
        await deleteDoc(doc(db, 'users', oldUser.uid));
      } catch (err) {
        console.warn('فشل دمج النقاط:', err);
      }
    }
    
    currentUser = newUser;
    await syncProfileFromServer();
    
    return true;
  } catch (e) {
    console.error(e);
    throw e;
  }
}

export async function deleteAccount() {
  if (!currentUser) throw new Error('مفيش مستخدم عشان نحذفه');
  const { db, auth } = await initFirebase();
  const { doc, deleteDoc } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
  const { deleteUser } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');

  try {
    await deleteDoc(doc(db, 'users', currentUser.uid));
    await deleteUser(currentUser);
    currentUser = null;
    currentProfile = null;
    saveToLocal(null);
    notifyProfileChange();
    return true;
  } catch (e) {
    if (e.code === 'auth/requires-recent-login') {
      throw new Error('سجل دخول بجوجل الأول عشان تقدر تحذف الحساب.');
    }
    throw e;
  }
}

export async function logout() {
  try {
    const { auth } = await initFirebase();
    const { signOut } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
    await signOut(auth);
    currentUser = null;
    currentProfile = null;
    saveToLocal(null);
    notifyProfileChange();
    return true;
  } catch (e) { return false; }
}

export function isGoogleLinked() {
  if (!currentUser) return false;
  return currentUser.providerData.some(provider => provider.providerId === 'google.com');
}

export function getUserEmail() {
  if (!currentUser) return null;
  const googleProvider = currentUser.providerData.find(p => p.providerId === 'google.com');
  return googleProvider ? googleProvider.email : null;
}

async function syncProfileFromServer() {
  if (!currentUser) return;
  try {
    const { db } = await initFirebase();
    const { doc, getDoc } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
    const snap = await Promise.race([
      getDoc(doc(db, 'users', currentUser.uid)),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))
    ]);
    if (snap.exists()) {
      currentProfile = { uid: currentUser.uid, ...snap.data() };
      saveToLocal(currentProfile);
      notifyProfileChange();
    }
  } catch (e) {}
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
      const payload = { name: String(data.name || '').trim().slice(0, 16), avatarId: Number(data.avatarId) || 1, color: String(data.color || '#7c5cff'), photo: data.photo || null, updatedAt: serverTimestamp() };
      if (isNew) { payload.createdAt = serverTimestamp(); payload.lifetimeScore = 0; }
      await setDoc(ref, payload, { merge: true });
    }
  } catch (e) {}
  return currentProfile;
}
