import "server-only";
import { getDb } from "./runtime";

/**
 * Data access layer for the side panel. Returns a DTO with only the columns the
 * page shows (no owner_phone, internal ids of other tables, costs per unit...).
 */
type Row = Record<string, string | number | null>;
// node:sqlite returns null-prototype objects; copy them into plain objects.
const plain = (rows: unknown[]): Row[] => rows.map((r) => ({ ...(r as Row) }));

export function getShopData(owner: string) {
  const db = getDb();
  return {
    products: plain(db.prepare("SELECT display_name AS product, unit, stock_qty AS stock, sale_price/100.0 AS sale_price FROM products WHERE owner_phone = ?").all(owner)),
    parties: plain(db.prepare("SELECT display_name AS name, kind, balance/100.0 AS balance FROM parties WHERE owner_phone = ?").all(owner)),
    transactions: plain(db.prepare("SELECT id, kind, quantity, amount/100.0 AS amount, payment_mode, voided, raw_text, created_at FROM transactions WHERE owner_phone = ? ORDER BY id DESC LIMIT 30").all(owner)),
  };
}
