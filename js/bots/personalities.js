// شخصيات الكمبيوتر ومستوياته. كل كمبيوتر ليه شخصية ثابتة ومستوى (القائد يقدر يغيّره).
// الشخصية بتأثر على: سرعة الرد، كثرة الكلام في الدردشة، الجرأة، وأسلوب الكلام (في phrases.js).
// المستوى بيأثر على: دقة الإجابات وسرعة التفكير.

export const PERSONALITIES = {
  funny:       { name: 'مرح',   emoji: '😂', color: '#f59e0b', speed: 0.9,  chat: 0.65, accMod: -0.05, risk: 0.4 },
  serious:     { name: 'جدي',   emoji: '🧐', color: '#64748b', speed: 1.1,  chat: 0.25, accMod: 0.05,  risk: 0.2 },
  adventurous: { name: 'مغامر', emoji: '🔥', color: '#ef4444', speed: 0.8,  chat: 0.5,  accMod: -0.02, risk: 0.9 },
  cautious:    { name: 'حذر',   emoji: '🤔', color: '#0ea5e9', speed: 1.35, chat: 0.3,  accMod: 0.03,  risk: 0.1 },
  mischief:    { name: 'مشاغب', emoji: '😈', color: '#a855f7', speed: 0.85, chat: 0.7,  accMod: -0.03, risk: 0.6 },
  friendly:    { name: 'ودود',  emoji: '😊', color: '#22c55e', speed: 1.0,  chat: 0.5,  accMod: 0,     risk: 0.3 },
  sarcastic:   { name: 'ساخر',  emoji: '😒', color: '#ec4899', speed: 0.95, chat: 0.6,  accMod: -0.02, risk: 0.5 },
  geek:        { name: 'دحيح',  emoji: '🤓', color: '#06b6d4', speed: 1.15, chat: 0.45, accMod: 0.07,  risk: 0.15 },
  chill:       { name: 'رايق',  emoji: '😎', color: '#84cc16', speed: 1.25, chat: 0.4,  accMod: -0.04, risk: 0.35 },
  competitive: { name: 'منافس', emoji: '🏆', color: '#f97316', speed: 0.85, chat: 0.55, accMod: 0.03,  risk: 0.7 }
};

// acc: احتمال الإجابة الصح، delay: وقت التفكير بالمللي ثانية، noise: حجم الغلط في التخمين الرقمي
export const LEVELS = {
  easy:   { name: 'سهل',   acc: 0.45, delay: [3000, 7000], noise: 0.35 },
  medium: { name: 'متوسط', acc: 0.65, delay: [2000, 5000], noise: 0.20 },
  hard:   { name: 'صعب',   acc: 0.82, delay: [1200, 3500], noise: 0.10 },
  genius: { name: 'عبقري', acc: 0.93, delay: [800, 2400],  noise: 0.04 }
};
export const LEVEL_ORDER = ['easy', 'medium', 'hard', 'genius'];

// أسماء بشرية للكمبيوتر (كل اسم 7 حروف أو أقل)
export const BOT_NAMES = [
  'سامي', 'نورا', 'كريم', 'ليلى', 'حسن', 'منى', 'طارق', 'هدى', 'يوسف', 'سلمى',
  'عمرو', 'دينا', 'مصطفى', 'رنا', 'أيمن', 'ياسمين', 'خالد', 'آية', 'إسلام', 'مي',
  'هشام', 'نهى', 'وليد', 'سارة', 'شادي', 'هبة', 'باسم', 'ريم', 'تامر', 'علا'
];

export function hashStr(s) {
  let h = 0;
  for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) >>> 0;
  return h;
}

// بيجيب شخصية ومستوى أي كمبيوتر (لو القديم ماعندوش، بنحدده من الـ uid بتاعه عشان يفضل ثابت)
export function resolveBot(bot) {
  const ids = Object.keys(PERSONALITIES);
  const personalityId = PERSONALITIES[bot?.personality] ? bot.personality : ids[hashStr(bot?.uid || 'x') % ids.length];
  const levelId = LEVELS[bot?.level] ? bot.level : 'medium';
  return { personalityId, personality: PERSONALITIES[personalityId], levelId, level: LEVELS[levelId] };
}

// بيعمل بيانات كمبيوتر جديد باسم مختلف عن الموجودين
import { CHARACTERS } from './characters.js';

export function makeBot(takenNames = [], takenPersonalities = []) {
  // الأول: شخصية كاملة من العشرة اللي لسه محدش واخدها
  const takenSet = new Set(takenNames.map(n => String(n).replace('🤖', '').trim()));
  const freeChars = CHARACTERS.filter(c => !takenSet.has(c.name));
  if (freeChars.length) {
    const c = freeChars[Math.floor(Math.random() * freeChars.length)];
    return { name: `🤖 ${c.name}`, personality: c.personality, level: 'medium', color: PERSONALITIES[c.personality].color };
  }
  const taken = new Set(takenNames.map(n => String(n).replace('🤖', '').trim()));
  const free = BOT_NAMES.filter(n => !taken.has(n));
  const base = (free.length ? free : BOT_NAMES)[Math.floor(Math.random() * (free.length || BOT_NAMES.length))];
  const ids = Object.keys(PERSONALITIES);
  // نفضّل شخصية محدش واخدها، عشان الكمبيوترات يبقوا مختلفين عن بعض
  const freeP = ids.filter(i => !takenPersonalities.includes(i));
  const pool = freeP.length ? freeP : ids;
  const personality = pool[Math.floor(Math.random() * pool.length)];
  return { name: `🤖 ${base}`, personality, level: 'medium', color: PERSONALITIES[personality].color };
}
