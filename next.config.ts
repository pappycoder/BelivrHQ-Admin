import type { NextConfig } from "next";
const config: NextConfig = {
  distDir: process.env.ADMIN_TEST_BUILD_DIRECTORY || ".next",
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  serverExternalPackages: [
    "pg",
    "@prisma/client",
    "@prisma/adapter-pg",
    "@supabase/supabase-js",
  ],
  outputFileTracingIncludes: {
    "/api/**": [
      "./config/certs/*.crt",
      "./vendor/*.cjs",
      "./node_modules/.prisma/client/**/*",
    ],
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
