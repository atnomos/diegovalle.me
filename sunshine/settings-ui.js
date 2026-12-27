import { readPads } from "./pad.js";
// The settings panel. Built the first time it is opened, shared by the home screen and the game. One tab per category.
import { settings, setSetting, resetSettings, onSettingsChange, DEFAULTS } from "./settings.js";
import { myCode, guest, useCode, leaveGuest, myName, ensureName, setName, randomName, checkOnline, isOnline } from "./savecode.js";

const CSS = `
#stg { position: fixed; inset: 0; z-index: 100000; display: none; align-items: center; justify-content: center; background: rgba(2,6,4,.84); font-family: "IBM Plex Mono", ui-monospace, monospace; color: #e9fff1; }
#stg.on { display: flex; }
#stg .panel { width: min(640px, 94vw); height: min(640px, 92vh); display: flex; flex-direction: column; background: rgba(2,8,5,.88); border: 1px solid rgba(93,255,154,.35); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
#stg header { padding: clamp(14px, 2.4vw, 22px) clamp(16px, 3vw, 28px) 0; }
#stg h2 { margin: 0; font: 900 clamp(20px, 3.2vw, 28px) "Orbitron", "Big Shoulders Display", Impact, sans-serif; letter-spacing: .12em; color: #fff; text-shadow: -2px 0 rgba(255,30,70,.8), 2px 0 rgba(30,230,255,.8), 0 0 16px rgba(255,255,255,.35); }
#stg .tabs { display: flex; flex-wrap: nowrap; justify-content: space-between; gap: 0; margin-top: 12px; border-bottom: 1px solid rgba(93,255,154,.2); }
#stg .tab { font: 400 12px "IBM Plex Mono", monospace; letter-spacing: .12em; color: #8fbfa0; background: none; border: 0; padding: 11px clamp(3px, 0.8vw, 7px); white-space: nowrap; cursor: pointer; transition: color .15s, text-shadow .15s; }
@media (max-width: 560px) { #stg .tabs { flex-wrap: wrap; } }
#stg .tab::before, #stg footer button::before, #stg .seg button[aria-pressed=true]::before { content: ">"; display: inline-block; width: 1.1em; margin-left: -.2em; opacity: 0; transform: translateX(-6px); transition: opacity .15s, transform .15s; }
#stg .tab:hover, #stg .tab:focus-visible, #stg footer button:hover, #stg footer button:focus-visible { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); outline: none; }
#stg .tab:hover::before, #stg .tab:focus-visible::before, #stg footer button:hover::before, #stg footer button:focus-visible::before, #stg .tab[aria-selected=true]::before, #stg footer button.go::before, #stg .seg button[aria-pressed=true]::before { opacity: 1; transform: none; }
#stg .tab[aria-selected=true] { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); }
#stg .body { flex: 1; overflow: auto; padding: 6px clamp(16px, 3vw, 28px) 10px; }
#stg .body > * { transform: translate3d(0, var(--ov, 0px), 0); will-change: transform; }
#stg .body { position: relative; scrollbar-width: none; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; scroll-behavior: smooth; --ft: 0px; --fb: 0px;
  mask-image: linear-gradient(to bottom, transparent 0, #000 var(--ft), #000 calc(100% - var(--fb)), transparent 100%); -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--ft), #000 calc(100% - var(--fb)), transparent 100%); }
#stg .body::-webkit-scrollbar { display: none; }
#stg .row.gpsel > label, #stg .row.gpsel > .seg { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); }
#stg .row.gpsel > label::before { content: ">"; display: inline-block; width: 1.1em; margin-left: -1.1em; }
#stg footer button.gpsel { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); }
#stg footer button.gpsel::before { opacity: 1; transform: none; }
#stg .body h3 { margin: 22px 0 2px; font: 400 11px "IBM Plex Mono", monospace; letter-spacing: .28em; color: #8fbfa0; text-shadow: none; }
#stg .body section:first-child h3 { margin-top: 8px; }
#stg .body section:last-child { min-height: calc(100% - 20px); }
#stg .body p.note { margin: 12px 0 2px; font-size: 11px; color: #8fbfa0; line-height: 1.5; letter-spacing: .03em; }
#stg .row { display: grid; grid-template-columns: 1fr auto; gap: 3px 14px; align-items: center; padding: 11px 0; border-bottom: 1px solid rgba(44,90,65,.35); }
#stg .row label { font-size: 14px; letter-spacing: .05em; }
#stg .row small { grid-column: 1 / 2; font-size: 11px; color: #8fbfa0; letter-spacing: .03em; line-height: 1.4; }
#stg .val { font-size: 12px; color: #8fbfa0; min-width: 3.6em; text-align: right; }
#stg .vol { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: center; }
#stg input[type=range] { -webkit-appearance: none; appearance: none; width: min(220px, 40vw); height: 26px; background: transparent; cursor: pointer; }
#stg input[type=range]::-webkit-slider-runnable-track { height: 4px; background: #2c5a41; }
#stg input[type=range]::-moz-range-track { height: 4px; background: #2c5a41; }
#stg input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 22px; margin-top: -9px; background: #5dff9a; border: 0; }
#stg input[type=range]::-moz-range-thumb { width: 16px; height: 22px; background: #5dff9a; border: 0; border-radius: 0; }
#stg .sw { position: relative; width: 52px; height: 26px; }
#stg .sw input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
#stg .sw span { position: absolute; inset: 0; border: 1px solid #2c5a41; background: #0a0f0c; pointer-events: none; transition: background .15s; }
#stg .sw span::after { content: ""; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; background: #5f6f66; transition: transform .15s, background .15s; }
#stg .sw input:checked + span { background: #17301f; border-color: #5dff9a; }
#stg .sw input:checked + span::after { transform: translateX(26px); background: #5dff9a; }
#stg .sw input:focus-visible + span, #stg input[type=range]:focus-visible { outline: 2px solid #5dff9a; outline-offset: 3px; }
#stg .seg { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 2px 4px; }
#stg .seg button { font: 400 11px "IBM Plex Mono", monospace; letter-spacing: .12em; padding: 8px 8px 8px 4px; color: #8fbfa0; background: none; border: 0; cursor: pointer; transition: color .15s, text-shadow .15s; }
#stg .seg button::before { content: ""; display: inline-block; width: 1.1em; }
#stg .seg button[aria-pressed=true]::before { content: ">"; }
#stg .seg button:hover, #stg .seg button:focus-visible { color: #5dff9a; outline: none; }
#stg .seg button[aria-pressed=true] { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); }
#stg footer { display: flex; gap: 8px; justify-content: flex-end; padding: 14px clamp(16px, 3vw, 28px) clamp(14px, 2.4vw, 22px); border-top: 1px solid rgba(93,255,154,.2); }
#stg footer button { font: 400 13px "IBM Plex Mono", monospace; letter-spacing: .26em; color: #8fbfa0; background: none; border: 0; padding: 12px 14px; cursor: pointer; transition: color .15s, text-shadow .15s; }
#stg footer button.go { color: #e9fff1; }
/* the same rule as the main menu: the chosen item is white with a >; point at another and the glow and the > move to it */
#stg .tab[aria-selected=true], #stg .seg button[aria-pressed=true], #stg footer button.go { color: #e9fff1; text-shadow: none; }
#stg .tabs:has(.tab:hover, .tab:focus-visible) .tab[aria-selected=true]:not(:hover):not(:focus-visible),
#stg .seg:has(button:hover, button:focus-visible) button[aria-pressed=true]:not(:hover):not(:focus-visible),
#stg footer:has(button:hover, button:focus-visible) button.go:not(:hover):not(:focus-visible) { color: #8fbfa0; }
#stg .tabs:has(.tab:hover, .tab:focus-visible) .tab[aria-selected=true]:not(:hover):not(:focus-visible)::before,
#stg .seg:has(button:hover, button:focus-visible) button[aria-pressed=true]:not(:hover):not(:focus-visible)::before,
#stg footer:has(button:hover, button:focus-visible) button.go:not(:hover):not(:focus-visible)::before { opacity: 0; transform: translateX(-6px); }
#stg .tab:hover, #stg .tab:focus-visible, #stg .seg button:hover, #stg .seg button:focus-visible, #stg footer button:hover, #stg footer button:focus-visible { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); outline: none; }
#stg .seg button:hover::before, #stg .seg button:focus-visible::before { content: ">"; opacity: 1; transform: none; }
#stg .row .acts { display: flex; align-items: center; gap: 8px; justify-self: end; }
#stg .row .acts button { font: 400 11px "IBM Plex Mono", monospace; letter-spacing: .14em; padding: 8px 8px 8px 4px; color: #8fbfa0; background: none; border: 0; cursor: pointer; transition: color .15s, text-shadow .15s; }
#stg .row .acts button::before { content: ""; display: inline-block; width: 1.1em; }
#stg .row .acts button:hover, #stg .row .acts button:focus-visible { color: #5dff9a; text-shadow: 0 0 12px rgba(93,255,154,.65); outline: none; }
#stg .row .acts button:hover::before, #stg .row .acts button:focus-visible::before { content: ">"; }
#stg .codemsg.bad, #stg .namemsg.bad { color: #ff9a8a; }
#stg .row[hidden], #stg .svbox .row[hidden], #stg small[hidden] { display: none; }
#stg .svbox { margin: 12px 0 6px; padding: 16px; border: 1px solid rgba(93,255,154,.35); background: rgba(5,16,10,.55); }
#stg .svbox .row { display: block; padding: 0; border: 0; }
#stg .codefield { display: flex; align-items: stretch; border: 1px solid #2c5a41; background: rgba(2,8,5,.6); transition: border-color .15s, box-shadow .15s; }
#stg .codefield:focus-within { border-color: #5dff9a; box-shadow: 0 0 0 2px rgba(93,255,154,.2); }
#stg .codefield.bad { border-color: #ff4d3d; }
#stg .codefield.bad:focus-within { box-shadow: 0 0 0 2px rgba(255,77,61,.28); }
#stg .codein2 { flex: 1; min-width: 0; font: 700 16px "IBM Plex Mono", monospace; letter-spacing: .22em; text-transform: uppercase; color: #e9fff1; background: transparent; border: 0; padding: 12px; border-radius: 0; outline: none; }
#stg .codein2::placeholder { font-weight: 400; font-size: 13px; letter-spacing: .06em; text-transform: none; color: #3d5a4a; }
#stg .usebtn { font: 400 11px "IBM Plex Mono", monospace; letter-spacing: .16em; color: #8fbfa0; background: none; border: 0; border-left: 1px solid #2c5a41; padding: 0 16px; cursor: pointer; transition: color .15s, background .15s; }
#stg .usebtn:hover, #stg .usebtn:focus-visible { color: #5dff9a; background: rgba(93,255,154,.08); outline: none; }
#stg .svbox small { display: block; margin-top: 8px; font-size: 11px; letter-spacing: .06em; color: #8fbfa0; }
#stg .svbox small.codemsg.bad { color: #ff9a8a; }
#stg .svbox small b { color: #e9fff1; letter-spacing: .2em; }
#stg .linkbtn { font: inherit; letter-spacing: .1em; color: #8fbfa0; background: none; border: 0; padding: 0 0 0 12px; text-decoration: underline; cursor: pointer; }
#stg .linkbtn:hover, #stg .linkbtn:focus-visible { color: #5dff9a; outline: none; }
#stg .leavebig { display: block; width: 100%; margin-top: 16px; padding: 15px 12px; font: 700 14px "IBM Plex Mono", monospace; letter-spacing: .22em; color: #04120a; background: #5dff9a; border: 0; border-radius: 0; cursor: pointer; transition: background .15s, box-shadow .15s; }
#stg .leavebig:hover, #stg .leavebig:focus-visible { background: #8bffb8; box-shadow: 0 0 18px rgba(93,255,154,.5); outline: none; }
#stg .row .acts button.dice { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; color: #5dff9a; background: rgba(2,8,5,.6); border: 1px solid #5dff9a; transition: background .15s, box-shadow .15s; }
#stg .row .acts button.dice::before, #stg .row .acts button.dice:hover::before, #stg .row .acts button.dice:focus-visible::before { content: none; }
#stg .row .acts button.dice:hover, #stg .row .acts button.dice:focus-visible { background: rgba(93,255,154,.16); box-shadow: 0 0 12px rgba(93,255,154,.4); text-shadow: none; }
#stg .namein { width: 20ch; font: 700 15px "IBM Plex Mono", monospace; letter-spacing: .06em; color: #e9fff1; background: rgba(2,8,5,.6); border: 1px solid #5dff9a; padding: 8px 10px; border-radius: 0; transition: border-color .15s, box-shadow .15s; }
#stg .namein:focus { outline: none; box-shadow: 0 0 0 2px rgba(93,255,154,.25); }
#stg .namein.bad { border-color: #ff4d3d; }
#stg .namein.bad:focus { box-shadow: 0 0 0 2px rgba(255,77,61,.28); }
#stg-tip { position: fixed; z-index: 100001; display: none; pointer-events: none; background: #060a08; border: 1px solid #5dff9a; box-shadow: 5px 5px 0 rgba(0,0,0,.5); padding: 6px 6px 7px; max-width: 94vw; }
#stg-tip.on { display: block; }
#stg-tip video { display: block; width: min(380px, 88vw); height: auto; background: #000; }
#stg-tip .cap { margin-top: 6px; font: 400 10px "IBM Plex Mono", monospace; letter-spacing: .14em; color: #8fbfa0; text-transform: uppercase; }
`;

const pct = v => Math.round(v * 100) + "%";
const SIZES = [["small", "SMALL"], ["medium", "MEDIUM"], ["large", "LARGE"], ["huge", "HUGE"]];
// quick mixes: put one sound first and let the others sit lower
const MIXES = { balanced: { music: 1, sfx: 0.85, voice: 0.8 }, music: { music: 1, sfx: 0.45, voice: 0.45 }, sfx: { music: 0.4, sfx: 1, voice: 0.5 }, voice: { music: 0.4, sfx: 0.5, voice: 1 } };
const currentMix = () => Object.keys(MIXES).find(m => Object.keys(MIXES[m]).every(k => Math.abs(settings[k] - MIXES[m][k]) < 0.03)) || "";
// type: range (min, max, step, fmt), toggle, choice (options)
const CATEGORIES = [
  ["SAVE CODE", [
    { type: "savebox" },
    { type: "name", label: "Username", desc: "Shown on the leaderboard. Change it, or roll a new one." },
    { type: "note", text: "Your name and rank show on the leaderboard, under RANKINGS in the main menu." }
  ]],
  ["VISUALS", [
    { k: "quality", type: "choice", label: "Graphics quality", desc: "Auto picks for your device. Lower is smoother on slow machines.", options: [["auto", "AUTO"], ["high", "HIGH"], ["medium", "MEDIUM"], ["low", "LOW"]] },
    { k: "fov", type: "range", label: "Field of view", desc: "A wider view shows more, and can feel faster.", min: 60, max: 100, step: 1, fmt: v => Math.round(v) + "°" },
    { k: "brightness", type: "range", label: "Brightness", desc: "Lifts or lowers the whole picture.", min: 0.7, max: 1.5, step: 0.05, fmt: v => Math.round(v * 100) + "%" },
    { k: "aberration", type: "toggle", label: "Color fringing", desc: "The red and blue edge on the screen's corners." },
    { k: "grain", type: "toggle", label: "Film grain", desc: "Fine noise laid over the picture." },
    { k: "crosshair", type: "toggle", label: "Crosshair", desc: "The small cross in the middle of the screen." }
  ]],
  ["AUDIO", [
    { type: "mix", label: "Quick mix", desc: "Put one sound first. The other two sit lower.", options: [["balanced", "BALANCED"], ["music", "MUSIC"], ["sfx", "EFFECTS"], ["voice", "VOICES"]] },
    { k: "master", type: "range", label: "Master volume", desc: "Everything at once.", min: 0, max: 1, step: 0.01, fmt: pct },
    { k: "music", type: "range", label: "Music", min: 0, max: 1, step: 0.01, fmt: pct },
    { k: "sfx", type: "range", label: "Sound effects", desc: "Gunfire, footsteps, doors, ambience.", min: 0, max: 1, step: 0.01, fmt: pct },
    { k: "voice", type: "range", label: "Voices", desc: "The sound of people talking.", min: 0, max: 1, step: 0.01, fmt: pct }
  ]],
  ["COMFORT", [
    { k: "reduceFlash", type: "toggle", label: "Reduce flashing lights", desc: "Dims screen flashes and muzzle light, stops blinking lights and text." },
    { k: "calmFx", type: "toggle", label: "Soften violent effects", desc: "Turns off blood sprays and kill bursts." },
    { k: "reduceGlitch", type: "toggle", label: "Reduce glitch and camera shake", desc: "Calms the screen distortion and shaking." },
    { k: "bob", type: "range", label: "Head bob", desc: "How much the view bobs as you walk. Zero holds it steady.", min: 0, max: 1, step: 0.05, fmt: pct }
  ]],
  ["ACCESS", [
    { k: "subSize", type: "choice", label: "Subtitle size", options: SIZES },
    { k: "uiSize", type: "choice", label: "Interface text size", desc: "Objectives, prompts and messages.", options: SIZES },
    { k: "contrast", type: "toggle", label: "High contrast prompts", desc: "Solid black boxes with white borders behind prompts." },
    { k: "objectives", type: "toggle", label: "Show objectives", desc: "The line of text in the top left corner." },
    { k: "toggleAim", type: "toggle", label: "Toggle aim", desc: "Press once to aim and again to stop, instead of holding." }
  ]],
  ["CONTROLS", [
    { k: "mouseSens", type: "range", label: "Mouse sensitivity", min: 0.3, max: 2.5, step: 0.05, fmt: v => v.toFixed(2) + "x" },
    { k: "padSens", type: "range", label: "Controller look speed", min: 0.4, max: 2, step: 0.05, fmt: v => v.toFixed(2) + "x" },
    { k: "touchSens", type: "range", label: "Touch look speed", min: 0.4, max: 2.5, step: 0.05, fmt: v => v.toFixed(2) + "x" },
    { k: "invertY", type: "toggle", label: "Invert vertical look", desc: "Push up to look down." },
    { k: "rumble", type: "toggle", label: "Controller vibration", desc: "Haptics on a connected gamepad." }
  ]]
];

// A short clip of the game with the change applied (before on the left, after on the right), shown when the pointer rests on a control.
const PREVIEWS = {
  quality: "Low against high: shadows, reflections, glow", fov: "Field of view: 60 against 100", brightness: "Brightness: 75% against 140%", aberration: "Color fringing at the edges of the picture",
  grain: "Film grain, zoomed in", crosshair: "The crosshair, zoomed in", bob: "Head bob while walking: none against full", reduceFlash: "Muzzle light and screen flashes",
  calmFx: "Hit effects when you shoot an agent", reduceGlitch: "Screen distortion", subSize: "Subtitle size: small against huge", uiSize: "Interface text: small against huge",
  contrast: "A prompt with and without the black box", objectives: "The objective line in the corner"
};
let root = null, onCloseCb = null, current = 0, tipTimer = 0, tip = null, tipSeq = 0, tipCtl = null;
function hideTip() { clearTimeout(tipTimer); tipSeq++; tipCtl = null; if (!tip) return; tip.classList.remove("on"); const v = tip.querySelector("video"); v.pause(); v.removeAttribute("src"); v.load(); }
function showTip(ctl, k) {
  if (!PREVIEWS[k] || !root.classList.contains("on")) return;
  const v = tip.querySelector("video"); tip.querySelector(".cap").textContent = PREVIEWS[k];
  const mine = ++tipSeq;   // the window opens only once the clip has loaded, and only if the pointer is still on the same control
  v.onerror = () => { if (mine === tipSeq) hideTip(); };
  v.onloadeddata = () => { if (mine !== tipSeq || tipCtl !== ctl) return; tip.classList.add("on"); place(ctl); v.play().catch(() => {}); };
  tipCtl = ctl; v.src = new URL("./previews/" + k + ".mp4", import.meta.url).href; v.load();
}
function place(ctl) {
  const r = ctl.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  let x = Math.min(innerWidth - w - 8, Math.max(8, r.right - w)), y = r.top - h - 12; if (y < 8) y = Math.min(innerHeight - h - 8, r.bottom + 12);
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
function wantTip(e, delay) {
  const el = e.target.closest && e.target.closest(".sw, .seg button[data-k], input[type=range]"); if (!el) return;
  const inp = el.matches(".sw") ? el.querySelector("input") : el, k = inp && inp.dataset && inp.dataset.k; if (!k || !PREVIEWS[k]) return;
  clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(el, k), delay);
}

function rowHTML(it) {
  if (it.type === "name") return `<div class="row"><label for="stg-namein">${it.label}</label><div class="acts"><input class="namein" id="stg-namein" type="text" maxlength="16" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="stg-namemsg"><button type="button" class="dice" data-act="random" aria-label="Roll a new username" title="Roll a new username"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="17" height="17" rx="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8.6" cy="8.6" r="1.35" fill="currentColor"/><circle cx="15.4" cy="8.6" r="1.35" fill="currentColor"/><circle cx="12" cy="12" r="1.35" fill="currentColor"/><circle cx="8.6" cy="15.4" r="1.35" fill="currentColor"/><circle cx="15.4" cy="15.4" r="1.35" fill="currentColor"/></svg></button></div><small class="namemsg" id="stg-namemsg" aria-live="polite">${it.desc}</small></div>`;
  if (it.type === "savebox") return `<div class="svbox"><div class="row svin"><div class="codefield"><input class="codein2" id="stg-codein" type="text" maxlength="9" placeholder="Enter a save code" aria-label="Enter a save code" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="stg-codemsg"><button type="button" class="usebtn" data-act="use">USE</button></div><small class="codemsg" id="stg-codemsg" aria-live="polite" hidden></small><small class="mycode">Your save code: <b id="stg-code"></b><button type="button" class="linkbtn" data-act="copy">COPY</button></small></div><div class="row svleave" id="stg-leaverow" hidden><button type="button" class="leavebig" id="stg-leave" data-act="leave">LEAVE GUEST MODE</button></div></div>`;
  if (it.type === "note") return `<p class="note" id="stg-note" data-base="${it.text}">${it.text}</p>`;
  const id = "stg-" + it.k, d = it.desc ? `<small>${it.desc}</small>` : "";
  if (it.type === "range") return `<div class="row"><label for="${id}">${it.label}</label><div class="vol"><input id="${id}" type="range" min="${it.min}" max="${it.max}" step="${it.step}" data-k="${it.k}"><span class="val" id="${id}-v"></span></div>${d}</div>`;
  if (it.type === "toggle") return `<div class="row"><label for="${id}">${it.label}</label><div class="sw"><input id="${id}" type="checkbox" data-k="${it.k}"><span></span></div>${d}</div>`;
  if (it.type === "mix") return `<div class="row"><label id="stg-mix-l">${it.label}</label><div class="seg" role="group" aria-labelledby="stg-mix-l">${it.options.map(([v, n]) => `<button type="button" data-mix="${v}" aria-pressed="false">${n}</button>`).join("")}</div>${d}</div>`;
  return `<div class="row"><label id="${id}-l">${it.label}</label><div class="seg" role="group" aria-labelledby="${id}-l">${it.options.map(([v, n]) => `<button type="button" data-k="${it.k}" data-v="${v}" aria-pressed="false">${n}</button>`).join("")}</div>${d}</div>`;
}
// One long page: every category is a section, the tabs jump to them, and the tab that is lit follows where you have scrolled to.
let spyLock = 0;
function mark(i) { current = i; root.querySelectorAll(".tab").forEach((t, n) => t.setAttribute("aria-selected", n === i ? "true" : "false")); }
function show(i, smooth = true) {
  hideTip(); mark(i); const bd = root.querySelector(".body"), sec = bd.children[i]; if (!sec) return;
  clearTimeout(spyLock); spyLock = setTimeout(() => (spyLock = 0), smooth ? 700 : 50);
  bd.scrollTo({ top: i === 0 ? 0 : Math.min(sec.offsetTop - 6, bd.scrollHeight - bd.clientHeight), behavior: smooth ? "smooth" : "instant" });
}
function spy() {
  if (spyLock) return; const bd = root.querySelector(".body"); let at = 0;
  if (bd.scrollTop >= bd.scrollHeight - bd.clientHeight - 2) at = CATEGORIES.length - 1;
  else for (let i = 0; i < bd.children.length; i++) if (bd.children[i].offsetTop - 6 <= bd.scrollTop + 40) at = i;
  if (at !== current) { mark(at); const f = document.activeElement; if (f && f.classList && f.classList.contains("tab")) f.blur(); }   // a tab still holding focus would out-shine the one you scrolled to
}
const codeMsg = (t, bad) => { const m = document.getElementById("stg-codemsg"); if (!m) return; m.textContent = t; m.hidden = !t; m.classList.toggle("bad", !!bad); const f = document.querySelector("#stg .codefield"); if (f) f.classList.toggle("bad", !!bad); };
const nameBox = () => document.getElementById("stg-namein");
const nameMsg = (t, bad) => { const m = document.getElementById("stg-namemsg"); if (!m) return; m.textContent = t; m.classList.toggle("bad", !!bad); const b = nameBox(); if (b) b.classList.toggle("bad", !!bad); };
let nameSeq = 0, nameTimer = 0, nameTaken = false, refusedName = "";
function syncCode() {
  const g = guest(), me = document.getElementById("stg-code"); if (!me) return;
  me.textContent = myCode(); document.getElementById("stg-leaverow").hidden = !g; codeMsg(g ? "Playing with " + g.code + ", not your own save." : "");
  ensureName().then(n => { const b = nameBox(); if (b && document.activeElement !== b) b.value = n; });
}
// Typing a name: check it a moment after the last key. Taken or not allowed turns the box red and says why.
// A refused name gets a nudge to rethink it. A second, different try at one gets a made up name instead. While typing, a longer or shorter
// version of the same word is not a new try; pressing Enter on it is.
async function tryName(entered) {
  const b = nameBox(), seq = ++nameSeq, typed = b.value.trim().toLowerCase(), r = await setName(b.value); if (seq !== nameSeq) return;
  if (r.refused) {
    const last = refusedName; refusedName = typed;
    if (last && last !== typed && (entered === true || !(typed.startsWith(last) || last.startsWith(typed)))) {
      const n = await randomName(); if (seq !== nameSeq) return;
      b.value = n; refusedName = ""; nameTaken = false; const k = await setName(n); nameMsg(k.ok ? "You are now " + n + "." : k.msg, !k.ok); return;
    }
  } else if (r.ok) refusedName = "";
  nameTaken = !!r.taken; nameMsg(r.ok ? "Saved." : r.msg, !r.ok); 
}
// Leaving the box (or the panel) with a name that is taken: you get another one made up. A name that is not allowed just goes back to what you had.
async function leaveName() {
  const b = nameBox(); if (!b || (!nameTaken && !b.classList.contains("bad"))) return; clearTimeout(nameTimer); ++nameSeq;
  if (nameTaken) { const was = b.value.trim(), n = await randomName(); b.value = n; await setName(n); nameTaken = false; nameMsg(was + " was taken, so you are " + n + ".", false); }
  else { b.value = myName() || (await ensureName()); nameMsg("Kept " + b.value + ".", false); }
}
function sync() {
  syncCode();
  for (const [, items] of CATEGORIES) for (const it of items) {
    const el = document.getElementById("stg-" + it.k);
    if (it.type === "range" && el) { el.value = settings[it.k]; document.getElementById("stg-" + it.k + "-v").textContent = it.fmt(+settings[it.k]); }
    else if (it.type === "toggle" && el) el.checked = !!settings[it.k];
    else if (it.type === "mix") { const cur = currentMix(); root.querySelectorAll(".seg button[data-mix]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mix === cur))); }
    else if (it.type === "choice") root.querySelectorAll(`.seg button[data-k="${it.k}"]`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === settings[it.k])));
  }
}
function build() {
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  root = document.createElement("div"); root.id = "stg"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Settings");
  root.innerHTML = `<div class="panel"><header><h2>SETTINGS</h2><div class="tabs" role="tablist">${CATEGORIES.map(([n], i) => `<button type="button" class="tab" role="tab" data-i="${i}" aria-selected="false">${n}</button>`).join("")}</div></header>
    <div class="body">${CATEGORIES.map(([n, items]) => `<section><h3>${n}</h3>${items.map(rowHTML).join("")}</section>`).join("")}</div>
    <footer><button type="button" id="stg-reset">RESET</button><button type="button" id="stg-close" class="go">CLOSE</button></footer></div>`;
  { const bd = root.querySelector(".body"), fade = () => { const t = bd.scrollTop, m = bd.scrollHeight - bd.clientHeight; bd.style.setProperty("--ft", Math.min(22, t) + "px"); bd.style.setProperty("--fb", Math.min(22, Math.max(0, m - t)) + "px"); };   // edges fade only where there is more to scroll to
    bd.addEventListener("scroll", () => { fade(); spy(); }, { passive: true }); new MutationObserver(fade).observe(bd, { childList: true }); addEventListener("resize", fade); setTimeout(fade, 0); }
  // Rubber band: pushing past the top or bottom stretches the list against growing resistance, and it springs back when you let go.
  // Trackpad momentum keeps feeding wheel events after the fingers lift, so a hard flick overshoots and then settles, like Apple's own scrolling.
  { const bd = root.querySelector(".body"); let ov = 0, last = 0, raf = 0, tp = 0;
    const show = () => bd.style.setProperty("--ov", (ov === 0 ? 0 : Math.sign(ov) * 52 * (1 - 1 / (Math.abs(ov) * 0.32 / 52 + 1))).toFixed(2) + "px");
    const back = t => { const dt = Math.min(0.05, (t - (tp || t)) / 1000); tp = t;
      if (performance.now() - last > 50) ov *= Math.exp(-dt * 16);   // let go: ease home
      if (Math.abs(ov) < 0.4) { ov = 0; show(); raf = 0; tp = 0; return; } show(); raf = requestAnimationFrame(back); };
    bd.addEventListener("wheel", e => {
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, atTop = bd.scrollTop <= 0, atBot = bd.scrollTop >= bd.scrollHeight - bd.clientHeight - 1;
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      if (ov !== 0 || (atTop && dy < 0) || (atBot && dy > 0)) {
        e.preventDefault(); last = performance.now();
        const was = ov; ov -= Math.max(-18, Math.min(18, dy)) * 0.8;   // pulling further stretches, pulling back relaxes
        if (was !== 0 && Math.sign(ov) !== Math.sign(was)) ov = 0;
        if (!raf) raf = requestAnimationFrame(back); show();
      }
    }, { passive: false }); }
  // Controller. D-pad up/down walks the controls (and RESET, CLOSE), left/right changes the one you are on, Cross presses it, the right stick scrolls,
  // L1 and R1 jump between categories, Circle or the three-lines button closes. What is held when the menu opens counts as held, not pressed.
  { let prev = null, gi = -1, t0 = 0, rep = 0, lastT = 0;
    const bd = root.querySelector(".body"), stops = () => [...bd.querySelectorAll(".row")].filter(r => !r.hidden).concat([root.querySelector("#stg-reset"), root.querySelector("#stg-close")]);
    const mark_ = () => { stops().forEach((e, i) => e.classList.toggle("gpsel", i === gi)); };
    const clear = () => { gi = -1; mark_(); }; root.addEventListener("mousemove", clear); root.addEventListener("pointerdown", clear);
    const go_ = n => { const L = stops(); gi = Math.max(0, Math.min(L.length - 1, n)); mark_(); const e = L[gi]; if (e.closest(".body")) { const r = e.getBoundingClientRect(), b = bd.getBoundingClientRect(); if (r.top < b.top + 8) bd.scrollBy({ top: r.top - b.top - 24, behavior: "smooth" }); else if (r.bottom > b.bottom - 8) bd.scrollBy({ top: r.bottom - b.bottom + 24, behavior: "smooth" }); } };
    const adjust = (row, d) => {
      const r = row.querySelector("input[type=range]"); if (r) { const lo = +r.min, hi = +r.max, st = +r.step || 0.05; r.value = Math.max(lo, Math.min(hi, +r.value + d * st)); r.dispatchEvent(new Event("input", { bubbles: true })); return; }
      const segs = [...row.querySelectorAll(".seg button")]; if (segs.length) { let i = segs.findIndex(b => b.getAttribute("aria-pressed") === "true"); segs[Math.max(0, Math.min(segs.length - 1, i + d))].click(); return; }
      const cb = row.querySelector("input[type=checkbox]"); if (cb && cb.checked !== d > 0) cb.click();
    };
    (function poll(now) {
      requestAnimationFrame(poll); const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
      if (!root.classList.contains("on")) { prev = null; return; }
      const p = readPads(); if (!p) return;
      const cur = p.buttons; if (!prev) { prev = cur; return; }
      const edge = i => cur[i] && !prev[i], ax = p.axes, sx = ax[0] || 0, sy = ax[1] || 0;
      const dir = { u: cur[12] || sy < -0.6, d: cur[13] || sy > 0.6, l: cur[14] || sx < -0.6, r: cur[15] || sx > 0.6 };
      // a direction fires when first held, then repeats while it stays held
      const any = dir.u || dir.d || dir.l || dir.r; let fire = false;
      if (!any) { rep = 0; t0 = 0; } else if (!t0) { t0 = now; rep = now + 380; fire = true; } else if (now >= rep) { rep = now + 110; fire = true; }
      if (fire) {
        if (dir.d || dir.u) go_(gi < 0 ? 0 : gi + (dir.d ? 1 : -1));
        else if (gi < 0) go_(0);
        else { const e = stops()[gi]; if (e.closest(".body")) adjust(e, dir.r ? 1 : -1); else { const f = [...root.querySelectorAll("footer button")], k = f.indexOf(e); go_(stops().length - 2 + Math.max(0, Math.min(1, k + (dir.r ? 1 : -1)))); } }
      }
      if (edge(0) && gi >= 0) { const e = stops()[gi]; if (e.closest(".body")) { const cb = e.querySelector("input[type=checkbox]"); if (cb) cb.click(); else { const ab = e.querySelector("button[data-act]:not([hidden])"), ti = e.querySelector("input[type=text]"); if (ti && ti.value.trim() === "") ti.focus(); else if (ab) ab.click(); } } else e.click(); }
      if (edge(1) || edge(9)) closeSettings();
      if (edge(5)) show((current + 1) % CATEGORIES.length); if (edge(4)) show((current + CATEGORIES.length - 1) % CATEGORIES.length);
      const ry = ax[3] || 0; if (Math.abs(ry) > 0.15) bd.scrollBy({ top: ry * Math.abs(ry) * 900 * dt, behavior: "instant" });
      prev = cur;
    })(0); }
  document.body.appendChild(root);
  tip = document.createElement("div"); tip.id = "stg-tip"; tip.innerHTML = '<video muted loop playsinline preload="none"></video><div class="cap"></div>'; document.body.appendChild(tip);
  root.addEventListener("pointerover", e => { if (e.pointerType === "touch") return; wantTip(e, 650); });
  root.addEventListener("pointerout", e => { if (!e.relatedTarget || !e.target.closest || e.target.closest(".sw, .seg button, input[type=range]") !== (e.relatedTarget.closest && e.relatedTarget.closest(".sw, .seg button, input[type=range]"))) hideTip(); });
  root.addEventListener("focusin", e => { if (e.target.matches && e.target.matches(":focus-visible")) wantTip(e, 900); });
  root.addEventListener("focusout", hideTip);
  root.addEventListener("scroll", hideTip, true);
  root.addEventListener("input", e => { if (e.target.id === "stg-namein") { clearTimeout(nameTimer); nameTimer = setTimeout(() => tryName(), 280); } });
  root.addEventListener("focusout", e => { if (e.target.id === "stg-namein") leaveName(); });
  root.addEventListener("input", e => {
    const k = e.target.dataset && e.target.dataset.k; if (!k) return;
    const ci = CATEGORIES.findIndex(c => c[1].some(x => x.k === k)); if (ci < 0) return; const it = CATEGORIES[ci][1].find(x => x.k === k);
    if (e.target.type === "range") { setSetting(k, +e.target.value); document.getElementById("stg-" + k + "-v").textContent = it.fmt(+e.target.value); if (ci === 1) sync(); } else if (e.target.type === "checkbox") setSetting(k, e.target.checked);
  });
  root.addEventListener("click", e => {
    const tab = e.target.closest(".tab"); if (tab) { show(+tab.dataset.i); return; }
    const act = e.target.closest("button[data-act]"); if (act) { doAct(act.dataset.act); return; }
    const mix = e.target.closest("button[data-mix]"); if (mix) { for (const [k, v] of Object.entries(MIXES[mix.dataset.mix])) setSetting(k, v); sync(); return; }
    const seg = e.target.closest(".seg button[data-k]"); if (seg) { setSetting(seg.dataset.k, seg.dataset.v); sync(); }
  });
  root.addEventListener("keydown", e => {
    if (e.key === "Escape") closeSettings();
    else if (e.key === "Enter" && e.target.id === "stg-codein") doAct("use");
    else if (e.key === "Enter" && e.target.id === "stg-namein") { clearTimeout(nameTimer); tryName(true); }
    else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && e.target.classList.contains("tab")) { show((current + (e.key === "ArrowRight" ? 1 : CATEGORIES.length - 1)) % CATEGORIES.length); root.querySelectorAll(".tab")[current].focus(); }
    e.stopPropagation();
  }, true);
  root.addEventListener("keyup", e => e.stopPropagation(), true);
  root.addEventListener("mousedown", e => { e.stopPropagation(); if (e.target === root) closeSettings(); });
  root.addEventListener("pointerdown", e => e.stopPropagation());
  root.addEventListener("touchstart", e => e.stopPropagation(), { passive: true });
  document.getElementById("stg-close").addEventListener("click", closeSettings);
  document.getElementById("stg-reset").addEventListener("click", () => { resetSettings(); sync(); });
}
async function doAct(a) {
  if (a === "random") { clearTimeout(nameTimer); ++nameSeq; const n = await randomName(); nameBox().value = n; nameTaken = false; const r = await setName(n); nameMsg(r.ok ? "Saved." : r.msg, !r.ok);  return; }
  if (a === "copy") { const c = myCode(); try { await navigator.clipboard.writeText(c); codeMsg("Copied " + c + "."); } catch (e) { codeMsg("Your code is " + c + "."); } return; }
  if (a === "leave") { leaveGuest(); syncCode(); codeMsg("Back to your own save."); return; }
  if (a === "use") { const inp = document.getElementById("stg-codein"), r = await useCode(inp.value); codeMsg(r.msg, !r.ok); if (r.ok) { inp.value = ""; syncCode(); } }
}
// The note under the save code says whether codes work between devices right now.
const noteText = () => { const n = document.getElementById("stg-note"); if (n) n.textContent = n.dataset.base + (isOnline() ? " Your save code works on any device." : " The online service is not reachable right now, so codes, usernames and the leaderboard only cover this browser."); };
export function openSettings(onClose) {
  if (!root) build(); sync(); checkOnline().then(() => { noteText(); syncCode(); }); show(current, false); onCloseCb = onClose || null; root.classList.add("on"); window.__settingsOpen = true;
  setTimeout(() => { const b = root.querySelector(".tab[aria-selected=true]"); if (b) b.focus(); }, 0);
}
export function closeSettings() { if (!root || !root.classList.contains("on")) return; leaveName(); hideTip(); root.classList.remove("on"); window.__settingsOpen = false; const f = onCloseCb; onCloseCb = null; if (f) f(); }
export const settingsOpen = () => !!window.__settingsOpen;
export { onSettingsChange, DEFAULTS };
