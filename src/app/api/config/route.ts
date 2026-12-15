import { NextResponse } from "next/server";

import { LIMITS } from "@/lib/validation";
import type { AppConfig } from "@/lib/types";

export const runtime = "nodejs";

/** Configuration publique (aucune clé secrète n'est renvoyée). */
export async function GET() {
  const rawNetwork = process.env.SOLANA_RPC_URL ?? "";
  const network = /devnet/i.test(rawNetwork)
    ? "devnet"
    : /testnet/i.test(rawNetwork)
      ? "testnet"
      : /mainnet/i.test(rawNetwork)
        ? "mainnet-beta"
        : "custom";

  const configuredMax = Number(process.env.MAX_IMAGE_BYTES);

  const config: AppConfig = {
    network,
    maxImageBytes:
      Number.isFinite(configuredMax) && configuredMax > 0
        ? configuredMax
        : LIMITS.defaultMaxImageBytes,
  };

  return NextResponse.json(config, { headers: { "Cache-Control": "no-store" } });
}
