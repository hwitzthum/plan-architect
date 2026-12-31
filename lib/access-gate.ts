import { NextResponse } from "next/server";

// App-level access gate: HTTP Basic Auth against APP_PASSWORD (the username is
// ignored). Browsers remember the credentials for the session and attach them
// to same-origin fetches, so the client's own API calls need no changes.
//
// Without a gate, every AI route spends the owner's OpenRouter credits for
// anyone who finds the URL; the per-IP rate limit only slows that down.

// Long enough that guessing is hopeless, so no separate throttle is needed.
const MIN_PASSWORD_LENGTH = 16;

// Compares digests, so timing reveals nothing about where a guess diverged.
async function matches(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all(
    [candidate, expected].map(
      async (value) =>
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", encoder.encode(value)),
        ),
    ),
  );
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function passwordFrom(authorization: string | null): string | null {
  if (!authorization || !/^basic /i.test(authorization)) return null;
  try {
    const bytes = Uint8Array.from(atob(authorization.slice(6).trim()), (c) =>
      c.charCodeAt(0),
    );
    const decoded = new TextDecoder().decode(bytes);
    const colon = decoded.indexOf(":");
    return colon === -1 ? null : decoded.slice(colon + 1);
  } catch {
    return null;
  }
}

/** The response that blocks this request, or null if it may proceed. */
export async function checkAccess(
  request: Request,
): Promise<NextResponse | null> {
  // Read per request: a missing variable must not break the build.
  const expected = process.env.APP_PASSWORD ?? "";

  if (expected.length < MIN_PASSWORD_LENGTH) {
    if (process.env.NODE_ENV !== "production") return null;
    console.error(
      `[access-gate] APP_PASSWORD is missing or shorter than ${MIN_PASSWORD_LENGTH} characters; refusing all requests.`,
    );
    return new NextResponse("Access is not configured.", { status: 503 });
  }

  const candidate = passwordFrom(request.headers.get("authorization"));
  if (candidate !== null && (await matches(candidate, expected))) return null;

  return new NextResponse("Authentication required", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="Plan Architect", charset="UTF-8"',
      "Cache-Control": "no-store",
    },
  });
}
