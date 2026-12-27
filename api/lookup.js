// GET ?code=K4M7R2: the progress kept under a code, for playing with it as a guest.
import { gate, send, db, SHAPE, parse } from "./_lib.js";
export default async function handler(req, res) {
  if (!(await gate(req, res, "GET", "r", 30))) return;
  const code = String(new URL(req.url, "http://x").searchParams.get("code") || "").toUpperCase();
  if (!SHAPE.test(code)) return send(res, 400, { ok: false, msg: "Bad code." });
  try {
    const p = parse(await db.hget("saves", code)); if (!p || !p.save || !Object.keys(p.save.best || {}).length && !Object.keys(p.save.misc || {}).length) return send(res, 404, { ok: false, msg: "No progress found." });
    send(res, 200, { ok: true, name: await db.hget("pnames", code), save: p.save });
  } catch (e) { send(res, 503, { ok: false, msg: "The online service is down." }); }
}
