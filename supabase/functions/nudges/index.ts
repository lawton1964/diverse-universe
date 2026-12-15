// Diverse Universe — gentle nudges (web push).
// Runs every minute from pg_cron (mode "cron", checked with a key kept in Vault),
// or when a signed-in person taps "Send me a test nudge" (mode "test").
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = "https://lawton1964.github.io/diverse-universe/";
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
function localNow(tz: string) {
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

async function sendToUser(userId: string, payload: Record<string, unknown>) {
  await loadConfig();
  const { data: subs } = await db.from("push_subscriptions").select("endpoint,p256dh,auth,fail_count").eq("user_id", userId);
  let sent = 0;
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: "normal" });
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

// Life admin: the day-before reminder (names only, never amounts, on a lock screen)
function adminLine(data: any, day: string): string | null {
  const ap = data?.adminPrefs || {};
  if (!ap.on || ap.remind === false || ap.push === false || ap.hideDay === day) return null;
  const toNum = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
  const today = toNum(day);
  const ok = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const items = (Array.isArray(data?.lifeAdmin) ? data.lifeAdmin : []).filter((x: any) => {
    if (!x || x.done || !ok(x.date) || !x.title || x.hideDay === day) return false;
    if (x.kind !== "bill" && toNum(x.end && ok(x.end) ? x.end : x.date) < today) return false;
    const n = toNum(x.date) - today;
    if (ok(x.remindDay)) return toNum(x.remindDay) <= today;
    return n === 1 || (x.kind === "bill" && n <= 0 && n >= -7);
  });
  if (!items.length) return null;
  const x = items[0];
  const n = toNum(x.date) - today;
  const t = String(x.title).slice(0, 40);
  const first = x.kind === "bill" ? (n < 0 ? `Still to pay: ${t}.` : n === 0 ? `${t} is due today.` : `${t} is due tomorrow.`) : `${t} is ${n === 0 ? "today" : "tomorrow"}.`;
  const more = items.length > 1 ? ` And ${items.length - 1} more.` : "";
  return `${first}${more} Open Life admin when you're ready.`;
}

async function sweep() {
  const out = { queued: 0, daily: 0 };
  // 1) Timer and rabbit-hole nudges the person scheduled themselves
  const { data: due } = await db.from("nudge_queue").select("*").lte("send_at", new Date().toISOString()).limit(200);
  for (const q of due || []) {
    await db.from("nudge_queue").delete().eq("id", q.id);
    if (Date.now() - new Date(q.send_at).getTime() > 15 * 60000) continue; // too late to be useful
    const { data: pref } = await db.from("nudge_prefs").select("enabled,timer").eq("user_id", q.user_id).maybeSingle();
    if (!pref?.enabled || pref.timer === false) continue;
    out.queued += await sendToUser(q.user_id, { title: q.title || "Diverse Universe", body: q.body || "", tag: q.kind, url: APP_URL + (q.url || "") });
  }

  // 2) Daily nudges: morning, midday, evening, comeback (max 2 a day, never in quiet hours)
  const { data: prefs } = await db.from("nudge_prefs").select("*").eq("enabled", true).limit(2000);
  for (const p of prefs || []) {
    const { day, mins, dow } = localNow(p.tz);
    const { data: logs } = await db.from("nudge_log").select("kind,sent_at").eq("user_id", p.user_id).eq("day", day);
    const sentKinds = new Set((logs || []).map((l: any) => l.kind));
    const { data: st } = await db.from("user_state").select("data,updated_at").eq("user_id", p.user_id).maybeSingle();
    const data = st?.data || {};

    // End-of-day check-in: at the time and on the days the person chose (it's theirs, so no daily cap)
    if (p.checkin && !sentKinds.has("checkin") && String(p.checkin_days ?? "1234567").includes(String(dow)) && inWindow(mins, p.checkin_at, 120)) {
      const done = (Array.isArray(data.feelingsLogs) ? data.feelingsLogs : []).some((l: any) => l && l.date === day);
      if (!done) {
        const { error } = await db.from("nudge_log").insert({ user_id: p.user_id, day, kind: "checkin" });
        if (!error) out.daily += await sendToUser(p.user_id, { title: "End-of-day check-in", body: pick(LINES.checkin), tag: "checkin", url: APP_URL + "#mood" });
        continue;
      }
    }

    if (quiet(mins, p.quiet_from, p.quiet_to)) continue;
    if (p.weekly !== false && dow === 7 && !sentKinds.has("weekly") && inWindow(mins, "17:30", 180)) {
      const { error } = await db.from("nudge_log").insert({ user_id: p.user_id, day, kind: "weekly" });
      if (!error) { out.daily += await sendToUser(p.user_id, { title: "Your week", body: weekSummary(data, day), tag: "weekly", url: APP_URL + "#pulse" }); continue; }
    }
    if (!sentKinds.has("admin") && inWindow(mins, "18:30", 150)) {
      const line = adminLine(data, day);
      if (line) {
        const { error } = await db.from("nudge_log").insert({ user_id: p.user_id, day, kind: "admin" });
        if (!error) { out.daily += await sendToUser(p.user_id, { title: "Life admin", body: line, tag: "admin", url: APP_URL + "?plans=admin" }); continue; }
      }
    }
    if ([...sentKinds].filter((k) => ["morning", "midday", "evening", "comeback"].includes(k as string)).length >= 2) continue;
    const thing = p.show_task ? oneThing(data) : null;
    const wins = todaysWins(data, day);
    let kind = "", body = "";

    if (p.morning && !sentKinds.has("morning") && inWindow(mins, p.morning_at)) {
      kind = "morning"; body = pick(thing ? LINES.morningTask(thing) : LINES.morning);
    } else if (p.midday && !sentKinds.has("midday") && inWindow(mins, p.midday_at) && !wins.some((w: any) => w.type === "focus")) {
      kind = "midday"; body = pick(thing ? LINES.middayTask(thing) : LINES.midday);
    } else if (p.evening && !sentKinds.has("evening") && inWindow(mins, p.evening_at)) {
      const summary = daySummary(wins);
      if (summary) { kind = "evening"; body = summary; }
    }
    if (!kind && p.comeback && st?.updated_at && mins >= 600 && mins < 1140) {
      const away = Date.now() - new Date(st.updated_at).getTime();
      if (away > 3 * 86400000) {
        const { data: last } = await db.from("nudge_log").select("sent_at").eq("user_id", p.user_id).eq("kind", "comeback").gt("sent_at", st.updated_at).limit(1);
        if (!last?.length) { kind = "comeback"; body = pick(LINES.comeback); }
      }
    }
    if (!kind) continue;
    const { error } = await db.from("nudge_log").insert({ user_id: p.user_id, day, kind });
    if (error) continue; // already sent by an overlapping run
    out.daily += await sendToUser(p.user_id, { title: "Diverse Universe", body, tag: kind, url: APP_URL });
  }
  return out;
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

  const cfg = await loadConfig();
  if (req.headers.get("x-cron-key") !== cfg.cron_key) return json({ error: "forbidden" }, 403);
  try {
    return json(await sweep());
  } catch (e) {
    console.error("sweep failed", (e as Error).message);
    return json({ error: "sweep_failed" }, 500);
  }
});
