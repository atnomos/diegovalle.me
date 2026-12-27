// Shared pieces of the online service: save codes, usernames and the leaderboard.
// Data lives in one Neon Postgres database (free plan, connected from Vercel). refs/schema.sql makes its two tables:
//   kv:   (h, f) -> v, used as three small stores:
//     saves:  code -> { save, at, th }    th is a hash of the secret token that owns the code
//     pnames: code -> name                kept apart from saves so a save upload can never undo a rename
//     names:  lower case name -> code     one name, one player
//   hits: request counts per address and minute, for the rate limit. Old rows are cleared as new ones arrive.
// Everything is checked here, because the browser can send anything.
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

const URL_ = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const configured = !!URL_;
const sql = configured ? neon(URL_) : null;

const mem = (globalThis.__sunshineMem ||= { h: new Map(), hits: new Map() });
const hashOf = k => mem.h.get(k) || mem.h.set(k, new Map()).get(k);
// With no database set up the service keeps data in memory, which is for testing on a laptop only. On Vercel it refuses instead.
export const db = configured ? {
  hget: async (h, f) => (await sql`SELECT v FROM kv WHERE h = ${h} AND f = ${f}`)[0]?.v ?? null,
  hsetnx: async (h, f, v) => (await sql`INSERT INTO kv (h, f, v) VALUES (${h}, ${f}, ${v}) ON CONFLICT DO NOTHING RETURNING f`).length === 1,
  hset: (h, f, v) => sql`INSERT INTO kv (h, f, v) VALUES (${h}, ${f}, ${v}) ON CONFLICT (h, f) DO UPDATE SET v = EXCLUDED.v`,
  hdel: (h, f) => sql`DELETE FROM kv WHERE h = ${h} AND f = ${f}`,
  hgetall: async h => Object.fromEntries((await sql`SELECT f, v FROM kv WHERE h = ${h}`).map(r => [r.f, r.v])),
  hit: async (k, ttl) => {
    const [r] = await sql`INSERT INTO hits (k, n, until) VALUES (${k}, 1, now() + make_interval(secs => ${ttl})) ON CONFLICT (k) DO UPDATE SET n = hits.n + 1 RETURNING n`;
    if (r.n === 1) await sql`DELETE FROM hits WHERE until < now()`;
    return r.n;
  },
} : {
  hget: async (h, f) => hashOf(h).get(f) ?? null,
  hsetnx: async (h, f, v) => { const m = hashOf(h); if (m.has(f)) return false; m.set(f, v); return true; },
  hset: async (h, f, v) => { hashOf(h).set(f, v); },
  hdel: async (h, f) => { hashOf(h).delete(f); },
  hgetall: async h => Object.fromEntries(hashOf(h)),
  hit: async k => { const n = (mem.hits.get(k) || 0) + 1; mem.hits.set(k, n); return n; },
};

export const SHAPE = /^[A-HJ-NP-Z][2-9][A-HJ-NP-Z][2-9][A-HJ-NP-Z][2-9]$/;
export const NAME_RULE = /^[A-Za-z0-9_-]{3,16}$/;
export const TOKEN_RULE = /^[a-f0-9]{32}$/;
export const sha = s => createHash("sha256").update(s).digest("hex");
export const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };

export function send(res, status, obj, cache = "no-store") {
  res.statusCode = status; res.setHeader("content-type", "application/json; charset=utf-8"); res.setHeader("cache-control", cache); res.setHeader("x-content-type-options", "nosniff"); res.end(JSON.stringify(obj));
}
export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return parse(req.body) || {};
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 20000) return null; chunks.push(c); }
  return parse(Buffer.concat(chunks).toString("utf8")) || {};
}
const ipOf = req => String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();

// One gate for every request: right method, storage present, not too many from one address.
// The game is also served from Diego's Arcade (GitHub Pages, no functions there), so browsers on that site may call this service.
const ARCADE = "https://diegovalle.me";
export async function gate(req, res, method, kind, limit) {
  res.setHeader("access-control-allow-origin", ARCADE);
  if (req.method === "OPTIONS") { res.statusCode = 204; res.setHeader("access-control-allow-methods", method); res.setHeader("access-control-allow-headers", "content-type"); res.setHeader("access-control-max-age", "86400"); res.end(); return false; }
  if (req.method !== method) { send(res, 405, { ok: false, msg: "Wrong method." }); return false; }
  if (!configured && process.env.VERCEL) { send(res, 503, { ok: false, msg: "The online service is not set up yet." }); return false; }
  try {
    const n = await db.hit(`rl:${kind}:${ipOf(req)}:${Math.floor(Date.now() / 60000)}`, 120);
    if (n > limit) { send(res, 429, { ok: false, msg: "Too many requests. Wait a minute." }); return false; }
  } catch (e) { send(res, 503, { ok: false, msg: "The online service is down." }); return false; }
  return true;
}

// A save is only ever {best: {deed: {tier 1 to 3, score text}}, misc: {achievement: true}}. Anything else is dropped.
const DEEDS = ["blitz", "survivor", "marksman", "stealth"], MISC = ["pacifist", "orders", "firstTry", "energy"];
export function cleanSave(s) {
  const out = { best: {}, misc: {} }; if (!s || typeof s !== "object") return out;
  for (const k of DEEDS) { const b = s.best && s.best[k]; if (!b) continue; const tier = Math.floor(Number(b.tier)); if (tier >= 1 && tier <= 3) out.best[k] = { tier, score: String(b.score ?? "").replace(/[^\w .:%+\-/]/g, "").slice(0, 24) }; }
  for (const k of MISC) if (s.misc && s.misc[k]) out.misc[k] = true;
  return out;
}

// Find a player, or make the record the first time a device speaks. Returns null when the token is not the owner's.
export async function player(code, token) {
  const th = sha(token); let p = parse(await db.hget("saves", code));
  if (!p) {
    const fresh = { save: { best: {}, misc: {} }, at: Date.now(), th };
    if (await db.hsetnx("saves", code, JSON.stringify(fresh))) return fresh;
    p = parse(await db.hget("saves", code));
  }
  return p && p.th === th ? p : null;
}
export const keep = (code, p) => db.hset("saves", code, JSON.stringify(p));
