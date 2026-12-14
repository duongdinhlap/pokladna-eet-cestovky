/* PDF účtenky (pdf-lib + písmo DejaVu Sans Mono kvůli české diakritice). */
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { receiptLines, PAPER_CHARS } from "./receipt";
import type { Paper, Sale } from "./types";

const MM = 72 / 25.4;
let fonts: Promise<[ArrayBuffer, ArrayBuffer]> | null = null;
const loadFonts = () => (fonts ??= Promise.all([
  fetch("./fonts/DejaVuSansMono.ttf").then((r) => r.arrayBuffer()),
  fetch("./fonts/DejaVuSansMono-Bold.ttf").then((r) => r.arrayBuffer()),
]));

export async function receiptPdf(s: Sale, paper: Paper, opts?: { stornoRef?: string }): Promise<Uint8Array> {
  const W = PAPER_CHARS[paper];
  const lines = receiptLines(s, W, opts);
  const [reg, bold] = await loadFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fR = await doc.embedFont(reg, { subset: true });
  const fB = await doc.embedFont(bold, { subset: true });
  doc.setTitle(s.receipt_number);
  doc.setAuthor(s.snapshot.company_name);

  // znaky, které písmo nemá (např. vietnamské „ễ“), nahradit nejbližším dostupným (ê → e)
  const has = new Set(fR.getCharacterSet());
  const safe = (t: string) => Array.from(t.normalize("NFC")).map((ch) => {
    if (has.has(ch.codePointAt(0)!)) return ch;
    const d = Array.from(ch.normalize("NFD"));
    for (let n = d.length - 1; n >= 1; n--) { const c = d.slice(0, n).join("").normalize("NFC"); if (c.length === 1 && has.has(c.codePointAt(0)!)) return c; }
    return has.has(d[0].codePointAt(0)!) ? d[0] : "?";
  }).join("");
  const isA4 = paper === "a4";
  const pageW = isA4 ? 210 * MM : Number(paper) * MM;
  const margin = isA4 ? 15 * MM : (paper === "58" ? 5 : 4) * MM;
  const usable = isA4 ? Math.min(pageW - 2 * margin, W * 0.6 * 3.6 * MM) : pageW - 2 * margin;
  const size = usable / (W * 0.602);                // DejaVu Sans Mono: šířka znaku 0,602 em
  const lh = size * 1.3;
  const height = lines.reduce((h, l) => h + (l.big ? lh * 1.25 : lh), 0);
  const pageH = isA4 ? 297 * MM : height + 3 * MM + 6 * MM;
  const left = isA4 ? (pageW - usable) / 2 : margin;
  let page = doc.addPage([pageW, pageH]);
  let y = pageH - (isA4 ? margin : 3 * MM);
  for (const l of lines) {
    const sz = l.big ? size * 1.25 : size;
    if (y - sz < (isA4 ? margin : 0)) { page = doc.addPage([pageW, pageH]); y = pageH - margin; }
    y -= l.big ? lh * 1.25 : lh;
    if (l.text) page.drawText(safe(l.text), { x: left, y: y + lh * 0.25, size: sz, font: l.bold || l.big ? fB : fR, color: rgb(0, 0, 0) });
  }
  return doc.save();
}

export async function downloadPdf(s: Sale, paper: Paper, opts?: { stornoRef?: string }) {
  const bytes = await receiptPdf(s, paper, opts);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = `uctenka-${s.receipt_number}-${paper}mm.pdf`.replace("-a4mm", "-A4");
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
