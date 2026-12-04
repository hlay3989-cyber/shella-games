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
