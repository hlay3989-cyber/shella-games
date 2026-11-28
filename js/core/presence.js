import { initFirebase } from '../firebase-config.js';
import { waitForAuth } from './session.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 7;

let deletionQueue = [];
let isDeleting = false;

// دالة بتمسح الغرف واحدة ورا التانية (عشان منعملش زحمة)
async function processDeletionQueue(rtdb) {
  if (isDeleting || deletionQueue.length === 0) return;
  isDeleting = true;
  const code = deletionQueue.shift();
  
  try {
    const { ref, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
    await remove(ref(rtdb, `rooms/${code}`));
    console.log(`تم مسح الغرفة: ${code}`);
  } catch (e) {
    console.warn('فشل مسح غرفة:', code, e);
  }
  
  isDeleting = false;
  // نستنى ثانيتين قبل مسح الغرفة اللي بعدها
  setTimeout(() => processDeletionQueue(rtdb), 2000);
}

export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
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
    const metaRef = ref(rtdb, `rooms/${candidate}/meta`);
    const snap = await get(metaRef);
    if (!snap.exists()) { code = candidate; break; }
  }
  if (!code) throw new Error('معرفناش نعمل كود، جرّب تاني');
  
  await set(ref(rtdb, `rooms/${code}/meta`), {
    code, hostUid: uid, hostName: profile.name, createdAt: Date.now(), status: 'lobby', votes: {}
  });
  
  await joinRoom(code, profile);
  return code;
}

export async function joinRoom(code, profile) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  const { ref, get, set, update, onDisconnect } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const user = auth.currentUser;
  if (!user) throw new Error('لسه بنجهز حسابك.. استنى ثانية وجرب تاني');
  const uid = user.uid;
  
  const metaSnap = await get(ref(rtdb, `rooms/${code}/meta`));
  if (!metaSnap.exists()) throw new Error('ROOM_NOT_FOUND');
  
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
  
  // بعد ما اللاعب يخرج، لو الغرفة فضيت بنسجل وقت الفراغ
  try {
    const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
    if (!playersSnap.exists()) {
      await update(ref(rtdb, `rooms/${code}/meta`), { lastEmptyAt: Date.now() });
    }
  } catch (e) {}
}

export async function subscribeRoom(code, callback) {
  const { rtdb } = await initFirebase();
  const { ref, onValue } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const roomRef = ref(rtdb, `rooms/${code}`);
  return onValue(roomRef, (snap) => {
    const data = snap.val();
    callback(data || null);
  });
}

export async function subscribeToPublicRooms(callback) {
  await waitForAuth();
  const { auth, rtdb } = await initFirebase();
  if (!auth.currentUser) return () => {};

  const { ref, onValue, remove } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const roomsRef = ref(rtdb, 'rooms');
  return onValue(roomsRef, (snap) => {
    const data = snap.val() || {};
    const publicRooms = [];
    
    for (const [code, room] of Object.entries(data)) {
      const players = room.players ? Object.values(room.players) : [];
      const isEmpty = players.length === 0;
      const lastEmptyAt = room.meta?.lastEmptyAt || 0;
      
      // لو الغرفة فاضية بقالها أكتر من 50 ثانية، بنحطها في طابور المسح التلقائي
      if (isEmpty && (Date.now() - lastEmptyAt > 50000)) {
        if (!deletionQueue.includes(code)) deletionQueue.push(code);
        continue; 
      }

      // لو الغرفة فاضية بس لسه مخلصتش 50 ثانية، بنعرضها بزرار حذف
      if (isEmpty) {
        publicRooms.push({
          code, hostName: room.meta?.hostName || 'لاعب', playerCount: 0, createdAt: room.meta?.createdAt || 0, isEmpty: true
        });
        continue;
      }

      // الغرف اللي فيها لاعبين
      if (room.meta && room.meta.status === 'lobby' && players.length < MAX_PLAYERS) {
        publicRooms.push({
          code, hostName: room.meta.hostName || 'لاعب', playerCount: players.length, createdAt: room.meta.createdAt || 0, isEmpty: false
        });
      }
    }
    publicRooms.sort((a, b) => b.createdAt - a.createdAt);
    
    // بنشغل طابور المسح التلقائي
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
