// الدردشة الصوتية 🎙️ (WebRTC من لاعب للتاني مباشرة، من غير سيرفر مدفوع). Firebase بيستخدم بس عشان اللاعبين يلاقوا بعض (signaling).
// - مايك (كتم/فتح)، سماعة (كتم كل الناس)، وكتم أي لاعب لوحده من القايمة.
// - مؤشر مين بيتكلم. الصوت ما بيتسجّلش ولا بيتخزّن.
// تنبيه: بنستخدم STUN مجاني بس (من غير TURN). على نفس الواي فاي بيشتغل دايماً، وعلى داتا الموبايل ممكن بعض الشبكات تمنع الاتصال.
import { initFirebase } from '../firebase-config.js';
import { getToolsRow } from './toolsbar.js';
import { openMic, rebind, listOutputs, canPickOutput, watchAudio, openMicRouted, setPref, wait } from './audiodev.js';
import { openRoute } from './audioroute.js';

const DB = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
export const ICE = { iceServers: STUN };
// بيجيب بيانات TURN (خادم وسيط) من Metered لو اتظبط في voice-config.js. لو فشل بنكمّل بـ STUN بس.
let turnCache = null;
async function loadIce() {
  if (turnCache && Date.now() - turnCache.t < 3600e3) return turnCache.list;
  let list = STUN;
  try {
    const { TURN } = await import('./voice-config.js');
    if (TURN && Array.isArray(TURN.iceServers) && TURN.iceServers.length) list = STUN.concat(TURN.iceServers);
    else if (TURN && TURN.app && TURN.key) {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 5000);
      const r = await fetch(`https://${TURN.app}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(TURN.key)}`, { signal: ctl.signal }); clearTimeout(to);
      const j = r.ok ? await r.json() : null;
      if (Array.isArray(j) && j.length) list = STUN.concat(j);
    }
  } catch (e) {}
  turnCache = { t: Date.now(), list };
  return list;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function startVoice(code, { getUid, getPlayers, getHostUid, toast, ui = true }) {
  const me = getUid();
  let iceList = STUN, m = null, rtdb = null, joined = false, micOn = true, deaf = false, onlyHost = false, local = null, dead = false;
  let voiceSet = {}, vctl = {}, vself = {}, peers = {}, mutedPeers = {}, speaking = {}, actx = null, unsubs = [], meter = null, rosterTimer = null;
  let els = {}, avs = {}, menu = null, avUi = null;
  let rt = { kind: '', hadBt: false }, sinkId = '', stopWatch = null, outs = [], refreshing = false;
  let lastRe = 0, reTimer = null, wasConn = null, netOff = null, selfTimer = null;
  const hostUid = () => (getHostUid ? getHostUid() : null), amHost = () => hostUid() === me;
  // مين صوته بيوصل لمين (الإعدادات الشخصية + تحكم القائد)
  const audible = (x, y) => {
    if (!voiceSet[x] || !voiceSet[y] || x === y) return false;
    const cx = vctl[x] || {}, cy = vctl[y] || {}, sx = vself[x] || {}, sy = vself[y] || {};
    if (cx.mic || sx.mic === false) return false;                       // مايك x مكتوم (منه أو من القائد)
    if (cy.deaf || sy.deaf) return false;                                // سماعة y مقفولة
    if (cy.block && cy.block[x]) return false;                           // القائد فاصل x عن y
    if (sx.only && y !== hostUid()) return false;                        // x صوته للقائد بس
    return true;
  };
  const say = (t) => { try { if (toast) toast(t, 'error'); } catch (e) {} };
  const info = (t) => { try { if (toast) toast(t, 'info'); } catch (e) {} };
  const flagKey = `vcj:${code}`;
  const refOf = (p) => m.ref(rtdb, `rooms/${code}/${p}`);
  const nodeFor = (peer) => (me < peer ? `rtc/${peer}/${me}` : `rtc/${me}/${peer}`);   // rtc/{الأكبر}/{الأصغر}، الأصغر هو اللي بيبدأ
  const nameOf = (u) => ((getPlayers() || {})[u] || {}).name || 'لاعب';

  // ---------- الاتصال ----------
  function closePeer(u, wipe) {
    const p = peers[u]; if (!p) return; delete peers[u];
    try { p.unsub && p.unsub(); } catch (e) {}
    try { p.pc && p.pc.close(); } catch (e) {}
    try { p.audio && (p.audio.srcObject = null, p.audio.remove()); } catch (e) {}
    try { p.src && p.src.disconnect(); } catch (e) {}
    delete speaking[u];
    if (wipe) { try { m.set(refOf(nodeFor(u)), null); } catch (e) {} }
  }
  function makePc(u, p) {
    const pc = new RTCPeerConnection({ iceServers: iceList }); p.pc = pc; p.cq = []; p.added = {}; p.sent = false;
    p.sender = null; local.getTracks().forEach(t => { const sn = pc.addTrack(t, local); if (t.kind === 'audio') p.sender = sn; });
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!p.audio) { p.audio = document.createElement('audio'); p.audio.autoplay = true; p.audio.setAttribute('playsinline', ''); p.audio.style.display = 'none'; document.body.appendChild(p.audio); }
      p.audio.srcObject = stream; p.audio.muted = deaf || !!mutedPeers[u] || !audible(u, me); p.audio.play().catch(() => {});
      try { if (actx) { p.src = actx.createMediaStreamSource(stream); p.an = actx.createAnalyser(); p.an.fftSize = 512; p.src.connect(p.an); } } catch (e) {}
      paint();
    };
    setTimeout(applyAudio, 0);
    pc.onicecandidate = (e) => { if (!e.candidate) return; const j = JSON.stringify(e.candidate); if (p.sent) pushCand(u, p, j); else p.cq.push(j); };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed') { say(`الصوت مع ${nameOf(u)} فصل`); if (p.init) retry(u); }
      // الشبكة اتغيرت (واي فاي ← موبايل): الاتصال بيبقى disconnected. لو فضل كده نعيد الاتصال لوحدنا
      if (st === 'disconnected') {
        setTimeout(() => { if (!dead && joined && peers[u] === p && pc.connectionState !== 'connected') { if (p.init) retry(u); } }, 5000);
        setTimeout(() => { if (!dead && joined && peers[u] === p && pc.connectionState !== 'connected') reannounce(); }, 20000);
      }
      paint();
    };
    return pc;
  }
  function pushCand(u, p, j) { try { m.set(m.push(refOf(`${nodeFor(u)}/${p.init ? 'c1' : 'c2'}`)), j); } catch (e) {} }
  function flush(u, p) { p.sent = true; p.cq.splice(0).forEach(j => pushCand(u, p, j)); }
  function retry(u) { const tok = voiceSet[u]; closePeer(u, true); setTimeout(() => { if (!dead && joined && voiceSet[u] === tok) connect(u); }, 800); }

  async function connect(u) {
    if (peers[u] || !joined) return;
    const init = me < u, p = peers[u] = { init, token: voiceSet[u], sid: null };
    const node = refOf(nodeFor(u));
    if (init) {
      const pc = makePc(u, p); p.sid = Date.now() + '' + Math.floor(Math.random() * 1e6);
      try {
        const off = await pc.createOffer(); await pc.setLocalDescription(off);
        await m.set(node, { offer: JSON.stringify({ sid: p.sid, sdp: pc.localDescription.sdp, type: 'offer' }) });
        flush(u, p);
      } catch (e) { closePeer(u, true); return; }
    }
    p.unsub = m.onValue(node, async (snap) => {
      const v = snap.val() || {}; if (!peers[u] || peers[u] !== p) return;
      try {
        if (init) {
          if (v.answer && !p.pc.remoteDescription) { const a = JSON.parse(v.answer); if (a.sid === p.sid) { await p.pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }); } }
          if (p.pc.remoteDescription) await addCands(p, v.c2);
        } else {
          if (v.offer) {
            const o = JSON.parse(v.offer);
            if (o.sid !== p.sid) {   // عرض جديد (أول مرة أو إعادة اتصال)
              p.sid = o.sid; try { p.pc && p.pc.close(); } catch (e) {}
              const pc = makePc(u, p); await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
              const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
              await m.set(refOf(`${nodeFor(u)}/answer`), JSON.stringify({ sid: o.sid, sdp: pc.localDescription.sdp, type: 'answer' }));
              flush(u, p);
            }
            if (p.pc && p.pc.remoteDescription) await addCands(p, v.c1);
          }
        }
      } catch (e) {}
    });
  }
  async function addCands(p, obj) {
    if (!obj) return;
    for (const [id, j] of Object.entries(obj)) { if (p.added[id]) continue; p.added[id] = 1; try { await p.pc.addIceCandidate(JSON.parse(j)); } catch (e) {} }
  }
  function reconcile() {
    if (!joined) return;
    Object.keys(voiceSet).forEach(u => { if (u === me) return; const p = peers[u]; if (p && p.token !== voiceSet[u]) closePeer(u, false); if (!peers[u]) connect(u); });
    Object.keys(peers).forEach(u => { if (!voiceSet[u]) closePeer(u, false); });
    paint();
  }

  // لما النت يتغير أو يرجع: بنخرج من الصوت وندخل تاني تلقائياً (زي ما بتعمل بإيدك) ونحافظ على كتم المايك والسماعة
  let busyRe = false, holdMic = false, keptMic = null;
  async function reannounce() {
    if (!joined || dead || !m || busyRe) return;
    const t = Date.now(); if (t - lastRe < 4000) return; lastRe = t;
    busyRe = true;
    const keep = { micOn, deaf, onlyHost };
    try {
      holdMic = true;
      await Promise.race([leave(), new Promise(r => setTimeout(r, 4000))]);
      holdMic = false;   // لو النت لسه مش راجع ما نعلقش
      if (dead) return;
      await join();
      if (joined) {
        micOn = keep.micOn; deaf = keep.deaf; onlyHost = keep.onlyHost;
        try { local && local.getAudioTracks().forEach(tr => { tr.enabled = micOn; }); } catch (e) {}
        publish(); applyAudio(); paint();
      }
    } catch (e) {} finally { busyRe = false; holdMic = false; }
  }
  // لما الشبكة تتغير: نجبر Firebase يفتح اتصال جديد فوراً (بدل ما يستنى القديم الميت يتأخر) وبعدين نجدد الصوت
  const netBack = () => {
    clearTimeout(reTimer);
    try { if (m && m.goOffline && rtdb) { m.goOffline(rtdb); m.goOnline(rtdb); } } catch (e) {}
    reTimer = setTimeout(reannounce, 2500);
  };

  // ---------- دخول / خروج ----------
  async function join() {
    if (joined || dead) return;
    if (!window.RTCPeerConnection || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('المتصفح ده مش بيدعم الصوت'); return; }
    if (keptMic && keptMic.getAudioTracks().some(t => t.readyState === 'live')) { local = keptMic; keptMic = null; }   // إعادة الدخول التلقائية: بنكمل بنفس المايك من غير ما نطلب إذن تاني
    else {
      keptMic = null;
      try { local = await openMicRouted(rt); }
      catch (e) { say('مقدرتش أفتح المايك — اسمح للمتصفح باستخدامه'); return; }
    }
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); const s = actx.createMediaStreamSource(local); peers.__me = {}; els.localAn = actx.createAnalyser(); els.localAn.fftSize = 512; s.connect(els.localAn); } catch (e) {}
    delete peers.__me;
    iceList = await loadIce();
    joined = true; micOn = true; deaf = false; onlyHost = false; local.getAudioTracks().forEach(t => { t.enabled = true; });
    try { sessionStorage.setItem(flagKey, '1'); } catch (e) {}
    try { stopWatch && stopWatch(); } catch (e) {}
    stopWatch = watchAudio(() => (local ? local.getAudioTracks()[0] : null), refreshAudio);
    listOutputs().then((o) => { outs = o; }).catch(() => {});
    try {
      const mine = refOf(`voice/${me}`); await m.set(mine, Date.now()); m.onDisconnect(mine).remove(); m.onDisconnect(refOf(`vself/${me}`)).remove();
    } catch (e) { say('معرفتش أدخل الصوت'); leave(); return; }
    meter = setInterval(measure, 200);
    publish(); reconcile(); paint();
  }
  async function leave() {
    if (!joined && !local) return; joined = false;
    try { stopWatch && stopWatch(); } catch (e) {} stopWatch = null;
    clearInterval(meter); meter = null;
    Object.keys(peers).forEach(u => closePeer(u, true));
    if (holdMic) keptMic = local; else { try { local && local.getTracks().forEach(t => t.stop()); } catch (e) {} }
    local = null;
    try { actx && actx.close(); } catch (e) {} actx = null; els.localAn = null;
    try { await m.set(refOf(`voice/${me}`), null); await m.set(refOf(`vself/${me}`), null); } catch (e) {}
    speaking = {}; paint();
  }
  // الاتصال بسماعة بلوتوث أو فصلها، أو الرجوع للصفحة بعد ما كنت خارجها: بنفتح المايك من جديد ونعيد ربط السماعة
  let lastRef = 0;
  async function refreshAudio(why) {
    if (!joined || dead || refreshing || !local) return;
    if ((why === 'device' || why === 'back') && Date.now() - lastRef < 2500) return;   // نتجاهل أحداث الأجهزة اللي بسبب إعادة فتحنا للمايك
    refreshing = true;
    try {
      const old = local, tr = old.getAudioTracks()[0];
      if (why === 'device' || why === 'back' || why === 'manual' || why === 'route' || !tr || tr.readyState !== 'live' || tr.muted) {
        // "ريفرش خفيف": نقفل المايك والسماعة بالكامل الأول ونستنى شوية، وبعدين نفتحهم من جديد (زي ما الريفرش بيعمل). كده أندرويد بيختار المسار من الأول.
        const held = Object.values(peers).filter(p => p.audio).map(p => [p.audio, p.audio.srcObject]);
        old.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
        held.forEach(([a]) => { try { a.pause(); a.srcObject = null; } catch (e) {} });
        await wait(450);
        try {
          const ns = await openMicRouted(rt); ns.getAudioTracks().forEach((t) => { t.enabled = micOn; });
          local = ns;
          try { if (actx && els.localAn) { actx.createMediaStreamSource(local).connect(els.localAn); } } catch (e) {}
          applyAudio();
        } catch (e) { /* المايك ما رجعش: هيحاول تاني مع الضغطة الجاية */ }
        held.forEach(([a, st]) => { try { if (st) a.srcObject = st; } catch (e) {} });
      }
      try { actx && actx.state === 'suspended' && actx.resume(); } catch (e) {}
      await rebind(Object.values(peers).map(p => p.audio), sinkId);
      listOutputs().then((o) => { outs = o; }).catch(() => {});
      if (why === 'manual') info('اتحدّث الصوت 🔄');
      if (why === 'device') paint();
    } finally { refreshing = false; lastRef = Date.now(); }
  }
  const userLeave = () => { try { sessionStorage.removeItem(flagKey); } catch (e) {} return leave(); };
  function measure() {
    const lvl = (an) => { if (!an) return 0; const b = new Uint8Array(an.fftSize); an.getByteTimeDomainData(b); let s = 0; for (let i = 0; i < b.length; i++) { const d = (b[i] - 128) / 128; s += d * d; } return Math.sqrt(s / b.length); };
    const sp = {}; if (micOn && !(vctl[me] || {}).mic && lvl(els.localAn) > 0.04) sp[me] = 1;
    Object.keys(peers).forEach(u => { const p = peers[u]; if (p.an && lvl(p.an) > 0.03) sp[u] = 1; });
    const a = Object.keys(sp).sort().join(), b = Object.keys(speaking).sort().join(); speaking = sp; if (a !== b) paint();
  }
  function publish() { try { m.set(refOf(`vself/${me}`), joined ? { mic: micOn, deaf: deaf, only: onlyHost } : null); } catch (e) {} }
  function applyAudio() {
    Object.keys(peers).forEach(u => {
      const p = peers[u];
      if (p.audio) p.audio.muted = deaf || !!mutedPeers[u] || !audible(u, me);
      if (p.sender && local) { try { p.sender.replaceTrack(micOn && audible(me, u) ? local.getAudioTracks()[0] : null); } catch (e) {} }
    });
  }
  function setMic(on) { micOn = !!on; publish(); applyAudio(); paint(); }
  function setDeaf(on) { deaf = !!on; publish(); applyAudio(); paint(); }
  function setOnlyHost(on) { onlyHost = !!on; publish(); applyAudio(); paint(); }
  function mutePeer(u, on) { mutedPeers[u] = !!on; applyAudio(); paint(); }
  // تحكم القائد (بيتكتب في vctl وكل الأجهزة بتطبّقه)
  function ctl(u, patch) {
    if (!amHost() || !m) return; const cur = JSON.parse(JSON.stringify(vctl[u] || {})); Object.assign(cur, patch);
    if (cur.block) { Object.keys(cur.block).forEach(k => { if (!cur.block[k]) delete cur.block[k]; }); if (!Object.keys(cur.block).length) delete cur.block; }
    if (!cur.mic) delete cur.mic; if (!cur.deaf) delete cur.deaf;
    vctl[u] = cur; applyAudio(); paint();                        // فوري عندي
    try { m.set(refOf(`vctl/${u}`), Object.keys(cur).length ? cur : null); } catch (e) {}
  }
  function ctlAll(patch) { Object.keys(roster()).forEach(u => { if (u !== me) ctl(u, patch); }); }

  // ---------- الشاشة ----------
  // صف دواير اللاعبين تحت الهيدر جنب زرار الإيقاف. كل دايرة: حلقة موجات لما يتكلم، علامة 🔇 لما يكتم، وضغطة عليها بتفتح قايمة إعداداته بأنيميشن.
  const roster = () => {
    const r = {}; const ps = getPlayers() || {};
    Object.entries(ps).forEach(([k, pl]) => { if (pl && !pl.isBot && pl.online !== false) r[pl.uid || k] = Object.assign({}, pl, { uid: pl.uid || k }); });
    Object.keys(voiceSet).forEach(u => { if (!r[u] && ps[u]) r[u] = Object.assign({}, ps[u], { uid: u }); });
    return r;
  };
  function css() {
    if (document.getElementById('voice-css')) return;
    const s = document.createElement('style'); s.id = 'voice-css';
    s.textContent = [
      '#voice-bar{display:flex;align-items:center;gap:8px;flex:1;min-width:0;overflow-x:auto;overflow-y:visible;padding:8px 6px;scrollbar-width:none;direction:ltr}#voice-bar::-webkit-scrollbar{display:none}',
      '.vc-pill{flex:none;height:38px;padding:0 14px;border-radius:19px;border:1px solid #4ade80;background:#16a34a;color:#fff;font-size:14px;cursor:pointer;display:flex;align-items:center;gap:6px;transition:transform .18s cubic-bezier(.34,1.56,.64,1),opacity .25s}.vc-pill:active{transform:scale(.9)}',
      '.vc-av{position:relative;flex:none;width:38px;height:38px;border-radius:50%;border:2px solid #475569;padding:0;background:#1e2340;color:#fff;cursor:pointer;transition:border-color .3s,opacity .3s,transform .18s cubic-bezier(.34,1.56,.64,1);animation:vcIn .4s cubic-bezier(.34,1.56,.64,1) both}.vc-av:active{transform:scale(.88)}',
      '.vc-av.on{border-color:#4ade80}.vc-av.off{opacity:.45}.vc-av .ai{position:absolute;inset:0;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700}.vc-av .ai>*{width:100%!important;height:100%!important;min-width:0!important;font-size:18px}',
      '.vc-av .rp{position:absolute;inset:-2px;border-radius:50%;border:2px solid #4ade80;opacity:0;pointer-events:none}.vc-av.talk .rp{animation:vcRip 1.2s ease-out infinite}.vc-av.talk .rp.b{animation-delay:.4s}.vc-av.talk .rp.c{animation-delay:.8s}',
      '@keyframes vcRip{0%{transform:scale(1);opacity:.85}100%{transform:scale(1.9);opacity:0}}',
      '.vc-av .mb{position:absolute;right:-5px;bottom:-5px;width:18px;height:18px;border-radius:50%;background:#dc2626;border:2px solid #0f1220;font-size:10px;display:flex;align-items:center;justify-content:center;transform:scale(0);transition:transform .3s cubic-bezier(.34,1.56,.64,1)}.vc-av.mute .mb{transform:scale(1)}',
      '.vc-av.mpulse{animation:vcMute .55s ease-out}@keyframes vcMute{0%{box-shadow:0 0 0 14px rgba(220,38,38,.6)}100%{box-shadow:0 0 0 0 rgba(220,38,38,0)}}',
      '.vc-av.out{animation:vcOut .25s ease-in both}@keyframes vcOut{to{opacity:0;transform:scale(.3)}}@keyframes vcIn{from{opacity:0;transform:scale(.3)}to{opacity:1;transform:none}}',
      '.vc-q{flex:none;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(30,35,60,.92);color:#fff;font-size:16px;cursor:pointer;margin-left:auto;transition:background .28s,transform .18s cubic-bezier(.34,1.56,.64,1)}.vc-q:active{transform:scale(.88)}.vc-q.off{background:#b91c1c;border-color:#f87171}.vc-q .vi{display:inline-block}.vc-q.pop .vi{animation:vcPop .38s cubic-bezier(.34,1.56,.64,1)}.vc-d{font-size:22px;line-height:1;font-weight:900;padding:0 0 6px;margin-left:auto}.vc-d+.vc-q{margin-left:6px}@keyframes vcPop{0%{transform:scale(.4) rotate(-25deg)}100%{transform:none}}',
      '#vc-menu{position:fixed;z-index:9800;width:262px;background:#12162a;color:#fff;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:10px;box-shadow:0 12px 40px rgba(0,0,0,.55);direction:rtl;max-height:70vh;overflow:auto;animation:vcMenu .28s cubic-bezier(.34,1.56,.64,1) both}#vc-menu.bye{animation:vcMenuOut .2s ease-in both}',
      '@keyframes vcMenu{from{opacity:0;transform:scale(.15)}to{opacity:1;transform:none}}@keyframes vcMenuOut{to{opacity:0;transform:scale(.15)}}',
      '.vm-h{display:flex;align-items:center;gap:8px;padding:2px 4px 8px;font-weight:700;border-bottom:1px solid rgba(255,255,255,.1);margin-bottom:6px}.vm-h .bk{margin-right:auto;background:none;border:0;color:#fff;font-size:18px;cursor:pointer}',
      '.vm-r{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 6px;border-radius:10px;cursor:pointer;font-size:14px;transition:background .15s}.vm-r:active{background:rgba(255,255,255,.08)}.vm-r.arrow{color:#fde047}',
      '.vm-t{flex:none;width:40px;height:22px;border-radius:11px;background:#475569;position:relative;transition:background .25s}.vm-t::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .28s cubic-bezier(.34,1.56,.64,1)}.vm-t.on{background:#16a34a}.vm-t.on::after{transform:translateX(18px)}.vm-t.bad.on{background:#dc2626}',
      '.vm-s{font-size:12px;opacity:.65;padding:6px 6px 2px}.vm-view{animation:vcSlide .25s ease both}@keyframes vcSlide{from{opacity:0;transform:translateX(-18px)}to{opacity:1;transform:none}}'
    ].join('');
    document.head.appendChild(s);
  }
  const mkAvatar = (pl) => {
    const d = document.createElement('div'); d.className = 'ai';
    try { if (avUi) { d.innerHTML = avUi(pl, 'avatar-sm'); return d; } } catch (e) {}
    d.textContent = String((pl && pl.name) || '?').trim().slice(0, 1); return d;
  };
  function build() {
    css(); if (els.wrap && els.wrap.isConnected) return;
    els.wrap = document.createElement('div'); els.wrap.id = 'voice-bar';
    els.join = document.createElement('button'); els.join.className = 'vc-pill'; els.join.innerHTML = '<span>🎧</span><span class="jt">انضم للصوت</span>'; els.join.onclick = join;
    els.q = document.createElement('button'); els.q.className = 'vc-q'; els.q.innerHTML = '<span class="vi">🎤</span>'; els.q.style.display = 'none'; els.q.onclick = () => setMic(!micOn);
    els.dots = document.createElement('button'); els.dots.className = 'vc-q vc-d'; els.dots.textContent = '⋯'; els.dots.style.display = 'none'; els.dots.setAttribute('aria-label', 'الصوت والسماعة');
    els.dots.onclick = (e) => { e.stopPropagation(); openRoute({ getKind: () => rt.kind, setKind: async (k) => { rt.kind = k; setPref(k); await refreshAudio('route'); }, onRefresh: () => refreshAudio('manual') }); };
    els.wrap.append(els.join, els.dots, els.q); getToolsRow().appendChild(els.wrap); avs = {};
  }
  function paint() {
    if (!ui || dead) return; build();
    const r = roster(), ids = Object.keys(r);
    ids.sort((a, b) => (a === me ? -1 : b === me ? 1 : 0));
    // ظهور / اختفاء الدواير
    ids.forEach(u => {
      let a = avs[u];
      if (!a) {
        a = avs[u] = document.createElement('button'); a.className = 'vc-av'; a.dataset.u = u;
        a.append(mkAvatar(r[u]), Object.assign(document.createElement('span'), { className: 'rp' }), Object.assign(document.createElement('span'), { className: 'rp b' }), Object.assign(document.createElement('span'), { className: 'rp c' }), Object.assign(document.createElement('span'), { className: 'mb', textContent: '🔇' }));
        a.onclick = (e) => { e.stopPropagation(); openMenu(u, a); };
        els.wrap.insertBefore(a, els.q);
      }
      const inV = !!voiceSet[u], isMute = inV && (((vself[u] || {}).mic === false) || (vctl[u] || {}).mic);
      a.classList.toggle('on', inV); a.classList.toggle('off', !inV);
      a.classList.toggle('talk', !!speaking[u] && inV && !isMute);
      if (isMute && !a.classList.contains('mute')) { a.classList.remove('mpulse'); void a.offsetWidth; a.classList.add('mpulse'); }
      a.classList.toggle('mute', !!isMute);
    });
    Object.keys(avs).forEach(u => { if (!r[u]) { const a = avs[u]; delete avs[u]; a.classList.add('out'); setTimeout(() => a.remove(), 260); } });
    let prev = els.join; ids.forEach(u => { const a = avs[u]; if (a.previousElementSibling !== prev) els.wrap.insertBefore(a, prev.nextSibling); prev = a; });
    els.join.style.display = joined ? 'none' : 'flex'; els.join.querySelector('.jt').textContent = `انضم للصوت${Object.keys(voiceSet).length ? ` (${Object.keys(voiceSet).length})` : ''}`;
    els.q.style.display = joined ? 'block' : 'none'; els.dots.style.display = joined ? 'block' : 'none'; els.q.classList.toggle('off', !micOn || !!(vctl[me] || {}).mic);
    const ic = els.q.querySelector('.vi'), want = (!micOn || (vctl[me] || {}).mic) ? '🔇' : '🎤'; if (ic.textContent !== want) { ic.textContent = want; els.q.classList.remove('pop'); void els.q.offsetWidth; els.q.classList.add('pop'); }
    if (menu && menu.sync) menu.sync();
  }

  // ---------- قايمة الإعدادات ----------
  function closeMenu() {
    if (!menu) return; const el = menu.el; menu = null; document.removeEventListener('pointerdown', outside, true);
    el.classList.add('bye'); setTimeout(() => el.remove(), 210);
  }
  function outside(e) { if (menu && !menu.el.contains(e.target)) closeMenu(); }
  const toggleRow = (label, get, set, bad) => {
    const r = document.createElement('div'); r.className = 'vm-r'; r.innerHTML = `<span></span><span class="vm-t${bad ? ' bad' : ''}"></span>`;
    const upd = () => { r.firstChild.textContent = typeof label === 'function' ? label() : label; r.lastChild.classList.toggle('on', !!get()); };
    r.onclick = () => { set(!get()); upd(); }; upd(); return { el: r, upd };
  };
  const arrowRow = (label, fn) => { const r = document.createElement('div'); r.className = 'vm-r arrow'; r.innerHTML = `<span>${label}</span><span>◂</span>`; r.onclick = fn; return r; };
  function openMenu(u, anchor) {
    if (menu && menu.u === u) { closeMenu(); return; }
    if (menu) { menu.el.remove(); menu = null; document.removeEventListener('pointerdown', outside, true); }
    const el = document.createElement('div'); el.id = 'vc-menu';
    const rc = anchor.getBoundingClientRect(), cx = rc.left + rc.width / 2, left = Math.max(8, Math.min(window.innerWidth - 270, cx - 131));
    el.style.left = left + 'px'; el.style.top = (rc.bottom + 10) + 'px'; el.style.transformOrigin = `${cx - left}px 0px`;
    document.body.appendChild(el);
    menu = { u, el, upds: [], view: 'main', sync() { this.upds.forEach(f => f()); } };
    document.addEventListener('pointerdown', outside, true);
    showView('main');
  }
  function showView(v) {
    const u = menu.u, el = menu.el, isMe = u === me, nm = ((getPlayers() || {})[u] || {}).name || 'لاعب';
    el.innerHTML = ''; menu.upds = []; menu.view = v;
    const box = document.createElement('div'); box.className = 'vm-view'; el.appendChild(box);
    const add = (x) => { if (x.upd) { box.appendChild(x.el); menu.upds.push(x.upd); } else box.appendChild(x); };
    const head = (t, back) => { const h = document.createElement('div'); h.className = 'vm-h'; h.innerHTML = `<span>${esc(t)}</span>${back ? '<button class="bk">▸</button>' : ''}`; if (back) h.querySelector('.bk').onclick = () => showView('main'); box.appendChild(h); };
    const note = (t) => { const d = document.createElement('div'); d.className = 'vm-s'; d.textContent = t; box.appendChild(d); };
    if (v === 'main') {
      head(isMe ? `${nm} (إنت)` : nm);
      if (isMe) {
        if (!joined) { add(arrowRow('🎧 انضم للصوت', () => { closeMenu(); join(); })); }
        else {
          add(toggleRow('🎤 مايكي شغال', () => micOn && !(vctl[me] || {}).mic, (v2) => setMic(v2)));
          add(toggleRow('🔊 أسمع الناس', () => !deaf, (v2) => setDeaf(!v2)));
          if (!amHost()) add(toggleRow('👑 صوتي للقائد بس', () => onlyHost, (v2) => setOnlyHost(v2)));
          if ((vctl[me] || {}).mic || (vctl[me] || {}).deaf) note('👑 القائد قيّد صوتك');
          add(arrowRow('🔄 تحديث الصوت (بلوتوث / سماعة)', () => { closeMenu(); refreshAudio('manual'); }));
          if (canPickOutput() && outs.length > 1) add(arrowRow('🔈 اختار السماعة', () => showView('out')));
          add(arrowRow('🚪 اخرج من الصوت', () => { closeMenu(); userLeave(); }));
        }
        if (amHost()) add(arrowRow('👑 تحكم في الكل', () => showView('all')));
      } else {
        if (!joined) note('انضم للصوت الأول عشان تتحكم في صوته');
        else if (!voiceSet[u]) note('مش في الصوت دلوقتي');
        else add(toggleRow(() => `🔊 أسمع ${nm}`, () => !mutedPeers[u], (v2) => mutePeer(u, !v2)));
        const c = vctl[u] || {}; if (c.mic || c.deaf || (c.block && Object.keys(c.block).length)) note('👑 القائد مقيّد صوته');
        if (amHost()) add(arrowRow(`👑 تحكم في ${nm}`, () => showView('ctl')));
      }
    } else if (v === 'ctl') {
      head(`👑 تحكم في ${nm}`, true);
      add(toggleRow(() => `🔇 اكتم مايك ${nm} عن الكل`, () => (vctl[u] || {}).mic, (v2) => ctl(u, { mic: v2 }), true));
      add(toggleRow(() => `🔈 اقفل سماعة ${nm}`, () => (vctl[u] || {}).deaf, (v2) => ctl(u, { deaf: v2 }), true));
      note(`${nm} ما يسمعش:`);
      Object.values(roster()).filter(p => p.uid !== u).forEach(p => add(toggleRow(p.name || 'لاعب', () => ((vctl[u] || {}).block || {})[p.uid], (v2) => ctl(u, { block: { ...((vctl[u] || {}).block || {}), [p.uid]: v2 } }), true)));
    } else if (v === 'out') {
      head('🔈 السماعة', true);
      outs.forEach((o) => add(toggleRow(o.label, () => (sinkId || 'default') === o.id || (!sinkId && o.id === 'default'), () => { sinkId = o.id; rebind(Object.values(peers).map(p => p.audio), sinkId); setTimeout(() => showView('out'), 0); })));
    } else if (v === 'all') {
      head('👑 تحكم في الكل', true);
      const btn = (t, fn) => { const r = document.createElement('div'); r.className = 'vm-r'; r.textContent = t; r.onclick = () => { fn(); r.style.background = 'rgba(74,222,128,.25)'; setTimeout(() => { r.style.background = ''; }, 350); }; box.appendChild(r); };
      btn('🔇 اكتم مايك الكل', () => ctlAll({ mic: true })); btn('🎤 فك كتم الكل', () => ctlAll({ mic: false }));
      btn('🔈 اقفل سماعة الكل', () => ctlAll({ deaf: true })); btn('🔊 افتح سماعة الكل', () => ctlAll({ deaf: false }));
      btn('♻️ رجّع كل حاجة زي الأول', () => { Object.keys(roster()).forEach(x => { if (x !== me) { vctl[x] = {}; try { m.set(refOf(`vctl/${x}`), null); } catch (e) {} } }); applyAudio(); paint(); });
    }
    menu.sync();
  }

  (async () => {
    try {
      const f = await initFirebase(); rtdb = f.rtdb; m = await import(DB); if (dead) return;
      try { const u = await import('./ui.js'); if (u.renderAvatar) avUi = u.renderAvatar; } catch (e) {}
      unsubs.push(m.onValue(refOf('voice'), (snap) => { voiceSet = snap.val() || {}; if (!joined) paint(); else reconcile(); }));
      unsubs.push(m.onValue(refOf('vctl'), (snap) => { vctl = snap.val() || {}; applyAudio(); paint(); }));
      unsubs.push(m.onValue(refOf('vself'), (snap) => { vself = snap.val() || {}; applyAudio(); paint(); }));
      // حارس: لو إحنا داخلين الصوت بس حضورنا اتمسح من السيرفر (بسبب قطع الشبكة)، نرجّعه تلقائياً
      selfTimer = setInterval(() => { if (joined && !dead && wasConn === true && !voiceSet[me]) reannounce(); }, 3000);
      // رجوع اتصال Firebase بعد قطع (تغيير الشبكة) = نعيد الصوت لوحدنا
      unsubs.push(m.onValue(m.ref(rtdb, '.info/connected'), (s2) => { const c = s2.val() === true; if (c && wasConn === false) netBack(); wasConn = c; }));
      window.addEventListener('online', netBack);
      try { if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', netBack); } catch (e) {}
      netOff = () => { window.removeEventListener('online', netBack); try { navigator.connection && navigator.connection.removeEventListener('change', netBack); } catch (e) {} };
      try { if (sessionStorage.getItem(flagKey)) setTimeout(() => { if (!joined && !dead) join(); }, 900); } catch (e) {}
      let sig = ''; rosterTimer = setInterval(() => { const n = Object.keys(roster()).sort().join(); if (n !== sig) { sig = n; paint(); } }, 1000);
    } catch (e) {}
  })();
  paint();

  return {
    join, leave, setMic, setDeaf, setOnlyHost, mutePeer, ctl, ctlAll,
    state: () => ({ joined, micOn, deaf, peers: Object.fromEntries(Object.entries(peers).map(([u, p]) => [u, p.pc ? p.pc.connectionState : 'new'])), speaking, audible: (x, y) => audible(x, y) }),
    async dispose() { dead = true; try { sessionStorage.removeItem(flagKey); } catch (e) {} clearTimeout(reTimer); clearInterval(selfTimer); try { netOff && netOff(); } catch (e) {} unsubs.forEach(f => { try { f(); } catch (e) {} }); clearInterval(rosterTimer); closeMenu(); await leave(); if (els.wrap) els.wrap.remove(); els = {}; avs = {}; }
  };
}
