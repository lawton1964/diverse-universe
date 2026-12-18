// Diverse Universe — cloud AI coach.
// Holds the app owner's Anthropic key (secret ANTHROPIC_API_KEY) so signed-in
// users get the coach without their own key. Each user gets a daily limit.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const DAILY_LIMIT = Number(Deno.env.get("AI_DAILY_LIMIT") || 20);
const MODEL = Deno.env.get("AI_MODEL") || "claude-haiku-5-5";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

const GUARD = [
  "You are the AI inside Diverse Universe, a calm focus app for adults with ADHD and dyslexia.",
  "Stay on productivity, focus, planning, wellbeing and the user's own tasks.",
  "Use plain, short sentences and everyday words. Be warm, never preachy. Never use em dashes; use commas or full stops instead.",
  "If someone seems in crisis or at risk of harm, gently encourage them to contact Lifeline (13 11 14 in Australia) or local emergency services.",
].join("\n");

const ADMIN_RULES = `Pull out the ONE main item.
Rules:
- kind: "bill" (money to pay), "appointment" (a time to be somewhere) or "booking" (travel, a stay, a service, tickets, a reservation).
- title: 1 to 4 plain words people would say, e.g. "Electricity", "Dentist", "Car service", "Beach house".
- amount: the amount due, number only, for bills. Else "".
- date: YYYY-MM-DD. The due date of a bill, the day of an appointment, or the first day of a booking. Work out "Friday" or "tomorrow" from today's date. "" if none.
- end: YYYY-MM-DD, the last day of a booking that runs over several days. Else "".
- time: HH:MM in 24 hours if stated, else "".
- place: a short place name if stated, else "".
- ref: a booking or reference number if stated, else "". Never copy account numbers, card numbers, passwords or codes for logging in.
- repeat: "monthly", "quarterly", "yearly", "weekly" or "fortnightly" only if the bill clearly repeats, else "none".
- note: one short, kind sentence. If there is no bill, appointment or booking, say so and leave title "".
Reply with JSON only, no other text:
{"kind":"bill","title":"","amount":"","date":"","end":"","time":"","place":"","ref":"","repeat":"none","note":""}`;

const MODES: Record<string, { system: string; maxTokens: number }> = {
  chat: { system: "", maxTokens: 700 },
  dump: {
    maxTokens: 900,
    system: `The user has typed a messy brain dump. Turn it into a short, clear task list.
Rules:
- Split it into separate tasks. Each task: start with a verb, max 8 words, keep the user's meaning.
- role is "Do" (they do it), "Delegate" (someone else could do it) or "Coach" (helping or talking with a person).
- top: true for at most 3 tasks that matter most today. Everything else false.
- Ideas, worries or "someday" things that are not tasks for today go in "park" (short phrases).
- one_thing: the single task to start with, copied exactly from tasks.
- note: one short, kind sentence.
Reply with JSON only, no other text:
{"tasks":[{"text":"","role":"Do","top":false}],"park":[""],"one_thing":"","note":""}`,
  },
  photo: {
    maxTokens: 1600,
    system: `The user has sent a photo of their own handwritten notes (a to-do list, notebook page, sticky notes or whiteboard).
Read the handwriting carefully, then turn it into a short, clear task list.
Rules:
- transcript: what you can read, one line per line of writing, in the user's words. Write [unclear] for words you can't read. Leave out anything crossed out.
- Items that are ticked, crossed out or marked done are finished: leave them out of tasks.
- The photo may be a printed "Diverse Universe · Today" sheet (it says DU-SHEET at the bottom). Its printed items are already on the user's list (see "Already on today's list"). Put printed items whose box is ticked, crossed or filled into "done", copying the text exactly as it appears in that list. Never put printed items into tasks. Only handwritten additions become tasks or park items. Faces circled under "How did today feel?" go in "feelings" (use the printed names).
- Also put any handwritten note that clearly says an item from "Already on today's list" is done into "done".
- Split into separate tasks. Each task: start with a verb, max 8 words, keep the user's meaning. If they also typed notes, include those too.
- role is "Do" (they do it), "Delegate" (someone else could do it) or "Coach" (helping or talking with a person).
- top: true for at most 3 tasks that matter most today, using stars, underlines, circles or "!" in the notes as hints. Everything else false.
- Ideas, worries, doodled thoughts or "someday" things go in "park" (short phrases).
- one_thing: the single task to start with, copied exactly from tasks.
- note: one short, kind sentence. If the photo has no readable handwriting or isn't notes, say so kindly, ask for a flatter, closer photo in good light, and return empty lists.
Reply with JSON only, no other text:
{"transcript":"","tasks":[{"text":"","role":"Do","top":false}],"park":[""],"done":[""],"feelings":[""],"one_thing":"","note":""}`,
  },
  extract: {
    maxTokens: 900,
    system: `The user has shared something into their focus app: usually an email, a message or a web page. It starts with today's date.
Pull out only the things the user themself may need to do, attend or remember.
Rules:
- At most 6 items. Fewer is better. Skip newsletters, adverts, marketing, receipts with nothing to do, and email signatures.
- text: starts with a verb, max 10 words, plain words, keep names and places (e.g. "Go to dentist at Point Cook Dental").
- kind: "event" (has a set time or appointment), "deadline" (due by a date) or "task" (no date).
- date: YYYY-MM-DD if a date is stated or clearly implied (work out "Friday" or "tomorrow" from today's date), else "".
- time: HH:MM in 24 hours if stated, else "".
- note: one short, kind sentence. If there is nothing to do, say so and return an empty list.
Reply with JSON only, no other text:
{"items":[{"text":"","kind":"task","date":"","time":""}],"note":""}`,
  },
  admin: {
    maxTokens: 400,
    system: `The user has shared an email or typed a note about a bill, an appointment or a booking. It starts with today's date.
${ADMIN_RULES}`,
  },
  admin_photo: {
    maxTokens: 400,
    system: `The user has sent a photo of a letter, a bill, an appointment card or a booking confirmation. Their message starts with today's date.
${ADMIN_RULES}`,
  },
  stuck: {
    maxTokens: 500,
    system: `The user is stuck starting a task. Break it into tiny, concrete first steps.
Rules:
- 3 to 5 steps. Each step: starts with a verb, max 10 words, doable in 2 to 10 minutes.
- Step 1 must be so small it takes under 2 minutes (e.g. open the file, write one rough line).
- encouragement: one short, kind sentence, no exclamation marks.
Reply with JSON only, no other text:
{"steps":[""],"encouragement":""}`,
  },
};

const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "not_signed_in" }, 401);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "not_configured" }, 503);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const mode = MODES[body?.mode] ? body.mode : null;
  if (!mode) return json({ error: "bad_mode" }, 400);

  // Plus check (only enforced once the server switch 'plus_gate' is on)
  const plusRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_plus_status`, {
    method: "POST",
    headers: { apikey: ANON, authorization: auth, "content-type": "application/json" },
    body: "{}",
  });
  if (!plusRes.ok) return json({ error: "not_signed_in" }, 401);
  const plus = await plusRes.json();
  // The Android app stays free until Google Play payments are added (Play doesn't allow web payments
  // inside the app). The daily limit below still applies.
  const android = body?.client === "android";
  if (plus?.gate && !plus?.active && !android) return json({ error: "plus_required", trial_ends: plus.trial_ends }, 402);

  // Count this call against the user's daily limit (runs as the user, so auth.uid() is theirs)
  const usageRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/bump_ai_usage`, {
    method: "POST",
    headers: { apikey: ANON, authorization: auth, "content-type": "application/json" },
    body: "{}",
  });
  // An invalid or expired token is rejected here, so this doubles as the sign-in check
  if (!usageRes.ok) return json({ error: "not_signed_in" }, 401);
  const used = Number(await usageRes.json());
  if (used > DAILY_LIMIT) return json({ error: "daily_limit", limit: DAILY_LIMIT }, 429);

  const cfg = MODES[mode];
  const context = clip(body.context, 8000);
  const system = mode === "chat" ? `${GUARD}\n\n${context}` : `${GUARD}\n\n${cfg.system}${context ? `\n\nAbout the user's day:\n${context}` : ""}`;

  let messages: { role: string; content: unknown }[];
  if (mode === "chat") {
    const hist = Array.isArray(body.history) ? body.history.slice(-12) : [];
    messages = hist
      .map((m: any) => ({ role: m?.role === "user" ? "user" : "assistant", content: clip(m?.text, 2000) }))
      .filter((m: any) => m.content.trim());
    while (messages.length && messages[0].role !== "user") messages.shift();
  } else if (mode === "photo" || mode === "admin_photo") {
    const img = body.image || {};
    const type = ["image/jpeg", "image/png", "image/webp"].includes(img.media_type) ? img.media_type : null;
    const data = typeof img.data === "string" ? img.data : "";
    if (!type || !data || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) return json({ error: "empty" }, 400);
    if (data.length > 6_000_000) return json({ error: "image_too_big" }, 413);
    const typed = clip(body.input, 3000).trim();
    messages = [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: type, data } },
        { type: "text", text: mode === "admin_photo" ? `${typed}\nHere is the letter.`.trim() : typed ? `Here are my handwritten notes. I also typed this:\n${typed}` : "Here are my handwritten notes." },
      ],
    }];
  } else {
    messages = [{ role: "user", content: clip(body.input, 4000) }];
  }
  if (!messages.length || (typeof messages[0].content === "string" && !messages[0].content.trim())) return json({ error: "empty" }, 400);

  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: cfg.maxTokens, system, messages }),
    });
    if (res.ok || (res.status !== 429 && res.status < 500)) break;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  if (!res || !res.ok) {
    console.error("anthropic error", res?.status, await res?.text());
    return json({ error: "ai_unavailable" }, 502);
  }
  const data = await res.json();
  const text = (data.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
  return json({ text, used, limit: DAILY_LIMIT });
});
