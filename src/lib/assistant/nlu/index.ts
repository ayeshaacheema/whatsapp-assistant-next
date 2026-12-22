import { config } from "../config";
import { canonicalProduct } from "./lexicon";
import { parseWithClaude } from "./claudeParser";
import { parseWithRules } from "./ruleParser";
import type { Intent } from "./intent";

export interface ParseContext {
  knownProducts: string[];
  pending: Intent | null;
  pendingQuestion: string | null;
}

/** Text -> Intent. Claude first (if configured), offline rules as fallback. */
export async function understand(text: string, ctx: ParseContext): Promise<Intent & { parser: string }> {
  let intent: Intent;
  let parser = "rules";
  if (config.nluProvider === "claude") {
    try {
      intent = await parseWithClaude(text, ctx);
      parser = "claude";
    } catch (err) {
      console.warn("[nlu] Claude parse failed, using rule parser:", (err as Error).message);
      intent = parseWithRules(text, ctx.knownProducts);
    }
  } else {
    intent = parseWithRules(text, ctx.knownProducts);
  }
  if (intent.product) intent.product = canonicalProduct(intent.product).key;
  if (intent.party_name) intent.party_name = tidyName(intent.party_name);
  return { ...intent, parser };
}

function tidyName(name: string) {
  return name
    .replace(/\b(bhai|sahab|sahib|saheb|ji|baji)\b/gi, "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
