// أدوات التعامل مع أجهزة الصوت (بلوتوث / سماعة / مايك): نستخدمها في المكالمات وفي دردشة الغرفة الصوتية.
// حدود المتصفح (لازم نعرفها): المتصفح مش بيسمح بالتحكم الكامل في سماعة الأذن/السبيكر/البلوتوث زي تطبيقات الموبايل. اللي بنقدر نعمله:
//  - لما جهاز صوت يتوصّل أو يتفصل: نفتح المايك من جديد ونعيد ربط السماعة، فالمتصفح يختار الجهاز الجديد.
//  - لو المتصفح بيدعم setSinkId: بنعرض قايمة بأجهزة السماعة تختار منها.
export const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false };

export async function openMic(deviceId) {
  const c = { audio: { ...MIC.audio }, video: false };
  if (deviceId) c.audio.deviceId = { exact: deviceId };
  return navigator.mediaDevices.getUserMedia(c);
}

// قايمة السماعات (محتاجة إن المايك يكون اتفتح قبلها عشان الأسماء تظهر)
export async function listOutputs() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter(d => d.kind === 'audiooutput').map(d => ({ id: d.deviceId, label: d.label || 'سماعة' }));
  } catch (e) { return []; }
}
export const canPickOutput = () => { try { return typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype; } catch (e) { return false; } };

// إعادة ربط عناصر الصوت (بتخلّي المتصفح يختار السماعة الحالية) وتشغيلها تاني
export async function rebind(els, sinkId) {
  for (const a of els) {
    if (!a) continue;
    try { if (a.setSinkId) await a.setSinkId(sinkId || ''); } catch (e) { /* الجهاز مش متاح */ }
    try { await a.play(); } catch (e) { /* محتاج لمسة من المستخدم */ }
  }
}

// بيراقب تغيّر الأجهزة + رجوعك للصفحة + توقّف المايك، وينادي cb(reason) بعد تهدئة قصيرة
export function watchAudio(getTrack, cb) {
  let t = null;
  const fire = (why) => { clearTimeout(t); t = setTimeout(() => cb(why), 500); };
  const dev = () => fire('device');
  const vis = () => { if (document.visibilityState === 'visible') { const tr = getTrack(); if (!tr || tr.readyState !== 'live' || tr.muted) fire('back'); else fire('ping'); } };
  const show = () => fire('back');
  try { navigator.mediaDevices.addEventListener('devicechange', dev); } catch (e) { /* مش مدعوم */ }
  document.addEventListener('visibilitychange', vis); window.addEventListener('pageshow', show);
  return () => { clearTimeout(t); try { navigator.mediaDevices.removeEventListener('devicechange', dev); } catch (e) { /* خلاص */ } document.removeEventListener('visibilitychange', vis); window.removeEventListener('pageshow', show); };
}


// ===== التحكم في مسار الصوت عن طريق المايك (اتأكدنا بالتجربة على أندرويد كروم) =====
// المتصفح بيعرض مايكات اسمها Speakerphone / Headset earpiece / Bluetooth headset. فتح المايك على واحد منهم بيحوّل الصوت كله (المايك + السماعة) لنفس المسار.
export const classifyIn = (label) => { const l = String(label || '').toLowerCase(); if (/bluetooth/.test(l)) return 'bt'; if (/speaker/.test(l)) return 'spk'; if (/earpiece|receiver|handset/.test(l)) return 'ear'; return 'auto'; };
export async function listInputs() {
  try { const a = await navigator.mediaDevices.enumerateDevices(); return a.filter(d => d.kind === 'audioinput').map(d => ({ id: d.deviceId, label: d.label, kind: classifyIn(d.label) })); } catch (e) { return []; }
}
export const getPref = () => { try { return localStorage.getItem('route_pref') || ''; } catch (e) { return ''; } };
export const setPref = (k) => { try { if (k === 'spk' || k === 'ear') localStorage.setItem('route_pref', k); } catch (e) { /* خلاص */ } };
// state = { kind, hadBt }: لو بلوتوث ظهر → نروح له. لو اتفصل وكنا عليه → نرجع لآخر اختيار (الافتراضي المكبر الكبير)
export async function resolveRoute(state) {
  const ins = await listInputs(); const bt = ins.find(i => i.kind === 'bt');
  let kind = state.kind || '';
  if (bt && !state.hadBt) kind = 'bt';
  if (!bt && kind === 'bt') kind = '';
  if (!kind) kind = bt ? 'bt' : (getPref() || 'spk');
  const dev = ins.find(i => i.kind === kind);
  state.kind = kind; state.hadBt = !!bt;
  return { kind, id: dev ? dev.id : '', hasBt: !!bt };
}
// فتح المايك على المسار المناسب (state بيتحدّث لوحده)
export async function openMicRouted(state) {
  const r = await resolveRoute(state);
  try { return await openMic(r.id || undefined); } catch (e) { return openMic(); }
}
export const wait = (ms) => new Promise(r => setTimeout(r, ms));
