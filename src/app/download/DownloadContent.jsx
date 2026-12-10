"use client";

import { useEffect, useState } from "react";
import {
  FiDownload, FiEye, FiGlobe, FiPlay, FiPlus, FiRefreshCw,
  FiRotateCcw, FiShare2, FiShield, FiThumbsUp, FiUsers,
} from "react-icons/fi";

/**
 * Interactive body of the public /download landing page.
 *
 * Split out of page.jsx (which stays a server component so it can
 * export metadata): everything the visitor sees lives here so the
 * EN | বাংলা toggle can switch the full page copy client-side.
 * English is the default; Bangla is a hand-written, natural
 * translation of the same content — mode names match the game's
 * own Bangla locale. The APK button points at the permanent
 * GitHub Release asset for v1.0; Play stays badged "Coming Soon".
 */
const APK_URL = "https://github.com/shamim4010/truth-dare-online/releases/download/v1.0/truth-dare.apk";

const FEATURE_ICONS = [FiRefreshCw, FiThumbsUp, FiEye, FiRotateCcw, FiGlobe, FiShield];
const STEP_ICONS = [FiPlus, FiShare2, FiUsers];

const COPY = {
  en: {
    iconAlt: "Truth & Dare app icon",
    tagline: "The multiplayer truth or dare game for friends. Spin the bottle, take the card, face the vote.",
    downloadApk: "Download APK",
    googlePlay: "Google Play",
    comingSoon: "Coming Soon",
    heroNote: "Free · Android 7.0 and above · 1.8 MB",
    phoneLive: "Live room · 6 players",
    phoneCardTag: "Truth",
    phoneCardQ: "What is the funniest thing you have ever done in public?",
    phoneAnswer: "Answer",
    phoneVote: "Vote",
    statsAria: "Game facts",
    stats: [
      { num: "2–12", label: "Players per room" },
      { num: "10", label: "Game modes" },
      { num: "Live", label: "Answer voting" },
      { num: "EN + BN", label: "Languages" },
    ],
    friendsEyebrow: "Play Together",
    friendsTitle: "Play with your friends",
    friendsSub: "Some games are played alone. This one is made for the adda — a room full of friends, a spinning bottle, and an evening of stories, teasing and laughter.",
    steps: [
      { title: "Create a room", text: "Open a room in seconds and set it up your way — the mode, the language and who gets in." },
      { title: "Share your invite code", text: "Every room has its own invite code. Send it to your friends and they join from any phone or browser." },
      { title: "Play together", text: "Spin the bottle, deal the cards and let the room vote. Every round is live, and everyone has a part to play." },
    ],
    stepNums: ["1", "2", "3"],
    featuresEyebrow: "Features",
    featuresTitle: "Structured play, decided by the room",
    features: [
      { title: "Dealer-Dealt Cards", text: "A designated dealer deals the cards and manages each round." },
      { title: "Live Answer Voting", text: "Every answer is voted on by the room before the round is decided." },
      { title: "Spectator Mode", text: "Public rooms can be watched live without taking a seat." },
      { title: "Automatic Reconnection", text: "If your connection drops, your seat is held for three minutes and restored on return." },
      { title: "English and Bangla", text: "The full game, including every question, is available in English and Bangla." },
      { title: "Reporting and Moderation", text: "Players can be reported in-game; reports are reviewed by the moderation team." },
    ],
    modesEyebrow: "Modes",
    modesTitle: "Ten game modes",
    modes: ["Classic", "Friends", "Party", "Funny", "Couples", "Challenge", "Random", "Custom", "Solo", "Adult"],
    adultBadge: "18+",
    downloadEyebrow: "Download",
    downloadTitle: "Download for Android",
    downloadSub: "Truth & Dare is available as a direct APK download for Android.",
    installHint: "Android 7.0 or above · 1.8 MB. Open the downloaded file and allow installation if prompted.",
    footerRights: "© 2026 Truth & Dare",
    footerLink: "Play in your browser",
  },
  bn: {
    iconAlt: "Truth & Dare অ্যাপের আইকন",
    tagline: "বন্ধুদের সঙ্গে খেলার মাল্টিপ্লেয়ার ট্রুথ অর ডেয়ার গেম। বোতল ঘোরান, কার্ড নিন, ভোটের মুখোমুখি হোন।",
    downloadApk: "APK ডাউনলোড করুন",
    googlePlay: "Google Play",
    comingSoon: "শীঘ্রই আসছে",
    heroNote: "সম্পূর্ণ ফ্রি · Android 7.0 বা তার বেশি · 1.8 MB",
    phoneLive: "লাইভ রুম · ৬ জন খেলোয়াড়",
    phoneCardTag: "সত্য",
    phoneCardQ: "সবার সামনে করা তোমার সবচেয়ে মজার কাজটি কী?",
    phoneAnswer: "উত্তর দিন",
    phoneVote: "ভোট দিন",
    statsAria: "খেলার তথ্য",
    stats: [
      { num: "২–১২", label: "প্রতি রুমে খেলোয়াড়" },
      { num: "১০", label: "গেম মোড" },
      { num: "লাইভ", label: "উত্তরে ভোট" },
      { num: "EN + BN", label: "ভাষা" },
    ],
    friendsEyebrow: "একসঙ্গে খেলুন",
    friendsTitle: "বন্ধুদের সঙ্গে খেলুন",
    friendsSub: "কিছু খেলা একা খেলতে হয়। এই খেলাটি তৈরি হয়েছে আড্ডার জন্য — বন্ধুদের ভরা একটি রুম, ঘুরতে থাকা একটি বোতল, আর গল্প, খুনসুটি ও হাসিতে ভরা একটি সন্ধ্যা।",
    steps: [
      { title: "রুম তৈরি করুন", text: "কয়েক সেকেন্ডেই রুম খুলুন এবং নিজের মতো করে সাজান — মোড, ভাষা আর কারা যোগ দিতে পারবে।" },
      { title: "ইনভাইট কোড পাঠান", text: "প্রতিটি রুমের নিজস্ব ইনভাইট কোড থাকে। বন্ধুদের পাঠালেই তারা যেকোনো ফোন বা ব্রাউজার থেকে যোগ দিতে পারবে।" },
      { title: "একসঙ্গে খেলুন", text: "বোতল ঘোরান, কার্ড বিতরণ করুন এবং রুমের ভোটে সিদ্ধান্ত নিন। প্রতিটি রাউন্ড লাইভ, আর প্রত্যেকেরই থাকে নিজের ভূমিকা।" },
    ],
    stepNums: ["১", "২", "৩"],
    featuresEyebrow: "বৈশিষ্ট্য",
    featuresTitle: "গোছানো খেলা, সিদ্ধান্ত পুরো রুমের",
    features: [
      { title: "ডিলারের কার্ড বিতরণ", text: "একজন নির্দিষ্ট ডিলার কার্ড দেন এবং প্রতিটি রাউন্ড পরিচালনা করেন।" },
      { title: "লাইভ উত্তরে ভোট", text: "রাউন্ডের সিদ্ধান্তের আগে প্রতিটি উত্তরে পুরো রুম ভোট দেয়।" },
      { title: "দর্শক মোড", text: "আসন না নিয়েও পাবলিক রুম লাইভ দেখা যায়।" },
      { title: "স্বয়ংক্রিয় পুনঃসংযোগ", text: "সংযোগ বিচ্ছিন্ন হলে আপনার আসন তিন মিনিট পর্যন্ত সংরক্ষিত থাকে এবং ফিরে এলেই পুনরুদ্ধার হয়।" },
      { title: "ইংরেজি ও বাংলা", text: "প্রতিটি প্রশ্নসহ পুরো গেমটি ইংরেজি ও বাংলায় পাওয়া যায়।" },
      { title: "রিপোর্ট ও মডারেশন", text: "গেমের ভেতর থেকেই খেলোয়াড়দের রিপোর্ট করা যায়; প্রতিটি রিপোর্ট মডারেশন টিম পর্যালোচনা করে।" },
    ],
    modesEyebrow: "মোড",
    modesTitle: "দশটি গেম মোড",
    modes: ["ক্লাসিক", "শুধু বন্ধুরা", "পার্টি", "ফানি", "কাপলস", "চ্যালেঞ্জ", "র‍্যান্ডম মাল্টিপ্লেয়ার", "কাস্টম", "সোলো প্র্যাকটিস", "অ্যাডাল্ট"],
    adultBadge: "১৮+",
    downloadEyebrow: "ডাউনলোড",
    downloadTitle: "Android-এর জন্য ডাউনলোড করুন",
    downloadSub: "Truth & Dare Android-এর জন্য সরাসরি APK ডাউনলোড হিসেবে পাওয়া যাচ্ছে।",
    installHint: "Android 7.0 বা তার বেশি · 1.8 MB। ডাউনলোড করা ফাইলটি খুলুন এবং চাইলে ইনস্টলেশনের অনুমতি দিন।",
    footerRights: "© ২০২৬ Truth & Dare",
    footerLink: "ব্রাউজারে খেলুন",
  },
};

function DownloadButtons({ t }) {
  return (
    <div className="dl-actions">
      <a className="dl-btn dl-btn-primary" href={APK_URL}>
        <FiDownload aria-hidden="true" /> {t.downloadApk}
      </a>
      <span className="dl-btn dl-btn-play" aria-disabled="true">
        <FiPlay aria-hidden="true" /> {t.googlePlay} <span className="dl-soon">{t.comingSoon}</span>
      </span>
    </div>
  );
}

/** Pure CSS/SVG phone mockup: a stylised live room — seats around a
 *  bottle, with the purple-neon truth card in front. No images. */
function PhoneMockup({ t }) {
  return (
    <div className="dl-phone-wrap" aria-hidden="true">
      <div className="dl-phone">
        <div className="dl-phone-notch" />
        <div className="dl-phone-screen">
          <div className="dl-ph-top">
            <span className="dl-ph-live" /> {t.phoneLive}
          </div>
          <div className="dl-ph-stage">
            <span className="dl-ph-seat dl-ph-seat-1" />
            <span className="dl-ph-seat dl-ph-seat-2" />
            <span className="dl-ph-seat dl-ph-seat-3 is-active" />
            <span className="dl-ph-seat dl-ph-seat-4" />
            <span className="dl-ph-seat dl-ph-seat-5" />
            <span className="dl-ph-seat dl-ph-seat-6" />
            <svg className="dl-ph-bottle" viewBox="0 0 48 96" focusable="false">
              <path d="M20 4h8v10l5 8v66a6 6 0 0 1-6 6h-6a6 6 0 0 1-6-6V22l5-8V4z" fill="#8b5cf6" opacity="0.92" />
              <rect x="19" y="0" width="10" height="6" rx="2" fill="#a78bfa" />
              <path d="M18 30v52a4 4 0 0 0 4 4h1V30h-5z" fill="#ffffff" opacity="0.16" />
            </svg>
          </div>
          <div className="dl-ph-card">
            <span className="dl-ph-card-tag">{t.phoneCardTag}</span>
            <p className="dl-ph-card-q">{t.phoneCardQ}</p>
            <div className="dl-ph-card-actions">
              <span className="dl-ph-pill dl-ph-pill-primary">{t.phoneAnswer}</span>
              <span className="dl-ph-pill">{t.phoneVote}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DownloadContent() {
  const [lang, setLang] = useState("en");
  const t = COPY[lang];

  useEffect(() => {
    document.documentElement.lang = lang === "bn" ? "bn" : "en";
  }, [lang]);

  return (
    <>
      <div className="dl-bg" aria-hidden="true" />

      {/* Language toggle — fixed top-right, same restrained palette */}
      <div className="dl-lang" role="group" aria-label="Language / ভাষা">
        <button
          type="button"
          className={lang === "en" ? "is-active" : ""}
          aria-pressed={lang === "en"}
          onClick={() => setLang("en")}
        >
          EN
        </button>
        <span className="dl-lang-sep" aria-hidden="true" />
        <button
          type="button"
          lang="bn"
          className={lang === "bn" ? "is-active" : ""}
          aria-pressed={lang === "bn"}
          onClick={() => setLang("bn")}
        >
          বাংলা
        </button>
      </div>

      <div className={`dl-page${lang === "bn" ? " dl-bn" : ""}`} lang={lang === "bn" ? "bn" : "en"}>
        {/* Hero */}
        <header className="dl-hero">
          <div className="dl-hero-icon-tile">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="dl-hero-icon" src="/icon-512.png" alt={t.iconAlt} width="112" height="112" />
          </div>
          <h1 className="dl-title">Truth &amp; Dare</h1>
          <p className="dl-tagline">{t.tagline}</p>
          <DownloadButtons t={t} />
          <p className="dl-hero-note">{t.heroNote}</p>
          <PhoneMockup t={t} />
        </header>

        {/* Stats */}
        <section className="dl-stats" aria-label={t.statsAria}>
          {t.stats.map((s) => (
            <div key={s.label}>
              <div className="dl-stat-num">{s.num}</div>
              <div className="dl-stat-label">{s.label}</div>
            </div>
          ))}
        </section>

        {/* Play with your friends — the social heart of the game,
            with the room → invite code → play flow as one big visual */}
        <section className="dl-section dl-friends">
          <div className="dl-friends-panel">
            <p className="dl-eyebrow">{t.friendsEyebrow}</p>
            <h2 className="dl-friends-title">{t.friendsTitle}</h2>
            <p className="dl-friends-sub">{t.friendsSub}</p>
            <div className="dl-steps">
              {t.steps.map((s, i) => {
                const Icon = STEP_ICONS[i];
                return (
                  <article className="dl-step" key={s.title}>
                    <span className="dl-step-ghost" aria-hidden="true">{t.stepNums[i]}</span>
                    <div className="dl-step-icon"><Icon aria-hidden="true" /></div>
                    <h3>{s.title}</h3>
                    <p>{s.text}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="dl-section">
          <p className="dl-eyebrow">{t.featuresEyebrow}</p>
          <h2>{t.featuresTitle}</h2>
          <div className="dl-grid">
            {t.features.map((f, i) => {
              const Icon = FEATURE_ICONS[i];
              return (
                <article className="dl-card" key={f.title}>
                  <div className="dl-card-icon"><Icon aria-hidden="true" /></div>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Modes */}
        <section className="dl-section">
          <p className="dl-eyebrow">{t.modesEyebrow}</p>
          <h2>{t.modesTitle}</h2>
          <div className="dl-modes">
            {t.modes.map((m, i) => (
              <span className="dl-mode" key={m}>{m}{i === t.modes.length - 1 ? <em>{t.adultBadge}</em> : null}</span>
            ))}
          </div>
        </section>

        {/* Download */}
        <section className="dl-section dl-download">
          <p className="dl-eyebrow">{t.downloadEyebrow}</p>
          <h2>{t.downloadTitle}</h2>
          <p className="dl-section-sub">{t.downloadSub}</p>
          <DownloadButtons t={t} />
          <p className="dl-install-hint">{t.installHint}</p>
        </section>

        {/* Footer */}
        <footer className="dl-footer">
          <p>{t.footerRights} · <a href="/">{t.footerLink}</a></p>
        </footer>
      </div>
    </>
  );
}
