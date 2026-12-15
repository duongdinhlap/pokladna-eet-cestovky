// eet-send – JEDEN SOUBOR pro Supabase Dashboard (vygenerováno scripts/bundle-functions.mjs, needitovat ručně).
// Zdrojový kód: supabase/functions/. Tajné proměnné viz README.
// deno-lint-ignore-file no-explicit-any

// ===== _shared/eet.ts =====
/**
 * EET 2.0 klient (zákon č. 180/2026 Sb., rozhraní v4.1).
 * Sestaví datovou zprávu, podepíše ji (WS-Security, exc-c14n, SHA-256, RSA-SHA256)
 * a odešle ji (SOAP 1.1). Běží v Deno (Supabase Edge Functions) i v Node 22+.
 *
 * Převzato z pokladna-eet (index.html, modul EET) a přepsáno do TypeScriptu.
 * Klíč se nikdy neopouští server: .p12 se čte jen na serveru (node-forge).
 */
import forge from "npm:node-forge@1.4.4";

export const NS = {
  soap: "http://schemas.xmlsoap.org/soap/envelope/",
  wsse: "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd",
  wsu: "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd",
  ds: "http://www.w3.org/2000/09/xmldsig#",
  eet: "http://fs.gov.cz/eet/schema/v4",
};

export type EetEnv = "playground" | "production";

export const URLS: Record<EetEnv, string> = {
  playground: "https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4",
  production: "https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4",
};
export const SOAP_ACTION = "http://fs.gov.cz/eet/OdeslaniTrzby";
export const MAX_MESSAGE_BYTES = 12 * 1024;

export interface SaleData {
  eic_popl: string;
  id_jednotky: string | number;
  id_pokl: string;
  porad_cis: string;
  dat_trzby: string;
  celk_trzba: string;
  /** Jen pro platby v „omezené síti“ (nabití kreditu / voucher na nespecifikované zboží). NE pro zálohu na zájezd. */
  urceno_cerp_zuct?: string;
  /** Jen pro čerpání kreditu z prostředku v omezené síti. NE pro doplatek zájezdu. */
  cerp_zuct?: string;
}

export interface Message extends SaleData {
  uuid_zpravy: string;
  dat_odesl: string;
  prvni_zaslani: boolean;
  overeni?: boolean;
}

export interface Cert {
  key: CryptoKey;
  certB64: string;
  /** EIČ (DIČ) poplatníka z CN certifikátu */
  eic: string;
  notBefore: string;
  notAfter: string;
  issuer: string;
}

export interface EetResult {
  ok: boolean;
  pok?: string;
  test?: boolean;
  dat_prij?: string | null;
  kod?: number | "local" | "network" | null;
  text?: string | null;
  retry?: boolean;
  warnings: { kod: number; text: string }[];
  http?: number;
  gtid?: string | null;
  uuid?: string;
  sent?: Message;
  raw?: string;
}

const subtle = () => globalThis.crypto.subtle;
const utf8 = (s: string) => new TextEncoder().encode(s);
function b64(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)));
  return btoa(s);
}

/** Datum a čas v pražském čase s posunem, např. 2027-01-05T10:11:12+01:00 */
export function pragueISO(date: Date | string | number): string {
  const d = date instanceof Date ? date : new Date(date);
  const parts: Record<string, string> = {};
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Prague", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(d).forEach((p) => { parts[p.type] = p.value; });
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const off = Math.round((local - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  const sign = off >= 0 ? "+" : "-", a = Math.abs(off);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${sign}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;
}

/** Částka přesně na 2 desetinná místa; nikdy "-0.00" (XSD CastkaType). */
export function amount(v: number | string): string {
  const cents = Math.round(Number(v) * 100);
  if (!Number.isFinite(cents) || Math.abs(cents) >= 1e10) throw new Error("Částka mimo rozsah");
  if (cents === 0) return "0.00";
  return (cents < 0 ? "-" : "") + (Math.abs(cents) / 100).toFixed(2);
}

export function uuid4(): string {
  return globalThis.crypto.randomUUID();
}

const escA = (s: unknown) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")
  .replace(/\t/g, "&#x9;").replace(/\n/g, "&#xA;").replace(/\r/g, "&#xD;");
const attrs = (obj: Record<string, unknown>) => Object.keys(obj)
  .filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== "")
  .sort().map((k) => ` ${k}="${escA(obj[k])}"`).join("");

/** Kontroly podle XSD (EETXMLSchema.xsd v4.1). */
export function validate(f: Partial<Message>): string[] {
  const errs: string[] = [];
  if (!/^CZ[0-9]{8,10}$/.test(f.eic_popl || "")) errs.push("DIČ (eic_popl) musí mít tvar CZ + 8–10 číslic");
  const unit = String(f.id_jednotky ?? "");
  if (/^[0-9]{10}$/.test(unit)) errs.push("Označení evidenční jednotky má 10 číslic – to je IČP, ne evidenční jednotka EET (max. 9 číslic, přiděluje DIS+)");
  else if (!/^[1-9][0-9]{0,8}$/.test(unit)) errs.push("Označení evidenční jednotky musí být číslo 1–999999999");
  if (!/^[0-9a-zA-Z.,:;/#\-_ ]{1,20}$/.test(f.id_pokl || "")) errs.push("Označení pokladny: 1–20 znaků (bez diakritiky)");
  if (!/^[0-9a-zA-Z.,:;/#\-_ ]{1,25}$/.test(f.porad_cis || "")) errs.push("Pořadové číslo: 1–25 znaků");
  const castka = /^((0|-?[1-9]\d{0,7})\.\d\d|-0\.(0[1-9]|[1-9]\d))$/;
  for (const k of ["celk_trzba", "urceno_cerp_zuct", "cerp_zuct"] as const) {
    const v = f[k];
    if (v === undefined || v === null || v === "") { if (k === "celk_trzba") errs.push("Chybí celková částka"); continue; }
    if (!castka.test(v)) errs.push(`${k}: neplatný formát částky (${v})`);
  }
  const dt = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(Z|[+-]\d\d:\d\d)$/;
  if (!dt.test(f.dat_trzby || "")) errs.push("dat_trzby: neplatný formát");
  return errs;
}

/** soap:Body zapsané rovnou v kanonické podobě (Exclusive C14N), aby hash odpovídal serveru. */
export function buildBody(f: Message, bodyId: string): string {
  const hl = {
    uuid_zpravy: f.uuid_zpravy, dat_odesl: f.dat_odesl,
    prvni_zaslani: f.prvni_zaslani ? "true" : "false", overeni: f.overeni ? "true" : undefined,
  };
  const data = {
    eic_popl: f.eic_popl, id_jednotky: String(f.id_jednotky), id_pokl: f.id_pokl, porad_cis: f.porad_cis,
    dat_trzby: f.dat_trzby, celk_trzba: f.celk_trzba, urceno_cerp_zuct: f.urceno_cerp_zuct, cerp_zuct: f.cerp_zuct,
  };
  return `<soap:Body xmlns:soap="${NS.soap}" xmlns:wsu="${NS.wsu}" wsu:Id="${bodyId}">` +
    `<eet:Trzba xmlns:eet="${NS.eet}"><eet:Hlavicka${attrs(hl)}></eet:Hlavicka><eet:Data${attrs(data)}></eet:Data></eet:Trzba></soap:Body>`;
}

export function buildSignedInfo(bodyId: string, digestB64: string): string {
  return `<ds:SignedInfo xmlns:ds="${NS.ds}">` +
    `<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></ds:CanonicalizationMethod>` +
    `<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod>` +
    `<ds:Reference URI="#${bodyId}"><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></ds:Transform></ds:Transforms>` +
    `<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${digestB64}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
}

/** Načte .p12 (base64) a importuje klíč do WebCrypto jako neexportovatelný. */
export async function loadCertificate(p12Base64: string, password: string): Promise<Cert> {
  const der = forge.util.decode64(p12Base64.replace(/\s+/g, ""));
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), false, password);
  const oids = forge.pki.oids;
  const keyBags = ((p12.getBags({ bagType: oids.pkcs8ShroudedKeyBag })[oids.pkcs8ShroudedKeyBag] || []) as any[])
    .concat((p12.getBags({ bagType: oids.keyBag })[oids.keyBag] || []) as any[]);
  const certBags = (p12.getBags({ bagType: oids.certBag })[oids.certBag] || []) as any[];
  if (!keyBags.length || !certBags.length) throw new Error("Soubor .p12 neobsahuje klíč a certifikát");
  const key = keyBags[0].key;
  const cert = certBags.map((b) => b.cert).find((c) => c?.publicKey?.n && c.publicKey.n.equals(key.n)) || certBags[0].cert;
  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const pkcs8 = forge.asn1.toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key))).getBytes();
  const ab = new Uint8Array(pkcs8.length);
  for (let i = 0; i < pkcs8.length; i++) ab[i] = pkcs8.charCodeAt(i) & 255;
  const cryptoKey = await subtle().importKey("pkcs8", ab, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  return {
    key: cryptoKey,
    certB64: forge.util.encode64(certDer),
    eic: (cert.subject.getField("CN") || {}).value || "",
    notBefore: cert.validity.notBefore.toISOString(),
    notAfter: cert.validity.notAfter.toISOString(),
    issuer: (cert.issuer.getField("CN") || {}).value || "",
  };
}

export async function buildEnvelope(f: Message, cert: Pick<Cert, "key" | "certB64">): Promise<string> {
  const bodyId = "Body-" + uuid4().slice(0, 8), tokId = "X509-" + uuid4().slice(0, 8);
  const body = buildBody(f, bodyId);
  const digest = b64(await subtle().digest("SHA-256", utf8(body)));
  const signedInfo = buildSignedInfo(bodyId, digest);
  const sig = b64(await subtle().sign({ name: "RSASSA-PKCS1-v1_5" }, cert.key, utf8(signedInfo)));
  const header = `<soap:Header><wsse:Security xmlns:wsse="${NS.wsse}" xmlns:wsu="${NS.wsu}">` +
    `<wsse:BinarySecurityToken EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary" ValueType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3" wsu:Id="${tokId}">${cert.certB64}</wsse:BinarySecurityToken>` +
    `<ds:Signature xmlns:ds="${NS.ds}">${signedInfo}<ds:SignatureValue>${sig}</ds:SignatureValue>` +
    `<ds:KeyInfo><wsse:SecurityTokenReference><wsse:Reference URI="#${tokId}" ValueType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3"></wsse:Reference></wsse:SecurityTokenReference></ds:KeyInfo>` +
    `</ds:Signature></wsse:Security></soap:Header>`;
  return `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="${NS.soap}">${header}${body}</soap:Envelope>`;
}

export function parseResponse(xml: string): EetResult {
  const attr = (el: string, name: string) => {
    const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${el}\\b[^>]*\\s${name}="([^"]*)"`));
    return m ? m[1] : null;
  };
  const text = (el: string) => {
    const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${el}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${el}>`));
    return m ? m[1].trim() : null;
  };
  const warnings: { kod: number; text: string }[] = [];
  xml.replace(/<(?:[\w-]+:)?Varovani\b[^>]*kod_varov="(\d+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Varovani>/g, (_m, k, t) => {
    warnings.push({ kod: +k, text: String(t).trim() }); return "";
  });
  const pok = attr("Potvrzeni", "pok");
  if (pok) return { ok: true, pok, test: attr("Potvrzeni", "test") === "true", dat_prij: attr("Hlavicka", "dat_prij"), warnings };
  const kod = attr("Chyba", "kod");
  if (kod !== null) return { ok: false, kod: +kod, text: text("Chyba"), test: attr("Chyba", "test") === "true", warnings, retry: +kod < 0 };
  return { ok: false, kod: null, text: text("faultstring") || "Neznámá odpověď serveru", warnings, retry: true };
}

export interface SendOptions {
  env: EetEnv;
  cert: Pick<Cert, "key" | "certB64">;
  sale: SaleData;
  /** false při opakovaném odeslání (prvni_zaslani=false) */
  first: boolean;
  /** true = ověřovací režim (nic se neeviduje) */
  verify?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function send(o: SendOptions): Promise<EetResult> {
  const f: Message = {
    ...o.sale,
    uuid_zpravy: uuid4(), dat_odesl: pragueISO(new Date()), prvni_zaslani: o.first, overeni: !!o.verify,
  };
  const errs = validate(f);
  if (errs.length) return { ok: false, kod: "local", text: errs.join("; "), retry: false, warnings: [] };
  const xml = await buildEnvelope(f, o.cert);
  if (utf8(xml).length > MAX_MESSAGE_BYTES) return { ok: false, kod: "local", text: "Zpráva je větší než 12 kB", retry: false, warnings: [] };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 10000);
  let res: Response, body: string;
  try {
    res = await (o.fetchImpl || fetch)(URLS[o.env], {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: SOAP_ACTION },
      body: xml, signal: ctl.signal,
    });
    body = await res.text();
  } catch (e: any) {
    return {
      ok: false, kod: "network", retry: true, warnings: [], uuid: f.uuid_zpravy, sent: f,
      text: e?.name === "AbortError" ? "Překročena doba odezvy" : "Síťová chyba: " + (e?.message || e),
    };
  } finally { clearTimeout(timer); }
  const r = parseResponse(body);
  r.http = res.status;
  r.gtid = res.headers.get("X-Global-Transaction-Id");
  r.uuid = f.uuid_zpravy;
  r.sent = f;
  r.raw = body.length < 4000 ? body : body.slice(0, 4000);
  return r;
}

/** Diagnostika jen pro čtení: stáhne WSDL (nic se neodesílá ani neeviduje). */
export async function probeWsdl(env: EetEnv, timeoutMs = 8000, fetchImpl: typeof fetch = fetch) {
  const url = URLS[env] + "?wsdl";
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal });
    const txt = await res.text();
    return {
      ok: res.ok && /definitions/.test(txt) && /OdeslaniTrzby/.test(txt),
      http: res.status, ms: Date.now() - t0, url,
      service: (txt.match(/<(?:\w+:)?service\s+name="([^"]+)"/) || [])[1] || null,
    };
  } catch (e: any) {
    return { ok: false, http: null, ms: Date.now() - t0, url, error: e?.name === "AbortError" ? "timeout" : String(e?.message || e) };
  } finally { clearTimeout(timer); }
}

// ===== _shared/http.ts =====
// Společné pomocné funkce pro edge funkce (CORS, JSON odpovědi, ověření uživatele a role).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";

export type EnvGet = (k: string) => string | undefined;

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" } });
}

export function serviceClient(env: EnvGet): SupabaseClient {
  return createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Ověří JWT volajícího a vrátí jeho id a role. Bez role staff/admin vrátí null. */
export async function requireStaff(req: Request, db: SupabaseClient, needAdmin = false) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: roles } = await db.from("user_roles").select("role").eq("user_id", data.user.id);
  const list = (roles || []).map((r: any) => r.role as string);
  const ok = needAdmin ? list.includes("admin") : list.includes("admin") || list.includes("staff");
  return ok ? { id: data.user.id, email: data.user.email, roles: list } : null;
}

// ===== _shared/certs.ts =====
// Načtení pokladního certifikátu z tajných proměnných prostředí (nikdy se neposílá do prohlížeče).
//   Ostrý provoz:  EET_CERT_P12_BASE64, EET_CERT_PASSWORD
//   Playground:    EET_PG_CERT_P12_BASE64, EET_PG_CERT_PASSWORD

const cache = new Map<string, Promise<Cert>>();

export function certVars(env: EetEnv) {
  return env === "production"
    ? { p12: "EET_CERT_P12_BASE64", pass: "EET_CERT_PASSWORD" }
    : { p12: "EET_PG_CERT_P12_BASE64", pass: "EET_PG_CERT_PASSWORD" };
}

export function getCert(envGet: EnvGet, env: EetEnv): Promise<Cert> | null {
  const v = certVars(env);
  const p12 = envGet(v.p12), pass = envGet(v.pass);
  if (!p12 || pass === undefined) return null;
  const key = env + ":" + p12.length + ":" + p12.slice(-16);
  if (!cache.has(key)) {
    const p = loadCertificate(p12, pass);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key)!;
}

// ===== eet-send/handler.ts =====
// Odeslání jedné tržby do EET 2.0. Volá se z obrazovky účtenky (hned po vystavení a ručně tlačítkem).
// Žádné automatické opakování na serveru (bez cronu).

const LATE_MS = 48 * 3600 * 1000;

export function makeHandler(envGet: EnvGet, fetchImpl?: typeof fetch) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const db = serviceClient(envGet);
    const user = await requireStaff(req, db);
    if (!user) return json({ error: "Nepřihlášeno nebo chybí oprávnění." }, 401);

    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Neplatný požadavek." }, 400); }
    const saleId = String(body?.sale_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(saleId)) return json({ error: "Chybí sale_id." }, 400);

    const { data: current, error: e0 } = await db.from("sales").select("*").eq("id", saleId).maybeSingle();
    if (e0 || !current) return json({ error: "Doklad neexistuje." }, 404);
    if (current.eet_status === "ok") return json({ status: "ok", pok: current.eet_pok, test: current.eet_test, already: true });
    if (current.eet_status === "not_required") return json({ status: "not_required" });

    // Tržba se odesílá vždy do prostředí, ve kterém vznikla – nikdy test do ostrého provozu a naopak.
    const env = current.eet_env as EetEnv;
    const { data: settings } = await db.from("settings").select("eet_env").eq("id", 1).single();
    if (settings?.eet_env !== env) {
      return json({ status: current.eet_status, error: `Doklad patří do prostředí „${env}“, pokladna je nyní přepnutá na „${settings?.eet_env}“. Přepněte prostředí v nastavení.` }, 409);
    }

    const certP = getCert(envGet, env);
    if (!certP) {
      const v = certVars(env);
      const msg = `Certifikát pro ${env === "production" ? "ostrý provoz" : "testovací prostředí"} není nastaven (${v.p12}, ${v.pass}). Tržba bude zaevidována dodatečně.`;
      await db.rpc("eet_record", { sale_id: saleId, result: { error: msg, attempted: 0 } });
      return json({ status: current.eet_status, error: msg }, 200);
    }
    let cert;
    try { cert = await certP; } catch (e: any) {
      const msg = "Certifikát nelze načíst (špatné heslo nebo soubor): " + (e?.message || e);
      await db.rpc("eet_record", { sale_id: saleId, result: { error: msg, attempted: 0 } });
      return json({ status: current.eet_status, error: msg });
    }

    const { data: sale, error: e1 } = await db.rpc("eet_claim", { sale_id: saleId });
    if (e1) return json({ error: e1.message }, 500);
    if (!sale?.id) return json({ status: current.eet_status, busy: true, error: "Tržba se právě odesílá, zkuste to za chvíli." }, 409);

    const snap = sale.snapshot || {};
    const branch = snap.branch || {};
    let eic = String(snap.dic || "");
    const notes: string[] = [];
    if (env === "playground") {
      // Testovací certifikát má vlastní testovací DIČ (např. CZ00000019); playground jiné DIČ nepřijme.
      if (eic !== cert.eic) notes.push(`Testovací prostředí: odesláno s DIČ testovacího certifikátu ${cert.eic}.`);
      eic = cert.eic;
    } else if (eic !== cert.eic) {
      const msg = `DIČ firmy (${eic}) neodpovídá DIČ v certifikátu (${cert.eic}).`;
      const { data: rec } = await db.rpc("eet_record", { sale_id: saleId, result: { status: "error", error: msg, attempted: 0 } });
      return json({ status: rec?.eet_status || "error", error: msg });
    }
    if (!branch.eet_unit) {
      const msg = "Provozovna nemá vyplněné označení evidenční jednotky (z DIS+).";
      const { data: rec } = await db.rpc("eet_record", { sale_id: saleId, result: { status: "error", error: msg, attempted: 0 } });
      return json({ status: rec?.eet_status || "error", error: msg });
    }

    const r = await send({
      env, cert, first: (sale.eet_attempts || 0) === 0, fetchImpl, timeoutMs: 8000,
      sale: {
        eic_popl: eic, id_jednotky: branch.eet_unit, id_pokl: branch.pos_id || "POK1",
        porad_cis: sale.receipt_number, dat_trzby: pragueISO(sale.created_at), celk_trzba: amount(sale.total_amount),
      },
    });
    const late = Date.now() - new Date(sale.created_at).getTime() > LATE_MS;
    if (late) notes.push("Tržba odeslána později než 48 hodin od přijetí platby.");
    const attempted = r.kod === "local" ? 0 : 1;
    const result: Record<string, unknown> = {
      attempted, uuid: r.uuid, gtid: r.gtid,
      warnings: [...(r.warnings || []).map((w) => `${w.kod}: ${w.text}`), ...notes],
    };
    if (r.ok) Object.assign(result, { status: "ok", pok: r.pok, test: !!r.test, dat_prij: r.dat_prij, error: null });
    else if (r.retry) Object.assign(result, { status: "pending", error: r.text });
    else Object.assign(result, { status: "error", error: (typeof r.kod === "number" ? `[${r.kod}] ` : "") + r.text });
    const { data: rec, error: e2 } = await db.rpc("eet_record", { sale_id: saleId, result });
    if (e2) return json({ error: e2.message }, 500);
    return json({ status: rec.eet_status, pok: rec.eet_pok, test: rec.eet_test, error: rec.eet_last_error, warnings: rec.eet_warnings });
  };
}

Deno.serve(makeHandler((k) => Deno.env.get(k)));
