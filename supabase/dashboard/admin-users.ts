// admin-users – JEDEN SOUBOR pro Supabase Dashboard (vygenerováno scripts/bundle-functions.mjs, needitovat ručně).
// Zdrojový kód: supabase/functions/. Tajné proměnné viz README.
// deno-lint-ignore-file no-explicit-any

// ===== _shared/http.ts =====
// Společné pomocné funkce pro edge funkce (CORS, JSON odpovědi, ověření uživatele a role).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";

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

// ===== admin-users/handler.ts =====
// Správa účtů zaměstnanců (jen admin). Veřejná registrace je vypnutá, účty zakládá admin zde.

export function makeHandler(envGet: EnvGet) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    const db = serviceClient(envGet);
    const admin = await requireStaff(req, db, true);
    if (!admin) return json({ error: "Jen pro administrátora." }, 403);
    let b: any = {};
    try { b = await req.json(); } catch { /* */ }
    const role = b.role === "admin" ? "admin" : b.role === "staff" ? "staff" : null;
    switch (b.action) {
      case "list": {
        const { data, error } = await db.auth.admin.listUsers({ perPage: 200 });
        if (error) return json({ error: error.message }, 500);
        const { data: roles } = await db.from("user_roles").select("user_id, role");
        return json({ users: data.users.map((u: any) => ({
          id: u.id, email: u.email, last_sign_in_at: u.last_sign_in_at, banned_until: u.banned_until || null,
          roles: (roles || []).filter((r: any) => r.user_id === u.id).map((r: any) => r.role),
        })) });
      }
      case "create": {
        const email = String(b.email || "").trim().toLowerCase();
        const password = String(b.password || "");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Neplatný e-mail." }, 400);
        if (password.length < 10) return json({ error: "Heslo musí mít aspoň 10 znaků." }, 400);
        if (!role) return json({ error: "Zvolte roli." }, 400);
        const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) return json({ error: error.message }, 400);
        await db.from("user_roles").insert({ user_id: data.user.id, role });
        return json({ ok: true, id: data.user.id });
      }
      case "set_role": {
        const id = String(b.user_id || "");
        if (!role || !id) return json({ error: "Chybí údaje." }, 400);
        if (id === admin.id && role !== "admin") return json({ error: "Sami sobě roli admin odebrat nemůžete." }, 400);
        await db.from("user_roles").delete().eq("user_id", id);
        const { error } = await db.from("user_roles").insert({ user_id: id, role });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      case "set_password": {
        const password = String(b.password || "");
        if (password.length < 10) return json({ error: "Heslo musí mít aspoň 10 znaků." }, 400);
        const { error } = await db.auth.admin.updateUserById(String(b.user_id), { password });
        return error ? json({ error: error.message }, 400) : json({ ok: true });
      }
      case "block": case "unblock": {
        const id = String(b.user_id || "");
        if (id === admin.id) return json({ error: "Sami sebe zablokovat nemůžete." }, 400);
        const { error } = await db.auth.admin.updateUserById(id, { ban_duration: b.action === "block" ? "876000h" : "none" } as any);
        if (error) return json({ error: error.message }, 400);
        if (b.action === "block") await db.from("user_roles").delete().eq("user_id", id);
        return json({ ok: true });
      }
      default: return json({ error: "Neznámá akce." }, 400);
    }
  };
}

Deno.serve(makeHandler((k) => Deno.env.get(k)));
