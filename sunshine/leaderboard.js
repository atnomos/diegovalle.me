// The leaderboard, in the same panel as Settings: a tab for the overall board and one for each achievement. The first three places get a gold, silver
// or bronze trophy. Each name is set in the typeface of that player's rank (the ones on the results screen), which is how you read the rank.
// Click a name for that player's stats, BACK for the list.
import { board, checkOnline, isOnline } from "./savecode.js";
import { statsHTML, statsCSS, rankCSS, loadFonts } from "./achievements.js";
import { TIERS } from "./medals.js";

const TABS = [["OVERALL", null], ["BLITZ", "blitz"], ["SURVIVOR", "survivor"], ["MARKSMAN", "marksman"], ["STEALTH", "stealth"]];
const CSS = `
#lbp { position: fixed; inset: 0; z-index: 100000; display: flex; align-items: center; justify-content: center; background: rgba(2,6,4,.84); font-family: "IBM Plex Mono", ui-monospace, monospace; color: #e9fff1; }
#lbp .panel { width: min(640px, 94vw); height: min(640px, 92vh); display: flex; flex-direction: column; background: rgba(2,8,5,.88); border: 1px solid rgba(93,255,154,.35); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
#lbp header { padding: clamp(14px, 2.4vw, 22px) clamp(16px, 3vw, 28px) 0; }
#lbp h2 { margin: 0; font: 900 clamp(20px, 3.2vw, 28px) "Orbitron", "Big Shoulders Display", Impact, sans-serif; letter-spacing: .12em; color: #fff; text-shadow: -2px 0 rgba(255,30,70,.8), 2px 0 rgba(30,230,255,.8), 0 0 16px rgba(255,255,255,.35); }
#lbp .tabs { display: flex; flex-wrap: wrap; gap: 0; margin-top: 12px; border-bottom: 1px solid rgba(93,255,154,.2); min-height: 43px; }
#lbp .tabs[hidden] { display: flex; visibility: hidden; }
#lbp .tab { font: 400 12px "IBM Plex Mono", monospace; letter-spacing: .2em; color: #8fbfa0; background: none; border: 0; padding: 11px clamp(6px, 1.4vw, 13px); cursor: pointer; transition: color .15s, text-shadow .15s; }
#lbp .tab::before, #lbp footer button::before { content: ">"; display: inline-block; width: 1.1em; margin-left: -.2em; opacity: 0; transform: translateX(-6px); transition: opacity .15s, transform .15s; }
#lbp .tab:hover, #lbp .tab:focus-visible, #lbp footer button:hover, #lbp footer button:focus-visible { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); outline: none; }
#lbp .tab:hover::before, #lbp .tab:focus-visible::before, #lbp footer button:hover::before, #lbp footer button:focus-visible::before, #lbp .tab[aria-selected=true]::before, #lbp footer button.go::before { opacity: 1; transform: none; }
#lbp .tab[aria-selected=true] { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); }
#lbp .body { flex: 1; overflow: auto; padding: 6px clamp(16px, 3vw, 28px) 10px; position: relative; scrollbar-width: none; overscroll-behavior: contain; scroll-behavior: smooth; --ft: 0px; --fb: 0px;
  mask-image: linear-gradient(to bottom, transparent 0, #000 var(--ft), #000 calc(100% - var(--fb)), transparent 100%); -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--ft), #000 calc(100% - var(--fb)), transparent 100%); }
#lbp .body::-webkit-scrollbar { display: none; }
#lbp footer { display: flex; gap: 8px; justify-content: flex-end; padding: 14px clamp(16px, 3vw, 28px) clamp(14px, 2.4vw, 22px); border-top: 1px solid rgba(93,255,154,.2); }
#lbp footer button { font: 400 13px "IBM Plex Mono", monospace; letter-spacing: .26em; color: #8fbfa0; background: none; border: 0; padding: 12px 14px; cursor: pointer; transition: color .15s, text-shadow .15s; }
#lbp footer button.go { color: #e9fff1; }
#lbp footer:has(button:hover, button:focus-visible) button.go:not(:hover):not(:focus-visible) { color: #8fbfa0; }
#lbp footer:has(button:hover, button:focus-visible) button.go:not(:hover):not(:focus-visible)::before { opacity: 0; transform: translateX(-6px); }
#lbp .lr { display: grid; grid-template-columns: 46px 1fr auto; align-items: center; gap: 4px 12px; width: 100%; padding: 10px 6px; background: none; border: 0; border-bottom: 1px solid rgba(44,90,65,.35); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background .15s; }
#lbp .lr:hover, #lbp .lr:focus-visible { background: rgba(93,255,154,.08); outline: none; }
#lbp .lr.me { box-shadow: inset 3px 0 0 #5dff9a; }
#lbp .lr .pos { display: flex; align-items: center; justify-content: center; font: 400 15px "IBM Plex Mono", monospace; color: #8fbfa0; }
#lbp .lr .pos svg { width: 30px; height: 30px; display: block; }
#lbp .lr .rk { font-size: 26px; line-height: 1.25; padding: 0 .06em; justify-self: start; max-width: 100%; overflow-wrap: anywhere; }
#lbp .lr .rk.r6, #lbp .lr .rk.r7 { font-size: 26px; }
#lbp .rk.z8 { font-family: Megrim, sans-serif; color: #000; -webkit-text-stroke: 1.2px #fff; text-shadow: 0 0 12px #fff; }
#lbp .lr .info { text-align: right; font-size: 11px; letter-spacing: .08em; color: #8fbfa0; line-height: 1.35; }
#lbp .lr .info b { display: block; font-weight: 400; font-size: 12px; letter-spacing: .14em; color: #e9fff1; text-transform: uppercase; }
#lbp .none { padding: 18px 0; font-size: 12px; color: #8fbfa0; letter-spacing: .04em; }
#lbp .foot { margin: 14px 0 4px; font-size: 11px; color: #6a8a78; line-height: 1.5; letter-spacing: .03em; }
#lbp .stats { font: 400 19px/1.45 "Big Shoulders Text", sans-serif; letter-spacing: .02em; color: #ece7da; text-align: center; padding: 6px 0 20px; }
#lbp .stats * { box-sizing: border-box; margin: 0; padding: 0; }
#lbp .stats .who-name { margin: 4px 0 2px; font-size: 11px; letter-spacing: .28em; color: #8fbfa0; font-family: "IBM Plex Mono", monospace; text-transform: uppercase; }
#lbp .stats .pn { display: block; margin: 0 0 6px; font-size: 40px; }
#lbp .stats .who > svg { width: 160px; }
`;
const CUPS = [["#ffd23f", "#b8860b", "Gold"], ["#e6ecf4", "#8d98a8", "Silver"], ["#d9915a", "#8a4f24", "Bronze"]];
const trophy = i => { const [hi, lo, nm] = CUPS[i]; return `<svg viewBox="0 0 36 36" role="img" aria-label="${nm} trophy"><defs><linearGradient id="lbt${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset="1" stop-color="${lo}"/></linearGradient></defs>
  <path d="M10 4h16v9c0 5-3.6 8.6-8 8.6S10 18 10 13z" fill="url(#lbt${i})"/><path d="M10 7H5c0 5 2 8 6 9M26 7h5c0 5-2 8-6 9" fill="none" stroke="${lo}" stroke-width="2" stroke-linecap="round"/>
  <path d="M18 21.6V27M12 31.5h12M14 27h8l1 4.5H13z" fill="${lo}" stroke="${lo}" stroke-width="1.6" stroke-linejoin="round"/><path d="M13.5 6.5v6" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/></svg>`; };
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Zenith's own lettering is a drawing of the one word, so a name in that rank gets the same black-and-white look in type.
const nameCls = r => (r.rankIndex === 8 ? "rk z8" : `rk r${r.rankIndex}${r.rankIndex >= 3 && r.rankIndex <= 7 ? " metal" : ""}`);

let root = null, all = [], view = "list", tab = 0, onCloseCb = null, prev = null;
const body = () => root.querySelector(".body"), btn = () => root.querySelector("#lbp-btn");
function rowsFor(t) {
  const key = TABS[t][1]; if (!key) return all.map((r, i) => ({ r, i }));
  return all.map((r, i) => ({ r, i, b: r.save && r.save.best && r.save.best[key] })).filter(x => x.b)
    .sort((a, b) => b.b.tier - a.b.tier || a.r.name.localeCompare(b.r.name));
}
function mark() { root.querySelectorAll(".tab").forEach((b, n) => b.setAttribute("aria-selected", String(n === tab))); }
function list() {
  view = "list"; mark(); root.querySelector(".tabs").hidden = false; btn().textContent = "CLOSE";
  const rows = rowsFor(tab), key = TABS[tab][1];
  const html = rows.length ? rows.map(({ r, i, b }, n) => `<button type="button" class="lr${r.me ? " me" : ""}" data-i="${i}"><span class="pos">${n < 3 ? trophy(n) : n + 1}</span><span class="${nameCls(r)}">${esc(r.name)}</span>`
    + (key ? `<span class="info"><b>${TIERS[b.tier - 1]}</b>${esc(b.score || "")}</span>` : `<span class="info"><b>${r.tiers ? r.rank : "Unranked"}</b>${r.tiers} of 12</span>`) + "</button>").join("")
    : `<div class="none">${key ? "Nobody has earned this one yet." : "Nobody on the board yet."}</div>`;
  body().innerHTML = html + (isOnline() ? "" : '<p class="foot">The online service is not reachable right now, so this board only shows players on this device.</p>');
  body().scrollTo({ top: 0, behavior: "instant" }); const me = body().querySelector(".lr.me") || body().querySelector(".lr"); if (me) me.focus({ preventScroll: true });
}
function stats(i) {
  const r = all[i]; if (!r) return; view = "stats"; root.querySelector(".tabs").hidden = true; btn().textContent = "BACK";
  body().innerHTML = `<div class="stats"><p class="who-name">${r.me ? "You" : "Player"}</p><span class="pn ${nameCls(r)}">${esc(r.name)}</span>${statsHTML(r.save, "Best score")}</div>`;
  body().scrollTo({ top: 0, behavior: "instant" }); btn().focus({ preventScroll: true });
}
const fade = () => { const bd = body(), t = bd.scrollTop, m = bd.scrollHeight - bd.clientHeight; bd.style.setProperty("--ft", Math.min(22, t) + "px"); bd.style.setProperty("--fb", Math.min(22, Math.max(0, m - t)) + "px"); };
export const leaderboardOpen = () => !!root;
export function closeLeaderboard() {
  if (!root) return; const f = onCloseCb; root.remove(); root = null; onCloseCb = null; window.__lbOpen = false; document.removeEventListener("keydown", keys, true); if (f) f();
}
const back = () => (view === "stats" ? list() : closeLeaderboard());
function keys(e) {
  if (!root) return;
  if (e.key === "Escape" || e.key === "Backspace") { e.preventDefault(); back(); }
  else if (view === "list" && (e.key === "ArrowLeft" || e.key === "ArrowRight") && e.target.classList && e.target.classList.contains("tab")) { tab = (tab + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length; list(); root.querySelectorAll(".tab")[tab].focus(); e.preventDefault(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { const b = [...root.querySelectorAll(".lr, #lbp-btn")], at = Math.max(0, b.indexOf(document.activeElement)); if (b.length) { e.preventDefault(); b[Math.max(0, Math.min(b.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))].focus(); } }
  e.stopPropagation();
}
export async function openLeaderboard(onClose) {
  if (root) return; loadFonts();
  if (!document.getElementById("lbp-css")) { const s = document.createElement("style"); s.id = "lbp-css"; s.textContent = CSS + "\n" + rankCSS("#lbp") + "\n" + statsCSS("#lbp .stats"); document.head.append(s); }
  onCloseCb = onClose || null; window.__lbOpen = true; await checkOnline(); all = await board(); tab = 0;
  root = document.createElement("div"); root.id = "lbp"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Leaderboard");
  root.innerHTML = `<div class="panel"><header><h2>LEADERBOARD</h2><div class="tabs" role="tablist">${TABS.map(([n], i) => `<button type="button" class="tab" role="tab" data-i="${i}" aria-selected="false">${n}</button>`).join("")}</div></header>
    <div class="body"></div><footer><button type="button" id="lbp-btn" class="go">CLOSE</button></footer></div>`;
  root.addEventListener("click", e => {
    const t = e.target.closest(".tab"); if (t) { tab = +t.dataset.i; list(); return; }
    const row = e.target.closest(".lr"); if (row) { stats(+row.dataset.i); return; }
    if (e.target.closest("#lbp-btn")) { back(); return; }
    if (e.target === root) back();
  });
  for (const ev of ["keyup", "pointerdown", "mousedown"]) root.addEventListener(ev, e => e.stopPropagation());
  root.addEventListener("touchstart", e => e.stopPropagation(), { passive: true });
  document.body.append(root); document.addEventListener("keydown", keys, true);
  body().addEventListener("scroll", fade, { passive: true }); list(); setTimeout(fade, 0);
}
// A controller: up and down walk the list, left and right bumpers change tab, the bottom face button opens or presses, the right face button goes back.
(function poll() {
  requestAnimationFrame(poll); if (!root) { prev = null; return; }
  const p = window.__readPads ? window.__readPads() : null; if (!p) return; const cur = p.buttons; if (!prev) { prev = cur.slice(); return; }
  const edge = i => cur[i] && !prev[i], sy = p.axes[3] || 0;
  if (edge(12) || edge(13)) { const b = [...root.querySelectorAll(".lr, #lbp-btn")], at = Math.max(0, b.indexOf(document.activeElement)); if (b.length) b[Math.max(0, Math.min(b.length - 1, at + (edge(13) ? 1 : -1)))].focus(); }
  if (view === "list" && (edge(4) || edge(5))) { tab = (tab + (edge(5) ? 1 : TABS.length - 1)) % TABS.length; list(); }
  if (edge(0) && document.activeElement && document.activeElement.click) document.activeElement.click();
  if (edge(1) || edge(9)) back();
  if (Math.abs(sy) > 0.25) body().scrollBy({ top: sy * 16, behavior: "instant" });
  prev = cur.slice();
})();
