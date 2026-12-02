// إعدادات الذكاء الاصطناعي للكمبيوتر (Gemini من Google).
// المفتاح ما بيتكتبش في الكود أبداً (GitHub عام). بيتخزن في Realtime Database تحت config/geminiKey
// وبيتقرا مرة واحدة لما القائد يفتح الغرفة، فبيشتغل عند أي قائد من غير ما حد يعمل حاجة.
import { initFirebase } from '../firebase-config.js';

const DB_URL = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
let sharedKey = '';
let sharedKeys = [];
let loading = null;

// بيحمّل المفتاح المشترك (مرة واحدة). لو مفيش مفتاح أو حصل خطأ، الكمبيوتر بيستخدم الردود الجاهزة.
export function loadSharedKey() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const { rtdb } = await initFirebase();
      const { ref, get } = await import(DB_URL);
      const snap = await get(ref(rtdb, 'config/geminiKey'));
      const v = snap.val();
      if (typeof v === 'string' && v.length > 10) {
        // ممكن تحط أكتر من مفتاح في نفس الخانة، يتفصلوا بفاصلة (,)
        sharedKeys = v.split(/[\s,;]+/).map(x => x.trim()).filter(x => x.length > 10);
        sharedKey = sharedKeys[0] || '';
      }
    } catch (e) { /* مفيش مفتاح أو مفيش صلاحية: عادي */ }
    return sharedKey;
  })();
  return loading;
}

export function getGeminiKey() { return sharedKey; }
export function getGeminiKeys() { return sharedKeys; }

// اسم الموديل: لو Google غيّرته أو ظهر خطأ 404، غيّر الاسم هنا من قايمة الموديلات في aistudio.google.com
export const GEMINI_MODEL = 'gemini-3.8-flash';
