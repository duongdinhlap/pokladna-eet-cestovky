/* CSV pro účetnictví: středník, desetinná čárka, CRLF; UTF-8 s BOM nebo Windows-1250. */
import { pragueDateTime, num2 } from "./format";
import { PAY_CZ, receiptTitle } from "./receipt";
import type { Sale } from "./types";

const CP1250_HI = "€�‚�„…†‡�‰Š‹ŚŤŽŹ�‘’“”•–—�™š›śťžź ˇ˘Ł¤Ą¦§¨©Ş«¬­®Ż°±˛ł´µ¶·¸ąş»Ľ˝ľżŔÁÂĂÄĹĆÇČÉĘËĚÍÎĎĐŃŇÓÔŐÖ×ŘŮÚŰÜÝŢßŕáâăäĺćçčéęëěíîďđńňóôőö÷řůúűüýţ˙";
const CP_MAP = new Map<string, number>();
for (let i = 0; i < 128; i++) if (CP1250_HI[i] !== "�") CP_MAP.set(CP1250_HI[i], 128 + i);

export function encode1250(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    out[n++] = c < 128 ? c : CP_MAP.get(ch) ?? 0x3f; // neznámý znak → "?"
  }
  return out.subarray(0, n);
}

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const ST: Record<Sale["eet_status"], string> = { pending: "čeká na odeslání", ok: "zaevidováno", error: "chyba", not_required: "neeviduje se" };

export function buildCsv(rows: Sale[], refNo: (id: string | null) => string): string {
  const head = ["Číslo dokladu", "Datum a čas", "Typ", "Storno k dokladu", "Provozovna", "Pokladna", "Způsob platby", "Částka (Kč)",
    "Položky", "Zákazník", "Rezervace/smlouva", "Datum odjezdu", "Počet osob", "Celková cena zakázky", "Poznámka",
    "EET stav", "POK", "Evidenční jednotka", "Prostředí"];
  const lines = [head.map(cell).join(";")];
  for (const s of rows) {
    lines.push([
      s.receipt_number, pragueDateTime(s.created_at), receiptTitle(s), s.storno_of ? refNo(s.storno_of) : "",
      s.snapshot?.branch?.name, s.snapshot?.branch?.pos_id, PAY_CZ[s.payment_method], num2(s.total_amount),
      s.items.map((i) => `${i.qty}× ${i.name} ${num2(i.price)}`).join(", "),
      s.customer_name, s.booking_ref, s.travel_date, s.pax, s.order_total != null ? num2(s.order_total) : "", s.note,
      ST[s.eet_status], s.eet_pok, s.snapshot?.branch?.eet_unit, s.eet_env === "production" ? "ostrý" : "test",
    ].map(cell).join(";"));
  }
  return lines.join("\r\n") + "\r\n";
}

export function downloadCsv(text: string, name: string, enc: "utf8" | "cp1250") {
  const data: BlobPart = enc === "utf8" ? "﻿" + text : (encode1250(text) as BlobPart);
  const type = enc === "utf8" ? "text/csv;charset=utf-8" : "text/csv;charset=windows-1250";
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
