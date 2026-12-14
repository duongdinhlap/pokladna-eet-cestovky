// Lokální testovací brána bez Dockeru: napodobí API Supabase (auth, rest, functions)
// nad skutečným PostgreSQL + PostgREST. Edge funkce běží v Node se stejným kódem jako v Supabase.
// Spuštění: viz scripts/local/README.md
import http from "node:http";
import crypto from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { execFileSync } from "node:child_process";

const PORT = Number(process.env.GW_PORT || 54321);
const PGRST = process.env.PGRST_URL || "http://127.0.0.1:54330";
const SECRET = process.env.JWT_SECRET!;
const PSQL = (process.env.PSQL || "psql -h /var/lib/postgresql/pktest -p 54322 -U postgres -d pokladna").split(" ");
const DIST = process.env.DIST || join(process.cwd(), "dist");

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
export function sign(payload: object) {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify(payload));
  return `${h}.${p}.${b64u(crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest())}`;
}
function verify(tok: string): any {
  const [h, p, s] = tok.split(".");
  if (!s || b64u(crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest()) !== s) return null;
  const c = JSON.parse(Buffer.from(p, "base64url").toString());
  return c.exp && c.exp < Date.now() / 1000 ? null : c;
}
const sql = (q: string) => execFileSync(PSQL[0], [...PSQL.slice(1), "-tAc", q], { encoding: "utf8" }).trim();
const lit = (s: unknown) => "'" + String(s ?? "").replace(/'/g, "''") + "'";
const userRow = (where: string) => {
  const r = sql(`select row_to_json(u) from (select id, email, banned_until, last_sign_in_at, created_at from auth.users where ${where}) u`);
  return r ? JSON.parse(r) : null;
};
const userObj = (u: any) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, app_metadata: {}, user_metadata: {}, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at, banned_until: u.banned_until });
function session(u: any) {
  const now = Math.floor(Date.now() / 1000);
  const access_token = sign({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600 });
  return { access_token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: sign({ sub: u.id, typ: "refresh", iat: now }), user: userObj(u) };
}

const fnCache = new Map<string, (r: Request) => Promise<Response>>();
async function fnHandler(name: string) {
  if (!fnCache.has(name)) {
    const mod = await import(join(process.cwd(), "supabase/functions", name, "handler.ts"));
    const env = (k: string) => process.env[k];
    // soubor /tmp/eet-offline = simulace výpadku spojení s EET (pro test dodatečného odeslání)
    const fetchImpl: typeof fetch = (u, i) => existsSync("/tmp/eet-offline") ? Promise.reject(new TypeError("fetch failed (simulovaný výpadek)")) : fetch(u, i);
    fnCache.set(name, mod.makeHandler(env, fetchImpl));
  }
  return fnCache.get(name)!;
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "Access-Control-Expose-Headers": "*" };
const send = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...CORS, ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const readBody = (req: http.IncomingMessage) => new Promise<Buffer>((ok) => { const c: Buffer[] = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c))); });
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".ttf": "font/ttf", ".txt": "text/plain" };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    const body = await readBody(req);
    const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");

    // ---- statická aplikace ----
    if (url.pathname === "/" ) { res.writeHead(302, { Location: "/app/" }); return res.end(); }
    if (url.pathname.startsWith("/app")) {
      let p = url.pathname.replace(/^\/app\/?/, "") || "index.html";
      if (p === "config.js") {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        return res.end(`window.POKLADNA_CONFIG={supabaseUrl:${JSON.stringify(`http://${req.headers.host}`)},supabaseAnonKey:${JSON.stringify(process.env.ANON_KEY)}};`);
      }
      const f = join(DIST, p);
      if (!f.startsWith(DIST) || !existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": MIME[extname(f)] || "application/octet-stream" });
      return res.end(readFileSync(f));
    }

    // ---- auth ----
    if (url.pathname === "/auth/v1/token") {
      const b = JSON.parse(body.toString() || "{}");
      let u: any = null;
      if (url.searchParams.get("grant_type") === "password") {
        u = userRow(`lower(email) = lower(${lit(b.email)}) and encrypted_password = crypt(${lit(b.password)}, encrypted_password) and (banned_until is null or banned_until < now())`);
      } else if (url.searchParams.get("grant_type") === "refresh_token") {
        const c = verify(b.refresh_token || "");
        if (c?.typ === "refresh") u = userRow(`id = ${lit(c.sub)}`);
      }
      if (!u) return send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials" });
      sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`);
      return send(res, 200, session(u));
    }
    if (url.pathname === "/auth/v1/user") {
      const c = verify(bearer);
      if (!c || c.role !== "authenticated") return send(res, 401, { msg: "invalid JWT" });
      const u = userRow(`id = ${lit(c.sub)}`);
      return u ? send(res, 200, userObj(u)) : send(res, 404, { msg: "User not found" });
    }
    if (url.pathname === "/auth/v1/logout") { res.writeHead(204, CORS); return res.end(); }
    if (url.pathname.startsWith("/auth/v1/admin/users")) {
      if (verify(bearer)?.role !== "service_role") return send(res, 403, { msg: "forbidden" });
      const id = url.pathname.split("/")[5];
      const b = body.length ? JSON.parse(body.toString()) : {};
      if (req.method === "GET") return send(res, 200, { users: JSON.parse(sql(`select coalesce(json_agg(row_to_json(u)), '[]') from (select id, email, banned_until, last_sign_in_at, created_at from auth.users order by created_at) u`)).map(userObj), aud: "authenticated" });
      if (req.method === "POST") {
        if (userRow(`lower(email) = lower(${lit(b.email)})`)) return send(res, 422, { msg: "A user with this email address has already been registered" });
        const nid = sql(`insert into auth.users(email, encrypted_password) values (${lit(b.email)}, crypt(${lit(b.password)}, gen_salt('bf'))) returning id`).split("\n")[0];
        return send(res, 200, userObj(userRow(`id = ${lit(nid)}`)));
      }
      if (req.method === "PUT") {
        if (b.password) sql(`update auth.users set encrypted_password = crypt(${lit(b.password)}, gen_salt('bf')) where id = ${lit(id)}`);
        if (b.ban_duration) sql(`update auth.users set banned_until = ${b.ban_duration === "none" ? "null" : "now() + interval '100 years'"} where id = ${lit(id)}`);
        return send(res, 200, userObj(userRow(`id = ${lit(id)}`)));
      }
    }

    // ---- edge funkce ----
    if (url.pathname.startsWith("/functions/v1/")) {
      const name = url.pathname.split("/")[3];
      if (!verify(bearer)) return send(res, 401, { msg: "Invalid JWT" }); // jako verify_jwt v Supabase
      const h = await fnHandler(name);
      const r = await h(new Request(url, { method: req.method, headers: req.headers as any, body: ["GET", "HEAD"].includes(req.method!) ? undefined : body }));
      const headers: Record<string, string> = {};
      r.headers.forEach((v, k) => (headers[k] = v));
      res.writeHead(r.status, headers);
      return res.end(Buffer.from(await r.arrayBuffer()));
    }

    // ---- REST → PostgREST ----
    if (url.pathname.startsWith("/rest/v1/")) {
      const target = PGRST + url.pathname.replace("/rest/v1", "") + url.search;
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string" && !["host", "apikey", "connection", "content-length"].includes(k)) headers[k] = v;
      const r = await fetch(target, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method!) ? undefined : body });
      const out: Record<string, string> = { ...CORS };
      r.headers.forEach((v, k) => { if (!["content-encoding", "transfer-encoding", "connection"].includes(k)) out[k] = v; });
      res.writeHead(r.status, out);
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    send(res, 404, { msg: "not found" });
  } catch (e: any) {
    console.error(e);
    send(res, 500, { msg: String(e?.message || e) });
  }
}).listen(PORT, () => console.log("gateway on", PORT));
