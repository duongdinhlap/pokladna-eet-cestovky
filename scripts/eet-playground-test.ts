// Test proti EET Playground s veřejným testovacím certifikátem.
// Použití: EET_TEST_P12=cesta/CA_EET-Playground-CZ00000019.p12 EET_TEST_PASSWORD=... npm run test:eet
import { readFileSync } from "node:fs";
import { loadCertificate, send, amount, pragueISO, probeWsdl } from "../supabase/functions/_shared/eet.ts";

const p12 = readFileSync(process.env.EET_TEST_P12!).toString("base64");
const cert = await loadCertificate(p12, process.env.EET_TEST_PASSWORD!);
console.log("Certifikát:", cert.eic, "platí do", cert.notAfter, "vydal", cert.issuer);
console.log("WSDL:", await probeWsdl("playground"));
const unit = process.env.EET_TEST_UNIT || "256134";
const base = { eic_popl: cert.eic, id_jednotky: unit, id_pokl: "LSHOP1", dat_trzby: pragueISO(new Date()) };
const cases: [string, any, boolean, boolean][] = [
  ["overeni (kontrola)", { porad_cis: "TEST-2026-000001", celk_trzba: amount(100) }, true, true],
  ["prodej (plná platba)", { porad_cis: "TEST-2026-000002", celk_trzba: amount(12990) }, true, false],
  ["záloha", { porad_cis: "TEST-2026-000003", celk_trzba: amount(5000) }, true, false],
  ["doplatek", { porad_cis: "TEST-2026-000004", celk_trzba: amount(7990) }, true, false],
  ["storno", { porad_cis: "TEST-2026-000005", celk_trzba: amount(-12990) }, true, false],
  ["opakované zaslání", { porad_cis: "TEST-2026-000006", celk_trzba: amount(250.5) }, false, false],
  ["IČP místo jednotky (má selhat lokálně)", { porad_cis: "TEST-2026-000007", celk_trzba: amount(1), id_jednotky: "1234567890" }, true, false],
];
let fail = 0;
for (const [name, s, first, verify] of cases) {
  const r = await send({ env: "playground", cert, sale: { ...base, ...s }, first, verify });
  const expectLocal = name.includes("IČP");
  const good = expectLocal ? r.kod === "local" : (verify ? (r.ok || r.kod === 0) : r.ok);
  if (!good) fail++;
  console.log(good ? "OK  " : "FAIL", name.padEnd(40), r.ok ? "POK " + r.pok + (r.test ? " (test)" : "") : `[${r.kod}] ${r.text}`, r.warnings.length ? JSON.stringify(r.warnings) : "");
}
process.exit(fail ? 1 : 0);
