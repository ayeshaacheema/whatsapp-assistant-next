/** Money is stored as paisa (integer). */
export const toPaisa = (rupees: number) => Math.round(rupees * 100);
export const rs = (paisa: number) => {
  const r = paisa / 100;
  const text = Number.isInteger(r)
    ? r.toLocaleString("en-US")
    : r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Rs ${text}`;
};

export const qty = (n: number, unit: string) => {
  const v = Math.round(n * 1000) / 1000;
  const label: Record<string, string> = {
    kg: "kg", gram: "gram", litre: "litre", piece: v === 1 ? "piece" : "pieces",
    dozen: "darjan", packet: v === 1 ? "packet" : "packets", bag: v === 1 ? "bori" : "boriyan",
  };
  return `${v} ${label[unit] ?? unit}`;
};

/** YYYY-MM-DD of `now` in the shop's time zone. */
export function businessDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function periodRange(period: string, today: string): { from: string; to: string; label: string } {
  switch (period) {
    case "yesterday": {
      const y = shift(today, -1);
      return { from: y, to: y, label: "kal" };
    }
    case "this_week": {
      const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
      return { from: shift(today, -dow), to: today, label: "is hafte" };
    }
    case "this_month":
      return { from: `${today.slice(0, 8)}01`, to: today, label: "is mahine" };
    default:
      return { from: today, to: today, label: "aaj" };
  }
}
