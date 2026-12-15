import type { NextConfig } from "next";

function wsOrigin(): string | null {
  const raw = process.env.XFEED_WS_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.origin.replace(/^http/, "ws");
  } catch {
    return null;
  }
}

const connectSources = ["'self'", ...(wsOrigin() ? [wsOrigin() as string] : [])].join(" ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Content-Security-Policy",
            // img-src restreint aux CDN réellement utilisés (icônes DexScreener/Jupiter, passerelle Pinata, avatars X).
            value: `frame-ancestors 'none'; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://cdn.dexscreener.com https://static.datapi.jup.ag https://gateway.pinata.cloud https://ipfs.io https://pbs.twimg.com https://img-v1.raydium.io; connect-src ${connectSources}; font-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'self'`,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
