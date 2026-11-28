// =============================================
// شاشة التعليمات
// =============================================

import { navigate } from '../core/router.js';

export async function renderHowto(root) {
  root.innerHTML = `
    <h1 class="page-title">إزاي نلعب؟</h1>
    <p class="page-subtitle">كل حاجة تحتاج تعرفها في 30 ثانية</p>
    
    <div class="card">
      <h2 class="section-title">🎲 اعمل غرفة</h2>
      <p class="small muted">اضغط "اعمل غرفة" من الرئيسية. هيطلعلك كود من 4 حروف/أرقام. ابعت الكود لأصحابك على واتساب أو أي مكان.</p>
    </div>
    
    <div class="card">
      <h2 class="section-title">🚪 ادخل غرفة</h2>
      <p class="small muted">معاك كود؟ اضغط "ادخل غرفة" واكتبه. هتلاقي نفسك وسط الشلة.</p>
    </div>
    
    <div class="card">
      <h2 class="section-title">👑 صاحب الغرفة</h2>
      <p class="small muted">اللي عمل الغرفة هو اللي بيتحكم: يبدأ اللعبة، يضيف كمبيوتر، يوقف اللعبة، يطرد لاعب. لو خرج، أقدم لاعب بشري متصل ياخد مكانه تلقائياً.</p>
    </div>
    
    <div class="card">
      <h2 class="section-title">🕹️ إزاي تبدأ اللعبة؟</h2>
      <p class="small muted">الكل يصوّت على اللعبة اللي عايزينها. الأعلى أصواتاً يبدأ. لو تعادل، فيه نرد بيختار. بعد ما كل واحد يجهز، فيه عد تنازلي 5 ثواني وتبدأ.</p>
    </div>
    
    <div class="card">
      <h2 class="section-title">🏆 النقاط</h2>
      <p class="small muted">كل لعبة بتدّي نقاط حسب الأداء. النقاط بتتجمع في بروفايلك الدائم ومابتمسحش أبداً.</p>
    </div>
    
    <div class="card">
      <h2 class="section-title">📱 زرار الرجوع</h2>
      <p class="small muted">زرار الرجوع في الموبايل بيسألك قبل ما تخرج من الغرفة أو اللعبة. مفيش قلق.</p>
    </div>
    
    <button class="btn btn-primary btn-lg btn-block mt-lg" id="btn-back">فهمت، رجّعني</button>
  `;
  
  root.querySelector('#btn-back').addEventListener('click', () => {
    navigate('home');
  });
}
