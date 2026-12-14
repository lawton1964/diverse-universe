// Diverse Universe — one reply page per person.
// You send tasks or projects to someone without the app. Each person gets one page that
// always shows everything still open from you. They tick steps, mark Done / Need more time /
// Can't do it, add notes, and tap Send back once. Replies flow back into your app.
// They can also ask you for something new (a suggestion you approve before it's added).
// Photos can go both ways. They live in a private bucket and are only ever shown through short-lived signed links.
// Only this function touches share_people and shared_links (service role, RLS on, no policies).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const DAY = 86400000;
const BUCKET = "share-photos";
const MAX_PHOTOS = 4;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isToken = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(v);
const nameKey = (n: string) => n.toLowerCase().replace(/\s+/g, " ").trim();

function newToken() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// A page stays open 30 days from the last thing you sent, or a week past the latest due date
function expiryFor(due: string, from = Date.now()) {
  let t = from + 30 * DAY;
  if (isDate(due)) t = Math.max(t, new Date(due + "T23:59:59Z").getTime() + 7 * DAY);
  return t;
}
const live = (row: any) => row && !row.revoked && new Date(row.expires_at).getTime() > Date.now();

// Only photo paths inside the right folder are accepted
function cleanPhotos(list: unknown, prefix: string) {
  return (Array.isArray(list) ? list : []).map(String)
    .filter((x) => x.startsWith(prefix) && /^[A-Za-z0-9/_-]+\.(jpg|png|webp)$/.test(x) && !x.includes(".."))
    .slice(0, MAX_PHOTOS);
}
async function viewUrls(paths: string[], secs = 86400) {
  if (!paths.length) return [];
  const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, secs);
  return (data || []).map((d: any) => d.signedUrl).filter(Boolean);
}
async function uploadSlot(path: string) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return null;
  return { path, url: data.signedUrl };
}

function cleanPayload(kind: string, p: any, owner = "") {
  const steps = (Array.isArray(p?.steps) ? p.steps : []).slice(0, 40)
    .map((s: any) => ({ id: clip(s?.id, 60), text: clip(s?.text, 160), done: !!s?.done }))
    .filter((s: any) => s.id && s.text);
  return { kind, title: clip(p?.title, 160), due: isDate(p?.due) ? p.due : "", message: clip(p?.message, 600), steps, group: cleanGroup(p?.group), photos: owner ? cleanPhotos(p?.photos, `${owner}/s/`) : [] };
}
// The project or goal something belongs to, so replies and requests file in the right place
function cleanGroup(g: any) {
  if (!g || !["project", "goal"].includes(g.kind)) return null;
  const id = clip(g.id, 80); const name = clip(g.name, 80);
  return id && name ? { kind: g.kind, id, name } : null;
}

async function ownerFrom(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const { data, error } = await db.auth.getUser(auth.slice(7));
  if (error || !data?.user) return null;
  return data.user.id;
}

let vapidReady = false;
async function pushOwner(owner: string, payload: Record<string, unknown>) {
  try {
    if (!vapidReady) {
      const { data } = await db.rpc("get_push_config");
      if (!data?.vapid_private) return;
      webpush.setVapidDetails(data.subject, data.vapid_public, data.vapid_private);
      vapidReady = true;
    }
    const { data: subs } = await db.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", owner);
    for (const s of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: "normal" });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }
  } catch (e) {
    console.error("reply push failed", (e as Error).message);
  }
}

async function openItems(personToken: string) {
  const { data } = await db.from("shared_links").select("token,kind,payload,reply,reply_count,created_at").eq("person_token", personToken).eq("closed", false).neq("kind", "suggest").order("created_at", { ascending: true }).limit(60);
  return data || [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const action = String(body?.action || "");

  /* ---------- The person's page (no account; the link is the key) ---------- */
  if (action === "page" || action === "reply" || action === "suggest" || action === "reply_photo") {
    if (!isToken(body.token)) return json({ error: "not_found" }, 404);
    const { data: person } = await db.from("share_people").select("*").eq("token", body.token).maybeSingle();
    if (!person) return json({ error: "not_found" }, 404);
    if (!live(person)) return json({ error: "closed", from: person.from_name }, 410);

    const theirFolder = `${person.owner}/r/${person.token}/`;
    if (action === "page") {
      const items = await openItems(person.token);
      const out = [];
      for (const r of items) {
        const photo_urls = await viewUrls(r.payload?.photos || []);
        const reply = r.reply ? { ...r.reply, photo_urls: await viewUrls(r.reply.photos || []) } : r.reply;
        out.push({ id: r.token, ...r.payload, photo_urls, reply });
      }
      return json({ name: person.name, from: person.from_name, expires_at: person.expires_at, items: out });
    }

    if (action === "reply_photo") {
      // A one-time upload link for a photo they're sending back
      const { count } = await db.from("shared_links").select("token", { count: "exact", head: true }).eq("person_token", person.token).gt("replied_at", new Date(Date.now() - DAY).toISOString());
      if ((count || 0) >= 60) return json({ error: "too_many" }, 429);
      const slot = await uploadSlot(`${theirFolder}${newToken()}.jpg`);
      return slot ? json(slot) : json({ error: "failed" }, 500);
    }

    if (action === "suggest") {
      // They ask you for something new. It lands in your app as a suggestion; nothing is added until you approve it.
      const title = clip(body.title, 160);
      if (!title) return json({ error: "empty" }, 400);
      const { count } = await db.from("shared_links").select("token", { count: "exact", head: true }).eq("person_token", person.token).eq("kind", "suggest").gt("created_at", new Date(Date.now() - DAY).toISOString());
      if ((count || 0) >= 15) return json({ error: "too_many" }, 429);
      const at = new Date().toISOString();
      const due = isDate(body.due) ? body.due : "";
      const note = clip(body.note, 600);
      // Only a group that's already on their page can be picked
      let group = null;
      const wanted = cleanGroup(body.group);
      if (wanted) {
        const mine = await openItems(person.token);
        if (mine.some((r: any) => r.payload?.group && r.payload.group.kind === wanted.kind && r.payload.group.id === wanted.id)) group = wanted;
      }
      const tok = newToken();
      const { error } = await db.from("shared_links").insert({
        token: tok, owner: person.owner, kind: "suggest", item_id: "sg_" + tok, person_token: person.token, expires_at: person.expires_at, closed: true,
        payload: { kind: "suggest", title, due, message: note, steps: [], group },
        reply: { status: "suggest", note, new_date: due, steps_done: [], photos: cleanPhotos(body.photos, theirFolder), by: person.name, at, group }, replied_at: at, reply_count: 1,
      });
      if (error) return json({ error: "failed" }, 500);
      await pushOwner(person.owner, { title: `${person.name} asked for something`, body: clip(title, 120), url: "#replies", tag: "suggest-" + person.token });
      return json({ ok: true });
    }

    const updates = (Array.isArray(body.items) ? body.items : []).slice(0, 60);
    if (!updates.length) return json({ error: "empty" }, 400);
    const items = await openItems(person.token);
    const byId = new Map(items.map((r: any) => [r.token, r]));
    const at = new Date().toISOString();
    const lines: string[] = [];
    let n = 0;
    for (const u of updates) {
      const row: any = byId.get(String(u?.id));
      if (!row) continue;
      const stepIds = new Set((row.payload?.steps || []).map((s: any) => s.id));
      const status = ["done", "more_time", "cant", "update"].includes(u.status) ? u.status : "update";
      const reply = {
        status,
        note: clip(u.note, 800),
        new_date: status === "more_time" && isDate(u.new_date) ? u.new_date : "",
        steps_done: (Array.isArray(u.steps_done) ? u.steps_done : []).map(String).filter((id: string) => stepIds.has(id)).slice(0, 40),
        photos: cleanPhotos(u.photos, theirFolder),
        by: person.name,
        at,
      };
      if (!reply.note && !reply.steps_done.length && !reply.photos.length && status === "update") continue;
      await db.from("shared_links").update({ reply, replied_at: at, applied_at: null, reply_count: (row.reply_count || 0) + 1 }).eq("token", row.token);
      n++;
      const t = clip(row.payload?.title, 50);
      lines.push(status === "done" ? `Done: ${t}` : status === "more_time" ? `Needs more time: ${t}` : status === "cant" ? `Can't do: ${t}` : `Update: ${t}`);
    }
    if (!n) return json({ error: "empty" }, 400);
    await pushOwner(person.owner, {
      title: n === 1 ? `Reply from ${person.name}` : `${person.name} updated ${n} things`,
      body: lines.slice(0, 3).join(" · ") + (lines.length > 3 ? ` · +${lines.length - 3} more` : ""),
      url: "#replies", tag: "reply-" + person.token,
    });
    return json({ ok: true, count: n });
  }

  /* ---------- You (signed in) ---------- */
  const owner = await ownerFrom(req);
  if (!owner) return json({ error: "not_signed_in" }, 401);

  if (action === "send") {
    // Put a task or project on someone's page (making the page if it's new)
    const name = clip(body.to, 40);
    const itemId = clip(body.item_id, 80);
    const kind = body.kind === "project" ? "project" : "task";
    const payload = cleanPayload(kind, body.payload, owner);
    if (!name || !itemId || !payload.title) return json({ error: "bad_request" }, 400);
    const fromName = clip(body.from, 40);

    const { count } = await db.from("shared_links").select("token", { count: "exact", head: true }).eq("owner", owner).gt("created_at", new Date(Date.now() - DAY).toISOString());
    if ((count || 0) >= 150) return json({ error: "too_many" }, 429);

    const { data: people } = await db.from("share_people").select("*").eq("owner", owner).eq("name_key", nameKey(name)).order("created_at", { ascending: false }).limit(1);
    let person: any = people?.[0];
    const want = expiryFor(payload.due);
    if (!person || person.revoked) {
      // A turned-off page stays dead; they get a fresh link
      person = { token: newToken(), owner, name, name_key: nameKey(name), from_name: fromName, expires_at: new Date(want).toISOString() };
      const { error } = await db.from("share_people").insert(person);
      if (error) return json({ error: "failed" }, 500);
    } else {
      const expires_at = new Date(Math.max(new Date(person.expires_at).getTime(), want)).toISOString();
      await db.from("share_people").update({ expires_at, name, ...(fromName ? { from_name: fromName } : {}) }).eq("token", person.token);
      person.expires_at = expires_at;
    }

    const { data: existing } = await db.from("shared_links").select("token").eq("owner", owner).eq("item_id", itemId).maybeSingle();
    let itemToken = existing?.token;
    if (itemToken) {
      await db.from("shared_links").update({ payload, kind, person_token: person.token, closed: false, revoked: false }).eq("token", itemToken);
    } else {
      itemToken = newToken();
      const { error } = await db.from("shared_links").insert({ token: itemToken, owner, kind, item_id: itemId, payload, person_token: person.token, expires_at: person.expires_at });
      if (error) return json({ error: "failed" }, 500);
    }
    return json({ person_token: person.token, item_token: itemToken, name: person.name, expires_at: person.expires_at });
  }

  if (action === "photo_upload") {
    // A one-time upload link for a photo you're sending with a task
    const slot = await uploadSlot(`${owner}/s/${newToken()}.jpg`);
    return slot ? json(slot) : json({ error: "failed" }, 500);
  }

  if (action === "photo_urls") {
    // Fresh short-lived links to view photos, only from your own folder
    const paths = (Array.isArray(body.paths) ? body.paths : []).map(String)
      .filter((x: string) => x.startsWith(`${owner}/`) && /^[A-Za-z0-9/_-]+\.(jpg|png|webp)$/.test(x) && !x.includes("..")).slice(0, 24);
    const { data } = paths.length ? await db.storage.from(BUCKET).createSignedUrls(paths, 3600) : { data: [] };
    const urls: Record<string, string> = {};
    (data || []).forEach((d: any) => { if (d.signedUrl && d.path) urls[d.path] = d.signedUrl; });
    return json({ urls });
  }

  if (action === "people") {
    const { data: people } = await db.from("share_people").select("token,name,expires_at,revoked,created_at").eq("owner", owner).eq("revoked", false).order("created_at", { ascending: false }).limit(50);
    const out = [];
    for (const p of people || []) {
      const { count } = await db.from("shared_links").select("token", { count: "exact", head: true }).eq("person_token", p.token).eq("closed", false);
      out.push({ token: p.token, name: p.name, expires_at: p.expires_at, open: count || 0, live: live(p) });
    }
    return json({ people: out });
  }

  if (action === "inbox") {
    const { data } = await db.from("shared_links").select("token,kind,item_id,payload,reply,replied_at,applied_at").eq("owner", owner).not("replied_at", "is", null).order("replied_at", { ascending: true }).limit(60);
    const fresh = (data || []).filter((r: any) => !r.applied_at || new Date(r.applied_at) < new Date(r.replied_at));
    return json({ replies: fresh.map((r: any) => ({ token: r.token, kind: r.kind, item_id: r.item_id, title: r.payload?.title, group: r.payload?.group || null, reply: r.reply })) });
  }

  if (action === "ack" || action === "close") {
    const tokens = (Array.isArray(body.tokens) ? body.tokens : []).filter(isToken).slice(0, 60);
    if (tokens.length) {
      const patch = action === "ack" ? { applied_at: new Date().toISOString() } : { closed: true };
      await db.from("shared_links").update(patch).eq("owner", owner).in("token", tokens);
    }
    return json({ ok: true });
  }

  if (action === "extend" || action === "revoke") {
    if (!isToken(body.token)) return json({ error: "not_found" }, 404);
    const { data: p } = await db.from("share_people").select("token,expires_at").eq("owner", owner).eq("token", body.token).maybeSingle();
    if (!p) return json({ error: "not_found" }, 404);
    if (action === "revoke") {
      await db.from("share_people").update({ revoked: true }).eq("token", p.token);
      await db.from("shared_links").update({ closed: true }).eq("person_token", p.token);
      return json({ ok: true });
    }
    const expires_at = new Date(Math.max(new Date(p.expires_at).getTime(), Date.now()) + 30 * DAY).toISOString();
    await db.from("share_people").update({ expires_at }).eq("token", p.token);
    return json({ expires_at });
  }

  return json({ error: "bad_action" }, 400);
});
