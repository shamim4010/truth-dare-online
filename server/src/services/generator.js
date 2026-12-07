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
 * SHORT & SIMPLE RULE (user order, 2026-12-06): every generated card is one
 * brief, plain action or question — at EVERY difficulty. Hard means a
 * bolder task, never a longer sentence: no multi-clause templates, no
 * "explain/defend why" tails. A hard length guard below (MAX_LEN) rejects
 * and regenerates anything over the cap, so a future template edit cannot
 * quietly bring long cards back.
 *
 * Content is safe and age-appropriate on purpose: nothing sexual, nothing
 * that risks injury, nothing that needs a third party's consent.
 *
 * NORMALITY RETUNE (user order, 2026-12-07): random cards should read as
 * NORMAL, everyday content — friends, food, phone, school/college,
 * family, daily habits, small funny tasks. The slot banks below were
 * pruned of their most fantastical/extreme entries (mind-reading, pet
 * dragons, invisibility, desert-island scenarios...) in favour of
 * ordinary daily-life material. "Hard" stays a bolder or tighter version
 * of a NORMAL task (more items, less time, a stricter constraint) —
 * never something extreme. Keep future bank edits inside that register.
 *
 * ADULT MODE (user order, 2026-12-07): a separate ADULT_FAMILIES set holds
 * the flirty / romantic / daring content for the "adult" room mode (18+).
 * It is reachable ONLY when generateCard is called with { adult: true },
 * which game.js does exclusively for rooms whose mode is "adult" — the
 * regular FAMILIES list can never produce it, and adult families are never
 * mixed into regular generation. The same MAX_LEN caps apply.
 *
 * MODE AWARENESS: every family carries `modes` (the room modes it suits).
 * generateCard prefers families tagged for the room's mode (affinity
 * weighting), so Funny rooms draw mostly funny families, Couples rooms
 * romantic ones, Challenge rooms task-heavy ones, and so on — on top of
 * the per-mode category sets in game.js MODE_CATEGORIES.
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

// Hard length caps for GENERATED text (characters, twist suffix included).
// Bangla script measures longer per word, so its cap is higher.
const MAX_LEN = {
  truth: { en: 92, bn: 118 },
  dare: { en: 104, bn: 128 },
};

// ───────────────────────────── slot banks ─────────────────────────────

const WYR = [
  ["be late always", "সবসময় দেরি করা"],
  ["be early always", "সবসময় আগে পৌঁছানো"],
  ["quit social media", "সোশ্যাল মিডিয়া ছাড়া"],
  ["quit movies forever", "সিনেমা একদম ছাড়া"],
  ["lose your phone for a month", "এক মাস ফোন ছাড়া থাকা"],
  ["lose your voice for a week", "এক সপ্তাহ কথা বন্ধ থাকা"],
  ["always take the stairs", "সবসময় সিঁড়ি দিয়ে ওঠা"],
  ["never wait in a long queue", "লম্বা লাইনে কখনো দাঁড়াতে না হওয়া"],
  ["speak every language", "সব ভাষায় কথা বলা"],
  ["know the lyrics to every song", "সব গানের কথা মুখস্থ থাকা"],
  ["eat your favourite food daily", "প্রতিদিন প্রিয় খাবার খাওয়া"],
  ["never eat your favourite food", "প্রিয় খাবার আর না খাওয়া"],
  ["have no electricity at home", "বাসায় বিদ্যুৎ না থাকা"],
  ["live without music", "গান ছাড়া বাঁচা"],
  ["live without sweets", "মিষ্টি ছাড়া বাঁচা"],
  ["be famous for something silly", "হাস্যকর কারণে বিখ্যাত হওয়া"],
  ["be unknown but happy", "অজানা কিন্তু সুখী থাকা"],
  ["visit your childhood for a day", "একদিন ছোটবেলায় ফেরা"],
  ["see one day of your future", "ভবিষ্যতের একদিন দেখা"],
  ["finish work one hour early daily", "প্রতিদিন এক ঘণ্টা আগে কাজ শেষ করা"],
  ["always find the right words", "সবসময় ঠিক কথাটা খুঁজে পাওয়া"],
  ["dream job, low pay", "কম বেতনে স্বপ্নের চাকরি"],
  ["boring job, high pay", "বেশি বেতনে একঘেয়ে চাকরি"],
  ["always say what you think", "মনের কথা সবসময় বলা"],
  ["never say what you think", "মনের কথা কখনো না বলা"],
  ["free bus rides forever", "সারাজীবন ফ্রি বাস ভ্রমণ"],
  ["own a friendly pet cat", "বন্ধুসুলভ একটা পোষা বিড়াল রাখা"],
  ["have a friend in every city", "প্রতিটি শহরে একজন বন্ধু থাকা"],
  ["cook every meal yourself", "নিজের সব খাবার নিজে রান্না করা"],
  ["wake up early without an alarm", "অ্যালার্ম ছাড়াই ভোরে ওঠা"],
  ["live in a treehouse", "গাছবাড়িতে থাকা"],
  ["live on a boat", "নৌকায় থাকা"],
  ["sing instead of speak", "কথার বদলে গান গাওয়া"],
  ["have a super-loud laugh", "খুব জোরে হাসির আওয়াজ"],
  ["be the funniest here", "এখানে সবচেয়ে মজার হওয়া"],
  ["be the smartest here", "এখানে সবচেয়ে বুদ্ধিমান হওয়া"],
  ["be the bravest here", "এখানে সবচেয়ে সাহসী হওয়া"],
  ["never sleep, never tire", "না ঘুমিয়েও ক্লান্ত না হওয়া"],
  ["sleep 12 hours daily", "প্রতিদিন ১২ ঘণ্টা ঘুমানো"],
  ["forget all your passwords", "সব পাসওয়ার্ড ভুলে যাওয়া"],
  ["text only in rhymes", "শুধু ছড়ায় মেসেজ লেখা"],
];

// Ranking themes: [criterion, items] — template ranks best -> worst.
const RANK_THEMES = [
  {
    crit: ["tastiest", "সবচেয়ে সুস্বাদু"],
    items: [["biryani", "বিরিয়ানি"], ["fuchka", "ফুচকা"], ["pizza", "পিৎজা"], ["rainy-day khichuri", "বৃষ্টির খিচুড়ি"], ["fried chicken", "ফ্রাইড চিকেন"], ["mango", "আম"], ["ice cream", "আইসক্রিম"], ["singara", "সিঙ্গারা"]],
  },
  {
    crit: ["hardest to quit", "ছাড়া সবচেয়ে কঠিন"],
    items: [["your phone", "তোমার ফোন"], ["music", "গান"], ["sleep-ins", "দেরি করে ঘুম"], ["tea or coffee", "চা বা কফি"], ["the internet", "ইন্টারনেট"], ["junk food", "ফাস্ট ফুড"], ["gaming", "গেমিং"], ["friends' company", "বন্ধুদের সঙ্গ"]],
  },
  {
    crit: ["scariest", "সবচেয়ে ভয়ের"],
    items: [["public speaking", "সবার সামনে বক্তৃতা"], ["cockroaches", "তেলাপোকা"], ["results day", "ফলাফলের দিন"], ["being lost in a new city", "নতুন শহরে হারানো"], ["a dark room alone", "একা অন্ধকার ঘর"], ["heights", "উঁচু জায়গা"], ["an unknown call", "অচেনা কল"]],
  },
  {
    crit: ["most overrated", "সবচেয়ে বাড়িয়ে বলা"],
    items: [["fancy cafés", "দামি ক্যাফে"], ["birthday surprises", "জন্মদিনের সারপ্রাইজ"], ["early mornings", "ভোরে ওঠা"], ["group selfies", "গ্রুপ সেলফি"], ["new year resolutions", "নতুন বছরের সংকল্প"], ["horror movies", "ভয়ের সিনেমা"], ["luxury brands", "ব্র্যান্ডের জিনিস"]],
  },
  {
    crit: ["most embarrassing", "ধরা পড়লে সবচেয়ে লজ্জার"],
    items: [["singing alone", "একা গান গাওয়া"], ["talking to yourself", "নিজের সঙ্গে কথা বলা"], ["dancing at a mirror", "আয়নার সামনে নাচ"], ["rehearsing a chat", "কথার মহড়া"], ["re-reading old chats", "পুরনো চ্যাট পড়া"], ["practising a speech", "বক্তৃতা প্র্যাকটিস"]],
  },
  {
    crit: ["best evening plan", "সেরা সন্ধ্যার প্ল্যান"],
    items: [["a long walk", "লম্বা হাঁটা"], ["a movie marathon", "সিনেমা ম্যারাথন"], ["cooking something new", "নতুন রান্না"], ["friends' adda", "বন্ধুদের আড্ডা"], ["a gaming session", "গেমিং সেশন"], ["sleeping early", "তাড়াতাড়ি ঘুম"], ["a rooftop adda", "ছাদে আড্ডা"]],
  },
];

const RATE_TRAITS = [
  ["sense of humour", "রসবোধ"], ["dancing", "নাচ"], ["cooking", "রান্না"], ["acting", "অভিনয়"],
  ["being on time", "সময়ানুবর্তিতা"], ["giving advice", "পরামর্শ দেওয়া"], ["singing", "গান গাওয়া"],
  ["storytelling", "গল্প বলা"], ["keeping secrets", "গোপন কথা রাখা"], ["patience", "ধৈর্য"],
  ["bravery", "সাহস"], ["style", "স্টাইল"], ["luck", "ভাগ্য"], ["listening", "মন দিয়ে শোনা"],
];

const SCENARIOS = [
  ["stuck in a lift with a stranger", "অচেনার সঙ্গে লিফটে আটকে আছ"],
  ["get a free flight in 2 hours", "২ ঘণ্টা পর ফ্রি ফ্লাইট পেয়েছ"],
  ["only you know the WiFi password", "শুধু তুমি ওয়াইফাই পাসওয়ার্ড জানো"],
  ["your phone is at 2% in a new city", "নতুন শহরে ফোনের চার্জ মাত্র ২%"],
  ["in charge of school for a day", "একদিন স্কুলের দায়িত্বে আছ"],
  ["you get a surprise day off", "হঠাৎ একদিনের ছুটি পেয়েছ"],
  ["the power is out all evening", "সন্ধ্যা থেকে সারারাত বিদ্যুৎ নেই"],
  ["you wake up an hour late on exam day", "পরীক্ষার দিন এক ঘণ্টা দেরিতে ঘুম ভেঙেছে"],
  ["a younger cousin asks you for life advice", "ছোট এক কাজিন তোমার কাছে জীবনের পরামর্শ চায়"],
  ["relive one day of your life", "জীবনের একটা দিন আবার বাঁচতে পারবে"],
  ["you are cooking dinner for 8 guests tonight", "আজ রাতে ৮ জন অতিথির রান্না তোমার দায়িত্বে"],
  ["get the mic at a big wedding", "বড় বিয়েতে হঠাৎ মাইক পেয়েছ"],
  ["a famous person moves next door", "বিখ্যাত কেউ পাশের বাসায় এসেছে"],
  ["24 hours free, no phone", "২৪ ঘণ্টা ফ্রি, ফোন ছাড়া"],
  ["you forgot a close friend's birthday", "ঘনিষ্ঠ বন্ধুর জন্মদিন ভুলে গেছ"],
  ["your umbrella breaks in heavy rain", "প্রবল বৃষ্টিতে তোমার ছাতা ভেঙে গেছে"],
];

const SUPERLATIVE_TRUTHS = [
  ["Your most awkward sent message?", "তোমার পাঠানো সবচেয়ে অস্বস্তিকর মেসেজ?"],
  ["Worst gift you gave or got?", "দেওয়া বা পাওয়া সবচেয়ে খারাপ উপহার?"],
  ["Luckiest thing that happened to you?", "তোমার জীবনের সবচেয়ে ভাগ্যবান ঘটনা?"],
  ["Strangest thing you believed as a kid?", "ছোটবেলায় বিশ্বাস করা সবচেয়ে অদ্ভুত জিনিস?"],
  ["Something you pretend to like?", "কোন জিনিস পছন্দের ভান করো?"],
  ["Your most useless talent?", "তোমার সবচেয়ে অকেজো প্রতিভা?"],
  ["Longest you stayed awake? Why?", "সবচেয়ে বেশি কতক্ষণ জেগে ছিলে? কেন?"],
  ["A lie that grew too big?", "কোন মিথ্যা অনেক বড় হয়ে গিয়েছিল?"],
  ["Bravest thing nobody knows?", "কেউ না জানা সবচেয়ে সাহসী কাজ?"],
  ["Small thing that ruins your mood?", "কোন ছোট জিনিস মন খারাপ করে দেয়?"],
  ["Last thing you searched for on your phone?", "ফোনে শেষ কী সার্চ করেছিলে?"],
  ["A small daily habit you never skip?", "কোন ছোট অভ্যাস তুমি কখনো বাদ দাও না?"],
  ["Your most-used app this week?", "এই সপ্তাহে তোমার সবচেয়ে বেশি ব্যবহৃত অ্যাপ কোনটি?"],
  ["What did you eat for breakfast today?", "আজ সকালে নাশতায় কী খেয়েছিলে?"],
];

const MOST_LIKELY = [
  ["become famous", "বিখ্যাত হবে"], ["forget their own birthday", "নিজের জন্মদিন ভুলবে"],
  ["start a business", "ব্যবসা শুরু করবে"], ["adopt a pet cat", "পোষা বিড়াল পুষবে"],
  ["laugh in a serious meeting", "গুরুত্বপূর্ণ মিটিংয়ে হাসবে"], ["win a cooking contest", "রান্নায় জিতবে"],
  ["oversleep on a big day", "বড় দিনে ঘুমিয়ে দেরি করবে"], ["get lost holding a map", "ম্যাপ হাতেও হারিয়ে যাবে"],
  ["cry at a happy movie", "খুশির সিনেমায় কাঁদবে"], ["chat with strangers on a bus", "বাসে অচেনাদের সঙ্গে গল্প করবে"],
  ["move abroad", "বিদেশে চলে যাবে"], ["write a book", "বই লিখবে"],
];

const HOT_TAKES = [
  ["Rice is better than bread, always.", "ভাতই রুটির চেয়ে সবসময় ভালো।"],
  ["Street food tastes better than restaurant food.", "রেস্তোরাঁর চেয়ে স্ট্রিট ফুড মজার।"],
  ["Monsoon is the best season.", "বর্ষাই সেরা ঋতু।"],
  ["Voice messages are better than texting.", "টেক্সটের চেয়ে ভয়েস মেসেজ ভালো।"],
  ["The book is always better than the movie.", "সিনেমার চেয়ে বই সবসময় ভালো।"],
  ["Group chats are more tiring than useful.", "গ্রুপ চ্যাট কাজের চেয়ে ক্লান্তিকর।"],
  ["Cats are better than dogs.", "কুকুরের চেয়ে বিড়াল ভালো।"],
  ["Late-night study works better than morning study.", "সকালের চেয়ে রাতের পড়া কাজের।"],
  ["Surprises are better than planned events.", "প্ল্যানের চেয়ে সারপ্রাইজ ভালো।"],
  ["Cricket beats every other sport.", "ক্রিকেট বাকি সব খেলার চেয়ে সেরা।"],
  ["Everyone should learn to cook before turning 18.", "১৮-র আগেই সবার রান্না শেখা উচিত।"],
  ["Tea is better than coffee.", "কফির চেয়ে চা ভালো।"],
];

const DATE_IDEAS = [
  ["a rooftop dinner", "ছাদে ডিনার"], ["a walk in the rain", "বৃষ্টিতে হাঁটা"],
  ["a sunset boat ride", "সূর্যাস্তে নৌকা ভ্রমণ"], ["a street-food tour", "স্ট্রিট ফুড ট্যুর"],
  ["a bookshop afternoon", "বইয়ের দোকানে বিকেল"], ["a movie at home", "ঘরে সিনেমা"],
  ["a sunrise trip", "সূর্যোদয় দেখতে যাওয়া"], ["cooking together", "একসঙ্গে রান্না"],
  ["a long drive", "লম্বা ড্রাইভ"], ["stargazing", "তারা দেখা"],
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
  ["a chef in a burning kitchen (pretend)", "আগুন লাগা রান্নাঘরের শেফ (অভিনয়)"],
  ["a cricket commentator, final over", "শেষ ওভারের ক্রিকেট ধারাভাষ্যকার"],
  ["a superhero who forgot their power", "ক্ষমতা ভুলে যাওয়া সুপারহিরো"],
  ["a waiter carrying too many plates", "অনেকগুলো প্লেট হাতে নেওয়া ওয়েটার"],
  ["a very slow robot", "খুব ধীর রোবট"],
  ["a magician whose trick failed", "ম্যাজিক ফেল করা জাদুকর"],
  ["a baby tasting a lemon", "লেবু খাওয়া বাচ্চা"],
  ["a climber reaching the top", "চূড়ায় ওঠা পর্বতারোহী"],
  ["a cat refusing a bath", "গোসল না চাওয়া বিড়াল"],
  ["a news anchor, shocking news", "চাঞ্চল্যকর খবরের উপস্থাপক"],
  ["someone hunting for the TV remote", "টিভির রিমোট খোঁজা লোক"],
  ["a rickshaw puller racing in rain", "বৃষ্টিতে রেস করা রিকশাচালক"],
  ["a sleepy student, back bench", "শেষ বেঞ্চের ঘুমকাতুরে ছাত্র"],
  ["a penguin on a slippery floor", "পিচ্ছিল মেঝেতে পেঙ্গুইন"],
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
  ["a dramatic movie villain", "নাটকীয় সিনেমার ভিলেন"], ["an excited commentator", "উত্তেজিত ধারাভাষ্যকার"],
  ["a polite ghost", "ভদ্র একটা ভূত"], ["a grandma giving advice", "উপদেশ দেওয়া দাদী"],
  ["a sleepy robot", "ঘুমকাতুরে রোবট"], ["a pirate captain", "জলদস্যু ক্যাপ্টেন"],
  ["a lost tour guide", "পথ হারানো ট্যুর গাইড"], ["a cartoon squirrel", "কার্টুনের কাঠবিড়ালি"],
];

const PRODUCTS = [
  ["invisible socks", "অদৃশ্য মোজা"], ["an umbrella for fish", "মাছের জন্য ছাতা"],
  ["a joke-telling pillow", "জোক শোনানো বালিশ"], ["an unlosable spoon", "না হারানো চামচ"],
  ["shoes that walk alone", "নিজে হাঁটা জুতা"], ["a singing toothbrush", "গান গাওয়া টুথব্রাশ"],
  ["a worry-carrying bag", "দুশ্চিন্তা বহনকারী ব্যাগ"], ["a weekend-only clock", "শুধু ছুটির দিনের ঘড়ি"],
  ["wisdom chai", "জ্ঞানী বানানো চা"], ["a compliment fan", "প্রশংসার বাতাস দেওয়া ফ্যান"],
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
  ["a flower-loving monster", "ফুল ভালোবাসে এমন দানব"], ["a bus with square wheels", "চৌকো চাকার বাস"],
  ["a snowman at the beach", "সমুদ্রের ধারে তুষারমানব"], ["your own superhero", "তোমার নিজের সুপারহিরো"],
  ["a house with a garden", "বাগানওয়ালা বাড়ি"], ["a cat on a bicycle", "সাইকেল চালানো বিড়াল"],
  ["your best friend's face", "প্রিয় বন্ধুর মুখ"], ["a robot eating biryani", "বিরিয়ানি খাওয়া রোবট"],
  ["the sun in sunglasses", "সানগ্লাস পরা সূর্য"], ["a boat in a storm", "ঝড়ের মধ্যে নৌকা"],
  ["a very tall giraffe", "খুব লম্বা জিরাফ"], ["your dream house", "তোমার স্বপ্নের বাড়ি"],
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
  ["a monkey", "বানর"], ["a rooster at dawn", "ভোরের মোরগ"], ["an elephant drinking", "পানি খাওয়া হাতি"],
  ["a barber", "নাপিত"], ["an angry teacher", "রাগী শিক্ষক"], ["a snake charmer", "সাপুড়ে"],
  ["a fan at full speed", "ফুল স্পিডে ঘোরা ফ্যান"], ["a bus conductor", "বাসের কন্ডাক্টর"],
  ["a baby learning to walk", "হাঁটতে শেখা বাচ্চা"], ["a phone on vibrate", "ভাইব্রেট মোডের ফোন"],
];

const STORY_WORDS = [
  ["mango", "আম"], ["umbrella", "ছাতা"], ["rocket", "রকেট"], ["tea", "চা"], ["thief", "চোর"],
  ["rainbow", "রংধনু"], ["goat", "ছাগল"], ["cricket bat", "ক্রিকেট ব্যাট"], ["notebook", "খাতা"],
  ["lighthouse", "বাতিঘর"], ["bicycle", "সাইকেল"], ["rickshaw", "রিকশা"], ["wedding", "বিয়ে"],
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
  ["something red", "লাল কিছু"], ["a face in an object", "কোনো জিনিসে লুকানো মুখ"],
  ["your messiest corner", "তোমার সবচেয়ে এলোমেলো কোণ"], ["something you kept for years", "বছর ধরে রাখা কিছু"],
  ["something blue", "নীল কিছু"], ["the weirdest thing near you", "কাছের সবচেয়ে অদ্ভুত জিনিস"],
  ["something older than you", "তোমার চেয়ে পুরনো কিছু"], ["something that makes you smile", "যা দেখলে হাসো"],
  ["the most useless thing near you", "কাছের সবচেয়ে অকেজো জিনিস"], ["your favourite mug", "তোমার প্রিয় মগ"],
  ["a shadow like an animal", "পশুর মতো ছায়া"], ["something round", "গোল কিছু"],
];

const TWISTS = [
  ["in slow motion", "স্লো মোশনে"], ["in a whisper", "ফিসফিস করে"],
  ["like a movie-trailer narrator", "ট্রেইলারের ধারাভাষ্যকারের মতো"], ["without smiling", "একটুও না হেসে"],
  ["in a sing-song voice", "গানের সুরে"], ["as fast as you can", "যত দ্রুত পারো"],
  ["using only one hand", "শুধু এক হাতে"], ["very dramatically", "খুব নাটকীয়ভাবে"],
];

const DEEP_TRUTHS = [
  ["A compliment you still remember?", "কোন প্রশংসা এখনো মনে পড়ে?"],
  ["One thing you'd do if nobody judged?", "কেউ বিচার না করলে কী করতে?"],
  ["Who changed your life most? How?", "কে তোমার জীবন সবচেয়ে বদলেছে? কীভাবে?"],
  ["Small thing you're secretly proud of?", "ছোট কোন জিনিসে গোপনে গর্ব করো?"],
  ["A risk you're glad you took?", "কোন ঝুঁকি নিয়ে আজ খুশি?"],
  ["Advice to yourself on your worst day?", "সবচেয়ে খারাপ দিনে নিজেকে কী বলবে?"],
  ["Which habit would you teach your kids?", "কোন অভ্যাস সন্তানকে শেখাতে চাও?"],
  ["Best advice you ever ignored?", "সেরা কোন পরামর্শ শোনোনি?"],
  ["What do you hope people say about you?", "মানুষ তোমার সম্পর্কে কী বলুক চাও?"],
];

const MEAL_STYLES = [
  ["a nature narrator", "প্রকৃতির ধারাভাষ্যকার"], ["a horror trailer voice", "ভয়ের ট্রেইলারের কণ্ঠ"],
  ["a bedtime storyteller", "ঘুমপাড়ানি গল্পকার"], ["a sports commentator", "খেলার ধারাভাষ্যকার"],
  ["a breaking-news anchor", "ব্রেকিং নিউজ উপস্থাপক"],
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
// Every template is ONE short, plain sentence — see the rule at the top.

const FAMILIES = [
  // ---------------- TRUTH ----------------
  {
    id: "wyr", kind: "truth", cats: ["funny", "creative", "personal", "random"], levels: ["easy", "medium", "hard"], modes: ["classic", "party", "random", "funny"],
    make: () => {
      const [a, b] = two(WYR);
      return T(
        `Would you rather ${en(a)} or ${en(b)}?`,
        `কোনটা চাও — ${bn(a)}, নাকি ${bn(b)}?`
      );
    },
  },
  {
    id: "rank", kind: "truth", cats: ["funny", "friendship", "random"], levels: ["easy", "medium"], modes: ["friends", "funny", "party"],
    make: () => {
      const theme = pick(RANK_THEMES);
      const items = pickN(theme.items, 3);
      return T(
        `Rank, ${en(theme.crit)} first: ${items.map(en).join(", ")}.`,
        `${bn(theme.crit)} থেকে সাজাও: ${items.map(bn).join(", ")}।`
      );
    },
  },
  {
    id: "rate-other", kind: "truth", cats: ["friendship", "funny"], levels: ["easy", "medium"], modes: ["friends", "funny"], needsOther: true,
    make: (lv, ctx) => {
      const trait = pick(RATE_TRAITS);
      return T(
        `Rate ${ctx.other}'s ${en(trait)} out of 10. Why?`,
        `${ctx.other}-এর ${bn(trait)}-এ ১০-এ কত? কেন?`
      );
    },
  },
  {
    id: "scenario", kind: "truth", cats: ["adventure", "creative", "funny"], levels: ["easy", "medium", "hard"], modes: ["challenge", "party"],
    make: () => {
      const s = pick(SCENARIOS);
      return T(
        `Imagine: ${en(s)}. What do you do first?`,
        `ভাবো: ${bn(s)}। প্রথমে কী করবে?`
      );
    },
  },
  {
    id: "superlative", kind: "truth", cats: ["personal", "embarrassing", "funny"], levels: ["easy", "medium", "hard"], modes: ["classic", "funny", "solo"],
    make: () => {
      const q = pick(SUPERLATIVE_TRUTHS);
      return T(en(q), bn(q));
    },
  },
  {
    id: "past-self", kind: "truth", cats: ["personal"], levels: ["medium", "hard"], modes: ["solo", "classic"],
    make: (lv) => {
      const years = lv === "hard" ? pick([10, 15]) : pick([3, 5]);
      return T(
        `What would surprise your ${years}-years-ago self most?`,
        `${bnDigits(years)} বছর আগের তুমি সবচেয়ে অবাক হবে কোন কথায়?`
      );
    },
  },
  {
    id: "most-likely", kind: "truth", cats: ["friendship", "funny", "random"], levels: ["easy", "medium"], modes: ["friends", "party", "funny"],
    make: () => {
      const m = pick(MOST_LIKELY);
      return T(
        `Who here is most likely to ${en(m)}?`,
        `এখানে কে সবচেয়ে বেশি ${bn(m)}?`
      );
    },
  },
  {
    id: "hot-take", kind: "truth", cats: ["random", "funny", "creative"], levels: ["easy", "medium"], modes: ["party", "funny", "random"],
    make: () => {
      const h = pick(HOT_TAKES);
      return T(
        `Hot take: "${en(h)}" Agree or disagree?`,
        `গরম মত: "${bn(h)}" একমত না দ্বিমত?`
      );
    },
  },
  {
    id: "deep", kind: "truth", cats: ["personal", "relationship", "friendship"], levels: ["medium", "hard"], modes: ["couples", "friends", "classic", "solo"],
    make: () => {
      const q = pick(DEEP_TRUTHS);
      return T(en(q), bn(q));
    },
  },
  {
    id: "date-idea", kind: "truth", cats: ["romantic", "relationship"], levels: ["easy", "medium"], modes: ["couples"],
    make: () => {
      const items = pickN(DATE_IDEAS, 3);
      return T(
        `Best date pick: ${items.map(en).join(", ")}?`,
        `সেরা ডেট কোনটা: ${items.map(bn).join(", ")}?`
      );
    },
  },
  {
    id: "values", kind: "truth", cats: ["relationship", "romantic", "personal"], levels: ["medium", "hard"], modes: ["couples"],
    make: () => {
      const items = pickN(RELATIONSHIP_VALUES, 3);
      return T(
        `Most important in love: ${items.map(en).join(", ")}?`,
        `ভালোবাসায় সবচেয়ে জরুরি: ${items.map(bn).join(", ")}?`
      );
    },
  },
  {
    id: "story-embarrass", kind: "truth", cats: ["embarrassing", "funny"], levels: ["easy", "medium"], modes: ["funny", "party"],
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
    id: "act", kind: "dare", cats: ["funny", "creative", "embarrassing"], levels: ["easy", "medium", "hard"], modes: ["funny", "party", "challenge"], proof: "video", twist: true,
    make: (lv) => {
      const s = pick(SCENES);
      const sec = LEVEL_SECONDS[lv];
      return T(
        `Act out ${en(s)} for ${sec}s. No talking.`,
        `${bnDigits(sec)} সেকেন্ড ${bn(s)}-এর অভিনয় করো। কথা নয়।`
      );
    },
  },
  {
    id: "voice-style", kind: "dare", cats: ["funny", "creative", "embarrassing"], levels: ["easy", "medium", "hard"], modes: ["funny", "party"], proof: "voice", twist: true,
    make: () => {
      const s = pick(SENTENCES);
      const c = pick(CHARACTERS);
      return T(
        `Say "${en(s)}" like ${en(c)}.`,
        `"${bn(s)}" — বলো ${bn(c)}-এর মতো করে।`
      );
    },
  },
  {
    id: "ad", kind: "dare", cats: ["creative", "funny"], levels: ["medium", "hard"], modes: ["funny", "challenge", "party"], proof: "video", twist: true,
    make: (lv) => {
      const p = pick(PRODUCTS);
      const sec = lv === "hard" ? 20 : 15;
      return T(
        `Make a ${sec}s TV ad for ${en(p)}.`,
        `${bn(p)}-এর ${bnDigits(sec)} সেকেন্ডের টিভি বিজ্ঞাপন বানাও।`
      );
    },
  },
  {
    id: "speed-list", kind: "dare", cats: ["adventure", "random"], levels: ["easy", "medium", "hard"], modes: ["challenge", "party"], proof: "voice",
    make: (lv) => {
      const pool = LIST_THINGS.filter((x) => x[2] === lv);
      const thing = pick(pool.length ? pool : LIST_THINGS);
      const n = LEVEL_COUNT[lv];
      const sec = lv === "hard" ? 20 : lv === "medium" ? 25 : 20;
      const cls = thing[3] || "টি";
      return T(
        `Name ${n} ${en(thing)} in ${sec}s.`,
        `${bnDigits(sec)} সেকেন্ডে ${bnDigits(n)}${cls} ${bn(thing)} বলো।`
      );
    },
  },
  {
    id: "draw", kind: "dare", cats: ["creative"], levels: ["easy", "medium"], modes: ["solo", "classic", "funny"], proof: "photo",
    make: () => {
      const d = pick(DRAW_THINGS);
      return T(
        `Draw ${en(d)} with your other hand. Show it.`,
        `অন্য হাতে ${bn(d)} আঁকো। দেখাও।`
      );
    },
  },
  {
    id: "twister", kind: "dare", cats: ["funny", "embarrassing", "random"], levels: ["medium", "hard"], modes: ["funny", "challenge"], proof: "voice",
    make: (lv) => {
      const times = lv === "hard" ? 5 : 3;
      const twister = pick(TWISTERS);
      return T(
        `Say it ${times} times fast: "${twister}"`,
        `দ্রুত ${bnDigits(times)} বার বলো: "${twister}"`
      );
    },
  },
  {
    id: "with-other", kind: "dare", cats: ["friendship", "funny"], levels: ["easy", "medium"], modes: ["friends", "party"], proof: "video", needsOther: true, twist: true,
    make: (lv, ctx) => {
      const opts = [
        T(`Compliment ${ctx.other} dramatically for 15s.`,
          `${ctx.other}-কে নাটকীয়ভাবে প্রশংসা করো, ১৫ সেকেন্ড।`),
        T(`Interview ${ctx.other} as a famous chef. 3 questions.`,
          `${ctx.other}-কে বিখ্যাত শেফ ধরে ৩টা প্রশ্ন করো।`),
        T(`Make ${ctx.other} laugh in 20s. No touching.`,
          `${ctx.other}-কে ২০ সেকেন্ডে হাসাও। ছোঁয়া নয়।`),
        T(`Announce ${ctx.other}'s talent like a stadium host.`,
          `স্টেডিয়াম হোস্টের মতো ${ctx.other}-এর প্রতিভা ঘোষণা করো।`),
      ];
      return pick(opts);
    },
  },
  {
    id: "mimic", kind: "dare", cats: ["funny", "adventure"], levels: ["easy", "medium"], modes: ["funny", "party", "challenge"], proof: "video", twist: true,
    make: () => {
      const m = pick(MIMICS);
      return T(
        `Imitate ${en(m)} till someone guesses.`,
        `কেউ না ধরা পর্যন্ত ${bn(m)}-এর অনুকরণ করো।`
      );
    },
  },
  {
    id: "story-words", kind: "dare", cats: ["creative", "adventure"], levels: ["medium", "hard"], modes: ["challenge", "solo"], proof: "voice",
    make: (lv) => {
      const n = lv === "hard" ? 4 : 3;
      const words = pickN(STORY_WORDS, n);
      const sec = lv === "hard" ? 40 : 30;
      return T(
        `Tell a ${sec}s story using: ${words.map(en).join(", ")}.`,
        `${bnDigits(sec)} সেকেন্ডে গল্প বলো, এই শব্দগুলো দিয়ে: ${words.map(bn).join(", ")}।`
      );
    },
  },
  {
    id: "nonsense-song", kind: "dare", cats: ["funny", "embarrassing"], levels: ["easy", "medium"], modes: ["funny", "party"], proof: "voice", twist: false,
    make: () => {
      const w = pick(NONSENSE_WORDS);
      return T(
        `Sing any chorus. Replace every word with "${en(w)}".`,
        `যেকোনো কোরাস গাও। সব শব্দের বদলে বলো "${bn(w)}"।`
      );
    },
  },
  {
    id: "photo-hunt", kind: "dare", cats: ["adventure", "creative", "random"], levels: ["easy", "medium"], modes: ["challenge", "party", "classic"], proof: "photo",
    make: () => {
      const p = pick(PHOTO_PROMPTS);
      return T(
        `Take a photo of ${en(p)}. You have 30s.`,
        `${bn(p)}-এর ছবি তোলো। সময় ৩০ সেকেন্ড।`
      );
    },
  },
  {
    id: "love-poem", kind: "dare", cats: ["romantic", "creative"], levels: ["easy", "medium"], modes: ["couples", "funny"], proof: "voice", twist: true,
    make: () => {
      const b = pick(BELOVED);
      return T(
        `Perform a 2-line love poem for ${en(b)}.`,
        `${bn(b)}-এর জন্য ২ লাইনের প্রেমের কবিতা শোনাও।`
      );
    },
  },
  {
    id: "describe-meal", kind: "dare", cats: ["funny", "creative"], levels: ["easy", "medium"], modes: ["funny", "solo"], proof: "voice", twist: false,
    make: () => {
      const st = pick(MEAL_STYLES);
      return T(
        `Describe your last meal like ${en(st)}.`,
        `শেষ খাবারটা বর্ণনা করো ${bn(st)}-এর মতো।`
      );
    },
  },
  {
    id: "exact-words", kind: "dare", cats: ["creative", "random"], levels: ["easy", "medium", "hard"], modes: ["solo", "challenge"], proof: "voice", twist: false,
    make: (lv) => {
      const n = lv === "hard" ? 7 : lv === "medium" ? 10 : 15;
      return T(
        `Describe your day in exactly ${n} words.`,
        `ঠিক ${bnDigits(n)}টি শব্দে তোমার দিনের কথা বলো।`
      );
    },
  },
  {
    id: "compliments", kind: "dare", cats: ["relationship", "friendship"], levels: ["easy", "medium"], modes: ["couples", "friends"], proof: "voice", needsOther: true,
    make: (lv, ctx) =>
      T(
        `Give ${ctx.other} 3 real compliments.`,
        `${ctx.other}-কে ৩টা সত্যিকারের প্রশংসা করো।`
      ),
  },
];

// ───────────────────── ADULT (18+) families ─────────────────────
// Only reachable via generateCard({ adult: true }) — see the note at the
// top of this file. Flirty / romantic / daring content for adults; the
// same short-length caps apply (enforced by generateCard).

const ADULT_TRUTHS = [
  ["Who was your first crush? What did you like most about them?", "তোমার প্রথম ক্রাশ কে ছিল? তার কোন জিনিসটা সবচেয়ে ভালো লাগত?"],
  ["Describe your perfect kiss in just three words.", "মাত্র তিন শব্দে তোমার পারফেক্ট চুমুর বর্ণনা দাও।"],
  ["Have you ever fallen in love at first sight? When?", "প্রথম দেখায় কখনো প্রেমে পড়েছ? কখন?"],
  ["What quality makes someone instantly attractive to you?", "কোন গুণ থাকলে কেউ তোমার কাছে সাথে সাথে আকর্ষণীয় হয়ে ওঠে?"],
  ["Most romantic thing anyone has ever done for you?", "তোমার জন্য কেউ করা সবচেয়ে রোমান্টিক কাজ কোনটা?"],
  ["Have you ever sent a flirty text to the wrong person?", "ভুল মানুষের কাছে কখনো ফ্লার্টি মেসেজ পাঠিয়েছ?"],
  ["Would you kiss someone on the very first date?", "প্রথম ডেটেই কি কাউকে চুমু খেতে রাজি হবে?"],
  ["What outfit makes you feel the most attractive?", "কোন পোশাকে নিজেকে সবচেয়ে আকর্ষণীয় মনে হয়?"],
  ["Your most embarrassing moment on a date?", "ডেটে তোমার সবচেয়ে লজ্জার মুহূর্ত কোনটা?"],
  ["What quality in a partner attracts you the most?", "সঙ্গীর কোন গুণ তোমাকে সবচেয়ে বেশি আকর্ষণ করে?"],
  ["Have you ever had a dream about your crush?", "ক্রাশকে নিয়ে কখনো স্বপ্ন দেখেছ?"],
  ["Longest relationship you have ever had?", "তোমার সবচেয়ে লম্বা সম্পর্ক কতদিনের ছিল?"],
];

const ADULT_WYR = [
  ["a kiss in the rain", "বৃষ্টির মধ্যে চুমু"],
  ["a slow dance at midnight", "মাঝরাতে ধীরে নাচ"],
  ["a candlelit dinner", "মোমবাতির আলোয় ডিনার"],
  ["a long midnight drive", "মাঝরাতে লম্বা ড্রাইভ"],
  ["breakfast in bed together", "একসঙ্গে বিছানায় ব্রেকফাস্ট"],
  ["a surprise love letter", "হঠাৎ পাওয়া প্রেমপত্র"],
  ["holding hands all day", "সারাদিন হাত ধরে থাকা"],
  ["a hug that never ends", "শেষ না হওয়া আলিঙ্গন"],
];

const ADULT_DATES = [
  ["a rooftop dinner", "ছাদে ডিনার"], ["a midnight movie", "মাঝরাতের সিনেমা"],
  ["a sunset beach walk", "সূর্যাস্তে সৈকতে হাঁটা"], ["a candlelit dinner", "মোমবাতির আলোয় ডিনার"],
  ["a long night drive", "রাতে লম্বা ড্রাইভ"], ["a picnic at dusk", "সন্ধ্যায় পিকনিক"],
];

const ADULT_RATE = [
  ["your flirting skills", "তোমার ফ্লার্ট করার দক্ষতা"],
  ["your romantic side", "তোমার রোমান্টিক দিক"],
  ["your kissing skills", "তোমার চুমু খাওয়ার দক্ষতা"],
  ["your charm on a first date", "প্রথম ডেটে তোমার আকর্ষণ"],
  ["your slow-dance confidence", "ধীরে নাচার আত্মবিশ্বাস"],
];

const ADULT_FAMILIES = [
  {
    id: "adult-truths", kind: "truth", cats: ["romantic", "relationship", "personal"], levels: ["easy", "medium", "hard"], modes: ["adult"],
    make: () => {
      const q = pick(ADULT_TRUTHS);
      return T(en(q), bn(q));
    },
  },
  {
    id: "adult-wyr", kind: "truth", cats: ["romantic", "relationship"], levels: ["easy", "medium"], modes: ["adult"],
    make: () => {
      const [a, b] = two(ADULT_WYR);
      return T(
        `Would you rather ${en(a)} or ${en(b)}?`,
        `কোনটা চাও — ${bn(a)}, নাকি ${bn(b)}?`
      );
    },
  },
  {
    id: "adult-date-pick", kind: "truth", cats: ["romantic"], levels: ["easy", "medium"], modes: ["adult"],
    make: () => {
      const items = pickN(ADULT_DATES, 3);
      return T(
        `Most romantic date: ${items.map(en).join(", ")}?`,
        `সবচেয়ে রোমান্টিক ডেট: ${items.map(bn).join(", ")}?`
      );
    },
  },
  {
    id: "adult-rate-self", kind: "truth", cats: ["romantic", "personal"], levels: ["easy", "medium"], modes: ["adult"],
    make: () => {
      const x = pick(ADULT_RATE);
      return T(
        `Rate ${en(x)} out of 10. Be honest.`,
        `১০-এর মধ্যে ${bn(x)}-এ কত দেবে? সত্যি বলো।`
      );
    },
  },
  {
    id: "adult-dare-voice-other", kind: "dare", cats: ["romantic", "relationship"], levels: ["easy", "medium"], modes: ["adult"], proof: "voice", needsOther: true, twist: true,
    make: (lv, ctx) => pick([
      T(`Deliver your best pickup line to ${ctx.other}.`,
        `${ctx.other}-কে তোমার সেরা পিকআপ লাইনটা শোনাও।`),
      T(`Give ${ctx.other} a compliment that could make them blush.`,
        `${ctx.other}-কে এমন প্রশংসা করো যাতে সে লজ্জা পায়।`),
      T(`Sing one line of a love song, looking at ${ctx.other}.`,
        `${ctx.other}-এর দিকে তাকিয়ে প্রেমের গানের এক লাইন গাও।`),
      T(`Describe ${ctx.other} like a romance-novel hero in 2 lines.`,
        `${ctx.other}-কে প্রেমের উপন্যাসের নায়কের মতো ২ লাইনে বর্ণনা করো।`),
      T(`Record a whispered compliment for ${ctx.other}.`,
        `${ctx.other}-এর জন্য ফিসফিস করে একটা প্রশংসা রেকর্ড করো।`),
    ]),
  },
  {
    id: "adult-dare-voice", kind: "dare", cats: ["romantic", "personal"], levels: ["easy", "medium"], modes: ["adult"], proof: "voice", twist: true,
    make: () => pick([
      T(`Read a 2-line love note to your crush, out loud.`,
        `ক্রাশের জন্য ২ লাইনের প্রেমের চিঠি জোরে পড়ো।`),
      T(`Say "I love you" in 3 different romantic styles.`,
        `৩টি আলাদা রোমান্টিক ভঙ্গিতে "আই লাভ ইউ" বলো।`),
      T(`Record your most charming goodnight message.`,
        `তোমার সবচেয়ে মিষ্টি গুডনাইট মেসেজটা রেকর্ড করো।`),
    ]),
  },
  {
    id: "adult-dare-video", kind: "dare", cats: ["romantic"], levels: ["easy", "medium"], modes: ["adult"], proof: "video", twist: true,
    make: () => pick([
      T(`Blow a kiss to the camera, as dramatically as you can.`,
        `যতটা নাটকীয় পারো, ক্যামেরার দিকে চুমু ছুঁড়ে দাও।`),
      T(`Slow-dance alone for 20s like it is a romantic film.`,
        `রোমান্টিক সিনেমার মতো একা একা ২০ সেকেন্ড ধীরে নাচো।`),
      T(`Act out a dramatic film proposal scene for 20s.`,
        `২০ সেকেন্ড নাটকীয়ভাবে সিনেমার প্রপোজ দৃশ্যের অভিনয় করো।`),
      T(`Wink and smile at the camera like a movie star.`,
        `সিনেমার তারকার মতো ক্যামেরার দিকে চোখ টিপে হাসো।`),
      T(`Pretend your pillow is your crush. Say goodnight to it.`,
        `বালিশটাকে ক্রাশ ভেবে তাকে গুডনাইট বলো।`),
    ]),
  },
  {
    id: "adult-dare-photo", kind: "dare", cats: ["romantic", "creative"], levels: ["easy", "medium"], modes: ["adult"], proof: "photo",
    make: () => pick([
      T(`Take a selfie with your most charming smile.`,
        `সবচেয়ে আকর্ষণীয় হাসি দিয়ে একটা সেলফি তোলো।`),
      T(`Photo: make a heart with your hands, cheesiest pose.`,
        `হাত দিয়ে হার্ট বানিয়ে সবচেয়ে মিষ্টি পোজে ছবি তোলো।`),
      T(`Take a photo blowing a kiss.`,
        `চুমু ছোঁড়ার ভঙ্গিতে ছবি তোলো।`),
    ]),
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
 *         excludeIds (Set), twistChance, mode, adult }
 * `mode` is the room mode: families tagged with it in their `modes` list
 * are preferred (affinity weighting, ~75% of draws when any match).
 * `adult: true` switches the source to ADULT_FAMILIES — used ONLY for
 * rooms in the "adult" mode; the regular list is used otherwise, so the
 * two content sets can never mix.
 * Returns { id, kind, category, difficulty, proofType, textEn, textBn, twist,
 *           twistBonus, family } or null if nothing matches / nothing fits
 *           the length cap.
 */
function generateCard(opts) {
  const {
    kind, categories, difficulty = "medium", player = "", other = "",
    excludeIds = new Set(), twistChance = 0.18, mode = "", adult = false,
  } = opts;
  const hasOther = Boolean(other);
  const source = adult ? ADULT_FAMILIES : FAMILIES;
  let fams = source.filter(
    (f) => f.kind === kind && (!f.needsOther || hasOther) && f.cats.some((c) => categories.includes(c))
  );
  const atLevel = fams.filter((f) => f.levels.includes(difficulty));
  if (atLevel.length) fams = atLevel;
  if (!fams.length) return null;
  // Mode affinity: families that declare this room mode are drawn ~3x as
  // often as untagged ones, so the mode is felt in the cards themselves.
  const affinity = mode ? fams.filter((f) => (f.modes || []).includes(mode)) : [];

  const cap = MAX_LEN[kind] || MAX_LEN.dare;
  const fits = (e, b) => e.length <= cap.en && b.length <= cap.bn;
  let dupFallback = null; // within cap but already-seen id (last resort)

  for (let attempt = 0; attempt < 16; attempt++) {
    const fam = affinity.length && Math.random() < 0.75 ? pick(affinity) : pick(fams);
    const level = fam.levels.includes(difficulty) ? difficulty : pick(fam.levels);
    const body = fam.make(level, { player, other, hasOther });
    let textEn = body.en;
    let textBn = body.bn;
    let twist = false;
    if (kind === "dare" && fam.twist && Math.random() < twistChance) {
      const tw = pick(TWISTS);
      const e2 = `${textEn} ⚡ Twist: ${en(tw)}.`;
      const b2 = `${textBn} ⚡ টুইস্ট: ${bn(tw)}।`;
      // The twist is added only when the whole card still fits the cap.
      if (fits(e2, b2)) { textEn = e2; textBn = b2; twist = true; }
    }
    // Hard length guard: over-cap generations are rejected, never emitted.
    if (!fits(textEn, textBn)) continue;
    const id = hashId(textEn);
    const cats = fam.cats.filter((c) => categories.includes(c));
    const card = {
      id, kind, family: fam.id,
      category: pick(cats.length ? cats : fam.cats),
      difficulty: level,
      proofType: fam.proof || "text",
      textEn, textBn, twist, twistBonus: twist ? TWIST_BONUS : 0,
    };
    if (excludeIds.has(id)) { dupFallback = dupFallback || card; continue; }
    return card;
  }
  return dupFallback;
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

module.exports = { generateCard, estimateVariety, FAMILIES, ADULT_FAMILIES, TWIST_BONUS, MAX_LEN };
