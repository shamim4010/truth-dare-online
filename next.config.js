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
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

module.exports = nextConfig;
