import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  env: {
    // The shared SQLite database (issue #38) runs only on your own machine for
    // now. On Vercel the disk is not kept, so the live site stays browser-only.
    NEXT_PUBLIC_SHARED_DB: process.env.VERCEL ? "" : "1",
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
