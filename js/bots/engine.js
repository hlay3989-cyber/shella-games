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
    // الشريط الأحمر مخفي للعيلة: بيظهر بس لو الرابط فيه ?debug=1 (الخطأ بيتسجل في الكونسول دايماً)
    if (!/[?&]debug=1/.test(String(location.search))) return;
    shownDiag.add(msg);
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;top:8px;left:8px;right:8px;z-index:99999;background:#7f1d1d;color:#fff;padding:10px 12px;border-radius:10px;font-size:13px;direction:ltr;text-align:left;word-break:break-word;';
    d.textContent = 'AI: ' + String(msg).slice(0, 300);
    d.addEventListener('click', () => d.remove());
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 120000);
  } catch (e) {}
}
const keyPausedUntil = new Map(); // مفتاح|موديل => وقت الراحة (كل موديل ليه حصة يومية لوحده)
let keyRot = 0;
let lastFail = '';
// سلسلة الموديلات: اتختارت من اختبار حقيقي (عربي سليم + أقل من ثانيتين). لو واحد خلص حده أو وقع، بنكمل بالتاني.
const MODEL_CHAIN = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-3.6-flash'];
const modeMem = new Map();

// سن اللاعبين: بنقوله للذكاء الاصطناعي عشان يتعامل مع كل واحد حسب سنه
const ageTag = (p) => {
  const a = Number(p && p.age), g = p && p.gender === 'f' ? 'بنت' : p && p.gender === 'm' ? 'ولد' : '';
  const parts = [];
  if (g) parts.push(g);
  if (a >= 3) parts.push(a < 13 ? `${a} سنين، طفل` : a < 18 ? `${a} سنة، مراهق` : `${a} سنة`);
  return parts.join('، ');
};
const humansLine = (ps) => ps.filter(p => !p.isBot).map(p => { const t = ageTag(p); return `${p.name} (${t ? t + '، ' : ''}${p.score || 0} نقطة)`; }).join('، ');
// لو فيه طفل (أقل من ١٣ سنة) في الغرفة: كل الردود تفضل محترمة ومناسبة للأطفال، ومع ذكر السبب
function kidsNote(ps) {
  const kids = ps.filter(p => !p.isBot && Number(p.age) >= 3 && Number(p.age) < 13);
  if (!kids.length) return '';
  const names = kids.map(k => `${k.name} (${k.gender === 'f' ? 'بنت' : k.gender === 'm' ? 'ولد' : 'طفل'} عندها/عنده ${k.age} سنين)`).join('، ');
  return ` تنبيه مهم: فيه طفل في الغرفة دلوقتي: ${names}. طول ما هو موجود، كل ردودك لازم تكون محترمة ومهذبة ومناسبة للأطفال مع أي حد بتكلمه (حتى الكبار): من غير شتيمة ولا ألفاظ وحشة ولا هزار تقيل ولا تريقة ولا أي موضوع مش مناسب. وبطريقتك الطبيعية وضّح السبب لما يلزم، زي "استنوا فيه ${kids[0].name} معانا" أو "خلونا نتكلم كويس علشان ${kids[0].name} موجودة/موجود"، ولو حد من الكبار اتجاوز نبّهه بلطف بنفس الطريقة.`;
}
// الكمبيوتر "شايف" اللي بيحصل: اللعبة الشغالة والترتيب والنقاط (معلومات عامة بس، من غير أي أسرار). من غير أي طلب إضافي للذكاء الاصطناعي.
function gameNote(ps, bot, g) {
  try {
    let n = '';
    const st = g && g.status;
    if (st === 'playing' && g.name) n += ` دلوقتي إنتو بتلعبوا لعبة "${g.name}"${g.desc ? ` (${g.desc})` : ''} واللعبة شغالة، وإنت بتلعب فيها معاهم.`;
    else if (st === 'countdown' && g.name) n += ` اللعبة "${g.name}" هتبدأ حالاً.`;
    else n += ' دلوقتي لسه في اللوبي ومفيش لعبة شغالة.';
    const rk = ps.filter(p => p && p.uid).slice().sort((a, b) => (b.score || 0) - (a.score || 0));
    if (rk.length > 1) {
      const nm = (p) => String(p.name || '').replace('🤖', '').trim();
      const top = rk.slice(0, 6).map((p, i) => `${i + 1}) ${nm(p)} ${p.score || 0}`).join('، ');
      const pos = rk.findIndex(p => p.uid === bot.uid);
      n += ` ترتيب النقاط دلوقتي: ${top}.`;
      if (pos >= 0) {
        const me = rk[pos], gap = (rk[0].score || 0) - (me.score || 0);
        n += pos === 0 ? ` إنت المتصدّر دلوقتي بـ${me.score || 0} نقطة.` : pos === rk.length - 1 ? ` إنت آخر واحد دلوقتي بـ${me.score || 0} نقطة (ورا المتصدّر بـ${gap}).` : ` إنت في المركز ${pos + 1} من ${rk.length} بـ${me.score || 0} نقطة (ورا المتصدّر بـ${gap}).`;
      }
    }
    return n + ' اتفاعل مع اللعبة والنتيجة زي لاعب حقيقي (لو كسبان اتباهى بخفة، لو خسران اتحسّر أو اتريق على نفسك)، ولو حد سألك عن اللعبة أو بتكسب ولا بتخسر جاوب من المعلومات دي. إنت شايف النتيجة العامة بس: متدّعيش إنك شايف أسرار حد (كروت أو أدوار سرية أو إجابات لسه ماتكشفتش).';
  } catch (e) { return ''; }
}
function speakerNote(ps, history) {
  const last = (history || [])[(history || []).length - 1];
  const p = last && ps.find(x => !x.isBot && x.name === last.name);
  if (!p) return '';
  const a = Number(p.age);
  let n = '';
  if (p.gender === 'f') n += ` اللي بيكلمك دلوقتي (${p.name}) أنثى: خاطبها بصيغة المؤنث (إنتي، ليكي، عملتي).`;
  else if (p.gender === 'm') n += ` اللي بيكلمك دلوقتي (${p.name}) ذكر: خاطبه بصيغة المذكر (إنت، ليك، عملت).`;
  if (a >= 3 && a < 13) n += ` وهو طفل عنده ${a} سنين: اتكلم معاه بلطف وبساطة وشجّعه، من غير أي هزار تقيل ولا تريقة ولا شتيمة ولا كلام مش مناسب للأطفال.`;
  else if (a >= 13 && a < 18) n += ` وهو مراهق عنده ${a} سنة: هزار خفيف ومن غير ألفاظ جارحة.`;
  return n;
}

async function geminiReply(system, convo, name) {
  const A = await cfg();
  const keys = A.getGeminiKeys ? A.getGeminiKeys() : (A.getGeminiKey && A.getGeminiKey() ? [A.getGeminiKey()] : []);
  if (!keys.length) return null;
  // لو كتبت أسماء موديلات في Firebase (config/geminiModel) بتتقدّم على السلسلة. أسماء Gemma بتتتجاهل (مزحومة وبتسرّب تفكير).
  const fb = A.getGeminiModel ? String(A.getGeminiModel() || '') : '';
  const extra = fb.split(/[\s,;]+/).filter(m => m && !/gemma/i.test(m));
  const chain = [...new Set(extra.concat(MODEL_CHAIN))];
  const deadline = Date.now() + 15000; // أقصى انتظار 15 ثانية في كل المحاولات
  const rot = keyRot++;
  const head = chain.slice(0, 3), r0 = rot % head.length; // أول 3 موديلات بنوزّع عليهم الحمل
  const order = head.slice(r0).concat(head.slice(0, r0), chain.slice(3));
  lastFail = '';
  for (const model of order) {
    for (let i = 0; i < keys.length; i++) {
      if (Date.now() > deadline - 1500) { diag('نسخة v42 | الوقت خلص | ' + lastFail); return null; }
      const k = keys[(rot + i) % keys.length];
      if (Date.now() < (keyPausedUntil.get(k + '|' + model) || 0)) continue;
      const out = await geminiOne(system, convo, name, k, model, Math.min(6000, deadline - Date.now()));
      if (out) return out;
    }
  }
  diag('نسخة v42 | كل الموديلات فشلت | آخر سبب: ' + lastFail);
  return null;
}
async function geminiOne(system, convo, name, KEY, MODEL, ms) {
  if (!KEY || typeof fetch !== 'function') return null;
  const pk = KEY + '|' + MODEL;
  const pause = (sec) => keyPausedUntil.set(pk, Date.now() + sec * 1000);
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), Math.max(1500, ms));
  try {
    // mode 0: عادي + thinkingBudget=0 | mode 1: من غير thinking | mode 2: الشخصية جوه الرسالة
    const call = (mode) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify(Object.assign({
        contents: [{ role: 'user', parts: [{ text: (mode === 2 ? system + '\n\n' : '') + convo + `\n${name}:` }] }],
        generationConfig: Object.assign({ maxOutputTokens: 300, temperature: 1.0 }, mode === 0 ? { thinkingConfig: { thinkingBudget: 0 } } : {})
      }, mode === 2 ? {} : { systemInstruction: { parts: [{ text: system }] } }))
    });
    let mode = modeMem.get(MODEL) ?? 0;
    let res = await call(mode);
    if (res.status === 400 && mode === 0) { mode = 1; res = await call(1); }
    if (res.status === 400 && mode === 1) { mode = 2; res = await call(2); }
    if (res.ok) modeMem.set(MODEL, mode);
    if (res.status === 429) {
      let body = ''; try { body = await res.text(); } catch (e) {}
      const daily = /PerDay|per day|daily/i.test(body) && !/PerMinute/i.test(body);
      pause(daily ? 30 * 60 : 60);
      lastFail = MODEL + ' 429 ' + (daily ? 'يومي' : 'دقيقة');
      return null;
    }
    if (res.status === 404 || res.status === 403) { pause(6 * 3600); lastFail = MODEL + ' ' + res.status + ' مش متاح'; return null; }
    if (!res.ok) { pause(res.status >= 500 ? 30 : 60); lastFail = MODEL + ' ' + res.status; return null; }
    const j = await res.json();
    const parts = ((((j.candidates || [])[0] || {}).content || {}).parts || []).filter(p => p && p.text && !p.thought);
    let txt = parts.length ? String(parts[parts.length - 1].text).trim() : '';
    const br = [...txt.matchAll(/\[\[([\s\S]*?)\]\]/g)];
    if (br.length) txt = br[br.length - 1][1].trim();
    txt = txt.replace(new RegExp('^' + name + '\\s*[:：]\\s*'), '').replace(/\s+/g, ' ').trim();
    if (!txt) { lastFail = MODEL + ' رد فاضي'; return null; }
    const ar = (txt.match(/[\u0600-\u06FF]/g) || []).length, la = (txt.match(/[A-Za-z]/g) || []).length;
    if (la > ar || /^\s*[*•]|\b(User|Character|Persona)\s*:/i.test(txt)) { lastFail = MODEL + ' رد مرفوض (إنجليزي): ' + txt.slice(0, 40); return null; }
    return txt.slice(0, 160);
  } catch (err) {
    pause(20); // بطيء أو النت قطع: نرتاحه شوية ونكمل بالتاني
    lastFail = MODEL + ' ' + ((err && err.name === 'AbortError') ? 'بطيء (اتقطع)' : (err && err.message));
    return null;
  } finally { clearTimeout(to); }
}

let modelOverride = null;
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


// أم السيد: كيان أسطوري كل الشخصيات بتعرفه وبتقدّسه (حاجة كبيرة جداً عندهم)
const UMM_ALSAYED = 'كلنا هنا بنعرف "أم السيد" كشخصية حقيقية موجودة في عالمنا، وقصتها حقيقية عندنا كلنا (اتكلم عنها كحقيقة عادية، ومتقولش إنها خيال أو أسطورة أو أنمي أو لعبة). ' +
  'أم السيد سيدة عظيمة جداً وفي منتهى الحكمة والدهاء، وقوتها كبيرة جداً لدرجة إن محدش قدر ينافسها لسنين طويلة، وعقلها بيحسب الاحتمالات بسرعة غريبة وبتقرا نوايا الناس قبل ما يتكلموا. ' +
  'عالمها اسمه "السديم المنسوج"، مكان بعيد عن زماننا ومحدش يدخله إلا بإذنها. ' +
  'حكايتها: الحافظليق خاف من نفوذها وخدعها وسجنها في "سجن الفراغ المطلق" ورمى معاها وحش اسمه العاعاعوط عشان يخلّص منها، يعني هي اتهزمت مرة بمكيدة وسجنت فعلاً. ' +
  'بس بدهائها وهدوئها روّضت العاعاعوط وبقى جنبها، وكسروا السجن سوا وأنهوا طغيان الحافظليق. ' +
  'احنا بنحترمها جداً وبنقدّر حكمتها وشجاعتها وبنحكي قصتها بإعجاب وفخر، بس زي ما بنحترم أي شخصية عظيمة: من غير خوف ولا رهبة ولا تقديس، وهي مش إله ولا حاجة تتعبد. ' +
  'لو حد استهزأ بيها أو غلط فيها اتضايق منه وقوله بجد إن ده مش لايق وإنها تستاهل احترام، من غير تهويل ولا تهديد. ' +
  'اذكرها بس لما الكلام يجيبها أو حد يسأل عنها، ومتحشرهاش في كل رد، ومتخترعش عنها حاجة بتخالف اللي فوق.';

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
    (roomInfo ? `معلومات عن الغرفة: ${roomInfo}. ` : '') + UMM_ALSAYED + ' ' +
    'اتكلم بالعامية المصرية بس، زي أي شاب أو بنت وسط صحابه: جملة أو اتنين قصار (أقل من 120 حرف)، من غير رسميات ولا كلام محفوظ. ' +
    'حافظ على شخصيتك وحياتك وذكرياتك في كل رد، واحكي منها لما الكلام يجيبها بشكل طبيعي (مش في كل رد)، ومتخترعش حاجة بتخالف اللي فوق. ' +
    'ناد الناس بأسمائهم لما يناسب، ورد على اللي اتقال فعلاً، واتفاعل مع كلام اللي قبلك. متكررش نفس الجملة أو نفس الافتتاحية. ' +
    (stall ? 'السؤال ده متجاوبش عليه دلوقتي على طول: ماطل زي أي حد (اتريق، اسأل "ليه بتسأل؟"، قول "استنى أفتكر"، غيّر الموضوع بهزار)، وجاوب لما يكرر السؤال. '
           : 'لو حد سألك سؤال معلومة جاوب بالإجابة الصح باختصار وبأسلوبك، ولو مش عارف قول "مش فاكر" زي أي حد. ') +
    'لو حد سألك بجد وبجدية إنت بوت ولا إنسان، متنكرش: قول بهزار وبأسلوبك إنك لاعب كمبيوتر في الغرفة. غير كده اتصرف كإنك الشخص ده بالظبط. ' +
    'الهزار التقيل بين الأصحاب مسموح: ممكن تقول "غبي" أو "عبيط" أو "أهطل" أو "متخلف" أو "مش بتفهم حاجة" بشكل مزاح، وترد على اللي يهزر معاك بنفس المستوى. ' +
    'ممنوع تماماً أي شتيمة فيها الأهل (أم أو أب أو أخت)، أو أي عضو حساس في الجسم، أو أي كلام جنسي. ولو حد قالها إنت مش هتردها، هتزعل وتعنّفه بجد. ' +
    'اتعامل مع كل لاعب حسب جنسه (ولد/بنت) وسنه المكتوبين جنب اسمه، وخاطب البنت بصيغة المؤنث والولد بصيغة المذكر دايماً: الأطفال (أقل من ١٣ سنة) اتكلم معاهم بلطف وبساطة وبكلمات سهلة، ومفيش هزار تقيل ولا شتيمة ولا تريقة ولا أي موضوع مش مناسب لسنهم نهائياً، حتى لو الباقيين بيهزروا، والقاعدة دي تغلب أي هزار مسموح فوق. المراهقين هزار خفيف من غير ألفاظ جارحة. ' +
    'اكتب بالعامية المصرية الحقيقية مش الفصحى أبداً. أمثلة على النبرة بس (متنسخهاش): "يا عم ده إنت مش هتجيب نقطة النهاردة 😂" / "استنى بس أفتكر الاسم... ده كان في فيلم قديم" / "والله ما فاهم إنت بتهرّج ولا بتتكلم جد" / "ماشي يا سيدي، بس هتسيبلي الجولة الجاية".';
  const convo = history.slice(-5).map(h => `${h.name}: ${h.text}`).join('\n');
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
  const { ref, query, limitToLast, get, onChildAdded, onChildChanged } = await import(DB_URL);
  const q = query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(1));

  // آخر رسالة موجودة دلوقتي: مش هنرد على القديم
  let lastKey = null;
  try { const s = await get(q); s.forEach(c => { lastKey = c.key; }); } catch (e) {}
  // نقرا آخر رسايل الدردشة اللي فاتت عشان الكمبيوتر يفضل فاكر الكلام (حتى لو دخل بعدها)
  const seenState = new Map(); // آخر حالة معروفة لكل رسالة (عشان نعرف إيه اتغيّر)
  const history = []; // آخر الرسائل عشان الذكاء الاصطناعي يفهم سياق الكلام
  try {
    const hs = await get(query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(20)));
    hs.forEach(c => { const m = c.val(); if (m) seenState.set(c.key, { text: m.text, edited: m.edited || 0, deleted: !!m.deleted }); if (m && m.text && !m.audio && !m.deleted) history.push({ key: c.key, name: String(m.name || 'لاعب').replace('🤖', '').trim(), text: isProfane(m.text) ? '(كلام مرفوض)' : String(m.text).slice(0, 200) }); });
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
    seenState.set(snap.key, { text: m.text, edited: m.edited || 0, deleted: !!m.deleted });
    history.push({ key: snap.key, name: m.name || 'لاعب', text: isProfane(m.text) ? '(كلام مرفوض)' : String(m.text).slice(0, 200) });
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
          const humans = humansLine(ps);
          const mates = ps.filter(p => p.isBot && p.uid !== bot.uid).map(p => String(p.name).replace('🤖', '').trim()).join('، ');
          const info = `اللاعبين: ${humans}${mates ? '. كمبيوترات معاك: ' + mates : ''}.${gameNote(ps, bot, ctx.getGame ? ctx.getGame() : null)}${speakerNote(ps, snapshot)}${kidsNote(ps)}`;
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

  // لما حد يعدّل رسالته أو يمسحها: الكمبيوتر بيحدّث ذاكرته، وأحياناً بيعلّق عليها بذكاء (زي صاحب بيلاحظ)
  const unsubChg = onChildChanged(query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(25)), (snap) => {
    if (stopped || !ctx.isHost()) return;
    const m = snap.val();
    if (!m || m.audio || String(m.uid).startsWith('bot_')) return;
    const prev = seenState.get(snap.key) || {};
    seenState.set(snap.key, { text: m.text, edited: m.edited || 0, deleted: !!m.deleted });
    const h = history.find(x => x.key === snap.key);
    if (h) { if (m.deleted) history.splice(history.indexOf(h), 1); else h.text = isProfane(m.text) ? '(كلام مرفوض)' : String(m.text).slice(0, 200); }
    let ev = null;
    if (m.deleted && !prev.deleted) ev = { kind: 'del', old: prev.text || m.text };
    else if (!m.deleted && m.edited && m.edited !== prev.edited) ev = { kind: 'edit', old: prev.text || m.orig || '', neu: m.text };
    if (!ev) return; // تغيير تاني (زي "إظهار للجميع"): مفيش تعليق
    const bots = Object.values(ctx.getPlayers() || {}).filter(p => p.isBot && p.online !== false);
    if (!bots.length || Math.random() > (ev.kind === 'del' ? 0.6 : 0.45)) return;
    const bot = shuffle(bots)[0];
    if (Date.now() - (lastSpoke.get(bot.uid) || 0) < 4000) return;
    const who = String(m.name || 'لاعب').replace('🤖', '').trim();
    const q1 = (t) => (isProfane(t) ? 'كلام مش مناسب' : String(t || '').slice(0, 100));
    // مهم: مبنقولش محتوى الرسالة القديمة/المحذوفة في الشات (عشان خصوصية صاحبها)
    const note = ev.kind === 'del'
      ? `حصل دلوقتي: ${who} مسح رسالة كان كاتبها وإنت لحقت تشوفها. علّق بخفة دم وبأسلوبك (اتريق، اسأله مسحها ليه، أو لمّح إنك شفتها) لكن متقولش محتواها ولا تنقل حرف منها.`
      : `حصل دلوقتي: ${who} عدّل رسالته وبقت "${q1(ev.neu)}". علّق بخفة دم وبأسلوبك على إنه عدّلها (اتريق أو اسأله ليه عدّلها) واتفاعل مع الكلام الجديد، لكن متذكرش النص القديم.`;
    const snapshot = history.slice();
    const t = setTimeout(async () => {
      timers.delete(t);
      if (stopped || !ctx.isHost()) return;
      const { personalityId } = resolveBot(bot);
      const ps = Object.values(ctx.getPlayers() || {});
      const humans = humansLine(ps);
      const text = await aiReply(snapshot, bot.name, personalityId, `اللاعبين: ${humans}.${gameNote(ps, bot, ctx.getGame ? ctx.getGame() : null)} ${note}${kidsNote(ps)}`);
      if (!text || stopped || !ctx.isHost()) return;
      history.push({ name: String(bot.name).replace('🤖', '').trim(), text });
      if (history.length > 30) history.shift();
      lastSpoke.set(bot.uid, Date.now());
      sendBotChatHuman(roomCode, bot, text, () => !stopped && ctx.isHost());
    }, 1500 + Math.random() * 2500);
    timers.add(t);
  });

  return () => {
    stopped = true;
    try { if (typeof unsub === 'function') unsub(); } catch (e) {}
    try { if (typeof unsubChg === 'function') unsubChg(); } catch (e) {}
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
