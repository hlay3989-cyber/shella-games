// المكالمات الصوتية بين الأصدقاء (WebRTC من جهاز لجهاز، والصوت ما بيتسجّلش ولا بيتخزّن).
// Firestore بيستخدم بس عشان الجهازين يلاقوا بعض (إشارات الاتصال)، والمكالمة نفسها بتتمسح بعد ما تخلص.
// - لو الصفحة اتعملها ريفرش: المكالمة بترجع لوحدها (resume) من غير ما تتفصل.
// - لو النت اتقطع أو اتغيّر: بنحاول نوصّل تاني لوحدنا (ICE restart) قبل ما نقفل.
// - لو بلوتوث/سماعة اتوصّلت أو اتفصلت: بنفتح المايك من جديد ونعيد ربط الصوت.
import { initFirebase } from '../firebase-config.js';
import { getUid } from './session.js';
import { sendMessage } from './friends.js';
import { openMic, rebind, listOutputs, canPickOutput, watchAudio, openMicRouted, setPref, wait } from './audiodev.js';

const FS = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
const fsm = () => import(FS);
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
export const RING_MS = 45000, GIVEUP_MS = 60000;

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
export { canPickOutput };

// role: 'caller' (بيطلب) | 'callee' (بيرد، ومعاه offer) | 'resume' (رجوع لمكالمة شغالة بعد ريفرش)
export async function openCall({ role, callId, peerUid, fid, offer, cb }) {
  const me = getUid();
  const { db } = await initFirebase();
  const { doc, collection, addDoc, updateDoc, deleteDoc, getDoc, getDocs, onSnapshot } = await fsm();
  const rt = { kind: '', hadBt: false };
  let stream = await openMicRouted(rt);
  const ice = await iceList();
  const audio = new Audio(); audio.autoplay = true; audio.playsInline = true; audio.style.display = 'none'; document.body.appendChild(audio);

  let ref = callId ? doc(db, 'calls', callId) : null;
  let pc = null, ended = false, answeredAt = 0, muted = false, deafened = false, sink = '';
  let myRev = -1, handledRev = -1, curGen = 0, remoteSet = false, queued = [], isCaller = role === 'caller';
  let ringTimer = null, unsubDoc = null, unsubIce = null, stopWatch = null, downTimer = null, downSince = 0, lastRestart = 0, connectedOnce = false, busy = false;
  const emit = (s, info) => { try { cb.state(s, info || {}); } catch (e) { /* مفيش شاشة */ } };
  const polite = () => me > peerUid;

  function closePc() { if (!pc) return; const p = pc; pc = null; p.ontrack = p.onicecandidate = p.onconnectionstatechange = null; try { p.close(); } catch (e) { /* خلاص */ } remoteSet = false; queued = []; }
  function newPc() {
    closePc();
    const p = pc = new RTCPeerConnection({ iceServers: ice });
    stream.getTracks().forEach((t) => p.addTrack(t, stream));
    p.ontrack = (e) => { audio.srcObject = e.streams[0] || new MediaStream([e.track]); audio.muted = deafened; audio.play().catch(() => { emit('needtap'); }); };
    p.onicecandidate = (e) => { if (e.candidate && ref) addDoc(collection(ref, 'ice'), { from: me, c: JSON.stringify(e.candidate), gen: curGen, at: Date.now() }).catch(() => {}); };
    p.onconnectionstatechange = () => {
      if (pc !== p) return;
      const s = p.connectionState;
      if (s === 'connected') {
        clearTimeout(downTimer); downSince = 0; connectedOnce = true;
        if (!answeredAt) answeredAt = Date.now();
        emit('active', { since: answeredAt });
      } else if (s === 'disconnected' || s === 'failed') {
        if (!downSince) downSince = Date.now();
        emit('reconnecting');
        clearTimeout(downTimer);
        downTimer = setTimeout(() => recover(), s === 'failed' ? 300 : 5000);
      }
    };
    return p;
  }
  // محاولة إعادة الاتصال (النت اتغيّر / اتقطع). الطرف الأصغر في المعرّف بيبدأ، والتاني بيستنى شوية
  async function recover() {
    if (ended || !pc) return;
    if (pc.connectionState === 'connected') { downSince = 0; return; }
    if (Date.now() - downSince > GIVEUP_MS) { api.hangup('ended'); return; }
    const delay = me < peerUid ? 0 : 6000;
    clearTimeout(downTimer);
    downTimer = setTimeout(async () => {
      if (ended || !pc || pc.connectionState === 'connected') return;
      if (Date.now() - lastRestart > 8000) { lastRestart = Date.now(); try { await sendOffer(false); } catch (e) { /* هنحاول تاني */ } }
      downTimer = setTimeout(recover, 9000);
    }, delay);
  }

  // بيعمل عرض جديد: fresh = صفحة/اتصال جديد خالص (بعد ريفرش)، غير كده إعادة محاولة على نفس الاتصال
  async function sendOffer(fresh) {
    const snap = await getDoc(ref); if (!snap.exists()) return;
    const d = snap.data(); const rev = Math.max(myRev, handledRev, (d.offer && d.offer.rev) || 0) + 1;
    if (fresh || !pc) newPc();
    myRev = rev; curGen = rev; remoteSet = false; queued = queued.filter((q) => q.gen >= rev);
    const o = await pc.createOffer({ iceRestart: !fresh && !!remoteSet });
    await pc.setLocalDescription(o);
    await updateDoc(ref, { offer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp, rev, by: me, fresh: !!fresh }, answer: null });
  }
  async function takeOffer(off) {
    handledRev = off.rev;
    if (pc && pc.signalingState === 'have-local-offer') { if (!polite() && !off.fresh) return; try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) { newPc(); } }
    if (off.fresh || !pc) newPc();
    curGen = off.rev;
    await pc.setRemoteDescription({ type: off.type, sdp: off.sdp }); remoteSet = true;
    for (const q of queued.splice(0)) { if (q.gen >= curGen) { try { await pc.addIceCandidate(q.c); } catch (e) { /* خلاص */ } } }
    const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
    const up = { answer: { type: ans.type, sdp: ans.sdp, rev: off.rev, by: me } };
    if (!answeredAt) { up.status = 'active'; up.answeredAt = Date.now(); answeredAt = up.answeredAt; }
    await updateDoc(ref, up);
    emit('connecting');
  }

  async function finish(reason, byMe) {
    if (ended) return; ended = true;
    clearTimeout(ringTimer); clearTimeout(downTimer);
    try { unsubDoc && unsubDoc(); unsubIce && unsubIce(); } catch (e) { /* خلاص */ }
    try { stopWatch && stopWatch(); } catch (e) { /* خلاص */ }
    window.removeEventListener('online', onNet);
    closePc(); stream.getTracks().forEach((t) => t.stop());
    try { audio.srcObject = null; audio.remove(); } catch (e) { /* خلاص */ }
    try { sessionStorage.removeItem('shella_call'); } catch (e) { /* خلاص */ }
    const secs = answeredAt ? Math.round((Date.now() - answeredAt) / 1000) : 0;
    emit('ended', { reason, secs, byMe });
    if (isCaller && ref) {   // اللي بدأ المكالمة هو اللي بيكتب سجلها في الشات وينضّف
      try {
        const txt = reason === 'ended' && secs > 0 ? `📞 مكالمة صوتية • ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : reason === 'declined' ? '📞 مكالمة مرفوضة' : '📞 مكالمة فائتة';
        await sendMessage(fid, txt);
      } catch (e) { /* السجل مش ضروري */ }
      setTimeout(async () => { try { const s = await getDocs(collection(ref, 'ice')); await Promise.all(s.docs.map((d) => deleteDoc(d.ref))); await deleteDoc(ref); } catch (e) { /* خلاص */ } }, 4000);
    }
  }

  async function watch() {
    unsubIce = onSnapshot(collection(ref, 'ice'), (snap) => {
      snap.docChanges().forEach(async (ch) => {
        if (ch.type !== 'added') return; const d = ch.doc.data(); if (d.from === me) return;
        let c; try { c = JSON.parse(d.c); } catch (e) { return; }
        const gen = Number(d.gen) || 0; if (gen < curGen) return;
        if (pc && remoteSet && gen === curGen) { try { await pc.addIceCandidate(c); } catch (e) { /* مرشح تالف */ } } else queued.push({ gen, c });
      });
    });
    unsubDoc = onSnapshot(ref, async (snap) => {
      if (!snap.exists()) { finish('ended', false); return; }
      const d = snap.data();
      if (d.answeredAt && !answeredAt) answeredAt = d.answeredAt;
      if (d.status === 'declined') { finish('declined', false); return; }
      if (d.status === 'missed') { finish('missed', false); return; }
      if (d.status === 'ended') { finish('ended', d.endedBy === me); return; }
      if (busy) return; busy = true;
      try {
        if (d.offer && d.offer.by !== me && d.offer.rev > handledRev) await takeOffer(d.offer);
        else if (d.answer && d.answer.by !== me && d.answer.rev === myRev && pc && pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription({ type: d.answer.type, sdp: d.answer.sdp }); remoteSet = true;
          for (const q of queued.splice(0)) { if (q.gen >= curGen) { try { await pc.addIceCandidate(q.c); } catch (e) { /* خلاص */ } } }
          emit('connecting');
        }
      } catch (e) { /* هنحاول تاني */ } finally { busy = false; }
    });
  }

  // بلوتوث/سماعة اتغيّرت أو رجعت للصفحة: نفتح المايك من جديد ونبدّل المسار، ونعيد ربط الصوت
  let lastRef = 0;
  async function refresh(why) {
    if (ended) return;
    if ((why === 'device' || why === 'back') && Date.now() - lastRef < 2500) return;   // نتجاهل أحداث الأجهزة اللي بسبب إعادة فتحنا للمايك
    const tr = stream.getAudioTracks()[0];
    if (why === 'device' || why === 'back' || why === 'manual' || why === 'route' || !tr || tr.readyState !== 'live' || tr.muted) {
      // "ريفرش خفيف": نقفل المايك والسماعة بالكامل ونستنى شوية ونفتحهم من جديد، عشان أندرويد يختار المسار من الأول (زي الريفرش)
      const held = audio.srcObject;
      stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* خلاص */ } });
      try { audio.pause(); audio.srcObject = null; } catch (e) { /* خلاص */ }
      await wait(450);
      try {
        const ns = await openMicRouted(rt); ns.getAudioTracks().forEach((t) => { t.enabled = !muted; });
        if (pc) pc.getSenders().forEach((s) => { if (s.track && s.track.kind === 'audio') { try { s.replaceTrack(ns.getAudioTracks()[0]); } catch (e) { /* خلاص */ } } });
        stream = ns;
      } catch (e) { /* نكمّل */ }
      try { if (held) audio.srcObject = held; } catch (e) { /* خلاص */ }
    }
    await rebind([audio], sink); lastRef = Date.now();
    if (pc && (pc.connectionState === 'disconnected' || pc.connectionState === 'failed')) recover();
  }
  const onNet = () => { if (!ended && pc && pc.connectionState !== 'connected') { downSince = downSince || Date.now(); recover(); } };

  const api = {
    id: () => ref && ref.id,
    mute(on) { muted = !!on; stream.getAudioTracks().forEach((t) => { t.enabled = !muted; }); },
    deaf(on) { deafened = !!on; audio.muted = deafened; },
    refresh: () => refresh('manual'),
    kind: () => rt.kind,
    async setKind(k) { rt.kind = k; setPref(k); await refresh('route'); },
    tap() { audio.play().catch(() => {}); },
    async outputs() { return listOutputs(); },
    async setOutput(id) { sink = id; await rebind([audio], sink); },
    async hangup(reason) {
      if (ended) return;
      const st = reason || (!answeredAt && isCaller ? 'missed' : !answeredAt ? 'declined' : 'ended');
      try { await updateDoc(ref, { status: st, endedBy: me, endedAt: Date.now() }); } catch (e) { /* هنقفل محلياً */ }
      finish(st, true);
    },
    async start() {   // المتصل: يعمل العرض ويرن
      newPc(); curGen = 0; myRev = 0;
      await pc.setLocalDescription(await pc.createOffer());
      const d = await addDoc(collection(db, 'calls'), { a: me, b: peerUid, users: [me, peerUid], fid, status: 'ringing', offer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp, rev: 0, by: me, fresh: true }, createdAt: Date.now() });
      ref = d; emit('ringing');
      try { sessionStorage.setItem('shella_call', JSON.stringify({ id: d.id, peer: peerUid, fid })); } catch (e) { /* خلاص */ }
      await watch();
      ringTimer = setTimeout(() => { if (!answeredAt) api.hangup('missed'); }, RING_MS);
      begin();
    },
    async accept() {  // المستقبل: يرد
      await watch(); begin();
      try { sessionStorage.setItem('shella_call', JSON.stringify({ id: callId, peer: peerUid, fid })); } catch (e) { /* خلاص */ }
      await takeOffer(offer);
    },
    async resume() {  // بعد ريفرش: نرجع لنفس المكالمة بعرض جديد
      const snap = await getDoc(ref);
      if (!snap.exists() || snap.data().status !== 'active') { finish('ended', false); return false; }
      const d = snap.data(); isCaller = d.a === me; answeredAt = d.answeredAt || Date.now();
      await watch(); begin(); emit('connecting');
      await sendOffer(true);
      ringTimer = setTimeout(() => { if (!connectedOnce) api.hangup('ended'); }, 45000);
      return true;
    }
  };
  function begin() {
    stopWatch = watchAudio(() => stream.getAudioTracks()[0], refresh);
    window.addEventListener('online', onNet);
  }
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

// بعد ريفرش: لو فيه مكالمة شغالة (اتسجّلت في الجلسة) نرجّعها
export async function findActiveCall() {
  let j = null; try { j = JSON.parse(sessionStorage.getItem('shella_call') || 'null'); } catch (e) { /* مفيش */ }
  if (!j || !j.id) return null;
  try {
    const { db } = await initFirebase(); const { doc, getDoc } = await fsm();
    const s = await getDoc(doc(db, 'calls', j.id));
    if (s.exists() && s.data().status === 'active') return { id: j.id, peer: j.peer, fid: j.fid };
  } catch (e) { /* خلاص */ }
  try { sessionStorage.removeItem('shella_call'); } catch (e) { /* خلاص */ }
  return null;
}
