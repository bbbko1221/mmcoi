import { NextResponse, type NextRequest } from "next/server";

function hostnameOf(host: string | null): string {
  if (!host) return "";
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost", "[::1]", "::ffff:127.0.0.1"]);

function isLoopback(host: string | null): boolean {
  const name = hostnameOf(host).replace(/^\[|\]$/g, "");
  return LOOPBACK.has(name) || name.startsWith("127.");
}

/**
 * Défense en profondeur (la vraie barrière est `next start -H 127.0.0.1`).
 * - `ALLOW_REMOTE=true` exige un mot de passe, sinon 503.
 * - Requêtes d'écriture cross-site refusées (CSRF).
 */
export function middleware(request: NextRequest) {
  const remoteEnabled = process.env.ALLOW_REMOTE === "true";
  const password = process.env.LOCAL_ACCESS_PASSWORD?.trim();

  if (remoteEnabled && !password) {
    return new NextResponse(
      "Configuration refusée : ALLOW_REMOTE=true exige LOCAL_ACCESS_PASSWORD.",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }

  const host = request.headers.get("host");
  if (!remoteEnabled && !isLoopback(host)) {
    return new NextResponse("Accès restreint au réseau local (127.0.0.1).", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  // CSRF : refuse les écritures initiées par un autre site.
  if (request.method !== "GET" && request.method !== "HEAD") {
    const site = request.headers.get("sec-fetch-site");
    if (site === "cross-site") {
      return new NextResponse("Requête cross-site refusée.", { status: 403 });
    }
    const origin = request.headers.get("origin");
    if (origin) {
      let originHost = "";
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = "";
      }
      if (!originHost || originHost !== host) {
        return new NextResponse("Origine refusée.", { status: 403 });
      }
    }
  }

  if (password) {
    const header = request.headers.get("authorization");
    if (!header?.startsWith("Basic ")) {
      return new NextResponse("Authentification requise.", {
        status: 401,
        headers: { "www-authenticate": 'Basic realm="Token Studio", charset="UTF-8"' },
      });
    }
    let decoded = "";
    try {
      decoded = atob(header.slice(6));
    } catch {
      decoded = "";
    }
    const separator = decoded.indexOf(":");
    const supplied = separator >= 0 ? decoded.slice(separator + 1) : "";
    if (!timingSafeEqual(supplied, password)) {
      return new NextResponse("Mot de passe invalide.", {
        status: 401,
        headers: { "www-authenticate": 'Basic realm="Token Studio", charset="UTF-8"' },
      });
    }
  }

  return NextResponse.next();
}

function timingSafeEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
