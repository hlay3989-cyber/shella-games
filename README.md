# ألعاب شيلا 🎲

موقع ألعاب جماعية أونلاين للأصحاب. اتعمل بـ HTML + CSS + JavaScript بس، بيشتغل على GitHub Pages مجاناً، والباك إند Firebase (خطة Spark المجانية).

## خطوات التشغيل (من الموبايل)

### 1. تفعيل Anonymous Auth
- افتح Firebase Console → Authentication → Sign-in method → Anonymous → فعّلها → Save

### 2. تفعيل Firestore
- Firestore Database → Create Database → **Production mode** → فعّلها
- انسخ محتوى `firestore.rules` → تبويب Rules → الصق → Publish

### 3. تفعيل Realtime Database
- من القايمة: Build → Realtime Database → Create Database
- المنطقة: **europe-west1**
- الوضع: **Locked mode** → Enable
- تبويب Rules → الصق محتوى `database.rules.json` → Publish

### 4. الرفع على GitHub Pages
1. اعمل ريبو جديد اسمه `shella-games` على حسابك `hlay3989-cyber`.
2. **مهم جداً**: اقفل الترجمة التلقائية في المتصفح قبل الرفع (عشان أسماء الملفات ما تتبوظش).
3. ارفع كل الملفات والمجلدات بالهيكل اللي فوق بالظبط.
4. من Settings → Pages → Source: **Deploy from a branch** → Branch: **main** → Folder: **/ (root)** → Save.
5. استنى دقيقة، الموقع هيبقى على: `https://hlay3989-cyber.github.io/shella-games/`

## تقدير استهلاك Firebase المجاني
- **Firestore**: كل لاعب بيكتب مرة واحدة عند إنشاء/تعديل البروفايل. قراءة البروفايل لما يدخل. تقديرياً يقدر يستحمل **~1000 لاعب فريد يومياً** (50 ألف قراءة / 20 ألف كتابة).
- **Realtime Database**: حد 100 اتصال متزامن مجاني، 1 جيجا تخزين، 10 جيجا تحميل شهرياً. يقدر يستحمل **~15-20 غرفة نشطة في نفس الوقت** بسهولة.
- **ميزة**: الغرف بتتمسح تلقائياً لما تفضل فاضية.

## ملاحظات صريحة
- النقاط بتتحسب في المتصفح، فممكن نظرياً حد يغش. مقبول لشلة أصحاب.
- مفيش Cloud Functions (مش متاحة في الخطة المجانية) — كل الحسابات في المتصفح.

## شجرة الملفات
