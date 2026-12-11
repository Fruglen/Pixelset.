// Pure helpers shared by both apps. No React Native imports, so they run in unit tests.

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

/** "$24.80", always two cents digits; negative amounts keep their sign. */
export function money(cents: number | null | undefined, currency = "USD"): string {
  const c = Math.round(Number(cents) || 0);
  const sign = c < 0 ? "-" : "";
  const abs = Math.abs(c);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  const frac = String(abs % 100).padStart(2, "0");
  const symbol = currency === "USD" || currency === "CAD" || currency === "AUD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : `${currency} `;
  return `${sign}${symbol}${whole}.${frac}`;
}

/** Parse "24.80", "$24.8", "24" into cents; null when it isn't an amount. */
export function parseMoney(input: string): number | null {
  const t = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
}

/** Proof-sheet frame number: 1 -> "001", 1234 -> "1234". */
export function frame(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(3, "0");
}

function toDate(d: Date | string | number): Date {
  return d instanceof Date ? d : new Date(d);
}

/** Mono eyebrow date, for example "FRI · DEC 11". */
export function dayStamp(d: Date | string | number): string {
  const x = toDate(d);
  return `${DAYS[x.getDay()]} · ${MONTHS[x.getMonth()]} ${x.getDate()}`;
}

/** "DEC 11, 2026" */
export function dateStamp(d: Date | string | number): string {
  const x = toDate(d);
  return `${MONTHS[x.getMonth()]} ${x.getDate()}, ${x.getFullYear()}`;
}

/** "10:00 AM" */
export function time(d: Date | string | number): string {
  const x = toDate(d);
  let h = x.getHours();
  const m = String(x.getMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

/** "3 days ago", "just now", "in 2 hours" */
export function ago(d: Date | string | number, now: Date = new Date()): string {
  const diff = toDate(d).getTime() - now.getTime();
  const past = diff < 0;
  const s = Math.abs(diff) / 1000;
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  let out: string;
  if (s < 60) return "just now";
  else if (s < 3600) out = unit(Math.round(s / 60), "minute");
  else if (s < 86400) out = unit(Math.round(s / 3600), "hour");
  else if (s < 86400 * 45) out = unit(Math.round(s / 86400), "day");
  else out = unit(Math.round(s / (86400 * 30)), "month");
  return past ? `${out} ago` : `in ${out}`;
}

/** Same calendar day in the device's time zone. */
export function sameDay(a: Date | string, b: Date | string): boolean {
  const x = toDate(a);
  const y = toDate(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/** Accepts a full gallery link or a bare slug and returns the slug. */
export function gallerySlug(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  const m = t.match(/\/g\/([A-Za-z0-9_-]+)/);
  const slug = m ? m[1] : t.replace(/^\/+|\/+$/g, "");
  return /^[A-Za-z0-9_-]{2,80}$/.test(slug) ? slug : null;
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? word : many}`;
}
