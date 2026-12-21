// Shared lists and projects: something the owner keeps in the app, shared with one person by email.
// The person opens one lasting link on diverseuniverse.org/l. The first time on a device they type a
// 6-digit code we email them, then that device keeps a private key that opens everything this owner shares with that email. Anyone else with the link sees nothing.
// Only this function touches shared_lists, list_guest_codes, list_guest_devices and list_outbox (service role, RLS on, no policies).

const MAIL_WORKER = "https://du-mail.lawton1964.workers.dev/";
const PAGE = "https://diverseuniverse.org/l";
const WHO = ["me", "them", ""];
const MAX_ITEMS = 200;
const MAX_STEPS = 30;
const goodDate = (v: unknown) => { const s = String(v ?? ""); const t = /^20\d{2}-\d{2}-\d{2}$/.test(s) ? new Date(s + "T00:00:00Z") : null; return t && !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s ? s : ""; };
const sayDate = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

type Deps = {
  db: any;
  json: (b: unknown, s?: number) => Response;
  clip: (v: unknown, n: number) => string;
  newToken: () => string;
  isToken: (v: unknown) => boolean;
  ownerFrom: (req: Request) => Promise<string | null>;
  pushOwner: (owner: string, payload: Record<string, unknown>) => Promise<void>;
};

const isEmail = (v: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(v);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const mask = (e: string) => { const [u, d] = e.split("@"); return `${u.slice(0, 1)}•••@${d}`; };
async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function longToken() {
  const b = new Uint8Array(30); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const sixDigits = () => { const b = new Uint32Array(1); crypto.getRandomValues(b); return String(b[0] % 1000000).padStart(6, "0"); };

function mailHtml(heading: string, lines: string[], button?: { href: string; label: string }, big?: string) {
  return `<!doctype html><html><body style="margin:0;background:#FFF2EF;font-family:Helvetica,Arial,sans-serif;color:#15223C">
<div style="max-width:480px;margin:0 auto;padding:32px 24px">
<p style="margin:0 0 18px;font-weight:700;font-size:15px">Diverse Universe</p>
<div style="background:#FFA898;border-radius:22px;padding:28px 24px">
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.2">${esc(heading)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;font-size:16px;line-height:1.5">${esc(l)}</p>`).join("")}
${big ? `<p style="margin:14px 0 6px;font-size:38px;font-weight:800;letter-spacing:8px">${esc(big)}</p>` : ""}
${button ? `<p style="margin:18px 0 0"><a href="${esc(button.href)}" style="display:inline-block;background:#15223C;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:14px">${esc(button.label)}</a></p>` : ""}
</div>
<p style="margin:18px 0 0;font-size:13px;color:#4A556B">Not expecting this? You can ignore it. Questions: diverseuniverse.app@gmail.com</p>
</div></body></html>`;
}
async function sendMail(db: any, to: string, subject: string, text: string, html: string) {
  const id = longToken();
  const { error } = await db.from("list_outbox").insert({ id, to_email: to, subject, text_body: text, html_body: html });
  if (error) return false;
  try {
    const r = await fetch(MAIL_WORKER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    return r.ok;
  } catch { return false; }
}
async function sendInvite(d: Deps, row: any) {
  const from = row.from_name || "Someone";
  const link = `${PAGE}#${row.token}`;
  const what = row.kind === "project" ? "project" : "list";
  return sendMail(d.db, row.guest_email, `${from} shared “${row.name}” with you`,
    `${from} shared the ${what} "${row.name}" with you in Diverse Universe.\n\nOpen it here: ${link}\n\nThe first time, we'll email you a short code to check it's you. No app or account needed.`,
    mailHtml(`${from} shared “${row.name}” with you`, [what === "project" ? "See the steps, take some on and tick them off. No app or account needed." : "Add things, tick them off and send messages. No app or account needed.", "The first time you open it, we’ll email you a short code to check it’s you."], { href: link, label: `Open the ${what}` }));
}

const newId = (p: string) => p + crypto.randomUUID().replace(/-/g, "").slice(0, 14);
const cleanSteps = (list: any) => (Array.isArray(list) ? list : []).slice(0, MAX_STEPS).map((s: any) => ({ id: String(s?.id || newId("s")).slice(0, 40), text: String(s?.text || "").trim().slice(0, 120), done: !!s?.done })).filter((s: any) => s.text);
function cleanItems(list: any[]) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_ITEMS).map((x: any) => ({
    id: String(x?.id || "").slice(0, 40), text: String(x?.text || "").trim().slice(0, 160), who: WHO.includes(x?.who) ? x.who : "",
    done: !!x?.done, by: x?.by === "them" ? "them" : "me", at: String(x?.at || "").slice(0, 30), doneBy: x?.doneBy === "them" ? "them" : x?.doneBy === "me" ? "me" : "",
    due: goodDate(x?.due), flag: !!x?.flag, talk: x?.talk === "them" ? "them" : x?.talk === "me" ? "me" : "", steps: cleanSteps(x?.steps),
  })).filter((x) => x.id && x.text);
}
const shapeForOwner = (r: any) => ({ token: r.token, kind: r.kind || "list", emoji: r.emoji || "", name: r.name, from_name: r.from_name, guest_name: r.guest_name, guest_email: r.guest_email, items: r.items, notes: r.notes, log: r.log, updated_at: r.updated_at });
const shapeForGuest = (r: any) => ({ t: r.token, kind: r.kind || "list", emoji: r.emoji || "", name: r.name, from: r.from_name, me: r.guest_name, items: r.items, notes: r.notes.slice(-60), updated_at: r.updated_at });

// One change to a list. `by` is "me" (the owner) or "them" (the person it's shared with).
function apply(row: any, op: any, by: "me" | "them", clip: Deps["clip"]) {
  const items = cleanItems(row.items);
  const notes = Array.isArray(row.notes) ? row.notes : [];
  const at = new Date().toISOString();
  const find = (id: unknown) => items.find((x) => x.id === String(id));
  const theirName = row.guest_name || "They";
  let line = "";
  switch (op?.type) {
    case "add": {
      // A project step from the owner's app keeps the id it already has there
      if (by === "me" && op.id !== undefined) {
        const id = String(op.id); const t = clip(op.text, 160);
        if (!/^[A-Za-z0-9_-]{3,40}$/.test(id) || !t || find(id) || items.length >= MAX_ITEMS) return null;
        items.push({ id, text: t, who: WHO.includes(op.who) ? op.who : "", done: !!op.done, by, at, doneBy: op.done ? "me" : "", due: goodDate(op.due), flag: !!op.flag, talk: op.talk ? "me" : "", steps: [] });
        line = `added ${clip(t, 60)}`; break;
      }
      const texts = String(op.text || "").split(/\n|,|;/).map((t) => t.trim()).filter(Boolean).slice(0, 30);
      if (!texts.length || items.length + texts.length > MAX_ITEMS) return null;
      for (const t of texts) items.push({ id: "i" + crypto.randomUUID().replace(/-/g, "").slice(0, 14), text: clip(t.charAt(0).toUpperCase() + t.slice(1), 160), who: by === "them" ? (op.who === "" ? "" : "them") : (WHO.includes(op.who) ? op.who : ""), done: false, by, at, doneBy: "", due: goodDate(op.due), flag: !!op.flag, talk: "", steps: texts.length === 1 ? cleanSteps(op.steps) : [] });
      line = `added ${texts.length === 1 ? clip(texts[0], 60) : texts.length + " things"}`;
      break;
    }
    case "tick": {
      const it = find(op.id); if (!it) return null;
      it.done = !!op.done; it.doneBy = it.done ? by : "";
      line = `${it.done ? "ticked" : "unticked"} ${clip(it.text, 60)}`;
      break;
    }
    case "accept": {
      const it = find(op.id); if (!it || by !== "them") return null;
      it.who = "them"; line = `will do ${clip(it.text, 60)}`;
      break;
    }
    case "assign": {
      const it = find(op.id); if (!it || by !== "me" || !WHO.includes(op.who)) return null;
      it.who = op.who; break;
    }
    // Either person can change the words, the date, the priority flag or who is doing it. Only what was sent is changed.
    case "edit": {
      const it = find(op.id); if (!it) return null;
      const said: string[] = [];
      const was = it.text;
      if (op.text !== undefined) { const t = clip(op.text, 160); if (!t) return null; if (t !== it.text) { it.text = t; said.push(`changed ${clip(was, 50)} to ${clip(t, 50)}`); } }
      if (op.due !== undefined) { const due = goodDate(op.due); if (op.due && !due) return null; if (due !== it.due) { it.due = due; said.push(due ? `set ${clip(it.text, 50)} for ${sayDate(due)}` : `took the date off ${clip(it.text, 50)}`); } }
      if (op.flag !== undefined && !!op.flag !== it.flag) { it.flag = !!op.flag; said.push(it.flag ? `made ${clip(it.text, 50)} a priority` : `took the priority off ${clip(it.text, 50)}`); }
      if (op.who !== undefined) { if (!WHO.includes(op.who)) return null; if (op.who !== it.who) { it.who = op.who; const n = op.who === "me" ? row.from_name || "the owner" : op.who === "them" ? row.guest_name || "the other person" : "anyone"; said.push(`put ${n} on ${clip(it.text, 50)}`); } }
      // "To discuss" remembers who raised it. Either person can clear it
      let talk = "";
      if (op.talk !== undefined && !!op.talk !== !!it.talk) { it.talk = op.talk ? by : ""; talk = it.talk ? `marked ${clip(it.text, 50)} to discuss` : `marked ${clip(it.text, 50)} as sorted`; }
      line = talk || (said.length > 1 ? `updated ${clip(it.text, 60)}` : said[0] || "");
      break;
    }
    // Steps inside a task. Either person can add, tick or remove them.
    case "step_add": {
      const it = find(op.id); if (!it) return null;
      const texts = String(op.text || "").split(/\n|,|;/).map((t) => t.trim()).filter(Boolean);
      if (!texts.length || it.steps.length + texts.length > MAX_STEPS) return null;
      for (const t of texts) it.steps.push({ id: newId("s"), text: clip(t.charAt(0).toUpperCase() + t.slice(1), 120), done: false });
      line = `added ${texts.length === 1 ? "a step" : texts.length + " steps"} to ${clip(it.text, 60)}`;
      break;
    }
    case "step_tick": {
      const it = find(op.id); const s = it?.steps.find((x: any) => x.id === String(op.step)); if (!it || !s) return null;
      s.done = !!op.done; line = `${s.done ? "ticked" : "unticked"} ${clip(s.text, 40)} in ${clip(it.text, 40)}`;
      break;
    }
    case "step_remove": {
      const it = find(op.id); if (!it || !it.steps.some((x: any) => x.id === String(op.step))) return null;
      it.steps = it.steps.filter((x: any) => x.id !== String(op.step)); break;
    }
    // The person it's shared with can only remove things they added themselves.
    case "remove": {
      const i = items.findIndex((x) => x.id === String(op.id)); if (i < 0 || (by !== "me" && items[i].by !== "them")) return null;
      if (by === "them") line = `removed ${clip(items[i].text, 60)}`;
      items.splice(i, 1); break;
    }
    case "clear_done": { if (by !== "me") return null; for (let i = items.length - 1; i >= 0; i--) if (items[i].done) items.splice(i, 1); break; }
    case "rename": { const n = clip(op.name, 80); if (!n || by !== "me") return null; row.name = n; break; }
    case "note": {
      const t = clip(op.text, 600); if (!t) return null;
      const it = op.item_id ? find(op.item_id) : null;
      notes.push({ id: "n" + crypto.randomUUID().replace(/-/g, "").slice(0, 14), item_id: it ? it.id : "", text: t, by, at });
      if (notes.length > 200) notes.splice(0, notes.length - 200);
      line = it ? `on ${clip(it.text, 40)}: “${clip(t, 80)}”` : `“${clip(t, 90)}”`;
      break;
    }
    default: return null;
  }
  const log = Array.isArray(row.log) ? row.log : [];
  if (line) { log.push({ by, text: line, at }); if (log.length > 30) log.splice(0, log.length - 30); }
  return { patch: { items, notes, log, name: row.name, updated_at: at }, line: line ? `${by === "them" ? theirName : row.from_name || "You"} ${line}` : "" };
}

// Several changes from the owner's app at once (projects). One that no longer fits, like editing something just removed, is skipped.
function applyMany(row: any, ops: any[], clip: Deps["clip"]) {
  let r = row, last: any = null;
  for (const op of ops.slice(0, 400)) { const res = apply(r, op, "me", clip); if (res) { last = res; r = { ...r, ...res.patch }; } }
  return last || { patch: { updated_at: new Date().toISOString() }, line: "" };
}

export async function handleList(action: string, body: any, req: Request, d: Deps): Promise<Response | null> {
  if (!action.startsWith("list_")) return null;
  const { db, json, clip } = d;
  const getRow = async (token: unknown) => {
    if (!d.isToken(token)) return null;
    const { data } = await db.from("shared_lists").select("*").eq("token", token).maybeSingle();
    return data && !data.revoked ? data : null;
  };
  // Save a change without losing one made at the same moment: only write if nobody changed the list since we read it, else read again and redo.
  const commit = async (first: any, op: any, by: "me" | "them") => {
    let row = first;
    for (let i = 0; i < 6 && row; i++) {
      const res = by === "me" && Array.isArray(op?.ops) ? applyMany(row, op.ops, clip) : apply(row, op, by, clip);
      if (!res) return { bad: true } as const;
      const { data, error } = await db.from("shared_lists").update(res.patch).eq("token", row.token).eq("updated_at", row.updated_at).select("token");
      if (error) return { failed: true } as const;
      if (data && data.length) return { row: { ...row, ...res.patch }, line: res.line } as const;
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
      row = await getRow(row.token);
    }
    return { failed: true } as const;
  };

  /* ---------- The person it's shared with (link + their device key) ---------- */
  if (action === "list_hello" || action === "list_code" || action === "list_verify" || action === "list_page" || action === "list_home" || action === "list_guest_op") {
    const row = await getRow(body.token);
    if (!row || !row.guest_email) return json({ error: "not_found" }, 404);
    if (action === "list_hello") return json({ from: row.from_name, email_hint: mask(row.guest_email) });

    if (action === "list_code") {
      const now = Date.now();
      const { data: c } = await db.from("list_guest_codes").select("*").eq("list_token", row.token).maybeSingle();
      if (c && now - new Date(c.sent_at).getTime() < 45000) return json({ error: "wait" }, 429);
      let sends = 1, hourStart = new Date().toISOString();
      if (c && now - new Date(c.hour_start).getTime() < 3600000) { sends = c.sends_hour + 1; hourStart = c.hour_start; }
      if (sends > 6) return json({ error: "too_many" }, 429);
      const code = sixDigits();
      await db.from("list_guest_codes").upsert({ list_token: row.token, code_hash: await sha(row.token + ":" + code), expires_at: new Date(now + 15 * 60000).toISOString(), tries: 0, sent_at: new Date().toISOString(), sends_hour: sends, hour_start: hourStart });
      const ok = await sendMail(db, row.guest_email, `Your code for “${row.name}”: ${code}`, `Your code to open "${row.name}" is ${code}. It works for 15 minutes.`, mailHtml(`Your code for “${row.name}”`, ["Type this on the page to open the list. It works for 15 minutes."], undefined, code));
      return ok ? json({ ok: true, email_hint: mask(row.guest_email) }) : json({ error: "send_failed" }, 502);
    }

    if (action === "list_verify") {
      const code = String(body.code || "").replace(/\D/g, "");
      const { data: c } = await db.from("list_guest_codes").select("*").eq("list_token", row.token).maybeSingle();
      if (!c || new Date(c.expires_at).getTime() < Date.now() || c.tries >= 5) return json({ error: "expired" }, 410);
      if (code.length !== 6 || (await sha(row.token + ":" + code)) !== c.code_hash) {
        await db.from("list_guest_codes").update({ tries: c.tries + 1 }).eq("list_token", row.token);
        return json({ error: "wrong", left: Math.max(0, 4 - c.tries) }, 400);
      }
      await db.from("list_guest_codes").delete().eq("list_token", row.token);
      const key = longToken();
      await db.from("list_guest_devices").insert({ key_hash: await sha(key), list_token: row.token, owner: row.owner, guest_email: row.guest_email });
      return json({ key, list: shapeForGuest(row) });
    }

    // Everything else needs this device's key
    const key = String(body.key || "");
    const { data: dev } = key.length >= 30 ? await db.from("list_guest_devices").select("key_hash,owner,guest_email").eq("key_hash", await sha(key)).maybeSingle() : { data: null };
    // The key proves one email to one owner. It opens only what that owner shares with that same email.
    if (!dev || dev.owner !== row.owner || dev.guest_email !== row.guest_email) return json({ error: "locked", email_hint: mask(row.guest_email), from: row.from_name }, 401);
    await db.from("list_guest_devices").update({ last_seen: new Date().toISOString() }).eq("key_hash", dev.key_hash);
    if (action === "list_page") return json({ list: shapeForGuest(row) });
    if (action === "list_home") {
      const { data } = await db.from("shared_lists").select("*").eq("owner", row.owner).eq("guest_email", row.guest_email).eq("revoked", false).order("created_at", { ascending: true }).limit(80);
      return json({ lists: (data || []).map(shapeForGuest) });
    }

    const res = await commit(row, body.op, "them");
    if ("bad" in res) return json({ error: "bad_op" }, 400);
    if ("failed" in res) return json({ error: "failed" }, 500);
    if (res.line) await d.pushOwner(row.owner, { title: row.name, body: clip(res.line, 140), url: row.kind === "project" ? "./?project=" + row.token : "./?plans=shared", tag: "list-" + row.token });
    return json({ list: shapeForGuest(res.row) });
  }

  /* ---------- You (signed in) ---------- */
  const owner = await d.ownerFrom(req);
  if (!owner) return json({ error: "not_signed_in" }, 401);
  // When someone no longer has anything shared with them by this owner, their devices are forgotten
  const forgetDevices = async (email: string) => {
    if (!email) return;
    const { count } = await db.from("shared_lists").select("token", { count: "exact", head: true }).eq("owner", owner).eq("guest_email", email).eq("revoked", false);
    if (!count) await db.from("list_guest_devices").delete().eq("owner", owner).eq("guest_email", email);
  };
  const mine = async (token: unknown) => { const r = await getRow(token); return r && r.owner === owner ? r : null; };

  if (action === "list_mine") {
    const { data } = await db.from("shared_lists").select("*").eq("owner", owner).eq("revoked", false).order("created_at", { ascending: true }).limit(80);
    return json({ lists: (data || []).map(shapeForOwner) });
  }
  if (action === "list_create") {
    const name = clip(body.name, 80);
    const email = clip(body.guest_email, 254).toLowerCase();
    if (!name) return json({ error: "no_name" }, 400);
    if (email && !isEmail(email)) return json({ error: "bad_email" }, 400);
    const kind = body.kind === "project" ? "project" : "list";
    const { count } = await db.from("shared_lists").select("token", { count: "exact", head: true }).eq("owner", owner).eq("kind", kind).eq("revoked", false);
    if ((count || 0) >= 40) return json({ error: "too_many" }, 429);
    const row = { token: longToken(), owner, kind, emoji: clip(body.emoji, 8), name, from_name: clip(body.from_name, 40), guest_name: clip(body.guest_name, 40), guest_email: email, items: cleanItems(body.items), notes: [], log: [] };
    const { data: made, error } = await db.from("shared_lists").insert(row).select("*").single();
    if (error) return json({ error: "failed" }, 500);
    const sent = email ? await sendInvite(d, row) : false;
    return json({ list: shapeForOwner(made), sent });
  }
  const row = await mine(body.token);
  if (!row) return json({ error: "not_found" }, 404);

  if (action === "list_op") {
    const res = await commit(row, body.op, "me");
    if ("bad" in res) return json({ error: "bad_op" }, 400);
    if ("failed" in res) return json({ error: "failed" }, 500);
    return json({ list: shapeForOwner(res.row) });
  }
  if (action === "list_invite") {
    // Share with someone (new or the same person again). A new email locks out every device that had it.
    const email = clip(body.guest_email, 254).toLowerCase();
    if (!isEmail(email)) return json({ error: "bad_email" }, 400);
    const patch: any = { guest_email: email, guest_name: clip(body.guest_name, 40) || row.guest_name, from_name: clip(body.from_name, 40) || row.from_name };
    await db.from("shared_lists").update(patch).eq("token", row.token);
    if (email !== row.guest_email) { await db.from("list_guest_codes").delete().eq("list_token", row.token); await forgetDevices(row.guest_email); }
    const sent = await sendInvite(d, { ...row, ...patch });
    return json({ list: shapeForOwner({ ...row, ...patch }), sent });
  }
  if (action === "list_unshare") {
    await db.from("list_guest_codes").delete().eq("list_token", row.token);
    await db.from("shared_lists").update({ guest_email: "", guest_name: "" }).eq("token", row.token);
    await forgetDevices(row.guest_email);
    return json({ list: shapeForOwner({ ...row, guest_email: "", guest_name: "" }) });
  }
  if (action === "list_delete") {
    await db.from("shared_lists").update({ revoked: true, guest_email: "" }).eq("token", row.token);
    await forgetDevices(row.guest_email);
    return json({ ok: true });
  }
  return json({ error: "bad_action" }, 400);
}
