import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Download, Mail, Printer, RotateCcw, Send, Stethoscope, Undo2 } from "lucide-react";
import { supabase, callFunction, errMsg } from "../lib/supabase";
import { useApp } from "../lib/app";
import { useT } from "../lib/i18n";
import { money } from "../lib/format";
import { receiptLines, receiptPlainText, PAPER_CHARS } from "../lib/receipt";
import { printReceipt } from "../lib/print";
import type { Paper, Sale } from "../lib/types";
import { Notice, Seg } from "../components/ui";

const H48 = 48 * 3600 * 1000;

export function UctenkaPage() {
  const { id } = useParams({ from: "/uctenka/$id" });
  const search = useSearch({ from: "/uctenka/$id" });
  const navigate = useNavigate();
  const { t } = useT();
  const { settings } = useApp();
  const [sale, setSale] = useState<Sale | null>(null);
  const [refs, setRefs] = useState<{ original?: Sale | null; storno?: Sale | null }>({});
  const [loadErr, setLoadErr] = useState("");
  const [sending, setSending] = useState(false);
  const [sendMsg, setSendMsg] = useState<{ kind: "bad" | "warn"; text: string } | null>(null);
  const [paper, setPaperState] = useState<Paper>(() => (localStorage.getItem("pokladna-paper") as Paper) || settings?.default_paper || "80");
  const setPaper = (p: Paper) => { localStorage.setItem("pokladna-paper", p); setPaperState(p); };
  const [stornoOpen, setStornoOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const autoSent = useRef<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("sales").select("*").eq("id", id).maybeSingle();
    if (error || !data) { setLoadErr(error ? errMsg(error) : "Doklad nenalezen."); return null; }
    const s = data as Sale;
    setSale(s);
    const [orig, st] = await Promise.all([
      s.storno_of ? supabase.from("sales").select("*").eq("id", s.storno_of).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("sales").select("*").eq("storno_of", s.id).maybeSingle(),
    ]);
    setRefs({ original: orig.data as Sale | null, storno: st.data as Sale | null });
    return s;
  }, [id]);

  const sendEet = useCallback(async () => {
    if (sending) return;
    setSending(true); setSendMsg(null);
    const r = await callFunction<{ status?: string; error?: string; busy?: boolean; network?: boolean }>("eet-send", { sale_id: id });
    if (r.error) setSendMsg({ kind: r.status === "error" ? "bad" : "warn", text: r.error });
    await load();
    setSending(false);
  }, [id, load, sending]);

  useEffect(() => {
    load().then((s) => {
      // Tržbu odeslat hned po vystavení (zákon: při uskutečnění tržby). Jednorázově, bez automatického opakování.
      if (s && search.new && s.eet_status === "pending" && autoSent.current !== s.id) { autoSent.current = s.id; sendEet(); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (loadErr) return <Notice kind="bad">{loadErr}</Notice>;
  if (!sale) return <div className="p-8 text-center text-stone-400">…</div>;

  const opts = { stornoRef: refs.original?.receipt_number };
  const lines = receiptLines(sale, PAPER_CHARS[paper], opts);
  const age = Date.now() - new Date(sale.created_at).getTime();
  const envMismatch = settings && settings.eet_env !== sale.eet_env;

  async function doStorno() {
    if (busy || !sale) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("create_storno", { original_id: sale.id, reason });
    setBusy(false);
    if (error) { setSendMsg({ kind: "bad", text: errMsg(error) }); setStornoOpen(false); return; }
    setStornoOpen(false);
    navigate({ to: "/uctenka/$id", params: { id: (data as Sale).id }, search: { new: 1 } });
  }

  function email() {
    if (!sale) return;
    const subject = `Účtenka ${sale.receipt_number} – ${sale.snapshot.brand_name || sale.snapshot.company_name}`;
    const body = receiptPlainText(sale, 48, opts);
    window.location.href = `mailto:${encodeURIComponent(sale.customer_email || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/pokladna" className="btn"><ArrowLeft className="h-4 w-4" />{t("back")}</Link>
          <h1 className="text-xl font-bold">{sale.receipt_number}</h1>
          <span className="text-lg font-semibold text-brand-800">{money(sale.total_amount)}</span>
        </div>

        {/* stav EET */}
        {sale.eet_status === "ok" && (
          <Notice kind={sale.eet_test ? "warn" : "ok"} title={sale.eet_test ? t("eet_ok_test") : t("eet_ok")}>
            <div className="font-mono text-xs break-all">POK: {sale.eet_pok}</div>
            {sale.eet_warnings?.length ? <div className="mt-1 text-xs">{sale.eet_warnings.join(" · ")}</div> : null}
          </Notice>
        )}
        {sale.eet_status === "not_required" && <Notice kind="info">{t("eet_na")}</Notice>}
        {(sale.eet_status === "pending" || sale.eet_status === "error") && (
          <Notice kind={sale.eet_status === "error" ? "bad" : "warn"} title={sending ? t("sending") : sale.eet_status === "error" ? t("eet_error") : t("eet_pending")}>
            {sale.eet_last_error && <div className="text-sm">{sale.eet_last_error}</div>}
            {sendMsg && sendMsg.text !== sale.eet_last_error && <div className="text-sm">{sendMsg.text}</div>}
            {age > H48 && <div className="mt-1 font-semibold">{t("eet_48")}</div>}
            {envMismatch && <div className="mt-1 text-sm">Doklad je z prostředí „{sale.eet_env}“, pokladna je přepnutá na „{settings?.eet_env}“.</div>}
            <div className="mt-2 text-xs text-stone-600">Pokusů: {sale.eet_attempts}</div>
            <button className="btn btn-primary mt-2" onClick={sendEet} disabled={sending || !!envMismatch}>
              {sending ? <RotateCcw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? t("sending") : t("send_eet")}
            </button>
          </Notice>
        )}
        {sale.storno_of && refs.original && (
          <Notice kind="info">{t("storno_of")} <Link className="font-semibold underline" to="/uctenka/$id" params={{ id: refs.original.id }}>{refs.original.receipt_number}</Link></Notice>
        )}
        {refs.storno && (
          <Notice kind="warn">{t("stornoed_by")} <Link className="font-semibold underline" to="/uctenka/$id" params={{ id: refs.storno.id }}>{refs.storno.receipt_number}</Link></Notice>
        )}

        <section className="card space-y-3">
          <Seg label={t("paper")} value={paper} onChange={setPaper} options={[{ v: "58", label: "58 mm" }, { v: "80", label: "80 mm" }, { v: "a4", label: "A4" }]} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => printReceipt(sale, paper, opts)}><Printer className="h-4 w-4" />{t("print")}</button>
            <button className="btn" onClick={() => import("../lib/pdf").then((m) => m.downloadPdf(sale, paper, opts)).catch((e) => setSendMsg({ kind: "bad", text: errMsg(e) }))}><Download className="h-4 w-4" />{t("pdf")}</button>
            <button className="btn" onClick={email}><Mail className="h-4 w-4" />{t("email_r")}</button>
            {!sale.storno_of && !refs.storno && (
              <button className="btn btn-danger ml-auto" onClick={() => setStornoOpen(true)}><Undo2 className="h-4 w-4" />{t("storno")}</button>
            )}
          </div>
          {stornoOpen && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-semibold text-red-900">{t("storno_q")}</p>
              <input className="input" placeholder={t("storno_reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2">
                <button className="btn btn-danger !bg-red-600 !text-white" disabled={busy} onClick={doStorno}>{t("storno")}</button>
                <button className="btn" onClick={() => setStornoOpen(false)}>{t("back")}</button>
              </div>
            </div>
          )}
        </section>
        <Diagnostics />
      </div>

      <div className="flex justify-center overflow-x-auto lg:justify-end">
        <div className="w-fit rounded-md bg-white p-4 shadow-[0_8px_30px_rgba(0,0,0,.08)] ring-1 ring-stone-200">
          <pre className="font-mono text-[11.5px] leading-[1.35] text-stone-900" aria-label="Náhled účtenky">
            {lines.map((l, i) => <div key={i} className={(l.bold || l.big ? "font-bold " : "") + (l.big ? "text-[14px]" : "")}>{l.text || " "}</div>)}
          </pre>
        </div>
      </div>
    </div>
  );
}

function Diagnostics() {
  const { t } = useT();
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  async function run(verify: boolean) {
    setBusy(true); setRes(null);
    setRes(await callFunction("eet-diagnostics", { verify }));
    setBusy(false);
  }
  return (
    <details className="card">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold text-stone-700"><Stethoscope className="h-4 w-4" />{t("diag")}</summary>
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={busy} onClick={() => run(false)}>{t("diag_run")}</button>
          <button className="btn" disabled={busy} onClick={() => run(true)}>{t("diag_verify")}</button>
        </div>
        {busy && <p className="text-sm text-stone-500">…</p>}
        {res && (
          <div className="space-y-2 text-sm">
            {res.error && <Notice kind="bad">{res.error}</Notice>}
            {res.wsdl && <Notice kind={res.wsdl.ok ? "ok" : "bad"} title={`WSDL (${res.env})`}>
              {res.wsdl.ok ? `Služba ${res.wsdl.service} odpovídá, ${res.wsdl.ms} ms` : `Nedostupné: ${res.wsdl.error || "HTTP " + res.wsdl.http}`}
              <div className="break-all font-mono text-xs">{res.wsdl.url}</div></Notice>}
            {res.cert && (res.cert.configured
              ? res.cert.error ? <Notice kind="bad" title="Certifikát">{res.cert.error}</Notice>
                : <Notice kind={res.cert.daysLeft < 30 || res.cert.dicMatches === false ? "warn" : "ok"} title="Certifikát">
                    EIČ {res.cert.eic} · platí do {new Date(res.cert.notAfter).toLocaleDateString("cs-CZ")} ({res.cert.daysLeft} dní)
                    {res.cert.dicMatches === false && <div className="font-semibold">DIČ v certifikátu neodpovídá DIČ firmy!</div>}
                  </Notice>
              : <Notice kind="warn" title="Certifikát">Není nastaven ({res.cert.vars?.p12}, {res.cert.vars?.pass}).</Notice>)}
            {res.verify && <Notice kind={res.verify.ok ? "ok" : "bad"} title="Ověřovací zpráva (overeni=true)">[{String(res.verify.kod ?? "OK")}] {res.verify.text || "OK"}</Notice>}
          </div>
        )}
      </div>
    </details>
  );
}
