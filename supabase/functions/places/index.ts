// Diverse Universe: shop search for Errand run. The rules are in places.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handlePlaces } from "./places.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const deps = {
  key: Deno.env.get("GOOGLE_PLACES_KEY") || "", fetch,
  allowed: async (user: string) => { const { data } = await db.from("app_config").select("value").eq("key", "errand_users").maybeSingle(); return data?.value === "all" || (Array.isArray(data?.value) && data.value.includes(user)); },
  take: async (p_user: string, p_n: number) => { const { data, error } = await db.rpc("take_place_lookups", { p_user, p_n }); if (error) throw new Error(error.message); return String(data); },
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const body = await req.json(), auth = req.headers.get("authorization") || "";
    const { data } = auth.startsWith("Bearer ") ? await db.auth.getUser(auth.slice(7)) : { data: null };
    const r = await handlePlaces(body, data?.user?.id || null, deps);
    return json(r.body, r.status);
  } catch (e) { console.error("places failed", (e as Error).message); return json({ error: "failed" }, 500); }
});
