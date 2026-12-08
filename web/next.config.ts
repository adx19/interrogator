import type { NextConfig } from "next";

import { parsePublicEnv } from "./lib/env";

// A missing NEXT_PUBLIC variable fails the build (and `next dev`) right here.
parsePublicEnv(process.env);

const nextConfig: NextConfig = {
  /* config options here */
  agentRules: false,
  devIndicators: false, // no dev badge over the pages (and the smoke-test screenshots)
  cacheComponents: true,
  async headers() {
    // A shared report: never indexed, and its address never sent on to another site.
    return [
      {
        source: "/r/:token",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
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
