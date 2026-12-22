import { config } from "./config";
import type { DB } from "./db/database";
import { BusinessService, type Outcome } from "./business/service";
import { mergeIntents, type Intent } from "./nlu/intent";
import { understand } from "./nlu/index";
import { localizeWithClaude } from "./nlu/claudeParser";

interface Pending {
  intent: Intent;
  missing: string[];
  question: string;
  at: string;
}

export interface AssistantReply {
  text: string;
  intent: Intent & { parser: string };
  outcome: Outcome | { status: "cancelled" | "low_confidence"; message: string };
}

const WRITE_INTENTS = new Set([
  "record_sale", "record_purchase", "record_expense", "receive_payment", "make_payment", "add_product", "update_stock", "undo_last",
]);

/**
 * Conversation layer: text in, reply text out. Owns the "ask instead of guess"
 * loop by remembering a partially-understood intent between messages.
 */
export class Assistant {
  readonly business: BusinessService;

  constructor(private db: DB, now?: () => Date) {
    this.business = new BusinessService(db, config.timeZone, now);
  }

  private loadPending(owner: string): Pending | null {
    const row = this.db.prepare("SELECT pending_json FROM conversation_state WHERE owner_phone = ?").get(owner) as { pending_json: string | null } | undefined;
    if (!row?.pending_json) return null;
    const p = JSON.parse(row.pending_json) as Pending;
    const ageMin = (Date.now() - Date.parse(p.at)) / 60000;
    return ageMin > config.clarificationTtlMinutes ? null : p;
  }

  private savePending(owner: string, p: Pending | null, language: string) {
    this.db
      .prepare(`INSERT INTO conversation_state (owner_phone, pending_json, language, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(owner_phone) DO UPDATE SET pending_json = excluded.pending_json, language = excluded.language, updated_at = excluded.updated_at`)
      .run(owner, p ? JSON.stringify(p) : null, language, new Date().toISOString());
  }

  async handleText(owner: string, text: string): Promise<AssistantReply> {
    const pending = this.loadPending(owner);
    const parsed = await understand(text, {
      knownProducts: this.business.listProductNames(owner),
      pending: pending?.intent ?? null,
      pendingQuestion: pending?.question ?? null,
    });

    if (parsed.intent === "cancel") {
      this.savePending(owner, null, parsed.language);
      return this.finish(parsed, { status: "cancelled", message: pending ? "Theek hai, woh entry chhor di. 👍" : "Theek hai. 👍" });
    }

    let intent: Intent & { parser: string } = parsed;
    if (pending && (parsed.intent === "unknown" || parsed.intent === pending.intent.intent)) {
      intent = { ...mergeIntents(pending.intent, answerToAskedField(parsed, pending.missing[0], text)), parser: parsed.parser };
    }

    if (WRITE_INTENTS.has(intent.intent) && intent.confidence < 0.5) {
      return this.finish(intent, {
        status: "low_confidence",
        message: "Maaf kijiye, awaaz ya baat saaf samajh nahi aayi, is liye kuch darj nahi kiya. Dobara bata dein?",
      });
    }

    const outcome = this.business.execute(owner, intent, text);
    if (outcome.status === "clarify" && intent.intent !== "unknown") {
      this.savePending(owner, { intent, missing: outcome.missing, question: outcome.question, at: new Date().toISOString() }, intent.language);
    } else {
      this.savePending(owner, null, intent.language);
    }
    return this.finish(intent, outcome);
  }

  private async finish(intent: Intent & { parser: string }, outcome: AssistantReply["outcome"]): Promise<AssistantReply> {
    let text = "message" in outcome ? outcome.message : outcome.question;
    // Replies are composed in Roman Urdu; translate when the owner spoke something else.
    if (config.nluProvider === "claude" && !["roman_urdu", "other"].includes(intent.language)) {
      try {
        text = await localizeWithClaude(text, intent.language);
      } catch (err) {
        console.warn("[assistant] localisation failed:", (err as Error).message);
      }
    }
    return { text, intent, outcome };
  }
}

/**
 * When we asked for one specific field and the owner answers with just a number
 * ("180", "das"), put that number into the field we asked about.
 */
function answerToAskedField(reply: Intent, asked: string | undefined, raw: string): Intent {
  if (reply.intent !== "unknown" || !asked) return reply;
  if (asked === "party" && !reply.party_name) {
    const name = raw.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).slice(0, 3).join(" ");
    return name ? { ...reply, party_name: name.replace(/\b\p{Ll}/gu, (c) => c.toUpperCase()) } : reply;
  }
  const n =reply.total_amount ?? reply.unit_price ?? reply.quantity;
  if (n === null) return reply;
  const r = { ...reply };
  const saysTotal = /\b(kul|total|sab|poori|puri|mila\s+ke)\b/i.test(raw);
  if (asked === "price" && !saysTotal && reply.unit_price === null) {
    r.unit_price = n;
    r.total_amount = null;
  } else if (asked === "quantity" && reply.quantity === null) {
    r.quantity = n;
    r.total_amount = null;
  }
  return r;
}
