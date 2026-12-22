import "server-only";
import crypto from "node:crypto";

/**
 * Shop owners who may use the web simulator. Configured on the server only:
 *   OWNER_ACCOUNTS="923001234567:4821,923339876543:7310"
 */
function accounts(): Map<string, string> {
  const map = new Map<string, string>();
  for (const pair of (process.env.OWNER_ACCOUNTS ?? "").split(",")) {
    const [phone, pin] = pair.split(":").map((s) => s?.trim());
    if (phone && pin) map.set(phone, pin);
  }
  return map;
}

const digest = (s: string) => crypto.createHash("sha256").update(s).digest();

/** Constant-time PIN check; an unknown phone costs the same as a wrong PIN. */
export function checkPin(phone: string, pin: string): boolean {
  const expected = accounts().get(phone) ?? crypto.randomBytes(16).toString("hex");
  return crypto.timingSafeEqual(digest(expected), digest(pin)) && accounts().has(phone);
}
