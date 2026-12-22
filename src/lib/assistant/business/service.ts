import { inTransaction, type DB } from "../db/database";
import type { Intent } from "../nlu/intent";
import { canonicalProduct } from "../nlu/lexicon";
import { businessDate, periodRange, qty, rs, toPaisa } from "./format";

export type Outcome =
  | { status: "done"; message: string; transactionId?: number }
  | { status: "clarify"; missing: string[]; question: string }
  | { status: "info"; message: string };

interface ProductRow {
  id: number; name: string; display_name: string; unit: string;
  stock_qty: number; sale_price: number | null; avg_cost: number | null;
}
interface PartyRow { id: number; name: string; display_name: string; kind: string; balance: number }
interface TxRow {
  id: number; kind: string; product_id: number | null; party_id: number | null;
  quantity: number | null; amount: number; payment_mode: string; category: string | null;
}

const LOW_STOCK = 5;

/**
 * All business rules live here. Input is an already-understood Intent; output is
 * either a confirmation, an answer, or a clarification request. Required fields
 * are checked here (not trusted from the NLU) so nothing incomplete is recorded.
 */
export class BusinessService {
  constructor(
    private db: DB,
    private timeZone = "Asia/Karachi",
    private now: () => Date = () => new Date(),
  ) {}

  private today() {
    return businessDate(this.now(), this.timeZone);
  }

  listProductNames(owner: string): string[] {
    return (this.db.prepare("SELECT name FROM products WHERE owner_phone = ? ORDER BY name").all(owner) as { name: string }[]).map((r) => r.name);
  }

  // ---------------------------------------------------------------- validation
  missingFields(owner: string, i: Intent): string[] {
    const m: string[] = [];
    const product = i.product ? this.findProduct(owner, i.product) : undefined;
    switch (i.intent) {
      case "record_sale":
      case "record_purchase":
        if (!i.product) m.push("product");
        if (i.quantity === null || i.quantity <= 0) m.push("quantity");
        if (i.unit_price === null && i.total_amount === null) {
          // A sale may reuse the product's last known selling price.
          const fallback = i.intent === "record_sale" ? product?.sale_price : null;
          if (!fallback) m.push("price");
        }
        if (i.payment_mode === "credit" && !i.party_name) m.push("party");
        break;
      case "record_expense":
        if (!i.total_amount || i.total_amount <= 0) m.push("amount");
        break;
      case "receive_payment":
      case "make_payment":
        if (!i.party_name) m.push("party");
        if (!i.total_amount || i.total_amount <= 0) m.push("amount");
        break;
      case "add_product":
        if (!i.product) m.push("product");
        break;
      case "update_stock":
        if (!i.product) m.push("product");
        if (i.quantity === null || i.quantity < 0) m.push("quantity");
        break;
    }
    return m;
  }

  clarificationQuestion(i: Intent, missing: string[]): string {
    const p = i.product ? canonicalProduct(i.product).display : "cheez";
    const u = unitWord(i.unit ?? (i.product ? canonicalProduct(i.product).unit : "kg"));
    const first = missing[0];
    const q: Record<string, string> = {
      product: i.intent === "record_purchase" ? "Kaunsi cheez khareedi? Item ka naam batayein." : "Kaunsi cheez? Item ka naam batayein.",
      quantity: `${cap(p)} kitni? Miqdaar batayein, masalan "10 ${u}".`,
      price: `${cap(p)} kis rate pe? Fi ${u} qeemat batayein, ya kul raqam.`,
      party: i.intent === "record_purchase" || i.intent === "make_payment"
        ? "Supplier ka naam kya hai?"
        : i.intent === "receive_payment"
          ? "Paise kis customer ne diye? Naam batayein."
          : "Udhaar kis ke naam likhun? Customer ka naam batayein.",
      amount: i.intent === "record_expense" ? "Is kharche ki raqam kitni thi?" : "Kitne rupay?",
    };
    return q[first] ?? "Thori aur tafseel batayein.";
  }

  // ------------------------------------------------------------------- execute
  execute(owner: string, i: Intent, rawText = ""): Outcome {
    const missing = this.missingFields(owner, i);
    if (missing.length) return { status: "clarify", missing, question: this.clarificationQuestion(i, missing) };

    switch (i.intent) {
      case "record_sale": return this.recordSale(owner, i, rawText);
      case "record_purchase": return this.recordPurchase(owner, i, rawText);
      case "record_expense": return this.recordExpense(owner, i, rawText);
      case "receive_payment": return this.payment(owner, i, rawText, "in");
      case "make_payment": return this.payment(owner, i, rawText, "out");
      case "add_product": return this.addProduct(owner, i, rawText);
      case "update_stock": return this.updateStock(owner, i, rawText);
      case "check_stock": return this.checkStock(owner, i);
      case "query_report": return this.report(owner, i);
      case "query_dues": return this.dues(owner, i);
      case "undo_last": return this.undoLast(owner);
      case "greeting_help": return { status: "info", message: HELP };
      default:
        return { status: "clarify", missing: ["intent"], question: "Maaf kijiye, baat samajh nahi aayi. Dobara bata dein — masalan: \"10 kilo cheeni 180 rupay kilo bechi\"." };
    }
  }

  // ----------------------------------------------------------------- products
  private findProduct(owner: string, key: string): ProductRow | undefined {
    return this.db.prepare("SELECT * FROM products WHERE owner_phone = ? AND name = ?").get(owner, key) as ProductRow | undefined;
  }

  private ensureProduct(owner: string, key: string, unit: string | null): ProductRow {
    const existing = this.findProduct(owner, key);
    if (existing) return existing;
    const c = canonicalProduct(key);
    this.db
      .prepare("INSERT INTO products (owner_phone, name, display_name, unit, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(owner, c.key, c.display, unit ?? c.unit, this.now().toISOString());
    return this.findProduct(owner, c.key)!;
  }

  /** Convert a spoken quantity into the product's stock unit (gram -> kg, dozen -> piece). */
  private toStockUnit(q: number, spoken: string | null, stockUnit: string): number {
    if (!spoken || spoken === stockUnit) return q;
    if (spoken === "gram" && stockUnit === "kg") return q / 1000;
    if (spoken === "kg" && stockUnit === "gram") return q * 1000;
    if (spoken === "dozen" && stockUnit === "piece") return q * 12;
    return q;
  }

  private ensureParty(owner: string, name: string, kind: "customer" | "supplier"): PartyRow {
    const key = name.trim().toLowerCase();
    const find = () =>
      this.db.prepare("SELECT * FROM parties WHERE owner_phone = ? AND name = ? AND kind = ?").get(owner, key, kind) as PartyRow | undefined;
    const p = find();
    if (p) return p;
    this.db.prepare("INSERT INTO parties (owner_phone, name, display_name, kind) VALUES (?, ?, ?, ?)").run(owner, key, name.trim(), kind);
    return find()!;
  }

  private insertTx(owner: string, t: {
    kind: string; product_id?: number | null; party_id?: number | null; quantity?: number | null;
    unit_price?: number | null; unit_cost?: number | null; amount: number; payment_mode?: string;
    category?: string | null; raw_text: string;
  }): number {
    const r = this.db
      .prepare(`INSERT INTO transactions (owner_phone, kind, product_id, party_id, quantity, unit_price, unit_cost,
                amount, payment_mode, category, raw_text, business_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(owner, t.kind, t.product_id ?? null, t.party_id ?? null, t.quantity ?? null, t.unit_price ?? null,
        t.unit_cost ?? null, t.amount, t.payment_mode ?? "cash", t.category ?? null, t.raw_text,
        this.today(), this.now().toISOString());
    return Number(r.lastInsertRowid);
  }

  /** Resolve unit price and total (paisa) from whatever the owner said. */
  private pricing(i: Intent, quantity: number, fallbackUnitPrice: number | null) {
    let unit: number;
    let total: number;
    if (i.unit_price !== null) {
      unit = toPaisa(i.unit_price);
      total = Math.round(unit * quantity);
    } else if (i.total_amount !== null) {
      total = toPaisa(i.total_amount);
      unit = Math.round(total / quantity);
    } else {
      unit = fallbackUnitPrice!;
      total = Math.round(unit * quantity);
    }
    return { unit, total, usedFallback: i.unit_price === null && i.total_amount === null };
  }

  private recordSale(owner: string, i: Intent, raw: string): Outcome {
    return inTransaction(this.db, () => {
      const p = this.ensureProduct(owner, i.product!, i.unit);
      const q = this.toStockUnit(i.quantity!, i.unit, p.unit);
      const price = this.pricing(i, q, p.sale_price);
      const credit = i.payment_mode === "credit";
      const party = credit ? this.ensureParty(owner, i.party_name!, "customer") : i.party_name ? this.ensureParty(owner, i.party_name, "customer") : null;

      const newStock = p.stock_qty - q;
      this.db.prepare("UPDATE products SET stock_qty = ?, sale_price = ? WHERE id = ?").run(newStock, price.unit, p.id);
      if (credit && party) this.db.prepare("UPDATE parties SET balance = balance + ? WHERE id = ?").run(price.total, party.id);

      const id = this.insertTx(owner, {
        kind: "sale", product_id: p.id, party_id: party?.id, quantity: q, unit_price: price.unit,
        unit_cost: p.avg_cost, amount: price.total, payment_mode: credit ? "credit" : "cash", raw_text: raw,
      });

      const lines = [
        `✅ Sale darj ho gayi: ${qty(q, p.unit)} ${p.display_name}, ${rs(price.unit)} fi ${unitWord(p.unit)} = kul ${rs(price.total)}.`,
      ];
      if (price.usedFallback) lines.push(`(Pichla rate ${rs(price.unit)} lagaya hai. Ghalat ho to "pichli entry cancel" bolein.)`);
      if (credit && party) {
        const bal = this.partyBalance(party.id);
        lines.push(`📒 ${party.display_name} ke khaate mein udhaar likh diya. Ab ${party.display_name} ka kul udhaar ${rs(bal)} hai.`);
      }
      if (newStock < 0) {
        lines.push(`⚠️ Record mein sirf ${qty(p.stock_qty, p.unit)} ${p.display_name} tha. Stock update kar dein.`);
      } else {
        lines.push(`📦 Baqi stock: ${qty(newStock, p.unit)}.`);
        if (newStock <= LOW_STOCK) lines.push(`⚠️ ${cap(p.display_name)} kam reh gayi hai.`);
      }
      return { status: "done", message: lines.join("\n"), transactionId: id };
    });
  }

  private recordPurchase(owner: string, i: Intent, raw: string): Outcome {
    return inTransaction(this.db, () => {
      const p = this.ensureProduct(owner, i.product!, i.unit);
      const q = this.toStockUnit(i.quantity!, i.unit, p.unit);
      const price = this.pricing(i, q, null);
      const credit = i.payment_mode === "credit";
      const party = i.party_name ? this.ensureParty(owner, i.party_name, "supplier") : null;

      // Weighted average cost keeps profit figures meaningful as prices change.
      const oldQty = Math.max(p.stock_qty, 0);
      const avg = p.avg_cost === null || oldQty === 0
        ? price.unit
        : Math.round((p.avg_cost * oldQty + price.unit * q) / (oldQty + q));
      const newStock = p.stock_qty + q;
      this.db.prepare("UPDATE products SET stock_qty = ?, avg_cost = ? WHERE id = ?").run(newStock, avg, p.id);
      if (credit && party) this.db.prepare("UPDATE parties SET balance = balance + ? WHERE id = ?").run(price.total, party.id);

      const id = this.insertTx(owner, {
        kind: "purchase", product_id: p.id, party_id: party?.id, quantity: q, unit_price: price.unit,
        amount: price.total, payment_mode: credit ? "credit" : "cash", raw_text: raw,
      });
      const lines = [
        `✅ Khareedari darj: ${qty(q, p.unit)} ${p.display_name}, ${rs(price.unit)} fi ${unitWord(p.unit)} = kul ${rs(price.total)}.`,
        `📦 Ab stock: ${qty(newStock, p.unit)}.`,
      ];
      if (credit && party) lines.push(`📒 ${party.display_name} (supplier) ko ab kul ${rs(this.partyBalance(party.id))} dene hain.`);
      return { status: "done", message: lines.join("\n"), transactionId: id };
    });
  }

  private recordExpense(owner: string, i: Intent, raw: string): Outcome {
    const amount = toPaisa(i.total_amount!);
    const category = i.expense_category ?? "general";
    const id = this.insertTx(owner, { kind: "expense", amount, category, raw_text: raw });
    const label: Record<string, string> = {
      electricity: "bijli ka bill", gas: "gas ka bill", rent: "kiraya", salary: "tankhwah", transport: "transport", general: "kharcha",
    };
    return { status: "done", message: `✅ Kharcha darj: ${label[category] ?? category} ${rs(amount)}.`, transactionId: id };
  }

  private partyBalance(id: number): number {
    return (this.db.prepare("SELECT balance FROM parties WHERE id = ?").get(id) as { balance: number }).balance;
  }

  private payment(owner: string, i: Intent, raw: string, dir: "in" | "out"): Outcome {
    return inTransaction(this.db, () => {
      const kind = dir === "in" ? "customer" : "supplier";
      const party = this.ensureParty(owner, i.party_name!, kind);
      const amount = toPaisa(i.total_amount!);
      this.db.prepare("UPDATE parties SET balance = balance - ? WHERE id = ?").run(amount, party.id);
      const id = this.insertTx(owner, { kind: dir === "in" ? "payment_in" : "payment_out", party_id: party.id, amount, raw_text: raw });
      const bal = this.partyBalance(party.id);
      const msg = dir === "in"
        ? `✅ ${party.display_name} se ${rs(amount)} wusool darj. ` +
          (bal > 0 ? `Ab ${party.display_name} ka baqaya udhaar ${rs(bal)} hai.` : bal < 0 ? `${party.display_name} ka ${rs(-bal)} advance jama hai.` : `${party.display_name} ka hisaab barabar ho gaya.`)
        : `✅ ${party.display_name} ko ${rs(amount)} adaigi darj. ` +
          (bal > 0 ? `Ab ${party.display_name} ko ${rs(bal)} aur dene hain.` : bal < 0 ? `${party.display_name} ke paas aapka ${rs(-bal)} advance hai.` : `${party.display_name} ka hisaab barabar ho gaya.`);
      return { status: "done", message: msg, transactionId: id };
    });
  }

  private addProduct(owner: string, i: Intent, raw: string): Outcome {
    const existing = this.findProduct(owner, i.product!);
    if (existing && i.quantity) {
      return this.updateStock(owner, { ...i, intent: "update_stock", stock_mode: "add" }, raw);
    }
    return inTransaction(this.db, () => {
      const p = this.ensureProduct(owner, i.product!, i.unit);
      if (i.unit_price !== null) this.db.prepare("UPDATE products SET sale_price = ? WHERE id = ?").run(toPaisa(i.unit_price), p.id);
      if (i.quantity) {
        this.db.prepare("UPDATE products SET stock_qty = ? WHERE id = ?").run(i.quantity, p.id);
        this.insertTx(owner, { kind: "stock_adjust", product_id: p.id, quantity: i.quantity, amount: 0, raw_text: raw });
      }
      const parts = [`✅ ${cap(p.display_name)} record mein ${existing ? "pehle se mojood hai" : "shamil kar di"}.`];
      if (i.quantity) parts.push(`Stock: ${qty(i.quantity, p.unit)}.`);
      if (i.unit_price !== null) parts.push(`Rate: ${rs(toPaisa(i.unit_price))} fi ${unitWord(p.unit)}.`);
      return { status: "done", message: parts.join(" ") };
    });
  }

  private updateStock(owner: string, i: Intent, raw: string): Outcome {
    return inTransaction(this.db, () => {
      const p = this.ensureProduct(owner, i.product!, i.unit);
      const q = this.toStockUnit(i.quantity!, i.unit, p.unit);
      const newStock = i.stock_mode === "add" ? p.stock_qty + q : q;
      const delta = newStock - p.stock_qty;
      this.db.prepare("UPDATE products SET stock_qty = ? WHERE id = ?").run(newStock, p.id);
      const id = this.insertTx(owner, { kind: "stock_adjust", product_id: p.id, quantity: delta, amount: 0, raw_text: raw });
      return { status: "done", message: `✅ ${cap(p.display_name)} ka stock ab ${qty(newStock, p.unit)} hai.`, transactionId: id };
    });
  }

  // ------------------------------------------------------------------- queries
  private checkStock(owner: string, i: Intent): Outcome {
    if (i.product) {
      const p = this.findProduct(owner, i.product);
      if (!p) return { status: "info", message: `${cap(canonicalProduct(i.product).display)} abhi record mein nahi hai.` };
      const warn = p.stock_qty <= LOW_STOCK ? " ⚠️ Stock kam hai." : "";
      return { status: "info", message: `📦 ${cap(p.display_name)}: ${qty(p.stock_qty, p.unit)} baqi hai.${warn}` };
    }
    const rows = this.db.prepare("SELECT * FROM products WHERE owner_phone = ? ORDER BY stock_qty ASC").all(owner) as unknown as ProductRow[];
    if (!rows.length) return { status: "info", message: "Abhi koi item record mein nahi hai." };
    const lines = rows.slice(0, 15).map((p) => `• ${cap(p.display_name)}: ${qty(p.stock_qty, p.unit)}${p.stock_qty <= LOW_STOCK ? " ⚠️" : ""}`);
    return { status: "info", message: `📦 Stock:\n${lines.join("\n")}` };
  }

  /** Aggregate numbers for a date range (exported for tests and the simulator). */
  totals(owner: string, from: string, to: string) {
    const rows = this.db
      .prepare(`SELECT kind, payment_mode, SUM(amount) AS amount, COUNT(*) AS n,
                       SUM(CASE WHEN kind = 'sale' AND unit_cost IS NOT NULL THEN quantity * unit_cost ELSE 0 END) AS cogs,
                       SUM(CASE WHEN kind = 'sale' AND unit_cost IS NULL THEN amount ELSE 0 END) AS uncosted
                FROM transactions
                WHERE owner_phone = ? AND voided = 0 AND business_date BETWEEN ? AND ?
                GROUP BY kind, payment_mode`)
      .all(owner, from, to) as { kind: string; payment_mode: string; amount: number; n: number; cogs: number; uncosted: number }[];
    const t = { sales: 0, salesCount: 0, creditSales: 0, purchases: 0, creditPurchases: 0, expenses: 0, paymentsIn: 0, paymentsOut: 0, cogs: 0, uncostedSales: 0 };
    for (const r of rows) {
      if (r.kind === "sale") {
        t.sales += r.amount; t.salesCount += r.n; t.cogs += Math.round(r.cogs); t.uncostedSales += r.uncosted;
        if (r.payment_mode === "credit") t.creditSales += r.amount;
      } else if (r.kind === "purchase") {
        t.purchases += r.amount;
        if (r.payment_mode === "credit") t.creditPurchases += r.amount;
      } else if (r.kind === "expense") t.expenses += r.amount;
      else if (r.kind === "payment_in") t.paymentsIn += r.amount;
      else if (r.kind === "payment_out") t.paymentsOut += r.amount;
    }
    const grossProfit = t.sales - t.uncostedSales - t.cogs;
    const netProfit = grossProfit - t.expenses;
    const cash = (t.sales - t.creditSales) + t.paymentsIn - (t.purchases - t.creditPurchases) - t.expenses - t.paymentsOut;
    return { ...t, grossProfit, netProfit, cash };
  }

  private report(owner: string, i: Intent): Outcome {
    const { from, to, label } = periodRange(i.report_period ?? "today", this.today());
    const t = this.totals(owner, from, to);
    const head = `📊 ${cap(label)} ka hisaab`;
    const profitLine = `Munafa (kharche nikal kar): ${rs(t.netProfit)}` +
      (t.uncostedSales ? ` (${rs(t.uncostedSales)} ki sale ki laagat maloom nahi, woh shamil nahi)` : "");
    switch (i.report_type) {
      case "sales":
        return { status: "info", message: `${head}: ${t.salesCount} sale, kul ${rs(t.sales)}${t.creditSales ? `, jis mein ${rs(t.creditSales)} udhaar` : ""}.` };
      case "purchases":
        return { status: "info", message: `${head}: khareedari ${rs(t.purchases)}.` };
      case "expenses":
        return { status: "info", message: `${head}: kharchay ${rs(t.expenses)}.` };
      case "profit":
        return { status: "info", message: `${head}:\nSale ${rs(t.sales)}, kharchay ${rs(t.expenses)}.\n${profitLine}.` };
      case "cash":
        return { status: "info", message: `${head}: galle mein ${rs(t.cash)} aane chahiye (naqad sale + wusooli − naqad khareedari − kharchay − adaigi).` };
      default:
        return {
          status: "info",
          message: [
            `${head}:`,
            `• Sale: ${rs(t.sales)} (${t.salesCount} entries${t.creditSales ? `, udhaar ${rs(t.creditSales)}` : ""})`,
            `• Khareedari: ${rs(t.purchases)}`,
            `• Kharchay: ${rs(t.expenses)}`,
            `• Wusooli: ${rs(t.paymentsIn)}, Adaigi: ${rs(t.paymentsOut)}`,
            `• ${profitLine}`,
            `• Galle mein naqad: ${rs(t.cash)}`,
          ].join("\n"),
        };
    }
  }

  private dues(owner: string, i: Intent): Outcome {
    if (i.party_name) {
      const rows = this.db.prepare("SELECT * FROM parties WHERE owner_phone = ? AND name = ?").all(owner, i.party_name.toLowerCase()) as unknown as PartyRow[];
      if (!rows.length) return { status: "info", message: `${i.party_name} ka koi hisaab record mein nahi hai.` };
      return {
        status: "info",
        message: rows.map((p) => p.kind === "customer"
          ? `${p.display_name} ne aapko ${rs(p.balance)} dene hain.`
          : `Aap ne ${p.display_name} (supplier) ko ${rs(p.balance)} dene hain.`).join("\n"),
      };
    }
    const rows = this.db.prepare("SELECT * FROM parties WHERE owner_phone = ? AND balance > 0 ORDER BY balance DESC").all(owner) as unknown as PartyRow[];
    const cust = rows.filter((r) => r.kind === "customer");
    const supp = rows.filter((r) => r.kind === "supplier");
    if (!rows.length) return { status: "info", message: "Kisi ka koi udhaar baqi nahi. 👍" };
    const lines: string[] = [];
    if (cust.length) {
      lines.push(`📒 Customers ne dene hain (kul ${rs(cust.reduce((a, b) => a + b.balance, 0))}):`);
      for (const c of cust.slice(0, 10)) lines.push(`• ${c.display_name}: ${rs(c.balance)}`);
    }
    if (supp.length) {
      lines.push(`🏭 Suppliers ko dene hain (kul ${rs(supp.reduce((a, b) => a + b.balance, 0))}):`);
      for (const s of supp.slice(0, 10)) lines.push(`• ${s.display_name}: ${rs(s.balance)}`);
    }
    return { status: "info", message: lines.join("\n") };
  }

  private undoLast(owner: string): Outcome {
    return inTransaction(this.db, () => {
      const t = this.db
        .prepare("SELECT * FROM transactions WHERE owner_phone = ? AND voided = 0 ORDER BY id DESC LIMIT 1")
        .get(owner) as TxRow | undefined;
      if (!t) return { status: "info", message: "Cancel karne ke liye koi entry nahi mili." } as Outcome;
      const stock = (delta: number) => this.db.prepare("UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?").run(delta, t.product_id);
      const bal = (delta: number) => this.db.prepare("UPDATE parties SET balance = balance + ? WHERE id = ?").run(delta, t.party_id);
      switch (t.kind) {
        case "sale": stock(t.quantity ?? 0); if (t.payment_mode === "credit" && t.party_id) bal(-t.amount); break;
        case "purchase": stock(-(t.quantity ?? 0)); if (t.payment_mode === "credit" && t.party_id) bal(-t.amount); break;
        case "payment_in": case "payment_out": bal(t.amount); break;
        case "stock_adjust": stock(-(t.quantity ?? 0)); break;
      }
      this.db.prepare("UPDATE transactions SET voided = 1 WHERE id = ?").run(t.id);
      const names: Record<string, string> = {
        sale: "sale", purchase: "khareedari", expense: "kharcha", payment_in: "wusooli", payment_out: "adaigi", stock_adjust: "stock tabdeeli",
      };
      return { status: "done", message: `↩️ Pichli entry (${names[t.kind]}${t.amount ? `, ${rs(t.amount)}` : ""}) cancel kar di gayi.` } as Outcome;
    });
  }
}

const HELP = [
  "Assalam-o-Alaikum! 👋 Main aapka dukaan ka hisaab rakhta hoon. Bas voice note bhejein, jaise:",
  "• \"Aaj 10 kilo cheeni 180 rupay kilo bechi\"",
  "• \"50 kilo aata 120 rupay kilo Bilal se udhaar khareeda\"",
  "• \"Ali ko 5 kilo chawal 300 rupay kilo udhaar diye\"",
  "• \"Ali ne 1000 rupay wapas diye\"",
  "• \"Bijli ka bill 4500 diya\"",
  "• \"Cheeni kitni bachi hai?\"  • \"Aaj ka hisaab batao\"  • \"Kis kis ka udhaar hai?\"",
  "• Ghalti ho jaye to: \"Pichli entry cancel karo\"",
].join("\n");

function unitWord(u: string) {
  return ({ kg: "kilo", gram: "gram", litre: "litre", piece: "adad", dozen: "darjan", packet: "packet", bag: "bori" } as Record<string, string>)[u] ?? u;
}
function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
