import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // This is a client-side demo app; Next 16's experimental cache/prefetch
  // validation adds noisy warnings for auth-protected client pages.
  cacheComponents: false,
  partialPrefetching: false,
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
