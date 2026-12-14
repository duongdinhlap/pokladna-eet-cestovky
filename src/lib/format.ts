const nf = new Intl.NumberFormat("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 12 990,00 Kč (obyčejné mezery, aby šířka seděla na účtence) */
export const money = (v: number | string | null | undefined) =>
  nf.format(Math.round(Number(v || 0) * 100) / 100).replace(/[  ]/g, " ") + " Kč";
export const num2 = (v: number | string) => nf.format(Number(v)).replace(/[  ]/g, " ");
export const r2 = (v: number) => Math.round(v * 100) / 100;

const TZ = "Europe/Prague";
export const pragueDateTime = (iso: string) =>
  new Intl.DateTimeFormat("cs-CZ", { timeZone: TZ, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .format(new Date(iso)).replace(/[  ]/g, " ");
export const pragueDate = (iso: string) =>
  new Intl.DateTimeFormat("cs-CZ", { timeZone: TZ, day: "numeric", month: "numeric", year: "numeric" }).format(new Date(iso)).replace(/[  ]/g, " ");
/** YYYY-MM-DD v pražském čase */
export const pragueDay = (d: Date | string) => {
  const p: Record<string, string> = {};
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(d)).forEach((x) => (p[x.type] = x.value));
  return `${p.year}-${p.month}-${p.day}`;
};
/** Začátek dne (YYYY-MM-DD) v Praze jako ISO UTC – pro filtry */
export function pragueDayStartISO(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  // posun Prahy v daný den
  const p: Record<string, string> = {};
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(guess)).forEach((x) => (p[x.type] = x.value));
  const asLocal = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess - (asLocal - guess)).toISOString();
}
export const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};
export const czDate = (ymd: string | null | undefined) => {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d}. ${m}. ${y}`;
};
