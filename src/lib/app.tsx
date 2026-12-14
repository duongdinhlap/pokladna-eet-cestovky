import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { configured, supabase } from "./supabase";
import type { AppRole, Branch, Service, Settings } from "./types";

interface AppState {
  ready: boolean;
  session: Session | null;
  roles: AppRole[];
  isStaff: boolean;
  isAdmin: boolean;
  settings: Settings | null;
  branches: Branch[];
  services: Service[];
  branch: Branch | null;
  setBranchId: (id: string) => void;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AppState>(null as unknown as AppState);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!configured);
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [branchId, setBranchIdState] = useState<string>(() => localStorage.getItem("pokladna-branch") || "");

  const load = useCallback(async (s: Session | null) => {
    if (!s) { setRoles([]); setSettings(null); setBranches([]); setServices([]); return; }
    const [r, st, br, sv] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", s.user.id),
      supabase.from("settings").select("*").eq("id", 1).maybeSingle(),
      supabase.from("branches").select("*").order("sort_order"),
      supabase.from("services").select("*").order("sort_order"),
    ]);
    setRoles(((r.data || []) as { role: AppRole }[]).map((x) => x.role));
    setSettings((st.data as Settings) || null);
    setBranches((br.data as Branch[]) || []);
    setServices(((sv.data as Service[]) || []).map((x) => ({ ...x, default_price: Number(x.default_price) })));
  }, []);

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await load(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      setSession(s);
      if (ev === "SIGNED_IN" || ev === "SIGNED_OUT" || ev === "USER_UPDATED") setTimeout(() => load(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const signOut = useCallback(async () => { await supabase.auth.signOut(); }, []);

  // automatické odhlášení po nečinnosti (náhrada PINu z původní pokladny)
  const last = useRef(Date.now());
  useEffect(() => {
    const mins = settings?.idle_logout_minutes || 0;
    if (!session || !mins) return;
    const bump = () => { last.current = Date.now(); };
    const evs = ["pointerdown", "keydown", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => { if (Date.now() - last.current > mins * 60000) signOut(); }, 15000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t); };
  }, [session, settings?.idle_logout_minutes, signOut]);

  const active = branches.filter((b) => b.active);
  const branch = active.find((b) => b.id === branchId) || active[0] || null;
  const setBranchId = (id: string) => { localStorage.setItem("pokladna-branch", id); setBranchIdState(id); };
  const isAdmin = roles.includes("admin");
  const isStaff = isAdmin || roles.includes("staff");

  return (
    <Ctx.Provider value={{ ready, session, roles, isStaff, isAdmin, settings, branches, services, branch, setBranchId,
      reload: () => load(session), signOut }}>
      {children}
    </Ctx.Provider>
  );
}
