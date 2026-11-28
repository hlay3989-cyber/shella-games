import { initFirebase } from '../firebase-config.js';
import { waitForAuth } from './session.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 7;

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
  const { rtdb } = await initFirebase();
  const { ref, set, get } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  
  const uid = profile.uid;
  if (!uid) throw new Error('مش مسجل دخول');
  
  let code = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateRoomCode();
    const metaRef = ref(rtdb, `rooms/${candidate}/meta`);
    const snap = await get(metaRef);
    if (!snap.exists()) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new Error('معرفناش نعمل كود، جرّب تاني');
  
  await set(ref(rtdb, `rooms/${code}/meta`), {
    code,
    hostUid: uid,
    hostName: profile.name, // ضفنا اسم القائد عشان يظهر في القايمة
    createdAt: Date.now(),
    status: 'lobby',
    votes: {}
  });
  
  await joinRoom(code, profile);
  return code;
}

export async function joinRoom(code, profile) {
  await waitForAuth();
  const { rtdb } = await initFirebase();
  const { ref, get, set, update, onDisconnect } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const uid = profile.uid;
  if (!uid) throw new Error('مش مسجل دخول');
  
  const metaSnap = await get(ref(rtdb, `rooms/${code}/meta`));
  if (!metaSnap.exists()) throw new Error('ROOM_NOT_FOUND');
  
  const playersRef = ref(rtdb, `rooms/${code}/players`);
  const playersSnap = await get(playersRef);
  const players = playersSnap.val() || {};
  
  const myRef = ref(rtdb, `rooms/${code}/players/${uid}`);

  if (players[uid]) {
    await update(myRef, { online: true, lastSeen: Date.now() });
    onDisconnect(myRef).update({ online: false, lastSeen: Date.now() });
    return code;
  }
  
  if (Object.keys(players).length >= MAX_PLAYERS) {
    throw new Error('ROOM_FULL');
  }
  
  const newPlayer = {
    uid,
    name: profile.name,
    avatarId: profile.avatarId,
    color: profile.color,
    photo: profile.photo || null,
    joinedAt: Date.now(),
    online: true,
    lastSeen: Date.now(),
    score: 0
  };
  
  await set(myRef, newPlayer);
  onDisconnect(myRef).update({ online: false, lastSeen: Date.now() });
  
  return code;
}

export async function leaveRoom(code, uid) {
  if (!code || !uid) return;
  const { rtdb } = await initFirebase();
  const { ref, remove, get, onDisconnect } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const myRef = ref(rtdb, `rooms/${code}/players/${uid}`);
  try { await onDisconnect(myRef).cancel(); } catch (e) {}
  try { await remove(myRef); } catch (e) {}
  
  try {
    const playersSnap = await get(ref(rtdb, `rooms/${code}/players`));
    if (!playersSnap.exists()) {
      await remove(ref(rtdb, `rooms/${code}/meta`));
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

// دالة جديدة: بتراقب الغرف الشغالة وترجع قايمة بيها
export async function subscribeToPublicRooms(callback) {
  await waitForAuth();
  const { rtdb } = await initFirebase();
  const { ref, onValue } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

  const roomsRef = ref(rtdb, 'rooms');
  return onValue(roomsRef, (snap) => {
    const data = snap.val() || {};
    const publicRooms = [];
    
    for (const [code, room] of Object.entries(data)) {
      // بنعرض بس الغرف اللي في اللوبي (مبدأتش لعب)
      if (room.meta && room.meta.status === 'lobby') {
        const players = room.players ? Object.values(room.players) : [];
        // بنعرض الغرف اللي فيها لاعبين
        if (players.length > 0 && players.length < MAX_PLAYERS) {
          publicRooms.push({
            code,
            hostName: room.meta.hostName || 'لاعب',
            playerCount: players.length,
            createdAt: room.meta.createdAt || 0
          });
        }
      }
    }
    
    // بنرتبهم من الأحدث للأقدم
    publicRooms.sort((a, b) => b.createdAt - a.createdAt);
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
