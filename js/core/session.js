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

    // مؤقت أمان: لو Firebase اتأخر 10 ثواني، هنفك الموقع ونكمل
    const safetyTimeout = setTimeout(() => {
      console.warn("Auth safety timeout reached");
      authReadyResolve(auth.currentUser);
    }, 10000);

    return new Promise((resolve) => {
      const unsub = onAuthStateChanged(auth, async (user) => {
        clearTimeout(safetyTimeout);
        if (user) {
          currentUser = user;
          await syncProfileFromServer();
          authReadyResolve(user); 
          unsub();
          resolve(user);
        } else {
          try {
            await signInAnonymously(auth);
            // onAuthStateChanged هيتشغل تاني لوحده بعد الدخول المجهول
          } catch (e) {
            console.warn('فشل تسجيل الدخول:', e);
            authReadyResolve(null);
            unsub();
            resolve(null);
          }
        }
      });
    });
  } catch (e) { 
    authReadyResolve(null); 
    return null; 
  }
}

export async function linkWithGoogle() {
  await waitForAuth();
  const { auth, db } = await initFirebase();
  const { GoogleAuthProvider, linkWithPopup } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
  
  const user = auth.currentUser || currentUser;
  if (!user) throw new Error('لازم تكون مسجل دخول الأول');
  
  try {
    const provider = new GoogleAuthProvider();
    const result = await linkWithPopup(user, provider);
    currentUser = result.user; 
    return true;
  } catch (e) {
    if (e.code === 'auth/credential-already-in-use') {
      throw new Error('ACCOUNT_EXISTS');
    }
    throw e;
  }
}

export async function loginWithGoogleAndMerge() {
  const { auth, db } = await initFirebase();
  const { GoogleAuthProvider, signInWithPopup } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
  const { doc, getDoc, setDoc, deleteDoc, increment, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');

  const oldUser = auth.currentUser || currentUser;
  const oldProfile = currentProfile;
  
  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    const newUser = result.user;
    
    if (oldUser && oldUser.uid !== newUser.uid && oldProfile) {
      try {
        const newUserRef = doc(db, 'users', newUser.uid);
        const newUserSnap = await getDoc(newUserRef);
        
        if (newUserSnap.exists()) {
          const pointsToAdd = oldProfile.lifetimeScore || 0;
          if (pointsToAdd > 0) {
            await setDoc(newUserRef, {
              lifetimeScore: increment(pointsToAdd),
              soloScore: increment(oldProfile.soloScore || 0),
              groupScore: increment(oldProfile.groupScore || 0),
              updatedAt: serverTimestamp()
            }, { merge: true });
          }
        } else {
          const newData = { ...oldProfile, uid: newUser.uid, updatedAt: serverTimestamp() };
          await setDoc(newUserRef, newData);
        }
        await deleteDoc(doc(db, 'users', oldUser.uid));
      } catch (err) {}
    }
    currentUser = newUser;
    await syncProfileFromServer();
    return true;
  } catch (e) { throw e; }
}

export async function deleteAccount() {
  const { db, auth } = await initFirebase();
  const user = auth.currentUser || currentUser;
  if (!user) throw new Error('مفيش مستخدم عشان نحذفه');

  const { doc, deleteDoc } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
  const { deleteUser } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');

  try {
    await deleteDoc(doc(db, 'users', user.uid));
    await deleteUser(user);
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
  const user = currentUser;
  if (!user) return false;
  return user.providerData.some(provider => provider.providerId === 'google.com');
}

export function getUserEmail() {
  const user = currentUser;
  if (!user) return null;
  const googleProvider = user.providerData.find(p => p.providerId === 'google.com');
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
export function hasProfile() { return !!currentProfile && typeof currentProfile.name === 'string' && currentProfile.name.length > 0 && Number(currentProfile.age) >= 3 && (currentProfile.gender === 'm' || currentProfile.gender === 'f'); } // السن مطلوب عشان الذكاء الاصطناعي يعرف يتعامل معاك
export function getUid() { return currentProfile ? currentProfile.uid : (currentUser ? currentUser.uid : null); }

// بنستنى عملية لحد مهلة معينة، ولو خلصت المهلة بنرمي خطأ
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
  ]);
}

export async function saveProfile(data) {
  await waitForAuth(); 
  const { db, auth } = await initFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('مفيش اتصال.. جرب تحدث الصفحة');

  const name = String(data.name || '').trim().slice(0, 16);
  if (!name) throw new Error('اكتب اسمك الأول');
  const rawAvatar = data.avatarId;
  const avatarId = (rawAvatar === null || rawAvatar === undefined || isNaN(Number(rawAvatar))) ? 1 : Number(rawAvatar);
  const color = String(data.color || '#7c5cff');
  const photo = data.photo || null;
  const age = Math.floor(Number(data.age));
  if (!(age >= 3 && age <= 99)) throw new Error('اكتب سنك (من ٣ لـ ٩٩)');
  const gender = data.gender === 'f' ? 'f' : data.gender === 'm' ? 'm' : null;
  if (!gender) throw new Error('اختار ذكر ولا أنثى');

  const { doc, getDoc, setDoc, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
  const ref = doc(db, 'users', user.uid);
  const payload = { name, avatarId, color, photo, age, gender, updatedAt: serverTimestamp() };

  try {
    // الأول بنسأل السيرفر: الحساب موجود ولا لأ؟ (النقاط الدايمة بتتكتب مرة واحدة بس وقت إنشاء الحساب)
    const snap = await withTimeout(getDoc(ref), 8000);
    if (!snap.exists()) {
      payload.createdAt = serverTimestamp();
      payload.lifetimeScore = 0; // الإجمالي
      payload.soloScore = 0;     // نقاط اللعب الفردي
      payload.groupScore = 0;    // نقاط اللعب الجماعي
    }
    await withTimeout(setDoc(ref, payload, { merge: true }), 8000);
  } catch (e) {
    console.warn('فشل حفظ البروفايل:', e);
    throw new Error('مقدرناش نحفظ على السيرفر.. اتأكد من النت وجرب تاني');
  }

  // بعد ما السيرفر يقبل الحفظ، نحدّث النسخة اللي على الموبايل
  currentProfile = { ...(currentProfile || {}), name, avatarId, color, photo, age, gender, uid: user.uid };
  saveToLocal(currentProfile);
  notifyProfileChange();
  return currentProfile;
}

// بنزوّد النقاط الدايمة بالقيمة اللي اتكسبت بس (increment)، عمرنا ما بنكتب رقم كامل فوقها
// mode: 'solo' (لاعب بشري واحد) أو 'group' (أكتر من لاعب). النقاط بتتضاف للإجمالي وللفئة بتاعتها.
export async function addLifetimePoints(delta, bankId, mode = 'group') {
  delta = Math.floor(Number(delta));
  if (!(delta > 0)) return false;
  const field = mode === 'solo' ? 'soloScore' : 'groupScore';
  await waitForAuth();
  const { db, auth } = await initFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('مفيش اتصال.. جرب تحدث الصفحة');

  const { doc, updateDoc, increment, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
  await withTimeout(updateDoc(doc(db, 'users', user.uid), {
    lifetimeScore: increment(delta),
    [field]: increment(delta),
    lastBankId: String(bankId || ''),
    updatedAt: serverTimestamp()
  }), 8000);

  // بعد ما السيرفر يقبل، نحدّث النسخة اللي على الموبايل
  if (currentProfile) {
    currentProfile = {
      ...currentProfile,
      lifetimeScore: (Number(currentProfile.lifetimeScore) || 0) + delta,
      [field]: (Number(currentProfile[field]) || 0) + delta
    };
    saveToLocal(currentProfile);
    notifyProfileChange();
  }
  return true;
}
