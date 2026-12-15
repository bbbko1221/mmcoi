import { NextResponse } from "next/server";

export type ErrorCode =
  | "validation"
  | "network"
  | "auth"
  | "config"
  | "storage"
  | "provider"
  | "timeout"
  | "unknown";

/** Réponse d'erreur uniforme : `{ error, code }`. Aucun détail interne n'est exposé. */
export function apiError(message: string, status: number, code: ErrorCode = "unknown") {
  return NextResponse.json({ error: message, code }, { status });
}
