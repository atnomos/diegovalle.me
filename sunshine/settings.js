// Player settings: volumes and comfort options. One store, saved in the browser, read by the home screen, the audio and the game.
const KEY = "projectSunshine.settings.v1";
export const DEFAULTS = {
  master: 1, music: 1, sfx: 0.85, voice: 0.8,                                                       // audio
  quality: "auto", fov: 75, brightness: 1, aberration: true, grain: true, crosshair: true,           // visuals
  reduceFlash: false, calmFx: false, reduceGlitch: false, bob: 1,                                    // comfort
  subSize: "medium", uiSize: "medium", contrast: false, objectives: true, toggleAim: false,   // accessibility
  mouseSens: 1, padSens: 1, touchSens: 1, invertY: false, rumble: true                               // controls
};
export const settings = Object.assign({}, DEFAULTS);
try { const saved = JSON.parse(globalThis.localStorage.getItem(KEY) || "{}"); for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) settings[k] = saved[k]; } catch (e) {}
const listeners = new Set();
function applyClasses() {   // the page's own CSS (the title glitch, the blinking prompts) follows the comfort options
  if (typeof document === "undefined") return;
  const r = document.documentElement.classList;
  r.toggle("no-flash", settings.reduceFlash); r.toggle("no-glitch", settings.reduceGlitch || settings.reduceFlash);
  r.toggle("no-xhair", !settings.crosshair); r.toggle("no-obj", !settings.objectives); r.toggle("hc", settings.contrast);
  const sz = { small: 0.88, medium: 1, large: 1.3, huge: 1.6 };
  document.documentElement.style.setProperty("--ui", sz[settings.uiSize] || 1); document.documentElement.style.setProperty("--subs", sz[settings.subSize] || 1);
}
applyClasses();
export function setSetting(k, v) {
  if (!(k in DEFAULTS)) return;
  settings[k] = v; applyClasses();
  try { globalThis.localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
  listeners.forEach(f => f(k, v));
}
export function onSettingsChange(f) { listeners.add(f); return () => listeners.delete(f); }
export function resetSettings() { for (const k of Object.keys(DEFAULTS)) setSetting(k, DEFAULTS[k]); }
