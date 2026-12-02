/**
 * Seed question bank — safe, age-appropriate content only.
 * Adult content is intentionally excluded (adult is disabled by default and
 * no adult cards are seeded). Each card carries English + Bangla text.
 * Format per category: [textEn, textBn, difficulty]
 */

const TRUTHS = {
  funny: [
    ["What is the silliest thing you have ever done in public?", "সবার সামনে করা তোমার সবচেয়ে বোকামি কাজ কোনটি?", "easy"],
    ["Have you ever laughed at the worst possible moment? What happened?", "সবচেয়ে খারাপ মুহূর্তে হেসে ফেলেছিলে কখনো? কী হয়েছিল?", "easy"],
    ["What is the funniest dream you remember?", "তোমার মনে থাকা সবচেয়ে মজার স্বপ্ন কোনটি?", "easy"],
    ["If you had to talk like a cartoon character for a day, which voice would you pick?", "একদিন কার্টুন চরিত্রের মতো কথা বলতে হলে কোন কণ্ঠ বেছে নেবে?", "medium"],
  ],
  friendship: [
    ["Who was your first best friend and what made you close?", "তোমার প্রথম প্রিয় বন্ধু কে ছিল এবং কী কারণে ঘনিষ্ঠ হয়েছিলে?", "easy"],
    ["What is the nicest thing a friend has ever done for you?", "বন্ধুর করা তোমার জন্য সবচেয়ে সুন্দর কাজ কোনটি?", "easy"],
    ["Have you ever kept a secret from your best friend? Why?", "প্রিয় বন্ধুর কাছ থেকে কখনো গোপন কথা লুকিয়েছ? কেন?", "medium"],
    ["Which friend in this room would you call at 3 AM in an emergency, and why?", "এই রুমের কোন বন্ধুকে রাত ৩টায় জরুরি প্রয়োজনে ফোন করবে, কেন?", "medium"],
  ],
  personal: [
    ["What is one habit you wish you could change?", "তোমার কোন একটি অভ্যাস বদলাতে চাও?", "easy"],
    ["What are you most proud of achieving so far?", "এখন পর্যন্ত তোমার সবচেয়ে গর্বের অর্জন কোনটি?", "easy"],
    ["What is your biggest fear that you rarely talk about?", "তোমার সবচেয়ে বড় ভয় কোনটি, যা নিয়ে খুব কম কথা বলো?", "medium"],
    ["If you could give your younger self one piece of advice, what would it be?", "ছোটবেলার নিজেকে একটি পরামর্শ দিতে পারলে কী দিতে?", "hard"],
  ],
  relationship: [
    ["What quality do you value most in a partner?", "সঙ্গীর মধ্যে কোন গুণটি তুমি সবচেয়ে বেশি মূল্য দাও?", "easy"],
    ["What was your most memorable first impression of someone you liked?", "পছন্দের কারো সম্পর্কে তোমার সবচেয়ে স্মরণীয় প্রথম ধারণা কী ছিল?", "medium"],
    ["What is the kindest compliment you have ever received?", "তুমি পাওয়া সবচেয়ে সুন্দর প্রশংসা কোনটি?", "easy"],
    ["What does a perfect day with someone special look like for you?", "বিশেষ কারো সঙ্গে নিখুঁত একটা দিন তোমার কাছে কেমন?", "medium"],
  ],
  romantic: [
    ["What is the most romantic movie scene you wish you could live?", "কোন রোমান্টিক সিনেমার দৃশ্যে তুমি নিজে থাকতে চাইতে?", "easy"],
    ["Describe your dream first date in three sentences.", "তিন বাক্যে তোমার স্বপ্নের প্রথম ডেট বর্ণনা করো।", "medium"],
    ["What song instantly reminds you of someone special?", "কোন গান শুনলেই বিশেষ কারো কথা মনে পড়ে?", "easy"],
    ["If you could write a love letter to anyone, who would it be and what would the first line say?", "কাউকে প্রেমের চিঠি লিখতে পারলে কাকে লিখতে এবং প্রথম লাইন কী হতো?", "hard"],
  ],
  embarrassing: [
    ["What is the most embarrassing thing that happened to you at school or work?", "স্কুলে বা কর্মস্থলে তোমার সবচেয়ে লজ্জাজনক ঘটনা কোনটি?", "easy"],
    ["Have you ever waved at someone who was not waving at you?", "কেউ অন্য কাউকে হাত নাড়ছিল, তুমি ভেবে নিজে হাত নেড়ে ফেলেছিলে কখনো?", "easy"],
    ["What embarrassing song do you secretly love?", "কোন লজ্জাজনক গান তুমি গোপনে ভালোবাসো?", "medium"],
    ["Have you ever sent a message to the wrong person? What did it say?", "ভুল মানুষের কাছে বার্তা পাঠিয়ে ফেলেছিলে কখনো? কী লেখা ছিল?", "medium"],
  ],
  creative: [
    ["If you could invent anything, what would it be?", "যেকোনো কিছু আবিষ্কার করতে পারলে কী আবিষ্কার করতে?", "easy"],
    ["What story would you write if you became an author tomorrow?", "কাল লেখক হয়ে গেলে কোন গল্প লিখবে?", "medium"],
    ["If your life were a movie, what would the title be and who plays you?", "তোমার জীবন সিনেমা হলে নাম কী হতো এবং তোমার চরিত্রে কে অভিনয় করত?", "medium"],
    ["Design a superpower that is useful but slightly annoying. What is it?", "এমন এক সুপারপাওয়ার ভাবো যা কাজের কিন্তু একটু বিরক্তিকর। কী সেটা?", "hard"],
  ],
  adventure: [
    ["What is the most adventurous thing you have ever done?", "তুমি করা সবচেয়ে দুঃসাহসিক কাজ কোনটি?", "easy"],
    ["If you could travel anywhere tomorrow, where would you go first?", "কাল যেকোনো জায়গায় যেতে পারলে প্রথমে কোথায় যেতে?", "easy"],
    ["Would you rather explore the ocean deep or outer space? Why?", "গভীর সমুদ্র নাকি মহাকাশ — কোনটা ঘুরে দেখতে চাও? কেন?", "medium"],
    ["What is one adventure on your bucket list you have not told anyone about?", "তোমার বাকেট লিস্টের কোন অ্যাডভেঞ্চারের কথা কাউকে বলোনি?", "hard"],
  ],
  random: [
    ["If animals could talk, which animal would be the funniest?", "প্রাণীরা কথা বলতে পারলে কোন প্রাণী সবচেয়ে মজার হতো?", "easy"],
    ["What is the weirdest food combination you actually enjoy?", "সবচেয়ে অদ্ভুত খাবারের মিশ্রণ কোনটি যা তুমি আসলে পছন্দ করো?", "easy"],
    ["If you won a small lottery today, what is the first thing you would buy?", "আজ ছোট লটারি জিতলে প্রথমে কী কিনবে?", "medium"],
    ["Which historical figure would you invite to dinner and what would you ask?", "কোন ঐতিহাসিক ব্যক্তিকে নৈশভোজে ডাকতে এবং কী জিজ্ঞেস করতে?", "hard"],
  ],
};

const DARES = {
  funny: [
    ["Talk in a funny accent until your next turn.", "পরের পালা পর্যন্ত মজার উচ্চারণে কথা বলো।", "easy", "voice"],
    ["Make the group laugh in 30 seconds without speaking.", "কথা না বলে ৩০ সেকেন্ডে সবাইকে হাসাও।", "medium", "video"],
    ["Act like a news reporter describing this room.", "এই রুমের বর্ণনা দিয়ে সংবাদ পাঠকের মতো অভিনয় করো।", "easy", "video"],
    ["Balance a book on your head for one minute.", "এক মিনিট মাথায় বই রেখে ভারসাম্য রাখো।", "medium", "photo"],
  ],
  friendship: [
    ["Give a genuine compliment to every player in the room.", "রুমের প্রতিটি খেলোয়াড়কে আন্তরিক প্রশংসা করো।", "easy", "photo"],
    ["Let a friend choose your profile status for the next hour.", "পরের এক ঘণ্টার জন্য বন্ধুকে তোমার প্রোফাইল স্ট্যাটাস বেছে দিতে দাও।", "medium", "photo"],
    ["Call a friend and tell them a joke, then show the proof.", "এক বন্ধুকে ফোন করে জোক বলো, তারপর প্রমাণ দেখাও।", "medium", "voice"],
    ["Share your favourite photo with a friend and explain why it matters.", "বন্ধুর সঙ্গে তোমার প্রিয় ছবি শেয়ার করো এবং কেন তা গুরুত্বপূর্ণ বলো।", "easy", "photo"],
  ],
  personal: [
    ["Show the last photo in your gallery and tell its story.", "গ্যালারির শেষ ছবিটা দেখাও এবং এর গল্প বলো।", "easy", "photo"],
    ["Sing the chorus of your favourite song.", "তোমার প্রিয় গানের কোরাস গেয়ে শোনাও।", "easy", "voice"],
    ["Do 10 push-ups or squats right now, proof required.", "এখনই ১০টা পুশ-আপ বা স্কোয়াট করো, প্রমাণ আবশ্যক।", "medium", "video"],
    ["Speak only in questions for the next two rounds.", "পরের দুই রাউন্ড শুধু প্রশ্নের মাধ্যমে কথা বলো।", "hard", "photo"],
  ],
  relationship: [
    ["Write a two-line poem for someone in this room.", "এই রুমের কারো জন্য দুই লাইনের কবিতা লেখো।", "easy", "photo"],
    ["Describe your ideal partner using only emojis in chat.", "চ্যাটে শুধু ইমোজি দিয়ে তোমার আদর্শ সঙ্গীর বর্ণনা দাও।", "medium", "photo"],
    ["Send a kind message to someone you have not talked to in a month.", "এক মাস ধরে কথা হয়নি এমন কাউকে সদয় বার্তা পাঠাও।", "easy", "photo"],
    ["Act out a famous romantic movie scene for 30 seconds.", "৩০ সেকেন্ড একটি বিখ্যাত রোমান্টিক সিনেমার দৃশ্য অভিনয় করো।", "medium", "video"],
  ],
  romantic: [
    ["Dedicate a song to someone and sing two lines of it.", "কাউকে উৎসর্গ করে একটি গানের দুই লাইন গাও।", "easy", "voice"],
    ["Say something genuinely sweet about each player.", "প্রতিটি খেলোয়াড় সম্পর্কে সত্যিকারের মিষ্টি কিছু বলো।", "easy", "photo"],
    ["Describe a perfect candle-light dinner in detail.", "একটি নিখুঁত ক্যান্ডেল-লাইট ডিনারের বিস্তারিত বর্ণনা দাও।", "medium", "photo"],
    ["Write a short love note and read it dramatically.", "ছোট্ট একটি প্রেমের নোট লিখে নাটকীয়ভাবে পড়ে শোনাও।", "medium", "voice"],
  ],
  embarrassing: [
    ["Do your most embarrassing dance move for 20 seconds.", "২০ সেকেন্ড তোমার সবচেয়ে লজ্জাজনক নাচের মুভ দেখাও।", "easy", "video"],
    ["Talk with your tongue sticking out for one round.", "এক রাউন্ড জিভ বের করে কথা বলো।", "medium", "voice"],
    ["Let the group pick a funny nickname for you for this game.", "এই খেলার জন্য গ্রুপকে তোমার মজার ডাকনাম ঠিক করতে দাও।", "easy", "photo"],
    ["Make a funny face and use it as your proof photo.", "মজার মুখভঙ্গি করে সেটাই প্রমাণের ছবি হিসেবে দাও।", "easy", "photo"],
  ],
  creative: [
    ["Draw a portrait of the host in 60 seconds and show it.", "৬০ সেকেন্ডে হোস্টের ছবি এঁকে দেখাও।", "medium", "photo"],
    ["Invent a product and pitch it in 30 seconds.", "একটি পণ্য উদ্ভাবন করে ৩০ সেকেন্ডে বিক্রির প্রস্তাব দাও।", "medium", "video"],
    ["Tell a story in exactly six words, then act it out.", "ঠিক ছয় শব্দে গল্প বলো, তারপর অভিনয় করে দেখাও।", "hard", "video"],
    ["Create a handshake routine with the player next to you.", "পাশের খেলোয়াড়ের সঙ্গে একটি হ্যান্ডশেক রুটিন তৈরি করো।", "easy", "video"],
  ],
  adventure: [
    ["Plan a dream trip in 30 seconds: destination, buddy, first activity.", "৩০ সেকেন্ডে স্বপ্নের ভ্রমণ পরিকল্পনা করো: জায়গা, সঙ্গী, প্রথম কাজ।", "easy", "photo"],
    ["Act like you are climbing a mountain for 30 seconds.", "৩০ সেকেন্ড পাহাড়ে ওঠার অভিনয় করো।", "easy", "video"],
    ["Speak like an explorer discovering this room for the first time.", "এই রুম প্রথমবার আবিষ্কার করা অভিযাত্রীর মতো কথা বলো।", "medium", "voice"],
    ["Name 10 countries in 20 seconds.", "২০ সেকেন্ডে ১০টি দেশের নাম বলো।", "medium", "voice"],
  ],
  random: [
    ["Say the alphabet backwards as fast as you can.", "যত দ্রুত পারো বর্ণমালা উল্টো করে বলো।", "medium", "voice"],
    ["Imitate a famous celebrity until someone guesses who it is.", "কেউ অনুমান না করা পর্যন্ত বিখ্যাত সেলিব্রিটির অনুকরণ করো।", "easy", "video"],
    ["Juggle three soft objects for 20 seconds (or try!).", "২০ সেকেন্ড তিনটি নরম জিনিস দিয়ে জাগলিং করো (বা চেষ্টা করো!)।", "hard", "video"],
    ["Make up a rap about this room in 4 lines.", "এই রুম নিয়ে ৪ লাইনের র‍্যাপ বানাও।", "medium", "voice"],
  ],
};

function expand(map, kind) {
  const out = [];
  for (const [category, items] of Object.entries(map)) {
    for (const [textEn, textBn, difficulty, proofType] of items) {
      const doc = { kind, textEn, textBn, category, difficulty, adult: false, active: true };
      if (kind === "dare") doc.proofType = proofType || "photo";
      out.push(doc);
    }
  }
  return out;
}

module.exports = {
  TRUTHS, DARES,
  allCards: () => [...expand(TRUTHS, "truth"), ...expand(DARES, "dare")],
};
