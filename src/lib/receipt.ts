/* Text účtenky (vždy česky). Používá se pro tisk 58/80 mm, A4, PDF i e-mail.
   Údaje firmy a provozovny se berou ze snímku uloženého při prodeji (sale.snapshot),
   takže opakovaný tisk odpovídá stavu v okamžiku prodeje. */
import { money, pragueDateTime, czDate, r2 } from "./format";
import type { Sale, VatMode } from "./types";

export type Line = { text: string; bold?: boolean; big?: boolean; center?: boolean; rule?: boolean };
const BIG = 1.25; // zvětšený řádek (název) – zabírá víc místa

export const PAY_CZ: Record<Sale["payment_method"], string> = {
  hotove: "hotově", karta: "platební kartou", qr: "QR platba", prevod: "bankovním převodem", brana: "platební bránou (online)",
};
export const VAT_LABEL: Record<VatMode, string> = {
  p89: "zvl. režim § 89", "21": "DPH 21 %", "12": "DPH 12 %", "0": "DPH 0 %", none: "osvob./nepodléhá",
};

function wrapWords(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let w = word;
    while (w.length > width) { // příliš dlouhé slovo (e-mail, POK…)
      if (line) { out.push(line); line = ""; }
      out.push(w.slice(0, width)); w = w.slice(width);
    }
    const cand = line ? line + " " + w : w;
    if (cand.length > width) { out.push(line); line = w; } else line = cand;
  }
  if (line || !out.length) out.push(line);
  return out;
}
/** Zalomení s přednostním dělením na " | " a za čárkou, aby se netrhaly adresy („Praha / 4“). */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of String(text).split("\n")) {
    if (para.length <= width) { out.push(para); continue; }
    const groups = (sep: string, parts: string[], next: (p: string) => string[]) => {
      const res: string[] = [];
      let line = "";
      for (const part of parts) {
        if (part.length > width) { if (line) res.push(line); line = ""; res.push(...next(part)); continue; }
        const cand = line ? line + sep + part : part;
        if (cand.length > width) { res.push(line); line = part; } else line = cand;
      }
      if (line) res.push(line);
      return res;
    };
    const byComma = (t: string) => groups(" ", t.split(/(?<=,) /), (x) => wrapWords(x, width));
    out.push(...groups(" | ", para.split(" | "), byComma));
  }
  return out;
}

export function receiptTitle(s: Sale): string {
  if (s.storno_of) return "STORNO – OPRAVNÝ DOKLAD";
  if (s.payment_kind === "deposit") return "PŘÍJMOVÝ DOKLAD – ZÁLOHA";
  if (s.payment_kind === "final") return "PŘÍJMOVÝ DOKLAD – DOPLATEK";
  return "ÚČTENKA";
}

export function receiptLines(s: Sale, width: number, opts: { stornoRef?: string } = {}): Line[] {
  const sh = s.snapshot;
  const L: Line[] = [];
  const W = width;
  const push = (text: string, o: Partial<Line> = {}) => wrap(text, o.big ? Math.floor(W / BIG) : W).forEach((t) => L.push({ text: t, ...o }));
  const lr = (l: string, r: string, o: Partial<Line> = {}) => {
    if (l.length + r.length + 1 > W) { push(l, o); L.push({ text: " ".repeat(Math.max(0, W - r.length)) + r, ...o }); return; }
    L.push({ text: l + " ".repeat(W - l.length - r.length) + r, ...o });
  };
  const rule = () => L.push({ text: "-".repeat(W), rule: true });

  // 1–6: povinné pořadí hlavičky
  push(sh.brand_name || sh.company_name, { big: true, bold: true, center: true });
  if (sh.brand_name && sh.company_name) push(sh.company_name, { bold: true, center: true });
  push("Sídlo: " + sh.sidlo, { center: true });
  push(`IČO: ${sh.ico} | DIČ: ${sh.dic} | ${sh.vat_payer ? "Plátce DPH" : "Neplátce DPH"}`, { center: true });
  push("Provozovna: " + sh.branch.address, { center: true });
  push("Evidenční jednotka EET: " + (sh.branch.eet_unit || "—"), { center: true });
  rule();

  push(receiptTitle(s), { bold: true, center: true });
  if (s.storno_of) push("k dokladu č. " + (opts.stornoRef || "—"), { center: true });
  if (s.eet_env === "playground") push("TESTOVACÍ DOKLAD | bez právních účinků", { center: true, bold: true });
  lr("Číslo dokladu:", s.receipt_number);
  lr("Datum a čas:", pragueDateTime(s.created_at));
  lr("Pokladna:", sh.branch.pos_id);

  if (s.customer_name || s.booking_ref || s.travel_date || s.pax) {
    rule();
    if (s.customer_name) push("Zákazník: " + s.customer_name);
    if (s.booking_ref) push("Rezervace / smlouva: " + s.booking_ref);
    if (s.travel_date) push("Termín odjezdu: " + czDate(s.travel_date));
    if (s.pax) push("Počet osob: " + s.pax);
  }
  rule();

  const sign = s.storno_of ? -1 : 1;
  for (const it of s.items) {
    push(it.name, { bold: false });
    const left = `  ${it.qty} × ${money(it.price)}` + (sh.vat_payer ? `  ${VAT_LABEL[it.vat_mode] || ""}` : "");
    lr(left, money(sign * Math.abs(Number(it.line_total))));
  }
  rule();
  lr("CELKEM:", money(s.total_amount), { bold: true });

  if (sh.vat_payer) {
    // !! Formát údajů DPH ověřte s účetní (viz docs/DPH.md) !!
    const by: Partial<Record<VatMode, number>> = {};
    s.items.forEach((i) => { by[i.vat_mode] = (by[i.vat_mode] || 0) + sign * Math.abs(Number(i.line_total)); });
    for (const [mode, gross] of Object.entries(by) as [VatMode, number][]) {
      if (mode === "p89") push("Zvláštní režim – cestovní služba (§ 89 zákona o DPH). DPH se nevyčísluje.");
      else if (mode === "none") lr("Osvobozeno / nepodléhá DPH:", money(gross));
      else {
        const rate = Number(mode);
        const dph = r2((gross * rate) / (100 + rate));
        lr(`Základ ${rate} %:`, money(r2(gross - dph)));
        lr(`DPH ${rate} %:`, money(dph));
      }
    }
  }

  if (s.booking_ref && (s.payment_kind !== "full" || s.order_total)) {
    const before = Number(s.booking_paid_before || 0);
    const paidNow = r2(before + Number(s.total_amount));
    if (s.order_total) lr("Celková cena zakázky:", money(s.order_total));
    lr("Uhrazeno dříve:", money(before));
    lr("Uhrazeno celkem:", money(paidNow));
    if (s.order_total) lr("Zbývá doplatit:", money(Math.max(0, r2(Number(s.order_total) - paidNow))), { bold: true });
  }
  rule();
  lr("Platba:", PAY_CZ[s.payment_method]);
  if (s.cash_given != null) { lr("Přijato:", money(s.cash_given)); lr("Vráceno:", money(s.cash_change || 0)); }
  if (s.storno_reason) push("Důvod storna: " + s.storno_reason);
  rule();

  if (s.eet_status === "not_required") push("Platba bezhotovostním převodem / online – neeviduje se v EET.");
  else if (s.eet_status === "ok" && s.eet_pok) {
    push("Tržba evidována dle zák. č. 180/2026 Sb.");
    push("POK: " + s.eet_pok, { bold: true });
    if (s.eet_test) push("(testovací POK – bez právních účinků)");
  } else push("Tržba bude zaevidována dodatečně.", { bold: true });
  rule();

  if (sh.register_note) push(sh.register_note, { center: true });
  const contacts = [sh.email, sh.phone, sh.web].filter(Boolean).join(" | ");
  if (contacts) push(contacts, { center: true });
  if (sh.receipt_thanks) { L.push({ text: "" }); push(sh.receipt_thanks, { center: true }); }
  return L.map((l) => (l.center && !l.rule ? { ...l, text: center(l.text, l.big ? Math.floor(W / BIG) : W) } : l));
}

function center(t: string, W: number) {
  const s = t.trim();
  const pad = Math.max(0, Math.floor((W - s.length) / 2));
  return " ".repeat(pad) + s;
}

export const receiptPlainText = (s: Sale, width = 42, opts?: { stornoRef?: string }) =>
  receiptLines(s, width, opts).map((l) => l.text.replace(/\s+$/, "")).join("\n");

export const PAPER_CHARS = { "58": 32, "80": 42, a4: 64 } as const;
