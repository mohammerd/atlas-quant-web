import type { NextConfig } from "next";

const LOCAL_API_ORIGIN = "http://127.0.0.1:8000";
const DEFAULT_PRODUCTION_API_ORIGIN = "https://atlas-quant-mu.vercel.app";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    // Keep the browser on the frontend's origin. Vercel forwards API traffic
    // internally to FastAPI, while local development uses the local API.
    const apiOrigin =
      process.env.ATLAS_API_URL?.trim() ||
      (process.env.VERCEL === "1"
        ? DEFAULT_PRODUCTION_API_ORIGIN
        : LOCAL_API_ORIGIN);

    let normalizedOrigin = apiOrigin;
    while (normalizedOrigin.endsWith("/")) {
      normalizedOrigin = normalizedOrigin.slice(0, -1);
    }

    const parsedOrigin = new URL(normalizedOrigin);
    if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
      throw new Error("ATLAS_API_URL must use HTTP or HTTPS.");
    }

    return [
      {
        source: "/api/v1/:path*",
        destination: `${normalizedOrigin}/api/v1/:path*`
      }
    ];
  }
};

export default nextConfig;
