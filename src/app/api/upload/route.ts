import { NextResponse } from "next/server";

import { readBounded } from "@/lib/bounded";
import { apiError } from "@/lib/errors";
import { pinataEnabled, pinFile, pinJson } from "@/lib/ipfs";
import { storeLocal } from "@/lib/storage";
import { LIMITS, validateTokenForm } from "@/lib/validation";
import type { UploadResult } from "@/lib/types";

export const runtime = "nodejs";

function fail(message: string, status = 400) {
  return NextResponse.json<UploadResult>({ status: 0, message }, { status });
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function sniffImage(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export async function POST(request: Request) {
  // Borne AVANT le parsing multipart : le corps complet n'est jamais bufferisé au-delà du plafond.
  const configuredLimit = Number(process.env.MAX_IMAGE_BYTES);
  const imageLimit =
    Number.isFinite(configuredLimit) && configuredLimit > 0
      ? configuredLimit
      : LIMITS.defaultMaxImageBytes;
  const overhead = 1_000_000;
  const totalCap = imageLimit + overhead;

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > totalCap) {
    return apiError("Requête trop volumineuse.", 413, "validation");
  }

  const body = await readBounded(request.body, totalCap);
  if (body === null) return apiError("Requête trop volumineuse.", 413, "validation");

  let form: FormData;
  try {
    const contentType = request.headers.get("content-type") ?? "multipart/form-data";
    form = await new Response(body, { headers: { "content-type": contentType } }).formData();
  } catch {
    return fail("Formulaire multipart invalide.");
  }

  const name = text(form, "tokenName");
  const symbol = text(form, "tokenSymbol");
  const decimals = text(form, "tokenDecimals");
  const supply = text(form, "tokenSupply");
  const description = text(form, "tokenDescription");
  const creatorName = text(form, "creatorName");
  const creatorWebsite = text(form, "creatorWebsite");
  const website = text(form, "website");
  const twitter = text(form, "twitter");
  const telegram = text(form, "telegram");
  const discord = text(form, "discord");
  const image = form.get("tokenImage");

  if (!(image instanceof File)) return fail("Image manquante.");

  const maxBytes = Number(process.env.MAX_IMAGE_BYTES);
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : LIMITS.defaultMaxImageBytes;

  const problem = validateTokenForm(
    {
      name,
      symbol,
      description,
      image,
      supply,
      decimals,
      website,
      twitter,
      telegram,
      discord,
      creatorName,
      creatorWebsite,
    },
    { revokeMint: false, revokeFreeze: false, revokeUpdate: false, customCreator: Boolean(creatorName) },
    { network: "local", maxImageBytes: limit },
  );
  if (problem) return fail(problem);

  const imageBytes = new Uint8Array(await image.arrayBuffer());
  const sniffed = sniffImage(imageBytes);
  if (!sniffed || sniffed !== image.type) {
    return fail("Le contenu du fichier ne correspond pas à son type déclaré.");
  }
  if (description.length > 1000) return fail("Description trop longue (1000 caractères max).");

  try {
    const extension = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
    const origin = new URL(request.url).origin;
    if (!pinataEnabled() && process.env.ALLOW_LOCAL_METADATA !== "true") {
      return fail(
        "Pinata n'est pas configuré : les métadonnées seraient écrites avec une URL locale inutilisable on-chain. " +
          "Renseignez PINATA_JWT, ou définissez ALLOW_LOCAL_METADATA=true pour un test local assumé.",
        503,
      );
    }

    // 1. Image : Pinata si configuré, sinon stockage local.
    let imageUri: string;
    if (pinataEnabled()) {
      const pinned = await pinFile(imageBytes, `token-image.${extension}`, image.type);
      imageUri = pinned.uri;
    } else {
      const imagePath = await storeLocal("uploads", extension, Buffer.from(imageBytes));
      imageUri = `${origin}${imagePath}`;
    }

    // 2. Métadonnées JSON.
    const metadata: Record<string, unknown> = {
      name,
      symbol: symbol.toUpperCase(),
      description,
      image: imageUri,
      external_url: website || undefined,
      properties: {
        category: "image",
        links: { website, twitter, telegram, discord },
        creator: creatorName ? { name: creatorName, website: creatorWebsite } : undefined,
      },
      token: { supply, decimals: Number(decimals) },
    };

    let uri: string;
    if (pinataEnabled()) {
      const pinned = await pinJson(metadata, symbol.toLowerCase());
      uri = pinned.uri;
    } else {
      const metadataPath = await storeLocal(
        "metadata",
        "json",
        Buffer.from(JSON.stringify(metadata, null, 2), "utf8"),
      );
      uri = `${origin}${metadataPath}`;
    }

    return NextResponse.json<UploadResult>({
      status: 1,
      uri,
      image_uri: imageUri,
    });
  } catch (error) {
    return fail(
      error instanceof Error ? error.message : "Échec du stockage des métadonnées.",
      500,
    );
  }
}
