// POST {code, token, save}: keep this device's progress under its code. Only the device that made the code can change it.
import { gate, send, readBody, db, SHAPE, TOKEN_RULE, cleanSave, player, keep } from "./_lib.js";
export default async function handler(req, res) {
  if (!(await gate(req, res, "POST", "w", 40))) return;
  const b = await readBody(req); if (!b) return send(res, 413, { ok: false, msg: "Too big." });
  if (!SHAPE.test(String(b.code)) || !TOKEN_RULE.test(String(b.token))) return send(res, 400, { ok: false, msg: "Bad request." });
  try {
    const p = await player(b.code, b.token); if (!p) return send(res, 403, { ok: false, msg: "That code belongs to another device." });
    p.save = cleanSave(b.save); p.at = Date.now(); await keep(b.code, p); send(res, 200, { ok: true });
  } catch (e) { send(res, 503, { ok: false, msg: "The online service is down." }); }
}
