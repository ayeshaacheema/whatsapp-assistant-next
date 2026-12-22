import { cookies } from "next/headers";
import { checkPin } from "@/lib/accounts";
import { apiError, parseJson, sameOrigin, serverError } from "@/lib/api";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { LoginBody } from "@/lib/schemas";
import { cookieOptions, encodeSession, SESSION_COOKIE } from "@/lib/session";

export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return apiError(403, "Cross-site request refused");
    // Brute-force protection: 5 attempts per minute per IP.
    const rl = rateLimit(`login:${clientIp(req)}`, 5, 60_000);
    if (!rl.ok) return apiError(429, "Too many attempts", { retryAfter: rl.retryAfter }, { "Retry-After": String(rl.retryAfter) });

    const parsed = await parseJson(req, LoginBody);
    if ("response" in parsed) return parsed.response;
    const { phone, pin } = parsed.data;
    // Same message for unknown phone and wrong PIN: no account enumeration.
    if (!checkPin(phone, pin)) return apiError(401, "Phone ya PIN ghalat hai");

    (await cookies()).set(SESSION_COOKIE, encodeSession(phone), cookieOptions);
    return Response.json({ ok: true });
  } catch (err) {
    return serverError(err);
  }
}
