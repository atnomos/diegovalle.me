// Save codes. Every device has one 6 character code, letters and numbers taking turns (like K4M7R2). Enter another device's code and you play
// with that device's progress, rank and achievements for as long as this tab stays open. Your own save is never touched.
// Usernames and the leaderboard ride on the same store: one entry per code, holding that device's progress and its name.
// Codes, names and the board live on the online service (api/ on Vercel). When that cannot be reached, as when the game is opened from a plain
// file server, everything falls back to this browser only, and goes online by itself the next time the service answers.
import { RANKS } from "./medals.js";

const OWN = "sunshine-code", BOOK = "sunshine-codes", GUEST = "sunshine-guest", NAME = "sunshine-name", TOK = "sunshine-token", CLAIMED = "sunshine-name-claimed";
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ", DIGITS = "23456789";   // no I or O, no 0 or 1: nothing to misread
const SHAPE = /^[A-HJ-NP-Z][2-9][A-HJ-NP-Z][2-9][A-HJ-NP-Z][2-9]$/;

const pick = (set, n) => set[n % set.length];
function fresh() {
  const n = new Uint32Array(6); (globalThis.crypto || { getRandomValues: a => a.map(() => Math.random() * 4294967296) }).getRandomValues(n);
  return [...n].map((v, i) => pick(i % 2 ? DIGITS : LETTERS, v)).join("");
}
const read = (area, key) => { try { return JSON.parse(area.getItem(key)); } catch (e) { return null; } };
const write = (area, key, v) => { try { area.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } };

// ---------- the online service ----------
// The token is the secret that proves a code is yours. It never leaves this browser except to the service, and the service only keeps a hash of it.
function token() {
  let t = read(localStorage, TOK);
  if (typeof t !== "string" || !/^[a-f0-9]{32}$/.test(t)) {
    const a = new Uint8Array(16); (globalThis.crypto || { getRandomValues: x => x.map(() => Math.random() * 256) }).getRandomValues(a);
    t = [...a].map(v => v.toString(16).padStart(2, "0")).join(""); write(localStorage, TOK, t);
  }
  return t;
}
// The copy in Diego's Arcade has no api/ of its own, so it talks to the one on Vercel.
const API = /(^|\.)diegovalle\.me$/.test(globalThis.location?.hostname || "") ? "https://sunshine-protocol.vercel.app/api/" : "/api/";
let downUntil = 0, online = false;
// null means the service cannot be reached; otherwise whatever it answered, with its status.
async function call(path, body) {
  if (Date.now() < downUntil) return null;
  try {
    const r = await fetch(API + path, body ? { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    if (!(r.headers.get("content-type") || "").includes("json") || r.status === 503) throw new Error("no service");
    const j = await r.json(); online = true; return { status: r.status, ...j };
  } catch (e) { online = false; downUntil = Date.now() + 20000; return null; }
}
export const isOnline = () => online;
export async function checkOnline() { downUntil = 0; const r = await call("board"); return !!(r && r.ok); }

const local = {
  async put(code, save) { const b = read(localStorage, BOOK) || {}; b[code] = { ...(b[code] || {}), save, at: Date.now() }; write(localStorage, BOOK, b); },
  async get(code) { const b = read(localStorage, BOOK); return b && b[code] ? b[code].save : null; },
  async setName(code, name) { const b = read(localStorage, BOOK) || {}; b[code] = { save: { best: {}, misc: {} }, ...(b[code] || {}), name, at: Date.now() }; write(localStorage, BOOK, b); },
  async all() { return read(localStorage, BOOK) || {}; },
  // every name in use by someone other than this device, lower case
};
// Who is on the board: from the service when it answers (names and progress only), otherwise from this browser (with codes, to tell which row is yours).
async function rows() {
  const r = await call("board"); if (r && r.ok) return r.rows;
  return Object.entries(await local.all()).filter(([, e]) => e.name && e.save).map(([code, e]) => ({ code, name: e.name, save: e.save }));
}
const store = {
  async put(code, save) { await local.put(code, save); call("publish", { code, token: token(), save }); },   // kept here at once, sent on without waiting
  async get(code) { const r = await call("lookup?code=" + code); return r ? (r.ok ? r.save : null) : local.get(code); },
  // every name in use by someone other than this device, lower case
  async names() { const me = myCode(), mine = (myName() || "").toLowerCase(); return new Set((await rows()).filter(e => (e.code ? e.code !== me : e.name.toLowerCase() !== mine)).map(e => e.name.toLowerCase())); },
};

export function myCode() {
  let c = read(localStorage, OWN);
  if (typeof c !== "string" || !SHAPE.test(c)) { c = fresh(); write(localStorage, OWN, c); }
  return c;
}
export const clean = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
// This device's progress, kept under its code so another device can ask for it.
export function publish(save) { if (!guest() && save && save.best) { store.put(myCode(), save); ensureName().catch(() => {}); } }   // every device that plays gets a name, so it shows on the board

// The code someone else's progress is being played under right now, or null.
export function guest() { const g = read(sessionStorage, GUEST); return g && g.code && g.save ? g : null; }
export function setGuestSave(save) { const g = guest(); if (g) write(sessionStorage, GUEST, { code: g.code, save }); }
export function leaveGuest() { try { sessionStorage.removeItem(GUEST); } catch (e) {} }
export async function useCode(input) {
  const code = clean(input);
  if (!SHAPE.test(code)) return { ok: false, msg: "A code is 6 characters, letters and numbers taking turns, like K4M7R2." };
  if (code === myCode()) return { ok: false, msg: "That is this device's own code." };
  const save = await store.get(code);
  if (!save) return { ok: false, msg: "No progress found for that code." };
  write(sessionStorage, GUEST, { code, save });
  return { ok: true, code, msg: "Playing with progress from " + code + ". Your own save is untouched." };
}

// ---------- usernames ----------
export const NAME_RULE = /^[A-Za-z0-9_-]{3,16}$/;
const ADJ = ["Quiet", "Neon", "Rogue", "Static", "Hollow", "Lunar", "Ember", "Cobalt", "Silent", "Rapid", "Iron", "Frost", "Velvet", "Pale", "Crimson"];
const NOUN = ["Fox", "Heron", "Wolf", "Falcon", "Moth", "Viper", "Raven", "Otter", "Lynx", "Comet", "Cipher", "Ranger", "Specter", "Anchor"];   // 7 letters at most each, so a name with two digits fits in 16
const roll = n => { const a = new Uint32Array(1); (globalThis.crypto || { getRandomValues: x => { x[0] = Math.random() * 4294967296; } }).getRandomValues(a); return a[0] % n; };
export async function randomName() {
  const taken = await store.names(); let n = "";
  for (let i = 0; i < 60; i++) { n = ADJ[roll(ADJ.length)] + NOUN[roll(NOUN.length)] + String(10 + roll(90)); if (!taken.has(n.toLowerCase())) return n; }
  return n.slice(0, 13) + String(100 + roll(900));
}
export const myName = () => { const n = read(localStorage, NAME); return typeof n === "string" && NAME_RULE.test(n) ? n : null; };
// Every device has a name from the start; the first time it is asked for, one is made up.
// Name changes wait their turn, one at a time, so a background claim of the old name can never land after a rename.
let nameChain = Promise.resolve();
const inTurn = fn => { const p = nameChain.then(fn); nameChain = p.catch(() => {}); return p; };
export const ensureName = () => inTurn(pickName);
export const setName = raw => inTurn(() => claim(raw));
async function pickName() {
  let n = myName();
  // a name from before the online service is claimed the first time the service answers; if someone else has it by then, a new one is made up
  if (n) { if (read(localStorage, CLAIMED) === n) return n; const r = await claim(n); if (r.ok || !r.taken) return n; }
  for (let i = 0; i < 8; i++) { n = await randomName(); const r = await claim(n); if (r.ok) return n; if (!r.taken) { write(localStorage, NAME, n); return n; } }
  return n;
}
async function claim(raw) {
  const name = String(raw || "").trim();
  if (!NAME_RULE.test(name)) return { ok: false, msg: "3 to 16 letters, numbers, _ or -." };
  const r = await call("name", { code: myCode(), token: token(), name });
  if (r) {
    if (r.ok) { write(localStorage, NAME, name); write(localStorage, CLAIMED, name); await local.setName(myCode(), name); return { ok: true, name, msg: "Saved." }; }
    return { ok: false, taken: !!r.taken, refused: !!r.refused, msg: r.msg || "Could not save that name." };
  }
  if ((await store.names()).has(name.toLowerCase())) return { ok: false, taken: true, msg: "That name is taken." };
  write(localStorage, NAME, name); await local.setName(myCode(), name);
  return { ok: true, name, msg: "Saved." };
}

// ---------- leaderboard ----------
const need = i => (i ? parseInt(RANKS[i].need.replace("All ", ""), 10) : 0);
// What a save is worth: tiers across the four deeds (the rank is read off this), then how many extra achievements.
export function standing(save) {
  const tiers = ["blitz", "survivor", "marksman", "stealth"].reduce((n, k) => n + ((save && save.best && save.best[k] && save.best[k].tier) || 0), 0);
  let i = 0; while (i + 1 < RANKS.length && need(i + 1) <= tiers) i++;
  return { tiers, extras: Object.keys((save && save.misc) || {}).length, rank: RANKS[i].name, rankIndex: i };
}
export async function board() {
  const me = myCode(), mine = (myName() || "").toLowerCase(), list = (await rows()).map(e => ({ name: e.name, me: e.code ? e.code === me : e.name.toLowerCase() === mine, save: e.save, ...standing(e.save) }));
  return list.filter(e => e.tiers || e.extras).sort((a, b) => b.tiers - a.tiers || b.extras - a.extras || a.name.localeCompare(b.name));
}
