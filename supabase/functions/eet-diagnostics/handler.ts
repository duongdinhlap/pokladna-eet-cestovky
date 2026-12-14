// Diagnostika spojení s EET – jen pro čtení. Nic neeviduje:
//   1) stáhne WSDL služby,
//   2) zkontroluje, zda je nastaven certifikát (EIČ, platnost, shoda s DIČ),
//   3) volitelně (verify=true) pošle zprávu v OVĚŘOVACÍM režimu (overeni=true) – ta se neeviduje.
// deno-lint-ignore-file no-explicit-any
import { amount, pragueISO, probeWsdl, send, type EetEnv } from "../_shared/eet.ts";
import { getCert, certVars } from "../_shared/certs.ts";
import { corsHeaders, json, requireStaff, serviceClient, type EnvGet } from "../_shared/http.ts";

export function makeHandler(envGet: EnvGet, fetchImpl?: typeof fetch) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    const db = serviceClient(envGet);
    const user = await requireStaff(req, db);
    if (!user) return json({ error: "Nepřihlášeno nebo chybí oprávnění." }, 401);
    let body: any = {};
    try { body = await req.json(); } catch { /* prázdné tělo */ }
    const { data: settings } = await db.from("settings").select("eet_env, dic").eq("id", 1).single();
    const env = (settings?.eet_env || "playground") as EetEnv;
    const out: any = { env, wsdl: await probeWsdl(env, 8000, fetchImpl) };
    const certP = getCert(envGet, env);
    if (!certP) out.cert = { configured: false, vars: certVars(env) };
    else {
      try {
        const c = await certP;
        const days = Math.floor((new Date(c.notAfter).getTime() - Date.now()) / 86400000);
        out.cert = { configured: true, eic: c.eic, issuer: c.issuer, notAfter: c.notAfter, daysLeft: days,
          dicMatches: env === "playground" ? null : c.eic === settings?.dic };
        if (body?.verify) {
          const { data: br } = await db.from("branches").select("eet_unit,pos_id").eq("active", true).order("sort_order").limit(1).maybeSingle();
          const r = await send({ env, cert: c, first: true, verify: true, fetchImpl, timeoutMs: 8000, sale: {
            eic_popl: env === "playground" ? c.eic : String(settings?.dic || ""), id_jednotky: br?.eet_unit || "1",
            id_pokl: br?.pos_id || "POK1", porad_cis: "OVERENI-1", dat_trzby: pragueISO(new Date()), celk_trzba: amount(1) } });
          out.verify = { ok: r.ok || r.kod === 0, kod: r.kod, text: r.text, warnings: r.warnings };
        }
      } catch (e: any) { out.cert = { configured: true, error: String(e?.message || e) }; }
    }
    return json(out);
  };
}
