export const PERSONALITIES = {
  funny: { name: 'مرح', delay: [1000, 3000], accuracy: 0.6, chatChance: 0.7, emoji: '😂' },
  serious: { name: 'جدي', delay: [2000, 4000], accuracy: 0.85, chatChance: 0.3, emoji: '🧐' },
  aggressive: { name: 'مشاغب', delay: [500, 1500], accuracy: 0.7, chatChance: 0.8, emoji: '😈' },
  cautious: { name: 'حذر', delay: [3000, 5000], accuracy: 0.8, chatChance: 0.4, emoji: '🤔' },
  random: { name: 'عشوائي', delay: [1000, 5000], accuracy: 0.5, chatChance: 0.5, emoji: '🤪' }
};

// دالة بتجيب شخصية عشوائية
export function getRandomPersonality() {
  const keys = Object.keys(PERSONALITIES);
  const key = keys[Math.floor(Math.random() * keys.length)];
  return { id: key, ...PERSONALITIES[key] };
}
