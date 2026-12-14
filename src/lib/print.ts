/* Tisk přes samostatný skrytý iframe. print() se volá synchronně hned po kliknutí,
   jinak některé prohlížeče vytisknou prázdnou stránku (poučení z pokladna-eet). */
import { receiptLines, PAPER_CHARS, type Line } from "./receipt";
import type { Paper, Sale } from "./types";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function linesHtml(lines: Line[]) {
  return lines.map((l) => {
    const e = esc(l.text);
    if (l.big) return `<span class="big">${e}</span>`;
    if (l.bold) return `<b>${e}</b>`;
    return e;
  }).join("\n");
}

export function receiptDocument(s: Sale, paper: Paper, opts?: { stornoRef?: string }): { html: string; widthMm: number } {
  const W = PAPER_CHARS[paper];
  const lines = receiptLines(s, W, opts);
  if (paper === "a4") {
    // A4: účtenka uprostřed stránky, čitelné písmo
    const fs = 3.6; // mm
    return {
      widthMm: 210,
      html: `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>${esc(s.receipt_number)}</title>
<style>@page{size:A4;margin:15mm}html,body{margin:0;background:#fff;color:#000}
#r{width:${(W * fs * 0.6 + 1).toFixed(1)}mm;margin:0 auto;font:${fs}mm/1.35 "DejaVu Sans Mono","Courier New",Courier,monospace;white-space:pre;}
.big{font-weight:700;font-size:1.25em}b{font-weight:700}</style></head><body><div id="r">${linesHtml(lines)}</div></body></html>`,
    };
  }
  const widthMm = paper === "58" ? 58 : 80;
  const pad = paper === "58" ? 5 : 4;  // tisknutelná šířka ≈ 48 / 72 mm
  const fs = (Math.floor(((widthMm - 2 * pad) / (W * 0.61)) * 100) / 100).toFixed(2); // znak monospace ≈ 0,6 em
  return {
    widthMm,
    html: `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>${esc(s.receipt_number)}</title>
<style id="pg">@page{size:${widthMm}mm 297mm;margin:0}</style>
<style>html,body{margin:0;padding:0;background:#fff;color:#000}
#r{width:${widthMm}mm;box-sizing:border-box;padding:3mm ${pad}mm 6mm;font:${fs}mm/1.3 "DejaVu Sans Mono","Courier New",Courier,monospace;white-space:pre;overflow:hidden}
.big{font-weight:700;font-size:1.25em}b{font-weight:700}</style></head><body><div id="r">${linesHtml(lines)}</div></body></html>`,
  };
}

export function printReceipt(s: Sale, paper: Paper, opts?: { stornoRef?: string }) {
  const { html, widthMm } = receiptDocument(s, paper, opts);
  document.getElementById("printFrame")?.remove();
  const f = document.createElement("iframe");
  f.id = "printFrame";
  f.setAttribute("aria-hidden", "true");
  f.tabIndex = -1;
  f.style.cssText = `position:fixed;right:0;bottom:0;width:${widthMm}mm;height:20px;border:0;opacity:0;pointer-events:none;z-index:-1`;
  document.body.append(f);
  const d = f.contentDocument!;
  d.open(); d.write(html); d.close();
  if (paper !== "a4") {
    // stránka přesně tak dlouhá jako účtenka → vždy 1 strana
    const hmm = Math.ceil((d.getElementById("r")!.getBoundingClientRect().height * 25.4) / 96) + 2;
    d.getElementById("pg")!.textContent = `@page{size:${widthMm}mm ${hmm}mm;margin:0}`;
  }
  f.contentWindow!.focus();
  f.contentWindow!.print();
}
