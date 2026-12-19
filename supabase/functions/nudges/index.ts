// Diverse Universe: gentle nudges (web push).
// Called by pg_cron (mode "cron", checked with a key kept in Vault) whenever someone is due a reminder.
// The database picks who is due and hands over a batch at a time, so this stays quick with thousands of people,
// or when a signed-in person taps "Send me a test nudge" (mode "test").
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = Deno.env.get("APP_URL") || "https://lawton1964.github.io/diverse-universe/";
const BATCH = 100;
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });

let config: { vapid_public: string; vapid_private: string; cron_key: string; subject: string } | null = null;
async function loadConfig() {
  if (config) return config;
  let { data, error } = await db.rpc("get_push_config");
  if (error || !data) throw new Error("push config unavailable: " + (error?.message || "empty"));
  if (!data.vapid_private) {
    // First run: make this app's own push keys and keep them in Vault
    const k = webpush.generateVAPIDKeys();
    await db.rpc("set_vapid_keys", { p_public: k.publicKey, p_private: k.privateKey });
    ({ data, error } = await db.rpc("get_push_config"));
    if (error || !data?.vapid_private) throw new Error("could not create push keys");
  }
  config = data;
  webpush.setVapidDetails(config!.subject, config!.vapid_public, config!.vapid_private);
  return config!;
}

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const LINES = {
  morning: ["Morning. What's your one thing today?", "New day, fresh page. Pick one thing.", "Morning. Make it smaller until it feels easy."],
  morningTask: (t: string) => [`Ready for “${t}”? Just the first step.`, `Your one thing: “${t}”. Two minutes is enough to start.`],
  midday: ["Two minutes on your one thing? That's the whole deal.", "Afternoon reset: water, stretch, then one small step.", "Not started yet? Begin badly. It still counts."],
  middayTask: (t: string) => [`Two minutes on “${t}”? That's the whole deal.`, `Still there: “${t}”. Open it, that counts as starting.`],
  evening: (n: number) => [`You did ${n} thing${n === 1 ? "" : "s"} today. Let that land.`, `${n} win${n === 1 ? "" : "s"} today. Small wins stack.`],
  comeback: ["No catching up needed. Just the next thing.", "Welcome back whenever you're ready. Starting again is the skill."],
  checkin: ["How did today feel? 10 seconds to check in.", "End of the day. Name how you feel, then let it go.", "Quick check-in: how was your energy today?"],
};

// Local clock for a person, in their own time zone
function localNow(tz: string): { day: string; mins: number; dow: number } {
  try { new Intl.DateTimeFormat("en", { timeZone: tz || undefined }); } catch { tz = ""; } // unknown time zone: use Melbourne
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Australia/Melbourne", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date()).reduce((a: Record<string, string>, p) => (a[p.type] = p.value, a), {});
  const hour = Number(parts.hour) % 24;
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(String(parts.weekday).slice(0, 3)) + 1; // 1 = Monday
  return { day: `${parts.year}-${parts.month}-${parts.day}`, mins: hour * 60 + Number(parts.minute), dow };
}
const toMins = (t: string) => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
const inWindow = (now: number, at: string, len = 180) => { const s = toMins(at); return now >= s && now < s + len; };
function quiet(now: number, from: string, to: string) {
  const f = toMins(from), t = toMins(to);
  return f > t ? (now >= f || now < t) : (now >= f && now < t);
}

type Sub = { endpoint: string; p256dh: string; auth: string; fail_count: number };
async function sendToUser(userId: string, payload: Record<string, unknown>, known?: Sub[] | null) {
  await loadConfig();
  const subs = known ?? (await db.from("push_subscriptions").select("endpoint,p256dh,auth,fail_count").eq("user_id", userId)).data as Sub[] | null;
  let sent = 0;
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: "normal", timeout: 10000 });
      sent++;
      if (s.fail_count) await db.from("push_subscriptions").update({ fail_count: 0 }).eq("endpoint", s.endpoint);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410 || (s.fail_count || 0) >= 5) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      else await db.from("push_subscriptions").update({ fail_count: (s.fail_count || 0) + 1 }).eq("endpoint", s.endpoint);
      console.error("push failed", code, (e as Error).message);
    }
  }
  return sent;
}

function oneThing(data: any): string | null {
  const open = (Array.isArray(data?.priorities) ? data.priorities : []).filter((p: any) => p && !p.done && p.text);
  const top = open.find((p: any) => p.isPriority) || open[0];
  return top ? String(top.text).slice(0, 60) : null;
}
function todaysWins(data: any, day: string) {
  return (Array.isArray(data?.wins) ? data.wins : []).filter((w: any) => w && w.date === day);
}
const fmtMins = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`;
function dayStats(wins: any[]) {
  const tasks = wins.filter((w) => w.type === "task").length;
  const focus = wins.filter((w) => w.type === "focus").reduce((a, w) => a + (Number(w.minutes) || 0), 0);
  const climbs = wins.filter((w) => w.type === "escape").length;
  return { tasks, focus, climbs, any: wins.filter((w) => ["task", "focus", "goal", "habit", "escape"].includes(w.type)).length };
}
function daySummary(wins: any[]) {
  const s = dayStats(wins);
  const bits = [];
  if (s.tasks) bits.push(`${s.tasks} done`);
  if (s.focus) bits.push(`${fmtMins(s.focus)} focused`);
  if (s.climbs) bits.push(`${s.climbs} rabbit hole${s.climbs === 1 ? "" : "s"} climbed out of`);
  if (!bits.length) return null;
  return `Today: ${bits.join(", ")}. ${pick(["That counts.", "Let that land.", "Small wins stack."])}`;
}
function weekSummary(data: any, day: string) {
  const all = Array.isArray(data?.wins) ? data.wins : [];
  const end = new Date(day + "T12:00:00Z");
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  let tasks = 0, focus = 0, best = "", bestScore = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(end.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const st = dayStats(all.filter((w: any) => w && w.date === key));
    tasks += st.tasks; focus += st.focus;
    const score = st.tasks * 10 + st.focus;
    if (score > bestScore) { bestScore = score; best = names[d.getUTCDay()]; }
  }
  if (!tasks && !focus) return "Quiet week. That's allowed. Tomorrow, just one small thing.";
  const bits = [];
  if (tasks) bits.push(`${tasks} done`);
  if (focus) bits.push(`${fmtMins(focus)} focused`);
  return `Your week: ${bits.join(", ")}.${best ? ` Best day: ${best}.` : ""} Pick one thing for Monday.`;
}

// Goals and habits (from the person's synced data)
function habitsLeft(data: any, day: string): string[] {
  return (Array.isArray(data?.habits) ? data.habits : [])
    .filter((h: any) => h && !h.paused && h.text && !(h.log && h.log[day]))
    .map((h: any) => String(h.text).slice(0, 30));
}
function habitsLine(left: string[]): string | null {
  if (!left.length) return null;
  const names = left.slice(0, 2).join(", ") + (left.length > 2 ? ` and ${left.length - 2} more` : "");
  return `${left.length} habit${left.length === 1 ? "" : "s"} left today: ${names}.`;
}
// This week's goals. The app keys a week by its Monday (local date)
function mondayOf(day: string, dow: number) {
  const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - (dow - 1));
  return d.toISOString().slice(0, 10);
}
function weekGoals(data: any, day: string, dow: number) {
  const key = mondayOf(day, dow);
  return (Array.isArray(data?.goals) ? data.goals : []).filter((g: any) => g && g.period === "week" && g.periodKey === key && g.status === "active");
}

// A task's words, made safe for a lock screen: no amounts, no booking references
function cleanTitle(text: unknown): string {
  const t = String(text || "").replace(/\(ref[^)]*\)/gi, " ").replace(/\$\s?\d[\d,.]*/g, " ").replace(/\s+/g, " ").trim();
  return t.slice(0, 60) || "A task";
}
const isDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s: unknown) => typeof s === "string" && /^\d{2}:\d{2}$/.test(s);
const dayNum = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
function sayTime(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? ":" + String(m).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}`;
}
const openTasks = (data: any) => (Array.isArray(data?.priorities) ? data.priorities : []).filter((p: any) => p && !p.done && p.text);

// Life admin: the evening-before reminder for tasks tagged Bill, Appointment or Booking
function adminLine(data: any, day: string): string | null {
  const today = dayNum(day);
  const items = openTasks(data).map((p: any) => {
    const tags = Array.isArray(p.tags) ? p.tags : [];
    const kind = ["bill", "appt", "booking"].find((k) => tags.includes(k));
    if (!kind || !isDay(p.due)) return null;
    const n = dayNum(p.due) - today;
    const show = n === 1 || (kind === "bill" && (n === 0 || n === -1)); // bills: the day before, the day, and one day after
    return show ? { p, kind, n } : null;
  }).filter(Boolean).sort((a: any, b: any) => a.n - b.n);
  if (!items.length) return null;
  const { p, kind, n } = items[0];
  let t = cleanTitle(p.text);
  if (kind === "bill") t = t.replace(/^pay\s+(?:the\s+|my\s+)?/i, "");
  t = t.charAt(0).toUpperCase() + t.slice(1);
  const at = isTime(p.dueTime) ? ` at ${sayTime(p.dueTime)}` : "";
  const first = kind === "bill" ? (n < 0 ? `Still to pay: ${t}.` : n === 0 ? `${t} is due today.` : `${t} is due tomorrow.`) : `${t} is tomorrow${at}.`;
  const more = items.length > 1 ? ` And ${items.length - 1} more.` : "";
  return `${first}${more} Open Life admin when you're ready.`;
}

// Tasks with a time today. Fires once: at the lead time the person picked, or, if the task was
// added too late for that, about 10 minutes before. Each send is matched within a 10 minute window.
function timedTasks(data: any, day: string, mins: number, lead: number) {
  return openTasks(data).filter((p: any) => p.due === day && isTime(p.dueTime)).map((p: any) => {
    const left = toMins(p.dueTime) - mins;
    const onLead = left <= lead && left > lead - 10;
    const late = left <= Math.min(10, lead) && left > -10;
    if (!onLead && !late) return null;
    const when = left <= 1 ? "now" : left >= 55 && left <= 60 ? "in about an hour" : left >= 115 ? "in about 2 hours" : `in ${left} minutes`;
    return { kind: `t:${String(p.id).slice(0, 60)}:${p.dueTime}`, title: cleanTitle(p.text), body: left <= 1 ? `It's ${sayTime(p.dueTime)}. Time for this one.` : `${sayTime(p.dueTime)}, ${when}.` };
  }).filter(Boolean) as { kind: string; title: string; body: string }[];
}

// Run jobs a few at a time, so one slow phone network never holds everyone up
async function inParallel<T>(items: T[], size: number, work: (item: T) => Promise<number>) {
  let total = 0, i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try { total += await work(item); } catch (e) { console.error("one reminder failed", (e as Error).message); }
    }
  }));
  return total;
}

async function sweep() {
  await loadConfig();
  // 1) Timers, breaks and snoozes the person set themselves
  const { data: due, error: e1 } = await db.rpc("claim_nudge_queue", { p_limit: BATCH });
  if (e1) console.error("queue", e1.message);
  const queued = await inParallel((due || []) as any[], 10, (q) => sendToUser(q.user_id, { title: q.title || "Diverse Universe", body: q.body || "", tag: q.kind, url: APP_URL + (q.url || "") }, q.subs));
  // 2) Daily reminders and tasks with a time
  const { data: people, error: e2 } = await db.rpc("claim_due_nudges", { p_limit: BATCH });
  if (e2) throw new Error(e2.message);
  const daily = await inParallel((people || []) as any[], 10, remindPerson);
  return { queued, daily, people: people?.length || 0 };
}

// One person: morning, midday, evening, comeback (max 2 a day, never in quiet hours), plus what they chose themselves
async function remindPerson(row: any): Promise<number> {
  const p = row.prefs;
  let sent = 0;
  const { day, mins, dow } = localNow(p.tz);
  const sentKinds = new Set(row.kinds || []);
  const data = row.data || {};
  const log = async (kind: string) => (await db.from("nudge_log").insert({ user_id: p.user_id, day, kind })).error;
  const send = (payload: Record<string, unknown>) => sendToUser(p.user_id, payload, row.subs);

  // Tasks the person gave a time to. They chose the time, so no daily cap and no quiet hours
  if (p.task_time !== false) {
    for (const t of timedTasks(data, day, mins, Number(p.task_lead ?? 60))) {
      if (sentKinds.has(t.kind)) continue;
      const error = await log(t.kind);
      if (!error) sent += await send({ title: t.title, body: t.body, tag: t.kind, url: APP_URL });
    }
  }

  // End-of-day check-in: at the time and on the days the person chose (it's theirs, so no daily cap)
  if (p.checkin && !sentKinds.has("checkin") && String(p.checkin_days ?? "1234567").includes(String(dow)) && inWindow(mins, p.checkin_at, 120)) {
    const done = (Array.isArray(data.feelingsLogs) ? data.feelingsLogs : []).some((l: any) => l && l.date === day);
    if (!done) {
      const error = await log("checkin");
      if (!error) sent += await send({ title: "End-of-day check-in", body: pick(LINES.checkin), tag: "checkin", url: APP_URL + "#mood" });
      return sent;
    }
  }

  if (quiet(mins, p.quiet_from, p.quiet_to)) return sent;
  if (p.weekly !== false && dow === 7 && !sentKinds.has("weekly") && inWindow(mins, "17:30", 180)) {
    const error = await log("weekly");
    if (!error) {
      const open = p.goals_habits !== false ? weekGoals(data, day, dow).filter((g: any) => !g.done) : [];
      const review = open.length ? ` How did your week go? ${open.length === 1 ? `“${cleanTitle(open[0].text)}” is still open.` : `${open.length} goals are still open.`} Tap to reflect.` : "";
      sent += await send({ title: "Your week", body: weekSummary(data, day) + review, tag: "weekly", url: APP_URL + (review ? "?do=reflect" : "#pulse") });
      return sent;
    }
  }
  if (p.weekly === false && p.goals_habits !== false && dow === 7 && !sentKinds.has("goals_sun") && inWindow(mins, p.evening_at || "18:30", 180)) {
    const open = weekGoals(data, day, dow).filter((g: any) => !g.done);
    if (open.length) {
      const error = await log("goals_sun");
      if (!error) { sent += await send({ title: "Your week", body: `How did your week go? ${open.length === 1 ? `“${cleanTitle(open[0].text)}” is still open.` : `${open.length} goals are still open.`} Tap to reflect.`, tag: "goals_sun", url: APP_URL + "?do=reflect" }); return sent; }
    }
  }
  if (p.admin !== false && !sentKinds.has("admin") && inWindow(mins, "18:30", 150)) {
    const line = adminLine(data, day);
    if (line) {
      const error = await log("admin");
      if (!error) { sent += await send({ title: "Life admin", body: line, tag: "admin", url: APP_URL + "?plans=admin" }); return sent; }
    }
  }
  if ([...sentKinds].filter((k) => ["morning", "midday", "evening", "comeback"].includes(k as string)).length >= 2) return sent;
  const thing = p.show_task ? oneThing(data) : null;
  const wins = todaysWins(data, day);
  let kind = "", body = "", link = "";
  const gh = p.goals_habits !== false;

  if (p.morning && !sentKinds.has("morning") && inWindow(mins, p.morning_at)) {
    kind = "morning"; body = pick(thing ? LINES.morningTask(thing) : LINES.morning);
    if (gh && dow === 1 && !weekGoals(data, day, dow).length) { body = "New week. Pick one to three goals?"; link = "?do=goals"; }
  } else if (p.midday && !sentKinds.has("midday") && inWindow(mins, p.midday_at) && !wins.some((w: any) => w.type === "focus")) {
    kind = "midday"; body = pick(thing ? LINES.middayTask(thing) : LINES.midday);
  } else if (p.evening && !sentKinds.has("evening") && inWindow(mins, p.evening_at)) {
    const summary = daySummary(wins);
    const hl = gh ? habitsLine(habitsLeft(data, day)) : null;
    if (summary || hl) { kind = "evening"; body = [summary, hl].filter(Boolean).join(" "); if (!summary) link = "?do=goals"; }
  }
  if (!kind && p.comeback && row.state_at && mins >= 600 && mins < 1140) {
    const away = Date.now() - new Date(row.state_at).getTime();
    if (away > 3 * 86400000) {
      if (!row.last_comeback || new Date(row.last_comeback) <= new Date(row.state_at)) { kind = "comeback"; body = pick(LINES.comeback); }
    }
  }
  if (!kind) return sent;
  const error = await log(kind);
  if (error) return sent; // already sent by an overlapping run
  sent += await send({ title: "Diverse Universe", body, tag: kind, url: APP_URL + link });
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }

  if (body.mode === "test") {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u, error } = await db.auth.getUser(token);
    if (error || !u?.user) return json({ error: "not_signed_in" }, 401);
    const sent = await sendToUser(u.user.id, { title: "Diverse Universe", body: "This is what a gentle nudge looks like. You're all set.", tag: "test", url: APP_URL });
    return json({ sent });
  }

  // "Snooze 15 min" tapped on a notification. The phone's own push address identifies the person.
  if (body.mode === "snooze") {
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.slice(0, 1000) : "";
    if (!endpoint.startsWith("https://")) return json({ error: "bad_request" }, 400);
    const { data: sub } = await db.from("push_subscriptions").select("user_id").eq("endpoint", endpoint).maybeSingle();
    if (!sub) return json({ error: "not_found" }, 404);
    const mins = Math.min(60, Math.max(5, Number(body.minutes) || 15));
    const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);
    await db.from("nudge_queue").delete().eq("user_id", sub.user_id).eq("kind", "snooze");
    await db.from("nudge_queue").insert({
      user_id: sub.user_id, kind: "snooze", send_at: new Date(Date.now() + mins * 60000).toISOString(),
      title: clip(body.title, 80) || "Diverse Universe", body: clip(body.body, 240) || "Here's your reminder again.", url: "",
    });
    return json({ ok: true, minutes: mins });
  }

  const cfg = await loadConfig();
  if (req.headers.get("x-cron-key") !== cfg.cron_key) return json({ error: "forbidden" }, 403);
  try {
    return json(await sweep());
  } catch (e) {
    console.error("sweep failed", (e as Error).message);
    return json({ error: "sweep_failed" }, 500);
  }
});
