import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { config } from "../config";
import { IntentSchema, type Intent } from "./intent";

/**
 * LLM-based understanding. Claude reads the (transcribed) message in any of the
 * supported languages and returns a structured Intent validated against the zod
 * schema. The business layer still re-validates required fields itself, so a
 * model mistake can at worst trigger a clarification question, never a silent
 * wrong write.
 */

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

// Kept byte-stable (no timestamps / per-request data) so it can be prompt-cached.
const SYSTEM_PROMPT = `You are the language-understanding component of a WhatsApp bookkeeping assistant for small shopkeepers in Pakistan.
Owners speak casually in Urdu, Roman Urdu, Punjabi, Pashto, Sindhi, Saraiki, Balochi, Hindi or English, often mixing languages. Your only job is to convert ONE message into the structured intent. You never invent data.

Intents:
- record_sale: goods sold ("10 kilo cheeni 180 rupay kilo bechi"). Selling to a named person "on udhaar/khata/credit" sets payment_mode=credit and party_name.
- record_purchase: goods bought / stock received from a supplier.
- record_expense: shop expense not for resale (bijli ka bill, kiraya, tankhwah, transport).
- receive_payment: a customer paid back money they owed ("Ali ne 500 de diye").
- make_payment: the owner paid a supplier money owed ("Bilal ko 2000 de diye").
- add_product: register a new product (optionally with opening stock and price).
- update_stock: correct or add stock without a purchase. stock_mode="set" for an absolute count, "add" to increase.
- check_stock: question about how much of a product (or everything) is left.
- query_report: question about sales, purchases, expenses, profit or cash for a period.
- query_dues: question about who owes money / what is owed to suppliers.
- undo_last: cancel/delete the last recorded entry.
- cancel: the owner wants to drop the question currently being asked ("rehne do", "chhoro").
- greeting_help: greetings or asking what the assistant can do.
- unknown: anything else, or when you genuinely cannot tell.

Field rules:
- product: canonical lower-case ENGLISH name (cheeni/chini -> "sugar", aata -> "flour", chawal -> "rice", tel -> "cooking oil", doodh -> "milk", daal -> "lentils", chai patti -> "tea", anday -> "eggs", namak -> "salt", sabun -> "soap"). Use a name from the shop's product list when it matches.
- unit: kg (kilo), gram, litre, piece, dozen (darjan), packet, bag (bori). Convert number words (paanch, das, do sau, dhai hazar, derh) to numbers.
- unit_price is per ONE unit ("180 rupay kilo ke hisaab se" -> unit_price 180). total_amount is a lump sum ("1800 ki bechi" -> total_amount 1800). Never multiply or derive one from the other yourself.
- party_name: the person's name only, without honorifics like bhai/sahab/ji. Null when no person is named.
- payment_mode: "credit" only if udhaar/credit/khata/baad mein is said, "cash" if cash/naqad is said, otherwise null.
- report_period: today unless the owner says kal/yesterday, hafta/week or mahina/month.
- If the owner is answering the assistant's previous question (shown as pending context), return the SAME intent as the pending one with the newly given values filled in.
- Leave a field null when it was not said. Missing information is handled downstream by asking the owner; guessing causes wrong records.
- confidence: below 0.6 if the transcript is garbled, contradictory or ambiguous.
- language: the language the owner spoke (roman_urdu for Urdu written in Latin letters).`;

export async function parseWithClaude(
  text: string,
  ctx: { knownProducts: string[]; pending: Intent | null; pendingQuestion: string | null },
): Promise<Intent> {
  const context = [
    `Shop's products: ${ctx.knownProducts.length ? ctx.knownProducts.join(", ") : "(none yet)"}`,
    ctx.pending
      ? `Pending context - the assistant asked: "${ctx.pendingQuestion}". Partial intent so far: ${JSON.stringify(ctx.pending)}`
      : "Pending context: none",
    `Owner's message: <message>${text}</message>`,
  ].join("\n");

  const response = await getClient().messages.parse({
    model: config.claudeModel,
    max_tokens: 4000,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: context }],
    output_config: { effort: "low", format: zodOutputFormat(IntentSchema) },
  });

  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`Claude returned no parseable intent (stop_reason=${response.stop_reason})`);
  }
  return response.parsed_output;
}

/**
 * Turn a Roman Urdu confirmation into the owner's language (Pashto, Sindhi, ...).
 * Used only when the owner did not speak Urdu/Roman Urdu/English.
 */
export async function localizeWithClaude(message: string, language: string): Promise<string> {
  const response = await getClient().messages.create({
    model: config.claudeModel,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system:
      "Translate the shop assistant's message for a shopkeeper with limited literacy. Use simple spoken words in the requested language and its usual script. Keep every number, amount and unit exactly. Output only the translation.",
    messages: [{ role: "user", content: `Language: ${language}\nMessage: ${message}` }],
  });
  if (response.stop_reason === "refusal") return message;
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
  return text || message;
}
