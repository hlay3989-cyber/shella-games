// بنك الفئات الكبير: 15 فئة، وكل فئة فيها حوالي 35-40 حاجة.
// كل سطر: الاسم بالعربي | اسم صفحة ويكيبيديا بالإنجليزي (عشان الصورة تطلع صح).
// ممكن تزوّد أسطر جديدة في آخر أي فئة بنفس الشكل. لو صورة طلعت غلط غيّر الاسم الإنجليزي بتاعها بس.
// photos:false = من غير صور (بنعرض الاسم بس) — مستخدمة في فئة اللاعبين.

const RAW = {
  appliances: { name: 'أجهزة كهربائية', icon: '🔌', data: `
ثلاجة|Refrigerator
غسالة ملابس|Washing machine
تلفزيون|Television set
مكواة|Clothes iron
مروحة|Mechanical fan
تكييف|Air conditioning
ميكروويف|Microwave oven
خلاط|Blender
سخان مياه|Water heater
مكنسة كهربائية|Vacuum cleaner
راديو|Radio receiver
كمبيوتر|Personal computer
موبايل|Smartphone
سشوار|Hair dryer
بوتجاز|Gas stove
غلاية كهربائية|Electric kettle
سماعة|Loudspeaker
عصارة|Juicer
محمصة خبز|Toaster
ماكينة قهوة|Coffeemaker
فرن كهربائي|Oven
غسالة أطباق|Dishwasher
فريزر|Freezer
لابتوب|Laptop
تابلت|Tablet computer
كاميرا|Camera
طابعة|Printer (computing)
راوتر|Router (computing)
ماوس|Computer mouse
كيبورد|Computer keyboard
شاشة كمبيوتر|Computer monitor
سماعات رأس|Headphones
ساعة ذكية|Smartwatch
بلايستيشن|PlayStation 5
ريموت كنترول|Remote control
دفاية|Space heater
نشافة ملابس|Clothes dryer
ميكروفون|Microphone
شاحن|Battery charger
مروحة سقف|Ceiling fan` },
  furniture: { name: 'أثاث', icon: '🛋️', data: `
سرير|Bed
دولاب|Wardrobe
كرسي|Chair
ترابيزة|Table (furniture)
كنبة|Couch
مكتب|Desk
مرايا|Mirror
سجادة|Carpet
ستارة|Curtain
رف|Shelf (storage)
تسريحة|Dressing table
كومودينو|Nightstand
مكتبة|Bookcase
فوتيه|Armchair
سفرة|Dining room
نيش|China cabinet
مرتبة|Mattress
بوفيه|Sideboard
كرسي هزاز|Rocking chair
سرير أطفال|Crib
مخدة|Pillow
لحاف|Duvet
شماعة|Coat rack
كرسي مكتب|Office chair
سرير بدورين|Bunk bed
ترابيزة قهوة|Coffee table
تخت|Daybed
كرسي بار|Bar stool
نجفة|Chandelier
أباجورة|Lamp
ساعة حائط|Clock
أرجوحة شبكية|Hammock
دكة|Bench (furniture)
بوف|Ottoman (furniture)
كنبة سرير|Sofa bed` },
  food: { name: 'أكلات', icon: '🍽️', data: `
فول مدمس|Ful medames
طعمية|Falafel
كشري|Koshari
ملوخية|Mulukhiyah
محشي|Dolma
فراخ مشوية|Roast chicken
بيتزا|Pizza
برجر|Hamburger
كنافة|Kunafa
أم علي|Umm Ali
بطاطس مقلية|French fries
سلطة|Salad
جبنة فيتا|Feta
أرز بلبن|Rice pudding
فطير مشلتت|Feteer meshaltet
آيس كريم|Ice cream
شاورما|Shawarma
كباب|Kebab
كفتة|Kofta
حمص|Hummus
بابا غنوج|Baba ghanoush
فتة|Fatteh
مسقعة|Moussaka
مكرونة|Pasta
سوشي|Sushi
ستيك|Steak
ناجتس|Chicken nugget
هوت دوج|Hot dog
بسبوسة|Basbousa
بقلاوة|Baklava
كحك|Kahk
عيش|Pita
تاكو|Taco
ساندوتش|Sandwich
بان كيك|Pancake
دونات|Doughnut
كيك|Cake
شوربة|Soup
بيض|Egg as food
عسل|Honey` },
  drinks: { name: 'مشروبات', icon: '🥤', data: `
شاي|Tea
قهوة|Coffee
نسكافيه|Instant coffee
عصير مانجو|Mango
عصير ليمون|Lemonade
قصب|Sugarcane juice
عرقسوس|Liquorice
تمر هندي|Tamarind
كركديه|Hibiscus tea
ينسون|Anise
سحلب|Sahlab
بيبسي|Pepsi
كوكاكولا|Coca-Cola
سفن أب|7 Up
فانتا|Fanta
سبرايت|Sprite (drink)
ريد بُل|Red Bull
لبن|Milk
مياه|Drinking water
عصير برتقال|Orange juice
ميلك شيك|Milkshake
قمر الدين|Qamar al-Din
شاي بالنعناع|Mint tea
كابتشينو|Cappuccino
إسبريسو|Espresso
لاتيه|Caffè latte
شوكولاتة ساخنة|Hot chocolate
عصير رمان|Pomegranate juice
سموذي|Smoothie
مياه غازية|Carbonated water
مشروب طاقة|Energy drink
ماتشا|Matcha
بوبا|Bubble tea
عصير تفاح|Apple juice
عصير جوافة|Guava` },
  cars: { name: 'عربيات', icon: '🚗', data: `
تويوتا كورولا|Toyota Corolla
هيونداي إلنترا|Hyundai Elantra
كيا سبورتاج|Kia Sportage
مرسيدس بنز|Mercedes-Benz
بي إم دبليو|BMW
أودي|Audi
فيراري|Ferrari
لامبورجيني|Lamborghini
بورش 911|Porsche 911
تسلا موديل إس|Tesla Model S
رولز رويس|Rolls-Royce Motor Cars
فورد موستنج|Ford Mustang
شيفروليه كامارو|Chevrolet Camaro
نيسان صني|Nissan Sunny
سكودا أوكتافيا|Škoda Octavia
فيات 128|Fiat 128
لادا نيفا|Lada Niva
سوزوكي سويفت|Suzuki Swift
ميتسوبيشي لانسر|Mitsubishi Lancer
هوندا سيفيك|Honda Civic
مازدا 3|Mazda3
جيب رانجلر|Jeep Wrangler
لاند روفر ديفندر|Land Rover Defender
بوجاتي شيرون|Bugatti Chiron
ماكلارين|McLaren Automotive
أستون مارتن|Aston Martin
جاكوار|Jaguar Cars
فولكس فاجن جولف|Volkswagen Golf
ميني كوبر|Mini (marque)
رينو لوجان|Dacia Logan
بيجو 508|Peugeot 508
سيات ليون|SEAT León
شيفروليه أفيو|Chevrolet Aveo
هيونداي أكسنت|Hyundai Accent
كيا سيراتو|Kia Cerato
تويوتا لاند كروزر|Toyota Land Cruiser
هامر|Hummer
بنتلي|Bentley
مازيراتي|Maserati
دودج تشارجر|Dodge Charger` },
  players: { name: 'لاعبين كورة', icon: '⚽', photos: false, data: `
ميسي|Lionel Messi
كريستيانو رونالدو|Cristiano Ronaldo
محمد صلاح|Mohamed Salah
نيمار|Neymar
مبابي|Kylian Mbappé
هالاند|Erling Haaland
بنزيما|Karim Benzema
ليفاندوفسكي|Robert Lewandowski
مودريتش|Luka Modrić
دي بروين|Kevin De Bruyne
فينيسيوس|Vinícius Júnior
بيلينجهام|Jude Bellingham
هاري كين|Harry Kane
أبو تريكة|Mohamed Aboutrika
محمود الخطيب|Mahmoud El Khatib
حسام حسن|Hossam Hassan
عصام الحضري|Essam El-Hadary
محمد النني|Mohamed Elneny
عمر مرموش|Omar Marmoush
تريزيجيه|Mahmoud Hassan (footballer)
زيزو|Ahmed Sayed (footballer)
رياض محرز|Riyad Mahrez
سون هيونج مين|Son Heung-min
ساديو ماني|Sadio Mané
رونالدينيو|Ronaldinho
زين الدين زيدان|Zinedine Zidane
مارادونا|Diego Maradona
بيليه|Pelé
رونالدو الظاهرة|Ronaldo (Brazilian footballer)
ديفيد بيكهام|David Beckham
تييري هنري|Thierry Henry
أندريس إنييستا|Andrés Iniesta
تشافي|Xavi
سيرخيو راموس|Sergio Ramos
بوفون|Gianluigi Buffon
مانويل نوير|Manuel Neuer
إيكر كاسياس|Iker Casillas
زلاتان إبراهيموفيتش|Zlatan Ibrahimović
لويس سواريز|Luis Suárez
كافاني|Edinson Cavani` },
  films: { name: 'أفلام', icon: '🎬', data: `
تايتانيك|Titanic (1997 film)
أفاتار|Avatar (2009 film)
الأسد الملك|The Lion King
إنسبشن|Inception
فارس الظلام|The Dark Knight
المنتقمون: نهاية اللعبة|Avengers: Endgame
فروزن|Frozen (2013 film)
توي ستوري|Toy Story
البحث عن نيمو|Finding Nemo
شريك|Shrek
العراب|The Godfather
هاري بوتر وحجر الفيلسوف|Harry Potter and the Philosopher's Stone (film)
سيد الخواتم|The Lord of the Rings: The Fellowship of the Ring
حرب النجوم|Star Wars (film)
حديقة الديناصورات|Jurassic Park (film)
سبايدرمان|Spider-Man (2002 film)
أيرون مان|Iron Man (2008 film)
بلاك بانثر|Black Panther (film)
الجوكر|Joker (2019 film)
إنترستيلار|Interstellar (film)
المصارع|Gladiator (2000 film)
فورست جامب|Forrest Gump
ماتريكس|The Matrix
سريع وغاضب|The Fast and the Furious (2001 film)
كونج فو باندا|Kung Fu Panda
سيارات|Cars (film)
مدغشقر|Madagascar (2005 film)
علاء الدين|Aladdin (1992 Disney film)
كوكو|Coco (2017 film)
فوق|Up (2009 film)
قلبًا وقالبًا|Inside Out (2015 film)
راتاتوي|Ratatouille (film)
وال-إي|WALL-E
أنا الحقير|Despicable Me
قراصنة الكاريبي|Pirates of the Caribbean: The Curse of the Black Pearl
وحدي في المنزل|Home Alone
العودة للمستقبل|Back to the Future
المدمر 2|Terminator 2: Judgment Day
روكي|Rocky (film)
باتمان|Batman (1989 film)
سوبرمان|Superman (1978 film)
المنتقمون|The Avengers (2012 film)
ديدبول|Deadpool (film)
موانا|Moana (2016 film)
مينيونز|Minions (film)
زوتوبيا|Zootopia
ألعاب الجوع|The Hunger Games (film)` },
  anime: { name: 'شخصيات أنمي', icon: '🎌', data: `
ناروتو|Naruto Uzumaki
ساسكي|Sasuke Uchiha
كاكاشي|Kakashi Hatake
إيتاتشي|Itachi Uchiha
مادارا|Madara Uchiha
جيرايا|Jiraiya
هيناتا|Hinata Hyuga
لوفي|Monkey D. Luffy
زورو|Roronoa Zoro
سانجي|Sanji (One Piece)
نامي|Nami (One Piece)
شانكس|Shanks (One Piece)
جوكو|Goku
فيجيتا|Vegeta
جوهان|Gohan
بيكولو|Piccolo (Dragon Ball)
فريزا|Frieza
لايت ياجامي|Light Yagami
إل (ديث نوت)|L (Death Note)
ريوك|Ryuk (Death Note)
كونان إيدوغاوا|Conan Edogawa
بيكاتشو|Pikachu
آش كيتشوم|Ash Ketchum
إيرين ييغر|Eren Yeager
ليفاي أكرمان|Levi Ackerman
ميكاسا|Mikasa Ackerman
تانجيرو|Tanjiro Kamado
نيزوكو|Nezuko Kamado
زينيتسو|Zenitsu Agatsuma
جوجو ساتورو|Satoru Gojo
يوجي إيتادوري|Yuji Itadori
إيزوكو ميدوريا|Izuku Midoriya
أول مايت|All Might
باكوغو|Katsuki Bakugo
إدوارد إلريك|Edward Elric
سايتاما|Saitama (One-Punch Man)
دورايمون|Doraemon (character)
نوبيتا|Nobita Nobi
شين تشان|Shinnosuke Nohara
سيلور مون|Sailor Moon (character)
كابتن تسوباسا|Tsubasa Ozora
توتورو|Totoro
تشيهيرو|Chihiro Ogino
غون|Gon Freecss
كيلوا|Killua Zoldyck
أستا|Asta (Black Clover)
ناتسو|Natsu Dragneel
سبايك سبيغل|Spike Spiegel
أنيا فورجر|Anya Forger
دينجي|Denji (Chainsaw Man)
إيتشيغو|Ichigo Kurosaki
دوق فليد (جرندايزر)|Duke Fleed
هاول|Howl (Howl's Moving Castle)
أيزن|Sōsuke Aizen` },
  animals: { name: 'حيوانات', icon: '🦁', data: `
أسد|Lion
نمر|Tiger
فيل|Elephant
زرافة|Giraffe
قرد|Monkey
جمل|Camel
حصان|Horse
دلفين|Dolphin
بطريق|Penguin
تمساح|Crocodile
ثعلب|Fox
كلب|Dog
قطة|Cat
نسر|Eagle
حمار|Donkey
أرنب|Rabbit
ثعبان|Snake
سلحفاة|Turtle
دب قطبي|Polar bear
باندا|Giant panda
كنغر|Kangaroo
كوالا|Koala
حوت أزرق|Blue whale
قرش|Shark
أخطبوط|Octopus
نحلة|Bee
فراشة|Butterfly
عقرب|Scorpion
ببغاء|Parrot
طاووس|Peafowl
بومة|Owl
خفاش|Bat
ضفدع|Frog
فرس النهر|Hippopotamus
وحيد القرن|Rhinoceros
ذئب|Wolf
فهد|Cheetah
غوريلا|Gorilla
بقرة|Cattle
خروف|Sheep
حمامة|Columbidae` },
  fruits: { name: 'فواكه وخضروات', icon: '🍎', data: `
تفاح|Apple
موز|Banana
برتقال|Orange (fruit)
مانجو|Mango
فراولة|Strawberry
عنب|Grape
بطيخ|Watermelon
شمام|Cantaloupe
رمان|Pomegranate
تين|Common fig
بلح|Date palm
جوافة|Guava
مشمش|Apricot
خوخ|Peach
كمثرى|Pear
أناناس|Pineapple
كيوي|Kiwifruit
ليمون|Lemon
جريب فروت|Grapefruit
ثوم|Garlic
بصل|Onion
طماطم|Tomato
خيار|Cucumber
جزر|Carrot
بطاطس|Potato
باذنجان|Eggplant
فلفل رومي|Bell pepper
كوسة|Zucchini
بطاطا|Sweet potato
ذرة|Maize
خس|Lettuce
كرنب|Cabbage
قرنبيط|Cauliflower
بروكلي|Broccoli
سبانخ|Spinach
فجل|Radish
بنجر|Beetroot
بامية|Okra
فاصوليا|Common bean
أفوكادو|Avocado
جوز هند|Coconut` },
  countries: { name: 'دول', icon: '🌍', data: `
مصر|Egypt
السعودية|Saudi Arabia
الإمارات|United Arab Emirates
المغرب|Morocco
الجزائر|Algeria
تونس|Tunisia
ليبيا|Libya
السودان|Sudan
فلسطين|Palestine
الأردن|Jordan
لبنان|Lebanon
سوريا|Syria
العراق|Iraq
الكويت|Kuwait
قطر|Qatar
عُمان|Oman
اليمن|Yemen
تركيا|Turkey
إيران|Iran
فرنسا|France
ألمانيا|Germany
إيطاليا|Italy
إسبانيا|Spain
بريطانيا|United Kingdom
أمريكا|United States
كندا|Canada
البرازيل|Brazil
الأرجنتين|Argentina
المكسيك|Mexico
اليابان|Japan
الصين|China
الهند|India
كوريا الجنوبية|South Korea
روسيا|Russia
أستراليا|Australia
جنوب أفريقيا|South Africa
نيجيريا|Nigeria
كينيا|Kenya
سويسرا|Switzerland
هولندا|Netherlands
اليونان|Greece
البرتغال|Portugal
السويد|Sweden
النرويج|Norway` },
  landmarks: { name: 'معالم ومباني', icon: '🗼', data: `
الأهرامات|Giza pyramid complex
أبو الهول|Great Sphinx of Giza
برج إيفل|Eiffel Tower
تمثال الحرية|Statue of Liberty
الكولوسيوم|Colosseum
سور الصين العظيم|Great Wall of China
تاج محل|Taj Mahal
برج خليفة|Burj Khalifa
برج بيزا المائل|Leaning Tower of Pisa
ساعة بيج بن|Big Ben
بوابة براندنبورج|Brandenburg Gate
ماتشو بيتشو|Machu Picchu
تمثال المسيح المخلص|Christ the Redeemer (statue)
دار أوبرا سيدني|Sydney Opera House
جسر البوابة الذهبية|Golden Gate Bridge
برج القاهرة|Cairo Tower
قلعة صلاح الدين|Citadel of Cairo
معبد الأقصر|Luxor Temple
معبد أبو سمبل|Abu Simbel temples
مكتبة الإسكندرية|Bibliotheca Alexandrina
قلعة قايتباي|Citadel of Qaitbay
السد العالي|Aswan High Dam
قناة السويس|Suez Canal
وادي الملوك|Valley of the Kings
متحف اللوفر|Louvre
البتراء|Petra
برج العرب|Burj Al Arab
ساجرادا فاميليا|Sagrada Família
ستونهنج|Stonehenge
تايمز سكوير|Times Square
إمباير ستيت|Empire State Building
برج طوكيو|Tokyo Tower
جبل فوجي|Mount Fuji
شلالات نياجرا|Niagara Falls
المتحف المصري الكبير|Grand Egyptian Museum
ديزني لاند|Disneyland
ميدان التحرير|Tahrir Square
كوبري قصر النيل|Qasr El Nil Bridge` },
  videogames: { name: 'ألعاب فيديو', icon: '🎮', data: `
سوبر ماريو|Super Mario Bros.
زيلدا|The Legend of Zelda
ماينكرافت|Minecraft
فورتنايت|Fortnite
ببجي|PUBG: Battlegrounds
كول أوف ديوتي|Call of Duty
جراند ثفت أوتو|Grand Theft Auto V
فيفا|EA Sports FC
بيس|eFootball
روبلوكس|Roblox
أمونج أس|Among Us
ليج أوف ليجندز|League of Legends
فالورانت|Valorant
كاونتر سترايك|Counter-Strike
دوتا 2|Dota 2
بوكيمون جو|Pokémon Go
كاندي كراش|Candy Crush Saga
صب واي سيرفرز|Subway Surfers
تمبل ران|Temple Run
أنجري بيردز|Angry Birds
باك مان|Pac-Man
تتريس|Tetris
سونيك|Sonic the Hedgehog
ستريت فايتر|Street Fighter
ميتال جير|Metal Gear Solid
ذا لاست أوف أس|The Last of Us
ريد ديد ريدمبشن|Red Dead Redemption 2
ويتشر 3|The Witcher 3: Wild Hunt
سكايريم|The Elder Scrolls V: Skyrim
هالو|Halo (franchise)
جود أوف وور|God of War (2018 video game)
أساسنز كريد|Assassin's Creed
أوفرووتش|Overwatch (video game)
رينبو سيكس|Tom Clancy's Rainbow Six Siege
فول جايز|Fall Guys
كلاش أوف كلانس|Clash of Clans
كلاش رويال|Clash Royale
براول ستارز|Brawl Stars
فري فاير|Free Fire` },
  jobs: { name: 'مهن', icon: '👷', data: `
دكتور|Physician
مهندس|Engineer
معلم|Teacher
طيار|Aviator
طباخ|Chef
شرطي|Police officer
نجار|Carpenter
محامي|Lawyer
ممرض|Nurse
سواق|Chauffeur
فلاح|Farmer
مصور|Photographer
حلاق|Barber
رسام|Painter
لاعب كورة|Association football player
مبرمج|Programmer
ميكانيكي|Mechanic
كهربائي|Electrician
سباك|Plumber
طبيب أسنان|Dentist
صيدلي|Pharmacist
ممثل|Actor
مغني|Singer
رائد فضاء|Astronaut
إطفائي|Firefighter
جندي|Soldier
قاضي|Judge
خباز|Baker
جزار|Butcher
صياد|Fisherman
بحار|Sailor
خياط|Tailor
مترجم|Translator
مهندس معماري|Architect
عالم آثار|Archaeologist
صحفي|Journalist
مدرب سباحة|Swimming coach` },
  sports: { name: 'رياضات', icon: '🏅', data: `
كرة القدم|Association football
كرة السلة|Basketball
التنس|Tennis
السباحة|Swimming (sport)
الجري|Running
الملاكمة|Boxing
المصارعة|Wrestling
الكاراتيه|Karate
التايكوندو|Taekwondo
الجودو|Judo
رفع الأثقال|Weightlifting
الجمباز|Gymnastics
الكرة الطائرة|Volleyball
كرة اليد|Handball
الهوكي|Ice hockey
الجولف|Golf
البيسبول|Baseball
الكريكيت|Cricket
الرجبي|Rugby union
تنس الطاولة|Table tennis
الريشة الطائرة|Badminton
ركوب الدراجات|Cycling
سباق الفورمولا 1|Formula One
الإسكواش|Squash (sport)
الرماية|Shooting sport
سباق الخيل|Horse racing
الغوص|Scuba diving
التزلج|Skiing
الشطرنج|Chess
البلياردو|Cue sports
المبارزة|Fencing (sport)
التجديف|Rowing
الفروسية|Equestrianism
ركوب الأمواج|Surfing
تسلق الجبال|Climbing
البولينج|Bowling
رماية القوس|Archery
كمال الأجسام|Bodybuilding
سباق الدراجات النارية|Motorcycle racing` }
};

export const CATALOG = {};
Object.entries(RAW).forEach(([id, c]) => {
  const items = c.data.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [ar, en] = l.split('|'); return { ar: ar.trim(), en: (en || '').trim() }; });
  CATALOG[id] = { id, name: c.name, icon: c.icon, photos: c.photos !== false, items };
});
export const CAT_IDS = Object.keys(CATALOG);
export const itemsOf = (cat) => CATALOG[cat].items;
export const enOf = (cat, ar) => { const it = CATALOG[cat] && CATALOG[cat].items.find(i => i.ar === ar); return it ? it.en : ''; };
// بيجيب أغلبية الأصوات (والتعادل بالعشوائي)
export function winnerOfVotes(votes, options) {
  const t = {}; Object.values(votes || {}).forEach(v => { if (options.includes(v)) t[v] = (t[v] || 0) + 1; });
  const max = Math.max(0, ...Object.values(t));
  const tops = max ? Object.keys(t).filter(k => t[k] === max) : options;
  return tops[Math.floor(Math.random() * tops.length)];
}
