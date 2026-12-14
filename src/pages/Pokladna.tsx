import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Banknote, CreditCard, Landmark, Minus, Plus, QrCode, Receipt, Search, Trash2, Wifi, WifiOff, Globe } from "lucide-react";
import { useApp } from "../lib/app";
import { useT, type TKey } from "../lib/i18n";
import { supabase, errMsg } from "../lib/supabase";
import { money, r2, pragueDateTime } from "../lib/format";
import { EET_METHODS, type BookingSummary, type PaymentKind, type PaymentMethod, type Sale, type VatMode } from "../lib/types";
import { Field, Notice, Seg } from "../components/ui";
import { iconFor } from "../components/icons";

type CartItem = { key: string; name: string; price: string; qty: number; vat_mode: VatMode; service_id: string | null };
const PM_ICON: Record<PaymentMethod, typeof Banknote> = { hotove: Banknote, karta: CreditCard, qr: QrCode, prevod: Landmark, brana: Globe };
const parse = (s: string) => { const n = Number(String(s).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };

export function PokladnaPage() {
  const { t } = useT();
  const { services, branch, branches, setBranchId, settings } = useApp();
  const navigate = useNavigate();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [desc, setDesc] = useState("");
  const [cprice, setCprice] = useState("");
  const [kind, setKind] = useState<PaymentKind>("full");
  const [method, setMethod] = useState<PaymentMethod>("hotove");
  const [given, setGiven] = useState("");
  const [cust, setCust] = useState({ customer_name: "", customer_email: "", booking_ref: "", travel_date: "", pax: "", order_total: "", note: "" });
  const [booking, setBooking] = useState<BookingSummary | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const priceRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  const activeServices = services.filter((s) => s.active);
  const total = useMemo(() => r2(cart.reduce((a, c) => a + (parse(c.price) || 0) * c.qty, 0)), [cart]);
  const givenN = parse(given);
  const isEet = EET_METHODS.includes(method);

  // vyhledání dřívějších plateb k rezervaci (záloha / doplatek)
  useEffect(() => {
    const ref = cust.booking_ref.trim();
    if (ref.length < 3) { setBooking(null); return; }
    const h = setTimeout(async () => {
      const { data } = await supabase.rpc("booking_summary", { ref });
      const b = data as BookingSummary | null;
      setBooking(b && b.payments?.length ? { ...b, paid: Number(b.paid), order_total: b.order_total == null ? null : Number(b.order_total) } : null);
      if (b && b.payments?.length) {
        setCust((c) => ({
          ...c,
          customer_name: c.customer_name || b.customer_name || "",
          travel_date: c.travel_date || b.travel_date || "",
          pax: c.pax || (b.pax ? String(b.pax) : ""),
          order_total: c.order_total || (b.order_total != null ? String(b.order_total) : ""),
        }));
      }
    }, 400);
    return () => clearTimeout(h);
  }, [cust.booking_ref]);

  const orderTotal = parse(cust.order_total);
  const paidBefore = booking?.paid || 0;
  const remaining = Number.isFinite(orderTotal) && orderTotal > 0 ? r2(orderTotal - paidBefore) : null;

  function addService(id: string) {
    const s = services.find((x) => x.id === id)!;
    const key = crypto.randomUUID();
    setCart((c) => {
      const same = s.default_price > 0 ? c.find((x) => x.service_id === s.id && parse(x.price) === s.default_price) : undefined;
      if (same) return c.map((x) => (x === same ? { ...x, qty: x.qty + 1 } : x));
      return [...c, { key, name: s.name, price: s.default_price > 0 ? String(s.default_price) : "", qty: 1, vat_mode: s.vat_mode, service_id: s.id }];
    });
    if (!(s.default_price > 0)) setTimeout(() => priceRefs.current[key]?.focus(), 30);
  }
  function addCustom(e: React.FormEvent) {
    e.preventDefault();
    const p = parse(cprice);
    if (!(p > 0)) return;
    const other = services.find((s) => s.name === "Ostatní");
    setCart((c) => [...c, { key: crypto.randomUUID(), name: desc.trim() || "Služba", price: String(p), qty: 1, vat_mode: other?.vat_mode || "none", service_id: null }]);
    setDesc(""); setCprice("");
  }
  const upd = (key: string, patch: Partial<CartItem>) => setCart((c) => c.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  function fillRemaining() {
    if (remaining == null || remaining <= 0) return;
    const zajezd = services.find((s) => s.name === "Zájezd");
    setCart([{ key: crypto.randomUUID(), name: `Doplatek – ${cust.booking_ref.trim()}`, price: String(remaining), qty: 1, vat_mode: zajezd?.vat_mode || "p89", service_id: zajezd?.id || null }]);
    setKind("final");
  }

  async function issue() {
    if (lock.current) return;              // ochrana proti dvojkliku
    setErr("");
    if (!branch) { setErr("Není vybrána provozovna."); return; }
    if (!cart.length) { setErr(t("empty_cart")); return; }
    if (cart.some((c) => !(parse(c.price) > 0))) { setErr("Vyplňte cenu u všech položek."); return; }
    if (kind !== "full" && !cust.booking_ref.trim()) { setErr(t("need_booking")); return; }
    if (method === "hotove" && given.trim() && !(givenN >= total)) { setErr(`${t("missing")} ${money(total - (givenN || 0))}`); return; }
    lock.current = true; setBusy(true);
    try {
      const { data, error } = await supabase.rpc("create_sale", { p: {
        branch_id: branch.id, payment_method: method, payment_kind: kind,
        items: cart.map((c) => ({ name: c.name, price: parse(c.price), qty: c.qty, vat_mode: c.vat_mode, service_id: c.service_id })),
        cash_given: method === "hotove" && given.trim() ? givenN : null,
        ...cust, pax: cust.pax ? Number(cust.pax) : null, order_total: Number.isFinite(orderTotal) && orderTotal > 0 ? orderTotal : null,
      } });
      if (error) throw error;
      const sale = data as Sale;
      setCart([]); setGiven(""); setKind("full"); setBooking(null);
      setCust({ customer_name: "", customer_email: "", booking_ref: "", travel_date: "", pax: "", order_total: "", note: "" });
      navigate({ to: "/uctenka/$id", params: { id: sale.id }, search: { new: 1 } });
    } catch (e) {
      setErr(errMsg(e));
    } finally { lock.current = false; setBusy(false); }
  }

  const methods: PaymentMethod[] = ["hotove", "karta", "qr", "prevod", "brana"];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        {branches.filter((b) => b.active).length > 1 && (
          <Field label={t("choose_branch")}>
            <select className="input" value={branch?.id || ""} onChange={(e) => setBranchId(e.target.value)}>
              {branches.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name} · {b.address}</option>)}
            </select>
          </Field>
        )}
        {!branch?.eet_unit && <Notice kind="warn">Provozovna nemá vyplněnou evidenční jednotku EET (Nastavení → Provozovny).</Notice>}
        <section className="card">
          <h2 className="mb-3 font-bold text-stone-700">{t("quick")}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {activeServices.map((s) => {
              const Icon = iconFor(s.icon);
              return (
                <button key={s.id} type="button" onClick={() => addService(s.id)}
                  className="group flex min-h-20 flex-col items-start justify-between rounded-xl border border-brand-100 bg-gradient-to-br from-brand-50 to-white p-3 text-left transition hover:border-brand-600 active:scale-[.98]">
                  <Icon className="h-6 w-6 text-brand-700" aria-hidden />
                  <span className="mt-2 text-sm font-semibold leading-tight text-stone-800">{s.name}</span>
                  {s.default_price > 0 && <span className="text-xs text-stone-500">{money(s.default_price)}</span>}
                </button>
              );
            })}
          </div>
          <form onSubmit={addCustom} className="mt-4 grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_130px_auto]">
            <Field label={t("desc")} className="col-span-2 sm:col-span-1"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t("custom")} /></Field>
            <Field label={t("price")}><input className="input text-right" inputMode="decimal" value={cprice} onChange={(e) => setCprice(e.target.value)} /></Field>
            <button className="btn btn-primary" disabled={!(parse(cprice) > 0)}><Plus className="h-4 w-4" />{t("add")}</button>
          </form>
        </section>

        <section className="card space-y-3">
          <h2 className="font-bold text-stone-700">{t("customer")}</h2>
          <Seg label={t("kind")} value={kind} onChange={setKind} options={[
            { v: "full", label: t("kind_full") }, { v: "deposit", label: t("kind_deposit") }, { v: "final", label: t("kind_final") }]} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("booking_ref") + (kind !== "full" ? " *" : "")}>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
                <input className="input !pl-9" value={cust.booking_ref} onChange={(e) => setCust({ ...cust, booking_ref: e.target.value })} />
              </div>
            </Field>
            <Field label={t("customer_name")}><input className="input" value={cust.customer_name} onChange={(e) => setCust({ ...cust, customer_name: e.target.value })} /></Field>
            <Field label={t("travel_date")}><input className="input" type="date" value={cust.travel_date} onChange={(e) => setCust({ ...cust, travel_date: e.target.value })} /></Field>
            <Field label={t("pax")}><input className="input" type="number" min={1} max={999} value={cust.pax} onChange={(e) => setCust({ ...cust, pax: e.target.value })} /></Field>
            {(kind !== "full" || cust.order_total) && (
              <Field label={t("order_total")}><input className="input text-right" inputMode="decimal" value={cust.order_total} onChange={(e) => setCust({ ...cust, order_total: e.target.value })} /></Field>
            )}
            <Field label={t("customer_email")}><input className="input" type="email" value={cust.customer_email} onChange={(e) => setCust({ ...cust, customer_email: e.target.value })} /></Field>
            <Field label={t("note")} className="sm:col-span-2"><input className="input" value={cust.note} onChange={(e) => setCust({ ...cust, note: e.target.value })} /></Field>
          </div>
          {cust.booking_ref.trim().length >= 3 && (
            <div className="rounded-xl bg-stone-50 p-3 text-sm">
              {booking ? (
                <>
                  <div className="mb-1 font-semibold">{t("booking_found")}</div>
                  <ul className="space-y-0.5 text-stone-600">
                    {booking.payments.map((p) => (
                      <li key={p.id} className="flex justify-between gap-2"><span className="font-mono text-xs">{p.receipt_number} · {pragueDateTime(p.created_at)} · {t(("m_" + p.payment_method) as TKey)}</span><span>{money(p.total_amount)}</span></li>
                    ))}
                  </ul>
                </>
              ) : <div className="text-stone-500">{t("booking_none")}</div>}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-2">
                <span>{t("paid_before")}: <b>{money(paidBefore)}</b>{remaining != null && <> · {t("remaining")}: <b>{money(remaining)}</b></>}</span>
                {remaining != null && remaining > 0 && <button type="button" className="btn btn-warm !py-1" onClick={fillRemaining}>{t("use_remaining")}</button>}
              </div>
            </div>
          )}
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <section className="card">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold text-stone-700">{t("cart")}</h2>
            {cart.length > 0 && <button className="btn btn-ghost !px-2 !py-1 text-xs" onClick={() => setCart([])}>{t("clear")}</button>}
          </div>
          {!cart.length ? <p className="py-6 text-center text-sm text-stone-400">{t("empty_cart")}</p> : (
            <ul className="divide-y divide-stone-100">
              {cart.map((c) => (
                <li key={c.key} className="space-y-1.5 py-2">
                  <input className="input !py-1 text-sm font-semibold" value={c.name} aria-label={t("desc")} onChange={(e) => upd(c.key, { name: e.target.value })} />
                  <div className="flex items-center gap-2">
                    <button className="btn !p-1.5" aria-label="−" onClick={() => (c.qty > 1 ? upd(c.key, { qty: c.qty - 1 }) : setCart(cart.filter((x) => x.key !== c.key)))}><Minus className="h-4 w-4" /></button>
                    <span className="w-6 text-center font-semibold" aria-label={t("qty")}>{c.qty}</span>
                    <button className="btn !p-1.5" aria-label="+" onClick={() => upd(c.key, { qty: c.qty + 1 })}><Plus className="h-4 w-4" /></button>
                    <span className="text-stone-400">×</span>
                    <input ref={(el) => { priceRefs.current[c.key] = el; }} className="input !w-28 !py-1 text-right" inputMode="decimal" placeholder="0" aria-label={t("price")} value={c.price} onChange={(e) => upd(c.key, { price: e.target.value })} />
                    <span className="ml-auto text-sm font-semibold">{money((parse(c.price) || 0) * c.qty)}</span>
                    <button className="btn btn-ghost !p-1.5 text-red-600" aria-label={t("remove")} onClick={() => setCart(cart.filter((x) => x.key !== c.key))}><Trash2 className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex items-baseline justify-between border-t border-stone-200 pt-3">
            <span className="font-semibold text-stone-600">{t("total")}</span>
            <span className="text-2xl font-black text-brand-900">{money(total)}</span>
          </div>
        </section>

        <section className="card space-y-3">
          <h2 className="font-bold text-stone-700">{t("pay")}</h2>
          <div className="grid grid-cols-3 gap-2">
            {methods.map((m) => {
              const Icon = PM_ICON[m];
              return (
                <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
                  className={"flex flex-col items-center gap-1 rounded-xl border p-2 text-xs font-semibold transition " +
                    (method === m ? "border-brand-700 bg-brand-700 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-brand-600")}>
                  <Icon className="h-5 w-5" aria-hidden />{t(("m_" + m) as TKey)}
                </button>
              );
            })}
          </div>
          <p className={"text-xs font-semibold " + (isEet ? "text-brand-700" : "text-stone-500")}>{isEet ? t("eet_yes") : t("eet_no")}</p>
          {method === "hotove" && (
            <Field label={t("given")}>
              <input className="input text-right text-lg" inputMode="decimal" value={given} onChange={(e) => setGiven(e.target.value)} />
              {given.trim() !== "" && Number.isFinite(givenN) && (
                givenN >= total
                  ? <span className="mt-1 block text-sm">{t("change")}: <b className="text-emerald-700">{money(givenN - total)}</b></span>
                  : <span className="mt-1 block text-sm text-red-700">{t("missing")}: <b>{money(total - givenN)}</b></span>
              )}
            </Field>
          )}
          {err && <Notice kind="bad">{err}</Notice>}
          <button className="btn btn-primary w-full !py-3 text-base" onClick={issue} disabled={busy || !cart.length}>
            <Receipt className="h-5 w-5" />{busy ? t("issuing") : t("issue")}
          </button>
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span className="flex items-center gap-1">{online ? <Wifi className="h-3.5 w-3.5 text-emerald-600" /> : <WifiOff className="h-3.5 w-3.5 text-red-600" />}{online ? "online" : "offline"}</span>
            <span>{settings?.eet_env === "production" ? t("env_prod") : "Playground"} · {branch?.pos_id}</span>
          </div>
        </section>
      </aside>
    </div>
  );
}
