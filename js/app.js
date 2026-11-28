// اختبار سريع جداً
console.log("app.js اشتغل");

// بنخفي شاشة التحميل
document.getElementById('app-loading').style.display = 'none';
document.getElementById('app').removeAttribute('hidden');

// بنكتب رسالة نجاح
document.getElementById('screen').innerHTML = `
  <div style="text-align:center; padding:50px; color:white;">
    <h1 style="color:#4ade80; font-size: 24px;">✅ الملف شغال تمام!</h1>
    <p style="margin-top: 10px;">المشكلة كانت في استدعاء ملف تاني من جواه (مش موجود أو فيه غلطة).</p>
  </div>
`;
