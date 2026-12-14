// Odeslání jedné tržby do EET 2.0. Volá se z obrazovky účtenky (hned po vystavení a ručně tlačítkem).
// Žádné automatické opakování na serveru (bez cronu).
// deno-lint-ignore-file no-explicit-any
import { amount, pragueISO, send, type EetEnv } from "../_shared/eet.ts";
import { getCert, certVars } from "../_shared/certs.ts";
import { corsHeaders, json, requireStaff, serviceClient, type EnvGet } from "../_shared/http.ts";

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
