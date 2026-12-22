import { getDb } from "@/lib/runtime";

// Read-only view of the stored data for the simulator side panel.
export async function GET(_req: Request, ctx: { params: Promise<{ owner: string }> }) {
  const { owner } = await ctx.params;
  const db = getDb();
  return Response.json({
    products: db.prepare("SELECT name, display_name, unit, stock_qty, sale_price/100.0 AS sale_price, avg_cost/100.0 AS avg_cost FROM products WHERE owner_phone = ?").all(owner),
    parties: db.prepare("SELECT display_name, kind, balance/100.0 AS balance FROM parties WHERE owner_phone = ?").all(owner),
    transactions: db.prepare("SELECT id, kind, quantity, unit_price/100.0 AS unit_price, amount/100.0 AS amount, payment_mode, voided, raw_text, created_at FROM transactions WHERE owner_phone = ? ORDER BY id DESC LIMIT 30").all(owner),
  });
}
