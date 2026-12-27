// GET: everyone who has earned something, and what it is. Opening the page makes a player, so visitors and bots with nothing earned are left out. Codes and tokens never leave the server.
import { gate, send, db, parse } from "./_lib.js";
export default async function handler(req, res) {
  if (!(await gate(req, res, "GET", "r", 120))) return;
  try {
    const [saves, names] = [await db.hgetall("saves"), await db.hgetall("pnames")], rows = [];
    for (const [code, name] of Object.entries(names)) { const p = parse(saves[code]); if (name && p && p.save && (Object.keys(p.save.best || {}).length || Object.keys(p.save.misc || {}).length)) rows.push({ name, save: p.save }); }
    send(res, 200, { ok: true, rows: rows.slice(0, 2000) }, "public, max-age=0, s-maxage=5");
  } catch (e) { send(res, 503, { ok: false, msg: "The online service is down." }); }
}
