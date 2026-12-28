// Ranks and achievements: what a run is judged on, what is kept between runs, and the screen after the credits.
// The look and the wording follow refs/ranks.html; the badge art is medals.js.
import { RANKS, badge, achievement, zenithWord } from "./medals.js";
import { guest, setGuestSave, publish } from "./savecode.js";
import { nameField, DICE, NAME_NOTE } from "./namefield.js";

const KEY = "sunshine-ranks";
const BLITZ = [16, 13, 10];   // minutes. An average playthrough is 15 to 16, so the first tier is an average run and the last is a fast one.
const ACC = [40, 60, 80];
const DEEDS = [
  ["blitz", "Blitz", BLITZ.map(m => `Finish under ${m} minutes`)],
  ["survivor", "Survivor", ["Never die", "Lose health only once", "Never lose health"]],
  ["marksman", "Marksman", ACC.map(a => `${a}% accuracy`)],
  ["stealth", "Stealth Master", ["Stay unseen on one stealth floor", "Stay unseen on both", "Unseen on both, and no guard stunned"]],
];
const MISC = [
  ["pacifist", "Pacifist", "Do not kill or stun anyone unless you have to"],
  ["orders", "Orders Are Orders", "Leave no survivors"],
  ["firstTry", "First Try", "Die 10 times on any one level before you get past it"],
  ["energy", "Energy Conservant", "Use the headset only once in the dome"],
];

function load() {
  const g = guest(); if (g && g.save.best && g.save.misc) return structuredClone(g.save);   // playing with someone's save code
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.best && s.misc) return s; } catch (e) {}
  return { best: {}, misc: {} };
}
publish(load());   // what this device already has is kept under its code too
const clock = sec => { const n = Math.floor(sec), h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, s = String(n % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };
const need = i => (i ? parseInt(RANKS[i].need.replace("All ", ""), 10) : 0);

// What a run earned, added to what this device already has. `fresh` is true when that would add an achievement or a higher tier.
function merge(gain) {
  const save = load(); let fresh = false;
  for (const [key, b] of Object.entries(gain.best)) { const old = save.best[key]?.tier || 0; if (b.tier > old) fresh = true; if (b.tier >= old) save.best[key] = b; }
  for (const key of Object.keys(gain.misc)) { if (!save.misc[key]) fresh = true; save.misc[key] = true; }
  return { save, fresh };
}
// Leaving a run: if it earned something this device does not have, ask before keeping it.
function ask(gain, go) {
  if (document.getElementById("saveask")) return;
  const { save, fresh } = merge(gain); if (!fresh) return go();
  const el = document.createElement("div"); el.id = "saveask"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
  el.innerHTML = '<style>#saveask{position:fixed;inset:0;z-index:50;display:grid;place-content:center;gap:20px;padding:24px;background:#000e;text-align:center;pointer-events:auto;cursor:auto;color:#ece7da;font:800 32px/1.15 "Big Shoulders Display",sans-serif}#saveask p{margin:0;max-width:26ch;justify-self:center;text-wrap:balance}#saveask button{font:800 24px/1 "Big Shoulders Display",sans-serif;letter-spacing:.06em;padding:.65em;min-width:260px;border:0;background:none;color:#98958a;cursor:pointer}#saveask button.main{background:#2bff80;color:#03140a}#saveask button:focus-visible{outline:2px solid #ece7da;outline-offset:3px}</style><p>Save the achievements you earned in this run?</p><button class="main" data-a="yes">YES</button><button data-a="no">NO</button>';
  el.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.a === "yes") { if (guest()) setGuestSave(save); else { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (err) {} publish(save); } }   // a save code only ever lends progress: it is kept in the tab, never on this device
    el.remove(); go();
  });
  document.body.append(el); el.querySelector("button").focus();
}

// A run lives from the first floor to the credits. There is no save, so a reload is a new run.
export function createRun() {
  const R = { void: false, hits: 0, deaths: 0, shots: 0, landed: 0, unseen: 0, stuns: 0, optional: false, survivors: false, floorDeaths: {}, firstTry: false, energy: false, spotted: false, done: false };
  let gain = null;   // set at the finish
  // Given up part way: only what is already settled counts. Stealth is, once a floor is behind you; so are First Try and the headset.
  const soFar = () => {
    const g = { best: {}, misc: {} }; if (R.void) return g;
    if (R.unseen) g.best.stealth = R.unseen >= 2 && !R.stuns ? { tier: 3, score: "0 stunned" } : { tier: Math.min(R.unseen, 2), score: `${R.unseen} of 2 floors` };
    if (R.firstTry) g.misc.firstTry = true;
    if (R.energy) g.misc.energy = true;
    return g;
  };
  return {
    R,
    leave(go) { ask(gain || soFar(), go); },
    voidRun() { R.void = true; },   // a floor was skipped with the test keys: nothing from this run is kept
    floorStart() { R.spotted = false; },
    spotted() { R.spotted = true; },
    hit() { R.hits++; },
    death(floor) { R.deaths++; R.floorDeaths[floor] = (R.floorDeaths[floor] || 0) + 1; },
    shot() { R.shots++; },
    landed() { R.landed++; },
    optionalKill() { R.optional = true; },
    optionalStun() { R.optional = true; R.stuns++; },
    // leaving a floor for the next one
    pass(floor, { stealth, survivors, headsetOnce }) {
      if (stealth && !R.spotted) R.unseen++;
      if (survivors) R.survivors = true;
      if ((R.floorDeaths[floor] || 0) >= 10) R.firstTry = true;
      if (headsetOnce) R.energy = true;
    },
    // the game is finished: score the run, keep what was earned, show the screen
    finish(sec) {
      if (R.done) return; R.done = true;
      const acc = R.shots ? Math.floor((R.landed / R.shots) * 100) : 0;
      const count = (list, ok) => list.filter(ok).length;
      const tier = {
        blitz: count(BLITZ, m => sec < m * 60),
        survivor: R.hits === 0 && !R.deaths ? 3 : R.deaths ? 0 : R.hits <= 1 ? 2 : 1,
        marksman: count(ACC, a => acc >= a),
        stealth: R.unseen >= 2 ? (R.stuns ? 2 : 3) : R.unseen,
      };
      const score = {
        blitz: clock(sec),
        survivor: `${R.hits} ${R.hits === 1 ? "hit" : "hits"}`,
        marksman: `${acc}%`,
        stealth: tier.stealth === 3 ? "0 stunned" : `${R.unseen} of 2 floors`,
      };
      gain = { best: {}, misc: {} };
      if (!R.void) {
        for (const [key] of DEEDS) if (tier[key]) gain.best[key] = { tier: tier[key], score: score[key] };
        const got = { pacifist: !R.optional, orders: !R.survivors, firstTry: R.firstTry, energy: R.energy };
        for (const [key] of MISC) if (got[key]) gain.misc[key] = true;
      }
      show(merge(gain).save, sec, R.void ? 0 : tier.blitz, R.void, go => ask(gain, go));
    },
  };
}

const CSS = `
#results{position:fixed;inset:0;z-index:40;overflow-y:auto;background:#000;color:#ece7da;text-align:center;font:400 19px/1.45 "Big Shoulders Text",sans-serif;letter-spacing:.02em;opacity:0;transition:opacity 1.2s;pointer-events:auto;cursor:auto}
#results.in{opacity:1}
#results *{box-sizing:border-box;margin:0;padding:0}
#results .screen{max-width:860px;margin:0 auto;padding:36px 48px 56px;background:radial-gradient(100% 420px at 50% 0,#2bff801c,transparent 70%)}
#results .who>svg{width:230px;aspect-ratio:200/220;display:block;margin:0 auto}
#results .name{margin-top:6px;min-height:60px;display:flex;align-items:center;justify-content:center}
#results .rk{display:inline-block;font-weight:400;font-size:42px;line-height:1.2;padding:0 .06em}
#results .metal{-webkit-background-clip:text;background-clip:text;color:transparent}
#results .r0{font-family:"Zilla Slab",serif;font-weight:700;color:#a9aba5;text-shadow:0 -1px 0 #000,0 1px 0 #ffffff55}
#results .r1{font-family:"Alfa Slab One",serif;color:#d3924f}
#results .r2{font-family:"Black Ops One",sans-serif;color:#e2704a}
#results .r3{font-family:Cinzel,serif;font-weight:900;background-image:linear-gradient(175deg,#fff 30%,#8d98a8 52%,#e6ecf4 70%,#9aa5b5)}
#results .r4{font-family:"Cinzel Decorative",serif;font-weight:900;background-image:linear-gradient(175deg,#fff6c9 25%,#e9a81c 52%,#ffe79a 68%,#b97c08)}
#results .r5{font-family:Limelight,serif;background-image:linear-gradient(115deg,#fff 20%,#a9bbcd 40%,#f6fbff 55%,#5fb4ff 72%,#dfe9f3)}
#results .r6{font-family:Megrim,sans-serif;font-size:44px;letter-spacing:.06em;-webkit-text-stroke:1.4px;background-image:linear-gradient(100deg,#fff 30%,#ffd9c2 42%,#fff6bd 50%,#c5f5d8 58%,#bfe0ff 66%,#d9ccff 74%,#fff 84%)}
#results .r7{font-family:Wallpoet,sans-serif;font-size:40px;letter-spacing:.06em;background-image:linear-gradient(180deg,#f2f8fc 25%,#8fa0ae 52%,#c8d6e0 62%,#2bff80 90%);filter:drop-shadow(0 0 8px #2bff80aa)}
#results .r8{width:300px;max-width:100%}
#results .r8 svg{width:100%;display:block}
#results .ticks{display:grid;grid-template-columns:repeat(12,1fr);gap:3px;height:6px;margin-top:14px}
#results .ticks i{background:#232838}
#results .ticks i.on{background:#2bff80}
#results .next{display:flex;justify-content:space-between;margin-top:6px;color:#98958a;font-size:16px}
#results .time{margin:30px 0;padding:18px 0;border-block:1px solid #262b3a;color:#98958a}
#results .time b{display:block;font:800 62px/1 "Big Shoulders Display",sans-serif;font-variant-numeric:tabular-nums}
#results .t0{color:#ff4d4d} #results .t1{color:#d98b4a} #results .t2{color:#cfd8e6} #results .t3{color:#ffc933}
#results .you{display:grid;grid-template-columns:1fr auto auto auto;align-items:center;gap:0 8px;padding-bottom:30px;margin-bottom:28px;border-bottom:1px solid #262b3a;text-align:left}
#results .you label{font:800 28px/1.15 "Big Shoulders Display",sans-serif}
#results .you input{width:19ch;min-width:0;height:48px;padding:0 12px;font:600 21px/1 "Big Shoulders Text",sans-serif;letter-spacing:.03em;color:#ece7da;background:#03140a;border:1px solid #2bff80;border-radius:0}
#results .you input.bad{border-color:#ff4d4d}
#results .you input:focus-visible{outline:2px solid #ece7da;outline-offset:3px}
#results .you button{display:grid;place-items:center;width:48px;height:48px;color:#2bff80;background:#03140a;border:1px solid #2bff80;cursor:pointer}
#results .you .dice:hover{background:#0a3a1f}
#results .you .namesave{display:flex;align-items:center;justify-content:center;gap:7px;width:104px;font:800 21px/1 "Big Shoulders Display",sans-serif;letter-spacing:.06em;color:#03140a;background:#2bff80}
#results .you .namesave.saved{color:#2bff80;background:none;border-color:transparent;cursor:default}
#results .you p{grid-column:1/-1;margin-top:8px;color:#98958a;font-size:17px;line-height:1.25;text-wrap:pretty}
#results .you p.bad{color:#ff7a70}
#results h4{font:800 32px/1 "Big Shoulders Display",sans-serif;margin-bottom:20px}
#results section{text-align:left}
#results section p{color:#98958a}
#results .list{display:grid;gap:24px;line-height:1.25}
#results .list>div{display:grid;grid-template-columns:76px 1fr auto;align-items:center;gap:20px}
#results .list b{display:block;font:800 28px/1.15 "Big Shoulders Display",sans-serif}
#results .list span{display:block;color:#98958a;font-size:17px;margin-top:2px;text-wrap:pretty}
#results .list svg{width:76px;aspect-ratio:200/220;display:block}
#results .score{text-align:right}
#results .score span{font-size:15px}
#results .score strong{display:block;font:800 30px/1.1 "Big Shoulders Display",sans-serif;font-variant-numeric:tabular-nums}
#results .misc{margin-top:30px;padding-top:28px;border-top:1px solid #262b3a}
#results .misc .list{gap:18px}
#results .misc .list>div{grid-template-columns:1fr;gap:0}
#results .more{display:inline-block;margin-top:32px;color:#2bff80;text-underline-offset:4px}
#results .go{display:grid;gap:8px;margin-top:28px}
#results .go button{font:800 24px/1 "Big Shoulders Display",sans-serif;letter-spacing:.06em;padding:.65em;border:0;background:none;color:#98958a;cursor:pointer}
#results .go button.main{background:#2bff80;color:#03140a}
#results a:focus-visible,#results button:focus-visible{outline:2px solid #ece7da;outline-offset:3px}
@media (max-width:560px){#results .screen{padding:28px 18px 32px} #results .list>div{grid-template-columns:60px 1fr;gap:4px 14px} #results .list svg{width:60px} #results .score{grid-column:2;text-align:left} #results .you{grid-template-columns:auto 1fr auto} #results .you label{grid-column:1/-1;margin-bottom:8px} #results .you input{width:100%}}
body.results #endui .again{display:none}
`;
const FONTS = "https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@500;800&family=Big+Shoulders+Text:wght@400;600&family=Zilla+Slab:wght@700&family=Alfa+Slab+One&family=Black+Ops+One&family=Cinzel:wght@900&family=Cinzel+Decorative:wght@900&family=Limelight&family=Megrim&family=Wallpoet&display=swap";

const section = (title, cls, items) => `<section class="${cls}"><h4>${title}</h4>${items ? `<div class="list">${items}</div>` : "<p>None earned.</p>"}</section>`;
// The rank block (badge, rank in its own typeface, progress) and the achievements, for one save. The results screen and the leaderboard both show this.
function parts(save, label = "Your score") {
  const have = DEEDS.filter(([key]) => save.best[key]), n = have.reduce((t, [key]) => t + save.best[key].tier, 0);
  let i = 0; while (i + 1 < RANKS.length && need(i + 1) <= n) i++;
  const next = RANKS[i + 1];
  return { i, n,
    top: `<div class="who">${badge(i)}<div class="name"><span class="rk r${i}${i >= 3 && i <= 7 ? " metal" : ""}">${i === 8 ? zenithWord() : RANKS[i].name}</span></div>
    <div class="ticks">${Array.from({ length: 12 }, (_, t) => `<i class="${t < n ? "on" : ""}"></i>`).join("")}</div>
    <div class="next"><span>${n} of 12</span><span>${next ? `${need(i + 1) - n} more for ${next.name}` : "Every achievement earned"}</span></div></div>`,
    sections: `${section("Achievements", "", have.map(([key, name, needs]) => { const b = save.best[key]; return `<div>${achievement(key, b.tier - 1)}<div><b>${name}</b><span>${needs[b.tier - 1]}</span></div><div class="score"><span>${label}</span><strong>${b.score}</strong></div></div>`; }).join(""))}
    ${section("Miscellaneous", "misc", MISC.filter(([key]) => save.misc[key]).map(([, name, how]) => `<div><div><b>${name}</b><span>${how}</span></div></div>`).join(""))}` };
}
export const statsHTML = (save, label) => { const p = parts(save, label); return p.top + p.sections; };
// The stylesheet and web fonts the results screen is dressed in. Added once, then shared with the leaderboard.
// The results screen's look, borrowed by another screen: `statsCSS` is the stats layout (badge, progress, achievements) under a scope,
// `rankCSS` is only the rank typefaces (.rk, .metal, .r0 to .r7).
const NOT_THE_PAGE = /^#results(\.in)?\{|^#results \*\{|^#results \.screen\{|^body\.results/;
export const statsCSS = scope => CSS.split("\n").filter(l => !NOT_THE_PAGE.test(l)).join("\n").replaceAll("#results", scope);
export const rankCSS = scope => CSS.split("\n").filter(l => /^#results \.(rk|metal|r\d)/.test(l)).join("\n").replaceAll("#results", scope);
export function loadFonts() { if (!document.querySelector(`link[href="${FONTS}"]`)) { const link = document.createElement("link"); link.rel = "stylesheet"; link.href = FONTS; document.head.append(link); } }
export function injectResultsCSS(id = "results") {
  if (document.getElementById(id + "-css")) return;
  if (!document.querySelector(`link[href="${FONTS}"]`)) { const link = document.createElement("link"); link.rel = "stylesheet"; link.href = FONTS; document.head.append(link); }
  const style = document.createElement("style"); style.id = id + "-css"; style.textContent = id === "results" ? CSS : CSS.replaceAll("#results", "#" + id); document.head.append(style);   // another screen can wear the same look under its own id
}

function show(save, sec, blitz, skipped, leave) {
  const p = parts(save); injectResultsCSS();
  const el = document.createElement("div"); el.id = "results";
  // Something earned means a place on the leaderboard, so this is where the name gets picked. Not with someone else's save code: that place is theirs.
  const named = !guest() && (p.n || Object.keys(save.misc).length);
  el.innerHTML = `<div class="screen">${p.top}
    <div class="time">Run time<b class="t${blitz}">${clock(sec)}</b>${skipped ? "Not recorded. Floors were skipped with Shift + < or >." : ""}</div>
    ${named ? `<div class="you"><label for="res-name">Username</label><button type="button" class="dice" aria-label="Roll a new username" title="Roll a new username">${DICE}</button><input id="res-name" type="text" maxlength="16" autocomplete="off" data-1p-ignore data-lpignore="true" autocapitalize="off" spellcheck="false" aria-describedby="res-namemsg"><button type="button" class="namesave"></button><p id="res-namemsg" aria-live="polite">${NAME_NOTE}</p></div>` : ""}
    ${p.sections}
    <a class="more" href="refs/ranks.html" target="_blank" rel="noopener">Learn more</a>
    <div class="go"><button class="main" data-a="again">PLAY AGAIN</button><button data-a="menu">MAIN MENU</button></div></div>`;
  const field = named && nameField(() => el.querySelector("#res-name"), () => el.querySelector("#res-namemsg"), () => el.querySelector(".namesave"));
  if (field) {
    const you = el.querySelector(".you"), box = you.querySelector("input"); field.show();
    box.addEventListener("input", () => field.typing()); box.addEventListener("blur", () => field.save());
    box.addEventListener("keydown", e => { if (e.key === "Enter") field.save(); });
    for (const t of ["keydown", "keyup"]) you.addEventListener(t, e => e.stopPropagation());   // typing a name must not reach the game's keys
    you.querySelector(".dice").addEventListener("click", () => field.roll()); you.querySelector(".namesave").addEventListener("click", () => field.save());
  }
  el.addEventListener("click", async e => {
    const b = e.target.closest("button[data-a]"); if (!b) return;
    if (field) await Promise.race([field.done(), new Promise(r => setTimeout(r, 1500))]);   // a name just typed is saved before the page goes
    leave(() => {
      if (b.dataset.a === "again") sessionStorage.setItem("sp-again", "1");   // index.html goes straight past the menu
      location.reload();
    });
  });
  document.body.append(el); document.body.classList.add("results");
  requestAnimationFrame(() => el.classList.add("in"));
}

// A controller on the results screen: up and down scroll, left or right changes button, the bottom face button presses it.
export function padResults(edge, stickY) {
  const q = document.getElementById("saveask"), el = q || document.getElementById("results"); if (!el) return;
  const btns = [...el.querySelectorAll(q ? "button" : ".go button")];
  if (q && (edge(12) || edge(13))) { edge = i => i === 14; }   // up and down move between yes and no
  if (Math.abs(stickY) > 0.25) el.scrollTop += stickY * 16;
  if (edge(12)) el.scrollTop -= 160; if (edge(13)) el.scrollTop += 160;
  if (edge(14) || edge(15)) { const k = btns.findIndex(b => b.classList.contains("main")); btns.forEach((b, j) => b.classList.toggle("main", j !== k)); btns.find(b => b.classList.contains("main")).scrollIntoView({ block: "nearest" }); }
  if (edge(0)) btns.find(b => b.classList.contains("main")).click();
}
