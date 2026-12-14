import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { supabase, callFunction, errMsg } from "../lib/supabase";
import { useApp } from "../lib/app";
import { useT, type TKey } from "../lib/i18n";
import type { Branch, Paper, Service, Settings, VatMode } from "../lib/types";
import { Field, Notice, Seg } from "../components/ui";
import { SERVICE_ICONS } from "../components/icons";

type Tab = "company" | "branches" | "services" | "users" | "eet";
const VAT_OPTS: { v: VatMode; label: string }[] = [
  { v: "p89", label: "§ 89 cestovní služba" }, { v: "21", label: "DPH 21 %" }, { v: "12", label: "DPH 12 %" }, { v: "0", label: "DPH 0 %" }, { v: "none", label: "Nepodléhá / osvobozeno" },
];

export function NastaveniPage() {
  const { t } = useT();
  const { isAdmin } = useApp();
  const [tab, setTab] = useState<Tab>("company");
  const tabs: { v: Tab; k: TKey }[] = [
    { v: "company", k: "s_company" }, { v: "branches", k: "s_branches" }, { v: "services", k: "s_services" }, { v: "eet", k: "s_eet" }, { v: "users", k: "s_users" },
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {!isAdmin && <Notice kind="info">{t("admin_only")}</Notice>}
      <Seg label="Nastavení" value={tab} onChange={setTab} options={tabs.filter((x) => isAdmin || x.v !== "users").map((x) => ({ v: x.v, label: t(x.k) }))} />
      {tab === "company" && <CompanyTab />}
      {tab === "branches" && <BranchesTab />}
      {tab === "services" && <ServicesTab />}
      {tab === "eet" && <EetTab />}
      {tab === "users" && isAdmin && <UsersTab />}
    </div>
  );
}

function useSaver() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => PromiseLike<{ error: unknown }>, okText: string) => {
    setMsg(null);
    const { error } = await fn();
    setMsg(error ? { ok: false, text: errMsg(error) } : { ok: true, text: okText });
    return !error;
  };
  const view = msg ? <Notice kind={msg.ok ? "ok" : "bad"}>{msg.text}</Notice> : null;
  return { run, view };
}

function CompanyTab() {
  const { t } = useT();
  const { settings, isAdmin, reload } = useApp();
  const [f, setF] = useState<Settings | null>(settings);
  const { run, view } = useSaver();
  useEffect(() => setF(settings), [settings]);
  if (!f) return null;
  const text = (k: keyof Settings, label: string, hint?: string) => (
    <Field label={label} hint={hint}><input className="input" disabled={!isAdmin} value={String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
  );
  async function save() {
    const { brand_name, company_name, sidlo, ico, dic, vat_payer, register_note, email, phone, web, receipt_thanks } = f!;
    if (await run(() => supabase.from("settings").update({ brand_name, company_name, sidlo, ico, dic, vat_payer, register_note, email, phone, web, receipt_thanks, updated_at: new Date().toISOString() }).eq("id", 1), t("saved"))) reload();
  }
  return (
    <section className="card space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {text("brand_name", "Značka (1. řádek účtenky)")}
        {text("company_name", "Obchodní firma")}
        {text("sidlo", "Sídlo")}
        {text("ico", "IČO", "8 číslic")}
        {text("dic", "DIČ", "CZ + číslice; musí odpovídat certifikátu EET")}
        <Field label={t("vat_payer")}>
          <select className="input" disabled={!isAdmin} value={f.vat_payer ? "1" : "0"} onChange={(e) => setF({ ...f, vat_payer: e.target.value === "1" })}>
            <option value="0">Neplátce DPH</option><option value="1">Plátce DPH</option>
          </select>
        </Field>
        {text("email", "E-mail")}
        {text("phone", "Telefon")}
        {text("web", "Web")}
        {text("receipt_thanks", "Poděkování na účtence")}
      </div>
      {text("register_note", "Zápis v obchodním rejstříku (patička účtenky)")}
      {f.vat_payer && <Notice kind="warn">Plátce DPH: na účtenkách se začnou zobrazovat režimy DPH služeb. {t("ask_accountant")}</Notice>}
      {isAdmin && <button className="btn btn-primary" onClick={save}><Save className="h-4 w-4" />{t("save")}</button>}
      {view}
    </section>
  );
}

function BranchesTab() {
  const { t } = useT();
  const { branches, isAdmin, reload } = useApp();
  const [list, setList] = useState<Branch[]>(branches);
  const { run, view } = useSaver();
  useEffect(() => setList(branches), [branches]);
  const upd = (id: string, p: Partial<Branch>) => setList(list.map((b) => (b.id === id ? { ...b, ...p } : b)));
  async function save(b: Branch) {
    if (b.eet_unit && /^\d{10}$/.test(b.eet_unit.trim())) { await run(async () => ({ error: "Toto je IČP (10 číslic), ne evidenční jednotka EET. Evidenční jednotku přiděluje DIS+ (max. 9 číslic)." }), ""); return; }
    const { id, code, name, address, icp, eet_unit, pos_id, active, sort_order } = b;
    if (await run(() => supabase.from("branches").upsert({ id, code, name, address, icp, eet_unit, pos_id, active, sort_order }), t("saved"))) reload();
  }
  async function add() {
    const n = list.length + 1;
    if (await run(() => supabase.from("branches").insert({ code: "pobocka-" + Date.now().toString(36), name: "Nová provozovna", address: "", pos_id: "POK" + n, sort_order: n }), t("saved"))) reload();
  }
  return (
    <div className="space-y-3">
      {list.map((b) => (
        <section key={b.id} className="card grid gap-3 sm:grid-cols-2">
          <Field label="Název"><input className="input" disabled={!isAdmin} value={b.name} onChange={(e) => upd(b.id, { name: e.target.value })} /></Field>
          <Field label="Adresa provozovny"><input className="input" disabled={!isAdmin} value={b.address} onChange={(e) => upd(b.id, { address: e.target.value })} /></Field>
          <Field label="Evidenční jednotka EET" hint={t("unit_hint")}>
            <input className={"input font-mono " + (b.eet_unit && /^\d{10}$/.test(b.eet_unit) ? "!border-red-500" : "")} inputMode="numeric" disabled={!isAdmin} value={b.eet_unit || ""} onChange={(e) => upd(b.id, { eet_unit: e.target.value })} />
            {b.eet_unit && /^\d{10}$/.test(b.eet_unit) && <span className="mt-1 block text-xs font-semibold text-red-700">Toto je IČP, ne evidenční jednotka!</span>}
          </Field>
          <Field label="IČP" hint={t("icp_hint")}><input className="input font-mono" inputMode="numeric" disabled={!isAdmin} value={b.icp || ""} onChange={(e) => upd(b.id, { icp: e.target.value })} /></Field>
          <Field label="Označení pokladny" hint={t("pos_hint")}><input className="input font-mono" disabled={!isAdmin} value={b.pos_id} onChange={(e) => upd(b.id, { pos_id: e.target.value })} /></Field>
          <Field label={t("active")}>
            <select className="input" disabled={!isAdmin} value={b.active ? "1" : "0"} onChange={(e) => upd(b.id, { active: e.target.value === "1" })}><option value="1">Ano</option><option value="0">Ne</option></select>
          </Field>
          {isAdmin && <div className="sm:col-span-2"><button className="btn btn-primary" onClick={() => save(b)}><Save className="h-4 w-4" />{t("save")}</button></div>}
        </section>
      ))}
      {view}
      {isAdmin && <button className="btn" onClick={add}><Plus className="h-4 w-4" />{t("add_branch")}</button>}
    </div>
  );
}

function ServicesTab() {
  const { t } = useT();
  const { services, settings, isAdmin, reload } = useApp();
  const [list, setList] = useState<Service[]>(services);
  const { run, view } = useSaver();
  useEffect(() => setList(services), [services]);
  const upd = (id: string, p: Partial<Service>) => setList(list.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    const l = [...list]; [l[i], l[j]] = [l[j], l[i]];
    setList(l.map((s, k) => ({ ...s, sort_order: k + 1 })));
  };
  async function saveAll() {
    const rows = list.map(({ id, name, default_price, sort_order, active, icon, vat_mode }) => ({ id, name: name.trim() || "Služba", default_price: Number(default_price) || 0, sort_order, active, icon, vat_mode }));
    if (await run(() => supabase.from("services").upsert(rows), t("saved"))) reload();
  }
  async function add() {
    if (await run(() => supabase.from("services").insert({ name: "Nová služba", default_price: 0, sort_order: list.length + 1, icon: "tag", vat_mode: "none" }), t("saved"))) reload();
  }
  async function del(id: string) {
    if (!confirm("Smazat službu? (Vystavené doklady zůstanou beze změny.)")) return;
    if (await run(() => supabase.from("services").delete().eq("id", id), t("saved"))) reload();
  }
  return (
    <section className="card space-y-3">
      <Notice kind="warn" title="DPH">
        {settings?.vat_payer ? "Firma je plátce DPH – režim DPH se tiskne na účtenku." : "Firma je neplátce DPH – režim DPH se na účtence nezobrazuje."} {t("ask_accountant")}
      </Notice>
      <div className="space-y-2">
        {list.map((s, i) => (
          <div key={s.id} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-stone-200 p-2 sm:grid-cols-[1.4fr_.8fr_.9fr_1fr_.6fr_auto]">
            <Field label="Název"><input className="input" disabled={!isAdmin} value={s.name} onChange={(e) => upd(s.id, { name: e.target.value })} /></Field>
            <Field label="Výchozí cena"><input className="input text-right" inputMode="decimal" disabled={!isAdmin} value={s.default_price} onChange={(e) => upd(s.id, { default_price: e.target.value as unknown as number })} /></Field>
            <Field label="Ikona">
              <select className="input" disabled={!isAdmin} value={s.icon} onChange={(e) => upd(s.id, { icon: e.target.value })}>{Object.keys(SERVICE_ICONS).map((k) => <option key={k}>{k}</option>)}</select>
            </Field>
            <Field label={t("vat_mode")}>
              <select className="input" disabled={!isAdmin} value={s.vat_mode} onChange={(e) => upd(s.id, { vat_mode: e.target.value as VatMode })}>{VAT_OPTS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</select>
            </Field>
            <Field label={t("active")}>
              <select className="input" disabled={!isAdmin} value={s.active ? "1" : "0"} onChange={(e) => upd(s.id, { active: e.target.value === "1" })}><option value="1">Ano</option><option value="0">Ne</option></select>
            </Field>
            {isAdmin && (
              <div className="flex gap-1">
                <button className="btn !p-2" aria-label={t("up")} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></button>
                <button className="btn !p-2" aria-label={t("down")} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></button>
                <button className="btn btn-danger !p-2" aria-label={t("delete")} onClick={() => del(s.id)}><Trash2 className="h-4 w-4" /></button>
              </div>
            )}
          </div>
        ))}
      </div>
      {isAdmin && <div className="flex gap-2"><button className="btn btn-primary" onClick={saveAll}><Save className="h-4 w-4" />{t("save")}</button><button className="btn" onClick={add}><Plus className="h-4 w-4" />{t("add_service")}</button></div>}
      {view}
    </section>
  );
}

function EetTab() {
  const { t } = useT();
  const { settings, isAdmin, reload } = useApp();
  const [env, setEnv] = useState(settings?.eet_env || "playground");
  const [paper, setPaper] = useState<Paper>(settings?.default_paper || "80");
  const [idle, setIdle] = useState(String(settings?.idle_logout_minutes ?? 0));
  const { run, view } = useSaver();
  async function save() {
    if (env === "production" && settings?.eet_env !== "production" && !confirm(t("env_switch_q"))) return;
    if (await run(() => supabase.from("settings").update({ eet_env: env, default_paper: paper, idle_logout_minutes: Math.max(0, Math.min(480, Number(idle) || 0)) }).eq("id", 1), t("saved"))) reload();
  }
  return (
    <section className="card space-y-4">
      <Field label={t("eet_env")} hint="Každý doklad si pamatuje, do kterého prostředí patří. Testovací doklady se nikdy neodešlou do ostrého provozu a mají vlastní číselnou řadu (TEST-…).">
        <select className="input" disabled={!isAdmin} value={env} onChange={(e) => setEnv(e.target.value as typeof env)}>
          <option value="playground">Testovací (Playground) – pg.trzbyeet.gov.cz</option>
          <option value="production">Ostrý provoz – trzbyeet.gov.cz</option>
        </select>
      </Field>
      <Field label={t("default_paper")}>
        <select className="input" disabled={!isAdmin} value={paper} onChange={(e) => setPaper(e.target.value as Paper)}><option value="58">58 mm</option><option value="80">80 mm</option><option value="a4">A4</option></select>
      </Field>
      <Field label={t("idle")}><input className="input" type="number" min={0} max={480} disabled={!isAdmin} value={idle} onChange={(e) => setIdle(e.target.value)} /></Field>
      <Notice kind="info" title="Certifikát EET">
        Certifikát (.p12) a heslo se ukládají jen jako tajné proměnné Supabase (EET_CERT_P12_BASE64, EET_CERT_PASSWORD; pro test EET_PG_…). Do prohlížeče se nikdy nedostanou. Postup je v README.
      </Notice>
      {isAdmin && <button className="btn btn-primary" onClick={save}><Save className="h-4 w-4" />{t("save")}</button>}
      {view}
    </section>
  );
}

type U = { id: string; email: string; last_sign_in_at: string | null; banned_until: string | null; roles: string[] };
function UsersTab() {
  const { t } = useT();
  const { session } = useApp();
  const [users, setUsers] = useState<U[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [nu, setNu] = useState({ email: "", password: "", role: "staff" });
  const call = async (body: object, ok = t("saved")) => {
    const r = await callFunction("admin-users", body);
    setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: ok });
    return r;
  };
  const load = async () => { const r = await callFunction<{ users?: U[] }>("admin-users", { action: "list" }); if (r.error) setMsg({ ok: false, text: r.error }); else setUsers(r.users || []); };
  useEffect(() => { load(); }, []);
  return (
    <section className="card space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs uppercase text-stone-500"><th className="py-1">E-mail</th><th>{t("role")}</th><th>Poslední přihlášení</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-stone-100">
                <td className="py-2">{u.email}{u.banned_until ? <span className="chip ml-1 bg-red-100 text-red-800">blokován</span> : null}</td>
                <td>
                  <select className="input !w-28 !py-1" value={u.roles[0] || ""} disabled={u.id === session?.user.id} onChange={async (e) => { await call({ action: "set_role", user_id: u.id, role: e.target.value }); load(); }}>
                    <option value="">—</option><option value="staff">staff</option><option value="admin">admin</option>
                  </select>
                </td>
                <td className="text-xs">{u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleString("cs-CZ") : "—"}</td>
                <td className="space-x-1 whitespace-nowrap text-right">
                  <button className="btn !py-1 text-xs" onClick={async () => { const p = prompt(t("new_password") + " (min. 10 znaků)"); if (p) await call({ action: "set_password", user_id: u.id, password: p }); }}>{t("new_password")}</button>
                  {u.id !== session?.user.id && <button className="btn btn-danger !py-1 text-xs" onClick={async () => { await call({ action: u.banned_until ? "unblock" : "block", user_id: u.id }); load(); }}>{u.banned_until ? t("unblock") : t("block")}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="grid gap-2 rounded-xl bg-stone-50 p-3 sm:grid-cols-[1fr_1fr_120px_auto] sm:items-end" onSubmit={async (e) => {
        e.preventDefault(); const r = await call({ action: "create", ...nu }, "Účet založen"); if (!r.error) { setNu({ email: "", password: "", role: "staff" }); load(); } }}>
        <Field label={t("email")}><input className="input" type="email" required value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /></Field>
        <Field label={t("password")}><input className="input" type="text" minLength={10} required value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} /></Field>
        <Field label={t("role")}><select className="input" value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}><option value="staff">staff</option><option value="admin">admin</option></select></Field>
        <button className="btn btn-primary"><Plus className="h-4 w-4" />{t("add_user")}</button>
      </form>
      {msg && <Notice kind={msg.ok ? "ok" : "bad"}>{msg.text}</Notice>}
    </section>
  );
}
