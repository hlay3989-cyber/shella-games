import { navigate } from '../core/router.js';

export async function renderGames(root) {
  root.innerHTML = `
    <h1 class="page-title">الألعاب 🎮</h1>
    <p class="page-subtitle">اختار نوع الألعاب</p>
    <div class="menu-grid">
      <div class="menu-card" style="opacity:.8"><div class="menu-card-icon">🧸</div><div class="menu-card-title">ألعاب الأطفال</div><div class="menu-card-desc">قريباً: قلب الكروت، اضرب الخلد وغيرهم</div></div>
      <div class="menu-card" style="opacity:.8"><div class="menu-card-icon">🕵️</div><div class="menu-card-title">ألعاب الكبار</div><div class="menu-card-desc">قريباً: مافيا، شطرنج، العب مع سري</div></div>
    </div>
    <button class="btn btn-primary btn-block mt-lg" id="go-home">🎲 ابدأ غرفة دلوقتي</button>`;
  root.querySelector('#go-home').addEventListener('click', () => navigate('home'));
}
