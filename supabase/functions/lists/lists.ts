// Shared lists and projects: something the owner keeps in the app, shared with one person by email.
// The person opens one lasting link on diverseuniverse.org/l. The first time on a device they type a
// 6-digit code we email them, then that device keeps a private key that opens everything this owner shares with that email. Anyone else with the link sees nothing.
// Someone can also be given single tasks. They get a row of kind "person" (their requests and messages live on it), tasks point to
// them by pid, and their page shows only those tasks: never the list's name, its other tasks, its people or its messages.
// Only this function touches shared_lists, list_guest_codes, list_guest_devices and list_outbox (service role, RLS on, no policies).

const MAIL_WORKER = "https://du-mail.lawton1964.workers.dev/";
const PAGE = "https://diverseuniverse.org/l";
const WHO = ["me", "them", ""];
const MAX_ITEMS = 200;
const MAX_STEPS = 30;
const MAX_ASKS = 20;
const isPid = (v: unknown) => typeof v === "string" && /^p_[a-f0-9]{14}$/.test(v);
const side = (v: any) => v === "them" || v === "me" || isPid(v) ? v : "";
const PERSON_OPS = ["ask", "ask_remove", "ask_no", "ask_take", "note"];
type People = Record<string, { name: string; email: string }>;
const goodDate = (v: unknown) => { const s = String(v ?? ""); const t = /^20\d{2}-\d{2}-\d{2}$/.test(s) ? new Date(s + "T00:00:00Z") : null; return t && !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s ? s : ""; };
const sayDate = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

type Sub = { endpoint: string; p256dh: string; auth: string };
type Deps = {
  db: any;
  json: (b: unknown, s?: number) => Response;
  clip: (v: unknown, n: number) => string;
  newToken: () => string;
  isToken: (v: unknown) => boolean;
  ownerFrom: (req: Request) => Promise<string | null>;
  vapidPublic: () => Promise<string>;
  push: (subs: Sub[], payload: Record<string, unknown>) => Promise<string[]>; // gives back the ones that no longer exist
  later: (p: Promise<unknown>) => void | Promise<unknown>; // carry on after answering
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
/* ---------- Letting people know ----------
   A message (or a request) alerts straight away. Other changes only if they asked for that.
   The words stay off the lock screen unless they turned that on. At night it arrives without a sound. */
const PUSH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;
const goodTz = (v: unknown) => { const t = String(v || "").slice(0, 60); try { new Intl.DateTimeFormat("en-AU", { timeZone: t }); return t || "Australia/Melbourne"; } catch { return "Australia/Melbourne"; } };
export function isQuiet(tz: string, from = "21:30", to = "07:00", now = new Date()) {
  const t = new Intl.DateTimeFormat("en-GB", { timeZone: goodTz(tz), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now), a = from.slice(0, 5), b = to.slice(0, 5);
  return a === b ? false : a < b ? t >= a && t < b : t >= a || t < b;
}
const opsOf = (op: any): any[] => (Array.isArray(op?.ops) ? op.ops : [op || {}]);
const msgIn = (op: any) => opsOf(op).filter((o) => (o?.type === "note" || o?.type === "ask") && o.text).slice(-1)[0] || null;
// Someone typing five quick messages makes one buzz, not five
const inARow = (row: any, by: string) => { const n = (row.notes || []).filter((x: any) => x.by === by).slice(-2); return n.length === 2 && Date.parse(n[1].at) - Date.parse(n[0].at) < 120000; };
function wording(row: any, who: string, op: any, line: string, show: boolean, by: string) {
  const m = msgIn(op), place = row.kind === "person" ? "Tap to read it" : `In ${row.name}`;
  if (!m) return { title: row.kind === "person" ? who : row.name, body: show ? line.slice(0, 140) : `${who} changed something`, renotify: false };
  return { title: m.type === "ask" ? `${who} asked you for something` : `New message from ${who}`, body: show ? String(m.text).trim().slice(0, 140) : place, renotify: !inARow(row, by) };
}
async function tellOwner(d: Deps, row: any, op: any, line: string, who: string) {
  try {
    const { data: p } = await d.db.from("nudge_prefs").select("share_msgs,share_changes,share_show,tz,quiet_from,quiet_to").eq("user_id", row.owner).maybeSingle();
    if (msgIn(op) ? p?.share_msgs === false : !p?.share_changes) return;
    const { data: subs } = await d.db.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", row.owner);
    if (!subs?.length) return;
    const gone = await d.push(subs, { ...wording(row, who, op, line, !!p?.share_show, "them"), silent: isQuiet(p?.tz || "", p?.quiet_from || undefined, p?.quiet_to || undefined), url: row.kind === "project" ? "./?project=" + row.token : "./?plans=shared&list=" + row.token, tag: "list-" + row.token });
    if (gone.length) await d.db.from("push_subscriptions").delete().in("endpoint", gone);
  } catch (e) { console.error("tell owner failed", (e as Error).message); }
}
async function tellGuest(d: Deps, row: any, op: any, line: string) {
  try {
    if (!row.guest_email) return;
    const msg = msgIn(op), from = row.from_name || "Someone";
    const { data: subs } = await d.db.from("list_guest_push").select("endpoint,p256dh,auth,tz,show,changes").eq("owner", row.owner).eq("guest_email", row.guest_email);
    let reached = 0;
    for (const s of subs || []) {
      if (!msg && !s.changes) { reached++; continue; }
      const gone = await d.push([s], { ...wording(row, from, op, line, !!s.show, "me"), silent: isQuiet(s.tz), url: "/l#" + row.token, tag: "list-" + row.token });
      if (gone.length) await d.db.from("list_guest_push").delete().in("endpoint", gone); else reached++;
    }
    if (reached || !msg) return;
    // No notifications: an email instead, at most one an hour, once they've opened the page before, and not while they're on it
    const { data: devs } = await d.db.from("list_guest_devices").select("last_seen").eq("owner", row.owner).eq("guest_email", row.guest_email);
    if (!devs?.length || devs.some((x: any) => Date.now() - Date.parse(x.last_seen) < 180000)) return;
    await d.db.from("list_guest_alerts").upsert({ owner: row.owner, guest_email: row.guest_email }, { onConflict: "owner,guest_email", ignoreDuplicates: true });
    const { data: mine } = await d.db.from("list_guest_alerts").update({ last_mail: new Date().toISOString() }).eq("owner", row.owner).eq("guest_email", row.guest_email).eq("mail", true).or(`last_mail.is.null,last_mail.lt.${new Date(Date.now() - 3600000).toISOString()}`).select("owner");
    if (!mine?.length) return;
    const link = `${PAGE}#${row.token}`, stop = "Don’t want these? Open your page, go to Messages and tap Stop the emails.";
    await sendMail(d.db, row.guest_email, `New message from ${from}`, `${from} sent you a message in Diverse Universe.\n\nRead it here: ${link}\n\n${stop}`,
      mailHtml(`New message from ${from}`, ["Open your page to read it and reply.", stop], { href: link, label: "Read it" }));
  } catch (e) { console.error("tell guest failed", (e as Error).message); }
}
async function sendInvite(d: Deps, row: any) {
  const from = row.from_name || "Someone";
  const link = `${PAGE}#${row.token}`;
  if (row.kind === "person") {
    return sendMail(d.db, row.guest_email, `${from} has something for you to do`,
      `${from} has given you something to do in Diverse Universe.\n\nSee it here: ${link}\n\nThe first time, we'll email you a short code to check it's you. No app or account needed.`,
      mailHtml(`${from} has something for you to do`, ["See your tasks, tick them off and ask questions. No app or account needed.", "The first time you open it, we’ll email you a short code to check it’s you."], { href: link, label: "See your tasks" }));
  }
  const what = row.kind === "project" ? "project" : "list";
  return sendMail(d.db, row.guest_email, `${from} shared “${row.name}” with you`,
    `${from} shared the ${what} "${row.name}" with you in Diverse Universe.\n\nOpen it here: ${link}\n\nThe first time, we'll email you a short code to check it's you. No app or account needed.`,
    mailHtml(`${from} shared “${row.name}” with you`, [what === "project" ? "See the steps, take some on and tick them off. No app or account needed." : "Add things, tick them off and send messages. No app or account needed.", "The first time you open it, we’ll email you a short code to check it’s you."], { href: link, label: `Open the ${what}` }));
}

const newId = (p: string) => p + crypto.randomUUID().replace(/-/g, "").slice(0, 14);
const cleanSteps = (list: any) => (Array.isArray(list) ? list : []).slice(0, MAX_STEPS).map((s: any) => ({ id: String(s?.id || newId("s")).slice(0, 40), text: String(s?.text || "").trim().slice(0, 120), done: !!s?.done })).filter((s: any) => s.text);
function cleanItems(list: any[]) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_ITEMS).map((x: any) => ({
    id: String(x?.id || "").slice(0, 40), text: String(x?.text || "").trim().slice(0, 160), who: side(x?.who),
    done: !!x?.done, by: x?.by === "them" ? "them" : "me", at: String(x?.at || "").slice(0, 30), doneBy: side(x?.doneBy),
    due: goodDate(x?.due), flag: !!x?.flag, talk: side(x?.talk), doing: x?.done ? "" : side(x?.doing), steps: cleanSteps(x?.steps), ...(x?.st === "no" ? { st: "no" } : {}),
  })).filter((x) => x.id && x.text);
}
const shapeForOwner = (r: any) => ({ token: r.token, kind: r.kind || "list", pid: r.pid || "", emoji: r.emoji || "", name: r.name, from_name: r.from_name, guest_name: r.guest_name, guest_email: r.guest_email, items: r.items, notes: r.notes, log: r.log, updated_at: r.updated_at });
// What the person a whole list is shared with sees. Anyone else on it shows by first name only
function shapeForGuest(r: any, ppl: People) {
  const mine = Object.keys(ppl).find((k) => ppl[k].email === r.guest_email) || "-";
  const me = (v: string) => (v === mine ? "them" : v);
  const items = cleanItems(r.items).map((i) => ({ ...i, who: me(i.who), doneBy: me(i.doneBy), talk: me(i.talk), doing: me(i.doing) }));
  const people: Record<string, string> = {};
  for (const i of items) for (const k of [i.who, i.doneBy, i.talk, i.doing]) if (isPid(k)) people[k] = ppl[k]?.name || "Someone else";
  return { t: r.token, kind: r.kind || "list", emoji: r.emoji || "", name: r.name, from: r.from_name, me: r.guest_name, items, people, notes: r.notes.slice(-60), updated_at: r.updated_at };
}
// Which list a task sits on, without giving the list away
const refOf = async (rowToken: string, personToken: string) => (await sha("ref:" + rowToken + ":" + personToken)).slice(0, 12);
// What someone with single tasks sees: their own tasks and nothing about where they come from
async function shapeForPerson(p: any, rows: any[]) {
  const items: any[] = []; let at = p.updated_at;
  for (const r of rows) {
    if (r.kind === "person" || r.guest_email === p.guest_email) continue; // a whole list shared with them already shows its own tasks
    const own = cleanItems(r.items).filter((i) => i.who === p.pid);
    if (!own.length) continue;
    const ref = await refOf(r.token, p.token);
    if (new Date(r.updated_at) > new Date(at)) at = r.updated_at;
    for (const i of own) items.push({ id: ref + "." + i.id, text: i.text, due: i.due, flag: i.flag, done: i.done, steps: i.steps, who: "them", by: "me", doneBy: i.doneBy === p.pid ? "them" : i.doneBy ? "me" : "", talk: i.talk === p.pid ? "them" : i.talk === "me" ? "me" : "", doing: i.doing === p.pid ? "them" : i.doing === "me" ? "me" : "", ...(r.kind === "project" ? { nosteps: true } : {}) });
  }
  return { t: p.token, kind: "person", emoji: "", name: p.name, from: p.from_name, me: p.guest_name, items, people: {}, asks: cleanItems(p.items).map((x: any) => ({ id: x.id, text: x.text, st: x.st || "" })), notes: p.notes.slice(-60).map((n: any) => ({ id: n.id, text: n.text, by: n.by, at: n.at, about: n.about || "" })), updated_at: at };
}

// One change to a list. `by` is "me" (the owner) or "them" (the person it's shared with).
// A pid means someone with single tasks: they can only tick, add or tick steps and mark "to discuss" or "in progress", and only on a task that is theirs.
function apply(row: any, op: any, by: string, clip: Deps["clip"], ppl: People) {
  if ((row.kind === "person") !== PERSON_OPS.slice(0, 4).includes(op?.type) && !(op?.type === "note")) return null;
  const items = cleanItems(row.items);
  const notes = Array.isArray(row.notes) ? row.notes : [];
  const at = new Date().toISOString();
  const find = (id: unknown) => items.find((x) => x.id === String(id));
  const theirName = row.guest_name || "They";
  if (isPid(by)) {
    if (!["tick", "step_add", "step_tick", "edit"].includes(op?.type) || find(op.id)?.who !== by) return null;
    if (op.type === "edit") op = { type: "edit", id: op.id, ...(op.talk !== undefined ? { talk: !!op.talk } : {}), ...(op.doing !== undefined ? { doing: !!op.doing } : {}) };
  }
  // Someone new can only be put on a task by the owner. The person the list is shared with can pick from people already on it
  const okWho = (w: unknown) => WHO.includes(w as string) || (isPid(w) && !!ppl[w as string] && (by === "me" || items.some((x) => x.who === w)));
  const toWho = (w: string) => (isPid(w) && row.guest_email && ppl[w]?.email === row.guest_email ? "them" : w);
  let line = "";
  switch (op?.type) {
    case "add": {
      // A project step from the owner's app keeps the id it already has there
      if (by === "me" && op.id !== undefined) {
        const id = String(op.id); const t = clip(op.text, 160);
        if (!/^[A-Za-z0-9_-]{3,40}$/.test(id) || !t || find(id) || items.length >= MAX_ITEMS) return null;
        items.push({ id, text: t, who: okWho(op.who) ? toWho(op.who) : "", done: !!op.done, by, at, doneBy: op.done ? "me" : "", due: goodDate(op.due), flag: !!op.flag, talk: op.talk ? "me" : "", steps: [] });
        line = `added ${clip(t, 60)}`; break;
      }
      const texts = String(op.text || "").split(/\n|,|;/).map((t) => t.trim()).filter(Boolean).slice(0, 30);
      if (!texts.length || items.length + texts.length > MAX_ITEMS) return null;
      for (const t of texts) items.push({ id: "i" + crypto.randomUUID().replace(/-/g, "").slice(0, 14), text: clip(t.charAt(0).toUpperCase() + t.slice(1), 160), who: by === "them" ? (op.who === "" ? "" : "them") : (okWho(op.who) ? toWho(op.who) : ""), done: false, by, at, doneBy: "", due: goodDate(op.due), flag: !!op.flag, talk: "", steps: texts.length === 1 ? cleanSteps(op.steps) : [] });
      line = `added ${texts.length === 1 ? clip(texts[0], 60) : texts.length + " things"}`;
      break;
    }
    case "tick": {
      const it = find(op.id); if (!it) return null;
      it.done = !!op.done; it.doneBy = it.done ? by : ""; it.doing = "";
      line = `${it.done ? "ticked" : "unticked"} ${clip(it.text, 60)}`;
      break;
    }
    case "accept": {
      const it = find(op.id); if (!it || by !== "them") return null;
      it.who = "them"; line = `will do ${clip(it.text, 60)}`;
      break;
    }
    case "assign": {
      const it = find(op.id); if (!it || by !== "me" || !okWho(op.who)) return null;
      it.who = toWho(op.who); break;
    }
    // Either person can change the words, the date, the priority flag or who is doing it. Only what was sent is changed.
    case "edit": {
      const it = find(op.id); if (!it) return null;
      const said: string[] = [];
      const was = it.text;
      if (op.text !== undefined) { const t = clip(op.text, 160); if (!t) return null; if (t !== it.text) { it.text = t; said.push(`changed ${clip(was, 50)} to ${clip(t, 50)}`); } }
      if (op.due !== undefined) { const due = goodDate(op.due); if (op.due && !due) return null; if (due !== it.due) { it.due = due; said.push(due ? `set ${clip(it.text, 50)} for ${sayDate(due)}` : `took the date off ${clip(it.text, 50)}`); } }
      if (op.flag !== undefined && !!op.flag !== it.flag) { it.flag = !!op.flag; said.push(it.flag ? `made ${clip(it.text, 50)} a priority` : `took the priority off ${clip(it.text, 50)}`); }
      if (op.who !== undefined) { if (!okWho(op.who)) return null; const w = toWho(op.who); if (w !== it.who) { it.who = w; const n = w === "me" ? row.from_name || "the owner" : w === "them" ? row.guest_name || "the other person" : w ? ppl[w].name : "anyone"; said.push(`put ${n} on ${clip(it.text, 50)}`); } }
      // "In progress" remembers who is on it. Starting it takes it over; either person can stop it
      if (op.doing !== undefined && !it.done) { const now = op.doing ? by : ""; if (now !== it.doing) { it.doing = now; said.push(now ? `started ${clip(it.text, 50)}` : `paused ${clip(it.text, 50)}`); } }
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
    // Taking someone off everything, or a list they had single tasks on now being shared with them
    case "unassign": case "claim": {
      if (by !== "me" || !isPid(op.pid)) return null;
      const to = op.type === "claim" ? "them" : "";
      for (const x of items) { if (x.who === op.pid) x.who = to; if (x.talk === op.pid) x.talk = to; if (x.doing === op.pid) x.doing = to; if (x.doneBy === op.pid && to) x.doneBy = to; }
      break;
    }
    // Requests, on a person's own row
    case "ask": {
      const t = clip(op.text, 160); if (!t || by !== "them" || items.length >= MAX_ASKS) return null;
      items.push({ id: newId("a"), text: t.charAt(0).toUpperCase() + t.slice(1), who: "", done: false, by: "them", at, doneBy: "", due: "", flag: false, talk: "", steps: [] });
      line = `asked for “${clip(t, 80)}”`; break;
    }
    case "ask_remove": case "ask_take": case "ask_no": {
      const i = items.findIndex((x) => x.id === String(op.id)); if (i < 0 || (op.type === "ask_remove" ? by !== "them" : by !== "me")) return null;
      if (op.type === "ask_no") (items[i] as any).st = "no"; else items.splice(i, 1);
      break;
    }
    case "clear_done": { if (by !== "me") return null; for (let i = items.length - 1; i >= 0; i--) if (items[i].done) items.splice(i, 1); break; }
    case "rename": { const n = clip(op.name, 80); if (!n || by !== "me") return null; row.name = n; break; }
    case "note": {
      const t = clip(op.text, 600); if (!t) return null;
      const it = op.item_id ? find(op.item_id) : null;
      notes.push({ id: "n" + crypto.randomUUID().replace(/-/g, "").slice(0, 14), item_id: it ? it.id : "", text: t, by, at, ...(row.kind === "person" && op.about ? { about: clip(op.about, 160) } : {}) });
      if (notes.length > 200) notes.splice(0, notes.length - 200);
      line = it || op.about && row.kind === "person" ? `on ${clip(it ? it.text : op.about, 40)}: “${clip(t, 80)}”` : `“${clip(t, 90)}”`;
      break;
    }
    default: return null;
  }
  const log = Array.isArray(row.log) ? row.log : [];
  if (line) { log.push({ by, text: line, at }); if (log.length > 30) log.splice(0, log.length - 30); }
  return { patch: { items, notes, log, name: row.name, updated_at: at }, line: line ? `${by === "them" ? theirName : isPid(by) ? ppl[by]?.name || "Someone" : row.from_name || "You"} ${line}` : "" };
}

// Several changes from the owner's app at once (projects). One that no longer fits, like editing something just removed, is skipped.
function applyMany(row: any, ops: any[], clip: Deps["clip"], ppl: People) {
  let r = row, last: any = null;
  for (const op of ops.slice(0, 400)) { const res = apply(r, op, "me", clip, ppl); if (res) { last = res; r = { ...r, ...res.patch }; } }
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
  const rowsOf = async (o: string) => ((await db.from("shared_lists").select("*").eq("owner", o).eq("revoked", false).order("created_at", { ascending: true }).limit(200)).data || []) as any[];
  const peopleIn = (rows: any[]): People => Object.fromEntries(rows.filter((r) => r.kind === "person" && r.pid).map((r) => [r.pid, { name: r.guest_name || "Someone", email: r.guest_email }]));
  const peopleOf = async (o: string) => peopleIn((await db.from("shared_lists").select("*").eq("owner", o).eq("kind", "person").eq("revoked", false)).data || []);
  const guestShape = (r: any, rows: any[], ppl: People) => (r.kind === "person" ? shapeForPerson(r, rows) : shapeForGuest(r, ppl));
  const commit = async (first: any, op: any, by: string, ppl: People) => {
    let row = first;
    for (let i = 0; i < 6 && row; i++) {
      const res = by === "me" && Array.isArray(op?.ops) ? applyMany(row, op.ops, clip, ppl) : apply(row, op, by, clip, ppl);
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
  if (action === "list_hello" || action === "list_code" || action === "list_verify" || action === "list_page" || action === "list_home" || action === "list_guest_op" || action === "list_alerts") {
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
      const rows = await rowsOf(row.owner);
      return json({ key, list: await guestShape(row, rows, peopleIn(rows)) });
    }

    // Everything else needs this device's key
    const key = String(body.key || "");
    const { data: dev } = key.length >= 30 ? await db.from("list_guest_devices").select("key_hash,owner,guest_email").eq("key_hash", await sha(key)).maybeSingle() : { data: null };
    // The key proves one email to one owner. It opens only what that owner shares with that same email.
    if (!dev || dev.owner !== row.owner || dev.guest_email !== row.guest_email) return json({ error: "locked", email_hint: mask(row.guest_email), from: row.from_name }, 401);
    await db.from("list_guest_devices").update({ last_seen: new Date().toISOString() }).eq("key_hash", dev.key_hash);
    const rows = await rowsOf(row.owner);
    const ppl = peopleIn(rows);
    if (action === "list_page") return json({ list: await guestShape(row, rows, ppl) });
    if (action === "list_home") return json({ lists: await Promise.all(rows.filter((r) => r.guest_email === row.guest_email).map((r) => guestShape(r, rows, ppl))) });

    // Notifications on this person's own phone or computer, for everything this owner shares with them
    if (action === "list_alerts") {
      const who = { owner: row.owner, guest_email: row.guest_email }, op = String(body.op || "get"), endpoint = clip(body.endpoint || body.sub?.endpoint, 1000);
      if (op === "on") {
        const p256dh = clip(body.sub?.keys?.p256dh, 200), auth = clip(body.sub?.keys?.auth, 100);
        if (!PUSH_HOSTS.test(endpoint) || !p256dh || !auth) return json({ error: "bad_device" }, 400);
        const { data: had } = await db.from("list_guest_push").select("endpoint").eq("owner", who.owner).eq("guest_email", who.guest_email);
        if ((had || []).length >= 10 && !had.some((x: any) => x.endpoint === endpoint)) return json({ error: "too_many" }, 429);
        const { error } = await db.from("list_guest_push").upsert({ ...who, endpoint, p256dh, auth, tz: goodTz(body.tz), show: !!body.show, changes: !!body.changes }, { onConflict: "endpoint,owner,guest_email" });
        if (error) return json({ error: "failed" }, 500);
      } else if (op === "off") await db.from("list_guest_push").delete().eq("owner", who.owner).eq("guest_email", who.guest_email).eq("endpoint", endpoint);
      else if (op === "mail") await db.from("list_guest_alerts").upsert({ ...who, mail: !!body.mail }, { onConflict: "owner,guest_email" });
      const { data: dv } = endpoint ? await db.from("list_guest_push").select("show,changes").eq("owner", who.owner).eq("guest_email", who.guest_email).eq("endpoint", endpoint).maybeSingle() : { data: null };
      const { data: al } = await db.from("list_guest_alerts").select("mail").eq("owner", who.owner).eq("guest_email", who.guest_email).maybeSingle();
      return json({ on: !!dv, show: !!dv?.show, changes: !!dv?.changes, mail: al?.mail !== false, key: await d.vapidPublic() });
    }
    const answer = (res: any) => ("bad" in res ? json({ error: "bad_op" }, 400) : "failed" in res ? json({ error: "failed" }, 500) : null);

    if (row.kind === "person") {
      // Their task: find which list it is on, checking again that it is theirs
      const op = body.op || {};
      const own = async (id: unknown) => {
        const [ref, ...rest] = String(id || "").split("."); const itemId = rest.join(".");
        for (const r of rows) {
          if (r.kind === "person" || r.guest_email === row.guest_email) continue;
          const it = cleanItems(r.items).find((x) => x.id === itemId && x.who === row.pid);
          if (it && (await refOf(r.token, row.token)) === ref) return { r, it };
        }
        return null;
      };
      let res: any;
      if (op.type === "note") {
        const about = op.item_id ? await own(op.item_id) : null;
        res = await commit(row, { type: "note", text: op.text, about: about ? about.it.text : "" }, "them", ppl);
      } else if (op.type === "ask" || op.type === "ask_remove") res = await commit(row, { type: op.type, id: op.id, text: op.text }, "them", ppl);
      else {
        const hit = await own(op.id); if (!hit) return json({ error: "bad_op" }, 400);
        res = await commit(hit.r, { type: op.type, id: hit.it.id, done: op.done, step: op.step, text: op.text, talk: op.talk, doing: op.doing }, row.pid, ppl);
      }
      const no = answer(res); if (no) return no;
      if (res.line) await d.later(tellOwner(d, res.row, op, res.line, row.guest_name || "Someone"));
      const now = await rowsOf(row.owner); const me = now.find((r) => r.token === row.token);
      return me ? json({ list: await shapeForPerson(me, now) }) : json({ error: "not_found" }, 404);
    }

    const res: any = await commit(row, body.op, "them", ppl);
    const no = answer(res); if (no) return no;
    if (res.line) await d.later(tellOwner(d, res.row, body.op, res.line, row.guest_name || "Someone"));
    return json({ list: shapeForGuest(res.row, ppl) });
  }

  /* ---------- You (signed in) ---------- */
  const owner = await d.ownerFrom(req);
  if (!owner) return json({ error: "not_signed_in" }, 401);
  // When someone no longer has anything shared with them by this owner, their devices are forgotten
  const forgetDevices = async (email: string) => {
    if (!email) return;
    const { count } = await db.from("shared_lists").select("token", { count: "exact", head: true }).eq("owner", owner).eq("guest_email", email).eq("revoked", false);
    if (count) return;
    await db.from("list_guest_devices").delete().eq("owner", owner).eq("guest_email", email);
    await db.from("list_guest_push").delete().eq("owner", owner).eq("guest_email", email);
  };
  const mine = async (token: unknown) => { const r = await getRow(token); return r && r.owner === owner ? r : null; };

  if (action === "list_mine") return json({ lists: (await rowsOf(owner)).map(shapeForOwner) });
  // Someone who only gets single tasks. Asking twice for the same email gives back the same person
  if (action === "list_person") {
    const name = clip(body.name, 40), email = clip(body.guest_email, 254).toLowerCase();
    if (!name) return json({ error: "no_name" }, 400);
    if (!isEmail(email)) return json({ error: "bad_email" }, 400);
    const have = (await rowsOf(owner)).filter((r) => r.kind === "person");
    const old = have.find((r) => r.guest_email === email);
    if (old) return json({ person: shapeForOwner(old), sent: false, had: true });
    if (have.length >= 40) return json({ error: "too_many" }, 429);
    const p = { token: longToken(), owner, kind: "person", pid: newId("p_"), emoji: "", name: "Your actions", from_name: clip(body.from_name, 40), guest_name: name, guest_email: email, items: [], notes: [], log: [] };
    const { data: made, error } = await db.from("shared_lists").insert(p).select("*").single();
    if (error) return json({ error: "failed" }, 500);
    return json({ person: shapeForOwner(made), sent: await sendInvite(d, p) });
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

  // Say yes to a request: it becomes their task on the list you pick
  if (action === "list_ask_yes") {
    const to = await mine(body.to);
    const ask = row.kind === "person" && cleanItems(row.items).find((x) => x.id === String(body.id));
    if (!ask || !to || to.kind === "person") return json({ error: "not_found" }, 404);
    const ppl = await peopleOf(owner);
    const res: any = await commit(to, { type: "add", id: newId("i"), text: ask.text, who: row.pid }, "me", ppl);
    if (!("row" in res)) return json({ error: "failed" }, 500);
    const p: any = await commit(row, { type: "ask_take", id: ask.id }, "me", ppl);
    return json({ list: shapeForOwner(res.row), person: shapeForOwner(p.row || row) });
  }
  if (action === "list_op") {
    const res = await commit(row, body.op, "me", await peopleOf(owner));
    if ("bad" in res) return json({ error: "bad_op" }, 400);
    if ("failed" in res) return json({ error: "failed" }, 500);
    if (res.line) await d.later(tellGuest(d, res.row, body.op, res.line));
    return json({ list: shapeForOwner(res.row) });
  }
  if (action === "list_invite") {
    // Share with someone (new or the same person again). A new email locks out every device that had it.
    const email = clip(body.guest_email, 254).toLowerCase();
    if (!isEmail(email) || (row.kind === "person" && email !== row.guest_email)) return json({ error: "bad_email" }, 400);
    const patch: any = { guest_email: email, guest_name: clip(body.guest_name, 40) || row.guest_name, from_name: clip(body.from_name, 40) || row.from_name };
    await db.from("shared_lists").update(patch).eq("token", row.token);
    if (email !== row.guest_email) { await db.from("list_guest_codes").delete().eq("list_token", row.token); await forgetDevices(row.guest_email); }
    // They may already have had single tasks on this list
    const ppl = await peopleOf(owner), pid = Object.keys(ppl).find((k) => ppl[k].email === email);
    let now = { ...row, ...patch };
    if (pid && row.kind !== "person" && cleanItems(row.items).some((x) => x.who === pid)) { const c: any = await commit(now, { type: "claim", pid }, "me", ppl); if (c.row) now = c.row; }
    const sent = await sendInvite(d, now);
    return json({ list: shapeForOwner(now), sent });
  }
  if (action === "list_unshare") {
    if (row.kind === "person") return json({ error: "bad_action" }, 400);
    await db.from("list_guest_codes").delete().eq("list_token", row.token);
    await db.from("shared_lists").update({ guest_email: "", guest_name: "" }).eq("token", row.token);
    await forgetDevices(row.guest_email);
    return json({ list: shapeForOwner({ ...row, guest_email: "", guest_name: "" }) });
  }
  if (action === "list_delete") {
    if (row.kind === "person") {
      const ppl = await peopleOf(owner);
      for (const r of await rowsOf(owner)) if (r.kind !== "person" && cleanItems(r.items).some((x) => x.who === row.pid || x.talk === row.pid)) await commit(r, { type: "unassign", pid: row.pid }, "me", ppl);
    }
    await db.from("shared_lists").update({ revoked: true, guest_email: "" }).eq("token", row.token);
    await forgetDevices(row.guest_email);
    return json({ ok: true });
  }
  return json({ error: "bad_action" }, 400);
}
