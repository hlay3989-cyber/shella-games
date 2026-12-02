// محرك الكمبيوتر: كل الحسابات على جهاز القائد بس.
// كل كمبيوتر ليه شخصية ومستوى ثابتين، بيفكر قبل ما يرد (تأخير واقعي)، وبيغلط غلطات بشرية،
// وبيكتب في الدردشة بأسلوبه ويرد على كلام اللاعبين.

import { resolveBot } from './personalities.js';
import { characterFor, characterPrompt } from './characters.js';
import { getPhrase, getReply } from './phrases.js';
import { isProfane } from './chatbrain.js';

// إعدادات الذكاء الاصطناعي بتتحمّل بشكل اختياري: لو الملف ناقص أو فيه مشكلة، الموقع يشتغل عادي بالردود الجاهزة
let aiCfg = null;
async function cfg() {
  if (aiCfg) return aiCfg;
  try { aiCfg = await import('./ai-config.js?v=39'); }
  catch (e) { aiCfg = {}; }
  return aiCfg;
}
import { initFirebase } from '../firebase-config.js';

const DB_URL = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
const botTimers = new Map();   // عشان نفس الحركة ما تتنفذش مرتين
const lastSpoke = new Map();   // آخر مرة كل كمبيوتر اتكلم فيها

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rnd(arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- التفكير والدقة ----------

// وقت التفكير: حسب المستوى والشخصية وطول السؤال، وأحياناً بيتأخر زي البني آدم
function thinkDelay(bot, textLen = 0) {
  const { personality, level } = resolveBot(bot);
  const [a, b] = level.delay;
  let d = a + Math.random() * (b - a);
  d *= personality.speed;
  d += Math.min(textLen, 120) * 20;                         // وقت القراءة
  if (Math.random() < 0.15) d += 1500 + Math.random() * 2000; // لحظة تردد
  return Math.round(Math.min(d, 16000));
}

// احتمال الإجابة الصح (مفيش حد بيوصل 100% حتى العبقري)
function accuracyOf(bot) {
  const { personality, level } = resolveBot(bot);
  return clamp(level.acc + personality.accMod, 0.2, 0.95);
}

// الأرقام اللي الناس بتخمنها غالباً مدوّرة
function niceRound(v) {
  const step = v < 50 ? 1 : v < 200 ? 5 : v < 1000 ? 10 : v < 10000 ? 50 : 100;
  return Math.max(1, Math.round(v / step) * step);
}

// ---------- الدردشة ----------


const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// مؤشر "بيكتب..." (بيظهر عند اللاعبين في الشات) ورسالة "اتقرأت"
async function setTyping(roomCode, uid, on) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, set, remove } = await import(DB_URL);
    const r = ref(rtdb, `rooms/${roomCode}/typing/${uid}`);
    if (on) await set(r, Date.now()); else await remove(r);
  } catch (e) {}
}
async function markRead(roomCode, uid, key) {
  try {
    const { rtdb } = await initFirebase();
    const { ref, set } = await import(DB_URL);
    await set(ref(rtdb, `rooms/${roomCode}/reads/${uid}`), key);
  } catch (e) {}
}

// الكمبيوتر بيكتب زي البني آدم: بيبان إنه بيكتب، وبعدين الرسالة تظهر. الجمل الطويلة أحياناً بتتقسم لرسالتين.
export async function sendBotChatHuman(roomCode, bot, text, alive = () => true) {
  if (!text) return;
  let parts = [String(text)];
  const m = parts[0].match(/^(.{18,}?[.،,!؟?])\s+(.{8,})$/);
  if (m && parts[0].length > 40 && Math.random() < 0.25) parts = [m[1], m[2]];
  for (let i = 0; i < parts.length; i++) {
    if (!alive()) return;
    const typeMs = clamp(parts[i].length * (55 + rnd(40)) + rnd(600), 900, 7000);
    let waited = 0;
    await setTyping(roomCode, bot.uid, true);
    while (waited < typeMs) {
      const step = Math.min(3500, typeMs - waited);
      await sleep(step); waited += step;
      if (!alive()) { setTyping(roomCode, bot.uid, false); return; }
      if (waited < typeMs) setTyping(roomCode, bot.uid, true); // تجديد المؤشر
    }
    await setTyping(roomCode, bot.uid, false);
    await sendBotChat(roomCode, bot, parts[i], true);
    if (i < parts.length - 1) await sleep(500 + rnd(900));
  }
}

export async function sendBotChat(roomCode, bot, text, force = false) {
  if (!text) return;
  const now = Date.now();
  if (!force && now - (lastSpoke.get(bot.uid) || 0) < 2500) return; // مفيش رغي ورا بعض
  lastSpoke.set(bot.uid, now);
  try {
    const { rtdb } = await initFirebase();
    const { ref, push } = await import(DB_URL);
    await push(ref(rtdb, `rooms/${roomCode}/chat`), {
      uid: bot.uid,
      name: bot.name,
      text: String(text).slice(0, 200),
      avatarId: bot.avatarId || 0,
      color: bot.color || '#555',
      timestamp: Date.now()
    });
  } catch (e) { /* مش مشكلة لو الرسالة ماوصلتش */ }
}

// كمبيوتر بيقول جملة حسب الموقف
export function botSay(roomCode, bot, situation) {
  const { personalityId } = resolveBot(bot);
  return sendBotChatHuman(roomCode, bot, getPhrase(situation, personalityId, bot.uid));
}

// واحد أو أكتر من الكمبيوتر يتفاعل مع موقف (بعد تأخير عشوائي) - الألعاب هتستخدمه
export function botsReact(roomCode, players, situation, max = 1) {
  const bots = shuffle(Object.values(players || {}).filter(p => p.isBot));
  let said = 0;
  for (const bot of bots) {
    if (said >= max) break;
    const { personality } = resolveBot(bot);
    if (Math.random() > personality.chat) continue;
    said++;
    setTimeout(() => botSay(roomCode, bot, situation), 600 + Math.random() * 3000);
  }
}

function maybeSay(roomCode, bot, situation, chance) {
  if (Math.random() > chance) return;
  setTimeout(() => botSay(roomCode, bot, situation), 500 + Math.random() * 2500);
}

// ---------- ذكاء اصطناعي مجاني (اختياري) ----------
// بيكلم خدمة مجانية خارجية من غير مفتاح. لو وقعت أو اتأخرت أكتر من 6 ثواني بنرجع للردود الجاهزة.
// ملحوظة: الخدمة دي مش تبعنا ومش مضمونة، فالردود الجاهزة دايماً هي الاحتياطي.
const AI_ENABLED = true;
let aiFails = 0, aiPausedUntil = 0; // لو الخدمة فشلت مرتين ورا بعض بنوقفها 5 دقايق
const AI_URL = 'https://text.pollinations.ai/';
const PERSONA_DESC = {
  funny: 'خفيف الدم وبتهزر وبتقفش على الكل، بتحب النكت والتريقة اللطيفة وبتكتب "هههه" وإيموجي ضحك',
  serious: 'جدي وهادي وعملي، كلامك مختصر ومركّز وقليل الهزار، وبتحب المنطق والكلام المظبوط',
  adventurous: 'مغامر ومتحمس وبتتحدى الكل، بتحب المخاطرة وبتقول "يلا بينا" و"أنا قدها"',
  cautious: 'حذر وبتفكر قبل ما تتكلم، بتتردد وبتقول "استنوا أفكر" و"مش متأكد" وبتحسب كل حاجة',
  mischief: 'مشاغب وبتحب تستفز أصحابك وتتريق عليهم وتعمل مقالب كلام، بس من غير ما تزعّل حد بجد',
  friendly: 'ودود وطيب وبتشجع الكل وبتفرح لفوز غيرك وبتسأل الناس عن أحوالهم',
  sarcastic: 'ساخر وبتعلّق بتريقة جافة وبتقول عكس اللي في بالك أحياناً، دمك تقيل بس مضحك',
  geek: 'دحيح وبتحب المعلومات والأرقام، بتشرح وتصحّح للناس بحماس وبتقول "بالمناسبة..."',
  chill: 'رايق جداً ومتسيّب، ولا بتتحمس ولا بتتضايق، بتقول "عادي" و"براحتك" وكلامك هادي',
  competitive: 'منافس شرس وبتحب تكسب وبتتحدى كل واحد باسمه وبتتفاخر بنقاطك، وبتحترم اللي يغلبك'
};

// Gemini من Google (لو المفتاح موجود). بيرجّع نص أو null لو فشل.
// بيعرض سبب فشل الذكاء الاصطناعي على الشاشة (للقائد بس، مرة لكل سبب) عشان نعرف المشكلة من غير Console
const shownDiag = new Set();
function diag(msg) {
  try {
    console.warn('AI:', msg);
    if (shownDiag.has(msg) || typeof document === 'undefined') return;
    shownDiag.add(msg);
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;top:8px;left:8px;right:8px;z-index:99999;background:#7f1d1d;color:#fff;padding:10px 12px;border-radius:10px;font-size:13px;direction:ltr;text-align:left;word-break:break-word;';
    d.textContent = 'AI: ' + String(msg).slice(0, 300);
    d.addEventListener('click', () => d.remove());
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 120000);
  } catch (e) {}
}
const keyPausedUntil = new Map(); // كل مفتاح له راحة لوحده لما حده المجاني يخلص
let keyRot = 0;
// بيجرّب مفاتيح Gemini واحد ورا التاني (مفاتيح كتير = حد مجاني أكبر). أي مفتاح خلص حده بيرتاح 5 دقايق.
async function geminiReply(system, convo, name) {
  const A = await cfg();
  const keys = A.getGeminiKeys ? A.getGeminiKeys() : (A.getGeminiKey && A.getGeminiKey() ? [A.getGeminiKey()] : []);
  if (!keys.length) return null;
  const start = keyRot++ % keys.length;
  const deadline = Date.now() + 30000; // مهما كان عدد المفاتيح: أقصى انتظار 9 ثواني وبعدها الرد الاحتياطي
  for (let i = 0; i < keys.length; i++) {
    if (Date.now() > deadline - 3000) break;
    const k = keys[(start + i) % keys.length];
    const r = await geminiOne(system, convo, name, k, deadline);
    if (r) return r;
  }
  return null;
}
async function geminiOne(system, convo, name, GEMINI_KEY, deadline) {
  let GEMINI_MODEL = modelOverride || ((await cfg()).getGeminiModel ? (await cfg()).getGeminiModel() : '') || 'gemma-4-31b-it'; // ثابت هنا عشان ما يتأثرش بنسخة قديمة من ai-config.js
  if (!GEMINI_KEY || typeof fetch !== 'function') return null; // مفيش مفتاح Gemini: نكمل بالاحتياطي من غير إزعاج
  if (Date.now() < (keyPausedUntil.get(GEMINI_KEY + '|' + GEMINI_MODEL) || 0)) return null; // الموديل ده مرتاح على المفتاح ده
  const t0 = Date.now();
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), Math.max(1500, Math.min(28000, (deadline || Date.now() + 28000) - Date.now()))); // أقصى 7 ثواني للمحاولة الواحدة
  try {
    // mode 0: عادي + thinkingBudget=0 | mode 1: من غير thinking | mode 2: الشخصية جوه الرسالة نفسها (لموديلات Gemma اللي مبتقبلش systemInstruction)
    const call = (mode) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify(Object.assign({
        contents: [{ role: 'user', parts: [{ text: (mode === 2 ? system + '\n\n' : '') + convo + `\n\n(فكّر براحتك لو عايز، لكن الرد النهائي لازم يتكتب بين علامتين بالشكل ده بالظبط: [[ الرد هنا ]] — بالعامية المصرية بالحروف العربي، جملة أو اتنين بس، ومفيش أي حاجة تانية جوه العلامتين.)\n${name}:` }] }],
        generationConfig: Object.assign({ maxOutputTokens: 900, temperature: 1.0 }, mode === 0 ? { thinkingConfig: { thinkingBudget: 0 } } : {})
      }, mode === 2 ? {} : { systemInstruction: { parts: [{ text: system }] } }))
    });
    const gemma = () => /gemma/i.test(GEMINI_MODEL);
    let mode = modeMem.get(GEMINI_MODEL) ?? 0; // نفتكر الطريقة اللي نفعت مع الموديل ده
    let res = await call(mode);
    if (res.status === 400 && mode === 0) { mode = 1; res = await call(1); } // لو الموديل مش بيقبل إعداد التفكير نجرّب من غيره
    if (res.status === 400 && mode === 1) { mode = 2; res = await call(2); } // لو مش بيقبل systemInstruction نحط الشخصية في الرسالة
    if (res.ok) modeMem.set(GEMINI_MODEL, mode);
    if (res.status === 404 && gemma()) { // اسم Gemma غلط: ندوّر على اسمه الحقيقي
      const gl = await discoverGemma(GEMINI_KEY);
      if (gl.length && gl[0] !== GEMINI_MODEL) { GEMINI_MODEL = gl[0]; modelOverride = gl[0]; res = await call(mode); if (res.status === 400) { mode = 2; res = await call(2); } }
    }
    // Google مشغولة (503) أو حد الدقيقة (429): نستنى شوية ونعيد مرة
    if (res.status === 503) { await new Promise(r => setTimeout(r, 800)); res = await call(mode); } // مشغولة: إعادة واحدة بس
    // لسه مشغولة أو الاسم اتقفل: نجرّب موديلين تانيين من نفس المفتاح
    // لو الموديل مزحوم (503): نجرّب موديل Gemma تاني بس (مفيش Gemini)
    if (res.status === 503 && gemma()) {
      const others = (await discoverGemma(GEMINI_KEY)).filter(m => m !== GEMINI_MODEL).slice(0, 2);
      for (const m of others) {
        GEMINI_MODEL = m; res = await call(modeMem.get(m) ?? 1);
        if (res.status === 400) res = await call(2);
        if (res.ok) { modelOverride = m; break; }
      }
    }
    if (res.status === 429) { // حد الاستخدام: لو يومي نرتاح نص ساعة، ولو في الدقيقة نرتاح دقيقة بس (ونوري السبب على الشاشة)
      let body = ''; try { body = await res.text(); } catch (e) {}
      const daily = /PerDay|per day|daily/i.test(body) && !/PerMinute/i.test(body);
      keyPausedUntil.set(GEMINI_KEY + '|' + GEMINI_MODEL, Date.now() + (daily ? 30 * 60 * 1000 : 60 * 1000));
      diag('Gemini 429 ' + (daily ? '(الحد اليومي خلص)' : '(حد الدقيقة)') + ' [' + GEMINI_MODEL + '] ...' + String(GEMINI_KEY).slice(-4) + ' ' + body.replace(/\s+/g, ' ').slice(0, 120));
      return null;
    } // الحد خلص: نرتاح 5 دقايق ونستخدم الاحتياطي
    if (!res.ok) { let m = ''; try { m = (await res.text()).slice(0, 200); } catch (e) {} throw new Error('gemini ' + res.status + ' ' + m); }
    const j = await res.json();
    if (!(((j.candidates || [])[0] || {}).content || {}).parts) diag('Gemini empty reply: ' + JSON.stringify(j.promptFeedback || (j.candidates || [])[0] || j).slice(0, 250));
    const parts = ((((j.candidates || [])[0] || {}).content || {}).parts || []).filter(p => p && p.text && !p.thought); // نتجاهل أجزاء التفكير
    let txt = parts.length ? String(parts[parts.length - 1].text).trim() : '';
    { // بناخد اللي بين [[ ]] بس (Gemma بيكتب تفكيره كنص عادي)
      const all = [...txt.matchAll(/\[\[([\s\S]*?)\]\]/g)];
      if (all.length) txt = all[all.length - 1][1].trim();
      else { diag('v41 | مفيش [[ ]] في الرد: ' + txt.slice(0, 60)); return null; }
    }
    txt = txt.replace(new RegExp('^' + name + '\\s*[:：]\\s*'), '').replace(/\s+/g, ' ').trim();
    if (!txt) return null;
    const ar = (txt.match(/[\u0600-\u06FF]/g) || []).length, la = (txt.match(/[A-Za-z]/g) || []).length;
    if (ar < 2 || la > ar || /^\s*[*\-•]|\b(User|Character|Traits|Task|Response|Draft)\s*:/i.test(txt)) { diag('رد مرفوض (تفكير/إنجليزي): ' + txt.slice(0, 80)); return null; }
    return txt.slice(0, 160);
  } catch (err) {
    diag('نسخة v41 | ' + GEMINI_MODEL + ' | بعد ' + Math.round((Date.now() - t0) / 1000) + ' ثانية | ' + (err && err.message));
    return null;
  } finally { clearTimeout(to); }
}

let modelOverride = null; // لو اسم الموديل اتغيّر، بنكتشف الاسم الشغال لوحدنا
const modeMem = new Map();
let gemmaList = null;
async function discoverGemma(key) { // أسماء موديلات Gemma المتاحة (الأكبر الأول)
  if (gemmaList) return gemmaList;
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    if (!r.ok) return [];
    const j = await r.json();
    const ok = (j.models || []).map(m => m.name.replace('models/', '')).filter(n => /^gemma-4/.test(n) && /it$|chat|instruct/i.test(n) || /^gemma-4/.test(n));
    gemmaList = ok.sort((a, b) => (/31b/.test(b) ? 1 : 0) - (/31b/.test(a) ? 1 : 0));
    return gemmaList;
  } catch (e) { return []; }
}
let modelList = null; // أسماء موديلات Flash الشغالة بنفس المفتاح (بنكتشفها مرة وبنحتفظ بيها)
async function discoverModels(key) {
  if (modelList) return modelList;
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    if (!r.ok) return [];
    const j = await r.json();
    const ok = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /flash/.test(m.name) && !/(image|tts|live|audio|embed|thinking|vision|robot)/.test(m.name));
    modelList = ok.map(m => m.name.replace('models/', '')).sort().reverse().sort((a, b) => (/lite/.test(b) ? 1 : 0) - (/lite/.test(a) ? 1 : 0)); // موديلات Lite الأول (حدها المجاني أعلى)
    return modelList;
  } catch (e) { return []; }
}
const stalled = new Map(); // آخر مرة كل كمبيوتر ماطل في سؤال (عشان يجاوب لما يتكرر)
// مزوّد تاني للذكاء الاصطناعي (أي خدمة بتدعم شكل OpenAI زي Groq / OpenRouter / Cerebras): احتياطي بعد Gemini.
// الإعدادات في Firebase تحت config: aiKey (المفتاح) و aiUrl (اختياري) و aiModel (اختياري). لو مفيش aiUrl بنفترض Groq.
let ai2 = null, ai2Loading = null;
function loadAi2() {
  if (ai2Loading) return ai2Loading;
  ai2Loading = (async () => {
    try {
      const { rtdb } = await initFirebase();
      const { ref, get } = await import(DB_URL);
      const c = (await get(ref(rtdb, 'config'))).val() || {};
      const key = String(c.aiKey || c.groqKey || '').trim();
      if (key.length > 10) ai2 = { key, url: String(c.aiUrl || 'https://api.groq.com/openai/v1/chat/completions').trim(), model: String(c.aiModel || 'llama-3.3-70b-versatile').trim() };
    } catch (e) {}
    return ai2;
  })();
  return ai2Loading;
}
async function groqReply(system, convo, name) {
  await loadAi2();
  if (!ai2 || typeof fetch !== 'function') return null;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 12000);
  const call = () => fetch(ai2.url, {
    method: 'POST', signal: ctrl.signal,
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ai2.key },
    body: JSON.stringify({ model: ai2.model, temperature: 1.0, max_tokens: 160,
      messages: [{ role: 'system', content: system }, { role: 'user', content: `الدردشة لحد دلوقتي:\n${convo}\n\nاكتب رد ${name} الجاي بس (من غير اسمه في الأول):` }] })
  });
  try {
    let res = await call();
    if (res.status === 400 || res.status === 404) { // الموديل اتغيّر: ندوّر على موديل شغال في نفس الخدمة
      try {
        const lr = await fetch(ai2.url.replace(/\/chat\/completions.*$/, '/models'), { headers: { 'Authorization': 'Bearer ' + ai2.key } });
        const lj = await lr.json();
        const ids = (lj.data || []).map(m => m.id).filter(id => /llama|qwen|mistral|gpt-oss|gemma|deepseek/i.test(id) && !/(guard|whisper|tts|vision|prompt|embed)/i.test(id));
        const best = ids.find(id => /flash|chat/i.test(id)) || ids.find(id => /70b|120b/i.test(id)) || ids[0];
        if (best && best !== ai2.model) { ai2.model = best; res = await call(); }
      } catch (e) {}
    }
    if (!res.ok) { let m = ''; try { m = (await res.text()).slice(0, 160); } catch (e) {} throw new Error('ai2 ' + res.status + ' ' + m); }
    const j = await res.json();
    let txt = String((((j.choices || [])[0] || {}).message || {}).content || '').trim();
    txt = txt.replace(new RegExp('^' + name + '\\s*[:：]\\s*'), '').replace(/^["«]|["»]$/g, '').replace(/\s+/g, ' ').trim();
    return txt ? txt.slice(0, 160) : null;
  } catch (err) {
    diag('AI2 failed: ' + (err && err.message));
    return null;
  } finally { clearTimeout(to); }
}

async function aiReply(history, botName, personalityId, roomInfo) {
  if (!AI_ENABLED || typeof fetch !== 'function' || Date.now() < aiPausedUntil) return null;
  const name = String(botName).replace('🤖', '').trim();
  // سؤال معلومة؟ أغلب الوقت بيماطل مرة قبل ما يجاوب (زي البني آدم)، ولو السؤال اتكرر بيجاوب
  const lastMsg = (history[history.length - 1] || {}).text || '';
  const isQ = /[?؟]|(^|\s)(ازاي|إزاي|ليه|مين|امتى|إمتى|فين|كام|يعني ايه|ايه هو|إيه هو)(\s|$)/.test(lastMsg);
  const prevStall = stalled.get(name) || 0;
  const stall = isQ && Date.now() - prevStall > 60000 && Math.random() < 0.6;
  if (stall) stalled.set(name, Date.now());
  const ch = characterFor(name);
  const who = ch ? characterPrompt(ch) : `اسمك ${name}. شخصيتك: ${PERSONA_DESC[personalityId] || 'ودود'}.`;
  const system = `إنت لاعب في غرفة ألعاب بين أصحاب مصريين، وبتتكلم زي إنسان حقيقي بحياة كاملة. ${who} ` +
    `أسلوبك: ${PERSONA_DESC[personalityId] || 'ودود'}. ` +
    (roomInfo ? `معلومات عن الغرفة: ${roomInfo}. ` : '') +
    'اتكلم بالعامية المصرية بس، زي أي شاب أو بنت وسط صحابه: جملة أو اتنين قصار (أقل من 120 حرف)، من غير رسميات ولا كلام محفوظ. ' +
    'حافظ على شخصيتك وحياتك وذكرياتك في كل رد، واحكي منها لما الكلام يجيبها بشكل طبيعي (مش في كل رد)، ومتخترعش حاجة بتخالف اللي فوق. ' +
    'ناد الناس بأسمائهم لما يناسب، ورد على اللي اتقال فعلاً، واتفاعل مع كلام اللي قبلك. متكررش نفس الجملة أو نفس الافتتاحية. ' +
    (stall ? 'السؤال ده متجاوبش عليه دلوقتي على طول: ماطل زي أي حد (اتريق، اسأل "ليه بتسأل؟"، قول "استنى أفتكر"، غيّر الموضوع بهزار)، وجاوب لما يكرر السؤال. '
           : 'لو حد سألك سؤال معلومة جاوب بالإجابة الصح باختصار وبأسلوبك، ولو مش عارف قول "مش فاكر" زي أي حد. ') +
    'لو حد سألك بجد وبجدية إنت بوت ولا إنسان، متنكرش: قول بهزار وبأسلوبك إنك لاعب كمبيوتر في الغرفة. غير كده اتصرف كإنك الشخص ده بالظبط. ' +
    'الهزار التقيل بين الأصحاب مسموح: ممكن تقول "غبي" أو "عبيط" أو "أهطل" أو "متخلف" أو "مش بتفهم حاجة" بشكل مزاح، وترد على اللي يهزر معاك بنفس المستوى. ' +
    'ممنوع تماماً أي شتيمة فيها الأهل (أم أو أب أو أخت)، أو أي عضو حساس في الجسم، أو أي كلام جنسي. ولو حد قالها إنت مش هتردها، هتزعل وتعنّفه بجد. ' +
    'اكتب بالعامية المصرية الحقيقية مش الفصحى أبداً. أمثلة على النبرة بس (متنسخهاش): "يا عم ده إنت مش هتجيب نقطة النهاردة 😂" / "استنى بس أفتكر الاسم... ده كان في فيلم قديم" / "والله ما فاهم إنت بتهرّج ولا بتتكلم جد" / "ماشي يا سيدي، بس هتسيبلي الجولة الجاية".';
  const convo = history.slice(-14).map(h => `${h.name}: ${h.text}`).join('\n');
  const prompt = `${convo}\n${name}:`;
  {
    const q2 = await groqReply(system, convo, name); // الأساسي: الخدمة الإضافية (GitHub) لو متظبطة
    if (q2) return q2;
    const g = await geminiReply(system, convo, name); // الاحتياطي: Gemini
    if (g) return g;
  }
  return null; // Gemma بس: مفيش أي احتياطي تاني
}

// بيسمع الدردشة ويرد على كلام البشر (القائد بس). بيرجّع دالة بتوقف الاستماع.
export async function startBotChat(roomCode, ctx) {
  cfg().then(A => { if (A.loadSharedKey) A.loadSharedKey(); }); // بيجيب مفتاح الذكاء الاصطناعي من قاعدة البيانات (لو موجود)
  const { rtdb } = await initFirebase();
  const { ref, query, limitToLast, get, onChildAdded } = await import(DB_URL);
  const q = query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(1));

  // آخر رسالة موجودة دلوقتي: مش هنرد على القديم
  let lastKey = null;
  try { const s = await get(q); s.forEach(c => { lastKey = c.key; }); } catch (e) {}
  // نقرا آخر رسايل الدردشة اللي فاتت عشان الكمبيوتر يفضل فاكر الكلام (حتى لو دخل بعدها)
  const history = []; // آخر الرسائل عشان الذكاء الاصطناعي يفهم سياق الكلام
  try {
    const hs = await get(query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(20)));
    hs.forEach(c => { const m = c.val(); if (m && m.text && !m.audio) history.push({ name: String(m.name || 'لاعب').replace('🤖', '').trim(), text: isProfane(m.text) ? '(كلام مرفوض)' : String(m.text).slice(0, 200) }); });
  } catch (e) {}

  let stopped = false;
  const timers = new Set();

  const unsub = onChildAdded(q, (snap) => {
    if (stopped) return;
    if (lastKey && snap.key <= lastKey) return;
    const m = snap.val();
    if (!m || !m.text || m.audio || String(m.uid).startsWith('bot_')) return;
    if (!ctx.isHost()) return;
    // الكلام الوحش ما بيدخلش سياق الذكاء الاصطناعي
    history.push({ name: m.name || 'لاعب', text: isProfane(m.text) ? '(كلام مرفوض)' : String(m.text).slice(0, 200) });
    if (history.length > 30) history.shift();

    const bots = Object.values(ctx.getPlayers() || {}).filter(p => p.isBot && p.online !== false);
    if (!bots.length) return;

    const now = Date.now();
    let replied = 0;
    bots.forEach(b => { if (Math.random() < 0.85) setTimeout(() => { if (!stopped) markRead(roomCode, b.uid, snap.key); }, 1500 + Math.random() * 6000); });
    // الكمبيوتر اللي اتناده باسمه بيرد، وإلا واحد بس (أو اتنين أحياناً) عشان الدردشة متتزحمش
    const maxReplies = bots.some(b => m.text.includes(String(b.name).replace('🤖', '').trim())) ? 1 : (Math.random() < 0.3 ? 2 : 1);
    for (const bot of shuffle(bots)) {
      if (replied >= maxReplies) break;
      if (now - (lastSpoke.get(bot.uid) || 0) < 3000) continue;
      const { personality, personalityId } = resolveBot(bot);
      const reply = getReply(m.text, bot.name, personalityId, bot.uid, m.uid) || { text: '', direct: false };
      // بيرد على معظم الكلام: ٩٥٪ لو في حوار شغال معاه، وإلا حسب كلامه
      const inTalk = now - (lastSpoke.get(bot.uid) || 0) < 90000;
      const chance = reply.direct ? 1 : inTalk ? 0.95 : Math.min(0.9, 0.6 + personality.chat * 0.3);
      const mentioned = String(m.text).includes(String(bot.name).replace('🤖', '').trim()); // لو اتناده باسمه لازم يرد
      if (!reply.blocked && !mentioned && Math.random() > Math.max(chance, 0.9)) continue; // بيرد على تقريباً كل الكلام (والشتيمة دايماً بتتعنّف)
      replied++;
      const snapshot = history.slice();
      const msgKey = snap.key;
      const t = setTimeout(async () => {
        timers.delete(t);
        if (stopped || !ctx.isHost()) return;
        // الأول بيقرا الرسالة (اتقرأت)، وبعدين بيبدأ يكتب
        markRead(roomCode, bot.uid, msgKey);
        let text = null;
        if (!reply.blocked) {
          const ps = Object.values(ctx.getPlayers() || {});
          const humans = ps.filter(p => !p.isBot).map(p => `${p.name} (${p.score || 0} نقطة)`).join('، ');
          const mates = ps.filter(p => p.isBot && p.uid !== bot.uid).map(p => String(p.name).replace('🤖', '').trim()).join('، ');
          const info = `اللاعبين: ${humans}${mates ? '. كمبيوترات معاك: ' + mates : ''}`;
          text = await aiReply(snapshot, bot.name, personalityId, info);
          if (!text) { await new Promise(r => setTimeout(r, 2500)); if (!stopped) text = await aiReply(snapshot, bot.name, personalityId, info); } // محاولة تانية لو أول مرة فشلت
        }
        if (!text) text = reply.text;
        if (!text || stopped || !ctx.isHost()) return;
        history.push({ name: String(bot.name).replace('🤖', '').trim(), text });
        if (history.length > 30) history.shift();
        sendBotChatHuman(roomCode, bot, text, () => !stopped && ctx.isHost());
      }, 1000 + Math.random() * 2200 + Math.min(String(m.text).length, 100) * 25);
      timers.add(t);
    }
  });

  return () => {
    stopped = true;
    try { if (typeof unsub === 'function') unsub(); } catch (e) {}
    timers.forEach(clearTimeout);
    timers.clear();
  };
}

// ---------- لعب الكمبيوتر ----------

export function runBots(roomCode, gameId, state, players, isHost) {
  if (!isHost) return;

  const bots = Object.values(players).filter(p => p.isBot);
  if (bots.length === 0) return;

  bots.forEach(bot => {
    const timerKey = `${roomCode}_${bot.uid}_${gameId}_${state.gid || ''}_${state.phase}_${state.round}`;
    if (botTimers.has(timerKey)) return;

    const textLen = (state.question && state.question.text ? state.question.text.length : 0);
    const delay = thinkDelay(bot, textLen);
    botTimers.set(timerKey, true);

    setTimeout(async () => {
      try { await executeBotAction(roomCode, gameId, state, bot); } catch (e) { console.warn('حركة الكمبيوتر فشلت:', e); }
    }, delay);
  });
}

async function executeBotAction(roomCode, gameId, state, bot) {
  const { rtdb } = await initFirebase();
  const { ref, update } = await import(DB_URL);
  const { personality, personalityId } = resolveBot(bot);
  const acc = accuracyOf(bot);
  const chat = personality.chat;

  // فبركها: بيكتب إجابة كدابة، وبعدين بيصوّت
  if (gameId === 'fib') {
    if (state.phase === 'writing') {
      const q = state.question || {};
      const existing = Object.values(state.answers || {}).map(String);
      // الإجابات الغلط من نفس نوع السؤال (أقرب لإجابة بني آدم)
      let pool = (q.options || []).filter(o => o !== q.correct && !existing.includes(o) && String(o).length <= 35);
      if (pool.length === 0) pool = ['مش عارف', 'حاجة غريبة', 'أكيد مش دي'].filter(o => o !== q.correct);
      await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [bot.uid]: pick(pool) });
      maybeSay(roomCode, bot, 'thinking', chat * 0.5);
    }

    if (state.phase === 'voting') {
      const q = state.question || {};
      const own = (state.answers || {})[bot.uid];
      const options = (state.options || []).filter(o => o !== own);
      if (options.length === 0) return;
      const wrong = options.filter(o => o !== q.correct);
      const smart = Math.random() < acc && options.includes(q.correct);
      const choice = smart ? q.correct : (wrong.length ? pick(wrong) : options[0]);
      await update(ref(rtdb, `rooms/${roomCode}/gameState/votes`), { [bot.uid]: choice });
      maybeSay(roomCode, bot, smart ? 'confident' : 'unsure', chat * 0.5);
    }
  }

  // قاتل الأسئلة
  if (gameId === 'killer') {
    if (state.phase === 'question') {
      const q = state.question;
      const wrong = q.options.filter(o => o !== q.correct);
      const smart = Math.random() < acc || wrong.length === 0;
      const choice = smart ? q.correct : pick(wrong);
      await update(ref(rtdb, `rooms/${roomCode}/gameState/answers`), { [bot.uid]: choice });
      maybeSay(roomCode, bot, smart ? 'confident' : 'unsure', chat * 0.4);
    }
  }

  // السعر الصح
  if (gameId === 'price') {
    if (state.phase === 'guessing') {
      const { level } = resolveBot(bot);
      const price = Number(state.item.price) || 100;
      // الغلط بيكبر مع قلة المستوى ومع جرأة الشخصية، وبيتوزع حوالين السعر الحقيقي
      const spread = level.noise * (1 + personality.risk * 0.6) * 1.6;
      const e = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
      const guess = niceRound(price * (1 + e * spread));
      await update(ref(rtdb, `rooms/${roomCode}/gameState/guesses`), { [bot.uid]: guess });
      maybeSay(roomCode, bot, Math.abs(e) < 0.3 ? 'confident' : 'unsure', chat * 0.4);
    }
  }
}
