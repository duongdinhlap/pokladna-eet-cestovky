// End-to-end test v prohlížeči proti lokální testovací bráně (scripts/local/start.sh) a EET Playground.
// Použití: node scripts/local/e2e.cjs [výstupní složka pro screenshoty a PDF]
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { PDFDocument } = require(require.resolve("pdf-lib", { paths: [process.cwd()] }));

const BASE = process.env.APP_URL || "http://127.0.0.1:54321/app/";
const OUT = process.argv[2] || "e2e-out";
fs.mkdirSync(OUT, { recursive: true });
const PSQL = process.env.PSQL || "psql -h 127.0.0.1 -p 54322 -U postgres -d pokladna";
const q = (s) => execSync(`${PSQL} -tAc ${JSON.stringify(s)}`, { encoding: "utf8" }).trim();
let failures = 0;
const check = (ok, msg) => { console.log((ok ? "OK   " : "FAIL ") + msg); if (!ok) failures++; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); failures++; });

  // ---------- přihlášení ----------
  await page.goto(BASE);
  await page.getByLabel("E-mail").fill("staff@test.local");
  await page.getByLabel("Heslo").fill("špatné");
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await page.getByText("Nesprávný e-mail nebo heslo.").waitFor();
  check(true, "špatné heslo odmítnuto");
  await page.getByLabel("Heslo").fill("staff-heslo-123");
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await page.getByRole("heading", { name: "Rychlé služby" }).waitFor();
  check(true, "přihlášení staff");
  await page.screenshot({ path: path.join(OUT, "01-pokladna.png") });

  const issue = () => page.getByRole("button", { name: "Vystavit účtenku" });
  const waitReceipt = async () => { await page.waitForURL(/#\/uctenka\//); await page.getByText(/Zaevidováno|bude zaevidována|EET odmítlo|neodesílá/).first().waitFor({ timeout: 20000 }); };
  const waitPok = async () => page.getByText(/Zaevidováno v TESTOVACÍM/).waitFor({ timeout: 20000 });

  // ---------- 1) plná platba hotově, kontrola přijaté částky, dvojklik ----------
  await page.getByRole("button", { name: /Zájezd/ }).click();
  await page.getByLabel("Cena (Kč)").last().fill("12990");
  await page.getByLabel("Jméno zákazníka").fill("Nguyễn Văn An");
  await page.getByLabel("Datum odjezdu").fill("2027-02-10");
  await page.getByLabel("Počet osob").fill("2");
  await page.getByLabel("Přijato od zákazníka (Kč)").fill("10000");
  await issue().click();
  await page.getByText(/Chybí/).first().waitFor();
  check((await page.url()).includes("pokladna"), "nedostatečná hotovost zablokována");
  await page.getByLabel("Přijato od zákazníka (Kč)").fill("13000");
  const before = Number(q("select count(*) from sales"));
  await issue().dblclick();
  await waitReceipt(); await waitPok();
  check(Number(q("select count(*) from sales")) === before + 1, "dvojklik vytvořil jen 1 doklad");
  const pok1 = await page.getByText(/^POK: /).first().textContent();
  check(/-ff$/.test(pok1.trim()), "plná platba: POK z Playground " + pok1.trim());
  check(await page.getByText("Vráceno:").count() > 0, "účtenka ukazuje vráceno");
  await page.screenshot({ path: path.join(OUT, "02-uctenka-plna.png"), fullPage: true });
  const firstUrl = page.url();

  // tisk / PDF 58, 80, A4
  for (const paper of ["58 mm", "80 mm", "A4"]) {
    await page.getByRole("button", { name: paper, exact: true }).click();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Stáhnout PDF" }).click()]);
    const f = path.join(OUT, "uctenka-" + paper.replace(" ", "") + ".pdf");
    await dl.saveAs(f);
    const pages = (await PDFDocument.load(fs.readFileSync(f))).getPageCount();
    check(pages === 1, `PDF ${paper}: ${pages} strana`);
  }
  // tisk přes iframe: tlačítko musí zavolat print synchronně
  const printed = await page.evaluate(() => {
    let called = false;
    const orig = document.body.append.bind(document.body);
    document.body.append = (...n) => { orig(...n); n.forEach((x) => { if (x.tagName === "IFRAME") x.contentWindow.print = () => { called = !!x.contentDocument.getElementById("r"); }; }); };
    [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Tisk").click();
    document.body.append = orig;
    return called;   // print() musí proběhnout synchronně v rámci kliknutí
  });
  check(printed, "tisk: iframe vytvořen a print() zavolán hned po kliknutí");
  // skutečný tiskový výstup prohlížeče (stejné HTML jako při tisku na termotiskárnu) → PDF
  for (const paper of ["58 mm", "80 mm"]) {
    await page.getByRole("button", { name: paper, exact: true }).click();
    const html = await page.evaluate(() => {
      const orig = document.body.append.bind(document.body); let out = "";
      document.body.append = (...n) => { orig(...n); n.forEach((x) => { if (x.tagName === "IFRAME") x.contentWindow.print = () => { out = x.contentDocument.documentElement.outerHTML; }; }); };
      [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Tisk").click();
      document.body.append = orig; return out;
    });
    const pp = await ctx.newPage();
    await pp.setContent(html);
    const f = path.join(OUT, "tisk-" + paper.replace(" ", "") + ".pdf");
    await pp.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
    await pp.close();
    const n = (await PDFDocument.load(fs.readFileSync(f))).getPageCount();
    check(n === 1, `tisk prohlížečem ${paper}: ${n} strana`);
  }

  // ---------- 2) záloha kartou ----------
  await page.goto(BASE + "#/pokladna");
  await page.getByRole("button", { name: "Záloha" }).click();
  await page.getByLabel(/Č. rezervace/).fill("LS-2027-015");
  await page.getByLabel("Jméno zákazníka").fill("Trần Thị Bình");
  await page.getByLabel("Celková cena zakázky (Kč)").fill("30000");
  await page.getByRole("button", { name: /Zájezd/ }).click();
  await page.getByLabel("Cena (Kč)").last().fill("10000");
  await page.getByRole("button", { name: "Kartou" }).click();
  await issue().click();
  await waitReceipt(); await waitPok();
  check(await page.getByText("PŘÍJMOVÝ DOKLAD – ZÁLOHA").count() > 0, "záloha: doklad ZÁLOHA + POK");
  await page.screenshot({ path: path.join(OUT, "03-zaloha.png"), fullPage: true });

  // ---------- 3) část převodem (neeviduje se) ----------
  await page.goto(BASE + "#/pokladna");
  await page.getByRole("button", { name: "Záloha" }).click();
  await page.getByLabel(/Č. rezervace/).fill("LS-2027-015");
  await page.getByText("Nalezené platby k rezervaci").waitFor();
  await page.getByRole("button", { name: /Zájezd/ }).click();
  await page.getByLabel("Cena (Kč)").last().fill("5000");
  await page.getByRole("button", { name: "Převodem" }).click();
  await issue().click();
  await waitReceipt();
  check(await page.getByText("Platba převodem / bránou – do EET se neodesílá").count() > 0, "převod: neodesílá se do EET");

  // ---------- 4) doplatek: dopočet zbytku ----------
  await page.goto(BASE + "#/pokladna");
  await page.getByLabel(/Č. rezervace/).fill("ls-2027-015");
  await page.getByText("Nalezené platby k rezervaci").waitFor();
  const info = await page.getByText(/Dříve uhrazeno/).textContent();
  check(/15 000,00 Kč/.test(info) && /Zbývá doplatit: 15 000,00 Kč/.test(info), "doplatek: dopočteno " + info.trim());
  await page.screenshot({ path: path.join(OUT, "04-doplatek-pokladna.png"), fullPage: true });
  await page.getByRole("button", { name: "Doplatit zbytek" }).click();
  await page.getByRole("button", { name: "Hotově" }).click();
  await issue().click();
  await waitReceipt(); await waitPok();
  const pre = await page.locator("pre").textContent();
  check(/DOPLATEK/.test(pre) && /Uhrazeno dříve:\s+15 000,00 Kč/.test(pre) && /Zbývá doplatit:\s+0,00 Kč/.test(pre), "doplatek: účtenka ukazuje dříve uhrazeno a zbývá 0");
  await page.screenshot({ path: path.join(OUT, "05-doplatek-uctenka.png"), fullPage: true });

  // ---------- 5) storno prvního dokladu ----------
  await page.goto(firstUrl.replace("?new=1", ""));
  await page.getByRole("button", { name: "Storno účtenky" }).click();
  await page.getByPlaceholder("Důvod storna (nepovinné)").fill("Zákazník zrušil zájezd");
  await page.getByRole("button", { name: "Storno účtenky" }).last().click();
  await page.waitForURL((u) => u.href !== firstUrl.replace("?new=1", "") && u.href.includes("new=1"));
  await page.getByText("STORNO – OPRAVNÝ DOKLAD").waitFor(); await waitPok();
  const pre2 = await page.locator("pre").textContent();
  check(/STORNO/.test(pre2) && /-12 990,00 Kč/.test(pre2), "storno: záporný doklad + POK");
  await page.screenshot({ path: path.join(OUT, "06-storno.png"), fullPage: true });

  // ---------- 6) výpadek EET → dodatečné odeslání ----------
  fs.writeFileSync("/tmp/eet-offline", "1");
  await page.goto(BASE + "#/pokladna");
  await page.getByRole("button", { name: /Pojištění/ }).click();
  await page.getByLabel("Cena (Kč)").last().fill("890");
  await page.getByRole("button", { name: "Kartou" }).click();
  await issue().click();
  await waitReceipt();
  await page.getByText("Tržba bude zaevidována dodatečně").first().waitFor();
  check(/bude zaevidována dodatečně/.test(await page.locator("pre").textContent()), "výpadek: účtenka 'Tržba bude zaevidována dodatečně'");
  await page.screenshot({ path: path.join(OUT, "07-vypadek.png"), fullPage: true });
  fs.unlinkSync("/tmp/eet-offline");
  await page.goto(BASE + "#/prehled");
  await page.getByText(/Neodeslané tržby: 1/).waitFor();
  await page.screenshot({ path: path.join(OUT, "08-prehled-cekajici.png"), fullPage: true });
  await page.getByRole("button", { name: "Odeslat čekající do EET" }).click();
  await page.getByText(/Neodeslané tržby/).waitFor({ state: "detached", timeout: 20000 });
  const late = q("select eet_status||' attempts='||eet_attempts from sales where total_amount=890");
  check(late === "ok attempts=2", "dodatečné odeslání: " + late + " (2. pokus = prvni_zaslani=false)");
  await page.screenshot({ path: path.join(OUT, "09-prehled.png"), fullPage: true });

  // CSV
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  const csvText = fs.readFileSync(await csv.path(), "utf8");
  check(csvText.startsWith("﻿Číslo dokladu;") && csvText.split("\r\n").length >= 7, "CSV: středníky, BOM, řádky " + (csvText.split("\r\n").length - 2));

  // ---------- 7) diagnostika ----------
  await page.goto(firstUrl.replace("?new=1", ""));
  await page.getByText("Diagnostika spojení s EET").click();
  await page.getByRole("button", { name: /Ověřit podpis/ }).click();
  await page.getByText(/Ověřovací zpráva/).waitFor({ timeout: 20000 });
  const diag = await page.locator("details").textContent();
  check(/Služba EETService odpovídá/.test(diag) && /\[0\]/.test(diag), "diagnostika: WSDL + ověřovací zpráva kód 0");
  await page.screenshot({ path: path.join(OUT, "10-diagnostika.png"), fullPage: true });

  // staff nesmí měnit nastavení
  await page.goto(BASE + "#/nastaveni");
  check(await page.getByText("Nastavení může měnit jen administrátor.").count() === 1, "staff: nastavení jen ke čtení");
  const hacked = await page.evaluate(async () => {
    const t = JSON.parse(localStorage.getItem("pokladna-cestovky-auth")).access_token;
    const r = await fetch("/rest/v1/settings?id=eq.1", { method: "PATCH", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify({ dic: "CZ12345678" }) });
    const r2 = await fetch("/rest/v1/sales?id=neq.00000000-0000-0000-0000-000000000000", { method: "PATCH", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify({ total_amount: 1 }) });
    return [await r.text(), await r2.text()];
  });
  check(hacked[0] === "[]" && hacked[1] === "[]", "RLS: staff nemůže přímo měnit nastavení ani doklady");

  // ---------- 8) admin ----------
  await page.getByRole("button", { name: "Odhlásit" }).click();
  await page.getByLabel("E-mail").fill("admin@test.local");
  await page.getByLabel("Heslo").fill("admin-heslo-123");
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await page.getByRole("heading", { name: "Rychlé služby" }).waitFor();
  await page.goto(BASE + "#/nastaveni");
  await page.getByRole("button", { name: "Provozovny" }).click();
  const unit = page.getByLabel("Evidenční jednotka EET");
  await unit.fill("1234567890");
  check(await page.getByText("Toto je IČP, ne evidenční jednotka!").count() === 1, "IČP v poli evidenční jednotky: varování");
  await page.getByRole("button", { name: "Uložit" }).click();
  await page.getByText(/Toto je IČP \(10 číslic\)/).waitFor();
  await unit.fill("256134");
  await page.screenshot({ path: path.join(OUT, "11-provozovny.png"), fullPage: true });
  await page.getByRole("button", { name: "Uživatelé" }).click();
  await page.getByText("staff@test.local").waitFor();
  await page.locator("form").getByLabel("E-mail").fill("nova@test.local");
  await page.locator("form").getByLabel("Heslo").fill("nove-heslo-123");
  await page.getByRole("button", { name: "Založit účet" }).click();
  await page.getByText("Účet založen").waitFor();
  check(q("select string_agg(role::text, ',') from user_roles r join auth.users u on u.id = r.user_id where u.email = 'nova@test.local'") === "staff", "admin založil účet se rolí staff");
  await page.screenshot({ path: path.join(OUT, "12-uzivatele.png"), fullPage: true });
  await page.getByRole("button", { name: "Služby" }).click();
  await page.screenshot({ path: path.join(OUT, "13-sluzby.png"), fullPage: true });

  // vietnamština
  await page.getByRole("button", { name: "VI" }).click();
  await page.goto(BASE + "#/pokladna");
  await page.getByRole("heading", { name: "Dịch vụ hay bán" }).waitFor();
  check(true, "přepnutí do vietnamštiny");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(OUT, "14-mobil-vi.png"), fullPage: true });

  console.log(q("select string_agg(receipt_number||' '||total_amount||' '||payment_method||' '||payment_kind||' '||eet_status, E'\\n' order by created_at) from sales"));
  await browser.close();
  console.log(failures ? `\n${failures} CHYB` : "\nVŠE OK");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
