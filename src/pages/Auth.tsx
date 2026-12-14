import { useState } from "react";
import { LogIn } from "lucide-react";
import { supabase, errMsg } from "../lib/supabase";
import { useT } from "../lib/i18n";
import { Field, Notice } from "../components/ui";

export function AuthPage() {
  const { t, lang, setLang } = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setErr(errMsg(error) === "Invalid login credentials" ? "Nesprávný e-mail nebo heslo." : errMsg(error));
    setBusy(false);
  }
  return (
    <div className="grid min-h-dvh place-items-center bg-gradient-to-br from-brand-50 via-white to-amber-50 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-700 text-lg font-black text-white">L</span>
          <div>
            <div className="text-lg font-bold text-brand-900">L-Shop Tour</div>
            <div className="text-sm text-stone-500">{t("login_title")}</div>
          </div>
        </div>
        <Field label={t("email")}><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={t("password")}><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {err && <Notice kind="bad">{err}</Notice>}
        <button className="btn btn-primary w-full !py-2.5" disabled={busy}><LogIn className="h-4 w-4" />{t("login")}</button>
        <p className="text-xs text-stone-500">{t("login_note")}</p>
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" className={lang === "cs" ? "font-bold text-brand-700" : "text-stone-500"} onClick={() => setLang("cs")}>Čeština</button>
          <button type="button" className={lang === "vi" ? "font-bold text-brand-700" : "text-stone-500"} onClick={() => setLang("vi")}>Tiếng Việt</button>
        </div>
      </form>
    </div>
  );
}
