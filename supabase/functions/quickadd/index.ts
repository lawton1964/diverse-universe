// Diverse Universe — add a task from Siri (or any shortcut) without opening the app.
// The person's private link carries their key: .../quickadd?k=KEY&t=the task
// The task waits in voice_inbox until the app next opens or syncs, then becomes a task.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const say = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*", "cache-control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" } });
  const url = new URL(req.url);
  const key = url.searchParams.get("k") || "";
  let text = url.searchParams.get("t") || url.searchParams.get("text") || "";
  if (!text && req.method === "POST") {
    const raw = await req.text().catch(() => "");
    try { const j = JSON.parse(raw); text = String(j.text ?? j.t ?? j.task ?? ""); }
    catch { try { const f = new URLSearchParams(raw); text = f.get("text") || f.get("t") || (raw.includes("=") ? "" : raw); } catch { text = raw; } }
  }
  text = String(text).replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  if (!text) return say("I didn't catch a task. Try again.", 400);
  const { data, error } = await db.rpc("voice_add", { p_key: key, p_text: text });
  if (error) return say("Sorry, that didn't save. Try again in a minute.", 500);
  if (data === "bad_key") return say("This shortcut's link isn't working. Make a new link in Diverse Universe, Settings, Siri and Google.", 401);
  if (data === "too_many") return say("That's the limit for today. Add the rest in the app.", 429);
  if (data !== "ok") return say("I didn't catch a task. Try again.", 400);
  return say(`Added: ${text.charAt(0).toUpperCase() + text.slice(1, 120)}`);
});
