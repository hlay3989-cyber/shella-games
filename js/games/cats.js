// بيانات التصنيفات للألعاب اللي بتبدأ باتفاق على تصنيف (خمّن اللي معاه + الجاسوس).
// كل حاجة ليها "خصائص" (tags)، وكل سؤال بيتجاوب عليه تلقائي (نعم/لا) من خصائص الحاجة.
// لو ضفت حاجة جديدة لازم خصائصها تفرّقها عن الباقي (فيه فحص بيتأكد من ده وقت التطوير).

export const CATS = {
  appliances: {
    name: 'أجهزة كهربائية', icon: '🔌',
    questions: [
      ['kitchen', 'بنستخدمه في المطبخ؟'], ['heat', 'بيسخّن؟'], ['cool', 'بيبرّد؟'], ['screen', 'ليه شاشة؟'],
      ['sound', 'بيطلع صوت؟'], ['big', 'حجمه كبير؟'], ['battery', 'بيتشحن (بطارية)؟'], ['wall', 'بيتعلق على الحيط؟'],
      ['water', 'بيتعامل مع المية؟'], ['spin', 'فيه حاجة بتلف؟'], ['fun', 'للتسلية والترفيه؟'], ['clean', 'للتنضيف؟']
    ],
    items: [
      ['ثلاجة', 'kitchen cool big'], ['غسالة', 'big water spin clean'], ['تلفزيون', 'screen sound big wall fun'],
      ['مكواة', 'heat water'], ['مروحة', 'cool spin'], ['تكييف', 'cool big wall'], ['ميكروويف', 'kitchen heat spin'],
      ['خلاط', 'kitchen spin sound'], ['سخان', 'heat water big wall'], ['مكنسة كهربا', 'clean sound spin'],
      ['راديو', 'sound fun'], ['كمبيوتر', 'screen sound fun'], ['موبايل', 'screen sound battery fun'],
      ['سشوار', 'heat spin sound'], ['بوتجاز', 'kitchen heat big'], ['غلاية', 'kitchen heat water'],
      ['سماعة', 'sound battery fun'], ['عصارة', 'kitchen spin water']
    ]
  },
  furniture: {
    name: 'أثاث', icon: '🛋️',
    questions: [
      ['bed', 'بتنام عليه؟'], ['sit', 'بنقعد عليه؟'], ['store', 'بنخزّن فيه حاجات؟'], ['wood', 'غالباً من الخشب؟'],
      ['big', 'حجمه كبير؟'], ['legs', 'ليه رجول؟'], ['wall', 'بيتعلق على الحيط؟'], ['cloth', 'فيه قماش؟'],
      ['glass', 'فيه زجاج أو مرايا؟'], ['living', 'بتلاقيه في الصالون؟'], ['bedroom', 'بتلاقيه في أوضة النوم؟'], ['eat', 'بنحط عليه أكل أو حاجات؟']
    ],
    items: [
      ['سرير', 'bed wood big legs bedroom'], ['دولاب', 'store wood big bedroom'], ['كرسي', 'sit wood legs'],
      ['ترابيزة', 'wood legs eat living'], ['كنبة', 'sit bed cloth big living'], ['مكتب', 'store wood legs eat'],
      ['مرايا', 'glass wall bedroom'], ['سجادة', 'cloth big living'], ['ستارة', 'cloth wall living'],
      ['رف', 'store wood wall'], ['تسريحة', 'store wood glass bedroom legs'], ['كومودينو', 'store wood bedroom'],
      ['مكتبة', 'store wood big living'], ['فوتيه', 'sit cloth legs living'], ['سفرة', 'wood big legs eat'],
      ['نيش', 'store wood glass big living'], ['مرتبة', 'bed cloth bedroom'], ['بوفيه', 'store wood big eat']
    ]
  },
  food: {
    name: 'أكل', icon: '🍽️',
    questions: [
      ['sweet', 'طعمه حلو؟'], ['salty', 'طعمه مالح؟'], ['cooked', 'بيتطبخ أو بيتسوّى؟'], ['cold', 'بيتاكل بارد؟'],
      ['meat', 'فيه لحمة أو فراخ أو سمك؟'], ['veg', 'فيه خضار أو فاكهة؟'], ['spoon', 'بنأكله بالمعلقة؟'], ['breakfast', 'بنأكله في الفطار؟'],
      ['egypt', 'أكلة مصرية أصلية؟'], ['fried', 'بيتقلي؟'], ['bread', 'فيه عيش أو عجين؟'], ['hand', 'بنأكله بإيدينا؟']
    ],
    items: [
      ['فول', 'salty cooked spoon breakfast egypt'], ['طعمية', 'salty cooked fried breakfast egypt hand'],
      ['كشري', 'salty cooked spoon egypt'], ['ملوخية', 'salty cooked veg spoon egypt'],
      ['محشي', 'salty cooked veg egypt'], ['فراخ مشوية', 'salty cooked meat hand'],
      ['سمك مقلي', 'salty cooked meat fried hand'], ['بيتزا', 'salty cooked bread hand'],
      ['برجر', 'salty cooked meat bread hand'], ['كنافة', 'sweet cooked egypt'],
      ['أم علي', 'sweet cooked spoon egypt bread'], ['بطاطس مقلية', 'salty cooked veg fried hand'],
      ['سلطة', 'salty cold veg spoon'], ['جبنة بيضاء', 'salty cold breakfast egypt'],
      ['أرز بلبن', 'sweet cold spoon egypt'], ['فطير مشلتت', 'sweet salty cooked breakfast egypt bread'],
      ['آيس كريم', 'sweet cold spoon'], ['بطيخ', 'sweet cold veg hand']
    ]
  },
  drinks: {
    name: 'مشروبات', icon: '🥤',
    questions: [
      ['hot', 'بيتشرب سخن؟'], ['cold', 'بيتشرب ساقع؟'], ['caffeine', 'فيه كافيين؟'], ['sweet', 'طعمه حلو؟'],
      ['fruit', 'بيتعمل من فاكهة؟'], ['milk', 'فيه لبن؟'], ['fizzy', 'غازي (فوّار)؟'], ['herb', 'بيتعمل من أعشاب؟'],
      ['egypt', 'مشهور في مصر بشكل خاص؟'], ['ramadan', 'بنشربه في رمضان كتير؟'], ['juice', 'عصير؟'], ['green', 'لونه بيميل للأخضر أو أصفر فاتح؟']
    ],
    items: [
      ['شاي', 'hot caffeine herb egypt'], ['قهوة', 'hot caffeine'], ['نسكافيه', 'hot caffeine milk sweet'],
      ['عصير مانجو', 'cold sweet fruit juice egypt'], ['عصير ليمون', 'cold fruit juice green'],
      ['قصب', 'cold sweet juice egypt green'], ['عرقسوس', 'cold herb ramadan egypt'],
      ['تمر هندي', 'cold sweet ramadan egypt'], ['كركديه', 'hot cold sweet herb ramadan egypt'],
      ['ينسون', 'hot herb egypt'], ['سحلب', 'hot sweet milk egypt'], ['بيبسي', 'cold sweet fizzy caffeine'],
      ['لبن', 'cold hot milk'], ['مياه', 'cold'], ['عصير برتقال', 'cold sweet fruit juice'],
      ['ميلك شيك', 'cold sweet milk fruit'], ['قمر الدين', 'cold sweet fruit ramadan egypt'], ['نعناع', 'hot cold herb green']
    ]
  }
};

// كلمات إضافية للجاسوس بس (من غير خصائص): أماكن، حيوانات، مهن
export const SPY_EXTRA = {
  places: { name: 'أماكن', icon: '📍', words: ['مطار', 'مستشفى', 'مدرسة', 'سينما', 'شاطئ', 'مطعم', 'ملاهي', 'محطة قطر', 'جامعة', 'سوبر ماركت', 'مسجد', 'ملعب', 'حديقة', 'فندق', 'بنك', 'مكتبة', 'مول', 'سفينة'] },
  animals: { name: 'حيوانات', icon: '🐾', words: ['أسد', 'فيل', 'زرافة', 'قرد', 'جمل', 'حصان', 'دلفين', 'بطريق', 'تمساح', 'نمر', 'ثعلب', 'كلب', 'قطة', 'نسر', 'حمار', 'أرنب', 'ثعبان', 'سلحفاة'] },
  jobs: { name: 'مهن', icon: '👷', words: ['دكتور', 'مهندس', 'معلم', 'طيار', 'طباخ', 'شرطي', 'نجار', 'محامي', 'ممرض', 'سواق', 'فلاح', 'مصور', 'مذيع', 'حلاق', 'رسام', 'لاعب كورة', 'مبرمج', 'ميكانيكي'] }
};

export const CAT_IDS = Object.keys(CATS);
export const hasTag = (item, tag) => item[1].split(' ').includes(tag);
export const answerFor = (cat, itemName, qIdx) => {
  const c = CATS[cat]; const it = c.items.find(i => i[0] === itemName);
  return !!(it && hasTag(it, c.questions[qIdx][0]));
};
// بيجيب أغلبية الأصوات (والتعادل بالعشوائي)
export function winnerOfVotes(votes, options) {
  const t = {}; Object.values(votes || {}).forEach(v => { if (options.includes(v)) t[v] = (t[v] || 0) + 1; });
  const max = Math.max(0, ...Object.values(t));
  const tops = max ? Object.keys(t).filter(k => t[k] === max) : options;
  return tops[Math.floor(Math.random() * tops.length)];
}

// أسماء إنجليزي لصفحات ويكيبيديا (عشان الصور تطلع دقيقة). لو الحاجة مالهاش اسم هنا بنبحث بالعربي.
export const EN = {
  // أجهزة
  'ثلاجة': 'Refrigerator', 'غسالة': 'Washing machine', 'تلفزيون': 'Television set', 'مكواة': 'Clothes iron', 'مروحة': 'Mechanical fan',
  'تكييف': 'Air conditioning', 'ميكروويف': 'Microwave oven', 'خلاط': 'Blender', 'سخان': 'Water heater', 'مكنسة كهربا': 'Vacuum cleaner',
  'راديو': 'Radio receiver', 'كمبيوتر': 'Personal computer', 'موبايل': 'Smartphone', 'سشوار': 'Hair dryer', 'بوتجاز': 'Gas stove',
  'غلاية': 'Electric kettle', 'سماعة': 'Loudspeaker', 'عصارة': 'Juicer',
  // أثاث
  'سرير': 'Bed', 'دولاب': 'Wardrobe', 'كرسي': 'Chair', 'ترابيزة': 'Table (furniture)', 'كنبة': 'Couch', 'مكتب': 'Desk',
  'مرايا': 'Mirror', 'سجادة': 'Carpet', 'ستارة': 'Curtain', 'رف': 'Shelf (storage)', 'تسريحة': 'Dressing table',
  'كومودينو': 'Nightstand', 'مكتبة': 'Bookcase', 'فوتيه': 'Armchair', 'سفرة': 'Dining room', 'نيش': 'China cabinet',
  'مرتبة': 'Mattress', 'بوفيه': 'Sideboard',
  // أكل
  'فول': 'Ful medames', 'طعمية': 'Falafel', 'كشري': 'Koshari', 'ملوخية': 'Mulukhiyah', 'محشي': 'Dolma', 'فراخ مشوية': 'Roast chicken',
  'سمك مقلي': 'Fried fish', 'بيتزا': 'Pizza', 'برجر': 'Hamburger', 'كنافة': 'Kunafa', 'أم علي': 'Umm Ali', 'بطاطس مقلية': 'French fries',
  'سلطة': 'Salad', 'جبنة بيضاء': 'Feta', 'أرز بلبن': 'Rice pudding', 'فطير مشلتت': 'Feteer meshaltet', 'آيس كريم': 'Ice cream', 'بطيخ': 'Watermelon',
  // مشروبات
  'شاي': 'Tea', 'قهوة': 'Coffee', 'نسكافيه': 'Instant coffee', 'عصير مانجو': 'Mango', 'عصير ليمون': 'Lemonade', 'قصب': 'Sugarcane juice',
  'عرقسوس': 'Liquorice', 'تمر هندي': 'Tamarind', 'كركديه': 'Hibiscus tea', 'ينسون': 'Anise', 'سحلب': 'Sahlab', 'بيبسي': 'Pepsi',
  'لبن': 'Milk', 'مياه': 'Drinking water', 'عصير برتقال': 'Orange juice', 'ميلك شيك': 'Milkshake', 'قمر الدين': 'Qamar al-Din', 'نعناع': 'Mentha'
};
export const enOf = (name) => EN[name] || '';
