import { makeHandler } from "./handler.ts";
Deno.serve(makeHandler((k) => Deno.env.get(k)));
