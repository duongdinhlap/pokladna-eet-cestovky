// Společné pomocné funkce pro edge funkce (CORS, JSON odpovědi, ověření uživatele a role).
// deno-lint-ignore-file no-explicit-any
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type EnvGet = (k: string) => string | undefined;

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" } });
}

export function serviceClient(env: EnvGet): SupabaseClient {
  return createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Ověří JWT volajícího a vrátí jeho id a role. Bez role staff/admin vrátí null. */
export async function requireStaff(req: Request, db: SupabaseClient, needAdmin = false) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: roles } = await db.from("user_roles").select("role").eq("user_id", data.user.id);
  const list = (roles || []).map((r: any) => r.role as string);
  const ok = needAdmin ? list.includes("admin") : list.includes("admin") || list.includes("staff");
  return ok ? { id: data.user.id, email: data.user.email, roles: list } : null;
}
