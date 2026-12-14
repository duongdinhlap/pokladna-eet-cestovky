import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { BarChart3, FlaskConical, LogOut, Settings as Cog, ShoppingCart } from "lucide-react";
import { useApp } from "../lib/app";
import { useT } from "../lib/i18n";
import { configured } from "../lib/supabase";
import { Notice } from "./ui";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase, errMsg } from "../lib/supabase";

/* Účet bez role. Dokud v systému není žádný admin, může si první účet roli admin převzít sám. */
function NoRole() {
  const { t } = useT();
  const { signOut, reload, session } = useApp();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "bad" | "warn"; text: string } | null>(null);
  async function claim() {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc("claim_first_admin");
    setBusy(false);
    if (error) {
      const missing = /claim_first_admin|schema cache|does not exist|404/i.test(errMsg(error) + (error as { code?: string }).code);
      setMsg({ kind: "bad", text: missing
        ? "Databáze ještě není připravená: v Supabase → SQL Editor spusťte soubory ze složky supabase/migrations (viz README). / Database chưa có bảng: hãy chạy các file trong supabase/migrations ở SQL Editor."
        : errMsg(error) });
      return;
    }
    if (data) { await reload(); return; }
    setMsg({ kind: "warn", text: "Administrátor už existuje. Požádejte ho o přidělení role. / Đã có admin, hãy nhờ admin cấp quyền." });
  }
  return (
    <div className="mx-auto max-w-lg space-y-3 p-6">
      <Notice kind="warn">{t("no_role")}<div className="mt-1 text-xs">{session?.user.email}</div></Notice>
      <div className="card space-y-2">
        <p className="text-sm">První účet v systému? Převezměte roli administrátora. / Tài khoản đầu tiên? Bấm để nhận quyền admin.</p>
        <button className="btn btn-primary" disabled={busy} onClick={claim}><ShieldCheck className="h-4 w-4" />Nastavit jako administrátora / Nhận quyền admin</button>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <button className="btn" onClick={signOut}><LogOut className="h-4 w-4" />{t("logout")}</button>
    </div>
  );
}

export function Layout() {
  const { ready, session, isStaff, settings, signOut, branch } = useApp();
  const { t, lang, setLang } = useT();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const onAuth = path === "/auth";

  if (!configured) return <div className="mx-auto max-w-lg p-6"><Notice kind="warn" title="config.js">{t("not_configured")}</Notice></div>;
  if (!ready) return <div className="grid min-h-dvh place-items-center text-stone-400">…</div>;
  if (!session && !onAuth) return <Navigate to="/auth" />;
  if (session && onAuth) return <Navigate to="/pokladna" />;
  if (onAuth) return <Outlet />;
  if (!isStaff) return <NoRole />;

  const nav = [
    { to: "/pokladna", label: t("nav_pos"), icon: ShoppingCart },
    { to: "/prehled", label: t("nav_list"), icon: BarChart3 },
    { to: "/nastaveni", label: t("nav_settings"), icon: Cog },
  ] as const;
  const test = settings?.eet_env !== "production";
  return (
    <div className="min-h-dvh pb-20 md:pb-0">
      {test && (
        <div className="flex items-center justify-center gap-2 bg-amber-400 px-3 py-1 text-center text-xs font-bold text-stone-900 print:hidden">
          <FlaskConical className="h-4 w-4" aria-hidden />{t("env_pg")}
        </div>
      )}
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-700 font-black text-white">L</span>
            <div className="leading-tight">
              <div className="font-bold text-brand-900">{settings?.brand_name || "Pokladna"}</div>
              <div className="text-xs text-stone-500">{branch?.name || ""}</div>
            </div>
          </div>
          <nav className="ml-4 hidden gap-1 md:flex">
            {nav.map((n) => (
              <Link key={n.to} to={n.to} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-100"
                activeProps={{ className: "!bg-brand-50 !text-brand-800" }}>
                <n.icon className="h-4 w-4" aria-hidden />{n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <div className="seg !p-0.5 text-xs" role="group" aria-label={t("lang")}>
              <button type="button" className="!px-2 !py-1" aria-pressed={lang === "cs"} onClick={() => setLang("cs")}>CZ</button>
              <button type="button" className="!px-2 !py-1" aria-pressed={lang === "vi"} onClick={() => setLang("vi")}>VI</button>
            </div>
            <span className="hidden text-xs text-stone-500 lg:inline">{session?.user.email}</span>
            <button className="btn btn-ghost !px-2" onClick={signOut} title={t("logout")} aria-label={t("logout")}><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-4"><Outlet /></main>
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-stone-200 bg-white md:hidden print:hidden">
        {nav.map((n) => (
          <Link key={n.to} to={n.to} className="flex flex-col items-center gap-0.5 py-2 text-xs font-semibold text-stone-500" activeProps={{ className: "!text-brand-700" }}>
            <n.icon className="h-5 w-5" aria-hidden />{n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
