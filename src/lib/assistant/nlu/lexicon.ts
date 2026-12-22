/**
 * Small multilingual lexicon used by the offline rule parser and for product
 * name normalisation. The Claude parser does not depend on it, but its output is
 * normalised through `canonicalProduct` so both paths store the same keys.
 */

export interface ProductEntry {
  key: string; // canonical English key stored in the DB
  display: string; // name we speak back (Roman Urdu)
  unit: string; // default unit
  aliases: string[]; // Roman Urdu / English / Urdu script / Devanagari
}

export const PRODUCTS: ProductEntry[] = [
  { key: "sugar", display: "cheeni", unit: "kg", aliases: ["cheeni", "chini", "cheni", "shakar", "sugar", "چینی", "चीनी"] },
  { key: "flour", display: "aata", unit: "kg", aliases: ["aata", "atta", "ata", "flour", "آٹا", "आटा"] },
  { key: "rice", display: "chawal", unit: "kg", aliases: ["chawal", "chaawal", "chawel", "rice", "چاول", "चावल"] },
  { key: "ghee", display: "ghee", unit: "kg", aliases: ["ghee", "ghi", "گھی", "घी"] },
  { key: "cooking oil", display: "tel", unit: "litre", aliases: ["tel", "tail", "oil", "cooking oil", "تیل", "तेल"] },
  { key: "milk", display: "doodh", unit: "litre", aliases: ["doodh", "dudh", "milk", "دودھ", "दूध"] },
  { key: "lentils", display: "daal", unit: "kg", aliases: ["daal", "dal", "lentils", "دال", "दाल"] },
  { key: "tea", display: "chai patti", unit: "packet", aliases: ["chai patti", "patti", "chai", "chaye", "tea", "چائے", "पत्ती", "चाय"] },
  { key: "salt", display: "namak", unit: "packet", aliases: ["namak", "salt", "نمک", "नमक"] },
  { key: "eggs", display: "anday", unit: "dozen", aliases: ["anday", "ande", "anda", "eggs", "egg", "انڈے", "अंडे"] },
  { key: "soap", display: "sabun", unit: "piece", aliases: ["sabun", "saban", "soap", "صابن", "साबुन"] },
  { key: "biscuits", display: "biscuit", unit: "packet", aliases: ["biscuit", "biscuits", "biskut", "بسکٹ", "बिस्कुट"] },
  { key: "cold drink", display: "cold drink", unit: "piece", aliases: ["cold drink", "botal", "bottle", "drink", "کولڈ ڈرنک"] },
];

const aliasIndex = new Map<string, ProductEntry>();
for (const p of PRODUCTS) for (const a of p.aliases) aliasIndex.set(a.toLowerCase(), p);

export function canonicalProduct(name: string): { key: string; display: string; unit: string } {
  const lower = name.trim().toLowerCase();
  const hit = aliasIndex.get(lower) ?? PRODUCTS.find((p) => p.key === lower);
  if (hit) return { key: hit.key, display: hit.display, unit: hit.unit };
  return { key: lower, display: lower, unit: "piece" };
}

/** Longest-alias-first search of a product mention inside free text. */
export function findProductInText(text: string, extraNames: string[] = []): string | null {
  const candidates: [string, string][] = [];
  for (const p of PRODUCTS) for (const a of p.aliases) candidates.push([a.toLowerCase(), p.key]);
  for (const n of extraNames) candidates.push([n.toLowerCase(), n.toLowerCase()]);
  candidates.sort((a, b) => b[0].length - a[0].length);
  for (const [alias, key] of candidates) {
    const re = new RegExp(`(^|[^\\p{L}])${escapeRe(alias)}($|[^\\p{L}])`, "u");
    if (re.test(text)) return key;
  }
  return null;
}

export const UNIT_ALIASES: Record<string, string> = {
  kilo: "kg", kg: "kg", kgs: "kg", kilogram: "kg", kilograms: "kg",
  gram: "gram", grams: "gram", gm: "gram", gms: "gram",
  litre: "litre", liter: "litre", litres: "litre", liters: "litre", ltr: "litre", kilo_litre: "litre",
  piece: "piece", pieces: "piece", pcs: "piece", adad: "piece", dana: "piece", daane: "piece",
  dozen: "dozen", darjan: "dozen", darjen: "dozen", darjun: "dozen",
  packet: "packet", packets: "packet", pack: "packet", dabba: "packet", dabbe: "packet", dabay: "packet",
  bag: "bag", bags: "bag", bori: "bag", boriyan: "bag", borian: "bag",
};

/**
 * Word-level transliteration of common Urdu-script and Devanagari business words
 * into Roman Urdu so the rule parser can handle typed (or transcribed) scripts.
 */
export const SCRIPT_WORDS: Record<string, string> = {
  // Urdu script
  "بیچی": "bechi", "بیچا": "becha", "بیچے": "bechay", "فروخت": "farokht",
  "خریدی": "khareedi", "خریدا": "khareeda", "خریدے": "khareeday",
  "کلو": "kilo", "کلوگرام": "kilo", "لیٹر": "litre", "درجن": "darjan", "بوری": "bori",
  "روپے": "rupay", "روپیہ": "rupay", "روپئے": "rupay",
  "حساب": "hisaab", "ادھار": "udhaar", "آج": "aaj", "کل": "kal",
  "کتنی": "kitni", "کتنا": "kitna", "کتنے": "kitne", "اسٹاک": "stock", "سٹاک": "stock",
  "بچی": "bachi", "بچا": "bacha", "بچے": "bachay",
  "نے": "ne", "کو": "ko", "سے": "se", "کا": "ka", "کی": "ki", "کے": "ke", "ہے": "hai", "ہیں": "hain",
  "دیے": "diye", "دیئے": "diye", "خرچہ": "kharcha", "خرچ": "kharcha", "بل": "bill",
  "سیل": "sale", "رپورٹ": "report", "منافع": "munafa", "اور": "aur",
  // Devanagari (Hindi)
  "बेची": "bechi", "बेचा": "becha", "बेचे": "bechay", "खरीदी": "khareedi", "खरीदा": "khareeda",
  "किलो": "kilo", "लीटर": "litre", "दर्जन": "darjan", "रुपये": "rupay", "रुपए": "rupay", "रुपया": "rupay",
  "हिसाब": "hisaab", "उधार": "udhaar", "आज": "aaj", "कितनी": "kitni", "कितना": "kitna", "कितने": "kitne",
  "स्टॉक": "stock", "बची": "bachi", "बचा": "bacha", "ने": "ne", "को": "ko", "से": "se",
  "का": "ka", "की": "ki", "के": "ke", "है": "hai", "दिए": "diye", "खर्चा": "kharcha", "बिल": "bill",
};

/** Roman Urdu / Hindi number words -> values. */
export const NUMBER_WORDS: Record<string, number> = {
  aadha: 0.5, adha: 0.5, derh: 1.5, dedh: 1.5, dhai: 2.5, dhaai: 2.5,
  ek: 1, aik: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chay: 6, chhe: 6, che: 6, six: 6, saat: 7, sat: 7, seven: 7,
  aath: 8, ath: 8, eight: 8, nau: 9, no: 9, nine: 9, das: 10, dus: 10, ten: 10,
  gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17,
  atharah: 18, unnees: 19, bees: 20, pachees: 25, tees: 30, chalees: 40, pachas: 50,
  pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
};
export const MULTIPLIERS: Record<string, number> = {
  sau: 100, so: 100, hundred: 100, hazar: 1000, hazaar: 1000, thousand: 1000, lakh: 100000, lac: 100000,
};

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
