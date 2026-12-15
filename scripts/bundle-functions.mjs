// Sloučí každou edge funkci do jednoho souboru pro vložení v Supabase Dashboard
// (Edge Functions → Deploy a new function → Via Editor). Výstup: supabase/dashboard/<funkce>.ts
// Spuštění: node scripts/bundle-functions.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const F = "supabase/functions";
const deps = { "node-forge": "npm:node-forge@1.4.4", "@supabase/supabase-js": "npm:@supabase/supabase-js@2.120.0" };
const parts = {
  "eet-send": ["_shared/eet.ts", "_shared/http.ts", "_shared/certs.ts", "eet-send/handler.ts"],
  "eet-diagnostics": ["_shared/eet.ts", "_shared/http.ts", "_shared/certs.ts", "eet-diagnostics/handler.ts"],
  "admin-users": ["_shared/http.ts", "admin-users/handler.ts"],
};
mkdirSync("supabase/dashboard", { recursive: true });
for (const [name, files] of Object.entries(parts)) {
  let out = `// ${name} – JEDEN SOUBOR pro Supabase Dashboard (vygenerováno scripts/bundle-functions.mjs, needitovat ručně).\n` +
    `// Zdrojový kód: supabase/functions/. Tajné proměnné viz README.\n// deno-lint-ignore-file no-explicit-any\n`;
  for (const f of files) {
    let src = readFileSync(`${F}/${f}`, "utf8")
      .split("\n").filter((l) => !/^import .* from "\.\.?\//.test(l) && !/deno-lint-ignore-file/.test(l)).join("\n");
    for (const [k, v] of Object.entries(deps)) src = src.replaceAll(`from "${k}"`, `from "${v}"`);
    out += `\n// ===== ${f} =====\n` + src;
  }
  out += `\nDeno.serve(makeHandler((k) => Deno.env.get(k)));\n`;
  writeFileSync(`supabase/dashboard/${name}.ts`, out);
  console.log("supabase/dashboard/" + name + ".ts", out.length, "B");
}
