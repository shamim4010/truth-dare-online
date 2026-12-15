/** @type {import('next').NextConfig} */

// Baseline hardening headers for the app shell (the API carries its own
// via helmet). Deliberately no Content-Security-Policy here: the app
// relies on inline styles and data-URL media, and a mis-scoped CSP
// would break the game — CSP stays a separate, carefully-tested change.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // Voice chat needs the microphone; proofs pick files rather than
  // streaming a camera, but camera stays allowed for the same origin.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), payment=()" },
];

const nextConfig = {
  reactStrictMode: true,
  compress: true,
  poweredByHeader: false,
  // Tree-shake the big icon/animation barrels so a page only ships the
  // icons/motion helpers it actually imports (smaller First Load JS).
  experimental: { optimizePackageImports: ["react-icons", "framer-motion"] },
  images: { formats: ["image/avif", "image/webp"] },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // The service worker must never be HTTP-cached, or offline
        // updates would take a day to reach installed apps.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
