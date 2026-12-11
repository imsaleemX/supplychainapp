import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  env: {
    // The shared SQLite database and logins (issue #38) are off for now (owner,
    // 11 Dec 2026): start with SHARED_DB=1 to turn them on. Never on Vercel,
    // whose disk is not kept.
    NEXT_PUBLIC_SHARED_DB: process.env.SHARED_DB === "1" && !process.env.VERCEL ? "1" : "",
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
