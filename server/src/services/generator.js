/**
 * Procedural Truth/Dare card generator.
 *
 * The curated pool (seedData.js) is small, so a long game repeats itself and
 * feels flat. This generator builds fresh, bilingual (English + Bangla)
 * cards from "families" (a card shape) x "slot banks" (the interchangeable
 * parts). Cards can name real players in the room ({player} / {other}),
 * scale with difficulty, and dares may carry a "twist" that is worth bonus
 * points.
 *
 * Content is safe and age-appropriate on purpose: nothing sexual, nothing
 * that risks injury, nothing that needs a third party's consent.
 */
const crypto = require("crypto");

const pick = (arr) => arr[crypto.randomInt(0, arr.length)];
const pickN = (arr, n) => {
  const copy = [...arr];
  const out = [];
  while (out.length < n && copy.length) out.push(copy.splice(crypto.randomInt(0, copy.length), 1)[0]);
  return out;
};
const T = (en, bn) => ({ en, bn });
// Each slot item is [en, bn].
const en = (x) => x[0];
const bn = (x) => x[1];

// ───────────────────────────── slot banks ─────────────────────────────

const WYR = [
  ["always be 10 minutes late", "সবসময় ১০ মিনিট দেরি করতে"],
  ["always be 30 minutes early", "সবসময় ৩০ মিনিট আগে পৌঁছাতে"],
  ["never use social media again", "আর কখনো সোশ্যাল মিডিয়া ব্যবহার না করতে"],
  ["never watch a movie again", "আর কখনো সিনেমা না দেখতে"],
  ["lose your phone for a month", "এক মাস ফোন ছাড়া থাকতে"],
  ["lose your voice for a week", "এক সপ্তাহ কথা বলতে না পারতে"],
  ["be able to fly but only 1 metre high", "উড়তে পারতে কিন্তু মাত্র এক মিটার উঁচুতে"],
  ["read minds but never switch it off", "মন পড়তে পারতে কিন্তু কখনো বন্ধ করতে পারতে না"],
  ["speak every language in the world", "পৃথিবীর সব ভাষায় কথা বলতে পারতে"],
  ["talk to animals", "পশুপাখির সঙ্গে কথা বলতে পারতে"],
  ["eat your favourite food every day", "প্রতিদিন তোমার প্রিয় খাবার খেতে"],
  ["never eat your favourite food again", "আর কখনো তোমার প্রিয় খাবার না খেতে"],
  ["have unlimited internet but no electricity at home", "আনলিমিটেড ইন্টারনেট থাকত কিন্তু বাসায় বিদ্যুৎ নেই"],
  ["live without music", "গান ছাড়া বাঁচতে"],
  ["live without sweets", "মিষ্টি ছাড়া বাঁচতে"],
  ["be famous for something embarrassing", "লজ্জাজনক কোনো কারণে বিখ্যাত হতে"],
  ["be unknown but deeply happy", "অজানা কিন্তু গভীরভাবে সুখী থাকতে"],
  ["travel back to your childhood for a day", "একদিনের জন্য ছোটবেলায় ফিরে যেতে"],
  ["see one day into your future", "নিজের ভবিষ্যতের একটা দিন দেখে নিতে"],
  ["have a pause button for time", "সময় থামিয়ে দেওয়ার একটা বোতাম পেতে"],
  ["have a rewind button for your words", "বলা কথা ফিরিয়ে নেওয়ার একটা বোতাম পেতে"],
  ["do your dream job with low pay", "কম বেতনে স্বপ্নের চাকরি করতে"],
  ["do a boring job with great pay", "ভালো বেতনে একঘেয়ে চাকরি করতে"],
  ["always say what you think", "সবসময় মনে যা আসে তা-ই বলে ফেলতে"],
  ["never be able to say what you think", "মনের কথা কখনোই বলতে না পারতে"],
  ["win a lottery but lose your best memory", "লটারি জিততে কিন্তু সবচেয়ে প্রিয় স্মৃতিটা হারাতে"],
  ["have a pet dragon the size of a cat", "বিড়ালের সাইজের একটা পোষা ড্রাগন রাখতে"],
  ["have a robot best friend", "একটা রোবট বেস্ট ফ্রেন্ড রাখতে"],
  ["live in a treehouse forever", "সারাজীবন গাছবাড়িতে থাকতে"],
  ["live on a boat forever", "সারাজীবন নৌকায় থাকতে"],
  ["always have to sing instead of speak", "কথা বলার বদলে সবসময় গান গেয়ে কথা বলতে"],
  ["have a laugh that everyone can hear in the next street", "এমন হাসি হাসতে যা পাশের রাস্তা থেকেও শোনা যায়"],
  ["be the funniest person in the room", "ঘরের সবচেয়ে মজার মানুষ হতে"],
  ["be the smartest person in the room", "ঘরের সবচেয়ে বুদ্ধিমান মানুষ হতে"],
  ["be the bravest person in the room", "ঘরের সবচেয়ে সাহসী মানুষ হতে"],
  ["never sleep but never feel tired", "কখনো না ঘুমাতে কিন্তু ক্লান্ত না হতে"],
  ["sleep 12 hours every day", "প্রতিদিন ১২ ঘণ্টা ঘুমাতে"],
  ["forget every password you know", "জানা সব পাসওয়ার্ড ভুলে যেতে"],
  ["only text in rhymes", "শুধু ছড়া করে মেসেজ লিখতে"],
];

// Ranking themes: [criterion, items]
const RANK_THEMES = [
  {
    crit: ["most delicious", "সবচেয়ে সুস্বাদু"],
    items: [["biryani", "বিরিয়ানি"], ["fuchka", "ফুচকা"], ["pizza", "পিৎজা"], ["khichuri on a rainy day", "বৃষ্টির দিনের খিচুড়ি"], ["fried chicken", "ফ্রাইড চিকেন"], ["mango", "আম"], ["ice cream", "আইসক্রিম"], ["singara", "সিঙ্গারা"]],
  },
  {
    crit: ["hardest to give up", "ছেড়ে দেওয়া সবচেয়ে কঠিন"],
    items: [["your phone", "তোমার ফোন"], ["music", "গান"], ["sleep-ins", "দেরি করে ঘুমানো"], ["tea or coffee", "চা বা কফি"], ["the internet", "ইন্টারনেট"], ["junk food", "ফাস্ট ফুড"], ["gaming", "গেমিং"], ["your friends' company", "বন্ধুদের সঙ্গ"]],
  },
  {
    crit: ["scariest", "সবচেয়ে ভয়ের"],
    items: [["public speaking", "সবার সামনে বক্তৃতা"], ["cockroaches", "তেলাপোকা"], ["exam results day", "পরীক্ষার ফলাফলের দিন"], ["being lost in a new city", "নতুন শহরে হারিয়ে যাওয়া"], ["a dark room alone", "একা অন্ধকার ঘর"], ["heights", "উঁচু জায়গা"], ["a sudden phone call from an unknown number", "অচেনা নম্বর থেকে হঠাৎ ফোন"]],
  },
  {
    crit: ["most overrated", "সবচেয়ে বেশি বাড়িয়ে বলা"],
    items: [["fancy cafés", "দামি ক্যাফে"], ["birthday surprises", "জন্মদিনের সারপ্রাইজ"], ["early mornings", "ভোরবেলা ওঠা"], ["group selfies", "গ্রুপ সেলফি"], ["new year resolutions", "নতুন বছরের সংকল্প"], ["horror movies", "ভুতের সিনেমা"], ["luxury brands", "ব্র্যান্ডের জিনিস"]],
  },
  {
    crit: ["most embarrassing to be caught doing", "ধরা পড়লে সবচেয়ে লজ্জার"],
    items: [["singing alone", "একা একা গান গাওয়া"], ["talking to yourself", "নিজের সঙ্গে কথা বলা"], ["dancing in front of a mirror", "আয়নার সামনে নাচা"], ["rehearsing a conversation", "কথোপকথনের মহড়া দেওয়া"], ["re-reading old chats", "পুরনো চ্যাট আবার পড়া"], ["practising an acceptance speech", "পুরস্কার পাওয়ার বক্তৃতা প্র্যাকটিস করা"]],
  },
  {
    crit: ["best way to spend a free evening", "ফাঁকা সন্ধ্যা কাটানোর সেরা উপায়"],
    items: [["a long walk", "লম্বা হাঁটা"], ["a movie marathon", "সিনেমা ম্যারাথন"], ["cooking something new", "নতুন কিছু রান্না করা"], ["hanging out with friends", "বন্ধুদের সঙ্গে আড্ডা"], ["a gaming session", "গেমিং সেশন"], ["sleeping early", "তাড়াতাড়ি ঘুমানো"], ["a rooftop adda with tea", "ছাদে চায়ের আড্ডা"]],
  },
];

const RATE_TRAITS = [
  ["sense of humour", "রসবোধ"], ["dancing", "নাচ"], ["cooking", "রান্না"], ["acting", "অভিনয়"],
  ["being on time", "সময়ানুবর্তিতা"], ["giving advice", "পরামর্শ দেওয়া"], ["singing", "গান গাওয়া"],
  ["storytelling", "গল্প বলা"], ["keeping secrets", "গোপন কথা রাখা"], ["patience", "ধৈর্য"],
  ["bravery", "সাহস"], ["style", "স্টাইল"], ["luck", "ভাগ্য"], ["being a good listener", "মন দিয়ে শোনা"],
];

const SCENARIOS = [
  ["stuck in a lift with a stranger for an hour", "অচেনা কারো সঙ্গে এক ঘণ্টা লিফটে আটকে আছ"],
  ["given a free plane ticket that leaves in 2 hours", "২ ঘণ্টা পরের একটা ফ্রি বিমান টিকিট পেয়েছ"],
  ["the only person who knows the WiFi password", "পুরো বাড়ির একমাত্র যে ওয়াইফাইয়ের পাসওয়ার্ড জানে"],
  ["invisible for one day", "একদিনের জন্য অদৃশ্য হয়ে গেছ"],
  ["suddenly in charge of your whole school or office for a day", "একদিনের জন্য পুরো স্কুল বা অফিসের দায়িত্বে"],
  ["handed one million taka that you must spend in a day", "এক দিনেই খরচ করতে হবে এমন দশ লাখ টাকা পেয়েছ"],
  ["stranded on an island with only three items", "মাত্র তিনটি জিনিস নিয়ে একটা দ্বীপে আটকা পড়েছ"],
  ["woken up as the opposite-personality version of yourself", "ঘুম থেকে উঠে দেখো তুমি একদম উল্টো স্বভাবের মানুষ হয়ে গেছ"],
  ["able to ask one person in history any question", "ইতিহাসের যেকোনো একজনকে একটি প্রশ্ন করতে পারবে"],
  ["offered a chance to relive one day of your life", "জীবনের একটা দিন আবার বাঁচার সুযোগ পেয়েছ"],
  ["locked in a library overnight", "সারারাত একটা লাইব্রেরিতে আটকে আছ"],
  ["given the microphone at a big wedding with no notice", "বিয়ের অনুষ্ঠানে হঠাৎ মাইক হাতে পেয়ে গেছ"],
  ["the new neighbour of a famous person", "কোনো বিখ্যাত মানুষের নতুন প্রতিবেশী হয়েছ"],
  ["told you have 24 hours of free time with no phone", "বলা হলো ২৪ ঘণ্টা ফোন ছাড়া পুরো ফ্রি আছ"],
];

const SUPERLATIVE_TRUTHS = [
  ["What is the most awkward message you have ever sent?", "তোমার পাঠানো সবচেয়ে অস্বস্তিকর মেসেজ কোনটি?"],
  ["What is the worst gift you ever gave or received?", "তোমার দেওয়া বা পাওয়া সবচেয়ে খারাপ উপহার কোনটি?"],
  ["What is the luckiest thing that ever happened to you?", "তোমার জীবনের সবচেয়ে ভাগ্যবান ঘটনা কোনটি?"],
  ["What is the strangest thing you believed as a kid?", "ছোটবেলায় তুমি সবচেয়ে অদ্ভুত কোন জিনিস বিশ্বাস করতে?"],
  ["What is something you pretend to like but actually do not?", "কোন জিনিস পছন্দ করার ভান করো অথচ আসলে করো না?"],
  ["What is the most useless talent you have?", "তোমার সবচেয়ে অকেজো প্রতিভা কোনটি?"],
  ["What is the longest you have ever gone without sleep, and why?", "সবচেয়ে বেশি কতক্ষণ না ঘুমিয়ে ছিলে এবং কেন?"],
  ["What is one lie you told that grew bigger than you planned?", "এমন একটা মিথ্যা কী, যা ভেবেছিলে তার চেয়ে অনেক বড় হয়ে গিয়েছিল?"],
  ["What is the bravest thing you have done that nobody knows about?", "এমন সবচেয়ে সাহসী কাজ কোনটি যা কেউ জানে না?"],
  ["What is a small thing that instantly ruins your mood?", "কোন ছোট জিনিস মুহূর্তে তোমার মন খারাপ করে দেয়?"],
];

const MOST_LIKELY = [
  ["become famous", "বিখ্যাত হয়ে যাবে"], ["forget their own birthday", "নিজের জন্মদিন ভুলে যাবে"],
  ["start a business", "ব্যবসা শুরু করবে"], ["adopt ten cats", "দশটা বিড়াল পুষবে"],
  ["laugh in a serious meeting", "গুরুত্বপূর্ণ মিটিংয়ে হেসে ফেলবে"], ["win a cooking contest", "রান্নার প্রতিযোগিতায় জিতবে"],
  ["oversleep on an important day", "গুরুত্বপূর্ণ দিনে ঘুম থেকে উঠতে দেরি করবে"], ["get lost with a map in hand", "ম্যাপ হাতে নিয়েও হারিয়ে যাবে"],
  ["cry at a happy movie", "খুশির সিনেমা দেখেও কেঁদে ফেলবে"], ["talk to strangers on a bus", "বাসে অচেনাদের সঙ্গে গল্প জুড়ে দেবে"],
  ["move abroad", "বিদেশে চলে যাবে"], ["write a book", "একটা বই লিখবে"],
];

const HOT_TAKES = [
  ["Rice is better than bread, always.", "ভাতই রুটির চেয়ে সবসময় ভালো।"],
  ["Street food tastes better than restaurant food.", "রেস্তোরাঁর খাবারের চেয়ে স্ট্রিট ফুড বেশি মজার।"],
  ["Monsoon is the best season.", "বর্ষাই সেরা ঋতু।"],
  ["Voice messages are better than texting.", "টেক্সটের চেয়ে ভয়েস মেসেজ ভালো।"],
  ["The book is always better than the movie.", "সিনেমার চেয়ে বই সবসময় ভালো।"],
  ["Group chats are more tiring than useful.", "গ্রুপ চ্যাট কাজের চেয়ে বেশি ক্লান্তিকর।"],
  ["Cats are better than dogs.", "কুকুরের চেয়ে বিড়াল ভালো।"],
  ["Late-night study works better than morning study.", "সকালের চেয়ে রাত জেগে পড়াশোনা বেশি কাজের।"],
  ["Surprises are better than planned events.", "পরিকল্পনা করা অনুষ্ঠানের চেয়ে সারপ্রাইজ ভালো।"],
  ["Cricket beats every other sport.", "ক্রিকেট বাকি সব খেলার চেয়ে সেরা।"],
  ["Everyone should learn to cook before turning 18.", "১৮ বছর হওয়ার আগে সবার রান্না শেখা উচিত।"],
  ["Tea is better than coffee.", "কফির চেয়ে চা ভালো।"],
];

const DATE_IDEAS = [
  ["a rooftop dinner", "ছাদে ডিনার"], ["a walk in the rain", "বৃষ্টিতে হাঁটা"],
  ["a boat ride at sunset", "সূর্যাস্তে নৌকাভ্রমণ"], ["a street-food crawl", "স্ট্রিট ফুড ট্যুর"],
  ["a bookshop afternoon", "বইয়ের দোকানে একটা বিকেল"], ["a movie at home with snacks", "ঘরে স্ন্যাকস নিয়ে সিনেমা"],
  ["a sunrise trip", "ভোরের সূর্যোদয় দেখতে যাওয়া"], ["cooking together", "একসঙ্গে রান্না করা"],
  ["a long drive with a playlist", "প্লেলিস্ট নিয়ে লম্বা ড্রাইভ"], ["stargazing", "তারা দেখা"],
];

const RELATIONSHIP_VALUES = [
  ["trust", "বিশ্বাস"], ["humour", "রসবোধ"], ["patience", "ধৈর্য"], ["honesty", "সততা"],
  ["respect", "সম্মান"], ["shared dreams", "একই স্বপ্ন"], ["kindness", "দয়া"], ["loyalty", "বিশ্বস্ততা"],
];

const STORY_SETTINGS = [
  ["school", "স্কুল"], ["a family event", "পারিবারিক অনুষ্ঠান"], ["a trip", "ভ্রমণ"],
  ["a phone call", "ফোনকল"], ["a wedding", "বিয়ের অনুষ্ঠান"], ["an exam hall", "পরীক্ষার হল"],
  ["a public bus", "গণপরিবহন"], ["a restaurant", "রেস্তোরাঁ"],
];
const STORY_ADJ = [["embarrassing", "লজ্জার"], ["awkward", "অস্বস্তিকর"], ["cringe-worthy", "গায়ে কাঁটা দেওয়া"]];

const SCENES = [
  ["a chef whose kitchen is on fire (pretend!)", "রান্নাঘরে আগুন লাগা (অভিনয়!) এক শেফ"],
  ["a cricket commentator at a final over", "ফাইনালের শেষ ওভারের ক্রিকেট কমেন্টেটর"],
  ["a superhero who forgot their power", "নিজের ক্ষমতা ভুলে যাওয়া সুপারহিরো"],
  ["someone walking on a hot road barefoot", "গরম রাস্তায় খালি পায়ে হাঁটা কেউ"],
  ["a very slow robot", "খুব ধীর একটা রোবট"],
  ["a street magician whose trick failed", "ম্যাজিক ফেল করা এক রাস্তার জাদুকর"],
  ["a baby trying to eat a lemon", "লেবু খেতে চেষ্টা করা একটা বাচ্চা"],
  ["a mountain climber reaching the top", "চূড়ায় পৌঁছানো এক পর্বতারোহী"],
  ["a cat that does not want a bath", "গোসল করতে না চাওয়া একটা বিড়াল"],
  ["a news anchor reading shocking news", "চাঞ্চল্যকর খবর পড়া সংবাদ উপস্থাপক"],
  ["someone searching for the TV remote", "টিভির রিমোট খুঁজে বেড়ানো কেউ"],
  ["a rickshaw puller racing in the rain", "বৃষ্টিতে রেস দেওয়া রিকশাচালক"],
  ["a sleepy student in the last row", "শেষ বেঞ্চের ঘুমকাতুরে ছাত্র"],
  ["a penguin on a slippery floor", "পিচ্ছিল মেঝেতে একটা পেঙ্গুইন"],
];

const SENTENCES = [
  ["Good morning everyone, today is going to be amazing.", "সবাইকে শুভ সকাল, আজকের দিনটা দারুণ হবে।"],
  ["I am not angry, I am just hungry.", "আমি রাগ করিনি, শুধু খিদে পেয়েছে।"],
  ["Please do not touch my snacks.", "দয়া করে আমার স্ন্যাকসে হাত দিও না।"],
  ["The WiFi is down and nobody knows why.", "ওয়াইফাই নেই আর কেউ জানে না কেন।"],
  ["I have made a very important decision.", "আমি একটা খুব গুরুত্বপূর্ণ সিদ্ধান্ত নিয়েছি।"],
  ["Tonight, we celebrate nothing at all.", "আজ রাতে আমরা কিছু না নিয়েই উৎসব করব।"],
];
const CHARACTERS = [
  ["a dramatic movie villain", "নাটকীয় সিনেমার ভিলেন"], ["an excited sports commentator", "উত্তেজিত খেলার ধারাভাষ্যকার"],
  ["a very polite ghost", "খুব ভদ্র একটা ভূত"], ["a grandma giving life advice", "জীবনের উপদেশ দেওয়া এক দাদী"],
  ["a sleepy robot", "ঘুমকাতুরে রোবট"], ["a pirate captain", "জলদস্যুদের ক্যাপ্টেন"],
  ["a tour guide who is lost", "পথ হারানো ট্যুর গাইড"], ["a cartoon squirrel", "কার্টুনের কাঠবিড়ালি"],
];

const PRODUCTS = [
  ["invisible socks", "অদৃশ্য মোজা"], ["an umbrella for fish", "মাছের জন্য ছাতা"],
  ["a pillow that tells bedtime jokes", "ঘুমের আগে জোক শোনানো বালিশ"], ["a spoon that never gets lost", "কখনো না হারানো চামচ"],
  ["shoes that walk by themselves", "নিজে নিজে হাঁটা জুতা"], ["a toothbrush that sings", "গান গাওয়া টুথব্রাশ"],
  ["a bag that carries your worries", "দুশ্চিন্তা বয়ে নেওয়া ব্যাগ"], ["a clock that runs only on weekends", "শুধু ছুটির দিনে চলা ঘড়ি"],
  ["chai that makes you instantly wise", "মুহূর্তে জ্ঞানী বানিয়ে দেওয়া চা"], ["a fan that blows only compliments", "শুধু প্রশংসার বাতাস দেওয়া ফ্যান"],
];

const LIST_THINGS = [
  ["fruits", "ফলের নাম", "easy"], ["animals", "প্রাণীর নাম", "easy"], ["colours", "রঙের নাম", "easy"],
  ["countries", "দেশের নাম", "medium"], ["cities", "শহরের নাম", "medium"], ["movies", "সিনেমার নাম", "medium"],
  ["songs", "গানের নাম", "medium"], ["cricket players", "ক্রিকেটারের নাম", "medium", "জন"],
  ["words that start with the letter B", "'ব' দিয়ে শুরু হওয়া শব্দ", "hard"],
  ["things you can find in a kitchen", "রান্নাঘরে পাওয়া যায় এমন জিনিস", "easy"],
  ["rivers of the world", "পৃথিবীর নদীর নাম", "hard"], ["words that rhyme with 'night'", "'রাত' এর সঙ্গে মিলে এমন শব্দ", "hard"],
];

const DRAW_THINGS = [
  ["a monster who loves flowers", "ফুল ভালোবাসে এমন একটা দানব"], ["a bus with square wheels", "চৌকো চাকার একটা বাস"],
  ["a snowman at the beach", "সমুদ্রের ধারে একটা তুষারমানব"], ["your own made-up superhero", "তোমার নিজের বানানো সুপারহিরো"],
  ["a house with a garden", "বাগানওয়ালা একটা বাড়ি"], ["a cat riding a bicycle", "সাইকেল চালানো বিড়াল"],
  ["your best friend's face", "তোমার প্রিয় বন্ধুর মুখ"], ["a robot eating biryani", "বিরিয়ানি খাওয়া রোবট"],
  ["the sun wearing sunglasses", "সানগ্লাস পরা সূর্য"], ["a boat in a storm", "ঝড়ের মধ্যে একটা নৌকা"],
  ["a very tall giraffe", "খুব লম্বা একটা জিরাফ"], ["your dream house", "তোমার স্বপ্নের বাড়ি"],
];

const TWISTERS = [
  "She sells seashells by the seashore.",
  "Red lorry, yellow lorry.",
  "Peter Piper picked a peck of pickled peppers.",
  "Unique New York, you know you need unique New York.",
  "Betty Botter bought some butter.",
  "Fresh fried fish, fish fresh fried.",
  "I scream, you scream, we all scream for ice cream.",
  "How can a clam cram in a clean cream can?",
];

const MIMICS = [
  ["a monkey", "বানর"], ["a rooster at dawn", "ভোরের মোরগ"], ["an elephant drinking water", "পানি খাওয়া হাতি"],
  ["a barber", "নাপিত"], ["a teacher angry at the class", "ক্লাসের উপর রাগী শিক্ষক"], ["a snake charmer", "সাপুড়ে"],
  ["a fan spinning at full speed", "সর্বোচ্চ গতিতে ঘুরতে থাকা ফ্যান"], ["a bus conductor calling passengers", "যাত্রী ডাকা বাসের কন্ডাক্টর"],
  ["a baby learning to walk", "হাঁটতে শেখা বাচ্চা"], ["a phone on vibrate", "ভাইব্রেট মোডে থাকা ফোন"],
];

const STORY_WORDS = [
  ["mango", "আম"], ["umbrella", "ছাতা"], ["rocket", "রকেট"], ["tea", "চা"], ["thief", "চোর"],
  ["rainbow", "রংধনু"], ["goat", "ছাগল"], ["cricket bat", "ক্রিকেট ব্যাট"], ["treasure", "গুপ্তধন"],
  ["lighthouse", "বাতিঘর"], ["dragon", "ড্রাগন"], ["rickshaw", "রিকশা"], ["wedding", "বিয়ে"],
  ["monsoon", "বর্ষা"], ["balloon", "বেলুন"], ["mirror", "আয়না"],
];

const NONSENSE_WORDS = [
  ["mango", "আম"], ["rickshaw", "রিকশা"], ["samosa", "সমুচা"], ["banana", "কলা"],
  ["potato", "আলু"], ["umbrella", "ছাতা"],
];

const BELOVED = [
  ["your phone", "তোমার ফোন"], ["a plate of biryani", "এক প্লেট বিরিয়ানি"], ["your pillow", "তোমার বালিশ"],
  ["the WiFi router", "ওয়াইফাই রাউটার"], ["a cup of chai", "এক কাপ চা"], ["your alarm clock", "তোমার অ্যালার্ম ঘড়ি"],
];

const PHOTO_PROMPTS = [
  ["something that is red", "লাল রঙের কিছু"], ["a face hidden in an everyday object", "রোজকার কোনো জিনিসে লুকানো একটা মুখ"],
  ["the messiest corner near you (be honest)", "কাছের সবচেয়ে এলোমেলো কোণ (সৎভাবে)"], ["something you have had for years", "অনেক বছর ধরে যা তোমার কাছে আছে"],
  ["something blue", "নীল রঙের কিছু"], ["the weirdest thing within arm's reach", "হাতের কাছের সবচেয়ে অদ্ভুত জিনিস"],
  ["something older than you", "তোমার চেয়ে পুরনো কিছু"], ["something that makes you smile", "যা দেখলে তুমি হাসো"],
  ["the most useless object nearby", "কাছাকাছি সবচেয়ে অকেজো জিনিস"], ["your favourite mug or cup", "তোমার প্রিয় কাপ বা মগ"],
  ["a shadow that looks like an animal", "পশুর মতো দেখতে একটা ছায়া"], ["something round", "গোল কিছু"],
];

const TWISTS = [
  ["in slow motion", "স্লো মোশনে"], ["in a whisper", "ফিসফিস করে"],
  ["like a movie-trailer narrator", "সিনেমার ট্রেইলারের ধারাভাষ্যকারের মতো"], ["without smiling at all", "একটুও না হেসে"],
  ["in a sing-song voice", "গানের সুরে"], ["as fast as you possibly can", "যতটা দ্রুত সম্ভব"],
  ["using only one hand", "শুধু এক হাত ব্যবহার করে"], ["in the most dramatic way possible", "যতটা সম্ভব নাটকীয়ভাবে"],
];

const DEEP_TRUTHS = [
  ["What is a compliment you still think about?", "এমন কোন প্রশংসা যা এখনো তোমার মনে পড়ে?"],
  ["What is one thing you would do differently if nobody could judge you?", "কেউ বিচার করবে না জানলে কোন একটা কাজ তুমি অন্যভাবে করতে?"],
  ["Who changed your life the most, and what did they do?", "কে তোমার জীবন সবচেয়ে বেশি বদলে দিয়েছে এবং কীভাবে?"],
  ["What is something small that you are secretly proud of?", "এমন ছোট কী আছে যা নিয়ে তুমি গোপনে গর্ব করো?"],
  ["What is a risk you are glad you took?", "কোন ঝুঁকি নিয়েছিলে বলে আজ খুশি?"],
  ["What would you tell yourself on the worst day of your year?", "বছরের সবচেয়ে খারাপ দিনে নিজেকে কী বলতে?"],
  ["Which habit of yours would you pass on to your children?", "তোমার কোন অভ্যাসটা তুমি সন্তানকে শেখাতে চাও?"],
  ["What is the best advice you ignored?", "সবচেয়ে ভালো কোন পরামর্শ তুমি শোননি?"],
  ["What do you hope people say about you when you are not in the room?", "তুমি না থাকলে মানুষ তোমার সম্পর্কে কী বলুক, এটা চাও?"],
];

const MEAL_STYLES = [
  ["a nature-documentary narrator", "প্রকৃতি-বিষয়ক ডকুমেন্টারির ধারাভাষ্যকার"], ["a horror-movie trailer voice", "ভুতের সিনেমার ট্রেইলারের কণ্ঠ"],
  ["a bedtime-story reader", "ঘুমপাড়ানি গল্প বলা কেউ"], ["a live sports commentator", "লাইভ খেলার ধারাভাষ্যকার"],
  ["a news anchor with breaking news", "ব্রেকিং নিউজ পড়া সংবাদ উপস্থাপক"],
];

// ───────────────────────────── helpers ─────────────────────────────

const LEVEL_SECONDS = { easy: 15, medium: 20, hard: 30 };
const LEVEL_COUNT = { easy: 5, medium: 7, hard: 10 };
const bnDigits = (n) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);

function two(list) {
  const [a, b] = pickN(list, 2);
  return [a, b];
}

// ───────────────────────────── families ─────────────────────────────
// make(level, ctx) -> { en, bn }. ctx = { player, other, hasOther }.

const FAMILIES = [
  // ---------------- TRUTH ----------------
  {
    id: "wyr", kind: "truth", cats: ["funny", "creative", "personal", "random"], levels: ["easy", "medium", "hard"],
    make: () => {
      const [a, b] = two(WYR);
      return T(
        `Would you rather ${en(a)}, or ${en(b)}? Defend your choice.`,
        `তুমি কোনটা বেছে নিতে — ${bn(a)}, নাকি ${bn(b)}? যুক্তি দাও।`
      );
    },
  },
  {
    id: "rank", kind: "truth", cats: ["funny", "friendship", "random"], levels: ["easy", "medium"],
    make: () => {
      const theme = pick(RANK_THEMES);
      const items = pickN(theme.items, 3);
      return T(
        `Rank these from ${en(theme.crit)} to least: ${items.map(en).join(", ")}. Explain your order.`,
        `${bn(theme.crit)} থেকে কম ক্রমে সাজাও: ${items.map(bn).join(", ")}। কেন এভাবে সাজালে বলো।`
      );
    },
  },
  {
    id: "rate-other", kind: "truth", cats: ["friendship", "funny"], levels: ["easy", "medium"], needsOther: true,
    make: (lv, ctx) => {
      const trait = pick(RATE_TRAITS);
      return T(
        `Give ${ctx.other} a score out of 10 for ${en(trait)}, then explain the score.`,
        `${ctx.other}-কে ${bn(trait)}-এর জন্য ১০-এ কত দেবে? কেন, বুঝিয়ে বলো।`
      );
    },
  },
  {
    id: "scenario", kind: "truth", cats: ["adventure", "creative", "funny"], levels: ["easy", "medium", "hard"],
    make: () => {
      const s = pick(SCENARIOS);
      return T(
        `Imagine you are ${en(s)}. What is the first thing you do?`,
        `ভাবো তুমি ${bn(s)}। প্রথমে কী করবে?`
      );
    },
  },
  {
    id: "superlative", kind: "truth", cats: ["personal", "embarrassing", "funny"], levels: ["easy", "medium", "hard"],
    make: () => {
      const q = pick(SUPERLATIVE_TRUTHS);
      return T(en(q), bn(q));
    },
  },
  {
    id: "past-self", kind: "truth", cats: ["personal"], levels: ["medium", "hard"],
    make: (lv) => {
      const years = lv === "hard" ? pick([10, 15]) : pick([3, 5]);
      return T(
        `What would the you of ${years} years ago be most surprised to learn about you today?`,
        `${bnDigits(years)} বছর আগের তুমি আজকের তোমার সম্পর্কে কোন কথাটা জানলে সবচেয়ে অবাক হতো?`
      );
    },
  },
  {
    id: "most-likely", kind: "truth", cats: ["friendship", "funny", "random"], levels: ["easy", "medium"],
    make: () => {
      const m = pick(MOST_LIKELY);
      return T(
        `Who in this room is most likely to ${en(m)}? Explain why you picked them.`,
        `এই রুমে কে সবচেয়ে বেশি সম্ভাবনা রাখে যে সে ${bn(m)}? কেন তাকে বেছে নিলে?`
      );
    },
  },
  {
    id: "hot-take", kind: "truth", cats: ["random", "funny", "creative"], levels: ["easy", "medium"],
    make: () => {
      const h = pick(HOT_TAKES);
      return T(
        `Hot take: "${en(h)}" Agree or disagree, and why?`,
        `গরম মত: "${bn(h)}" একমত না দ্বিমত, কেন?`
      );
    },
  },
  {
    id: "deep", kind: "truth", cats: ["personal", "relationship", "friendship"], levels: ["medium", "hard"],
    make: () => {
      const q = pick(DEEP_TRUTHS);
      return T(en(q), bn(q));
    },
  },
  {
    id: "date-idea", kind: "truth", cats: ["romantic", "relationship"], levels: ["easy", "medium"],
    make: () => {
      const items = pickN(DATE_IDEAS, 3);
      return T(
        `Pick the best for a perfect day out and say why: ${items.map(en).join(", ")} or something else?`,
        `নিখুঁত একটা দিনের জন্য কোনটা বেছে নেবে এবং কেন: ${items.map(bn).join(", ")}, নাকি অন্য কিছু?`
      );
    },
  },
  {
    id: "values", kind: "truth", cats: ["relationship", "romantic", "personal"], levels: ["medium", "hard"],
    make: () => {
      const items = pickN(RELATIONSHIP_VALUES, 3);
      return T(
        `Which matters most in a long-lasting relationship: ${items.map(en).join(", ")}? Why?`,
        `দীর্ঘ সম্পর্কের জন্য কোনটা সবচেয়ে জরুরি: ${items.map(bn).join(", ")}? কেন?`
      );
    },
  },
  {
    id: "story-embarrass", kind: "truth", cats: ["embarrassing", "funny"], levels: ["easy", "medium"],
    make: () => {
      const adj = pick(STORY_ADJ);
      const set = pick(STORY_SETTINGS);
      return T(
        `Tell your most ${en(adj)} story from ${en(set)}.`,
        `${bn(set)}-এ ঘটা তোমার সবচেয়ে ${bn(adj)} ঘটনাটা বলো।`
      );
    },
  },

  // ---------------- DARE ----------------
  {
    id: "act", kind: "dare", cats: ["funny", "creative", "embarrassing"], levels: ["easy", "medium", "hard"], proof: "video", twist: true,
    make: (lv) => {
      const s = pick(SCENES);
      const sec = LEVEL_SECONDS[lv];
      return T(
        `Act out ${en(s)} for ${sec} seconds, with no talking.`,
        `কথা না বলে ${bnDigits(sec)} সেকেন্ড ধরে ${bn(s)}-এর অভিনয় করো।`
      );
    },
  },
  {
    id: "voice-style", kind: "dare", cats: ["funny", "creative", "embarrassing"], levels: ["easy", "medium", "hard"], proof: "voice", twist: true,
    make: () => {
      const s = pick(SENTENCES);
      const c = pick(CHARACTERS);
      return T(
        `Say "${en(s)}" in the voice of ${en(c)}.`,
        `"${bn(s)}" — এই কথাটা ${bn(c)}-এর গলায় বলো।`
      );
    },
  },
  {
    id: "ad", kind: "dare", cats: ["creative", "funny"], levels: ["medium", "hard"], proof: "video", twist: true,
    make: (lv) => {
      const p = pick(PRODUCTS);
      const sec = lv === "hard" ? 20 : 15;
      return T(
        `Make a ${sec}-second TV ad for ${en(p)}. Be as dramatic as you can.`,
        `${bn(p)}-এর জন্য ${bnDigits(sec)} সেকেন্ডের একটা টিভি বিজ্ঞাপন বানাও। যত নাটকীয় পারো।`
      );
    },
  },
  {
    id: "speed-list", kind: "dare", cats: ["adventure", "random"], levels: ["easy", "medium", "hard"], proof: "voice",
    make: (lv) => {
      const pool = LIST_THINGS.filter((x) => x[2] === lv);
      const thing = pick(pool.length ? pool : LIST_THINGS);
      const n = LEVEL_COUNT[lv];
      const sec = lv === "hard" ? 20 : lv === "medium" ? 25 : 20;
      const cls = thing[3] || "টি";
      return T(
        `Name ${n} ${en(thing)} in ${sec} seconds.`,
        `${bnDigits(sec)} সেকেন্ডে ${bnDigits(n)}${cls} ${bn(thing)} বলো।`
      );
    },
  },
  {
    id: "draw", kind: "dare", cats: ["creative"], levels: ["easy", "medium"], proof: "photo",
    make: () => {
      const d = pick(DRAW_THINGS);
      return T(
        `Draw ${en(d)} with your non-dominant hand, then show it to everyone.`,
        `যে হাতে লেখো না সেই হাতে ${bn(d)} আঁকো, তারপর সবাইকে দেখাও।`
      );
    },
  },
  {
    id: "twister", kind: "dare", cats: ["funny", "embarrassing", "random"], levels: ["medium", "hard"], proof: "voice",
    make: (lv) => {
      const times = lv === "hard" ? 5 : 3;
      const twister = pick(TWISTERS);
      return T(
        `Say this tongue twister ${times} times fast: "${twister}"`,
        `এই টাং টুইস্টারটা দ্রুত ${bnDigits(times)} বার বলো: "${twister}"`
      );
    },
  },
  {
    id: "with-other", kind: "dare", cats: ["friendship", "funny"], levels: ["easy", "medium"], proof: "video", needsOther: true, twist: true,
    make: (lv, ctx) => {
      const opts = [
        T(`Give ${ctx.other} the most dramatic compliment you can think of, for 15 seconds.`,
          `${ctx.other}-কে ১৫ সেকেন্ড ধরে সবচেয়ে নাটকীয় ভঙ্গিতে প্রশংসা করো।`),
        T(`Interview ${ctx.other} as if they are a world-famous chef. Ask three questions.`,
          `${ctx.other}-কে বিশ্ববিখ্যাত শেফ ধরে নিয়ে তিনটা প্রশ্ন করে ইন্টারভিউ নাও।`),
        T(`Try to make ${ctx.other} laugh within 20 seconds without touching them.`,
          `${ctx.other}-কে না ছুঁয়ে ২০ সেকেন্ডের মধ্যে হাসানোর চেষ্টা করো।`),
        T(`Announce ${ctx.other}'s biggest talent as if you are a stadium announcer.`,
          `স্টেডিয়ামের ঘোষকের মতো করে ${ctx.other}-এর সবচেয়ে বড় প্রতিভাটা ঘোষণা করো।`),
      ];
      return pick(opts);
    },
  },
  {
    id: "mimic", kind: "dare", cats: ["funny", "adventure"], levels: ["easy", "medium"], proof: "video", twist: true,
    make: () => {
      const m = pick(MIMICS);
      return T(
        `Imitate ${en(m)} until someone guesses what you are.`,
        `কেউ ধরতে না পারা পর্যন্ত ${bn(m)}-এর অনুকরণ করো।`
      );
    },
  },
  {
    id: "story-words", kind: "dare", cats: ["creative", "adventure"], levels: ["medium", "hard"], proof: "voice",
    make: (lv) => {
      const n = lv === "hard" ? 4 : 3;
      const words = pickN(STORY_WORDS, n);
      const sec = lv === "hard" ? 40 : 30;
      return T(
        `Tell a ${sec}-second story that includes: ${words.map(en).join(", ")}.`,
        `${bnDigits(sec)} সেকেন্ডের একটা গল্প বলো যেখানে থাকবে: ${words.map(bn).join(", ")}।`
      );
    },
  },
  {
    id: "nonsense-song", kind: "dare", cats: ["funny", "embarrassing"], levels: ["easy", "medium"], proof: "voice", twist: false,
    make: () => {
      const w = pick(NONSENSE_WORDS);
      return T(
        `Sing the chorus of any song you like, but replace every word with "${en(w)}".`,
        `তোমার পছন্দের যেকোনো গানের কোরাস গাও, কিন্তু প্রতিটি শব্দের জায়গায় বলো "${bn(w)}"।`
      );
    },
  },
  {
    id: "photo-hunt", kind: "dare", cats: ["adventure", "creative", "random"], levels: ["easy", "medium"], proof: "photo",
    make: () => {
      const p = pick(PHOTO_PROMPTS);
      return T(
        `Take a photo of ${en(p)} within 30 seconds and share it.`,
        `৩০ সেকেন্ডের মধ্যে ${bn(p)}-এর একটা ছবি তুলে দেখাও।`
      );
    },
  },
  {
    id: "love-poem", kind: "dare", cats: ["romantic", "creative"], levels: ["easy", "medium"], proof: "voice", twist: true,
    make: () => {
      const b = pick(BELOVED);
      return T(
        `Write and perform a two-line love poem addressed to ${en(b)}.`,
        `${bn(b)}-কে উদ্দেশ্য করে দুই লাইনের একটা প্রেমের কবিতা লিখে আবৃত্তি করো।`
      );
    },
  },
  {
    id: "describe-meal", kind: "dare", cats: ["funny", "creative"], levels: ["easy", "medium"], proof: "voice", twist: false,
    make: () => {
      const st = pick(MEAL_STYLES);
      return T(
        `Describe the last thing you ate as if you were ${en(st)}.`,
        `সর্বশেষ যা খেয়েছ সেটা বর্ণনা করো, যেন তুমি ${bn(st)}।`
      );
    },
  },
  {
    id: "exact-words", kind: "dare", cats: ["creative", "random"], levels: ["easy", "medium", "hard"], proof: "voice", twist: false,
    make: (lv) => {
      const n = lv === "hard" ? 7 : lv === "medium" ? 10 : 15;
      return T(
        `Tell everyone about your day in exactly ${n} words.`,
        `ঠিক ${bnDigits(n)}টি শব্দে সবাইকে তোমার দিনের কথা বলো।`
      );
    },
  },
  {
    id: "compliments", kind: "dare", cats: ["relationship", "friendship"], levels: ["easy", "medium"], proof: "voice", needsOther: true,
    make: (lv, ctx) =>
      T(
        `Say three sincere compliments to ${ctx.other}, one sentence each.`,
        `${ctx.other}-কে তিনটা আন্তরিক প্রশংসা করো, প্রতিটি এক বাক্যে।`
      ),
  },
];

const TWIST_BONUS = 2;

// ───────────────────────────── public API ─────────────────────────────

function hashId(text) {
  return "gen:" + crypto.createHash("sha1").update(text).digest("hex").slice(0, 12);
}

/**
 * Generate one card.
 * opts: { kind, categories, difficulty ("easy"|"medium"|"hard"), player, other,
 *         excludeIds (Set), twistChance }
 * Returns { id, kind, category, difficulty, proofType, textEn, textBn, twist,
 *           twistBonus, family } or null if nothing matches.
 */
function generateCard(opts) {
  const {
    kind, categories, difficulty = "medium", player = "", other = "",
    excludeIds = new Set(), twistChance = 0.18,
  } = opts;
  const hasOther = Boolean(other);
  let fams = FAMILIES.filter(
    (f) => f.kind === kind && (!f.needsOther || hasOther) && f.cats.some((c) => categories.includes(c))
  );
  const atLevel = fams.filter((f) => f.levels.includes(difficulty));
  if (atLevel.length) fams = atLevel;
  if (!fams.length) return null;

  for (let attempt = 0; attempt < 8; attempt++) {
    const fam = pick(fams);
    const level = fam.levels.includes(difficulty) ? difficulty : pick(fam.levels);
    const body = fam.make(level, { player, other, hasOther });
    let textEn = body.en;
    let textBn = body.bn;
    let twist = false;
    if (kind === "dare" && fam.twist && Math.random() < twistChance) {
      const tw = pick(TWISTS);
      textEn += ` ⚡ Twist: do it ${en(tw)}.`;
      textBn += ` ⚡ টুইস্ট: এটা করো ${bn(tw)}।`;
      twist = true;
    }
    const id = hashId(textEn);
    if (excludeIds.has(id) && attempt < 7) continue;
    const cats = fam.cats.filter((c) => categories.includes(c));
    return {
      id, kind, family: fam.id,
      category: pick(cats.length ? cats : fam.cats),
      difficulty: level,
      proofType: fam.proof || "text",
      textEn, textBn, twist, twistBonus: twist ? TWIST_BONUS : 0,
    };
  }
  return null;
}

/** Rough count of distinct cards the generator can produce (for docs/admin). */
function estimateVariety() {
  const n = (a) => a.length;
  const c2 = (k) => (k * (k - 1)) / 2;
  const c3 = (k) => (k * (k - 1) * (k - 2)) / 6;
  return Math.round(
    c2(n(WYR)) +
    RANK_THEMES.reduce((s, t) => s + c3(n(t.items)), 0) +
    n(RATE_TRAITS) * 3 + n(SCENARIOS) + n(SUPERLATIVE_TRUTHS) + 6 + n(MOST_LIKELY) + n(HOT_TAKES) +
    c3(n(DATE_IDEAS)) + c3(n(RELATIONSHIP_VALUES)) + n(STORY_ADJ) * n(STORY_SETTINGS) +
    n(SCENES) * 3 + n(SENTENCES) * n(CHARACTERS) + n(PRODUCTS) * 2 + n(LIST_THINGS) +
    n(DRAW_THINGS) + n(TWISTERS) * 2 + 4 + n(MIMICS) + c3(n(STORY_WORDS)) * 2 +
    n(NONSENSE_WORDS) + n(PHOTO_PROMPTS) + n(BELOVED) + n(DEEP_TRUTHS) + n(MEAL_STYLES) + 12
  );
}

module.exports = { generateCard, estimateVariety, FAMILIES, TWIST_BONUS };
