import { z } from "zod";

/**
 * The single contract between "understanding" (speech -> text -> intent) and
 * "doing" (the business service). Both the Claude parser and the offline rule
 * parser produce exactly this shape, so they are interchangeable.
 */
export const INTENTS = [
  "record_sale",
  "record_purchase",
  "record_expense",
  "receive_payment", // customer pays back a due
  "make_payment", // we pay a supplier
  "add_product",
  "update_stock", // add/set stock without a purchase (opening stock, correction)
  "check_stock",
  "query_report",
  "query_dues",
  "undo_last",
  "cancel", // "rehne do" - drop a pending clarification
  "greeting_help",
  "unknown",
] as const;

export const LANGUAGES = [
  "urdu",
  "roman_urdu",
  "english",
  "punjabi",
  "pashto",
  "sindhi",
  "saraiki",
  "balochi",
  "hindi",
  "other",
] as const;

export const IntentSchema = z.object({
  intent: z.enum(INTENTS),
  language: z.enum(LANGUAGES),
  product: z
    .string()
    .nullable()
    .describe("Canonical lower-case English product name, e.g. 'sugar' for cheeni"),
  quantity: z.number().nullable(),
  unit: z
    .enum(["kg", "gram", "litre", "piece", "dozen", "packet", "bag"])
    .nullable(),
  unit_price: z.number().nullable().describe("Price in rupees per one unit"),
  total_amount: z.number().nullable().describe("Total in rupees"),
  party_name: z.string().nullable().describe("Customer or supplier name"),
  payment_mode: z.enum(["cash", "credit"]).nullable(),
  expense_category: z.string().nullable(),
  stock_mode: z
    .enum(["add", "set"])
    .nullable()
    .describe("For update_stock: add to stock or set the absolute count"),
  report_period: z.enum(["today", "yesterday", "this_week", "this_month"]).nullable(),
  report_type: z
    .enum(["summary", "sales", "purchases", "expenses", "profit", "cash"])
    .nullable(),
  confidence: z.number().describe("0..1 - how sure the parser is"),
});

export type Intent = z.infer<typeof IntentSchema>;
export type Language = (typeof LANGUAGES)[number];

export function emptyIntent(intent: Intent["intent"], language: Language): Intent {
  return {
    intent,
    language,
    product: null,
    quantity: null,
    unit: null,
    unit_price: null,
    total_amount: null,
    party_name: null,
    payment_mode: null,
    expense_category: null,
    stock_mode: null,
    report_period: null,
    report_type: null,
    confidence: 0,
  };
}

/**
 * Merge a follow-up answer into a pending (incomplete) intent.
 * e.g. pending: sale of 10 kg sugar, price missing; reply: "180 rupay kilo".
 */
export function mergeIntents(pending: Intent, reply: Intent): Intent {
  const merged: Intent = { ...pending };
  for (const key of Object.keys(reply) as (keyof Intent)[]) {
    if (key === "intent" || key === "confidence" || key === "language") continue;
    const v = reply[key];
    if (v !== null && v !== undefined) (merged as Record<string, unknown>)[key] = v;
  }
  merged.confidence = Math.max(pending.confidence, reply.confidence);
  return merged;
}
