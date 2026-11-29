export const PHRASES = {
  greetings: ['أهلاً بيكم', 'سلام عليكم', 'إيه الجمال ده', 'جاهزين نلعب؟', 'أنا جيت.. يلا بينا'],
  fib_thoughts: ['إجابة صعبة أوي', 'أنا عارفها بس مش هقول', 'هكتب إجابة تضحك', 'إيه الأسئلة الغريبة دي', 'يلا نخدعهم'],
  correct_guess: ['أنا متأكد من دي', 'سهلة أوي', 'دي معلوماتي العامة', 'كنت عارفها'],
  wrong_guess: ['غلطت', 'مين اللي جاوب كده', 'لا مش دي'],
  win: ['أنا الأفضل', 'سهلة زي شرب المية', 'مفيش حد يقدر عليا'],
  chat_reply: ['معاك', 'صح', 'لا مش فاهم', 'هههههه', 'الله ينور', 'أتفق معاك', 'إيه الكلام الكبير ده']
};

export function getPhrase(category) {
  const arr = PHRASES[category] || PHRASES.chat_reply;
  return arr[Math.floor(Math.random() * arr.length)];
}
