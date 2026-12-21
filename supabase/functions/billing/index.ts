// Diverse Universe: web payments with Stripe (cards, Google Pay, Apple Pay).
// Secrets (set in Supabase, never in the app): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET.
// Plans: Base A$2.49 a month, Everything A$5.99 a month. Prices are found by lookup key, and made once if missing.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") || "";
const WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
const APP_URL = "https://app.diverseuniverse.org/";
const OLD_APP_URL = "https://lawton1964.github.io/diverse-universe/";
// After paying, people go back to the address they came from, where they're still signed in
const backTo = (req: Request) => (req.headers.get("origin") === "https://lawton1964.github.io" ? OLD_APP_URL : APP_URL);
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

const PLANS: Record<string, { lookup: string; name: string; cents: number; tier: string }> = {
  base: { lookup: "du_base_monthly_aud", name: "Diverse Universe Base", cents: 249, tier: "base" },
  all: { lookup: "du_everything_monthly_aud", name: "Diverse Universe Everything", cents: 599, tier: "all" },
};
const TIER_BY_LOOKUP: Record<string, string> = { du_base_monthly_aud: "base", du_everything_monthly_aud: "all" };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });

// Stripe's API takes form-encoded bodies with bracketed keys
function form(obj: Record<string, unknown>, prefix = "", out: string[] = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}
// Pinned so a Stripe account upgrade can't change the shape of what we read
const STRIPE_VERSION = "2025-03-31.basil";
async function stripe(path: string, method = "GET", body?: Record<string, unknown>, idem?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${STRIPE_KEY}`,
    "content-type": "application/x-www-form-urlencoded",
    "Stripe-Version": STRIPE_VERSION,
  };
  // Same key twice = Stripe returns the first result, so a double tap can't make two of something
  if (idem) headers["Idempotency-Key"] = idem;
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers,
    body: body ? form(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `stripe ${res.status}`);
  return data;
}

async function priceFor(plan: string) {
  const p = PLANS[plan];
  const found = await stripe(`prices?active=true&lookup_keys[]=${p.lookup}&limit=1`);
  if (found.data?.length) return found.data[0].id;
  const product = await stripe("products", "POST", { name: p.name }, `prod_${p.lookup}`);
  const price = await stripe("prices", "POST", {
    product: product.id, currency: "aud", unit_amount: p.cents, lookup_key: p.lookup,
    recurring: { interval: "month" }, tax_behavior: "inclusive",
  }, `price_${p.lookup}`);
  return price.id;
}

async function userFrom(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const { data, error } = await db.auth.getUser(auth.slice(7));
  if (error || !data?.user) return null;
  return data.user;
}

async function customerFor(user: { id: string; email?: string }) {
  const { data: row } = await db.from("billing_customers").select("*").eq("user_id", user.id).maybeSingle();
  if (row) return row;
  const c = await stripe("customers", "POST", { email: user.email || undefined, metadata: { user_id: user.id } }, `cust_${user.id}`);
  const fresh = { user_id: user.id, stripe_customer_id: c.id, updated_at: new Date().toISOString() };
  await db.from("billing_customers").upsert(fresh);
  return fresh as any;
}

// Signed webhook check: header "t=...,v1=..." and HMAC-SHA256 of "t.payload"
async function verify(payload: string, header: string) {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const t = parts.t, v1 = header.split(",").filter((x) => x.startsWith("v1=")).map((x) => x.slice(3));
  if (!t || !v1.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 600) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return v1.some((s) => s.length === hex.length && [...s].every((c, i) => c === hex[i]));
}

// Turn a Stripe subscription into the app's plan record
async function applySubscription(sub: any) {
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  let userId = sub.metadata?.user_id || "";
  if (!userId) {
    const { data } = await db.from("billing_customers").select("user_id").eq("stripe_customer_id", customer).maybeSingle();
    userId = data?.user_id || "";
  }
  if (!userId) return "no_user";
  const item = sub.items?.data?.[0];
  const lookup = item?.price?.lookup_key || "";
  const tier = TIER_BY_LOOKUP[lookup] || "all";
  const periodEnd = Number(sub.current_period_end || item?.current_period_end || 0);
  const live = ["active", "trialing", "past_due"].includes(sub.status);
  const until = live && periodEnd ? new Date((periodEnd + 3 * 86400) * 1000).toISOString() : new Date().toISOString();
  await db.from("plus_status").upsert({ user_id: userId, plus_until: until, tier, source: "stripe", updated_at: new Date().toISOString() });
  await db.from("billing_customers").update({ stripe_subscription_id: sub.id, status: sub.status, updated_at: new Date().toISOString() }).eq("user_id", userId);
  return "ok";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  /* ---------- Stripe calling us ---------- */
  const sigHeader = req.headers.get("stripe-signature");
  if (sigHeader) {
    if (!WEBHOOK_SECRET || !STRIPE_KEY) return json({ error: "not_configured" }, 503);
    const payload = await req.text();
    if (!(await verify(payload, sigHeader))) return json({ error: "bad_signature" }, 400);
    const event = JSON.parse(payload);
    try {
      // Events can arrive late, twice or out of order, so read the subscription fresh from Stripe
      if (event.type?.startsWith("customer.subscription.")) await applySubscription(await stripe(`subscriptions/${event.data.object.id}`));
      else if (event.type?.startsWith("invoice.") && event.data.object?.parent?.subscription_details?.subscription) await applySubscription(await stripe(`subscriptions/${event.data.object.parent.subscription_details.subscription}`));
      else if (event.type?.startsWith("invoice.") && typeof event.data.object?.subscription === "string") await applySubscription(await stripe(`subscriptions/${event.data.object.subscription}`));
      else if (event.type === "checkout.session.completed" && event.data.object?.subscription) {
        const s = event.data.object;
        const uid = s.client_reference_id;
        if (uid && s.customer) await db.from("billing_customers").upsert({ user_id: uid, stripe_customer_id: s.customer, updated_at: new Date().toISOString() });
        await applySubscription(await stripe(`subscriptions/${s.subscription}`));
      }
    } catch (e) {
      console.error("webhook failed", event.type, (e as Error).message);
      return json({ error: "failed" }, 500);
    }
    return json({ received: true });
  }

  /* ---------- The app calling us (signed in) ---------- */
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const user = await userFrom(req);
  if (!user) return json({ error: "not_signed_in" }, 401);
  if (!STRIPE_KEY) return json({ error: "not_configured" }, 503);

  try {
    if (body.action === "status") {
      const { data } = await db.from("billing_customers").select("status").eq("user_id", user.id).maybeSingle();
      return json({ ready: true, has_plan: ["active", "trialing", "past_due"].includes(data?.status || "") });
    }
    if (body.action === "checkout") {
      const plan = PLANS[body.plan] ? body.plan : "all";
      const cust = await customerFor(user);
      // Already paying? Changing or cancelling happens on Stripe's own page
      let paying = ["active", "trialing", "past_due"].includes(cust.status || "");
      if (!paying) {
        const subs = await stripe(`subscriptions?customer=${cust.stripe_customer_id}&status=all&limit=5`);
        paying = (subs.data || []).some((x: any) => ["active", "trialing", "past_due"].includes(x.status));
      }
      if (paying) {
        const portal = await stripe("billing_portal/sessions", "POST", { customer: cust.stripe_customer_id, return_url: backTo(req) + "?plans=1" });
        return json({ url: portal.url, portal: true });
      }
      const session = await stripe("checkout/sessions", "POST", {
        mode: "subscription",
        customer: cust.stripe_customer_id,
        client_reference_id: user.id,
        line_items: { 0: { price: await priceFor(plan), quantity: 1 } },
        subscription_data: { metadata: { user_id: user.id } },
        allow_promotion_codes: "true",
        success_url: backTo(req) + "?paid=1",
        cancel_url: backTo(req) + "?paid=0",
      });
      return json({ url: session.url });
    }
    // Deleting an account: stop every plan first, so nobody is charged after they've gone
    if (body.action === "close") {
      const { data: row } = await db.from("billing_customers").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
      let stopped = 0;
      if (row?.stripe_customer_id) {
        const subs = await stripe(`subscriptions?customer=${row.stripe_customer_id}&status=all&limit=100`);
        for (const x of subs.data || []) {
          if (["canceled", "incomplete_expired"].includes(x.status)) continue;
          await stripe(`subscriptions/${x.id}`, "DELETE");
          stopped++;
        }
      }
      return json({ ok: true, stopped });
    }
    if (body.action === "portal") {
      const cust = await customerFor(user);
      const portal = await stripe("billing_portal/sessions", "POST", { customer: cust.stripe_customer_id, return_url: backTo(req) + "?plans=1" });
      return json({ url: portal.url });
    }
  } catch (e) {
    console.error("billing failed", body.action, (e as Error).message);
    return json({ error: "stripe_error" }, 502);
  }
  return json({ error: "bad_action" }, 400);
});
