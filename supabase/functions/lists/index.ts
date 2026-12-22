// Diverse Universe — shared lists. The rules and actions are in lists.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { handleList } from "./lists.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const isToken = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(v);
const newToken = () => { const b = new Uint8Array(18); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
async function ownerFrom(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const { data, error } = await db.auth.getUser(auth.slice(7));
  return error || !data?.user ? null : data.user.id;
}
let vapid: any = null;
async function pushConfig() {
  if (!vapid) {
    const { data } = await db.rpc("get_push_config");
    if (!data?.vapid_private) return null;
    webpush.setVapidDetails(data.subject, data.vapid_public, data.vapid_private);
    vapid = data;
  }
  return vapid;
}
const vapidPublic = async () => (await pushConfig())?.vapid_public || "";
async function push(subs: { endpoint: string; p256dh: string; auth: string }[], payload: Record<string, unknown>) {
  const gone: string[] = [];
  if (!(await pushConfig())) return gone;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: "normal", timeout: 8000 }); }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) gone.push(s.endpoint); else console.error("push failed", code || (e as Error).message); }
  }));
  return gone;
}
// Lets the answer go back straight away while the alert is still being sent
const later = (p: Promise<unknown>) => { const rt = (globalThis as any).EdgeRuntime; if (rt?.waitUntil) { rt.waitUntil(p); return; } return p; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  try {
    return (await handleList(String(body?.action || ""), body, req, { db, json, clip, newToken, isToken, ownerFrom, vapidPublic, push, later })) || json({ error: "bad_action" }, 400);
  } catch (e) {
    console.error("lists failed", (e as Error).message);
    return json({ error: "failed" }, 500);
  }
});
