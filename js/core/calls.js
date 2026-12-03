// المكالمات الصوتية بين الأصدقاء (WebRTC من جهاز لجهاز، والصوت ما بيتسجّلش ولا بيتخزّن).
// Firestore بيستخدم بس عشان الجهازين يلاقوا بعض (إشارات الاتصال)، والمكالمة نفسها بتتمسح بعد ما تخلص.
import { initFirebase } from '../firebase-config.js';
import { getUid } from './session.js';
import { sendMessage } from './friends.js';

const FS = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
const fsm = () => import(FS);
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
export const RING_MS = 45000;

async function iceList() {
  let list = STUN;
  try { const { TURN } = await import('./voice-config.js'); if (TURN && Array.isArray(TURN.iceServers)) list = STUN.concat(TURN.iceServers); } catch (e) { /* STUN بس */ }
  return list;
}
export function micError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'PermissionDeniedError') return 'المايك متقفل للموقع. من إعدادات المتصفح اسمح بالميكروفون';
  if (n === 'NotFoundError') return 'مفيش ميكروفون شغال على جهازك';
  return 'المايك مش شغال';
}

// بيجهّز جلسة المكالمة (للمتصل role='caller' أو للمستقبل role='callee')
// cb: { state(name, info), } — الحالات: ringing | connecting | active | ended(reason)
export async function openCall({ role, callId, peerUid, fid, offer, cb }) {
  const me = getUid();
  const { db } = await initFirebase();
  const { doc, collection, addDoc, setDoc, updateDoc, deleteDoc, getDocs, onSnapshot } = await fsm();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  const pc = new RTCPeerConnection({ iceServers: await iceList() });
  stream.getTracks().forEach((t) => pc.addTrack(t, stream));
  const audio = new Audio(); audio.autoplay = true; audio.playsInline = true; audio.style.display = 'none'; document.body.appendChild(audio);
  pc.ontrack = (e) => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };

  let ref = callId ? doc(db, 'calls', callId) : null;
  let ended = false, answeredAt = 0, pending = [], hasRemote = false, ringTimer = null, unsubDoc = null, unsubIce = null;
  const emit = (s, info) => { try { cb.state(s, info || {}); } catch (e) { /* UI مش موجود */ } };

  async function finish(reason, byMe) {
    if (ended) return; ended = true;
    clearTimeout(ringTimer);
    try { unsubDoc && unsubDoc(); unsubIce && unsubIce(); } catch (e) { /* خلاص */ }
    try { pc.close(); } catch (e) { /* خلاص */ }
    stream.getTracks().forEach((t) => t.stop());
    try { audio.srcObject = null; audio.remove(); } catch (e) { /* خلاص */ }
    const secs = answeredAt ? Math.round((Date.now() - answeredAt) / 1000) : 0;
    emit('ended', { reason, secs, byMe });
    // المتصل بس هو اللي بيكتب سجل المكالمة في الشات وينضّف
    if (role === 'caller' && ref) {
      try {
        const txt = reason === 'ended' && secs > 0 ? `📞 مكالمة صوتية • ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : reason === 'declined' ? '📞 مكالمة مرفوضة' : '📞 مكالمة فائتة';
        await sendMessage(fid, txt);
      } catch (e) { /* السجل مش ضروري */ }
      setTimeout(async () => {
        try { const s = await getDocs(collection(ref, 'ice')); await Promise.all(s.docs.map((d) => deleteDoc(d.ref))); await deleteDoc(ref); } catch (e) { /* خلاص */ }
      }, 4000);
    }
  }

  pc.onicecandidate = (e) => { if (e.candidate && ref) addDoc(collection(ref, 'ice'), { from: me, c: JSON.stringify(e.candidate), at: Date.now() }).catch(() => {}); };
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (s === 'connected') { if (!answeredAt) answeredAt = Date.now(); emit('active', { since: answeredAt }); }
    else if (s === 'failed') { updateDoc(ref, { status: 'ended', endedBy: me, endedAt: Date.now() }).catch(() => {}); finish('failed', false); }
  };

  async function watch() {
    unsubIce = onSnapshot(collection(ref, 'ice'), (snap) => {
      snap.docChanges().forEach(async (ch) => {
        if (ch.type !== 'added') return; const d = ch.doc.data(); if (d.from === me) return;
        let c; try { c = JSON.parse(d.c); } catch (e) { return; }
        if (hasRemote) { try { await pc.addIceCandidate(c); } catch (e) { /* مرشح تالف */ } } else pending.push(c);
      });
    });
    unsubDoc = onSnapshot(ref, async (snap) => {
      if (!snap.exists()) { finish('ended', false); return; }
      const d = snap.data();
      if (role === 'caller' && d.answer && !hasRemote) {
        try { await pc.setRemoteDescription(d.answer); hasRemote = true; for (const c of pending.splice(0)) { try { await pc.addIceCandidate(c); } catch (e) { /* خلاص */ } } emit('connecting'); } catch (e) { /* خلاص */ }
      }
      if (d.status === 'declined') finish('declined', false);
      else if (d.status === 'missed') finish('missed', false);
      else if (d.status === 'ended') finish('ended', d.endedBy === me);
    });
  }

  const api = {
    id: () => ref && ref.id,
    mute(on) { stream.getAudioTracks().forEach((t) => { t.enabled = !on; }); },
    deaf(on) { audio.muted = !!on; },
    async hangup(reason) {
      if (ended) return;
      const st = reason || (!answeredAt && role === 'caller' ? 'missed' : !answeredAt && role === 'callee' ? 'declined' : 'ended');
      try { await updateDoc(ref, { status: st, endedBy: me, endedAt: Date.now() }); } catch (e) { /* هنقفل محلياً */ }
      finish(st, true);
    },
    async start() {   // المتصل: يعمل العرض ويرن
      await pc.setLocalDescription(await pc.createOffer());
      const users = [me, peerUid];
      const d = await addDoc(collection(db, 'calls'), { a: me, b: peerUid, users, fid, status: 'ringing', offer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp }, createdAt: Date.now() });
      ref = d; emit('ringing');
      await watch();
      ringTimer = setTimeout(() => { if (!answeredAt && !hasRemote) api.hangup('missed'); }, RING_MS);
    },
    async accept() {  // المستقبل: يرد
      await pc.setRemoteDescription(offer); hasRemote = true;
      const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
      await watch();
      await updateDoc(ref, { status: 'active', answer: { type: ans.type, sdp: ans.sdp }, answeredAt: Date.now() });
      emit('connecting');
    }
  };
  return api;
}

// المستقبل: يسمع على أي مكالمة جاية لي
export async function listenIncoming(onRing, onGone) {
  const me = getUid(); if (!me) return () => {};
  const { db } = await initFirebase();
  const { collection, query, where, onSnapshot } = await fsm();
  return onSnapshot(query(collection(db, 'calls'), where('users', 'array-contains', me)), (snap) => {
    snap.docChanges().forEach((ch) => {
      const d = ch.doc.data(), id = ch.doc.id;
      if (d.b !== me) return;
      if (ch.type === 'removed' || d.status !== 'ringing') { onGone(id, d); return; }
      if (Date.now() - (d.createdAt || 0) < RING_MS + 5000) onRing(id, d);
    });
  }, () => {});
}

// رفض مكالمة من غير ما نفتح المايك
export async function declineCall(callId) {
  const me = getUid();
  try { const { db } = await initFirebase(); const { doc, updateDoc } = await fsm(); await updateDoc(doc(db, 'calls', callId), { status: 'declined', endedBy: me, endedAt: Date.now() }); } catch (e) { /* خلاص */ }
}
