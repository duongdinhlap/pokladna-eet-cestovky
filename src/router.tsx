import { createHashHistory, createRootRoute, createRoute, createRouter, Navigate } from "@tanstack/react-router";
import { Layout } from "./components/Layout";
import { AuthPage } from "./pages/Auth";
import { PokladnaPage } from "./pages/Pokladna";
import { UctenkaPage } from "./pages/Uctenka";
import { PrehledPage } from "./pages/Prehled";
import { NastaveniPage } from "./pages/Nastaveni";

const root = createRootRoute({ component: Layout });
const index = createRoute({ getParentRoute: () => root, path: "/", component: () => <Navigate to="/pokladna" /> });
const auth = createRoute({ getParentRoute: () => root, path: "/auth", component: AuthPage });
const pokladna = createRoute({ getParentRoute: () => root, path: "/pokladna", component: PokladnaPage });
export const uctenka = createRoute({
  getParentRoute: () => root, path: "/uctenka/$id", component: UctenkaPage,
  validateSearch: (s: Record<string, unknown>): { new?: number } => (s.new ? { new: 1 } : {}),
});
const prehled = createRoute({ getParentRoute: () => root, path: "/prehled", component: PrehledPage });
const nastaveni = createRoute({ getParentRoute: () => root, path: "/nastaveni", component: NastaveniPage });

// hash historie: funguje na GitHub Pages bez serverového přesměrování
export const router = createRouter({
  routeTree: root.addChildren([index, auth, pokladna, uctenka, prehled, nastaveni]),
  history: createHashHistory(),
  defaultNotFoundComponent: () => <Navigate to="/pokladna" />,
});

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}
