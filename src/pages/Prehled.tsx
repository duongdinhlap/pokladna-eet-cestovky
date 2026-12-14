import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, FileDown, RefreshCw, Send } from "lucide-react";
import { supabase, callFunction, errMsg } from "../lib/supabase";
import { useApp } from "../lib/app";
import { useT, type TKey } from "../lib/i18n";
import { money, pragueDateTime, pragueDay, pragueDayStartISO, addDays, r2 } from "../lib/format";
import { buildCsv, downloadCsv } from "../lib/csv";
import { PAYMENT_METHODS, type EetStatus, type PaymentMethod, type Sale } from "../lib/types";
import { Field, Notice } from "../components/ui";

const ST_CLS: Record<EetStatus, string> = {
  ok: "bg-emerald-100 text-emerald-800", pending: "bg-amber-100 text-amber-900", error: "bg-red-100 text-red-800", not_required: "bg-stone-100 text-stone-600",
};

export function PrehledPage() {
  const { t } = useT();
  const { settings } = useApp();
  const env = settings?.eet_env || "playground";
  const today = pragueDay(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [method, setMethod] = useState<"" | PaymentMethod>("");
  const [status, setStatus] = useState<"" | EetStatus>("");
  const [rows, setRows] = useState<Sale[]>([]);
  const [todayRows, setTodayRows] = useState<Sale[]>([]);
  const [pending, setPending] = useState<Sale[]>([]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    // jen tržby aktuálního prostředí (test / ostrý provoz)
    let q = supabase.from("sales").select("*").eq("eet_env", env)
      .gte("created_at", pragueDayStartISO(from)).lt("created_at", pragueDayStartISO(addDays(to, 1)))
      .order("created_at", { ascending: false }).limit(2000);
    if (method) q = q.eq("payment_method", method);
    if (status) q = q.eq("eet_status", status);
    const [a, b, c] = await Promise.all([
      q,
      supabase.from("sales").select("*").eq("eet_env", env).gte("created_at", pragueDayStartISO(today)).lt("created_at", pragueDayStartISO(addDays(today, 1))).limit(2000),
      supabase.from("sales").select("*").eq("eet_env", env).in("eet_status", ["pending", "error"]).order("created_at").limit(500),
    ]);
    if (a.error) setErr(errMsg(a.error));
    setRows((a.data as Sale[]) || []);
    setTodayRows((b.data as Sale[]) || []);
    setPending((c.data as Sale[]) || []);
    setLoading(false);
  }, [env, from, to, method, status, today]);
  useEffect(() => { load(); }, [load]);

  const byId = useMemo(() => new Map([...rows, ...todayRows, ...pending].map((s) => [s.id, s.receipt_number])), [rows, todayRows, pending]);
  const sum = (list: Sale[]) => r2(list.reduce((a, s) => a + Number(s.total_amount), 0));
  const byMethod = (list: Sale[]) => PAYMENT_METHODS.map((m) => ({ m, sum: sum(list.filter((s) => s.payment_method === m)), n: list.filter((s) => s.payment_method === m).length })).filter((x) => x.n);
  const oldest = pending[0] ? Date.now() - new Date(pending[0].created_at).getTime() : 0;

  async function sendAll() {
    if (bulk) return;
    const list = pending.filter((s) => s.eet_status === "pending" || s.eet_status === "error");
    setBulk({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i++) {
      const r = await callFunction<{ network?: boolean }>("eet-send", { sale_id: list[i].id });
      setBulk({ done: i + 1, total: list.length });
      if (r.network) break;
    }
    setBulk(null);
    load();
  }

  function exportCsv(enc: "utf8" | "cp1250") {
    const csv = buildCsv([...rows].reverse(), (id) => (id ? byId.get(id) || "" : ""));
    downloadCsv(csv, `trzby-${from}_${to}${env === "playground" ? "-TEST" : ""}${enc === "cp1250" ? "-cp1250" : ""}.csv`, enc);
  }

  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <Notice kind={oldest > 24 * 3600e3 ? "bad" : "warn"} title={`${t("pending_warn")}: ${pending.length}`}>
          <div className="text-sm">Nejstarší: {pending[0].receipt_number} ({pragueDateTime(pending[0].created_at)}). Tržbu je nutné odeslat nejpozději do 48 hodin.</div>
          <button className="btn btn-primary mt-2" onClick={sendAll} disabled={!!bulk}>
            <Send className="h-4 w-4" />{bulk ? `${bulk.done}/${bulk.total}` : t("send_pending")}
          </button>
        </Notice>
      )}

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="card"><div className="label">{t("today")}</div><div className="text-2xl font-black text-brand-900">{money(sum(todayRows))}</div>
          <div className="text-xs text-stone-500">{todayRows.length} × · EET: {money(sum(todayRows.filter((s) => s.eet_status !== "not_required")))}</div></div>
        <div className="card"><div className="label">{t("count")} ({t("from").toLowerCase()} {from})</div><div className="text-2xl font-black">{rows.length}</div>
          <div className="text-xs text-stone-500">{t("sum")}: {money(sum(rows))}</div></div>
        <div className="card"><div className="label">{t("method")}</div>
          <ul className="text-sm">{byMethod(rows).map((x) => <li key={x.m} className="flex justify-between"><span>{t(("m_" + x.m) as TKey)} ({x.n})</span><b>{money(x.sum)}</b></li>)}</ul></div>
      </section>

      <section className="card">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <Field label={t("from")}><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label={t("to")}><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label={t("method")}>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | "")}>
              <option value="">{t("all")}</option>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(("m_" + m) as TKey)}</option>)}
            </select>
          </Field>
          <Field label={t("eet_state")}>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as EetStatus | "")}>
              <option value="">{t("all")}</option>{(["ok", "pending", "error", "not_required"] as EetStatus[]).map((s) => <option key={s} value={s}>{t(("st_" + s) as TKey)}</option>)}
            </select>
          </Field>
          <div className="col-span-2 flex items-end gap-2 md:col-span-1">
            <button className="btn" onClick={load} aria-label="Obnovit"><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")} /></button>
            <button className="btn" onClick={() => exportCsv("utf8")}><FileDown className="h-4 w-4" />{t("export")}</button>
            <button className="btn" onClick={() => exportCsv("cp1250")} title="Pro starší účetní programy">1250</button>
          </div>
        </div>
        {env === "playground" && <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle className="h-3.5 w-3.5" />Zobrazují se jen testovací doklady (Playground).</p>}
        {err && <div className="mt-2"><Notice kind="bad">{err}</Notice></div>}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-xs uppercase text-stone-500">
              <th className="py-2 pr-2">{t("no")}</th><th className="pr-2">{t("time")}</th><th className="pr-2">{t("items")}</th>
              <th className="pr-2">{t("booking_ref")}</th><th className="pr-2">{t("method")}</th><th className="pr-2 text-right">{t("amount")}</th><th className="pl-3">EET</th>
            </tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-stone-100 hover:bg-stone-50">
                  <td className="py-2 pr-2 font-mono text-xs"><Link className="text-brand-700 underline" to="/uctenka/$id" params={{ id: s.id }}>{s.receipt_number}</Link></td>
                  <td className="pr-2 whitespace-nowrap text-xs">{pragueDateTime(s.created_at)}</td>
                  <td className="pr-2">
                    {s.storno_of && <span className="chip mr-1 bg-red-100 text-red-800">STORNO</span>}
                    {s.payment_kind !== "full" && <span className="chip mr-1 bg-sky-100 text-sky-800">{t(s.payment_kind === "deposit" ? "kind_deposit" : "kind_final")}</span>}
                    {s.items.map((i) => i.name).join(", ")}
                  </td>
                  <td className="pr-2 text-xs">{s.booking_ref}{s.customer_name ? <div className="text-stone-500">{s.customer_name}</div> : null}</td>
                  <td className="pr-2 text-xs">{t(("m_" + s.payment_method) as TKey)}</td>
                  <td className={"pr-2 text-right font-semibold whitespace-nowrap " + (Number(s.total_amount) < 0 ? "text-red-700" : "")}>{money(s.total_amount)}</td>
                  <td className="pl-3"><span className={"chip " + ST_CLS[s.eet_status]} title={s.eet_last_error || s.eet_pok || ""}>{t(("st_" + s.eet_status) as TKey)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && !loading && <p className="py-8 text-center text-sm text-stone-400">{t("no_rows")}</p>}
        </div>
      </section>
    </div>
  );
}
