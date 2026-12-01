// محرك الأسئلة: بيولّد أسئلة من 3 مصادر:
//  1) بنك أسئلة ثابتة (banks/general-*.js)
//  2) قوالب من جداول بيانات (دول: عواصم، عملات، لغات، أعلام، قارات)
//  3) أسئلة حسبة ومتواليات أرقام (بتتولد من جديد كل مرة)
// ومحدش بيشوف نفس السؤال تاني لحد ما البنك يخلص (بنحفظ اللي اتسأل في الجهاز).
// الشكل اللي بيرجعه ثابت: { id, text, correct, options, category, difficulty }
// وكل الإجابات نصوص، والصح دايماً واحد من الـ4 اختيارات.

import { WORLD, CONTINENTS, flagOf } from './banks/world.js';
import { BANK_1 } from './banks/general-1.js';
import { BANK_2 } from './banks/general-2.js';
// لما نضيف بنوك جديدة: نعمل import لها هنا ونضيفها في BANKS تحت.

const BANKS = { g1: BANK_1, g2: BANK_2 };

const LS_KEY = 'shella_seen_questions_v1';
const MAX_SEEN = 4000;

// ---------- أدوات صغيرة ----------
const rnd = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rnd(arr.length)];
const int = (a, b) => a + rnd(b - a + 1);

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const LEVELS = { easy: 1, medium: 2, hard: 3 };
const levelOf = (difficulty) => LEVELS[difficulty] || 2;
const nameOf = (lvl) => (lvl === 1 ? 'easy' : lvl === 3 ? 'hard' : 'medium');

// المستوى اللي هنسحب منه: بنوزع الاحتمالات عشان مفيش مستوى واحد بس
function sampleLevel(difficulty) {
  const table = { easy: [1, 1, 1, 2], medium: [1, 2, 2, 2, 3], hard: [2, 3, 3, 3] };
  return pick(table[difficulty] || table.medium);
}

// ---------- اللي اتسأل قبل كده (في الجهاز) ----------
function loadSeen() {
  try { return new Set(JSON.parse(localStorage.getItem(LS_KEY) || '[]')); } catch (e) { return new Set(); }
}
function saveSeen(set) {
  try {
    let arr = [...set];
    if (arr.length > MAX_SEEN) arr = arr.slice(arr.length - MAX_SEEN);
    localStorage.setItem(LS_KEY, JSON.stringify(arr));
  } catch (e) {}
}
export function markSeen(id) {
  const s = loadSeen(); s.add(id); saveSeen(s);
}
export function resetSeen() {
  try { localStorage.removeItem(LS_KEY); } catch (e) {}
}

// ---------- بناء اختيارات سليمة (4 مختلفين والصح فيهم) ----------
function buildOptions(correct, distractors) {
  const uniq = [...new Set(distractors.map(String))].filter(d => d !== String(correct));
  const wrong = shuffle(uniq).slice(0, 3);
  if (wrong.length < 3) return null;
  return shuffle([String(correct), ...wrong]);
}

function makeQuestion(id, text, correct, options, category, lvl) {
  if (!options) return null;
  return { id, text, correct: String(correct), options, category, difficulty: nameOf(lvl) };
}

// ---------- 1) الأسئلة الثابتة ----------
const STATIC = [];
Object.entries(BANKS).forEach(([bankId, bank]) => {
  bank.forEach((q, i) => {
    STATIC.push({ id: `${bankId}:${i}`, text: q[0], correct: q[1], wrong: q[2], category: q[3], lvl: q[4] });
  });
});

function fromStatic(difficulty, seen) {
  const lvl = sampleLevel(difficulty);
  let pool = STATIC.filter(q => q.lvl === lvl && !seen.has(q.id));
  if (pool.length === 0) pool = STATIC.filter(q => !seen.has(q.id));
  if (pool.length === 0) return null;
  const q = pick(pool);
  return makeQuestion(q.id, q.text, q.correct, buildOptions(q.correct, q.wrong), q.category, q.lvl);
}

// ---------- 2) قوالب الدول ----------
// الدول اللي تناسب المستوى المطلوب
function worldPool(difficulty) {
  if (difficulty === 'easy') return WORLD.filter(c => c[6] === 1);
  if (difficulty === 'hard') return WORLD.filter(c => c[6] >= 2);
  return WORLD.filter(c => c[6] <= 2);
}

// الاختيارات الغلط: بنفضّل دول من نفس القارة (أكتر إقناعاً)
function distractorsFrom(item, idx) {
  const same = WORLD.filter(c => c !== item && c[2] === item[2] && c[idx]).map(c => c[idx]);
  const others = WORLD.filter(c => c !== item && c[2] !== item[2] && c[idx]).map(c => c[idx]);
  return [...shuffle(same), ...shuffle(others)].filter(v => v !== item[idx]);
}

const WORLD_KINDS = {
  capital: (c) => ({
    id: `w:cap:${c[0]}`, cat: 'جغرافيا',
    text: `إيه هي عاصمة ${c[0]}؟`, correct: c[1], wrong: distractorsFrom(c, 1)
  }),
  country_of_capital: (c) => ({
    id: `w:coc:${c[0]}`, cat: 'جغرافيا',
    text: `${c[1]} هي عاصمة أنهي دولة؟`, correct: c[0],
    wrong: [...shuffle(WORLD.filter(x => x !== c && x[2] === c[2])), ...shuffle(WORLD.filter(x => x !== c && x[2] !== c[2]))].map(x => x[0])
  }),
  currency: (c) => ({
    id: `w:cur:${c[0]}`, cat: 'ثقافة عامة',
    text: `إيه هي عملة ${c[0]}؟`, correct: c[3], wrong: distractorsFrom(c, 3)
  }),
  language: (c) => c[4] ? ({
    id: `w:lang:${c[0]}`, cat: 'ثقافة عامة',
    text: `إيه اللغة الأساسية اللي بيتكلموا بيها في ${c[0]}؟`, correct: c[4],
    wrong: [...new Set(WORLD.map(x => x[4]).filter(l => l && l !== c[4]))]
  }) : null,
  flag: (c) => ({
    id: `w:flag:${c[0]}`, cat: 'جغرافيا',
    text: `ده علم أنهي دولة؟ ${flagOf(c[5])}`, correct: c[0],
    wrong: [...shuffle(WORLD.filter(x => x !== c && x[2] === c[2])), ...shuffle(WORLD.filter(x => x !== c && x[2] !== c[2]))].map(x => x[0])
  }),
  continent: (c) => (c[0] === 'روسيا' || c[0] === 'تركيا') ? null : ({
    id: `w:cont:${c[0]}`, cat: 'جغرافيا',
    text: `${c[0]} موجودة في أنهي قارة؟`, correct: c[2], wrong: CONTINENTS.filter(x => x !== c[2])
  })
};
// أوزان: اللغات (العربية متكررة) والقارات أخف شوية
const WORLD_WEIGHTS = ['capital', 'capital', 'country_of_capital', 'currency', 'flag', 'flag', 'continent', 'language'];

function fromWorld(difficulty, seen) {
  const lvlFor = LEVELS[difficulty] || 2;
  const pool = worldPool(difficulty);
  for (let t = 0; t < 14; t++) {
    const kind = pick(WORLD_WEIGHTS);
    const c = pick(pool);
    const spec = WORLD_KINDS[kind](c);
    if (!spec || seen.has(spec.id)) continue;
    const q = makeQuestion(spec.id, spec.text, spec.correct, buildOptions(spec.correct, spec.wrong), spec.cat, lvlFor);
    if (q) return q;
  }
  return null;
}

// ---------- 3) حسبة ومتواليات ----------
function numberOptions(correct) {
  const c = Number(correct);
  const cand = [c + 1, c - 1, c + 2, c - 2, c + 10, c - 10, c + 5, c - 5, c + 20, c - 20, Math.round(c * 1.1), Math.round(c * 0.9)]
    .filter(n => n > 0 && n !== c);
  return buildOptions(String(c), shuffle(cand).slice(0, 6).map(String));
}

function arithmetic(difficulty) {
  let text, ans;
  if (difficulty === 'easy') {
    const a = int(10, 99), b = int(10, 99);
    if (Math.random() < 0.5) { text = `كام يساوي ${a} + ${b}؟`; ans = a + b; }
    else { const x = Math.max(a, b), y = Math.min(a, b); text = `كام يساوي ${x} - ${y}؟`; ans = x - y; }
  } else if (difficulty === 'hard') {
    if (Math.random() < 0.5) {
      const a = int(12, 25), b = int(6, 15), c = int(10, 99);
      text = `كام يساوي (${a} × ${b}) + ${c}؟`; ans = a * b + c;
    } else { const n = int(13, 30); text = `كام يساوي ${n} × ${n}؟`; ans = n * n; }
  } else {
    if (Math.random() < 0.6) { const a = int(6, 19), b = int(3, 12); text = `كام يساوي ${a} × ${b}؟`; ans = a * b; }
    else {
      const p = pick([10, 20, 25, 50]), base = pick([40, 60, 80, 120, 200, 400]);
      text = `كام يساوي ${p}% من ${base}؟`; ans = (p * base) / 100;
    }
  }
  return makeQuestion(`ar:${text}`, text, ans, numberOptions(ans), 'أرقام', levelOf(difficulty));
}

function sequence(difficulty) {
  let terms = [], next;
  const kind = difficulty === 'hard' ? pick(['quad', 'geo', 'fib']) : difficulty === 'easy' ? 'add' : pick(['add', 'geo']);
  if (kind === 'add') {
    const s = int(1, 20), d = int(2, 9);
    terms = [0, 1, 2, 3].map(i => s + d * i); next = s + d * 4;
  } else if (kind === 'geo') {
    const s = int(1, 4), r = pick([2, 3]);
    terms = [0, 1, 2, 3].map(i => s * r ** i); next = s * r ** 4;
  } else if (kind === 'quad') {
    const s = int(1, 5);
    terms = [0, 1, 2, 3].map(i => s + (i + 1) ** 2); next = s + 25;
  } else {
    const a = int(1, 3), b = int(2, 5);
    const t = [a, b]; for (let i = 2; i < 5; i++) t.push(t[i - 1] + t[i - 2]);
    terms = t.slice(0, 4); next = t[4];
  }
  const text = `إيه الرقم الجاي في المتوالية دي: ${terms.join('، ')}، ؟`;
  return makeQuestion(`seq:${terms.join(',')}`, text, next, numberOptions(next), 'أرقام', levelOf(difficulty));
}

function fromMath(difficulty) {
  return Math.random() < 0.65 ? arithmetic(difficulty) : sequence(difficulty);
}

// بحث كامل (مش عشوائي): كل الأسئلة الثابتة والأسئلة اللي بتتركب من الجداول وماتسألتش لسه
function anyUnseen(seen) {
  const all = [];
  STATIC.forEach(q => { if (!seen.has(q.id)) all.push(() => makeQuestion(q.id, q.text, q.correct, buildOptions(q.correct, q.wrong), q.category, q.lvl)); });
  WORLD.forEach(c => {
    Object.keys(WORLD_KINDS).forEach(kind => {
      const spec = WORLD_KINDS[kind](c);
      if (spec && !seen.has(spec.id)) all.push(() => makeQuestion(spec.id, spec.text, spec.correct, buildOptions(spec.correct, spec.wrong), spec.cat, c[6]));
    });
  });
  while (all.length) {
    const i = rnd(all.length);
    const q = all[i]();
    if (q) return q;
    all.splice(i, 1);
  }
  return null;
}

// ---------- الدالة الرئيسية ----------
// difficulty: 'easy' | 'medium' | 'hard'
// usedIds: أرقام أسئلة اتسألت في الغرفة دي (تتضاف على اللي محفوظ في الجهاز)
// opts.noMath: بدون أسئلة حسبة ومتواليات (للألعاب اللي اللاعب بيكتب فيها إجابة كدابة زي فبركها)
export function generateQuestion(difficulty = 'medium', usedIds = [], opts = {}) {
  const diff = LEVELS[difficulty] ? difficulty : 'medium';
  const seen = loadSeen();
  (usedIds || []).forEach(id => seen.add(id));

  // الأسئلة الثابتة أكتر، وبعدها الدول، والحسبة أقل شوية
  const sources = [fromStatic, fromStatic, fromStatic, fromStatic, fromWorld, fromWorld, fromWorld, opts.noMath ? fromWorld : fromMath];
  for (let t = 0; t < 16; t++) {
    const q = pick(sources)(diff, seen);
    if (q && !seen.has(q.id)) { seen.add(q.id); saveSeen(seen); return q; }
  }
  // لو العشوائي ملقاش حاجة: بنفتش على أي سؤال لسه ماتسألش، وبعدين الحسبة
  const left = anyUnseen(seen);
  if (left) { seen.add(left.id); saveSeen(seen); return left; }
  for (let t = 0; t < 40 && !opts.noMath; t++) {
    const q = fromMath(diff);
    if (q && !seen.has(q.id)) { seen.add(q.id); saveSeen(seen); return q; }
  }

  // البنك خلص بالنسبة للجهاز ده: نبدأ من الأول (نخلطه تاني)
  resetSeen();
  const fresh = new Set(usedIds || []);
  for (let t = 0; t < 16; t++) {
    const q = pick(sources)(diff, fresh);
    if (q) { saveSeen(new Set([q.id])); return q; }
  }
  return opts.noMath ? fromWorld(diff, new Set()) : arithmetic(diff);
}

// نولد مجموعة أسئلة مرة واحدة
export function generateQuestionsBatch(count, difficulty, usedIds) {
  const questions = [];
  const localUsed = [...(usedIds || [])];
  for (let i = 0; i < count; i++) {
    const q = generateQuestion(difficulty, localUsed);
    questions.push(q);
    localUsed.push(q.id);
  }
  return { questions, newUsedIds: localUsed };
}

// إحصائيات (للفحص): كام سؤال ثابت وكام تركيبة من الجداول
export function getBankStats() {
  const byCategory = {};
  STATIC.forEach(q => { byCategory[q.category] = (byCategory[q.category] || 0) + 1; });
  const tableQuestions = WORLD.length * 6 - WORLD.filter(c => !c[4]).length;
  return { staticQuestions: STATIC.length, tableQuestions, byCategory };
}
