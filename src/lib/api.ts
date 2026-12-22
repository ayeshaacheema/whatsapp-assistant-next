import "server-only";
import crypto from "node:crypto";
import type { z } from "zod";
import { getSession, type Session } from "./session";
import { rateLimit } from "./rate-limit";

/** Consistent JSON errors that never include stack traces or internals. */
export function apiError(status: number, error: string, extra?: Record<string, unknown>, headers?: HeadersInit) {
  return Response.json({ error, ...extra }, { status, headers });
}

/** Unexpected failure: log the details on the server, give the client only an id. */
export function serverError(err: unknown) {
  const id = crypto.randomUUID().slice(0, 8);
  console.error(`[api ${id}]`, err);
  return apiError(500, "Internal error", { id });
}

/**
 * CSRF defence for state-changing custom endpoints: the browser always sends
 * Origin on cross-site POSTs, so a request from another site is refused.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Guard = { session: Session } | { response: Response };

/** Authentication + CSRF + rate limit, checked inside the Route Handler itself. */
export async function guard(req: Request, opts: { limit: number; windowMs?: number; bucket: string; write?: boolean }): Promise<Guard> {
  const session = await getSession();
  if (!session) return { response: apiError(401, "Login required") };
  if (opts.write && !sameOrigin(req)) return { response: apiError(403, "Cross-site request refused") };
  const rl = rateLimit(`${opts.bucket}:${session.sub}`, opts.limit, opts.windowMs ?? 60_000);
  if (!rl.ok) return { response: apiError(429, "Too many requests, thoda ruk kar dobara koshish karein", { retryAfter: rl.retryAfter }, { "Retry-After": String(rl.retryAfter) }) };
  return { session };
}

/** Parse and validate a JSON body; returns a 400 response on any problem. */
export async function parseJson<T extends z.ZodType>(req: Request, schema: T): Promise<{ data: z.infer<T> } | { response: Response }> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { response: apiError(400, "Body must be valid JSON") };
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    return { response: apiError(400, "Invalid request", { issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }) };
  }
  return { data: result.data };
}
