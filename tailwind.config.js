/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#170C1F",        // plum ink — the room at night
        surface: "#241432",
        surface2: "#2F1B42",
        paper: "#F4EADB",     // playing-card stock
        primary: "#F4B53F",   // amber glass — the bottle, main actions
        secondary: "#7FD0FF", // truth — ice
        accent: "#FF5535",    // dare — flare
        muted: "#B3A4C2",
      },
      boxShadow: {
        glow: "0 0 44px rgba(244,181,63,0.28)",
        card: "0 14px 44px rgba(7,2,12,0.55)",
      },
      fontFamily: {
        sans: ["var(--font-display)", "var(--font-bn)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-bn)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
