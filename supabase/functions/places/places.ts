// Shop search for Errand run: finds branches near a rough spot. Nothing is kept except how many lookups were made.
type Found = { pid: string; name: string; addr: string; lat: number; lng: number };
type Deps = { key: string; fetch: typeof fetch; allowed: (user: string) => Promise<boolean>; take: (user: string, n: number) => Promise<string> };
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const words = (v: string) => v.toLowerCase().normalize("NFKD").replace(/['’`.]/g, "").replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean);
const pt = (v: any) => (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 180 ? { lat: Math.round(v.lat * 100) / 100, lng: Math.round(v.lng * 100) / 100 } : null);
const FIELDS = ["id", "displayName", "formattedAddress", "location", "businessStatus"];
const tidy = (p: any): Found | null => p?.id && p.location && (p.businessStatus || "OPERATIONAL") === "OPERATIONAL" ? { pid: p.id, name: p.displayName?.text || "", addr: p.formattedAddress || "", lat: p.location.latitude, lng: p.location.longitude } : null;
// Asking for "Aldi" can bring back other supermarkets. If any really are that shop, keep only those
export function sameShop(q: string, list: Found[]) {
  const want = words(q).join(""), hit = list.filter((x) => words(x.name).join("").includes(want));
  return hit.length ? hit : list;
}
async function search(d: Deps, q: string, near: { lat: number; lng: number } | null, region: string, size: number) {
  const body: any = { textQuery: q, pageSize: size };
  if (region) body.regionCode = region;
  if (near) body.locationBias = { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 20000 } };
  const r = await d.fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": d.key, "x-goog-fieldmask": FIELDS.map((f) => "places." + f).join(",") }, body: JSON.stringify(body), signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error("google " + r.status);
  return ((await r.json()).places || []).map(tidy).filter(Boolean) as Found[];
}
async function byId(d: Deps, pid: string) {
  const r = await d.fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(pid), { headers: { "x-goog-api-key": d.key, "x-goog-fieldmask": FIELDS.join(",") }, signal: AbortSignal.timeout(9000) });
  if (r.status === 404 || r.status === 400) return [];
  if (!r.ok) throw new Error("google " + r.status);
  const x = tidy(await r.json()); return x ? [x] : [];
}
export async function handlePlaces(body: any, user: string | null, d: Deps): Promise<{ status: number; body: unknown }> {
  if (!user) return { status: 401, body: { error: "signed_out" } };
  if (!(await d.allowed(user))) return { status: 403, body: { error: "not_yet" } };
  if (body?.hello) return { status: 200, body: { ok: true, ready: !!d.key } };
  if (!d.key) return { status: 503, body: { error: "not_set_up" } };
  const region = /^[A-Za-z]{2}$/.test(body?.region || "") ? body.region.toUpperCase() : "";
  const find = (Array.isArray(body?.find) ? body.find : []).slice(0, 12).map((x: any) => ({ k: clip(x?.k, 40), q: clip(x?.q, 80), where: clip(x?.where, 160), pid: /^[A-Za-z0-9_-]{10,300}$/.test(x?.pid || "") ? x.pid : "" })).filter((x: any) => x.k && (x.q || x.pid));
  const start = clip(body?.start, 160), home = clip(body?.home, 160);
  let near = pt(body?.near);
  if (!near && !start) return { status: 400, body: { error: "no_start" } };
  const n = find.length + (start ? 1 : 0) + (home ? 1 : 0);
  if (!n) return { status: 400, body: { error: "nothing" } };
  const took = await d.take(user, n);
  if (took !== "ok") return { status: took === "bad" ? 400 : 429, body: { error: took === "day" ? "day_limit" : took === "month" ? "month_limit" : "bad" } };
  let from: Found | null = null, back: Found | null = null;
  if (start) { from = (await search(d, start, near, region, 1))[0] || null; if (!from) return { status: 200, body: { error: "start_unknown" } }; near = { lat: from.lat, lng: from.lng }; }
  const found: Record<string, Found[]> = {};
  await Promise.all([
    ...find.map(async (x: any) => {
      try { found[x.k] = x.pid ? await byId(d, x.pid) : x.where ? (await search(d, `${x.q}, ${x.where}`, near, region, 3)).slice(0, 1) : sameShop(x.q, await search(d, x.q, near, region, 20)); }
      catch (e) { console.error("lookup failed", (e as Error).message); found[x.k] = []; (found as any)._err = true; }
    }),
    home ? search(d, home, near, region, 1).then((r) => { back = r[0] || null; }).catch(() => {}) : null,
  ]);
  const bad = (found as any)._err; delete (found as any)._err;
  if (bad && !Object.values(found).some((x) => x.length)) return { status: 502, body: { error: "failed" } };
  const spot = (x: Found | null) => x && { lat: x.lat, lng: x.lng };
  return { status: 200, body: { start: spot(from), home: spot(back), found } };
}
