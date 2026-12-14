import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={"block " + className}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-stone-500">{hint}</span> : null}
    </label>
  );
}

export function Notice({ kind = "info", title, children }: { kind?: "info" | "ok" | "warn" | "bad"; title?: ReactNode; children?: ReactNode }) {
  const st = {
    info: ["border-sky-200 bg-sky-50 text-sky-900", Info],
    ok: ["border-emerald-200 bg-emerald-50 text-emerald-900", CheckCircle2],
    warn: ["border-amber-200 bg-amber-50 text-amber-900", AlertTriangle],
    bad: ["border-red-200 bg-red-50 text-red-900", XCircle],
  } as const;
  const [cls, Icon] = st[kind];
  return (
    <div className={`flex gap-3 rounded-xl border p-3 text-sm ${cls}`} role={kind === "bad" ? "alert" : "status"}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 break-words">{title ? <div className="font-semibold">{title}</div> : null}{children}</div>
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { v: T; label: ReactNode }[]; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}
