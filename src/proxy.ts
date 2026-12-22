import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every page request.
 * 1) Sets a Content-Security-Policy with a fresh nonce, so only scripts that Next.js
 *    itself renders (and tags with the nonce) can run. Injected inline scripts and
 *    on* event handlers are blocked.
 * 2) Optimistic auth redirect: no session cookie -> /login. This is a UX shortcut,
 *    NOT the authorization check; every Route Handler verifies the session again.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const { pathname } = request.nextUrl;
  const signedIn = request.cookies.has("dukaan_session");
  if (pathname === "/" && !signedIn) return NextResponse.redirect(new URL("/login", request.url));

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Pages only; skip API routes, static files and prefetches.
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|icon.svg|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
