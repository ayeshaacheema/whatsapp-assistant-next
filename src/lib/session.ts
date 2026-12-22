import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";

/**
 * Stateless session: a signed, httpOnly cookie holding { sub: ownerPhone, exp }.
 * JavaScript in the page can never read it (HttpOnly), it is only sent over HTTPS
 * in production (Secure) and not on cross-site sub-requests (SameSite=Lax).
 */
export const SESSION_COOKIE = "dukaan_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export interface Session { sub: string; exp: number }

function secret(): Buffer {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return Buffer.from(s);
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");
const sign = (payload: string) => crypto.createHmac("sha256", secret()).update(payload).digest("base64url");

export function encodeSession(sub: string): string {
  const payload = b64(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS }));
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(token: string | undefined): Session | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
    return typeof s.sub === "string" && s.exp > Date.now() / 1000 ? s : null;
  } catch {
    return null;
  }
}

export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_INSECURE_COOKIE,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_TTL_SECONDS,
};

/** Data access layer entry point: who is calling? null when not signed in. */
export async function getSession(): Promise<Session | null> {
  return decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
}
