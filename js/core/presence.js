import { initFirebase } from '../firebase-config.js';
import { waitForAuth } from './session.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 10;

let deletionQueue = [];
let isDeleting = false;

async function processDeletionQueue(rtdb) {
  if (isDeleting || deletionQueue.length === 0) return;
  isDeleting = true;
  const code = deletionQueue.shift();
  
  try {
    const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await remove(ref(rtdb, `rooms/${code}`));
  } catch (e) {}
  
  isDeleting = false;
  setTimeout(() => processDeletionQueue(rtdb), 2000); // كل ثانيتين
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

export async function createRoom(profile) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  const { ref, set, get } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  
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
    code, hostUid: uid, hostName: profile.name, createdAt: Date.now(), lastEmptyAt: Date.now(), status: 'lobby', votes: {} 
  };
  await set(ref(rtdb, `rooms/${code}/meta`), metaData);
  
  // بنبعت البيانات دي مع الدخول عشان نمنع مشكلة ROOM_NOT_FOUND
  await joinRoom(code, profile, metaData); 
  return code;
}

export async function joinRoom(code, profile, knownMeta = null) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  const { ref, get, set, update, onDisconnect } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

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

  if (players[uid]) {
    await update(myRef, { online: true, lastSeen: Date.now() });
    onDisconnect(myRef).remove(); 
    await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: null });
    return code;
  }
  
  if (Object.keys(players).length >= MAX_PLAYERS) throw new Error('ROOM_FULL');
  
  const newPlayer = {
    uid, name: profile.name, avatarId: profile.avatarId, color: profile.color, photo: profile.photo || null,
    joinedAt: Date.now(), online: true, lastSeen: Date.now(), score: 0
  };
  
  await set(myRef, newPlayer);
  onDisconnect(myRef).remove(); 
  await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: null });
  
  return code;
}

export async function leaveRoom(code, uid) {
  if (!code || !uid) return;
  const { rtdb } = await initFirebase();
  const { ref, remove, get, update, onDisconnect } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const myRef = ref(rtdb, `rooms/${code}/players/${uid}`);
  try { await onDisconnect(myRef).cancel(); } catch (e) {}
  try { await remove(myRef); } catch (e) {}
  
  try {
    const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
    const left = playersSnap.val() || {};
    const humansLeft = Object.values(left).filter(pl => !pl.isBot).length;
    // الكمبيوتر مش بيحسب لاعب حقيقي: لو مفيش بشر خلاص، نشيل الكمبيوتر وندي الغرفة مهلة قبل ما تتمسح
    if (humansLeft === 0) {
      if (playersSnap.exists()) await remove(ref(rtdb, `rooms/${code}/players`));
      await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: Date.now() });
    }
  } catch (e) {}
}

export async function subscribeRoom(code, callback) {
  const { rtdb } = await initFirebase();
  const { ref, onValue } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  return onValue(ref(rtdb, `rooms/${code}`), (snap) => callback(snap.val() || null));
}

export async function subscribeToPublicRooms(callback) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  if (!auth.currentUser) return () => {};

  const { ref, onValue } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  return onValue(ref(rtdb, 'rooms'), (snap) => {
    const data = snap.val() || {};
    const publicRooms = [];
    
    for (const [code, room] of Object.entries(data)) {
      const players = room.players ? Object.values(room.players) : [];
      // الغرفة فاضية لو مفيش فيها بشر (الكمبيوتر مش بيحسب)
      const isEmpty = players.filter(pl => !pl.isBot).length === 0;
      const createdAt = room.meta?.createdAt || 0;
      const lastEmptyAt = room.meta?.lastEmptyAt || createdAt;
      
      const timeSinceEmpty = Date.now() - lastEmptyAt;

      // لو فاضية بقالها 50 ثانية، بنمسحها
      if (isEmpty && timeSinceEmpty > 50000) {
        if (!deletionQueue.includes(code)) deletionQueue.push(code);
        continue; 
      }

      // لو فاضية بس لسه مخلصتش 50 ثانية
      if (isEmpty) {
        publicRooms.push({
          code, hostName: room.meta?.hostName || 'لاعب', playerCount: 0, createdAt: createdAt, isEmpty: true
        });
        continue;
      }

      // الغرف اللي فيها لاعبين
      if (room.meta && room.meta.status === 'lobby' && players.length < MAX_PLAYERS) {
        publicRooms.push({
          code, hostName: room.meta.hostName || 'لاعب', playerCount: players.length, createdAt: createdAt, isEmpty: false
        });
      }
    }
    publicRooms.sort((a, b) => b.createdAt - a.createdAt);
    
    processDeletionQueue(rtdb);
    callback(publicRooms);
  });
}

export async function transferLeadershipIfNeeded(code, currentHostUid) {
  const { rtdb } = await initFirebase();
  const { ref, get, update } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
  if (!playersSnap.exists()) return null;
  
  const players = playersSnap.val();
  const host = players[currentHostUid];
  
  if (host && host.online) return currentHostUid;
  
  const candidates = Object.values(players)
    .filter(p => p.uid !== currentHostUid && p.online && !p.isBot)
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    
  if (candidates.length === 0) return null;
  
  const newHostUid = candidates[0].uid;
  await update(ref(rtdb, `rooms/${code}/meta`), { 
    hostUid: newHostUid,
    hostName: candidates[0].name
  });
  return newHostUid;
         }
