// إعدادات الذكاء الاصطناعي للكمبيوتر (Gemini من Google).
// المفتاح ما بيتكتبش هنا أبداً (عشان GitHub عام). بيتحفظ على جهازك بس:
// افتح الموقع مرة واحدة بالشكل ده:  https://اسمك.github.io/اسم-الريبو/?aikey=مفتاحك
// وهيتحفظ في المتصفح وبيتشال من الرابط تلقائياً. لو مفيش مفتاح، الكمبيوتر بيستخدم الردود الجاهزة.
const STORE = 'shella_gemini_key';

function captureFromUrl() {
  try {
    const u = new URL(location.href);
    const k = u.searchParams.get('aikey');
    if (k !== null) {
      if (k === 'off' || k === '') localStorage.removeItem(STORE);
      else localStorage.setItem(STORE, k.trim());
      u.searchParams.delete('aikey');
      history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    }
  } catch (e) { /* مش مشكلة */ }
}
captureFromUrl();

export function getGeminiKey() {
  captureFromUrl();
  try { return localStorage.getItem(STORE) || ''; } catch (e) { return ''; }
}

// اسم الموديل: لو Google غيّرته أو ظهر خطأ 404، غيّر الاسم هنا من قايمة الموديلات في aistudio.google.com
export const GEMINI_MODEL = 'gemini-2.5-flash';
