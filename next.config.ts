import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  // Redirect at the CDN, including paths which never need to run Clerk.
  async redirects() {
    return ["www\\.kessan-tantei\\.jp", "kessan-tantei\\.vercel\\.app"].map((value) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value }],
      destination: "https://kessan-tantei.jp/:path*",
      permanent: true,
    }));
  },
  async rewrites() {
    // Default to the existing dynamic route for any cookie (including
    // rotating Clerk sessions), credentials, auth handshake or server action.
    // The public destinations are completely independent of request identity.
    const missing = [
      { type: "header" as const, key: "cookie" },
      { type: "header" as const, key: "authorization" },
      { type: "header" as const, key: "next-action" },
      { type: "query" as const, key: "__clerk_handshake" },
      { type: "query" as const, key: "__clerk_ticket" },
    ];
    return {
      beforeFiles: [
        { source: "/", destination: "/public-view/growth", missing },
        { source: "/prime", destination: "/public-view/prime", missing },
        { source: "/standard", destination: "/public-view/standard", missing },
        { source: "/company/:ticker", destination: "/public-view/company/:ticker", missing },
        { source: "/ranking/:type", destination: "/public-view/ranking/:type", missing },
        {
          source: "/:market(prime|standard)/ranking",
          destination: "/public-view/:market/ranking/:ranking",
          has: [{ type: "query" as const, key: "type", value: "(?<ranking>[a-z0-9-]{1,96})" }],
          missing,
        },
        {
          source: "/:market(prime|standard)/ranking",
          destination: "/public-view/:market/ranking",
          missing: [...missing, { type: "query" as const, key: "type" }],
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/api/company/:ticker/ai-summary",
        headers: [
          {
            key: "Cache-Control",
            value: "public, s-maxage=3600, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
