import { emptyIntent, type Intent, type Language } from "./intent";
import {
  MULTIPLIERS,
  NUMBER_WORDS,
  SCRIPT_WORDS,
  UNIT_ALIASES,
  canonicalProduct,
  findProductInText,
} from "./lexicon";

/**
 * Offline, deterministic parser for Roman Urdu / English (plus common Urdu-script
 * and Devanagari words). It is the fallback when no LLM is configured and the
 * reference behaviour the unit tests pin down. The Claude parser handles the
 * long tail (Pashto, Sindhi, Balochi, free phrasing).
 */

const UNIT_WORDS = Object.keys(UNIT_ALIASES).sort((a, b) => b.length - a.length).join("|");
const CUR = "(?:rupay|rupaye|rupaey|rupee|rupees|rupiya|rs|pkr)";
const NUM = "(\\d+(?:\\.\\d+)?)";

const has = (s: string, re: RegExp) => re.test(s);

export function detectLanguage(raw: string): Language {
  if (/[ऀ-ॿ]/.test(raw)) return "hindi";
  if (/[؀-ۿ]/.test(raw)) {
    if (/[ټځڅډړږښګڼۍې]/.test(raw)) return "pashto";
    if (/[ٺٻڀٽڄڃڇڊڌڍڏڙڦڪڳڱ]/.test(raw)) return "sindhi";
    return "urdu";
  }
  const s = raw.toLowerCase();
  const romanUrdu =
    /\b(hai|hain|ki|ke|ka|ko|ne|se|aaj|kal|bechi|becha|khareed\w*|kitna|kitni|rupay|kilo|udhaa?r|diye|mein|kar|karo|batao)\b/;
  if (romanUrdu.test(s)) return "roman_urdu";
  return "english";
}

/** Lower-case, unify digits/scripts, turn number words into digits. */
export function normalize(raw: string): string {
  let s = raw.toLowerCase();
  // Urdu / Arabic-Indic / Devanagari digits -> ASCII
  s = s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  s = s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  s = s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  s = s.replace(/(\d),(\d{3})/g, "$1$2"); // 1,800 -> 1800
  s = s.replace(/(\d)\s*k\b/g, "$1000"); // 2k -> 2000
  s = s.replace(/[“”"'!?,;:()]/g, " ").replace(/[۔।]/g, " ");
  s = s.replace(/(\d)([a-z؀-ۿ])/g, "$1 $2").replace(/([a-z])(\d)/g, "$1 $2");
  const words = s.split(/\s+/).filter(Boolean).map((w) => SCRIPT_WORDS[w] ?? w);
  return wordsToNumbers(words).join(" ");
}

const unitSet = new Set(Object.keys(UNIT_ALIASES));
const currencySet = new Set(["rupay", "rupaye", "rupaey", "rupee", "rupees", "rupiya", "rs", "pkr", "mein"]);

function isNumberish(w: string | undefined) {
  return w !== undefined && (/^\d+(\.\d+)?$/.test(w) || w in NUMBER_WORDS || w in MULTIPLIERS);
}

function wordsToNumbers(words: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    const isDigit = /^\d+(\.\d+)?$/.test(w);
    const isWord = w in NUMBER_WORDS;
    if (!isDigit && !isWord) {
      out.push(w);
      i++;
      continue;
    }
    // Collect a run of number words / multipliers.
    let j = i;
    let total = 0;
    let current = 0;
    let sawAny = false;
    while (j < words.length) {
      const t = words[j];
      if (/^\d+(\.\d+)?$/.test(t)) {
        if (sawAny && current !== 0 && !(words[j - 1] in MULTIPLIERS)) break;
        current += Number(t);
      } else if (t in NUMBER_WORDS) {
        if (sawAny && current !== 0 && !(words[j - 1] in MULTIPLIERS) && NUMBER_WORDS[t] >= current) break;
        current += NUMBER_WORDS[t];
      } else if (t in MULTIPLIERS && sawAny) {
        const m = MULTIPLIERS[t];
        current = (current || 1) * m;
        if (m >= 1000) {
          total += current;
          current = 0;
        }
      } else break;
      sawAny = true;
      j++;
    }
    const value = total + current;
    const next = words[j];
    const consumedMultiplier = j - i > 1;
    // A bare number *word* only counts as a number in a numeric context, so
    // "kar do" (do = give) or "ek baat" is left alone.
    const numericContext =
      isDigit ||
      consumedMultiplier ||
      (next !== undefined &&
        (unitSet.has(next) || currencySet.has(next) || findProductInText(next) !== null || isNumberish(next)));
    if (numericContext) {
      out.push(String(Math.round(value * 1000) / 1000));
      i = j;
    } else {
      out.push(w);
      i++;
    }
  }
  return out;
}

const STOP_NAMES = new Set([
  "main", "maine", "mein", "hum", "humne", "ham", "hamne", "aap", "aapne", "us", "usne", "is", "isne",
  "unho", "unhon", "unhone", "jis", "kis", "kisi", "kisne", "sab", "sabko", "aaj", "kal", "abhi", "stock",
  "dukaan", "dukan", "shop", "maal", "paise", "paisay", "raqam", "rupay", "rupees", "rs", "kilo", "hisaab",
  "hisab", "bill", "kharcha", "udhaar", "udhar", "customer", "supplier", "wale", "wala", "wali", "jo",
  "and", "aur", "ya", "the", "he", "she", "they", "i", "we", "kitna", "kitne", "kitni", "payment", "account",
  "isko", "usko", "unko", "inko", "mujhe", "hamein", "is", "in", "un", "rate", "per", "fi",
]);

function extractParty(s: string, productKey: string | null): string | null {
  const re = /\b([a-z]{2,})(?:\s+(?:bhai|sahab|sahib|saheb|baji|ji|bhaijan|chacha|uncle))?\s+(?:ko|ne|se|ka|ki|ke)\b/g;
  for (const m of s.matchAll(re)) {
    const name = m[1];
    if (STOP_NAMES.has(name) || name in UNIT_ALIASES || name in NUMBER_WORDS) continue;
    if (findProductInText(name) !== null) continue;
    if (productKey && canonicalProduct(name).key === productKey) continue;
    if (/^(bech|khareed|kharid|de|di|le|li|kar|ho|ha|tha|thi)/.test(name)) continue;
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  // English: "to Ali", "from Ali"
  const en = s.match(/\b(?:to|from|by)\s+([a-z]{2,})\b/);
  if (en && !STOP_NAMES.has(en[1]) && findProductInText(en[1]) === null)
    return en[1].charAt(0).toUpperCase() + en[1].slice(1);
  return null;
}

const SALE = /\b(bech\w*|baich\w*|farokht|sold|sell|sale\s+(?:ki|kiya|kia|hui|hua)|bika|biki|bikay)\b/;
const PURCHASE = /\b(khareed\w*|kharid\w*|khareedi|purchase\w*|bought|buy|mangwa\w*|maal\s+aaya|stock\s+aaya)\b/;
const EXPENSE = /\b(kharcha|kharch|kharchay|expense\w*|bill|kiraya|kiraaya|rent|tankhwah|tankha|salary|bijli|electricity|gas|transport|mazdoori)\b/;
const QUESTION = /\b(kitn\w*|kya|kia|batao|bataen|bataiye|bata|dikhao|how|what|report|kaisa|kaisi|kaise|hua|hui)\b/;
const GIVE = /\b(diye|diya|di|de\s+diye|de\s+diya|dediye|ada|bheje|bheja|paid|pay|payment)\b/;
const RECEIVE = /\b(diye|diya|de\s+gaya|de\s+gayi|jama|wapas|lauta\w*|wusool|wasool|mil\s+gaye|mile|received|paid)\b/;

export function parseWithRules(raw: string, knownProducts: string[] = []): Intent {
  const language = detectLanguage(raw);
  const s = normalize(raw);
  const product = findProductInText(s, knownProducts);
  const intent = emptyIntent("unknown", language);
  intent.product = product;

  // ---- numbers: unit price, quantity, total --------------------------------
  let rest = s;
  const priceRes = [
    new RegExp(`${NUM}\\s*${CUR}?\\s*(?:fi|per|ka|ki|ke|aik|ek|1)?\\s*(${UNIT_WORDS})\\s*(?:ke|ki|ka)?\\s*(?:hisaab|hisab|hesab|rate|bhao|bhaav|wala|wali)`),
    new RegExp(`${NUM}\\s*${CUR}?\\s*(?:fi|per|/)\\s*(${UNIT_WORDS})\\b`),
    // "180 rupay kilo", "300 rs ka kilo": currency immediately followed by a unit
    new RegExp(`${NUM}\\s*${CUR}\\s*(?:ka|ki|ke|aik|ek|1)?\\s*(${UNIT_WORDS})\\b`),
    new RegExp(`(?:fi|per)\\s*(${UNIT_WORDS})\\s*${NUM}`),
    new RegExp(`(?:rate|bhao|price)\\s*${NUM}`),
  ];
  for (const re of priceRes) {
    const m = rest.match(re);
    if (!m) continue;
    const num = m.slice(1).find((g) => g && /^\d/.test(g));
    if (num) {
      intent.unit_price = Number(num);
      const u = m.slice(1).find((g) => g && g in UNIT_ALIASES);
      if (u) intent.unit = UNIT_ALIASES[u] as Intent["unit"];
      rest = rest.replace(m[0], " ");
      break;
    }
  }

  const qty = rest.match(new RegExp(`${NUM}\\s*(${UNIT_WORDS})\\b`));
  if (qty) {
    intent.quantity = Number(qty[1]);
    intent.unit = UNIT_ALIASES[qty[2]] as Intent["unit"];
    rest = rest.replace(qty[0], " ");
  }

  const total =
    rest.match(new RegExp(`${NUM}\\s*${CUR}`)) ??
    rest.match(new RegExp(`${CUR}\\s*${NUM}`)) ??
    rest.match(new RegExp(`${NUM}\\s*(?:ka|ki|ke)?\\s*(?:mein|me|main)\\b`));
  if (total) {
    intent.total_amount = Number(total[1]);
    rest = rest.replace(total[0], " ");
  }

  const leftover = [...rest.matchAll(/\b\d+(?:\.\d+)?\b/g)].map((m) => Number(m[0]));

  // ---- intent -----------------------------------------------------------------
  const party = extractParty(s, product);
  const credit = has(s, /\b(udhaa?r|udaar|credit|khata|baad\s+mein|baad\s+me)\b/);
  const isQuestion = has(s, QUESTION) || raw.includes("?") || raw.includes("؟");

  if (has(s, /^(cancel|rehne\s+do|rehnay\s+do|rehn\s+de|chhoro|chodo|chhor\s+do|nahi\s+rehne\s+do|stop|band\s+karo)$/) ||
      has(s, /^(nahi|nahin|no)\s+(rehne|chhoro|chodo|cancel)/)) {
    intent.intent = "cancel";
  } else if (has(s, /\b(undo)\b/) || (has(s, /\b(pichl\w*|akhri|aakhri|last|abhi\s+wali)\b/) && has(s, /\b(cancel|delete|galat|hata\w*|mita\w*|khatam|wapas\s+lo|undo)\b/))) {
    intent.intent = "undo_last";
  } else if (has(s, /\b(udhaa?r|udaar|baqaya|baqi|dues|outstanding|lena|dena|leny|deny)\b/) && isQuestion && intent.total_amount === null && intent.quantity === null) {
    intent.intent = "query_dues";
  } else if (
    (has(s, /\b(stock|bacha|bachi|bachay|bache|pada|padi|pari|maujood|available|left)\b/) && isQuestion && !has(s, SALE) && intent.total_amount === null) ||
    (has(s, /\bhow\s+much\b/) && product !== null && !has(s, SALE))
  ) {
    intent.intent = "check_stock";
  } else if (
    isQuestion &&
    has(s, /\b(sale|sales|bikri|report|hisaab|hisab|munafa|faida|profit|kamai|kharcha|expenses?|galla|cash|khareedari|purchases?|business|karobar)\b/) &&
    intent.total_amount === null && intent.quantity === null
  ) {
    intent.intent = "query_report";
  } else if (has(s, /\bstock\b/) && has(s, /\b(kar\s+do|set|update|theek|karo|daal\w*|add|barha\w*)\b/) && product) {
    intent.intent = "update_stock";
    intent.stock_mode = has(s, /\b(add|daal\w*|barha\w*|mein\s+\d|aur)\b/) ? "add" : "set";
  } else if (has(s, /\b(naya|nayi|new|add|shamil|darj|register)\b/) && !has(s, SALE) && !has(s, PURCHASE) && (product || has(s, /\b(product|item|cheez|maal)\b/))) {
    intent.intent = "add_product";
  } else if (has(s, SALE) || (product && party && has(s, /\bko\b/) && has(s, GIVE))) {
    intent.intent = "record_sale";
  } else if (has(s, PURCHASE)) {
    intent.intent = "record_purchase";
  } else if (party && !product && has(s, /\b(ne|se)\b/) && has(s, RECEIVE) && !has(s, /\bko\b/)) {
    intent.intent = "receive_payment";
  } else if (party && !product && has(s, /\bko\b/) && has(s, GIVE)) {
    intent.intent = "make_payment";
  } else if (has(s, EXPENSE)) {
    intent.intent = "record_expense";
  } else if (has(s, /\b(salam|assalam\w*|aoa|hello|hi|hey|madad|help|menu|kya\s+kar\s+sakt\w*)\b/)) {
    intent.intent = "greeting_help";
  }

  // A bare number with no unit/currency: for sales/purchases it is the quantity
  // ("10 anday becho"), for money intents it is the amount.
  if (leftover.length > 0) {
    const n = leftover[0];
    if (["record_sale", "record_purchase", "update_stock", "add_product"].includes(intent.intent) && intent.quantity === null) {
      intent.quantity = n;
    } else if (["record_expense", "receive_payment", "make_payment"].includes(intent.intent) && intent.total_amount === null) {
      intent.total_amount = n;
    } else if (intent.intent === "unknown") {
      // Probably an answer to a clarification question, e.g. "180" or "10".
      intent.total_amount = n;
    }
  }

  // Money intents carry the amount in total_amount even if said as "500 ... ka"
  if (["receive_payment", "make_payment", "record_expense"].includes(intent.intent) && intent.total_amount === null && intent.unit_price !== null) {
    intent.total_amount = intent.unit_price;
    intent.unit_price = null;
  }

  if (product && intent.unit === null && intent.quantity !== null) {
    intent.unit = canonicalProduct(product).unit as Intent["unit"];
  }

  intent.party_name = party;
  if (["record_sale", "record_purchase"].includes(intent.intent)) {
    intent.payment_mode = credit ? "credit" : "cash";
  }

  if (intent.intent === "record_expense") intent.expense_category = expenseCategory(s);

  if (intent.intent === "query_report") {
    intent.report_period = has(s, /\b(kal|yesterday)\b/)
      ? "yesterday"
      : has(s, /\b(hafte|hafta|week)\b/)
        ? "this_week"
        : has(s, /\b(mahine|mahina|month)\b/)
          ? "this_month"
          : "today";
    intent.report_type = has(s, /\b(munafa|faida|profit|kamai)\b/)
      ? "profit"
      : has(s, /\b(kharcha|expenses?)\b/)
        ? "expenses"
        : has(s, /\b(khareedari|purchases?)\b/)
          ? "purchases"
          : has(s, /\b(galla|cash)\b/)
            ? "cash"
            : has(s, /\b(sale|sales|bikri)\b/) && !has(s, /\b(hisaab|hisab|report)\b/)
              ? "sales"
              : "summary";
  }

  intent.confidence = intent.intent === "unknown" ? 0.2 : 0.85;
  return intent;
}

function expenseCategory(s: string): string {
  if (/\b(bijli|electricity)\b/.test(s)) return "electricity";
  if (/\bgas\b/.test(s)) return "gas";
  if (/\b(kiraya|kiraaya|rent)\b/.test(s)) return "rent";
  if (/\b(tankhwah|tankha|salary|mazdoori)\b/.test(s)) return "salary";
  if (/\b(transport|rickshaw|gari|petrol)\b/.test(s)) return "transport";
  return "general";
}
