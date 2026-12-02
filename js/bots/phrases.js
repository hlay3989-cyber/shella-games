// بنوك جمل الكمبيوتر. الجملة بتتركب من: (بداية حسب الشخصية) + (جملة أساسية للموقف) + (ختام) + (إيموجي)،
// فبتطلع آلاف التركيبات المختلفة، وبنتجنب تكرار آخر جمل قالها نفس الكمبيوتر.

import { moderate } from './chatbrain.js';

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rnd(arr.length)];

// ---------- الجمل الأساسية لكل موقف ----------
const CORES = {
  greeting: ['أهلاً بيكم', 'سلام عليكم', 'جاهزين نلعب؟', 'أنا جيت يا شباب', 'الجو حلو النهاردة', 'إيه الأخبار؟', 'وصلت يا جماعة', 'مين جاهز للجولة؟', 'كنت مستنيكم', 'أنا معاكم', 'نورتوا الغرفة', 'يلا نشوف مين الأقوى'],
  farewell: ['همشي شوية وراجع', 'تصبحوا على خير', 'كان يوم حلو', 'سلام يا شباب', 'نكمل بعدين', 'استمتعت بلعبكم'],
  game_start: ['يلا نبدأ', 'أنا جاهز', 'ربنا يستر', 'اللعبة دي أنا بحبها', 'هنشوف مين الأقوى', 'خلونا نلعب بجد', 'يا رب تعدي على خير', 'ركزوا بقى', 'نبدأ بقى؟', 'جت لحظة اللعب', 'استعدوا يا جماعة', 'اللعبة دي هتبقى حلوة'],
  thinking: ['بفكر', 'لحظة بس', 'دي محتاجة تفكير', 'استنوا شوية', 'هممم', 'خليني أركز', 'السؤال ده تقيل شوية', 'أنا قربت أوصل', 'لسه بحلل', 'معلش هتأخر ثواني', 'ثانية واحدة', 'مش هتسرع'],
  confident: ['أنا متأكد من دي', 'دي معلوماتي العامة', 'دي سهلة', 'كنت عارفها', 'دي عليا', 'مفيش شك', 'أنا حاسس بيها', 'الإجابة واضحة', 'دي مش محتاجة تفكير', 'دي في الجيب', 'اختيار مضمون', 'عارفها من زمان'],
  unsure: ['مش متأكد خالص', 'إجابة صعبة أوي', 'أنا بخمّن بس', 'دي مش مضمونة', 'يا رب تطلع صح', 'والله ما أعرف', 'هجازف بس', 'عندي شك', 'مش فاكرها كويس', 'هاخدها بالبركة', 'ممكن أكون غلطان', 'كله بيتهيألي'],
  got_right: ['أيوه!', 'قلتلكم', 'دي سهلة', 'كنت متأكد', 'عدّت بحمد الله', 'نقطة ليا', 'جت على الهدف', 'الحمد لله جت صح', 'شفتوا؟', 'كده تمام', 'إجابة مظبوطة', 'كنت حاسس'],
  got_wrong: ['غلطت', 'إيه ده؟!', 'كنت متأكد بس طلعت لأ', 'معلش هعوضها', 'ضيعتها', 'لا مش كده', 'كانت قريبة', 'هركز أكتر المرة الجاية', 'حصلت لي', 'الغلطة غلطتي', 'ماشي هعدّيها', 'مش مصدق'],
  others_right: ['برافو عليك', 'حلوة منك', 'ماشاءالله', 'جت صح معاك', 'بتفهم إنت', 'كنت هقولها!', 'عندك حق', 'تمام كده', 'مستواك حلو', 'حسبتها صح'],
  others_wrong: ['معلش', 'قربت', 'قريبة بس لأ', 'هتعوضها', 'حصلت لي قبل كده', 'لا مش كده', 'بالتوفيق المرة الجاية', 'كنت هقول نفس الغلط', 'محصلش حاجة', 'حظ'],
  lead: ['أنا في المقدمة', 'ماشي كويس', 'الصدارة حلوة', 'متقلقوش عليا', 'سبقتكم', 'فرق النقاط حلو', 'مش هسيبها', 'خليكم ورايا', 'مكان حلو أنا فيه', 'كل حاجة ماشية تمام'],
  behind: ['لسه فاضل وقت', 'هعوضها', 'الجولة الجاية ليا', 'أنا بسخن بس', 'استنوني', 'مش هستسلم', 'أنا في الطريق', 'الفرق بسيط', 'لسه بدري', 'لسه مفيش حاجة خلصت'],
  win: ['كسبت!', 'أنا الأفضل', 'مفيش حد قدّي النهاردة', 'الحمد لله', 'لعبة حلوة', 'دي كانت جامدة', 'شكراً يا شباب', 'تعبت بس كسبت', 'فوز مستحق', 'لعبة تتحط في الذاكرة'],
  lose: ['مبروك للفايز', 'لعبة حلوة', 'هعوضها المرة الجاية', 'حقك عليا', 'خسرت بس استمتعت', 'كنت قريب', 'يلا الجولة الجاية', 'نكمل؟', 'هو ده الحظ', 'مبروك عليكم'],
  teasing: ['فين بقى؟', 'حد يلحقني', 'سهلة عليا', 'متتعبوش نفسكم', 'جاي وراكم', 'بسرعة كده؟', 'حاسس إني هكسب', 'لسه بدري عليكم', 'شكلكم متوترين', 'قولوا يا رب'],
  praise: ['لعبة حلوة منك', 'ماشاءالله عليك', 'بتلعب صح', 'تحية ليك', 'أحسنت', 'مستواك عالي', 'شغل نضيف', 'عاجبني أسلوبك', 'قدّرت اللعبة دي', 'مفيش كلام']
};

// مزاج كل موقف: up (إيجابي)، down (سلبي)، mid (عادي)
const MOOD = {
  greeting: 'up', game_start: 'up', confident: 'up', got_right: 'up', lead: 'up', win: 'up', teasing: 'up', praise: 'up',
  unsure: 'down', got_wrong: 'down', behind: 'down', lose: 'down',
  thinking: 'mid', farewell: 'mid', others_right: 'mid', others_wrong: 'mid'
};

// ---------- أسلوب كل شخصية ----------
// up/mid/down: كلمات بتتقال قبل الجملة (تعجب أو نداء بس، عشان تركب مع أي جملة).
// closers: ختام بيتحط في المواقف اللي بتناسبه بس. emoji: إيموجي حسب المزاج. p: احتمالات الاستخدام.
const CLOSER_OK = ['thinking', 'confident', 'lead', 'teasing', 'win', 'game_start'];

const STYLE = {
  funny: {
    up: ['الله!', 'يا جماعة،', 'هههه،', 'والله العظيم،', 'يا سلام،', 'بقولكم إيه،'],
    mid: ['استنوا بس،', 'يا ساتر،', 'طب اسمعوا،', 'يا جماعة،'],
    down: ['يا ساتر،', 'يا خبر!', 'هههه،', 'يا نهار أبيض،'],
    closers: ['وأنا بهزر', 'سيبوني أستمتع', 'والله أنا محترم'],
    emoji: { up: ['😂', '🤣', '😜', '😎'], mid: ['😅', '🙈', '🤪'], down: ['😅', '🙈', '🤦', '😭'] },
    p: { open: 0.55, close: 0.3, emoji: 0.8 }
  },
  serious: {
    up: ['بصراحة،', 'للأمانة،', 'بدون مبالغة،'],
    mid: ['لو سمحتم،', 'ركزوا،', 'بهدوء،'],
    down: ['للأسف،', 'بصراحة،', 'للأمانة،'],
    closers: ['وده تقديري.', 'وبس.', 'ودي وجهة نظري.'],
    emoji: { up: ['🧐'], mid: ['🧐'], down: ['🤨'] },
    p: { open: 0.5, close: 0.35, emoji: 0.15 }
  },
  adventurous: {
    up: ['يلا!', 'خدوها مني،', 'أنا رايح للآخر!', 'مفيش خوف،'],
    mid: ['يلا!', 'مفيش وقت،', 'سريعاً يا شباب،'],
    down: ['مفيش مشكلة،', 'ده جزء من اللعب،', 'هتتعوض،'],
    closers: ['وأنا مستعد!', 'وخلاص قررت', 'مفيش رجوع'],
    emoji: { up: ['🔥', '🚀', '💪', '😎', '⚡'], mid: ['🔥', '⚡'], down: ['💪', '😤'] },
    p: { open: 0.5, close: 0.3, emoji: 0.7 }
  },
  cautious: {
    up: ['بحذر،', 'على فكرة،', 'بهدوء كده،'],
    mid: ['استنوا شوية،', 'لحظة،', 'بحذر كده،'],
    down: ['أوه،', 'للأسف،', 'معلش،'],
    closers: ['والله أعلم', 'وخلينا نتأكد', 'بس مش مضمون'],
    emoji: { up: ['🤔', '🙂'], mid: ['🤔', '😬'], down: ['😬', '🙄'] },
    p: { open: 0.55, close: 0.4, emoji: 0.45 }
  },
  mischief: {
    up: ['هههه يا مساكين،', 'متقلقوش،', 'قولوا يا رب،', 'أنا شايفكم،'],
    mid: ['حد يلحقني،', 'بالراحة يا شباب،', 'أنا شايفكم،'],
    down: ['أوه،', 'طب استنوا،', 'هههه،'],
    closers: ['وانتوا شايفين', 'وبلاش حركات', 'وبالتوفيق ليكم'],
    emoji: { up: ['😈', '😏', '🤭', '😎'], mid: ['😏', '👀'], down: ['😤', '🙄'] },
    p: { open: 0.55, close: 0.3, emoji: 0.75 }
  },
  friendly: {
    up: ['بالتوفيق للكل،', 'يا حلوين،', 'يا شباب،'],
    mid: ['يا حلوين،', 'بالراحة علينا،'],
    down: ['معلش،', 'أوه،', 'محصلش حاجة،'],
    closers: ['وربنا يوفقنا كلنا', 'ومبسوط إني معاكم'],
    emoji: { up: ['😊', '💜', '🙏', '👏', '✨'], mid: ['😊', '🙂', '👍'], down: ['🙂', '💜', '😅'] },
    p: { open: 0.45, close: 0.3, emoji: 0.7 }
  }
};

// ---------- منع تكرار نفس الجملة ----------
const history = new Map(); // `${botKey}:${situation}` -> آخر الجمل
function remember(key, text) {
  const arr = history.get(key) || [];
  arr.push(text);
  if (arr.length > 8) arr.shift();
  history.set(key, arr);
}

STYLE.sarcastic = STYLE.mischief; STYLE.geek = STYLE.serious; STYLE.chill = STYLE.friendly; STYLE.competitive = STYLE.adventurous;

function compose(situation, personalityId) {
  const style = STYLE[personalityId] || STYLE.friendly;
  const mood = MOOD[situation] || 'mid';
  const core = pick(CORES[situation]);
  let out = core;
  if (Math.random() < style.p.open) out = `${pick(style[mood])} ${out}`;
  if (CLOSER_OK.includes(situation) && Math.random() < style.p.close) out = `${out} ${pick(style.closers)}`;
  if (Math.random() < style.p.emoji) out = `${out} ${pick(style.emoji[mood])}`;
  return out;
}

// جملة لموقف معين. botKey بيحفظ آخر جمل الكمبيوتر ده عشان متتكررش.
export function getPhrase(situation, personalityId = 'friendly', botKey = 'x') {
  if (!CORES[situation]) situation = 'thinking';
  const key = `${botKey}:${situation}`;
  const recent = history.get(key) || [];
  let text = compose(situation, personalityId);
  for (let i = 0; i < 8 && recent.includes(text); i++) text = compose(situation, personalityId);
  remember(key, text);
  return text;
}

// ---------- الرد على كلام اللاعبين ----------
function normalize(t) {
  return String(t).replace(/[\u064B-\u065F\u0670]/g, '').trim();
}

// بيرجّع { text, direct } لو في رد مناسب، أو null. direct = اتنادى باسمه (لازم يرد).
export function getReply(userText, botName, personalityId = 'friendly', botKey = 'x', userKey = 'u') {
  const text = normalize(userText);
  if (!text) return null;
  // أي شتيمة أو لفظ جنسي: رفض وتعنيف من غير ذكاء اصطناعي ولا ردود عادية
  const scold = moderate(text, userKey);
  if (scold) return { text: scold, direct: true, blocked: true };
  const style = STYLE[personalityId] || STYLE.friendly;
  const cleanName = String(botName).replace('🤖', '').trim();

  const direct = cleanName && text.includes(cleanName);
  let line = null;
  // نشيل اسم الكمبيوتر من الكلام عشان نفهم الباقي
  const rest = cleanName ? text.split(cleanName).join(' ').replace(/(^|\s)يا(\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,،:؟?!]+|[\s,،:]+$/g, '').trim() : text;
  // مفيش ردود جاهزة: الرد العادي من الذكاء الاصطناعي بس (لو مردش البوت يسكت)
  return { text: '', direct: !!direct };
}

// إحصائية للفحص: عدد التركيبات التقريبي
export function getPhraseStats() {
  let combos = 0;
  Object.keys(CORES).forEach(s => {
    const mood = MOOD[s];
    Object.values(STYLE).forEach(st => {
      combos += CORES[s].length * (1 + st[mood].length) * (1 + st.closers.length) * (1 + st.emoji[mood].length);
    });
  });
  return { situations: Object.keys(CORES).length, cores: Object.values(CORES).reduce((a, b) => a + b.length, 0), combos };
}

// للتوافق مع الكود القديم
export const PHRASES = CORES;
