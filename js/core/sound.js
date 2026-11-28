// =============================================
// المؤثرات الصوتية بدون ملفات (WebAudio)
// =============================================

let ctx = null;
let isMuted = false;
try {
  isMuted = localStorage.getItem('shella_muted') === '1';
} catch (e) { console.warn('localStorage blocked'); }

function ensureCtx() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function beep(freq, duration, type = 'sine', volume = 0.1) {
  if (isMuted) return;
  const c = ensureCtx();
  if (!c) return;
  
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = volume;
  
  osc.connect(gain);
  gain.connect(c.destination);
  
  const now = c.currentTime;
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  
  osc.start(now);
  osc.stop(now + duration);
}

export const Sound = {
  click() { beep(600, 0.05, 'square', 0.05); },
  success() {
    beep(523, 0.1);
    setTimeout(() => beep(659, 0.1), 100);
    setTimeout(() => beep(784, 0.15), 200);
  },
  error() {
    beep(200, 0.15, 'sawtooth', 0.08);
    setTimeout(() => beep(150, 0.2, 'sawtooth', 0.08), 100);
  },
  notify() {
    beep(880, 0.1);
    setTimeout(() => beep(1100, 0.15), 120);
  },
  win() {
    [523, 659, 784, 1047].forEach((f, i) => {
      setTimeout(() => beep(f, 0.2), i * 120);
    });
  },
  countdown() { beep(440, 0.1, 'triangle', 0.06); },
  toggleMute() {
    isMuted = !isMuted;
    try { localStorage.setItem('shella_muted', isMuted ? '1' : '0'); } catch (e) {}
    return isMuted;
  },
  isMuted() { return isMuted; }
};

export function vibrate(ms = 20) {
  if ('vibrate' in navigator) {
    try { navigator.vibrate(ms); } catch (e) {}
  }
}
