import { apiError, serverError } from "@/lib/api";
import { OwnerParam } from "@/lib/schemas";
import { getSession } from "@/lib/session";
import { getShopData } from "@/lib/shop-data";

// Shop data for the simulator side panel. Authorization is checked HERE, not
// only in proxy.ts: a signed-in owner may read only their own shop.
export async function GET(_req: Request, ctx: { params: Promise<{ owner: string }> }) {
  try {
    const session = await getSession();
    if (!session) return apiError(401, "Login required");
    const { owner } = await ctx.params;
    if (!OwnerParam.safeParse(owner).success) return apiError(400, "Invalid owner");
    if (owner !== session.sub) return apiError(403, "You can only view your own shop");
    return Response.json(getShopData(session.sub));
  } catch (err) {
    return serverError(err);
  }
}
