import { COUNTRIES } from './banks/countries.js';

// دالة لتوليد سؤال عشوائي مع إجابات مقنعة
export function generateQuestion(difficulty = 'medium', usedIds = []) {
  // فلترة الأسئلة اللي اتسألت قبل كده
  const available = COUNTRIES.filter(c => !usedIds.includes(c.name));
  
  // لو خلصوا، بنصفر القايمة ونبدأ من جديد
  if (available.length < 4) usedIds = []; 

  const pool = available.length >= 4 ? available : COUNTRIES;
  
  // اختيار الدولة الصح
  const correctItem = pool[Math.floor(Math.random() * pool.length)];
  const id = correctItem.name;

  // توليد إجابات غلط من نفس القارة لو أمكن (عشان تكون مقنعة)
  let wrongPool = pool.filter(c => c.capital !== correctItem.capital && c.continent === correctItem.continent);
  if (wrongPool.length < 3) {
    wrongPool = pool.filter(c => c.capital !== correctItem.capital);
  }

  // خلط الإجابات الغلط واختيار 3
  const shuffledWrong = wrongPool.sort(() => 0.5 - Math.random()).slice(0, 3);

  const options = [correctItem.capital, ...shuffledWrong.map(c => c.capital)].sort(() => 0.5 - Math.random());

  return {
    id,
    text: `إيه هي عاصمة ${correctItem.name}؟`,
    correct: correctItem.capital,
    options,
    category: 'جغرافيا',
    difficulty
  };
}

// نولد بيانات اللعبة بناءً على الأسئلة المطلوبة
export function generateQuestionsBatch(count, difficulty, usedIds) {
  const questions = [];
  let localUsed = [...usedIds];
  for (let i = 0; i < count; i++) {
    const q = generateQuestion(difficulty, localUsed);
    questions.push(q);
    localUsed.push(q.id);
  }
  return { questions, newUsedIds: localUsed };
      }
