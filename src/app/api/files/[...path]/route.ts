import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

import { apiError } from "@/lib/errors";
import { resolveStoredPath } from "@/lib/storage";

export const runtime = "nodejs";

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  json: "application/json; charset=utf-8",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await params;
  const filePath = resolveStoredPath(segments);
  if (!filePath) return apiError("Introuvable.", 404, "validation");

  try {
    const bytes = await readFile(filePath);
    const extension = segments[1].split(".").pop() ?? "";
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return apiError("Introuvable.", 404, "validation");
  }
}
