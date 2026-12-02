/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#09090F",
        surface: "#151522",
        surface2: "#1D1D2E",
        primary: "#8B5CF6",
        secondary: "#06B6D4",
        accent: "#EC4899",
        muted: "#A1A1AA",
      },
      boxShadow: {
        glow: "0 0 40px rgba(139,92,246,0.35)",
        card: "0 10px 40px rgba(0,0,0,0.45)",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
