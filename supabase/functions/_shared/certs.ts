// Načtení pokladního certifikátu z tajných proměnných prostředí (nikdy se neposílá do prohlížeče).
//   Ostrý provoz:  EET_CERT_P12_BASE64, EET_CERT_PASSWORD
//   Playground:    EET_PG_CERT_P12_BASE64, EET_PG_CERT_PASSWORD
import { loadCertificate, type Cert, type EetEnv } from "./eet.ts";
import type { EnvGet } from "./http.ts";

const cache = new Map<string, Promise<Cert>>();

export function certVars(env: EetEnv) {
  return env === "production"
    ? { p12: "EET_CERT_P12_BASE64", pass: "EET_CERT_PASSWORD" }
    : { p12: "EET_PG_CERT_P12_BASE64", pass: "EET_PG_CERT_PASSWORD" };
}

export function getCert(envGet: EnvGet, env: EetEnv): Promise<Cert> | null {
  const v = certVars(env);
  const p12 = envGet(v.p12), pass = envGet(v.pass);
  if (!p12 || pass === undefined) return null;
  const key = env + ":" + p12.length + ":" + p12.slice(-16);
  if (!cache.has(key)) {
    const p = loadCertificate(p12, pass);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key)!;
}
