// نقاط الحساب الدايم: بنحوّل النقاط اللي كسبتها في الغرفة لحسابك، مرة واحدة بس لكل لعبة.
// كل لاعب جهازه هو اللي بيزوّد نقاطه هو بس، ومحدش بيقدر يكتب في نقاط حد.
import { addLifetimePoints } from './session.js';
import { showToast } from './ui.js';

const MAX_PER_BANK = 5000;     // حد أمان للكتابة الواحدة
let inFlight = false;          // عشان محدش يبعت مرتين في نفس اللحظة
let retryAfter = 0;            // لو الحفظ فشل، نستنى شوية قبل ما نحاول تاني

function bankKey(code, uid) { return `shella_banked_${code}_${uid}`; }

function epochKey(code, uid) { return `shella_epoch_${code}_${uid}`; }

function readEpoch(code, uid) {
  try {
    const v = localStorage.getItem(epochKey(code, uid));
    if (v === null) return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  } catch (e) { return null; }
}

function writeEpoch(code, uid, n) {
  try { localStorage.setItem(epochKey(code, uid), String(n)); } catch (e) {}
}

function readBanked(code, uid) {
  try {
    const v = localStorage.getItem(bankKey(code, uid));
    if (v === null) return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  } catch (e) { return null; }
}

function writeBanked(code, uid, n) {
  try { localStorage.setItem(bankKey(code, uid), String(n)); } catch (e) {}
}

// players: لاعبين الغرفة (من بيانات الغرفة). opts.onlyInit: نسجل نقطة البداية بس من غير ما نضيف حاجة.
export async function bankRoomPoints(code, uid, players, opts = {}) {
  try {
    if (!code || !uid || !players || !players[uid]) return;
    const myScore = Number(players[uid].score) || 0;
    const banked = readBanked(code, uid);

    // لو القائد صفّر النقاط أو رجّعها (ريستارت/تراجع)، رقم الدورة بيتغير، فنبدأ العد من النقاط الحالية
    // من غير ما نزوّد حسابك حاجة (عشان النقاط مترجعش تتحسب مرتين)
    const ep = Number(opts.epoch) || 0;
    const storedEp = readEpoch(code, uid);
    if (storedEp === null) writeEpoch(code, uid, ep);
    else if (storedEp !== ep) { writeEpoch(code, uid, ep); writeBanked(code, uid, myScore); return; }

    // أول مرة نشوف الغرفة دي على الجهاز ده: نسجل نقطة البداية
    if (banked === null) { writeBanked(code, uid, myScore); return; }
    if (opts.onlyInit) return;

    // لو نقاطي في الغرفة أقل من اللي اتحسب (دخلت الغرفة تاني بعد خروج)، نبدأ من الأول
    if (myScore < banked) { writeBanked(code, uid, myScore); return; }

    let delta = myScore - banked;
    if (delta <= 0) return;
    if (inFlight) return;
    if (!opts.force && Date.now() < retryAfter) return;

    // لاعب بشري واحد بس (لوحده أو مع كمبيوتر): النقاط بنص القيمة
    const humans = Object.values(players).filter(p => !p.isBot).length;
    const mode = humans === 1 ? 'solo' : 'group'; // فردي ولا جماعي
    if (mode === 'solo') delta = Math.floor(delta / 2);
    delta = Math.min(delta, MAX_PER_BANK);

    // بنسجل إننا حسبنا قبل الكتابة، عشان مفيش حساب مزدوج
    writeBanked(code, uid, myScore);
    if (delta <= 0) return;

    inFlight = true;
    try {
      await addLifetimePoints(delta, `${code}_${uid}_${Date.now()}`, mode);
      showToast(`+${delta} نقطة ${mode === 'solo' ? 'فردي' : 'جماعي'} اتضافت لحسابك`, 'success');
    } catch (e) {
      console.warn('فشل حفظ النقاط الدايمة:', e);
      writeBanked(code, uid, banked); // نرجّع النقطة القديمة عشان نحاول تاني
      retryAfter = Date.now() + 15000;
      showToast('معرفناش نحفظ نقاطك في حسابك، هنحاول تاني', 'error');
    } finally {
      inFlight = false;
    }
  } catch (e) { console.warn('bankRoomPoints:', e); }
}
