import { cookies } from "next/headers";
import { apiError, sameOrigin } from "@/lib/api";
import { SESSION_COOKIE } from "@/lib/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return apiError(403, "Cross-site request refused");
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
