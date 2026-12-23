import { readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const firebaseStatic = process.env.FIREBASE_STATIC === "1";

function compiledBuildId() {
  try {
    const text = readFileSync(path.join(process.cwd(), "src", "client", "webBuild.ts"), "utf8");
    return /WEB_BUILD_ID = "([^"]+)"/.exec(text)?.[1] || "dev";
  } catch {
    return "dev";
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: { NEXT_PUBLIC_BUILD_ID: compiledBuildId() },
  ...(firebaseStatic ? { output: "export" as const, images: { unoptimized: true } } : { serverExternalPackages: ["@electric-sql/pglite", "pg"] }),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
