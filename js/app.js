import { initRouter, registerRoute } from './core/router.js';
import { renderHome } from './screens/home.js';
import { renderProfile } from './screens/profile.js';
import { renderRoom } from './screens/room.js';
import { renderHowto } from './screens/howto.js';

// اختبار سريع: تخطي Firebase وفتح الموقع مباشرة
console.log('اختبار: بنفتح الموقع من غير Firebase');

document.getElementById('app-loading').hidden = true;
document.getElementById('app').hidden = false;

registerRoute('home', renderHome);
registerRoute('profile', renderProfile);
registerRoute('room', renderRoom);
registerRoute('howto', renderHowto);

initRouter().catch(err => {
  console.error(err);
  alert('مشكلة في الراوتر: ' + err.message);
});
