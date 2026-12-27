// POST {code, token, name}: take a username. One name belongs to one player; the old one is let go.
import { gate, send, readBody, db, SHAPE, TOKEN_RULE, NAME_RULE, player } from "./_lib.js";
import { badName } from "./_names.js";
export default async function handler(req, res) {
  if (!(await gate(req, res, "POST", "w", 40))) return;
  const b = await readBody(req); if (!b) return send(res, 413, { ok: false, msg: "Too big." });
  const name = String(b.name || "").trim();
  if (!SHAPE.test(String(b.code)) || !TOKEN_RULE.test(String(b.token))) return send(res, 400, { ok: false, msg: "Bad request." });
  if (!NAME_RULE.test(name)) return send(res, 200, { ok: false, msg: "3 to 16 letters, numbers, _ or -." });
  if (badName(name)) return send(res, 200, { ok: false, refused: true, msg: "That name won't work here. Rethink it and try another." });
  try {
    const p = await player(b.code, b.token); if (!p) return send(res, 403, { ok: false, msg: "That code belongs to another device." });
    const low = name.toLowerCase();
    if (!(await db.hsetnx("names", low, b.code)) && (await db.hget("names", low)) !== b.code) return send(res, 200, { ok: false, taken: true, msg: "That name is taken." });
    const was = await db.hget("pnames", b.code), old = was && was.toLowerCase(); if (old && old !== low && (await db.hget("names", old)) === b.code) await db.hdel("names", old);
    await db.hset("pnames", b.code, name); send(res, 200, { ok: true, name });
  } catch (e) { send(res, 503, { ok: false, msg: "The online service is down." }); }
}
