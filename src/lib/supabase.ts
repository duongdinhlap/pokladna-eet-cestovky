import { createClient, type SupabaseClient } from "@supabase/supabase-js";

declare global {
  interface Window { POKLADNA_CONFIG?: { supabaseUrl?: string; supabaseAnonKey?: string } }
}

const cfg = window.POKLADNA_CONFIG || {};
export const SUPABASE_URL = (cfg.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const KEY = cfg.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || "";
export const configured = !!(SUPABASE_URL && KEY);

export const supabase: SupabaseClient = createClient(SUPABASE_URL || "http://localhost", KEY || "missing", {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "pokladna-cestovky-auth" },
});

/** Volání edge funkce; vrací JSON i při chybovém HTTP kódu. */
export async function callFunction<T = any>(name: string, body: unknown): Promise<T & { error?: string }> {
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${token || KEY}` },
      body: JSON.stringify(body ?? {}),
    });
    const txt = await res.text();
    try { return JSON.parse(txt); } catch { return { error: `HTTP ${res.status}: ${txt.slice(0, 200)}` } as any; }
  } catch (e: any) {
    return { error: "Síťová chyba: " + (e?.message || e), network: true } as any;
  }
}

export function errMsg(e: unknown): string {
  if (!e) return "";
  if (typeof e === "string") return e;
  const m = (e as any).message || (e as any).error_description || (e as any).error;
  return String(m || e);
}
