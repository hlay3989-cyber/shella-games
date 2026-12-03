import { initFirebase } from '../firebase-config.js';
import { waitForAuth } from './session.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 10;
const EMPTY_ROOM_MS = 90000; // الغرفة الفاضية (من غير بشر متصلين) بتتمسح بعد 90 ثانية
const DB_URL = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

let deletionQueue = [];
let isDeleting = false;
const emptySeen = new Map(); // أول مرة شفنا الغرفة فاضية (في الذاكرة بس)

// حالة الاتصال الحالية للاعب ده في الغرفة
let connUnsub = null;
let watchedKey = null;
let myConnRef = null;

async function processDeletionQueue(rtdb) {
  if (isDeleting || deletionQueue.length === 0) return;
  isDeleting = true;
  const code = deletionQueue.shift();
  
  try {
    const { ref, remove } = await import(DB_URL);
    await remove(ref(rtdb, `rooms/${code}`));
  } catch (e) {}
  
  isDeleting = false;
  setTimeout(() => processDeletionQueue(rtdb), 2000); // كل ثانيتين
}

// اللاعب متصل لو عنده اتصال واحد على الأقل (الكمبيوتر دايماً متصل)
// ساعة السيرفر: بنحسب الفرق بين ساعة الموبايل وساعة Firebase عشان كل اللاعبين يشوفوا نفس الوقت
let serverOffset = 0;
let clockWatching = false;

export function serverNow() { return Date.now() + serverOffset; }

export async function initServerClock() {
  if (clockWatching) return;
  clockWatching = true;
  try {
    const { rtdb } = await initFirebase();
    const { ref, onValue } = await import(DB_URL);
    await new Promise((resolve) => {
      let first = true;
      setTimeout(() => { if (first) { first = false; resolve(); } }, 3000); // لو النت بطيء منعلقش
      onValue(ref(rtdb, '.info/serverTimeOffset'), (snap) => {
        serverOffset = snap.val() || 0;
        if (first) { first = false; resolve(); }
      });
    });
  } catch (e) { clockWatching = false; }
}

export function isOnline(p) {
  if (!p) return false;
  if (p.isBot) return true;
  return !!(p.conns && Object.keys(p.conns).length > 0);
}

export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) { code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; }
  return code;
}

export function isValidRoomCode(code) {
  if (!code || typeof code !== 'string') return false;
  return /^[A-Z0-9]{4}$/.test(code.toUpperCase());
}

// بنراقب اتصال الموبايل بالإنترنت: كل مرة يتصل بنسجل "اتصال" جديد، ولما يفصل Firebase بيمسحه لوحده
async function startWatching(code, uid, force) {
  const key = code + ':' + uid;
  if (!force && watchedKey === key && connUnsub) return;
  stopWatching();
  watchedKey = key;

  const { rtdb } = await initFirebase();
  const { ref, get, set, push, onValue, onDisconnect } = await import(DB_URL);
  const myRef = ref(rtdb, `rooms/${code}/players/${uid}`);

  await new Promise((resolve) => {
    let first = true;
    const done = () => { if (first) { first = false; resolve(); } };
    setTimeout(done, 5000); // لو النت بطيء منعلقش

    connUnsub = onValue(ref(rtdb, '.info/connected'), async (snap) => {
      if (snap.val() !== true) return;
      try {
        // لو اللاعب اتشال من الغرفة (طرد أو خروج) منكتبهوش تاني
        const mine = await get(myRef);
        if (mine.exists()) {
          const connRef = push(ref(rtdb, `rooms/${code}/players/${uid}/conns`));
          await onDisconnect(connRef).remove();
          await set(connRef, true);
          myConnRef = connRef;
        }
      } catch (e) {}
      done();
    });
  });
}

function stopWatching() {
  if (connUnsub) { try { connUnsub(); } catch (e) {} }
  connUnsub = null;
  watchedKey = null;
}

const VIS_KEY = 'shella_room_public';
export function getRoomPublic() { try { return localStorage.getItem(VIS_KEY) !== '0'; } catch (e) { return true; } }
export function setRoomPublic(v) { try { localStorage.setItem(VIS_KEY, v ? '1' : '0'); } catch (e) {} }

export async function createRoom(profile, pickedGame = null, isPublic = getRoomPublic()) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  const { ref, set, get } = await import(DB_URL);
  
  const user = auth.currentUser;
  if (!user) throw new Error('لسه بنجهز حسابك.. استنى ثانية وجرب تاني');
  const uid = user.uid;
  
  let code = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateRoomCode();
    const snap = await get(ref(rtdb, `rooms/${candidate}/meta`));
    if (!snap.exists()) { code = candidate; break; }
  }
  if (!code) throw new Error('معرفناش نعمل كود، جرّب تاني');
  
  // بنجهز بيانات الغرفة
  const metaData = { 
    code, hostUid: uid, hostName: profile.name, createdAt: Date.now(), lastEmptyAt: Date.now(), status: 'lobby', votes: {}, isPublic: isPublic !== false
  };
  if (pickedGame && /^[a-z0-9_]{1,20}$/.test(pickedGame)) metaData.pickedGame = pickedGame; // لعبة اتحددت من صفحة الألعاب
  await set(ref(rtdb, `rooms/${code}/meta`), metaData);
  
  // بنبعت البيانات دي مع الدخول عشان نمنع مشكلة ROOM_NOT_FOUND
  await joinRoom(code, profile, metaData); 
  return code;
}

export async function joinRoom(code, profile, knownMeta = null) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  const { ref, get, set, update } = await import(DB_URL);

  const user = auth.currentUser;
  if (!user) throw new Error('لسه بنجهز حسابك.. استنى ثانية وجرب تاني');
  const uid = user.uid;
  
  // لو مفيش بيانات جاهزة معانا (زي لما حد يدخل بكود)، بنجيبها من السيرفر
  let meta = knownMeta;
  if (!meta) {
    const metaSnap = await get(ref(rtdb, `rooms/${code}/meta`));
    if (!metaSnap.exists()) throw new Error('ROOM_NOT_FOUND');
    meta = metaSnap.val();
  }
  
  // المطرود مايقدرش يدخل الغرفة دي تاني
  const kickedSnap = await get(ref(rtdb, `rooms/${code}/kicked/${uid}`));
  if (kickedSnap.exists()) throw new Error('القائد طردك من الغرفة دي');
  
  const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
  const players = playersSnap.val() || {};
  
  const myRef = ref(rtdb, `rooms/${code}/players/${uid}`);

  // لاعب راجع (رفريش أو النت قطع): بياناته ونقطاته لسه موجودة، بنوصله بس تاني
  if (players[uid]) {
    await startWatching(code, uid, false);
    await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: null });
    return code;
  }
  
  if (Object.keys(players).length >= MAX_PLAYERS) throw new Error('ROOM_FULL');
  
  const newPlayer = {
    uid, name: profile.name, avatarId: profile.avatarId, color: profile.color, photo: profile.photo || null, ...(Number(profile.age) >= 3 ? { age: Number(profile.age) } : {}), ...(profile.gender === 'm' || profile.gender === 'f' ? { gender: profile.gender } : {}),
    joinedAt: Date.now(), score: 0
  };
  
  await set(myRef, newPlayer);

  // قواعد الأمان مش بتقدر تعدّ اللاعبين، فبنتأكد بعد الدخول: لو ترتيبي بعد الـ10 (اتنين دخلوا مع بعض) بخرج وأنا اللي اتأخرت
  try {
    const { remove } = await import(DB_URL);
    const afterSnap = await get(ref(rtdb, `rooms/${code}/players`));
    const sorted = Object.values(afterSnap.val() || {}).sort((a, b) =>
      ((a.joinedAt || 0) - (b.joinedAt || 0)) || String(a.uid).localeCompare(String(b.uid)));
    if (sorted.findIndex(p => p.uid === uid) >= MAX_PLAYERS) {
      try { await remove(myRef); } catch (e) {}
      throw new Error('ROOM_FULL');
    }
  } catch (e) {
    if (e.message === 'ROOM_FULL') throw e;
  }

  await startWatching(code, uid, true);
  await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: null });
  
  return code;
}

// الخروج بإرادة اللاعب: بنشيله من الغرفة خالص
export async function leaveRoom(code, uid) {
  if (!code || !uid) return;
  const { rtdb } = await initFirebase();
  const { ref, remove, get, update, onDisconnect } = await import(DB_URL);

  const myRef = ref(rtdb, `rooms/${code}/players/${uid}`);
  if (watchedKey === `${code}:${uid}`) {
    try { if (myConnRef) await onDisconnect(myConnRef).cancel(); } catch (e) {}
    stopWatching();
    myConnRef = null;
  }

  // لو أنا آخر بشري: نشيل الكمبيوتر الأول (قواعد الأمان بتسمح بده وإحنا لسه جوه الغرفة)
  let lastHuman = false;
  try {
    const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
    const all = playersSnap.val() || {};
    const otherHumans = Object.values(all).filter(pl => !pl.isBot && pl.uid !== uid);
    if (otherHumans.length === 0) {
      lastHuman = true;
      for (const pl of Object.values(all)) {
        if (pl.isBot) { try { await remove(ref(rtdb, `rooms/${code}/players/${pl.uid}`)); } catch (e) {} }
      }
    }
  } catch (e) {}

  try { await remove(myRef); } catch (e) {}

  // الغرفة بقت فاضية: نديها مهلة قبل ما تتمسح
  if (lastHuman) {
    try { await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: Date.now() }); } catch (e) {}
  }
}

export async function subscribeRoom(code, callback) {
  const { rtdb } = await initFirebase();
  const { ref, onValue } = await import(DB_URL);
  return onValue(ref(rtdb, `rooms/${code}`), (snap) => callback(snap.val() || null));
}

export async function subscribeToPublicRooms(callback) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  if (!auth.currentUser) return () => {};

  const { ref, onValue } = await import(DB_URL);

  let latest = {};      // آخر بيانات وصلتنا من السيرفر
  let lastJson = '';    // عشان منرسمش القايمة تاني لو مفيش تغيير
  let timer = null;
  let unsub = null;

  const teardown = () => {
    if (timer) { clearInterval(timer); timer = null; }
    if (unsub) { try { unsub(); } catch (e) {} unsub = null; }
  };

  // الفحص ده بيتعمل مع كل تحديث، وكمان كل 10 ثواني حتى لو مفيش تحديث (عشان الغرف الفاضية تتمسح لوحدها)
  const evaluate = () => {
    // لو خرجنا من الشاشة الرئيسية خلاص، نقفل المراقبة عشان منستهلكش نت وبطارية
    if (!document.getElementById('public-rooms-container')) { teardown(); return; }

    const data = latest || {};
    const now = Date.now();
    const publicRooms = [];
    const seenCodes = new Set();
    
    for (const [code, room] of Object.entries(data)) {
      seenCodes.add(code);
      const players = room.players ? Object.values(room.players) : [];
      // الغرفة فاضية لو مفيش فيها بشر متصلين (الكمبيوتر مش بيحسب)
      const onlineHumans = players.filter(pl => !pl.isBot && isOnline(pl));
      const isEmpty = onlineHumans.length === 0;
      const createdAt = room.meta?.createdAt || 0;

      if (isEmpty) {
        if (!emptySeen.has(code)) emptySeen.set(code, now);
        const firstSeen = emptySeen.get(code);
        const since = Math.min(firstSeen, room.meta?.lastEmptyAt || firstSeen);

        // لو فاضية بقالها 90 ثانية، بنمسحها
        if (now - since > EMPTY_ROOM_MS) {
          if (!deletionQueue.includes(code)) deletionQueue.push(code);
          continue;
        }
        publicRooms.push({
          code, hostName: room.meta?.hostName || 'لاعب', playerCount: 0, createdAt: createdAt, isEmpty: true, isPrivate: room.meta?.isPublic === false
        });
        continue;
      }

      emptySeen.delete(code);
      if (room.meta?.isPublic === false) continue; // الغرف الخاصة اللي فيها ناس مش بتظهر لحد، بالكود بس

      // الغرف اللي فيها لاعبين
      // الغرفة بتفضل ظاهرة حتى لو في لعبة شغالة (عشان حد يقدر يدخل)، طول ما فيها مكان
      if (room.meta && players.length < MAX_PLAYERS) {
        publicRooms.push({
          code, hostName: room.meta.hostName || 'لاعب', playerCount: players.filter(pl => isOnline(pl)).length, createdAt: createdAt, isEmpty: false,
          status: room.meta.status || 'lobby', inGame: room.meta.status === 'playing' || room.meta.status === 'countdown'
        });
      }
    }

    for (const c of Array.from(emptySeen.keys())) {
      if (!seenCodes.has(c)) emptySeen.delete(c);
    }

    publicRooms.sort((a, b) => b.createdAt - a.createdAt);
    
    processDeletionQueue(rtdb);

    // منرسمش القايمة تاني لو ماتغيرتش (عشان الزراير ماتتبدلش تحت إيدك)
    const json = JSON.stringify(publicRooms);
    if (json === lastJson) return;
    lastJson = json;
    callback(publicRooms);
  };

  unsub = onValue(ref(rtdb, 'rooms'), (snap) => {
    latest = snap.val() || {};
    evaluate();
  });
  timer = setInterval(evaluate, 10000);

  return teardown;
}

export async function transferLeadershipIfNeeded(code, currentHostUid) {
  const { rtdb } = await initFirebase();
  const { ref, get, update } = await import(DB_URL);

  const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
  if (!playersSnap.exists()) return null;
  
  const players = playersSnap.val();
  const host = players[currentHostUid];
  
  if (host && isOnline(host)) return currentHostUid;
  
  const candidates = Object.values(players)
    .filter(p => p.uid !== currentHostUid && !p.isBot && isOnline(p))
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    
  if (candidates.length === 0) return null;
  
  // قواعد الأمان: اللاعب ياخد القيادة لنفسه بس. فلو المرشح مش أنا، سيبه هو يعملها من جهازه
  const { auth } = await initFirebase();
  const myUid = auth.currentUser?.uid;
  if (candidates[0].uid !== myUid) return null;
  
  const newHostUid = candidates[0].uid;
  await update(ref(rtdb, `rooms/${code}/meta`), { 
    hostUid: newHostUid,
    hostName: candidates[0].name
  });
  return newHostUid;
}
