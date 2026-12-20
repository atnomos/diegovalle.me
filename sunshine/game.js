// First-person slice. Modeled on Saltline's structure: canvas + #ui overlay,
// pointer-lock capture prompt, enemy states (patrol / engage), radio objectives
// from Control that escalate as objectives fall. Procedural only, no assets.
import * as THREE from "three";
import { createEnding } from "./ending.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { audio } from "./audio.js";
import { settings, onSettingsChange } from "./settings.js";
import { openSettings, settingsOpen } from "./settings-ui.js";
import { createTracers } from "./tracers.js";
import { createRun, padResults } from "./achievements.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = (a, b) => a + Math.random() * (b - a);

const CFG = {
  half: 28,            // arena half-size
  eye: 1.7,
  walk: 6.2, sprint: 10,
  gravity: 24, jump: 8.2,
  fireGap: 0.13, shotDmg: 34,
  slow: 0.16,          // world speed while bullet time is on
  btMax: 100, btDrain: 22, btRegen: 5, btMin: 15, btKill: 14,
  enemyHp: 100, enemyBullet: 20, enemyDmg: 11
};

export function start() {
  const run = createRun();   // what this run earns, shown after the credits (achievements.js)
  // ---------- DOM ----------
  const app = document.createElement("div");
  app.id = "game";
  app.innerHTML = `
    <canvas id="view" tabindex="0"></canvas>
    <div id="ui">
      <div id="vignette"></div>
      <div id="hurt"></div>
      <div id="xhair"><i></i></div>
      <div id="runtime"></div>
      <div id="obj"></div>
      <div id="toast"></div>
      <div id="notice"></div>
      <div id="radio"></div>
      <div id="bars">
        <div class="bar"><b>HEALTH</b><span><i id="hp"></i></span></div>
        <div class="bar"><b>BULLET TIME</b><span><i id="bt"></i></span></div>
      </div>
      <div id="cine">
        <div class="bar top"></div><div class="bar bot"></div>
        <div id="cineCut"></div>
        <div id="cineLine"></div>
        <div id="cineEnd"><small>MISSION ONE</small><h2>DESTROY ALL NODES</h2><p>to reach the Sunshine plans</p></div>
        <div id="cineSkip">Hold E to skip</div>
      </div>
      <div id="vhs"><span>PLAY &#9654;</span><span id="vhsT">00:00:00</span><i></i></div>
      <div id="errs"></div>
      <div id="subs"><canvas id="subFace" width="192" height="192"></canvas><div class="sbody"><b></b><span></span></div></div>
      <div id="msg"></div>
      <div id="lids"><i></i><i></i></div>
      <button type="button" id="gear" aria-label="Settings" title="Settings">\u2699</button>
      <div id="prompt2"></div>
      <div id="vrhud"><div class="bat"><i></i><i></i><i></i></div></div>
      <div id="sigl"><b>SIGNAL LOST</b></div>
      <div id="pad"><div class="panel">
        <div id="padDisp"></div>
        <div class="keys">
          <button data-d="1">1</button><button data-d="2">2</button><button data-d="3">3</button>
          <button data-d="4">4</button><button data-d="5">5</button><button data-d="6">6</button>
          <button data-d="7">7</button><button data-d="8">8</button><button data-d="9">9</button>
          <button data-d="0" class="zero">0</button>
        </div>
      </div></div>
      <div id="zap"></div>
      <div id="fade"></div>
      <div id="card" class="show"><div class="inner">
        <h1 id="cardT">Click to begin</h1>
        <div id="cardBtns"></div>
        <p id="cardP">WASD move · Click fire · Space jump · Shift sprint · Q bullet time</p>
      </div></div>
    </div>`;
  const style = document.createElement("style");
  style.textContent = `
    #game{position:fixed;inset:0;background:#020805;opacity:0;transition:opacity 1s}
    #game.in{opacity:1}
    #game canvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline:none}
    #ui{position:absolute;inset:0;pointer-events:none;font-family:"IBM Plex Mono",ui-monospace,monospace;color:#5dff9a}
    #vignette{position:absolute;inset:0;opacity:0;transition:opacity .35s;
      background:radial-gradient(ellipse at center,transparent 35%,rgba(10,90,50,.55) 100%)}
    #vignette.on{opacity:1}
    #prompt2{position:absolute;left:0;right:0;top:58%;text-align:center;font-size:14px;letter-spacing:.14em;color:#e9fff1;opacity:0;transition:opacity .2s;text-shadow:0 0 10px rgba(0,0,0,.7)}
    #prompt2.on{opacity:1}
    html.no-flash #sigl b, html.no-flash #sigl::before, html.no-flash #cineSkip, html.no-flash #prompt2 { animation: none !important; }
    html.no-xhair #xhair{display:none !important}
    html.no-obj #obj{display:none !important}
    #obj{font-size:calc(13px * var(--ui,1)) !important} #radio{font-size:calc(15px * var(--ui,1)) !important} #prompt2:not(.hint){font-size:calc(14px * var(--ui,1)) !important} #subs{font-size:calc(clamp(14px,1.5vw,19px) * var(--subs,1)) !important}
    html.hc #prompt2.on,html.hc #toast.on,html.hc #notice.on{background:#000;color:#fff;border:2px solid #fff;padding:10px 18px;text-shadow:none}
    html.hc #obj,html.hc #radio{background:#000;color:#fff;padding:6px 10px;border:1px solid #fff;text-shadow:none}
    #gear{position:fixed;right:12px;top:8px;width:36px;height:36px;z-index:21;display:grid;place-items:center;background:rgba(6,10,8,.55);border:1px solid rgba(93,255,154,.55);color:#b8ffd2;font:400 18px/1 "IBM Plex Mono",monospace;cursor:pointer;opacity:.55;padding:0;pointer-events:auto}
    #gear:hover,#gear:focus-visible{opacity:1;background:#2a2212;outline:none}
    #vrhud{position:fixed;right:24px;top:56px;display:none;z-index:8}
    #vrhud.on{display:block}
    #vrhud .bat{position:relative;display:flex;gap:7px;padding:7px;width:132px;height:46px;border:3px solid #5dff9a;box-shadow:0 0 12px rgba(93,255,154,.35)}
    #vrhud .bat::after{content:"";position:absolute;right:-11px;top:11px;width:7px;height:16px;background:#5dff9a;box-shadow:0 0 8px rgba(93,255,154,.5)}
    #vrhud .bat i{flex:1;background:#2dff7a;box-shadow:0 0 8px #2dff7a;opacity:1}
    #vrhud .bat i.off{background:transparent;box-shadow:none;opacity:0}
    #vrhud .bat i.use{animation:vrblink .7s steps(2,jump-none) infinite}
    html.no-flash #vrhud .bat i.use{animation:none;opacity:.55}
    @keyframes vrblink{50%{opacity:.25}}
    #sigl{position:fixed;inset:0;display:none;z-index:9;background:#030504;align-items:center;justify-content:center;overflow:hidden}
    #sigl.on{display:flex}
    #sigl::before{content:"";position:absolute;inset:-50%;opacity:.5;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/><feColorMatrix values='0 0 0 0 .2  0 0 0 0 1  0 0 0 0 .5  0 0 0 .9 0'/></filter><rect width='220' height='220' filter='url(%23n)'/></svg>");animation:sgljit .18s steps(3) infinite}
    #sigl::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.35) 0 2px,transparent 2px 4px)}
    #sigl b{position:relative;z-index:1;font-weight:400;font-size:clamp(30px,6vw,72px);letter-spacing:.32em;color:#ff4a56;text-shadow:0 0 18px rgba(255,74,86,.7);animation:vrblink 1s steps(2,jump-none) infinite}
    @keyframes sgljit{0%{transform:translate(0,0)}33%{transform:translate(-4%,3%)}66%{transform:translate(3%,-5%)}100%{transform:translate(-2%,-1%)}}
    #prompt2.hint{top:auto;bottom:22vh;font-size:clamp(18px,2.4vw,26px);letter-spacing:.2em;color:#eaffef;text-shadow:0 0 14px #000}
    #prompt2.hint::before{content:"";display:block;width:56px;height:2px;margin:0 auto 12px;background:#2dff7a;box-shadow:0 0 12px #2dff7a}
    #pad{position:absolute;inset:0;display:none;place-items:center;background:rgba(8,6,2,.6);pointer-events:auto}
    #pad.show{display:grid}
    #pad .panel{background:#14110b;border:1px solid #c9a24a;padding:26px 28px 24px;box-shadow:0 0 60px rgba(201,162,74,.18)}
    #padDisp{font:800 64px "Big Shoulders Display",Impact,sans-serif;letter-spacing:.2em;text-align:center;color:#d8b45a;margin-bottom:18px;padding-left:.2em;transition:color .15s}
    #padDisp.bad{color:#d1202f} #padDisp.ok{color:#5dff9a}
    #pad .keys{display:grid;grid-template-columns:repeat(3,74px);gap:8px}
    #pad button{height:58px;background:#1c170d;color:#e8d9b0;border:1px solid #6b5420;font:700 28px "Big Shoulders Display",Impact,sans-serif;cursor:pointer}
    #pad button.zero{grid-column:2}
    #pad button:hover{background:#2a2212;border-color:#c9a24a} #pad button:active{background:#3a2f16}
    #zap{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .3s}
    #fade{position:absolute;inset:0;background:#000;opacity:0;transition:opacity 1.8s;pointer-events:none}
    #fade.on{opacity:1}
    #cine{position:absolute;inset:0;transition:opacity .8s}
    #cine .bar{position:absolute;left:0;right:0;height:0;background:#000;transition:height 1.4s cubic-bezier(.2,.7,.2,1)}
    #cine .top{top:0} #cine .bot{bottom:0}
    #cine.on .bar{height:12vh}
    #cineLine{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(12vh + 22px);width:min(88vw,980px);box-sizing:border-box;padding:16px 22px;text-align:left;font-size:clamp(17px,2.1vw,27px);line-height:1.45;letter-spacing:.02em;color:#f4fff8;background:rgba(3,10,7,.82);border-left:3px solid #5dff9a;opacity:0;transition:opacity .6s}
    #cineCut{position:absolute;inset:0;background:#000;opacity:0;pointer-events:none}
    #cineLine.on{opacity:1}
    #cineEnd{position:absolute;inset:0;display:grid;place-content:center;text-align:center;opacity:0;transition:opacity .8s;background:radial-gradient(ellipse at center,rgba(2,8,5,.74),rgba(2,8,5,.35) 70%)}
    #cineEnd.on{opacity:1}
    #cineEnd small{display:block;margin-bottom:14px;font-size:clamp(12px,1.5vw,16px);letter-spacing:.4em;color:#c4a454}
    #cineEnd h2{margin:0;font:800 clamp(48px,10vw,150px)/.92 "Big Shoulders Display",Impact,sans-serif;letter-spacing:.02em;color:#e9fff1;text-shadow:0 0 30px rgba(93,255,154,.35)}
    #cineEnd p{margin:16px 0 0;font:600 clamp(18px,3vw,38px) "Big Shoulders Display",Impact,sans-serif;letter-spacing:.08em;color:#c4a454}
    #vhs{position:fixed;inset:0;pointer-events:none;display:none;font-family:"IBM Plex Mono",monospace;color:#e8e6dc;font-size:clamp(16px,2.3vw,26px);letter-spacing:.14em;text-shadow:1.5px 0 rgba(255,40,60,.7),-1.5px 0 rgba(40,220,255,.6);z-index:6}
    #vhs.on{display:block}
    #vhs span{position:absolute;left:5vw;top:6vh}
    #vhs #vhsT{left:auto;right:5vw;top:auto;bottom:7vh}
    #lids{position:fixed;inset:0;pointer-events:none;display:none;z-index:7}
    #lids i{position:absolute;left:0;right:0;height:50%;background:#000}
    #lids i:first-child{top:0}
    #lids i:last-child{bottom:0}
    .gp, .gp * { cursor: none !important; }
    .gpfocus { outline: 2px solid #5dff9a; outline-offset: 3px; background: #2a2212 !important; }
    #errs{position:fixed;inset:0;pointer-events:none;z-index:40;background:rgba(0,0,0,0)}
    .errwin{position:absolute;width:min(320px,70vw);background:#0b0f0d;border:1px solid #d1202f;box-shadow:6px 6px 0 rgba(209,32,47,.35);font:12px/1.4 "IBM Plex Mono",monospace;color:#e9fff1}
    .errwin .et{display:flex;justify-content:space-between;background:#d1202f;color:#fff;padding:3px 8px;letter-spacing:.1em}
    .errwin .eb{display:flex;gap:10px;padding:12px}
    .errwin .eb b{color:#d1202f;font-size:22px}
    .errwin u{display:block;width:56px;margin:0 12px 12px auto;text-align:center;border:1px solid #5dff9a;color:#5dff9a;text-decoration:none;padding:2px 0}
    #subs{position:absolute;left:50%;bottom:9vh;transform:translateX(-50%);width:min(660px,92vw);display:flex;align-items:flex-start;gap:14px;padding:12px 18px 14px 12px;background:rgba(2,8,5,.74);border:1px solid rgba(93,255,154,.22);opacity:0;transition:opacity .25s;font-size:clamp(14px,1.5vw,19px);letter-spacing:.04em;line-height:1.4;color:#eaf6ff;z-index:7;text-align:left}
    #subs.on{opacity:1}
    #game #subs canvas{position:relative;inset:auto;flex:none;width:clamp(72px,8vw,100px);height:clamp(72px,8vw,100px);border:1px solid rgba(93,255,154,.3);background:#050a08}
    #subs .sbody{flex:1;min-width:0;padding-top:2px}
    #subs b{display:block;font-size:.62em;letter-spacing:.34em;margin-bottom:6px;color:#9fd8ff;font-weight:400}
    #subs.boss b{color:#ff5a64}
    #msg{position:absolute;left:0;right:0;bottom:16vh;text-align:center;padding:0 8vw;opacity:0;transition:opacity 1.4s;font:800 clamp(34px,6.4vw,92px)/1 "Big Shoulders Display",Impact,sans-serif;letter-spacing:.14em;color:#fff;text-shadow:0 0 26px rgba(0,0,0,.95),0 0 10px rgba(0,0,0,.9),0 2px 6px #000;z-index:7}
    #msg.on{opacity:1}
    #ui.obs #xhair,#ui.obs #bars{display:none}
    #ui.unarmed #xhair{display:none}
    #cineSkip{position:absolute;right:24px;bottom:calc(6vh - 8px);font-size:11px;letter-spacing:.16em;color:#8fbfa0;opacity:.7}
    #obsSkip{position:fixed;right:24px;bottom:24px;z-index:9;pointer-events:none;font-size:11px;letter-spacing:.16em;color:#8fbfa0;text-shadow:0 0 3px #000,0 0 8px #000;opacity:0;transition:opacity .25s}
    #obsSkip.on{opacity:.9}
    #cineSkip,#obsSkip{padding-bottom:5px;background:linear-gradient(currentColor,currentColor) left bottom/var(--p,0%) 2px no-repeat}
    #ui.cut #runtime,#ui.cut #bars,#ui.cut #obj,#ui.cut #radio,#ui.cut #xhair,#ui.cut #toast,#ui.cut #vignette{opacity:0 !important}
    #hurt{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(209,32,47,.6));transition:opacity .25s}
    #xhair{position:absolute;left:50%;top:50%;width:0;height:0}
    #xhair i{position:absolute;left:-1px;top:-1px;width:2px;height:2px;background:#c4a454;opacity:.9}
    #xhair::before,#xhair::after{content:"";position:absolute;background:#c4a454;opacity:.55}
    #xhair::before{left:-9px;top:-.5px;width:18px;height:1px;mask:linear-gradient(90deg,#000 0 33%,transparent 33% 67%,#000 67%)}
    #xhair::after{top:-9px;left:-.5px;height:18px;width:1px;mask:linear-gradient(#000 0 33%,transparent 33% 67%,#000 67%)}
    #toast{position:absolute;right:24px;bottom:24px;font-size:12px;letter-spacing:.14em;color:#8fbfa0;opacity:0;transition:opacity .6s}
    #toast.on{opacity:1}
    #notice{position:absolute;left:0;right:0;bottom:24vh;text-align:center;padding:0 24px;font:700 clamp(22px,3vw,40px) "Big Shoulders Display",Impact,sans-serif;letter-spacing:.1em;color:#ffd9a0;text-shadow:0 0 18px rgba(255,60,70,.7),0 2px 8px #000;opacity:0;transform:translateY(8px);transition:opacity .35s,transform .35s}
    #notice.on{opacity:1;transform:none}
    #ui.cut #notice{opacity:0 !important}
    #runtime{position:absolute;left:24px;top:18px;font:800 26px/1 "Big Shoulders Display",Impact,sans-serif;letter-spacing:.1em;font-variant-numeric:tabular-nums;color:#e9fff1;text-shadow:0 0 10px #000,0 1px 3px #000}
    #obj{position:absolute;left:24px;top:54px;font-size:13px;letter-spacing:.08em;color:#e9fff1}
    #radio{position:absolute;left:24px;right:24px;bottom:96px;max-width:560px;font-size:15px;line-height:1.5;color:#d8b45a;min-height:3em}
    #bars{position:absolute;left:24px;bottom:24px;display:grid;gap:10px;width:min(300px,60vw)}
    .bar b{display:block;font-weight:400;font-size:11px;letter-spacing:.18em;margin-bottom:4px;color:#8fbfa0}
    .bar span{display:block;height:6px;background:rgba(93,255,154,.14)}
    .bar i{display:block;height:100%;width:100%;background:#5dff9a;transform-origin:left}
    #hp{background:#e9fff1}
    #card{position:absolute;inset:0;display:none;place-items:center;background:rgba(2,8,5,.78);pointer-events:auto;cursor:pointer;text-align:center}
    #card.show{display:grid}
    #card h1{font:800 clamp(32px,5.5vw,64px) "Big Shoulders Display",Impact,sans-serif;letter-spacing:.04em;color:#d8b45a;margin:0 0 14px}
    #cardBtns{display:flex;gap:14px;justify-content:center;margin:6px 0 16px}
    #cardBtns:empty{display:none}
    #cardBtns button{pointer-events:auto;min-width:150px;height:54px;background:#14110b;color:#e8d9b0;border:1px solid #c9a24a;font:700 26px "Big Shoulders Display",Impact,sans-serif;letter-spacing:.08em;cursor:pointer}
    #cardBtns button:hover{background:#2a2212}
    #card p{margin:0;font-size:13px;letter-spacing:.12em;color:#e9fff1;max-width:560px;padding:0 20px}
    @media (pointer:coarse){#card p::after{content:" (keyboard needed for now)"}}
  `;
  document.head.appendChild(style);
  document.body.appendChild(app);
  requestAnimationFrame(() => app.classList.add("in"));

  const $ = id => document.getElementById(id);
  const xhairEl = document.getElementById("xhair");
  const canvas = $("view"), el = { hp: $("hp"), bt: $("bt"), hurt: $("hurt"), vig: $("vignette"),
    obj: $("obj"), radio: $("radio"), card: $("card"), cine: $("cine"), zap: $("zap"), prompt: $("prompt2"), fade: $("fade"), cineLine: $("cineLine"), cineEnd: $("cineEnd"), ui: $("ui"), cardT: $("cardT"), cardP: $("cardP"), cardBtns: $("cardBtns") };

  // ---------- surface detail on every standard material ----------
  // Flat colours look like plastic. This adds, in world space (so it never stretches and never repeats at a visible seam): large soft dirt and wear,
  // a patchy roughness (matte grime, shinier where it is rubbed clean), and a fine grain in the normal so light breaks up on a surface up close.
  {
    const NOISE = `
      float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
    // Every material gets its own seed, scale and strength, so a floor, a wall, an elevator and a rifle no longer share one pattern. Up-facing surfaces collect
    // dust and scuffs, vertical ones get long streaks and grime at the foot, metal keeps almost none, and small or hand-held things get next to nothing.
    // Each noise octave fades out once it is finer than a pixel, which is what made distant surfaces look pixelated.
    let surfSeed = 0;
    THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (sh) {
      const m = this, ud = m.userData; if (!ud.surfU) { surfSeed += 1; const r = (Math.sin(surfSeed * 12.9898) * 43758.5453) % 1; ud.surfU = new THREE.Vector4(Math.abs(r) * 97, 1, 0.7 + Math.abs(Math.sin(surfSeed * 3.7)) * 0.9, 0); }
      sh.uniforms.uSurf = { value: ud.surfU };
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
 vec4 wp4 = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
 wp4 = instanceMatrix * wp4;
#endif
 vWP = (modelMatrix * wp4).xyz;
#ifdef FLAT_SHADED
 vWN = vec3(0.0, 1.0, 0.0);
#else
 vWN = normalize(mat3(modelMatrix) * objectNormal);
#endif`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform vec4 uSurf;\n" + NOISE)
        .replace("#include <color_fragment>", `#include <color_fragment>
          { float st = uSurf.y; if (st > 0.001) {
            float fwp = length(fwidth(vWP)), vert = 1.0 - abs(vWN.y), up = max(vWN.y, 0.0);
            vec3 q = vWP * uSurf.z + uSurf.x; q.y *= mix(1.0, 0.16, vert);   // streaks run down walls
            float w1 = 1.0 - smoothstep(0.12, 0.4, 0.55 * uSurf.z * fwp), w2 = 1.0 - smoothstep(0.12, 0.4, 2.3 * uSurf.z * fwp), w3 = 1.0 - smoothstep(0.12, 0.4, 9.0 * uSurf.z * fwp);
            float g1 = vn(q * 0.55), g2 = vn(q * 2.3), g3 = vn(q * 9.0);
            float tone = 1.0 + st * (0.20 * w1 * (g1 - 0.5) + 0.09 * w2 * (g2 - 0.5) + 0.045 * w3 * (g3 - 0.5));
            tone *= 1.0 - st * vert * 0.30 * (1.0 - smoothstep(0.0, 0.8, vWP.y));                  // grime at the foot of a wall
            tone *= 1.0 - st * up * 0.16 * smoothstep(0.55, 0.85, g1) * w1;                         // dust and scuffs in patches on flat tops
            { float lf = clamp(log2(0.3 / max(fwp, 1e-5)), 1.0, 7.5); float f0 = exp2(floor(lf)), wb = fract(lf);   // a band of fine grain pinned to a few pixels wide: sharp at any distance
              tone *= 1.0 + st * 0.07 * (mix(vn(q * f0), vn(q * f0 * 2.0), wb) - 0.5); }
            diffuseColor.rgb *= tone; } }`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
          { float st = uSurf.y; float fwr = length(fwidth(vWP)); roughnessFactor = clamp(roughnessFactor + st * (vn(vWP * 1.7 * uSurf.z + uSurf.x) - 0.5) * 0.16 * (1.0 - smoothstep(0.12, 0.4, 1.7 * fwr)), 0.04, 1.0); }`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          { float st = uSurf.y; if (st > 0.001) { float hh = vn(vWP * 38.0) * 0.6 + vn(vWP * 95.0) * 0.4; vec3 vp = -vViewPosition; vec3 dpx = dFdx(vp), dpy = dFdy(vp); float dhx = dFdx(hh), dhy = dFdy(hh);
            vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1); vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
            float fwb = max(length(fwidth(vWP)), 1e-5), lf = clamp(log2(0.45 / fwb), 2.0, 8.5), f0 = exp2(floor(lf)), wb = fract(lf);
            float hb = (mix(vn(vWP * f0 + uSurf.x), vn(vWP * f0 * 2.0 + uSurf.x), wb)) / (f0 * (1.0 + wb));   // constant slope at every scale, so the bump stays crisp near and far
            { float hx = dFdx(hb), hy = dFdy(hb); vec3 gb = sign(det) * (hx * r1 + hy * r2); normal = normalize(abs(det) * normal - 0.03 * st * gb); }
            normal = normalize(abs(det) * normal - 0.0016 * st * (1.0 - smoothstep(0.002, 0.006, length(fwidth(vWP)))) * grad); } }`);
    };
  }

  // ---------- renderer / scene ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;   // updated once per frame; the reflector would otherwise force a second pass
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020805);
  scene.fog = new THREE.FogExp2(0x03100a, 0.028);
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
  camera.rotation.order = "YXZ";
  camera.near = 0.05; camera.updateProjectionMatrix();
  scene.add(camera);

  // Soft studio reflections for marble and brass, kept low so the room stays dark.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;

  // Post: HDR scene -> bloom -> tone map -> grade (aberration, vignette, grain, bullet-time tint).
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: devicePixelRatio >= 1.5 ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // Ambient occlusion: the dark creases where surfaces meet, under props, in corners. It is what stops a render looking like loose boxes. Sprites, glass and glow
  // are kept out of its depth and normal pass so they cannot leave halos.
  const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  gtao.output = GTAOPass.OUTPUT.Default; gtao.blendIntensity = 0.95;
  { const gs0 = gtao.setSize.bind(gtao); gtao.setSize = (w, h) => gs0(Math.max(64, Math.round(w * 0.5)), Math.max(64, Math.round(h * 0.5))); }   // occlusion is soft, so it is worked out at half size
  gtao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 7, distanceFallOff: 1.0, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 10 });
  { const ov = gtao.overrideVisibility; gtao.overrideVisibility = function () { ov.call(this); this.scene.traverse(o => { if (o.isSprite || o.userData.noAO) o.visible = false; else if (o.isMesh) { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (m && ((m.transparent && m.opacity < 0.95) || m.blending === THREE.AdditiveBlending || (m.isMeshBasicMaterial && m.toneMapped === false))) o.visible = false; } }); }; }
  composer.addPass(gtao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.62, 0.55, 0.88);
  { const bs = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bs(Math.max(64, Math.round(w * 0.5)), Math.max(64, Math.round(h * 0.5))); }   // the glow is soft, so it is worked out at half size
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uBT: { value: 0 }, uHurt: { value: 0 }, uGlitch: { value: 0 }, uVHS: { value: 0 }, uBright: { value: 1 }, uAb: { value: 1 }, uGrain: { value: 1 }, uHeat: { value: 0 }, uHeatPos: { value: new THREE.Vector2(0.5, 0.5) }, uRes: { value: new THREE.Vector2(1280, 720) } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float uTime, uBT, uHurt, uGlitch, uVHS, uBright, uAb, uGrain, uHeat; uniform vec2 uRes, uHeatPos; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){
        vec2 uv = vUv;
        if (uHeat > 0.001) { vec2 d = (vUv - uHeatPos) * vec2(uRes.x / uRes.y, 1.0); float fall = exp(-dot(d, d) * 5.0), w = uHeat * (0.35 + fall);   // heat haze: the picture ripples, most of all around the beam
          uv += vec2(sin(vUv.y * 70.0 + uTime * 17.0) + 0.6 * sin(vUv.y * 160.0 - uTime * 23.0), cos(vUv.x * 55.0 + uTime * 13.0)) * 0.0065 * w; }
        float tk = floor(uTime * 12.0);
        // Digital glitch: bands of rows slide sideways, blocks repeat, colour channels split.
        float gl = uGlitch;
        if (gl > 0.001) {
          float band = floor(uv.y * 26.0), bh = h(vec2(band, tk));
          if (bh > 1.0 - gl * 0.55) uv.x += (h(vec2(band + 3.0, tk)) - 0.5) * 0.18 * gl;
          vec2 blk = floor(uv * vec2(14.0, 9.0));
          if (h(blk + tk * 1.7) > 1.0 - gl * 0.08) uv = fract(uv + (vec2(h(blk), h(blk + 9.0)) - 0.5) * 0.3);
        }
        // VHS: the picture wobbles, a tracking band rolls up the screen, chroma smears, lines show.
        float vhs = uVHS, band = 0.0;
        if (vhs > 0.001) {
          uv.x += sin(uv.y * 90.0 + uTime * 3.0) * 0.0007 * vhs + (h(vec2(floor(uv.y * 240.0), tk)) - 0.5) * 0.0012 * vhs;
          float tb = fract(uTime * 0.07), d = abs(uv.y - tb);
          band = smoothstep(0.06, 0.0, d);
          uv.x += band * (h(vec2(floor(uv.y * 120.0), tk)) - 0.5) * 0.05 * vhs;
          uv.y += band * 0.004 * vhs;
        }
        vec2 c = uv - 0.5; float r = dot(c, c);
        vec2 off = c * (0.0042 * uAb + 0.006 * uBT) * (1.0 + r * 4.0);
        float split = 0.0 + gl * 0.012 + vhs * 0.0035;
        vec3 col = vec3(texture2D(tDiffuse, uv + off + vec2(split, 0.0)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off - vec2(split, 0.0)).b);
        if (vhs > 0.001) {
          // smear the colour to the right, the way tape does
          vec3 sm = texture2D(tDiffuse, uv - vec2(0.004, 0.0)).rgb * 0.5 + texture2D(tDiffuse, uv - vec2(0.009, 0.0)).rgb * 0.5;
          col = mix(col, vec3(col.r, sm.g, sm.b), 0.5 * vhs);
        }
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(l) * vec3(0.55, 1.0, 0.72), uBT * 0.55);
        if (vhs > 0.001) {
          col = mix(col, vec3(l) * vec3(1.05, 0.95, 0.8), 0.25 * vhs);                                  // washed, faintly warm
          col *= 1.0 - 0.18 * vhs * (0.5 + 0.5 * sin(uv.y * uRes.y * 1.6));                               // scanlines
          col += vhs * band * 0.12;
          col += vhs * (h(vec2(floor(uv.y * 400.0), tk)) > 0.995 ? 0.25 : 0.0);                          // dropout lines
          col = (col - 0.5) * (1.0 + 0.1 * vhs) + 0.5 + 0.02 * vhs;
        }
        col *= 1.0 - smoothstep(0.22, 0.95, r * 2.3) * (0.6 + 0.25 * vhs);
        col += (h(vUv * vec2(1920.0, 1080.0) + uTime) - 0.5) * (0.04 * uGrain + 0.07 * vhs + 0.1 * gl);
        col = mix(col, col * vec3(1.5, 0.45, 0.45), uHurt * 0.5);
        gl_FragColor = vec4(col * uBright, 1.0);
      }`
  });
  composer.addPass(grade);

  // Quality tiers (Saltline picks one per device). Starts high, steps down if frames run long.
  let refl = null, spots = [], tier = 0, dynPR = 0, dynAcc = 0, dynN = 0, dynT = 0;   // dynPR: the pixel ratio dynamic resolution has settled on (0 = the tier's own)
  let shadowTick = 0;
  const TIERS = [
    { n: "high", pr: Math.min(devicePixelRatio, 1.5), refl: 0.35, sh: 2048, bloom: true, ao: true, ps: 1, psz: 1024 },
    { n: "medium", pr: Math.min(devicePixelRatio, 1.5), refl: 0.4, sh: 1024, bloom: true, ps: 1, psz: 512 },
    { n: "low", pr: 1, refl: 0.25, sh: 512, bloom: false, ps: 0, psz: 256 }
  ];
  let toastT = 0;
  let noticeT = 0;
  function notice(msg) {
    const n = document.getElementById("notice"); n.textContent = msg; n.classList.add("on");
    clearTimeout(noticeT); noticeT = setTimeout(() => n.classList.remove("on"), 3000);
  }
  function toast(msg) {
    const t = document.getElementById("toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 3500);
  }
  function applyTier(i, announce) {
    tier = i; const q = TIERS[i];
    const pr = dynPR ? Math.min(q.pr, dynPR) : q.pr;
    renderer.setPixelRatio(pr); composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
    bloom.enabled = q.bloom; gtao.enabled = !!q.ao;
    if (refl) refl.getRenderTarget().setSize(Math.max(64, innerWidth * q.refl * pr), Math.max(64, innerHeight * q.refl * pr));
    spots.forEach(sp => { sp.shadow.mapSize.set(q.sh, q.sh); if (sp.shadow.map) { sp.shadow.map.dispose(); sp.shadow.map = null; } });
    if (announce) toast(`Quality ${q.n}, chosen for this device`);
  }

  // Real shadows for every level: everything solid casts and receives, the strongest lamps cast (cube shadows are costly, so a few, by quality tier),
  // and any directional light (the moon through a skylight, the sun on the roof) casts across the whole room.
  const _tsz = new THREE.Vector3();
  const tinyMesh = o => { const g = o.geometry; if (!g || o.isInstancedMesh || o.isSkinnedMesh) return false; if (!g.boundingSphere) g.computeBoundingSphere(); o.updateWorldMatrix(true, false); _tsz.setFromMatrixScale(o.matrixWorld); return g.boundingSphere.radius * Math.max(_tsz.x, _tsz.y, _tsz.z) < 0.09; };   // a thing smaller than a hand casts no shadow worth drawing and gives no occlusion worth working out
  function autoShadows(root) {
    const q = TIERS[tier], pts = [];
    root.traverse(o => {
      if (o.isMesh) { const sm = Array.isArray(o.material) ? o.material[0] : o.material;   // how much dirt a surface gets depends on how big it is and what it is made of
        if (sm && sm.isMeshStandardMaterial && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, sc = o.getWorldScale(new THREE.Vector3()), d = Math.max((b.max.x - b.min.x) * sc.x, (b.max.y - b.min.y) * sc.y, (b.max.z - b.min.z) * sc.z);
          let k = d >= 2.5 ? 1 : d >= 0.8 ? 0.5 : 0.18; if (sm.metalness > 0.6) k *= 0.45; if (sm.transparent) k = 0; if (sm.emissiveIntensity > 0.5 && sm.emissive && sm.emissive.getHex() > 0) k *= 0.3;
          if (!sm.userData.surfU) sm.userData.surfU = new THREE.Vector4(Math.random() * 97, 1, 0.7 + Math.random() * 0.9, 0); if (sm.userData.surfK === undefined || k > sm.userData.surfK) { sm.userData.surfK = k; sm.userData.surfU.y = k; } }
      }
      if (o.isMesh) { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!m || o.userData.noShadow || (m.transparent && m.opacity < 0.9) || m.blending === THREE.AdditiveBlending || (m.isMeshBasicMaterial && m.toneMapped === false)) return; o.castShadow = o.castShadow || !o.isInstancedMesh; o.receiveShadow = true; if (tinyMesh(o)) { o.castShadow = false; o.userData.noAO = true; } }
      else if (o.isPointLight && !o.userData.noShadow && o.intensity >= 2 && o.parent !== camera) pts.push(o);
      else if (o.isDirectionalLight) { const R = o.userData.shadowR || 20; o.castShadow = true; o.shadow.mapSize.set(q.sh, q.sh); const c = o.shadow.camera; c.left = c.bottom = -R; c.right = c.top = R; c.near = 1; c.far = 90; c.updateProjectionMatrix(); o.shadow.bias = -0.0004; o.shadow.normalBias = 0.04; if (!o.target.parent) scene.add(o.target); }
    });
    pts.sort((a, b) => b.intensity * (b.distance || 15) - a.intensity * (a.distance || 15));
    pts.forEach((l, i) => { l.castShadow = i < q.ps; if (l.castShadow) { l.shadow.mapSize.set(q.psz, q.psz); l.shadow.bias = -0.0008; l.shadow.normalBias = 0.03; l.shadow.camera.near = 0.15; l.shadow.camera.far = l.distance || 30; } });
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    applyTier(tier, false);
  }
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); console.warn("webgl context lost"); window.__contextLost = true; });
  addEventListener("resize", resize); resize();

  // ---- procedural textures (no assets, like Saltline) ----
  const H = CFG.half;
  function rainTexture() {
    const c = document.createElement("canvas"); c.width = c.height = 1024;
    const x2 = c.getContext("2d"); x2.fillStyle = "#000"; x2.fillRect(0, 0, 1024, 1024);
    const glyphs = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎ0123456789:.=*+<>";
    x2.font = "17px monospace"; x2.textBaseline = "top";
    for (let col = 0; col < 1024 / 18; col++) {
      let y = Math.random() * 1024; const len = 8 + Math.random() * 40;
      for (let k = 0; k < len; k++) {
        const yy = (y + k * 18) % 1024, a = Math.pow(1 - k / len, 1.6);
        x2.fillStyle = k === len - 1 ? "#e9fff1" : `rgba(93,255,154,${(0.15 + 0.85 * a).toFixed(3)})`;
        x2.fillText(glyphs[(Math.random() * glyphs.length) | 0], col * 18, yy);
      }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
  }
  // Rack front: 14 units of drive bays and status LEDs. Two canvases: the panel, and the LEDs alone (emissive).
  function rackTextures() {
    const mkc = () => { const c = document.createElement("canvas"); c.width = 128; c.height = 256; return c; };
    const a = mkc(), e = mkc(), ax = a.getContext("2d"), ex = e.getContext("2d");
    ax.fillStyle = "#05080a"; ax.fillRect(0, 0, 128, 256); ex.fillStyle = "#000"; ex.fillRect(0, 0, 128, 256);
    for (let u = 0; u < 14; u++) {
      const y = u * 18 + 2;
      ax.fillStyle = "#0c1216"; ax.fillRect(3, y, 122, 15);
      ax.fillStyle = "#162027"; for (let g = 0; g < 6; g++) ax.fillRect(6 + g * 7, y + 3, 5, 9);
      ax.fillStyle = "#070b0e"; ax.fillRect(52, y + 2, 70, 11);
      for (let k = 0; k < 10; k++) {
        if (Math.random() > 0.85) continue;
        const r = Math.random(), col = r < 0.55 ? "#2cff7a" : r < 0.8 ? "#38b6ff" : r < 0.93 ? "#ffb020" : "#ff3b4a";
        ax.fillStyle = col; ax.fillRect(55 + k * 6.5, y + 5, 3, 3); ex.fillStyle = col; ex.fillRect(55 + k * 6.5, y + 5, 3, 3);
      }
    }
    const t = c => { const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; return x; };
    return { map: t(a), emi: t(e) };
  }
  function hazardTexture() {
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d");
    x.fillStyle = "#14181a"; x.fillRect(0, 0, 64, 64); x.fillStyle = "#9a7316";
    for (let i = -64; i < 128; i += 32) { x.beginPath(); x.moveTo(i, 64); x.lineTo(i + 16, 64); x.lineTo(i + 80, 0); x.lineTo(i + 64, 0); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  const blockers = [];   // meshes that stop bullets
  const boxes = [];      // AABBs for player/enemy collision
  let floor = null, rainTex = null, lift = null;
  const rackMats = [];
  const f0Lights = [];   // floor 0 only: everything the last core's death switches off
  const f0Glow = [];     // unlit glowing materials that go dark with the power
  const f0Racks = [];
  let blackout = null;
  const blasts = [];
  const levelGroup = new THREE.Group(); scene.add(levelGroup);   // everything floor-specific lives here
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xb8964a, roughness: 0.24, metalness: 1, emissive: 0x2a1c06, emissiveIntensity: 0.6 });

  // ===================== FLOOR 0: THE SERVER ROOM =====================
  // Entered from the loading dock at the south end. Three cores to destroy, every hostile to clear,
  // then the lift at the north wall opens.
  function buildFloor0() {
    const WH = 6.5, add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0x04101a, 0.028); scene.background = new THREE.Color(0x03090d);
    scene.environmentIntensity = 0.22; renderer.toneMappingExposure = 1.0;

    // Floor: wet black plate. Planar reflection under a tile layer with cool seams.
    refl = new Reflector(new THREE.PlaneGeometry(H * 2, H * 2), {
      textureWidth: Math.floor(innerWidth * 0.5), textureHeight: Math.floor(innerHeight * 0.5), color: 0x4a5c64, clipBias: 0.003
    });
    refl.rotation.x = -Math.PI / 2; refl.position.y = -0.003; add(refl);
    const tileC = document.createElement("canvas"); tileC.width = tileC.height = 256;
    const tg = tileC.getContext("2d"); tg.fillStyle = "rgba(2,7,10,0.82)"; tg.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1200; i++) { tg.fillStyle = `rgba(120,200,255,${Math.random() * 0.03})`; tg.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
    tg.fillStyle = "rgba(255,255,255,0.05)"; for (let i = 16; i < 256; i += 32) for (let j = 16; j < 256; j += 32) tg.fillRect(i, j, 3, 3);
    const seamC = document.createElement("canvas"); seamC.width = seamC.height = 256;
    const sg = seamC.getContext("2d"); sg.fillStyle = "#000"; sg.fillRect(0, 0, 256, 256);
    sg.strokeStyle = "#2fb8d8"; sg.lineWidth = 2; sg.strokeRect(1, 1, 254, 254);
    const tileTex = new THREE.CanvasTexture(tileC), seamTex = new THREE.CanvasTexture(seamC);
    [tileTex, seamTex].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; });
    floor = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2),
      new THREE.MeshStandardMaterial({ map: tileTex, emissive: 0xffffff, emissiveMap: seamTex, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0, transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; add(floor); f0Glow.push({ m: floor.material, e: 0.9 });
    // Guide strip from the dock to the lift. Red while the lift is locked, green once it opens.
    const laneMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.18, 0.22), toneMapped: false, transparent: true, opacity: 0.8 });
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 48), laneMat); lane.rotation.x = -Math.PI / 2; lane.position.set(0, 0.012, -0.5); add(lane);

    // Shell: dark panel walls, cool strip lights, hazard base, a thin band of code screens.
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0b1115, roughness: 0.6, metalness: 0.5 });
    [[0, -H, H * 2, 1], [0, H, H * 2, 1], [-H, 0, 1, H * 2], [H, 0, 1, H * 2]].forEach(([x, z, w, d]) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, WH, d), wallMat);
      wall.position.set(x, WH / 2, z); wall.receiveShadow = true; add(wall); blockers.push(wall);
    });
    const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.6, 2.1), toneMapped: false });
    f0Glow.push({ m: stripMat, c: stripMat.color.clone() });
    const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 4.2, 0.05), stripMat, 36);
    const dm = new THREE.Object3D(); let si = 0;
    for (let k = -24; k <= 24; k += 6) {
      dm.rotation.set(0, 0, 0); dm.position.set(k, 3.2, -H + 0.54); dm.updateMatrix(); strips.setMatrixAt(si++, dm.matrix);
      dm.position.set(k, 3.2, H - 0.54); dm.updateMatrix(); strips.setMatrixAt(si++, dm.matrix);
      dm.rotation.set(0, Math.PI / 2, 0); dm.position.set(-H + 0.54, 3.2, k); dm.updateMatrix(); strips.setMatrixAt(si++, dm.matrix);
      dm.position.set(H - 0.54, 3.2, k); dm.updateMatrix(); strips.setMatrixAt(si++, dm.matrix);
    }
    add(strips);
    const hz = hazardTexture(); hz.repeat.set(H * 2 / 0.6, 1);
    const hzMat = new THREE.MeshBasicMaterial({ map: hz, color: new THREE.Color(0.55, 0.55, 0.55), toneMapped: false });
    [[0, -H + 0.52, 0], [0, H - 0.52, Math.PI], [-H + 0.52, 0, Math.PI / 2], [H - 0.52, 0, -Math.PI / 2]].forEach(([a, b, ry], i) => {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(H * 2 - 2, 0.4), hzMat);
      if (i < 2) pl.position.set(0, 0.3, b); else pl.position.set(a, 0.3, 0);
      pl.rotation.y = ry; add(pl);
    });
    rainTex = rainTexture(); rainTex.repeat.set(30, 1);
    const rainMat = new THREE.MeshBasicMaterial({ map: rainTex, color: new THREE.Color(0.95, 0.95, 0.95), toneMapped: false, fog: false });
    f0Glow.push({ m: rainMat, c: rainMat.color.clone() }, { m: hzMat, c: hzMat.color.clone() });
    [[0, -H + 0.5, 0], [0, H - 0.5, Math.PI], [-H + 0.5, 0, Math.PI / 2], [H - 0.5, 0, -Math.PI / 2]].forEach(([a, b, ry], i) => {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(H * 2 - 2, 1.5), rainMat);
      if (i < 2) pl.position.set(0, 5.4, b); else pl.position.set(a, 5.4, 0);
      pl.rotation.y = ry; add(pl);
    });
    // Loading dock behind the start: shutter and amber lamps.
    const shutC = document.createElement("canvas"); shutC.width = 64; shutC.height = 128; const sx = shutC.getContext("2d");
    sx.fillStyle = "#1a2126"; sx.fillRect(0, 0, 64, 128); sx.fillStyle = "#0d1215"; for (let y = 0; y < 128; y += 8) sx.fillRect(0, y, 64, 2);
    const shutTex = new THREE.CanvasTexture(shutC); shutTex.colorSpace = THREE.SRGBColorSpace;
    const shutter = new THREE.Mesh(new THREE.PlaneGeometry(6, 4.6), new THREE.MeshStandardMaterial({ map: shutTex, metalness: 0.8, roughness: 0.4 }));
    shutter.position.set(0, 2.3, H - 0.51); shutter.rotation.y = Math.PI; add(shutter);
    [-3.6, 3.6].forEach(x => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.2), toneMapped: false })); l.position.set(x, 4.4, H - 0.55); add(l); });

    // Ceiling, pipes and light bars over the aisles.
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), new THREE.MeshStandardMaterial({ color: 0x06090c, roughness: 0.8 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = WH; add(ceil);
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x1b252b, metalness: 0.8, roughness: 0.4 });
    [-22, -8, 8, 22].forEach(z => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, H * 2 - 2, 12), pipeMat); p.rotation.z = Math.PI / 2; p.position.set(0, WH - 0.5, z); add(p); });
    const barMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.6, 3.0), toneMapped: false }); f0Glow.push({ m: barMat, c: barMat.color.clone() });
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(10, 0.05, 0.14), barMat, 20);
    let bi = 0;
    for (const z of [20, 10.5, 1, -9, -19]) for (const x of [-21, -7, 7, 21]) { dm.rotation.set(0, 0, 0); dm.position.set(x, WH - 0.06, z); dm.updateMatrix(); bars.setMatrixAt(bi++, dm.matrix); }
    add(bars);

    // Rack rows. Each segment is one cover block with a blinking LED face on both sides.
    const rt = rackTextures(), sideMat = new THREE.MeshStandardMaterial({ color: 0x0a0e10, roughness: 0.5, metalness: 0.7 });
    const rows = [[15, [[-24, -8], [8, 24]]], [6, [[-12, 12]]], [-4, [[-24, -10], [10, 24]]], [-14, [[-14, -4], [4, 14]]]];
    for (const [z, segs] of rows) for (const [x0, x1] of segs) {
      const len = x1 - x0, cx = (x0 + x1) / 2, h = 2.8;
      const face = new THREE.MeshStandardMaterial({ map: rt.map.clone(), emissiveMap: rt.emi.clone(), emissive: 0xffffff, emissiveIntensity: 1.8, roughness: 0.5, metalness: 0.6 });
      [face.map, face.emissiveMap].forEach(t => { t.needsUpdate = true; t.repeat.set(Math.max(1, Math.round(len / 0.9)), 1); });
      rackMats.push(face); f0Racks.push({ cx, z, len, h });
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, 1.1), [sideMat, sideMat, sideMat, sideMat, face, face]);
      m.position.set(cx, h / 2, z); m.castShadow = m.receiveShadow = true; add(m); blockers.push(m);
      boxes.push({ x: cx, z, hx: len / 2, hz: 0.55 });
      const tray = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.5), pipeMat); tray.position.set(cx, h + 0.55, z); add(tray);
    }
    // Cooling units: extra cover near the dock and the lift.
    [[-18, 21], [18, 21], [-22, -21], [22, -21]].forEach(([x, z]) => {
      const u = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 1.4), sideMat); u.position.set(x, 1.1, z); u.castShadow = u.receiveShadow = true; add(u); blockers.push(u);
      const gm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.5, 2.0), toneMapped: false }); f0Glow.push({ m: gm, c: gm.color.clone() });
      const g = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.04), gm); g.position.set(x, 1.7, z + 0.72); add(g);
      boxes.push({ x, z, hx: 1.2, hz: 0.7 });
    });

    // The three cores: reactor in a cage. Shot to destroy.
    const nodeMat = () => new THREE.MeshStandardMaterial({ color: 0x0a2a18, emissive: 0x2cff7a, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.5 });
    [[-19, 6], [19, 6], [0, -9]].forEach(([x, z]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 2.6, 18), nodeMat());
      m.position.set(x, 1.3, z); add(m);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 1.2), toneMapped: false }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.5; m.add(ring);
      [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]].forEach(([px, pz]) => { const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.8, 0.12), sideMat); post.position.set(x + px, 1.4, z + pz); add(post); });
      const l = new THREE.PointLight(0x2cff7a, 18, 14, 1.6); l.position.set(x, 2.2, z); add(l); f0Lights.push(l);
      const n = { mesh: m, light: l, hp: 100, alive: true, x, z };
      m.userData.node = n; nodes.push(n); blockers.push(m);
      boxes.push({ x, z, hx: 1.3, hz: 1.3 });
    });

    // The lift: cab against the north wall, doors locked until the floor is clear.
    const steel = new THREE.MeshStandardMaterial({ color: 0x28333a, metalness: 0.9, roughness: 0.32 });
    const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; add(m); return m; };
    box(0.2, 3.2, 3.0, -1.4, 1.6, -26, steel); box(0.2, 3.2, 3.0, 1.4, 1.6, -26, steel); box(3.2, 0.2, 3.0, 0, 3.3, -26, steel);
    box(1.3, 3.2, 0.35, -1.95, 1.6, -24.6, steel); box(1.3, 3.2, 0.35, 1.95, 1.6, -24.6, steel);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.25, 0.9), toneMapped: false }));
    glow.position.set(0, 1.5, -27.44); add(glow);
    const cabLight = new THREE.PointLight(0xffe2b0, 9, 8, 1.6); cabLight.position.set(0, 2.6, -25.8); add(cabLight);
    const pL = box(1.3, 3.0, 0.12, -0.65, 1.5, -24.7, steel), pR = box(1.3, 3.0, 0.12, 0.65, 1.5, -24.7, steel);
    const indMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.25), toneMapped: false });
    const ind = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 0.08), indMat); ind.position.set(0, 3.0, -24.45); add(ind);
    const alarm = new THREE.PointLight(0xff2a3a, 8, 10, 1.6); alarm.position.set(0, 2.6, -23.6); add(alarm);
    boxes.push({ x: -1.4, z: -26, hx: 0.1, hz: 1.5 }, { x: 1.4, z: -26, hx: 0.1, hz: 1.5 }, { x: -1.95, z: -24.6, hx: 0.65, hz: 0.2 }, { x: 1.95, z: -24.6, hx: 0.65, hz: 0.2 });
    const doorBox = { x: 0, z: -24.7, hx: 1.3, hz: 0.2 }; boxes.push(doorBox);
    blockers.push(pL, pR);
    lift = { open: false, k: 0, target: 0, base: 0.65, travel: 1.35, panels: [pL, pR], indMat, alarm, laneMat, doorBox, riding: false, inCab: p => Math.abs(p.x) < 1.1 && p.z < -25.4 };

    // Lights: cool fill, two shadow-casting ceiling spots.
    const hemi0 = new THREE.HemisphereLight(0x1c3a4a, 0x020609, 0.35); add(hemi0); f0Lights.push(hemi0);
    [[-14, 3.2, 10], [14, 3.2, -10], [0, 3.2, 0]].forEach(([x, y, z], i) => { const l = new THREE.PointLight(i % 2 ? 0x38b6ff : 0x7fe8ff, 12, 22, 1.6); l.position.set(x, y, z); add(l); f0Lights.push(l); });
    spots = [[-12, 6.2, 10, -4, 6], [12, 6.2, -8, 10, -6]].map(([x, y, z, tx, tz]) => {
      const sp = new THREE.SpotLight(0xcfe8ff, 300, 40, 0.95, 0.7, 1.6);
      sp.position.set(x, y, z); sp.target.position.set(tx, 0, tz);
      sp.castShadow = true; sp.shadow.bias = -0.0005; sp.shadow.camera.near = 1.5; sp.shadow.camera.far = 36;
      add(sp); add(sp.target); f0Lights.push(sp); return sp;
    });
  }

  // ===================== FLOOR 1: THE MARBLE MAZE =====================
  // A small white-marble maze with gold trim, rebuilt every visit. Four rooms hold one note each; the four
  // digits (new each time) are the code for the keypad at the lift. Agents patrol the corridors.
  let nav = null, f1 = null, plight = null, arrivalLift = null;
  const interactables = [];
  function vnoise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const hh = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return hh(xi, yi) * (1 - u) * (1 - v) + hh(xi + 1, yi) * u * (1 - v) + hh(xi, yi + 1) * (1 - u) * v + hh(xi + 1, yi + 1) * u * v;
  }
  function fbm(x, y) { let sum = 0, a = 0.5; for (let i = 0; i < 5; i++) { sum += a * vnoise(x, y); x *= 2; y *= 2; a *= 0.5; } return sum; }
  function marbleCanvas(seed, N = 384, alpha = 1) {
    const c = document.createElement("canvas"); c.width = c.height = N;
    const x2 = c.getContext("2d"), img = x2.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const w = fbm(x * 0.011 + seed, y * 0.011 + seed * 1.7);
      const vein = Math.pow(1 - Math.abs(Math.sin((x / N * 4 + w * 5) * Math.PI)), 16);
      const fine = Math.pow(1 - Math.abs(Math.sin((y / N * 8 + fbm(x * 0.03, y * 0.03) * 6) * Math.PI)), 34);
      const gold = Math.pow(1 - Math.abs(Math.sin((x / N * 3 - y / N * 2 + w * 3) * Math.PI)), 60);
      const base = 226 + w * 22, i = (y * N + x) * 4;
      img.data[i] = base - vein * 80 - fine * 30 + gold * 20;
      img.data[i + 1] = base - vein * 78 - fine * 30 + gold * 6;
      img.data[i + 2] = base - vein * 70 - fine * 28 - gold * 70;
      img.data[i + 3] = 255 * alpha;
    }
    x2.putImageData(img, 0, 0); return c;
  }
  const canvasTex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  // The Sunshine drive: grey body, a dark plug, a cream label reading SUNSHINE PLANS with a red block. The opening scene and the desk use this one model,
  // so it is the same object. The body is the mesh you get back; the plug and the label ride on it. Lying flat, plug toward +x.
  function makeSunshineDrive() {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.04), new THREE.MeshStandardMaterial({ color: 0x9aa4a0, roughness: 0.35, metalness: 0.6 }));
    const plug = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.026), new THREE.MeshStandardMaterial({ color: 0x6a746f, roughness: 0.7, metalness: 0.8 })); plug.position.set(0.065, 0, 0); body.add(plug);
    const c = document.createElement("canvas"); c.width = 256; c.height = 96; const x = c.getContext("2d");
    x.fillStyle = "#f4f0dc"; x.fillRect(0, 0, 256, 96); x.fillStyle = "#14201a"; x.font = "700 30px ui-monospace, Menlo, monospace"; x.fillText("SUNSHINE", 14, 40); x.fillText("PLANS", 14, 78); x.fillStyle = "#c82030"; x.fillRect(190, 14, 50, 68);
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.026), new THREE.MeshBasicMaterial({ map: canvasTex(c), toneMapped: false })); tag.rotation.x = -Math.PI / 2; tag.position.set(-0.012, 0.0065, 0); body.add(tag);
    return body;
  }

  function buildFloor1() {
    const S = 2.4, N = 19, C = 9, WH = 3.4, add = m => { levelGroup.add(m); return m; };
    const tw = x => (x - C) * S, ri = n => Math.floor(Math.random() * n);
    scene.fog = new THREE.FogExp2(0xd9d2c3, 0.028); scene.background = new THREE.Color(0xd9d2c3);
    scene.environmentIntensity = 0.5; renderer.toneMappingExposure = 0.72;

    // ---- the maze: depth-first carve, a few loops knocked through, four rooms and two foyers cleared ----
    const grid = Array.from({ length: N }, () => Array(N).fill(1));
    const stack = [[1, 1]]; grid[1][1] = 0;
    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const opts = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx > 0 && ny > 0 && nx < N - 1 && ny < N - 1 && grid[ny][nx] === 1; });
      if (!opts.length) { stack.pop(); continue; }
      const [dx, dy] = opts[ri(opts.length)];
      grid[y + dy / 2][x + dx / 2] = 0; grid[y + dy][x + dx] = 0; stack.push([x + dx, y + dy]);
    }
    for (let k = 0; k < 40; k++) {
      const x = 1 + ri(N - 2), y = 1 + ri(N - 2);
      if ((x + y) % 2 === 1 && grid[y][x] === 1 && ((grid[y][x - 1] === 0 && grid[y][x + 1] === 0) || (grid[y - 1][x] === 0 && grid[y + 1][x] === 0))) grid[y][x] = 0;
    }
    const carve = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y][x] = 0; };
    const roomsAt = [[4, 4], [14, 4], [4, 14], [14, 14]];
    roomsAt.forEach(([cx, cy]) => carve(cx - 2, cy - 2, cx + 2, cy + 2));
    carve(C - 1, 1, C + 1, 2); carve(C - 1, N - 3, C + 1, N - 2);   // foyers in front of each lift
    grid[0][C] = 0; grid[N - 1][C] = 0;                              // lift cabs

    // ---- navigation over the grid for the agents ----
    const open = []; for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) if (!grid[y][x]) open.push([x, y]);
    const tileOf = (x, z) => [clamp(Math.round(x / S) + C, 0, N - 1), clamp(Math.round(z / S) + C, 0, N - 1)];
    nav = {
      randomTile() { const [x, y] = open[ri(open.length)]; return { x: tw(x), z: tw(y) }; },
      path(sx, sz, gx, gz) {
        const [a, b] = tileOf(sx, sz), [c, d] = tileOf(gx, gz), key = (x, y) => y * N + x;
        if (a === c && b === d) return [{ x: gx, z: gz }];
        const prev = new Int16Array(N * N).fill(-2), q = [key(a, b)]; prev[key(a, b)] = -1;
        for (let h = 0; h < q.length; h++) {
          const cur = q[h], cx = cur % N, cy = (cur - cx) / N;
          if (cx === c && cy === d) break;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= N || ny >= N || grid[ny][nx] || prev[key(nx, ny)] !== -2) continue;
            prev[key(nx, ny)] = cur; q.push(key(nx, ny));
          }
        }
        const out = []; let cur = key(c, d);
        if (prev[cur] === -2) return out;
        while (cur !== -1 && cur !== key(a, b)) { const x = cur % N; out.push({ x: tw(x), z: tw((cur - x) / N) }); cur = prev[cur]; }
        return out.reverse();
      }
    };

    // ---- visuals: marble walls (three marble variants), gold cap and base ----
    const marbles = [1.3, 7.9, 4.4].map(seed => new THREE.MeshPhysicalMaterial({ map: canvasTex(marbleCanvas(seed)), roughness: 0.2, clearcoat: 0.7, clearcoatRoughness: 0.12 }));
    const walls = [[], [], []];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (grid[y][x]) walls[(x * 7 + y * 13) % 3].push([x, y]);
    const dm = new THREE.Object3D(), wallGeo = new THREE.BoxGeometry(S, WH, S);
    const capGeo = new THREE.BoxGeometry(S + 0.04, 0.12, S + 0.04), baseGeo = new THREE.BoxGeometry(S + 0.05, 0.22, S + 0.05);
    const total = walls.reduce((n, w) => n + w.length, 0);
    const caps = new THREE.InstancedMesh(capGeo, goldMat, total), bases = new THREE.InstancedMesh(baseGeo, goldMat, total);
    let ci = 0;
    walls.forEach((list, v) => {
      const im = new THREE.InstancedMesh(wallGeo, marbles[v], Math.max(1, list.length));
      list.forEach(([x, y], i) => {
        dm.position.set(tw(x), WH / 2, tw(y)); dm.updateMatrix(); im.setMatrixAt(i, dm.matrix);
        dm.position.set(tw(x), WH - 0.06, tw(y)); dm.updateMatrix(); caps.setMatrixAt(ci, dm.matrix);
        dm.position.set(tw(x), 0.11, tw(y)); dm.updateMatrix(); bases.setMatrixAt(ci, dm.matrix); ci++;
      });
      im.count = list.length; im.castShadow = false; add(im); blockers.push(im);
    });
    add(caps); add(bases);
    // collision: merge each row's wall runs into single boxes
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (!grid[y][x]) continue;
      let x2 = x; while (x2 + 1 < N && grid[y][x2 + 1]) x2++;
      boxes.push({ x: (tw(x) + tw(x2)) / 2, z: tw(y), hx: ((x2 - x + 1) * S) / 2, hz: S / 2 }); x = x2;
    }

    // floor: polished marble over a faint planar reflection, gold inlay at every tile edge
    const size = N * S + 6, tileM = 4.8;
    refl = new Reflector(new THREE.PlaneGeometry(size, size), { textureWidth: Math.floor(innerWidth * 0.5), textureHeight: Math.floor(innerHeight * 0.5), color: 0x9a9a98, clipBias: 0.003 });
    refl.rotation.x = -Math.PI / 2; refl.position.y = -0.003; add(refl);
    const fc = marbleCanvas(9.1, 512, 0.9), fx = fc.getContext("2d");
    fx.strokeStyle = "#c9a24a"; fx.lineWidth = 6; fx.strokeRect(3, 3, 506, 506);
    const ec = document.createElement("canvas"); ec.width = ec.height = 512; const ex = ec.getContext("2d");
    ex.fillStyle = "#000"; ex.fillRect(0, 0, 512, 512); ex.strokeStyle = "#8a6a22"; ex.lineWidth = 6; ex.strokeRect(3, 3, 506, 506);
    const ftex = canvasTex(fc), etex = canvasTex(ec);
    [ftex, etex].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(size / tileM, size / tileM); });
    floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: ftex, emissive: 0xffffff, emissiveMap: etex, emissiveIntensity: 0.7, roughness: 0.1, transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2; add(floor);
    // ceiling with warm light panels over every other open tile
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ color: 0xe8e0cf, roughness: 0.85 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = WH; add(ceil);
    const panels = open.filter(([x, y]) => (x + y) % 2 === 0);
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 0.04, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.1, 1.6), toneMapped: false }), panels.length);
    panels.forEach(([x, y], i) => { dm.position.set(tw(x), WH - 0.03, tw(y)); dm.updateMatrix(); pm.setMatrixAt(i, dm.matrix); }); add(pm);
    add(new THREE.HemisphereLight(0xfff1da, 0xb59a6a, 0.85));
    plight = new THREE.PointLight(0xfff0d8, 9, 15, 1.4); plight.position.set(0, 0.25, 0); camera.add(plight);

    // ---- lifts: arrival at the south (opens by itself), exit at the north (needs the code) ----
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3e40, metalness: 0.9, roughness: 0.3 });
    const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); add(m); return m; };
    function makeLift(cz, face) {
      const zd = cz + face * (S / 2 - 0.12);
      box(S, WH, S, 0, WH / 2, cz - face * S, marbles[0]);                                       // back wall
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.25, 0.9), toneMapped: false }));
      glow.position.set(0, 1.4, cz - face * (S / 2 - 0.04)); glow.rotation.y = face > 0 ? 0 : Math.PI; add(glow);
      const cab = new THREE.PointLight(0xffe2b0, 8, 7, 1.6); cab.position.set(0, 2.4, cz); add(cab);
      const pl = box(0.9, 2.6, 0.1, -0.45, 1.3, zd, steel), pr = box(0.9, 2.6, 0.1, 0.45, 1.3, zd, steel);
      box(0.3, 3.0, 0.3, -1.05, 1.5, zd, goldMat); box(0.3, 3.0, 0.3, 1.05, 1.5, zd, goldMat); box(2.4, 0.8, 0.3, 0, 3.0, zd, goldMat);
      const indMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.25), toneMapped: false });
      const ind = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.04), indMat); ind.position.set(0, 3.0, zd + face * 0.17); add(ind);
      const alarm = new THREE.PointLight(0xff2a3a, 5, 8, 1.6); alarm.position.set(0, 2.2, zd + face * 0.8); add(alarm);
      const doorBox = { x: 0, z: zd, hx: 0.9, hz: 0.15 };
      boxes.push(doorBox, { x: -1.05, z: zd, hx: 0.15, hz: 0.2 }, { x: 1.05, z: zd, hx: 0.15, hz: 0.2 }, { x: 0, z: cz - face * S, hx: S / 2, hz: S / 2 });
      blockers.push(pl, pr);
      return { open: false, k: 0, target: 0, base: 0.45, travel: 0.9, panels: [pl, pr], indMat, alarm, laneMat: new THREE.MeshBasicMaterial(), doorBox, riding: false, zd, face,
        inCab: p => Math.abs(p.x) < 0.9 && (face > 0 ? p.z < zd - 0.5 : p.z > zd + 0.5) };
    }
    lift = makeLift(tw(0), 1);
    const arr = makeLift(tw(N - 1), -1); arrivalLift = arr;
    arr.alarm.intensity = 0; arr.indMat.color.setRGB(0.4, 3, 0.8);

    // ---- rooms: gold-capped pillars, a pedestal, one note each ----
    const digits = Array.from({ length: 4 }, () => ri(10)), order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    f1 = { digits, found: [false, false, false, false], t: 0, arrOpened: false };
    const goldRing = new THREE.MeshStandardMaterial({ color: 0xd8b45a, metalness: 1, roughness: 0.2, emissive: 0x4a3508, emissiveIntensity: 0.8 });
    roomsAt.forEach(([rx, ry], r) => {
      const cx = tw(rx), cz = tw(ry), di = order[r];
      [[-3.4, -3.4], [3.4, -3.4], [-3.4, 3.4], [3.4, 3.4]].forEach(([ox, oz]) => {
        box(0.6, WH - 0.12, 0.6, cx + ox, (WH - 0.12) / 2, cz + oz, marbles[1]);
        box(0.8, 0.16, 0.8, cx + ox, 0.12, cz + oz, goldMat); box(0.8, 0.16, 0.8, cx + ox, WH - 0.22, cz + oz, goldMat);
        boxes.push({ x: cx + ox, z: cz + oz, hx: 0.4, hz: 0.4 });
      });
      box(0.9, 0.95, 0.9, cx, 0.475, cz, marbles[2]); box(1.0, 0.07, 1.0, cx, 0.98, cz, goldRing); box(1.0, 0.07, 1.0, cx, 0.06, cz, goldRing);
      boxes.push({ x: cx, z: cz, hx: 0.5, hz: 0.5 });
      // the note
      const pc = document.createElement("canvas"); pc.width = 320; pc.height = 224; const px = pc.getContext("2d");
      px.fillStyle = "#efe6cf"; px.fillRect(0, 0, 320, 224);
      for (let i = 0; i < 700; i++) { px.fillStyle = `rgba(120,90,40,${Math.random() * 0.05})`; px.fillRect(Math.random() * 320, Math.random() * 224, 2, 2); }
      px.strokeStyle = "rgba(120,90,40,.35)"; px.lineWidth = 2; px.strokeRect(10, 10, 300, 204);
      px.fillStyle = "#6b5a3a"; px.font = '18px "IBM Plex Mono", monospace'; px.textAlign = "center"; px.fillText(`DIGIT ${di + 1}`, 160, 44);
      px.fillStyle = "#1b1a17"; px.font = '800 150px "Big Shoulders Display", Impact, sans-serif'; px.fillText(String(digits[di]), 160, 170);
      const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.42), new THREE.MeshBasicMaterial({ map: canvasTex(pc), side: THREE.DoubleSide }));
      paper.rotation.x = -Math.PI / 2 + 0.2; paper.position.set(cx, 1.07, cz); add(paper);
      const glowL = new THREE.PointLight(0xffd27a, 7, 7, 1.6); glowL.position.set(cx, 1.7, cz); add(glowL);
      const it = { x: cx, z: cz, r: 1.9, prompt: "Take the note", active: true, use() {
        it.active = false; paper.visible = false; glowL.intensity = 0; f1.found[di] = true;
        audio.play("paper", { bypass: true, vol: 0.8 }); toast(`Digit ${di + 1} is ${digits[di]}`);
      } };
      interactables.push(it);
    });

    // ---- the keypad kiosk in front of the exit lift ----
    const kx = -1.0, kz = tw(1) + 0.1;
    box(0.55, 1.1, 0.4, kx, 0.55, kz, marbles[2]); box(0.62, 0.08, 0.46, kx, 1.12, kz, goldRing);
    boxes.push({ x: kx, z: kz, hx: 0.3, hz: 0.25 });
    const kc = document.createElement("canvas"); kc.width = 256; kc.height = 128; const kcx = kc.getContext("2d");
    kcx.fillStyle = "#0b0a07"; kcx.fillRect(0, 0, 256, 128); kcx.fillStyle = "#d8b45a"; kcx.font = '800 80px "Big Shoulders Display", Impact, sans-serif'; kcx.textAlign = "center"; kcx.fillText("- - - -", 128, 92);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21), new THREE.MeshBasicMaterial({ map: canvasTex(kc), toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) }));
    screen.position.set(kx, 1.0, kz + 0.215); screen.rotation.x = -0.35; add(screen);
    interactables.push({ x: kx, z: kz + 0.9, r: 1.8, prompt: "Enter the code", active: true, use: openPad });
  }

  // ----- keypad UI -----
  let padOpen = false, padBuf = "";
  const padEl = document.getElementById("pad"), padDisp = document.getElementById("padDisp");
  function renderPad() { padDisp.textContent = [0, 1, 2, 3].map(i => (padBuf[i] ? padBuf[i] : "·")).join("  "); }
  function openPad() {
    if (f1 && f1.solved) return;
    padOpen = true; padBuf = ""; renderPad(); padDisp.classList.remove("bad", "ok"); padEl.classList.add("show");
    document.exitPointerLock(); mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false;
  }
  function closePad(relock) {
    padOpen = false; padEl.classList.remove("show");
    if (relock && !gp.on) canvas.requestPointerLock();
  }
  function padKey(d) {
    if (padBuf.length >= 4 || padDisp.classList.contains("ok")) return;
    padBuf += d; padDisp.classList.remove("bad"); audio.play("key", { bypass: true, vol: 0.6 }); renderPad();
    if (padBuf.length === 4) {
      if (padBuf === f1.digits.join("")) {
        padDisp.classList.add("ok"); audio.play("ding", { bypass: true });
        f1.solved = true; interactables.forEach(i => { if (i.use === openPad) i.active = false; });   // one correct entry only
        setTimeout(() => { closePad(true); openLift(); }, 700);
      } else {
        padDisp.classList.add("bad"); audio.play("buzz", { bypass: true, vol: 0.8 });
        setTimeout(() => { padBuf = ""; padDisp.classList.remove("bad"); renderPad(); }, 650);
      }
    }
  }
  padEl.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) padKey(b.dataset.d); else if (!e.target.closest(".panel")) closePad(true);
  });

  // ===================== FLOOR 2: ARRIVAL HALL, THE AMBUSH, THE SIMULATION =====================
  const LAVA_Y = -8;
  const plats = [], shootables = [];
  let sim = null, f2 = null, dying = false, death = null;
  const cs = { on: false, t: 0, done: false };
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = k => k * k * (3 - 2 * k);

  // Ground under a point. Flat at 0 on floors 0 and 1; floating platforms in the simulation (nothing = fall).
  function groundAt(x, z, y) {
    if (!plats.length) return { y: 0, p: null };
    let by = -Infinity, bp = null;
    for (const p of plats) {
      if (!p.built || p.y > y + 0.35 || p.y <= by) continue;
      if (Math.abs(x - p.x) <= p.w / 2 + 0.15 && Math.abs(z - p.z) <= p.d / 2 + 0.15) { by = p.y; bp = p; }
    }
    return { y: by, p: bp };
  }
  function flash(color, op, ms) {
    if (settings.reduceFlash) { op *= 0.25; ms = Math.max(ms, 240); }   // comfort: dim, slow flashes
    el.zap.style.transition = "none"; el.zap.style.background = color; el.zap.style.opacity = op;
    void el.zap.offsetWidth; el.zap.style.transition = `opacity ${ms}ms`; el.zap.style.opacity = 0;
  }
  // Falling in: the body drops through the surface, slows in the thick liquid and sinks while the view floods green, then the run restarts.
  let flipped = false, hushed = false, noJump = false, noGun = false, glitchV = 0, vhsV = 0, speedMul = 1, lookLock = false, infiniteWorld = false, stepVol = 1, limp = false, noSprint = false, domeOff = 0, groundY = 0;   // limp: an injured walk. noSprint: walking only. domeOff: lifts or drops the camera for a room below the floor plan   // flipped: the world is upside down (camera rolled 180, look and strafe inverted). hushed: no footsteps.
  const rollOff = () => (flipped ? Math.PI : 0);
  let lavaSink = null;
  function lavaDeath() {
    if (dying || !sim) return; dying = true;
    run.hit(); run.death(floorIdx);
    mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false;
    rumble(0.7, 0.4, 600);
    lavaSink = { t: 0, y: camera.position.y, vy: Math.min(P.vy, -3), pitch: P.pitch, splash: false, fade: false, bub: 0, tw: rnd(-1, 1) };
  }
  // Sparks that lift off instead of falling, for things burning in lava.
  function emberAt(pos, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      m.position.copy(pos); m.scale.setScalar(rnd(0.6, 1.6)); scene.add(m);
      fx.push({ m, g: -1.5, v: new THREE.Vector3(rnd(-1, 1), rnd(0.2, 1.6), rnd(-1, 1)).multiplyScalar(speed * rnd(0.3, 1)), life: rnd(0.35, 0.9) });
    }
  }
  function updateLavaSink(dt) {
    const L = lavaSink; L.t += dt;
    L.y += L.vy * dt;
    const under = L.y < LAVA_Y + 0.15;
    if (!L.splash && L.y < LAVA_Y + 0.6) {
      L.splash = true; L.tAt = L.t;
      const p = new THREE.Vector3(P.x, LAVA_Y + 0.2, P.z);
      const hot = new THREE.Color(0.5, 3, 0.9), white = new THREE.Color(2.5, 4, 2.5);
      burst(p, hot, 60, 9); burst(p, white, 16, 12);
      audio.play("lavaSink", { bypass: true }); audio.play("impact", { bypass: true, vol: 0.7 });
      flash("#2aff6a", 0.55, 500);
    }
    if (under) L.vy += (-0.55 - L.vy) * (1 - Math.exp(-5 * dt));   // thick: it grabs you and slows you
    const ts = L.splash ? L.t - L.tAt : 0, k = clamp(ts / 1.5, 0, 1);
    camera.position.set(P.x, L.y, P.z);
    camera.rotation.set(L.pitch + 0.75 * k, P.yaw, 0.18 * L.tw * k + rollOff());
    // The rifle is light: it settles into the lava far slower than you do, so it drifts up out of your view,
    // then glows, flickers and burns away into sparks.
    if (L.splash) {
      const gyW = LAVA_Y + 0.12 - 0.45 * clamp(ts / 1.8, 0, 1), loc = clamp(gyW - L.y, -0.17, 0.04);
      VM.g.position.set(0.1 - 0.04 * k, loc, -0.5 - 0.1 * k);
      VM.g.rotation.set(0.18 * k, 0.35 * k, 0.4 * k);
      // It burns up fast: the metal chars and glows, shakes, and the whole rifle shrinks away in a stream of green sparks and rising embers.
      const dk = clamp((ts - 0.2) / 0.85, 0, 1);
      if (!L.parts) L.parts = VM.g.children.filter(c => c.isMesh && c !== VM.flashM && c !== VM.dotM);
      if (dk > 0) {
        const heat = Math.min(1, dk * 3);
        gunMats.forEach(m => { m.emissive.setRGB(0.25 + 0.75 * (1 - dk), 1.0 - 0.35 * dk, 0.12); m.emissiveIntensity = 0.5 + 4.5 * heat * (0.7 + 0.3 * Math.random()); });
        VM.dotM.material.opacity = 0; VM.beam.visible = VM.spot.visible = false;
        VM.g.scale.setScalar(Math.max(0.02, 1 - dk ** 1.7));
        VM.g.position.x += rnd(-1, 1) * 0.012 * dk; VM.g.position.y += rnd(-1, 1) * 0.012 * dk;
        VM.g.visible = dk < 1;
        if (dk < 1) {
          VM.g.updateMatrixWorld(true);
          const n = Math.ceil(dt * 90);
          for (let i = 0; i < n; i++) {
            const c = L.parts[Math.floor(Math.random() * L.parts.length)], wp = c.getWorldPosition(new THREE.Vector3());
            wp.x += rnd(-0.04, 0.04); wp.y += rnd(-0.04, 0.04); wp.z += rnd(-0.04, 0.04);
            const green = Math.random() < 0.7;
            emberAt(wp, green ? new THREE.Color(0.5, 3.4, 0.9) : new THREE.Color(3.5, 1.6, 0.3), 1 + (Math.random() < 0.3 ? 1 : 0), 2.2 + 3 * dk);
          }
        }
        if (!L.sz) { L.sz = true; audio.play("zap", { bypass: true, vol: 0.45 }); audio.play("lavaSink", { bypass: true, vol: 0.5 }); const wp = VM.g.getWorldPosition(new THREE.Vector3()); emberAt(wp, new THREE.Color(0.8, 4, 1.2), 30, 6); }
      }
    }
    if (under) {
      // Everything goes green and murky as you go under.
      el.zap.style.transition = "none"; el.zap.style.background = "#1fe05a"; el.zap.style.opacity = String(0.08 + 0.5 * clamp((ts - 0.7) / 0.9, 0, 1));
      scene.fog.density = Math.max(scene.fog.density, 0.012) + dt * 0.06;
      L.bub += dt; if (L.bub > 0.12) { L.bub = 0; burst(new THREE.Vector3(P.x + rnd(-0.4, 0.4), L.y + 0.4, P.z + rnd(-0.4, 0.4)), new THREE.Color(0.6, 3, 1), 3, 1.6); }
    }
    if (L.splash && ts > 1.4 && !L.fade) { L.fade = true; el.fade.classList.add("on"); }
    if (L.splash && ts > 2.3) {
      lavaSink = null;
      if (sim) { loadFloor(floorIdx, true); }
      el.zap.style.transition = "none"; el.zap.style.opacity = "0";
      el.fade.classList.remove("on"); dying = false;
    }
  }
  function updatePlatforms(dt) {
    for (const p of plats) {
      if (!p.mover) { p.dx = p.dy = p.dz = 0; continue; }
      const m = p.mover; m.t += dt;
      const off = m.amp * Math.sin(m.w * m.t), nx = m.axis === "x" ? m.c + off : p.x, nz = m.axis === "z" ? m.c + off : p.z;
      p.dx = nx - p.x; p.dz = nz - p.z; p.dy = 0; p.x = nx; p.z = nz; p.group.position.x = nx; p.group.position.z = nz;
    }
  }

  // ---------- the arrival hall: a quiet corridor with a side door ----------
  function buildFloor2() {
    const add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0x070d12, 0.03); scene.background = new THREE.Color(0x04080b);
    scene.environmentIntensity = 0.25; renderer.toneMappingExposure = 1.0;
    const WH = 3.6;
    const wallM = new THREE.MeshStandardMaterial({ color: 0x0c1317, roughness: 0.55, metalness: 0.5 });
    const floorM = new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.16, metalness: 0.85 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x28333a, metalness: 0.9, roughness: 0.32 });
    const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.receiveShadow = true; add(m); blockers.push(m); return m; };
    const col = (x, z, hx, hz) => boxes.push({ x, z, hx, hz });
    box(6.4, 0.1, 34, 0, -0.05, 3, floorM); box(6.4, 0.1, 34, 0, WH + 0.05, 3, wallM);
    box(0.4, WH, 34, -3.2, WH / 2, 3, wallM); col(-3.2, 3, 0.2, 17);
    box(0.4, WH, 26.9, 3.2, WH / 2, -0.55, wallM); col(3.2, -0.55, 0.2, 13.45);
    box(0.4, WH, 4.9, 3.2, WH / 2, 17.55, wallM); col(3.2, 17.55, 0.2, 2.45);
    box(0.4, WH - 2.6, 2.2, 3.2, 2.6 + (WH - 2.6) / 2, 14, wallM);
    box(6.4, WH, 0.4, 0, WH / 2, -14.2, wallM); col(0, -14.2, 3.2, 0.2);
    // the room behind the side door
    box(4.8, 0.1, 3.2, 5.8, -0.05, 14, floorM); box(4.8, 0.1, 3.2, 5.8, WH + 0.05, 14, wallM);
    box(0.4, WH, 3.2, 8.2, WH / 2, 14, wallM); box(4.8, WH, 0.4, 5.8, WH / 2, 12.4, wallM); box(4.8, WH, 0.4, 5.8, WH / 2, 15.6, wallM);
    const sideDoor = box(0.12, 2.6, 2.2, 3.2, 1.3, 14, steel); const sideBox = { x: 3.2, z: 14, hx: 0.2, hz: 1.1 }; boxes.push(sideBox);
    const alcoveLight = new THREE.PointLight(0xff2a3a, 0, 9, 1.6); alcoveLight.position.set(5.2, 2.2, 14); add(alcoveLight);
    // arrival cab at the south end
    box(2.0, WH, 0.4, -2.2, WH / 2, 17.2, wallM); box(2.0, WH, 0.4, 2.2, WH / 2, 17.2, wallM); col(-2.2, 17.2, 1, 0.2); col(2.2, 17.2, 1, 0.2);
    box(0.2, WH, 2.6, -1.3, WH / 2, 18.5, wallM); box(0.2, WH, 2.6, 1.3, WH / 2, 18.5, wallM); col(-1.3, 18.5, 0.1, 1.3); col(1.3, 18.5, 0.1, 1.3);
    box(2.8, WH, 0.2, 0, WH / 2, 19.8, wallM); col(0, 19.8, 1.4, 0.1);
    box(0.3, 3.0, 0.3, -1.05, 1.5, 17.2, steel); box(0.3, 3.0, 0.3, 1.05, 1.5, 17.2, steel); box(2.4, 0.8, 0.3, 0, 3.0, 17.2, steel);
    col(-1.05, 17.2, 0.15, 0.2); col(1.05, 17.2, 0.15, 0.2);
    const pl = box(0.9, 2.6, 0.1, -0.45, 1.3, 17.2, steel), pr = box(0.9, 2.6, 0.1, 0.45, 1.3, 17.2, steel);
    const arrBox = { x: 0, z: 17.2, hx: 0.9, hz: 0.15 }; boxes.push(arrBox);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.25, 0.9), toneMapped: false }));
    glow.position.set(0, 1.4, 19.68); glow.rotation.y = Math.PI; add(glow);
    const cab = new THREE.PointLight(0xffe2b0, 8, 7, 1.6); cab.position.set(0, 2.4, 18.5); add(cab);
    // light strips and wall accents
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.05, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.6, 3.0), toneMapped: false }), 6);
    const dm = new THREE.Object3D(); [14, 8, 2, -4, -10].forEach((z, i) => { dm.position.set(0, WH - 0.03, z); dm.updateMatrix(); bars.setMatrixAt(i, dm.matrix); }); add(bars);
    const acc = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 2.4, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.6, 2.1), toneMapped: false }), 8);
    for (let i = 0; i < 8; i++) { dm.position.set(-2.97, 1.8, 14 - i * 3.6); dm.updateMatrix(); acc.setMatrixAt(i, dm.matrix); } add(acc);
    add(new THREE.HemisphereLight(0x2a4a5a, 0x020609, 0.4));
    [[0, 3, 12], [0, 3, 2], [0, 3, -8]].forEach(([x, y, z]) => { const l = new THREE.PointLight(0xbfe8ff, 9, 14, 1.6); l.position.set(x, y, z); add(l); });
    f2 = { t: 0, arrOpened: false, arr: { panels: [pl, pr], k: 0, target: 0, base: 0.45, travel: 0.9, doorBox: arrBox }, side: { m: sideDoor, box: sideBox, k: 0, light: alcoveLight } };
  }

  // ---------- the ambush cutscene ----------
  const csCam = new THREE.PerspectiveCamera();
  function startCs2() {
    cs.on = true; cs.t = 1.02; cs.done = true; cs.cue = {};   // starts the instant he leaves the ground: no run-up to see
    P.vx = P.vz = 0; mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false;
    cs.px = P.x; cs.pz = P.z; cs.cam0 = camera.position.clone(); cs.yaw0 = P.yaw; cs.q0 = null;
    audio.stopMusic(0.6);
    el.ui.classList.add("cut"); el.cine.style.display = "block"; el.cine.style.opacity = 1;   // no letterbox: nothing slides in to warn you
    el.cineLine.classList.remove("on"); el.cineEnd.classList.remove("on"); $("cineSkip").style.display = "none";
    VM.g.visible = false;
    const a = { x: 5.8, z: 14, y: 0, hp: 1, mode: "engage", vx: 0, vz: 0, aimPitch: 0, kick: 0, flash: 0, flinch: 0, stepIdx: 0, phase: 0, yaw: -Math.PI / 2 };
    buildAgent(a); a.grp.position.set(a.x, 0, a.z); a.grp.rotation.y = a.yaw; levelGroup.add(a.grp); a.lens.material.color.setRGB(3, 0.12, 0.2);
    cs.agent = a;
    const hs = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a0d10, metalness: 0.8, roughness: 0.25 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.17, 0.22), dark);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.08, 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 3.4, 0.8), toneMapped: false })); visor.position.z = 0.12;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.05), dark); strap.position.z = -0.12;
    hs.add(body, visor, strap); hs.visible = false; levelGroup.add(hs); cs.hs = hs;
  }
  function stepCs2(dt) {
    // The tackle runs in slow motion so the hit reads.
    cs.t += dt * (cs.t > 1.3 && cs.t < 1.75 ? 0.35 : 1);
    const t = cs.t, a = cs.agent, p = a.parts, px = cs.px, pz = cs.pz;
    const cue = (n, at, fn) => { if (t >= at && !cs.cue[n]) { cs.cue[n] = true; fn(); } };
    // silence, then the side door is blown open behind you with a sting and he is already in the air: no run to watch.
    cue("door", 1.02, () => { rumble(1, 1, 500); audio.play("jumpscare", { bypass: true, vol: 1 }); audio.play("impact", { bypass: true, vol: 1 }); flash("#ff2a3a", 0.9, 380); });
    f2.side.k = clamp((t - 1.02) / 0.05, 0, 1); f2.side.m.position.y = 1.3 + 2.4 * f2.side.k; f2.side.light.intensity = 14 * f2.side.k;
    // 0.6 s: he sprints out and leaps. 1.35 s: tackle. Then he stands over you.
    const A0 = { x: 5.8, z: 14 }, M = { x: px + 0.3, z: pz - 0.7 }, A1 = { x: px + 0.8, z: pz + 0.1 }, K = { x: px + 0.6, y: 0.32, z: pz + 0.95 };
    a.vx = a.vz = 0; a.y = 0;
    if (t >= 0.6 && t < 1.35) {
      const u = (t - 0.6) / 0.75; a.x = lerp(A0.x, M.x, u); a.z = lerp(A0.z, M.z, u);
      a.yaw = Math.atan2(M.x - A0.x, M.z - A0.z); a.vx = (M.x - A0.x) / 0.75; a.vz = (M.z - A0.z) / 0.75;
      if (t > 1.05) a.y = 0.9 * Math.sin(Math.PI * (t - 1.05) / 0.3);
    } else if (t >= 1.35) {
      const u = ease(clamp((t - 1.35) / 0.6, 0, 1)); a.x = lerp(M.x, A1.x, u); a.z = lerp(M.z, A1.z, u);
      a.yaw = Math.atan2(K.x - a.x, K.z - a.z);
    }
    animateAgent(a, dt);
    const sh = (n, x, y, z) => p[n].rotation.set(x, y, z);
    let crouch = 0;
    if (t < 1.35) { sh("shR", -1.4, 0, -0.25); sh("shL", -1.4, 0, 0.25); p.elR.rotation.x = -0.15; p.elL.rotation.x = -0.15; p.hips.rotation.x = 0.45; }
    else if (t < 2.2) { const k = ease((t - 1.35) / 0.85); sh("shR", lerp(-1.4, 0.05, k), 0, -0.1); sh("shL", lerp(-1.4, 0, k), 0, 0.1); p.elR.rotation.x = -0.15; p.elL.rotation.x = -0.15; p.hips.rotation.x = lerp(0.45, 0.1, k); p.head.rotation.x = 0.5 * k; }
    else if (t < 3.0) { const k = ease((t - 2.2) / 0.8); sh("shR", lerp(0.05, -0.9, k), 0, lerp(-0.1, -0.7, k)); p.elR.rotation.x = lerp(-0.15, -1.6, k); p.hips.rotation.x = 0.1; p.head.rotation.x = 0.5; }   // hand to his jacket
    else if (t < 4.0) { const k = ease((t - 3.0) / 0.7); sh("shR", lerp(-0.9, -1.15, k), 0, lerp(-0.7, -0.25, k)); sh("shL", lerp(0, -1.15, k), 0, lerp(0.1, 0.25, k)); p.elR.rotation.x = lerp(-1.6, -0.8, k); p.elL.rotation.x = lerp(-0.15, -0.8, k); p.hips.rotation.x = 0.15; p.head.rotation.x = 0.5; }   // both hands hold the headset up
    else { const k = ease(clamp((t - 4.0) / 0.9, 0, 1)); crouch = k; sh("shR", -1.15 - 0.2 * k, 0, -0.25); sh("shL", -1.15 - 0.2 * k, 0, 0.25); p.elR.rotation.x = -0.8; p.elL.rotation.x = -0.8; p.hips.rotation.x = 0.15 + 0.55 * k; p.head.rotation.x = 0.5; }   // he crouches and lowers it onto your face
    if (crouch) { p.hips.position.y = 0.95 - 0.38 * crouch; p.thL.rotation.x = -1.0 * crouch; p.thR.rotation.x = -1.0 * crouch; p.knL.rotation.x = 1.6 * crouch; p.knR.rotation.x = 1.6 * crouch; }
    a.grp.position.set(a.x, a.y, a.z); a.grp.rotation.y = a.yaw;
    // camera: you turn to the door, get hit, then lie looking up at him
    camera.fov = 75; VM.g.visible = false;
    if (t < 1.35) {
      // your head is yanked round toward the noise, overshoots, and the lens punches wide
      const tr = t - 1.02, tn = clamp(tr / 0.22, 0, 1), snap = 1 - Math.pow(1 - tn, 3) + 0.1 * Math.sin(tn * Math.PI), sk = 0.06 * (1 - clamp(tr / 0.6, 0, 1));
      camera.position.set(cs.cam0.x + (Math.random() - 0.5) * sk, cs.cam0.y + (Math.random() - 0.5) * sk, cs.cam0.z + (Math.random() - 0.5) * sk);
      camera.rotation.set(0.05 * Math.sin(tn * Math.PI), cs.yaw0 - 1.75 * snap, 0);
      camera.fov = 75 + 20 * Math.sin(clamp(tr / 0.45, 0, 1) * Math.PI);
    } else {
      cue("hit", 1.35, () => { audio.play("impact", { bypass: true }); audio.play("hurt", { bypass: true, vol: 0.8 }); flash("#d1202f", 0.75, 700); cs.q0 = camera.quaternion.clone(); });
      const k = clamp((t - 1.35) / 0.6, 0, 1), e = 1 - Math.pow(1 - k, 3), sk = (1 - k) * 0.07;
      csCam.position.set(lerp(cs.cam0.x, K.x, e) + (Math.random() - 0.5) * sk, lerp(cs.cam0.y, K.y, e) + (Math.random() - 0.5) * sk, lerp(cs.cam0.z, K.z, e));
      const aim = ease(clamp((t - 2.0) / 1.0, 0, 1));
      csCam.lookAt(a.x, lerp(1.7, 1.3, aim), a.z); csCam.rotateZ(-1.0 * e + Math.sin(t * 1.3) * 0.04 * e);
      camera.position.copy(csCam.position);
      if (cs.q0) camera.quaternion.slerpQuaternions(cs.q0, csCam.quaternion, e);
      camera.fov = lerp(95, 62, e);
    }
    camera.updateProjectionMatrix();
    // the headset: out of his jacket, held up, lowered onto the camera
    if (t >= 2.7) {
      cs.hs.visible = true;
      cue("hs", 3.9, () => audio.play("headset", { bypass: true }));
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      const jacket = new THREE.Vector3(a.x + fx * 0.15, 1.2, a.z + fz * 0.15), held = new THREE.Vector3(a.x + fx * 0.5, 1.3 + 0.04 * Math.sin(t * 3), a.z + fz * 0.5);
      const dest = camera.position.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 0.3);
      if (t < 3.4) cs.hs.position.copy(jacket).lerp(held, ease((t - 2.7) / 0.7)); else cs.hs.position.copy(held).lerp(dest, ease(clamp((t - 4.2) / 0.9, 0, 1)));
      cs.hs.lookAt(camera.position);
      cs.hs.scale.setScalar(lerp(1.7, 3.4, ease(clamp((t - 4.9) / 0.6, 0, 1))));
    }
    // the visor lights up, then the world flashes white and the simulation loads
    if (t >= 5.5) cue("visor", 5.5, () => { el.zap.style.transition = "opacity .15s"; el.zap.style.background = "#3dff7a"; el.zap.style.opacity = 0.9; });
    if (t >= 5.9) cue("white", 5.9, () => { el.zap.style.transition = "opacity .5s"; el.zap.style.background = "#fff"; el.zap.style.opacity = 1; });
    if (t >= 6.5) {
      cs.on = false; VM.g.visible = true;
      // hand the HUD back: the ambush hid it and put the letterbox up
      el.ui.classList.remove("cut"); el.cine.classList.remove("on"); el.cine.style.opacity = 0; el.cine.style.display = "none";
      loadFloor(3);
    }
  }

  // ---------- the simulation: a neon parkour course over a pit of electric lava ----------
  const LAVA_FRAG = `
    varying vec2 vUv; uniform float uTime, uCorr;
    float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    float nn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * nn(p); p *= 2.; a *= .5; } return s; }
    void main(){
      vec2 p = vUv * 40.; float t = uTime;
      float w = fbm(p * .5 + vec2(t * .15, -t * .1)); float a = fbm(p + w * 3. + t * .2);
      float arcs = pow(1. - abs(sin((a * 9. + w * 4.) + t * 1.4)), 10.);
      float veins = pow(1. - abs(sin(a * 14. - t * .8)), 18.);
      vec3 base = mix(vec3(.0, .1, .03), vec3(.04, .65, .2), a);
      vec3 col = base + arcs * vec3(.3, 1.0, .45) * 1.4 + veins * vec3(.6, 1.1, .7) * .9;
      if (uCorr > 0.0) { float n = hh(floor(vUv * 160.) + floor(t * 14.)); vec3 st = vec3(n) * vec3(.55, .9, .6); st.r += step(.985, hh(vec2(floor(vUv.y * 60.), floor(t * 9.)))) * .9; col = mix(col, st, uCorr * .8); }
      gl_FragColor = vec4(col * 0.9, 1.);
    }`;
  function gridCanvas(lineA, size = 128) {
    const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d");
    x.fillStyle = "#020a05"; x.fillRect(0, 0, size, size);
    x.strokeStyle = `rgba(40,255,110,${lineA})`; x.lineWidth = 2; x.strokeRect(1, 1, size - 2, size - 2);
    x.strokeStyle = `rgba(40,255,110,${lineA * 0.35})`; x.lineWidth = 1; x.beginPath(); x.moveTo(size / 2, 0); x.lineTo(size / 2, size); x.moveTo(0, size / 2); x.lineTo(size, size / 2); x.stroke();
    return c;
  }
  function makeTarget(fn) {
    const grp = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.3, 0.15), toneMapped: false }));
    const ringM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 0.5), toneMapped: false });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 8, 48), ringM), r2 = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 8, 48), ringM);
    r2.rotation.y = Math.PI / 2;
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.25, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
    grp.add(core, r1, r2, hit); levelGroup.add(grp);
    const tg = { fn, group: grp, hit, r1, r2, alive: true };
    hit.userData.shootable = pt => explodeTarget(tg, pt); shootables.push(hit);
    return tg;
  }
  function explodeTarget(tg) {
    if (!tg.alive || !sim) return; tg.alive = false; rumble(0.7, 0.6, 280);
    const pos = tg.group.position.clone();
    burst(pos, 0xff9a3a, 46, 10); burst(pos, 0xffffff, 22, 14); burst(pos, 0x2aff6a, 16, 8);
    audio.play("targetBoom", { pos, vol: 1.0 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.2, 0.6), transparent: true, toneMapped: false }));
    ring.position.copy(pos); ring.lookAt(camera.position); levelGroup.add(ring); sim.shocks.push({ m: ring, t: 0 });
    flash("#ff9a3a", 0.22, 350);
    levelGroup.remove(tg.group); shootables.splice(shootables.indexOf(tg.hit), 1);
    sim.count++;
    if (sim.count >= 3) openLift(); else toast(`Targets ${sim.count} of 3`);
  }
  // The simulation, two versions. v = 1 is the clean one; v = 2 is the same rules with the walls beginning to come apart:
  // the platforms are mirrored and faster, and the walls are full of corrupted holes that show the void behind the grid.
  const WALL_VERT = "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
  const WALL_FRAG = `
    precision highp float; varying vec3 vP; uniform float uTime, uHoles, uC;
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
    float fb(vec2 p){ return vn(p)*.55 + vn(p*2.1+7.3)*.3 + vn(p*4.3+1.9)*.15; }
    void main(){
      vec3 a = abs(vP); vec2 q;
      if (a.y > 16.0) q = vP.xz + 40.0; else if (a.x > a.z) q = vec2(vP.z + sign(vP.x) * 70.0, vP.y); else q = vec2(vP.x + sign(vP.z) * 33.0, vP.y);
      float tk = floor(uTime * 7.0);
      vec2 bq = floor(q * 1.6) / 1.6;                                   // blocky: holes have stair-stepped, pixelated edges
      float m = fb(bq * 0.16 + vec2(3.1, 1.7) + h21(vec2(tk, 1.0)) * 0.04);
      float thr = 1.0 - uHoles;
      float hole = step(thr, m);
      float edge = step(thr - 0.035, m) - hole;
      vec2 g = abs(fract(q / 2.0) - 0.5);
      float line = 1.0 - smoothstep(0.0, 0.03, min(g.x, g.y));
      vec3 wall = vec3(0.006, 0.04, 0.016) + vec3(0.1, 0.62, 0.24) * line * 0.5;
      // Behind the hole: nothing, with scanline static and the odd streak.
      float row = floor(q.y * 3.0 + tk * 2.0), sc = h21(vec2(row, tk));
      vec3 voidC = vec3(0.0, 0.004, 0.003) + vec3(0.05, 0.5, 0.2) * step(0.99, h21(floor(q * 6.0) + tk)) * 0.7 + vec3(0.5, 0.05, 0.1) * step(0.994, sc) * 0.5;
      vec3 rim = mix(vec3(1.0, 0.05, 0.12), vec3(0.1, 0.7, 0.8), step(0.8, h21(bq + tk))) * 0.55;
      vec3 col = wall;
      if (hole > 0.5) col = voidC;
      if (edge > 0.5) col = rim;
      gl_FragColor = vec4(col, 1.0);
    }`;
  const SIM_C = [0, 0, 0.3, 0.6, 0.9];   // corruption by simulation number (1 = clean)
  function buildFloor3(v = 1) {
    const C = SIM_C[v], M = 1;
    const add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0x020a05, 0.012); scene.background = new THREE.Color(0x010402);
    scene.environmentIntensity = 0.08; renderer.toneMappingExposure = 1.05;
    // pit walls (a grid room), lava, sparks
    const wallT = new THREE.CanvasTexture(gridCanvas(0.9, 256)); wallT.wrapS = wallT.wrapT = THREE.RepeatWrapping; wallT.repeat.set(8, 5); wallT.colorSpace = THREE.SRGBColorSpace;
    let holeMat = null;
    if (C > 0) holeMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uHoles: { value: 0.1 + 0.5 * C }, uC: { value: C } }, vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, side: THREE.BackSide, toneMapped: false, fog: false });
    add(new THREE.Mesh(new THREE.BoxGeometry(62, 34, 62), holeMat || new THREE.MeshBasicMaterial({ map: wallT, side: THREE.BackSide, color: new THREE.Color(0.2, 0.7, 0.3), toneMapped: false, fog: false }))).position.y = 7;
    const lavaMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uCorr: { value: 0 } }, vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: LAVA_FRAG, toneMapped: false });
    const lava = new THREE.Mesh(new THREE.PlaneGeometry(62, 62), lavaMat); lava.rotation.x = -Math.PI / 2; lava.position.y = LAVA_Y; add(lava);
    const sp = new Float32Array(160 * 3); for (let i = 0; i < 160; i++) { sp[i * 3] = rnd(-28, 28); sp[i * 3 + 1] = rnd(LAVA_Y, 0); sp[i * 3 + 2] = rnd(-28, 28); }
    const sparkGeo = new THREE.BufferGeometry(); sparkGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    add(new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: new THREE.Color(0.5, 2.4, 0.8), size: 0.14, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    add(new THREE.HemisphereLight(0x2a8a4a, 0x020a04, 0.4));
    plight = new THREE.PointLight(0x9fffb0, 5, 10, 1.4); plight.position.set(0, 0.25, 0); camera.add(plight);

    // platforms
    const cyan = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.2, 0.7), toneMapped: false });
    const orange = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.0, 0.2), toneMapped: false });
    const side = new THREE.MeshStandardMaterial({ color: 0x050d14, metalness: 0.8, roughness: 0.3 });
    const SPEC0 = [
      { x: 0, z: 22, w: 8, d: 8, y: 0, cp: 1, name: "start" },
      { x: 0, z: 15.5, w: 3, d: 3, y: 0 }, { x: -4.5, z: 11, w: 3, d: 3, y: 0.7 }, { x: -9, z: 6.5, w: 3, d: 3, y: 1.4 },
      { x: -9, z: 0, w: 6, d: 6, y: 1.4, cp: 1, name: "west" },
      { x: -3, z: 0, w: 3, d: 3, y: 1.4, mover: { axis: "x", c: 0, amp: 3, w: 0.667, t: 0 } },
      { x: 9, z: 0, w: 5, d: 5, y: 1.4, cp: 1, name: "east" },
      { x: 9, z: -6.2, w: 2.2, d: 2.2, y: 2.2 }, { x: 5, z: -11, w: 2.2, d: 2.2, y: 3.0 }, { x: 0.5, z: -14, w: 2.2, d: 2.2, y: 3.8 },
      { x: -4, z: -17, w: 3, d: 3, y: 4.6, mover: { axis: "z", c: -17, amp: 1.5, w: 1.05, t: 0 } },
      { x: -9, z: -21, w: 3, d: 3, y: 5.4 },
      { x: -2, z: -24, w: 8, d: 5, y: 5.4, cp: 1, name: "far" }
    ];
    const SPEC = SPEC0.map(s => ({ ...s, mover: s.mover ? { ...s.mover, t: 0 } : undefined }));
    SPEC.forEach((s, i) => {
      const grp = new THREE.Group(), edge = s.mover ? orange : cyan;
      const tex = new THREE.CanvasTexture(gridCanvas(0.6)), emi = new THREE.CanvasTexture(gridCanvas(0.9));
      [tex, emi].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(s.w / 2, s.d / 2); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; });
      const top = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: emi, emissive: 0xffffff, emissiveIntensity: 0.55, metalness: 0.7, roughness: 0.3 });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(s.w, 0.5, s.d), [side, side, top, side, side, side]); slab.position.y = -0.25; grp.add(slab);
      [[s.w + 0.12, 0.12, 0, s.d / 2], [s.w + 0.12, 0.12, 0, -s.d / 2], [0.12, s.d, s.w / 2, 0], [0.12, s.d, -s.w / 2, 0]].forEach(([w, d, ox, oz]) => {
        const e = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), edge); e.position.set(ox, 0.03, oz); grp.add(e);
      });
      grp.position.set(s.x, s.y, s.z); add(grp);
      const pl = { ...s, group: grp, dx: 0, dy: 0, dz: 0, built: i === 0, delay: i * 0.1 };
      if (i === 0) grp.scale.y = 1; else { grp.scale.y = 0.001; }
      plats.push(pl);
    });

    // the three targets
    const defs = [
      t => new THREE.Vector3(M * 8 * Math.sin(0.62 * t + 0.5), 2.6, 8),
      t => new THREE.Vector3(M * 6.5 * Math.cos(0.85 * t), 5.4 + 0.8 * Math.sin(2 * t), -8 + 6.5 * Math.sin(0.85 * t)),
      t => new THREE.Vector3(M * (-6 + 3.5 * Math.sin(0.7 * t)), 8.6 + 2 * Math.sin(1.3 * t), -17.5 + 2 * Math.cos(0.7 * t))
    ];
    const targets = defs.map(fn => makeTarget(fn));

    // the far door: red energy barrier until all three targets are down
    const frame = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.3, 0.3), toneMapped: false });
    [[-1.75, 1.8, 0.3, 3.6], [1.75, 1.8, 0.3, 3.6]].forEach(([ox, oy, w, h]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.3), frame); m.position.set(-2 * M + ox, 5.4 + oy, -26.7); add(m); });
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.3, 0.3), frame); lintel.position.set(-2 * M, 5.4 + 3.6, -26.7); add(lintel);
    const barrier = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.25), transparent: true, opacity: 0.55, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }));
    barrier.position.set(-2 * M, 5.4 + 1.75, -26.7); add(barrier);
    const alarm = new THREE.PointLight(0xff2a3a, 8, 12, 1.6); alarm.position.set(-2 * M, 7.5, -25.4); add(alarm);
    const doorBox = { x: -2 * M, z: -26.7, hx: 1.6, hz: 0.2 }; boxes.push(doorBox);
    lift = { open: false, k: 0, target: 0, base: 0, travel: 0, panels: [{ position: { x: 0 } }, { position: { x: 0 } }], indMat: { color: { setRGB() {} } }, alarm, laneMat: { color: { setRGB() {} } }, doorBox, riding: false,
      msg: "The door is open. Go.", inCab: p => Math.abs(p.x + 2 * M) < 1.3 && p.z < -26.0 && p.y > 5.2,
      onOpen() { barrier.visible = false; frame.color.setRGB(0.5, 2.6, 0.8); } };
    sim = { t: 0, cp: plats[0], count: 0, targets, lavaMat, sparkGeo, barrier, holeMat, doorX: -2 * M, C, gl: { next: 1.5, left: 0 }, shocks: [], flashes: [] };
    lavaMat.uniforms.uCorr.value = C > 0.5 ? (C - 0.5) * 1.6 : 0;
  }
  // A corrupted simulation misbehaves: platforms blink, the picture tears in bursts, glitch noises fire.
  // c is the corruption (0.3 / 0.6 / 0.9). Platforms keep their collision; only the picture lies.
  function simGlitch(dt) {
    const c = sim.C, G = sim.gl;
    G.next -= dt; G.left -= dt;
    if (G.next <= 0) {
      G.next = rnd(1.2, 4.2) / (0.4 + c * 1.6); G.left = rnd(0.12, 0.3) * (0.6 + c);
      audio.play("glitch", { bypass: true, vol: 0.25 + 0.3 * c }); rumble(0.3 * c, 0.6, 140);
      for (const p of plats) if (Math.random() < 0.12 + 0.3 * c) p.blink = rnd(0.08, 0.3);
    }
    glitchV = Math.max(glitchV * Math.exp(-6 * dt), G.left > 0 ? 0.35 + 0.65 * c : 0.1 * c);
    for (const p of plats) {
      if (p.blink > 0) { p.blink -= dt; p.group.visible = Math.random() > 0.5; if (p.blink <= 0) { p.group.visible = true; p.group.rotation.z = 0; } else p.group.rotation.z = rnd(-1, 1) * 0.05 * c; }
    }
    if (sim.holeMat) sim.holeMat.uniforms.uHoles.value = 0.1 + 0.5 * c + 0.03 * Math.sin(sim.t * 1.3) + (G.left > 0 ? 0.06 : 0);
  }
  function tickSim(dt) {
    sim.t += dt;
    sim.lavaMat.uniforms.uTime.value = (performance.now() / 1000) % 1000;
    if (sim.C > 0) simGlitch(dt);
    if (sim.holeMat) sim.holeMat.uniforms.uTime.value = (performance.now() / 1000) % 1000;
    for (const p of plats) {
      if (p.built || sim.t < p.delay) continue;
      const s = clamp((sim.t - p.delay) / 0.4, 0, 1), e = 1 - Math.pow(1 - s, 3);
      p.group.scale.y = Math.max(0.001, e); p.group.position.y = p.y - (1 - e) * 3; if (s >= 0.9) { p.built = true; p.group.scale.y = 1; p.group.position.y = p.y; }
    }
    for (const tg of sim.targets) if (tg.alive) { tg.group.position.copy(tg.fn(t)); tg.r1.rotation.z += dt * 1.6; tg.r2.rotation.x += dt * 1.1; }
    const pos = sim.sparkGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) { let y = pos.getY(i) + dt * 1.8; if (y > 2) y = LAVA_Y; pos.setY(i, y); } pos.needsUpdate = true;
    for (let i = sim.shocks.length - 1; i >= 0; i--) { const s = sim.shocks[i]; s.t += dt; s.m.scale.setScalar(1 + s.t * 14); s.m.material.opacity = Math.max(0, 1 - s.t * 2.2); if (s.t > 0.5) { levelGroup.remove(s.m); sim.shocks.splice(i, 1); } }
    if (sim.barrier.visible) sim.barrier.material.opacity = 0.45 + 0.15 * Math.sin(sim.t * 7);
    // Reminder when you reach the sealed door without having cleared the targets.
    sim.nudgeT = (sim.nudgeT || 0) - dt;
    if (sim.barrier.visible && sim.nudgeT <= 0 && Math.abs(P.x - sim.doorX) < 4 && P.z < -21 && P.y > 4) {
      sim.nudgeT = 4; const left = 3 - sim.count;
      audio.play("buzz", { bypass: true, vol: 0.5 });
      notice(`Door sealed. Shoot the ${left === 3 ? "3 targets" : left === 1 ? "last target" : left + " targets"} to open it.`);
    }
  }

  // ----- floors: build, tear down, swap -----
  let floorIdx = 0;

  // ===================== THE HALLS =====================
  // A narrow, old, realistic hallway that you walk down, through the door at the end, and arrive back at the start of.
  // Each pass (20 to 30 of them, hidden count) corrupts it more: the wallpaper peels, the wood pixelates, simulation
  // lines show through, holes open. No rifle, no footsteps, no music: only static. On the last pass the door is different.
  const HW = 1.15, HH = 2.7, HALL_Z0 = 15.5;
  const HALL_VERT = "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }";
  const HALL_FRAG = `
    precision highp float; varying vec3 vW; uniform float uC, uTime, uFlick, uFinal; uniform vec4 uBulb;
    const float HW = 1.15, HH = 2.7;
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
    float fb(vec2 p){ return vn(p)*.5 + vn(p*2.1+7.3)*.3 + vn(p*4.3+1.9)*.2; }
    vec3 gridCol(vec2 q){ vec2 g = abs(fract(q / .5) - .5); float line = 1. - smoothstep(0., .045, min(g.x, g.y)); return vec3(.006, .04, .016) + vec3(.12, 1.0, .38) * line * .55; }
    vec3 paper(vec2 q){
      float stripe = smoothstep(.42, .58, abs(fract(q.x / .22) - .5) * 2.);
      vec2 m = fract(q / vec2(.22, .3)) - .5; float dia = 1. - smoothstep(0., .05, abs(abs(m.x) + abs(m.y) * .75 - .26));
      vec3 b = mix(vec3(.40, .38, .18), vec3(.33, .31, .15), stripe);
      b = mix(b, vec3(.30, .17, .10), dia * .5);
      b *= .62 + .7 * fb(q * vec2(.8, .5) + 3.7);                                  // stains
      b *= 1. - .55 * smoothstep(1.7, 2.7, q.y) * fb(q * 2. + 1.);               // water damage near the ceiling
      b *= .75 + .25 * smoothstep(0., .6, q.y);
      return b;
    }
    vec3 wood(vec2 q){
      float rowH = .17, row = floor(q.y / rowH), f = fract(q.y / rowH);
      float grain = fb(vec2(q.x * 1.6 + h21(vec2(row, 3.)) * 40., q.y * 26.));
      vec3 w = mix(vec3(.16, .09, .045), vec3(.36, .22, .11), grain);
      w *= .6 + .5 * h21(vec2(row, 7.));
      w *= smoothstep(.0, .06, f) * smoothstep(1., .94, f) * .75 + .25;           // seams between boards
      return w;
    }
    void main(){
      vec3 p = vW; float kind = 0.; vec2 q;
      if (p.y < .03) { kind = 1.; q = vec2(p.x, p.z); }
      else if (p.y > HH - .03) { kind = 2.; q = vec2(p.x, p.z); }
      else if (abs(p.x) > HW - .03) { q = vec2(p.z + (p.x > 0. ? 60. : 0.), p.y); }
      else { q = vec2(p.x + 120., p.y); }
      float C = uC, tk = floor(uTime * 10.);
      // the picture breaks into blocks in patches as it corrupts
      float pix = mix(.0, .11, smoothstep(.3, 1., C));
      if (pix > .001 && fb(q * .45 + 9.) > .66 - .3 * C) q = floor(q / pix) * pix;
      vec3 real;
      float peelEdge = 0.;
      if (kind == 1.) {
        vec2 fq = vec2(p.z, p.x);
        real = wood(fq) * .8;
        float run = 1. - smoothstep(.5, .54, abs(p.x));                                 // a worn runner
        vec3 car = vec3(.22, .05, .06) * (.7 + .5 * fb(q * 7.)) + vec3(.35, .25, .1) * step(.9, abs(sin(p.z * 9.))) * .25;
        real = mix(real, car, run * .9);
      } else if (kind == 2.) {
        real = vec3(.58, .53, .42) * (.55 + .7 * fb(q * 1.3)) * (1. - .8 * step(.97, fb(q * 3.)));
      } else {
        float pm = fb(q * vec2(.9, .7) + vec2(11.3, 2.1)) + .09 * smoothstep(1.3, 2.7, q.y);
        float thr = .76 - .3 * C;
        float peeled = step(thr, pm);
        vec3 pap = paper(q), wd = wood(q) * mix(.35, 1., smoothstep(thr, thr + .07, pm));
        real = mix(pap, wd, peeled);
        peelEdge = smoothstep(thr - .035, thr, pm) * (1. - peeled);
        real = mix(real, vec3(.72, .66, .5), peelEdge * .9);                            // curled paper edge
        if (q.y < .15) real = vec3(.1, .06, .03) * (.7 + .6 * fb(q * 6.));              // baseboard
        else if (q.y < .18) real *= .5;
        if (q.y > 2.56) real = vec3(.6, .56, .46) * (.6 + .5 * fb(q * 3.));             // crown moulding
      }
      // light: four bare bulbs along the ceiling, falling off with distance
      float lit = .035;
      lit += uBulb.x / (1. + pow(abs(p.z - 11.5) / 3.0, 2.)) + uBulb.y / (1. + pow(abs(p.z - 3.5) / 3.0, 2.)) + uBulb.z / (1. + pow(abs(p.z + 4.5) / 3.0, 2.)) + uBulb.w / (1. + pow(abs(p.z + 12.) / 3.0, 2.));
      lit *= exp(-length(p - cameraPosition) * .045);
      vec3 col = real * lit * 0.95;
      // corruption: the simulation shows through, then comes apart
      float sm = fb(q * .8 + vec2(21., 5.));
      float mS = step(1. - .6 * smoothstep(.22, 1., C), sm) * smoothstep(.2, .45, C);
      col = mix(col, gridCol(q), mS);
      float hm = fb(q * .6 + vec2(40., 13.));
      float thH = 1. - .34 * smoothstep(.55, 1., C);
      float mH = step(thH, hm), eH = step(thH - .03, hm) - mH;
      vec3 voidC = vec3(0., .004, .003) + vec3(.06, .6, .24) * step(.99, h21(floor(q * 7.) + tk)) * .8;
      col = mix(col, voidC, mH);
      col = mix(col, vec3(1., .05, .12) * .6, eH);
      // whole-hall flicker to the raw grid in the late passes
      if (uFlick > .5) { float bl = step(.5, h21(floor(q * 2.5) + tk)); col = mix(col, gridCol(q) * 1.4, bl); }
      // the last pass: the lights pull back to a cold green
      col = mix(col, col * vec3(.6, 1.0, .8), uFinal * .6);
      gl_FragColor = vec4(col, 1.);
    }`;

  function doorLeaf(w, h, d, mat) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); }
  let hallStatic = null;
  function buildHall() {
    const add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0x040302, 0.02); scene.background = new THREE.Color(0x020201);
    scene.environmentIntensity = 0.04; renderer.toneMappingExposure = 1.0;
    const mat = new THREE.ShaderMaterial({ uniforms: { uC: { value: 0 }, uTime: { value: 0 }, uFlick: { value: 0 }, uFinal: { value: 0 }, uBulb: { value: new THREE.Vector4(1, 1, 1, 1) } }, vertexShader: HALL_VERT, fragmentShader: HALL_FRAG, side: THREE.BackSide, fog: false });
    const hall = new THREE.Mesh(new THREE.BoxGeometry(HW * 2, HH, HALL_Z0 * 2 + 1), mat); hall.position.set(0, HH / 2, 0); add(hall);
    // collision: side walls, both ends
    boxes.push({ x: -HW - 1, z: 0, hx: 1, hz: 20 }, { x: HW + 1, z: 0, hx: 1, hz: 20 }, { x: 0, z: -HALL_Z0 - 1.3, hx: 3, hz: 1 }, { x: 0, z: HALL_Z0 + 1.3, hx: 3, hz: 1 });
    // doors along both walls (none of them open), a brass knob each
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x2a170b, roughness: 0.7, metalness: 0.05 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b0f07, roughness: 0.8 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3a, roughness: 0.35, metalness: 0.9 });
    [[-1, 9], [1, 3.5], [-1, -3], [1, -9.5], [-1, -13.4]].forEach(([side, z]) => {
      const x = side * (HW - 0.035);
      const leaf = doorLeaf(0.06, 2.05, 0.86, doorMat); leaf.position.set(x, 1.03, z); add(leaf);
      const fr = doorLeaf(0.08, 2.15, 1.02, frameMat); fr.position.set(x + side * 0.004, 1.08, z); add(fr);
      [[0.37, 0.52], [-0.37, 0.52]].forEach(([dz, dy]) => {
        const pnl = doorLeaf(0.02, 0.55, 0.3, frameMat); pnl.position.set(x - side * 0.035, 1.03 + (dy > 0 ? 0.5 : -0.45), z + dz * 0.0 + (dz > 0 ? 0.17 : -0.17)); add(pnl);
      });
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), brass); knob.position.set(x - side * 0.07, 1.0, z + 0.32); add(knob);
    });
    // the door at the end: where each pass leads
    const endZ = -HALL_Z0 - 0.38;
    const endFrame = doorLeaf(1.14, 2.2, 0.1, frameMat); endFrame.position.set(0, 1.1, endZ + 0.02); add(endFrame);
    const pivot = new THREE.Group(); pivot.position.set(-0.47, 0, endZ + 0.07); add(pivot);
    const leaf = doorLeaf(0.94, 2.05, 0.07, doorMat); leaf.position.set(0.47, 1.03, 0); pivot.add(leaf);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), brass); knob.position.set(0.86, 1.0, 0.07); pivot.add(knob);
    const gap = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 2.05), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.8, 0.7), toneMapped: false, transparent: true, opacity: 0 }));
    gap.position.set(0, 1.03, endZ - 0.02); add(gap);
    // bare bulbs, each with a warm light for the doors and frames
    const bulbZ = [11.5, 3.5, -4.5, -12], lights = [], bulbs = [];
    bulbZ.forEach(z => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1.1), toneMapped: false })); b.position.set(0, HH - 0.28, z); add(b); bulbs.push(b);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.28, 5), frameMat); cord.position.set(0, HH - 0.14, z); add(cord);
      const l = new THREE.PointLight(0xffc27a, 4, 8, 1.6); l.position.set(0, HH - 0.4, z); add(l); lights.push(l);
    });
    const finalL = new THREE.PointLight(0x5dffb0, 0, 6, 1.6); finalL.position.set(0, 1.4, endZ + 0.6); add(finalL);
    add(new THREE.HemisphereLight(0x3a3228, 0x0a0805, 0.15));
    if (hallStatic) hallStatic.stop(0.2);
    hallStatic = audio.loop("staticBed", { vol: 0.03, fade: 2.5 });
    P.stand = null;
    hallS = { t: 0, pass: 0, N: 20 + Math.floor(Math.random() * 11), c: 0, mat, lights, bulbs, bulbZ, pivot, gap, finalL, final: false, flick: 0, nextGl: 4, glLeft: 0, nextFlick: 6, bulbK: [1, 1, 1, 1], going: false };
  }
  let hallS = null;
  function tickHall(dt) {
    const H_ = hallS; H_.t += dt;
    const target = H_.final ? 1 : H_.pass / H_.N; H_.c += (target - H_.c) * (1 - Math.exp(-2 * dt));
    const c = H_.c;
    // bulbs: steady at first, then they stutter and dim
    for (let i = 0; i < 4; i++) {
      let k = 1; const r = Math.random();
      if (c > 0.15 && r < 0.01 + 0.05 * c * c) H_.bulbK[i] = rnd(0, 0.4);
      H_.bulbK[i] += (1 - H_.bulbK[i]) * Math.min(1, dt * (4 + 6 * (1 - c)));
      k = H_.bulbK[i] * (1 - 0.35 * c); H_.mat.uniforms.uBulb.value.setComponent(i, k); H_.lights[i].intensity = 4 * k; H_.bulbs[i].material.color.setScalar(3 * k * 0.6 + 0.2);
    }
    H_.mat.uniforms.uC.value = c; H_.mat.uniforms.uTime.value = (performance.now() / 1000) % 1000; H_.mat.uniforms.uFinal.value = H_.final ? 1 : 0;
    // whole-hall flicker to raw grid and screen glitches, only once it has really gone
    H_.nextFlick -= dt; H_.flick -= dt;
    if (c > 0.6 && H_.nextFlick <= 0) { H_.nextFlick = rnd(2, 6) / (0.3 + c); H_.flick = rnd(0.1, 0.35); }
    H_.mat.uniforms.uFlick.value = H_.flick > 0 ? 1 : 0;
    H_.nextGl -= dt; H_.glLeft -= dt;
    if (!H_.final && H_.nextGl <= 0) { H_.nextGl = rnd(3, 9) / (0.25 + 2.2 * c); H_.glLeft = rnd(0.1, 0.3); audio.play("glitch", { bypass: true, vol: 0.12 + 0.4 * c }); }
    glitchV = Math.max(glitchV * Math.exp(-5 * dt), H_.glLeft > 0 ? 0.25 + 0.6 * c : 0.1 * c * c) * (H_.final ? 0.3 : 1);
    // the only sound: static, louder as it corrupts; nearly gone for the last door
    if (hallStatic) hallStatic.set(H_.final ? 0.012 : 0.035 + 0.6 * Math.pow(c, 1.3), 0.5);
    // the last door stands slightly ajar and glows
    if (H_.final) { H_.pivot.rotation.y += (-0.17 - H_.pivot.rotation.y) * (1 - Math.exp(-1.5 * dt)); H_.gap.material.opacity += (0.9 - H_.gap.material.opacity) * (1 - Math.exp(-2 * dt)); H_.finalL.intensity += (7 - H_.finalL.intensity) * (1 - Math.exp(-2 * dt)); }
    // reaching the end of the hall
    if (!H_.going && P.z < -HALL_Z0 + 0.7 && Math.abs(P.x) < 0.62) {
      H_.going = true;
      if (H_.final) { dying = true; flash("#000", 1, 1200); hallStatic && hallStatic.stop(0.6); setTimeout(() => loadFloor(FLOORS.findIndex(f => f.room), true), 900); return; }
      H_.pass++; flash("#000", 1, 380); glitchV = 1; audio.play("glitch", { bypass: true, vol: 0.5 });
      P.z = 14.2; P.x = clamp(P.x, -0.5, 0.5); P.vz = 0;
      if (H_.pass >= H_.N) H_.final = true;
      setTimeout(() => { H_.going = false; }, 400);
    }
  }

  // ===================== THE ROOM WITH THE HOLE =====================
  // A huge empty room. In the floor, a huge hole of corrupted nothing. Nothing pulls you in. You walk in and slowly sink.
  const ROOM = { cx: 0, cz: -6, R: 11 };
  let roomS = null, voidSink = null, roomDrone = null;
  function buildRoom() {
    const add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0x030303, 0.012); scene.background = new THREE.Color(0x010101);
    scene.environmentIntensity = 0.03; renderer.toneMappingExposure = 1.0;
    // ragged outline of the hole, shared by the floor opening, the shaft and the rim
    const SEG = 96, rad = [];
    for (let i = 0; i < SEG; i++) { const a = i / SEG * Math.PI * 2; rad.push(ROOM.R * (1 + 0.07 * Math.sin(a * 5 + 1) + 0.05 * Math.sin(a * 11 + 2) + (Math.random() - 0.5) * 0.05)); }
    const pt = (i, y, k = 1) => { const a = i / SEG * Math.PI * 2; return new THREE.Vector3(ROOM.cx + Math.cos(a) * rad[i % SEG] * k, y, ROOM.cz + Math.sin(a) * rad[i % SEG] * k); };
    // floor: a slab with the hole cut out (shape y = -z)
    const shape = new THREE.Shape(); const X = 22, Z0 = -26, Z1 = 24;
    shape.moveTo(-X, -Z1); shape.lineTo(X, -Z1); shape.lineTo(X, -Z0); shape.lineTo(-X, -Z0); shape.lineTo(-X, -Z1);
    const hole = new THREE.Path(); for (let i = 0; i < SEG; i++) { const p = pt(i, 0); if (i === 0) hole.moveTo(p.x, -p.z); else hole.lineTo(p.x, -p.z); } shape.holes.push(hole);
    const flo = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uSpread: { value: 3 } }, vertexShader: HALL_VERT, side: THREE.DoubleSide, toneMapped: false, fragmentShader: `
      precision highp float; varying vec3 vW; uniform float uTime, uSpread;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
      float fb(vec2 p){ return vn(p)*.5 + vn(p*2.1+7.3)*.3 + vn(p*4.3+1.9)*.2; }
      void main(){
        vec2 q = vW.xz; float n = fb(q * .8);
        float crack = 1. - smoothstep(0., .03, abs(vn(q * .35) - .5) - .01);
        vec3 c = vec3(.06, .06, .065) * (.5 + n) * (1. - crack * .6);
        vec2 d = q - vec2(${ROOM.cx.toFixed(1)}, ${ROOM.cz.toFixed(1)}); float r = length(d), ang = atan(d.y, d.x);
        // The hole is eating the floor. The damage reaches out in ragged tongues, and is worst at the edge.
        float tongue = fb(vec2(ang * 3.2, uTime * .05)) * 1.6 + fb(vec2(ang * 9., 4.)) * .6;
        float reach = ${ROOM.R.toFixed(1)} * 0.9 + uSpread * tongue;
        float depth = clamp((reach - r) / max(uSpread, 1.), 0., 1.);      // 0 = clean floor, 1 = right at the hole
        // the missing-texture checker: pink and black, in tiles that get bigger and denser nearer the hole
        float cs = 1.4;
        vec2 cq = floor(q * cs); float chk = mod(cq.x + cq.y, 2.);
        float tile = h21(cq + floor(uTime * (.6 + 2. * depth)) * .37);
        // a solid checker band right at the hole; further out it is patchy, and the patches keep re-rolling
        float bad = step(.001, depth) * max(step(.4, depth), step(1. - 1.2 * depth * depth * 2.2, tile));
        vec3 checker = mix(vec3(.0, 0., .0), vec3(1., .0, 1.), chk);
        // some tiles near the edge have already fallen in
        float gone = step(.88, h21(cq * 1.3 + 7.)) * step(.75, depth);
        c = mix(c, checker * .8, bad);
        c = mix(c, vec3(0.), gone);
        // a hot glitch seam where the floor is breaking up
        c += vec3(1., .1, .7) * (smoothstep(.0, .06, depth) * smoothstep(.2, .06, depth)) * .35 * step(.5, h21(floor(q * 6.) + floor(uTime * 8.)));
        gl_FragColor = vec4(c, 1.);
      }` }));
    flo.rotation.x = -Math.PI / 2; flo.position.y = 0; add(flo);
    // shaft: the inside of the hole, falling data
    const pos = [], uv = [], idx = [], DEPTH = 60;
    for (let i = 0; i <= SEG; i++) { const a = pt(i, 0), b = pt(i, -DEPTH); pos.push(a.x, a.y, a.z, b.x, b.y, b.z); uv.push(i / SEG, 0, i / SEG, 1); }
    for (let i = 0; i < SEG; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); sg.setIndex(idx);
    const shaftMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uDepth: { value: 0 } }, side: THREE.DoubleSide, toneMapped: false, vertexShader: HALL_VERT, fragmentShader: `
      precision highp float; varying vec3 vW; uniform float uTime, uDepth;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float a = atan(vW.z - ${ROOM.cz.toFixed(1)}, vW.x - ${ROOM.cx.toFixed(1)}), y = vW.y, tk = floor(uTime * 6.);
        // nothing. A faint pink fleck now and then, so you can tell it has depth.
        float fleck = step(.9965, h21(vec2(floor(a * 40.), floor(y * 1.5 + uTime * 2.)))) * (1. - clamp(-y / 40., 0., 1.));
        vec3 c = vec3(.0008, 0., .001) + vec3(.55, .05, .45) * fleck * .35;
        gl_FragColor = vec4(c, 1.);
      }` });
    add(new THREE.Mesh(sg, shaftMat));
    const rimMat = { uniforms: { uTime: { value: 0 } } };
    // walls and ceiling: dark concrete, the odd line of simulation grid showing through
    const wallMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, side: THREE.BackSide, toneMapped: false, vertexShader: HALL_VERT, fragmentShader: `
      precision highp float; varying vec3 vW; uniform float uTime;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 q = abs(vW.x) > 21.9 ? vec2(vW.z, vW.y) : vec2(vW.x, vW.y); if (vW.y > 15.9) q = vW.xz;
        float n = vn(q * .5) * .5 + vn(q * 2.2) * .5;
        vec3 c = vec3(.035, .035, .04) * (.4 + n);
        vec2 g = abs(fract(q / 2.) - .5); float line = 1. - smoothstep(0., .02, min(g.x, g.y));
        float on = step(.82, vn(q * .15 + floor(uTime * 2.) * .7));
        c += vec3(.05, .6, .22) * line * on * .35;
        float d = length(vW - vec3(${ROOM.cx.toFixed(1)}, 0., ${ROOM.cz.toFixed(1)})); c *= 1. + 1.6 * smoothstep(34., 8., d) * .5;
        gl_FragColor = vec4(c, 1.);
      }` });
    const room = new THREE.Mesh(new THREE.BoxGeometry(44, 16, 50), wallMat); room.position.set(0, 8, -1); add(room);
    boxes.push({ x: -23.2, z: 0, hx: 1, hz: 30 }, { x: 23.2, z: 0, hx: 1, hz: 30 }, { x: 0, z: -27.2, hx: 25, hz: 1 }, { x: 0, z: 25.2, hx: 25, hz: 1 });
    // pixels drifting up out of the hole
    const N = 90, ppos = new Float32Array(N * 3), pv = [];
    for (let i = 0; i < N; i++) { const a = Math.random() * 6.283, r = Math.random() * ROOM.R; ppos[i * 3] = ROOM.cx + Math.cos(a) * r; ppos[i * 3 + 1] = Math.random() * 10; ppos[i * 3 + 2] = ROOM.cz + Math.sin(a) * r; pv.push(0.4 + Math.random() * 1.2); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(ppos, 3));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: new THREE.Color(1.6, 0.1, 1.3), size: 0.1, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); add(pts);
    add(new THREE.HemisphereLight(0x303338, 0x050505, 0.2));
    if (roomDrone) roomDrone.stop(0.2); if (hallStatic) hallStatic.stop(0.2);
    hallStatic = audio.loop("staticBed", { vol: 0.05, fade: 2 }); roomDrone = audio.loop("voidDrone", { vol: 0.0, fade: 0.1 });
    voidSink = null;
    roomS = { t: 0, floorMat: flo.material, shaftMat, rimMat, wallMat, pg, pv, nextGl: 5 };
  }
  function tickRoom(dt) {
    const S = roomS; S.t += dt; const now = (performance.now() / 1000) % 1000;
    S.floorMat.uniforms.uTime.value = S.shaftMat.uniforms.uTime.value = S.wallMat.uniforms.uTime.value = now;
    S.floorMat.uniforms.uSpread.value = 3.5 + Math.min(7, S.t * 0.04) + (voidSink ? voidSink.t * 0.8 : 0);
    const dist = Math.hypot(P.x - ROOM.cx, P.z - ROOM.cz), prox = clamp(1 - (dist - ROOM.R) / 22, 0, 1);
    const pa = S.pg.attributes.position; for (let i = 0; i < S.pv.length; i++) { let y = pa.getY(i) + S.pv[i] * dt; if (y > 11) y = 0; pa.setY(i, y); } pa.needsUpdate = true;
    if (!voidSink) {
      // the hum swells as you near the hole; the static thins
      if (roomDrone) roomDrone.set(0.08 + 0.8 * prox * prox, 0.4);
      if (hallStatic) hallStatic.set(0.07 * (1 - 0.7 * prox), 0.5);
      S.nextGl -= dt; if (S.nextGl <= 0) { S.nextGl = rnd(5, 12) * (1.2 - prox); glitchV = 0.3; audio.play("glitch", { bypass: true, vol: 0.12 + 0.25 * prox }); }
      glitchV = Math.max(glitchV * Math.exp(-5 * dt), 0.03 + 0.12 * prox * prox);
      if (dist < ROOM.R * 0.9) startVoidSink();
    }
  }
  // Walking into it: no pull, just no floor. You settle into the dark and sink, slowly.
  function startVoidSink() {
    dying = true; mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false; P.vx = P.vz = 0;
    voidSink = { t: 0, y0: camera.position.y, pitch: P.pitch, spin: rnd(-1, 1), done: false, black: false };
  }
  function updateVoidSink(dt) {
    const V = voidSink; V.t += dt; const t = V.t;
    // settles in slowly, then falls a little faster as it deepens
    const depth = 0.5 * t + 0.16 * t * t;
    camera.position.set(P.x, V.y0 - depth, P.z);
    camera.rotation.set(V.pitch + 0.06 * Math.sin(t * 0.7) + 0.22 * clamp(t / 6, 0, 1), P.yaw + 0.05 * V.spin * t, 0.1 * V.spin * Math.sin(t * 0.5) + rollOff());
    camera.fov += (88 - camera.fov) * (1 - Math.exp(-0.5 * dt)); camera.updateProjectionMatrix();
    glitchV = Math.min(1, 0.15 + t * 0.09 + (Math.random() < 0.05 ? 0.3 : 0));
    gp.rumT -= dt; if (gp.rumT <= 0) { gp.rumT = 0.2; rumble(0.15 + 0.05 * t, 0.1, 230); }
    if (roomDrone) roomDrone.set(0.9, 0.5);
    if (hallStatic) hallStatic.set(0.1 + 0.55 * clamp(t / 9, 0, 1), 0.4);
    if (!V.black && t > 8.6) { V.black = true; el.fade.classList.add("on"); }
    if (!V.done && t > 11) { V.done = true; loadFloor(FLOORS.findIndex(f => f.backrooms), true); }
  }


  // ===================== THE BACKROOMS =====================
  // You wake on the carpet of an endless yellow maze. Something wrong stands at the far end of the corridor in front of you.
  // The Corruption hunts you: it passes through walls, the static in your ears rises as it nears, and the maze closes in
  // so that you are caught within 30 to 60 seconds of it starting to move.
  const BS = 4, BWH = 3.0;
  const BACK_VERT = `varying vec3 vW; varying vec3 vN;
    void main(){
      #ifdef USE_INSTANCING
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(instanceMatrix) * normal);
      #else
        vec4 w = modelMatrix * vec4(position, 1.0); vN = normal;
      #endif
      vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const BACK_FRAG = `
    precision highp float; varying vec3 vW; varying vec3 vN; uniform float uTime, uDanger, uSeed; uniform vec3 uEnt;
    const float S = 4., WH = 3.;
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
    float fb(vec2 p){ return vn(p)*.5 + vn(p*2.1+7.3)*.3 + vn(p*4.3+1.9)*.2; }
    void main(){
      vec3 p = vW; vec2 q; float kind = 0.;                        // 0 wall, 1 floor, 2 ceiling
      if (abs(vN.y) > .5) { kind = p.y > 1.5 ? 2. : 1.; q = p.xz; }
      else if (abs(vN.x) > .5) q = vec2(p.z, p.y); else q = vec2(p.x, p.y);
      vec3 col;
      if (kind == 0.) {
        float stripe = smoothstep(.45, .55, abs(fract(q.x / .3) - .5) * 2.);
        col = mix(vec3(.95, .82, .30), vec3(.84, .71, .24), stripe);
        col *= .7 + .55 * fb(q * vec2(.9, .45) + 3.);                              // damp stains
        col *= 1. - .4 * smoothstep(2.2, 3., q.y) * fb(q * 2. + 1.);
        if (q.y < .14) col = vec3(.22, .17, .07);                                  // baseboard
        else if (q.y > 2.9) col *= .8;
      } else if (kind == 1.) {
        vec2 c = floor(q * 6.);
        col = vec3(.62, .48, .16) * (.7 + .5 * fb(q * 5.)) * (.9 + .1 * h21(c));
        col *= .75 + .25 * fb(q * .35);                                           // worn and damp in places
      } else {
        vec2 c = fract(q / .6); float seam = 1. - smoothstep(0., .03, min(c.x, c.y) * 1.0) * smoothstep(0., .03, min(1. - c.x, 1. - c.y));
        col = vec3(.72, .68, .56) * (.85 + .2 * fb(q * 2.)) * (1. - seam * .35);
      }
      // fluorescent panels sit at the centre of every cell: soft pools of light on everything, each with its own flicker
      vec2 cell = floor(p.xz / S); vec2 cc = (cell + .5) * S; float dd = length(p.xz - cc);
      float hh = h21(cell + 11.);
      float fl = 1.;
      if (hh > .9) fl = step(.5, fract(uTime * (2. + hh * 7.) + hh * 40.));
      else if (hh > .8) fl = .65 + .35 * sin(uTime * 17. + hh * 50.);
      fl *= 1. - uDanger * .85 * step(.45, h21(cell + floor(uTime * 10.)));
      float lit = .5 + 1.15 * exp(-dd * dd / 6.5) * fl;
      lit *= .85 + .15 * sin(uTime * 100.);
      if (kind == 2.) {
        // the panels themselves
        vec2 pd = abs(p.xz - cc); float on = step(pd.x, .75) * step(pd.y, .32);
        col = mix(col * lit, vec3(2.3, 2.2, 1.75) * fl, on);
      } else col *= lit;
      // haze toward the horizon
      float dist = length(p - cameraPosition);
      col = mix(vec3(.38, .3, .1), col, exp(-dist * .035));
      // the Corruption's reach: walls, floor and ceiling near it turn to missing texture
      float de = length(p.xz - uEnt.xz), rE = 5. + 9. * uDanger;
      float m = smoothstep(rE, rE * .45, de + (fb(q * 1.5 + uTime * .2) - .5) * 4.) * smoothstep(.05, .35, uDanger);
      if (m > .001) {
        vec2 cq = floor(q * 2.5); float chk = mod(cq.x + cq.y, 2.);
        vec3 ck = mix(vec3(0.), vec3(1., 0., 1.), chk) * .85;
        float bad = step(1. - m * 1.2, h21(cq + floor(uTime * 6.) * .3));
        col = mix(col, ck, bad);
        col = mix(col, col * .25, m * .5);
      }
      gl_FragColor = vec4(col, 1.);
    }`;
  const bH = (a, b, k) => { let h = (a * 374761393 + b * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  let backS = null;
  function wallV(i, j) { if (i >= 0 && i <= 1 && j <= 0 && j >= -9) return true; return bH(i + backS.seed, j, 1) < 0.4; }       // a wall on the line x = i*S, for row j
  function wallH(i, j) { if (i === 0 && j <= 0 && j >= -9) return false; if (i === 0 && j === 1) return true; return bH(i + backS.seed, j, 2) < 0.4; }   // a wall on the line z = j*S, for column i

  function makeCorruption() {
    const grp = new THREE.Group(), parts = [];
    const blk = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const pink = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0, 2.0), toneMapped: false });
    const cv = document.createElement("canvas"); cv.width = cv.height = 4; const cx = cv.getContext("2d");
    cx.fillStyle = "#ff00ff"; cx.fillRect(0, 0, 4, 4); cx.fillStyle = "#000"; cx.fillRect(0, 0, 2, 2); cx.fillRect(2, 2, 2, 2);
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
    const chk = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const add = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.userData.home = m.position.clone(); grp.add(m); parts.push(m); return m; };
    add(0.5, 0.95, 0.26, 0, 1.55, 0, blk);          // torso
    add(0.38, 0.3, 0.22, 0, 1.0, 0, blk);           // pelvis
    add(0.14, 1.0, 0.16, -0.12, 0.5, 0, blk); add(0.14, 1.0, 0.16, 0.12, 0.5, 0, blk);     // legs
    add(0.1, 1.5, 0.1, -0.4, 1.35, 0, blk); add(0.1, 1.5, 0.1, 0.4, 1.35, 0, blk);          // arms hang to the knees
    add(0.12, 0.34, 0.12, 0, 2.15, 0, blk);          // neck
    add(0.34, 0.4, 0.3, 0, 2.5, 0, chk);             // head: a face of missing texture
    add(0.1, 0.34, 0.06, 0, 1.55, 0.14, pink); add(0.3, 0.06, 0.04, 0, 1.2, 0.14, pink); add(0.06, 0.5, 0.05, -0.24, 1.7, 0.14, chk);   // wrong pieces on the torso
    for (let i = 0; i < 26; i++) add(0.06 + Math.random() * 0.1, 0.06 + Math.random() * 0.1, 0.06 + Math.random() * 0.1, rnd(-0.9, 0.9), rnd(0.1, 2.9), rnd(-0.5, 0.5), Math.random() < 0.5 ? pink : (Math.random() < 0.5 ? chk : blk));   // debris
    return { grp, parts };
  }

  // The jumpscare face: built in camera space so it fills the screen. It is not a face. A narrow skull of wrong pieces, eyes in the wrong
  // places, and a mouth that is a ring of jaw plates: they peel open sideways and outward like a flower, every edge lined with teeth
  // that point in, out and forward, and a second ring of teeth deep in the throat. A tongue lashes. Hands grab.
  function makeScareFace() {
    const TAU = Math.PI * 2;
    const g = new THREE.Group(); g.visible = false;
    const M = (c, o = {}) => new THREE.MeshBasicMaterial(Object.assign({ color: c, fog: false, toneMapped: false }, o));
    const skin = M(0x2a1a2e), skin2 = M(0x3a2540), bone = M(0xd8cfa6), gum = M(new THREE.Color(0.3, 0.01, 0.06)), glow = M(new THREE.Color(2.6, 0.1, 2.0)), glow2 = M(new THREE.Color(0.2, 2.4, 1.4)), mouth = M(0x0a0006);
    const cv = document.createElement("canvas"); cv.width = cv.height = 4; const cx = cv.getContext("2d");
    cx.fillStyle = "#ff00ff"; cx.fillRect(0, 0, 4, 4); cx.fillStyle = "#000"; cx.fillRect(0, 0, 2, 2); cx.fillRect(2, 2, 2, 2);
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
    const chk = M(0xffffff, { map: tex });
    const head = new THREE.Group(); g.add(head);
    // a tall, lopsided skull of overlapping lumps
    const lump = (r, sx, sy, sz, x, y, z, m) => { const k = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), m); k.scale.set(sx, sy, sz); k.position.set(x, y, z); head.add(k); return k; };
    lump(0.5, 0.7, 1.25, 0.55, 0, 0.35, 0, skin); lump(0.3, 0.9, 1.0, 0.7, -0.22, 0.62, 0.03, skin2); lump(0.22, 1.0, 1.4, 0.8, 0.26, 0.45, 0.02, skin2); lump(0.35, 1.0, 0.7, 0.7, 0, -0.05, 0.02, skin);
    const patch = (w, h, x, y, z = 0.3) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), chk); m.position.set(x, y, z); head.add(m); return m; };
    const patches = [patch(0.2, 0.4, -0.22, 0.75), patch(0.14, 0.14, 0.26, 0.5), patch(0.08, 0.5, 0.02, 0.9, 0.26), patch(0.18, 0.1, -0.3, 0.2)];
    // eyes where eyes should not be: one huge and bleeding light, several small, one stacked above the rest, one sideways
    const eye = (w, h, x, y, rz, m) => { const e = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); e.position.set(x, y, 0.31); e.rotation.z = rz; head.add(e); return e; };
    const eyes = [eye(0.3, 0.1, -0.12, 0.55, -0.4, glow), eye(0.07, 0.07, 0.2, 0.62, 0, glow), eye(0.05, 0.05, 0.12, 0.74, 0, glow), eye(0.04, 0.16, -0.28, 0.9, 0.3, glow2), eye(0.06, 0.06, 0.3, 0.3, 0, glow2), eye(0.05, 0.05, -0.02, 0.98, 0, glow)];
    // the mouth: a dark pit, a ring of throat teeth pointing in, and jaw plates that peel back
    const mc = new THREE.Group(); mc.position.set(0.0, 0.0, 0.3); head.add(mc);
    const pit = new THREE.Mesh(new THREE.CircleGeometry(0.62, 24), mouth); pit.position.z = 0.01; mc.add(pit);
    const throat = []; for (let i = 0; i < 22; i++) { const an = i / 22 * TAU, r = 0.2 + (i % 2) * 0.08; const t = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.16, 4), bone); t.position.set(Math.cos(an) * r, Math.sin(an) * r, 0.05); t.rotation.set(0, 0, an + Math.PI / 2 * 3); t.rotateX(0); mc.add(t); throat.push(t); }
    const tooth = (grp, x, y, z, len, rx, ry, rz) => { const c = new THREE.Mesh(new THREE.ConeGeometry(0.014 + Math.random() * 0.02, len, 4), bone); c.position.set(x, y, z); c.rotation.set(rx, ry, rz); grp.add(c); };
    const plates = [];
    // angle (where it hangs), length, width, extra outward lean: left and right are the biggest, so it opens sideways
    [[0, 0.62, 0.17], [Math.PI, 0.66, 0.18], [1.2, 0.4, 0.11], [2.0, 0.34, 0.1], [4.1, 0.42, 0.12], [5.3, 0.36, 0.1], [1.57, 0.3, 0.12]].forEach(([an, len, wd], pi) => {
      const root = new THREE.Group(); root.rotation.z = an; mc.add(root);
      const pl = new THREE.Group(); pl.position.x = 0.12; root.add(pl);
      const body = new THREE.Mesh(new THREE.BoxGeometry(len, wd, 0.05), pi % 2 ? skin2 : skin); body.position.x = len / 2; pl.add(body);
      const gm = new THREE.Mesh(new THREE.BoxGeometry(len * 0.96, wd * 0.2, 0.06), gum); gm.position.set(len / 2, wd * 0.52, 0.01); pl.add(gm); const gm2 = gm.clone(); gm2.position.y = -wd * 0.52; pl.add(gm2);
      const n = Math.round(len / 0.045);
      for (let i = 0; i < n; i++) { const x = 0.03 + (i + Math.random() * 0.5) / n * len * 0.95, L = 0.07 + Math.random() * 0.12;
        tooth(pl, x, wd * 0.52 + L / 2, 0.02, L, 0, 0, rnd(-0.3, 0.3));        // along one edge, pointing sideways
        tooth(pl, x, -wd * 0.52 - L / 2, 0.02, L, 0, 0, Math.PI + rnd(-0.3, 0.3)); }   // along the other
      for (let i = 0; i < 5; i++) { const L = 0.14 + Math.random() * 0.2; tooth(pl, len + L * 0.4, rnd(-wd * 0.45, wd * 0.45), 0.02, L, 0, 0, -Math.PI / 2 + rnd(-0.3, 0.3)); }   // outward, off the tip
      for (let i = 0; i < 2; i++) { const L = 0.1 + Math.random() * 0.12; tooth(pl, rnd(0.1, len * 0.9), rnd(-wd * 0.3, wd * 0.3), 0.04 + L / 2, L, Math.PI / 2 + rnd(-0.3, 0.3), 0, rnd(-0.3, 0.3)); }   // up out of the flesh, toward you
      plates.push({ root, pl, an, len, ph: Math.random() * 6, lean: pi < 2 ? 1 : 0.6 });
    });
    // a tongue
    const tongue = []; for (let i = 0; i < 9; i++) { const sg = new THREE.Mesh(new THREE.BoxGeometry(0.12 - i * 0.008, 0.05, 0.1), M(new THREE.Color(1.2, 0.05, 0.3))); mc.add(sg); tongue.push(sg); }
    // hands: long, wrong, clawed. They come in from both sides and pull the head in.
    const hands = [-1, 1].map(s => {
      const hs = M(0x6d5a72), h = new THREE.Group(); const palm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.08), hs); h.add(palm);
      const fingers = []; for (let i = 0; i < 4; i++) { const f = new THREE.Group(); f.position.set((i - 1.5) * 0.075, 0.17, 0); const a = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.035), hs); a.position.y = 0.17; f.add(a); const b = new THREE.Group(); b.position.y = 0.34; const bb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), hs); bb.position.y = 0.15; b.add(bb); const claw = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.1, 4), bone); claw.position.y = 0.34; b.add(claw); f.add(b); f.userData.b = b; h.add(f); fingers.push(f); }
      g.add(h); h.userData = { s, fingers }; return h; });
    return { g, head, mc, plates, throat, patches, eyes, tongue, hands };
  }
  function buildBackrooms() {
    const add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0x2a2209, 0.03); scene.background = new THREE.Color(0x2a2209);
    scene.environmentIntensity = 0.05; renderer.toneMappingExposure = 1.0;
    const seed = Math.floor(Math.random() * 1000);
    const uni = { uTime: { value: 0 }, uDanger: { value: 0 }, uSeed: { value: Math.random() * 100 }, uEnt: { value: new THREE.Vector3(2, 0, -28) } };
    const mat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: BACK_VERT, fragmentShader: BACK_FRAG, side: THREE.DoubleSide, fog: false });
    const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, 1400); walls.frustumCulled = false; add(walls);
    const flo = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat); flo.rotation.x = -Math.PI / 2; flo.frustumCulled = false; add(flo);
    const cei = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat); cei.rotation.x = Math.PI / 2; cei.position.y = BWH; cei.frustumCulled = false; add(cei);
    const ent = makeCorruption(); ent.grp.visible = false; add(ent.grp);
    const face = makeScareFace(); camera.add(face.g);
    if (hallStatic) hallStatic.stop(0.2); if (roomDrone) roomDrone.stop(0.2);
    hallStatic = audio.loop("staticBed", { vol: 0.0, fade: 0.1 }); roomDrone = audio.loop("lightHum", { vol: 0.0, fade: 0.1 });
    dying = true; lookLock = true; P.stand = null; P.pitch = 0; P.yaw = 0;
    backS = { face, seed, t: 0, mat, uni, walls, flo, cei, ent, cellI: 1e9, cellJ: 1e9, phase: "intro", intro: 0, hunt: 0, T: 55 + Math.random() * 25, ex: 2, ez: -28, tele: 0, nextTele: 0, caught: 0, saw: false, tick: 0, rustle: false, glT: 0 };
    document.getElementById("lids").style.display = "block"; setLids(1, 22);
  }
  const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _s3 = new THREE.Vector3(), _p3 = new THREE.Vector3();
  function rebuildWalls(ci, cj) {
    const B = backS, R = 8; let n = 0;
    for (let i = ci - R; i <= ci + R + 1; i++) for (let j = cj - R; j <= cj + R + 1; j++) {
      if (wallV(i, j) && n < 1400) { _m4.compose(_p3.set(i * BS, BWH / 2, j * BS + BS / 2), _q4.identity(), _s3.set(0.25, BWH, BS + 0.25)); B.walls.setMatrixAt(n++, _m4); }
      if (wallH(i, j) && n < 1400) { _m4.compose(_p3.set(i * BS + BS / 2, BWH / 2, j * BS), _q4.identity(), _s3.set(BS + 0.25, BWH, 0.25)); B.walls.setMatrixAt(n++, _m4); }
    }
    B.walls.count = n; B.walls.instanceMatrix.needsUpdate = true;
  }
  function setLids(open, blur) { // open: 0 fully open .. 1 closed
    const l = document.getElementById("lids").children; const h = (clamp(open, 0, 1) * 50).toFixed(2) + "%"; l[0].style.height = h; l[1].style.height = h;
    canvas.style.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : "";
  }
  // The Corruption's mouth, tongue, eyes and grabbing hands. c is seconds since it took hold; open is how far the jaws are (0 to 1).
  function animFace(F, c, ss, bite, open) {
    // the mouth peels open sideways and outward, each plate on its own rhythm, then everything slams shut at the end
    F.plates.forEach(pl => {
      const wr = Math.sin(c * 11 + pl.ph) * 0.12 + Math.sin(c * 29 + pl.ph * 2) * 0.05, ch = c > 1.0 && c < 1.85 ? 0.25 * Math.abs(Math.sin(c * 21 + pl.ph)) : 0;
      pl.root.rotation.z = pl.an + wr * open;
      pl.pl.rotation.y = -(1.25 * open - ch) * pl.lean;                   // peel back toward the camera
      pl.pl.position.x = 0.12 + 0.34 * open * pl.lean + 0.05 * Math.sin(c * 33 + pl.ph);   // and slide out
    });
    F.mc.scale.setScalar(1 + 0.25 * open);
    F.throat.forEach((t, i) => { t.scale.y = 0.6 + 0.8 * open * (0.5 + 0.5 * Math.sin(c * 17 + i)); });
    F.tongue.forEach((sg, i) => { const u = i / 8, reach = ss(0.2, 0.5) * (1 - bite); sg.position.set(Math.sin(c * 19 + i * 0.7) * 0.1 * u * reach, 0.06 - u * 0.08 * reach, 0.1 + u * 0.55 * reach); sg.rotation.y = Math.sin(c * 19 + i * 0.7) * 0.4; sg.visible = reach > 0.02; });
    F.eyes.forEach((e, i) => { e.visible = Math.random() > 0.08; e.scale.y = 1 + (i ? 0.6 : 1.5) * Math.random() * (c > 0.2 ? 1 : 0); });
    F.patches.forEach(m => { m.visible = Math.random() > 0.2; m.position.x += rnd(-0.02, 0.02); m.position.x = clamp(m.position.x, -0.3, 0.3); });
    F.hands.forEach(h => {
      const s2 = h.userData.s, k = ss(0.35, 0.95), grip = ss(0.9, 1.5);
      h.position.set(s2 * (1.9 - 1.25 * k + 0.0), -0.55 + 0.55 * k - 0.4 * bite, -0.95 + 0.05 * Math.sin(c * 9)); h.rotation.set(0, s2 * -0.35, s2 * (1.2 - 0.55 * k) + 0.0);
      h.visible = c > 0.3; h.scale.setScalar(1.5);
      h.userData.fingers.forEach((f, i) => { f.rotation.z = s2 * -(0.2 + 0.5 * grip) + Math.sin(c * 21 + i) * 0.06; f.userData.b.rotation.z = s2 * -(0.3 + 1.0 * grip); });
    });
  }
  function tickBack(dt) {
    const B = backS; B.t += dt; const now = (performance.now() / 1000) % 1000;
    B.uni.uTime.value = now;
    // keep the world around the player: floor and ceiling follow, walls and collision rebuilt as you cross cells
    B.flo.position.set(P.x, 0, P.z); B.cei.position.set(P.x, BWH, P.z);
    const ci = Math.floor(P.x / BS), cj = Math.floor(P.z / BS);
    if (ci !== B.cellI || cj !== B.cellJ) { B.cellI = ci; B.cellJ = cj; rebuildWalls(ci, cj); }
    boxes.length = 0;
    for (let i = ci - 2; i <= ci + 3; i++) for (let j = cj - 2; j <= cj + 3; j++) {
      if (wallV(i, j)) boxes.push({ x: i * BS, z: j * BS + BS / 2, hx: 0.13, hz: BS / 2 + 0.13 });
      if (wallH(i, j)) boxes.push({ x: i * BS + BS / 2, z: j * BS, hx: BS / 2 + 0.13, hz: 0.13 });
    }
    // --- the wake-up: eyes blink open, you get up ---
    if (B.phase === "intro") {
      const t = (B.intro += dt), ss = (a, b) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
      let lid = 1, blur = 22;
      if (t > 1.1) lid = 1 - 0.55 * ss(1.1, 1.7) + 0.55 * ss(2.0, 2.5);   // a first, failed blink: a slit, then shut
      if (t > 2.9) lid = 0.45 - 0.45 * ss(2.9, 4.0);                      // then they open
      blur = 22 - 14 * ss(1.1, 1.7) + 14 * ss(2.0, 2.5) - 8 * ss(2.9, 4.4) - 14 * ss(4.4, 7.0) + 0;
      blur = Math.max(0, 22 - 6 * ss(1.1, 1.7) + 6 * ss(2.0, 2.5) - 12 * ss(2.9, 4.6) - 10 * ss(4.6, 7.2));
      setLids(lid, blur);
      // lying on your side on the carpet, then up
      const rise = ss(4.3, 7.0), roll = 1.3 * (1 - ss(3.2, 6.0)), y = 0.2 + (CFG.eye - 0.2) * rise;
      const yawW = 0.5 * (1 - ss(2.9, 5.5)) * Math.sin(t * 0.9) + 0.0;
      camera.position.set(P.x, y + 0.03 * Math.sin(t * 1.3), P.z);
      camera.rotation.set(-0.15 * (1 - ss(3.2, 6.8)) + 0.04 * Math.sin(t * 0.8), P.yaw + yawW * 0.5, roll + rollOff());
      camera.fov += (75 - camera.fov) * (1 - Math.exp(-3 * dt)); camera.updateProjectionMatrix();
      if (!B.rustle && t > 4.3) { B.rustle = true; audio.play("paper", { bypass: true, vol: 0.5 }); }
      hallStatic && hallStatic.set(0.02, 0.5); roomDrone && roomDrone.set(0.1 * ss(0.5, 3), 0.5);
      if (t >= 7.2) { B.phase = "play"; dying = false; lookLock = false; setLids(0, 0); document.getElementById("lids").style.display = "none"; B.playT = 0; }
      return;
    }
    // --- the hunt ---
    B.playT += dt;
    const E = B.ent;
    if (!E.grp.visible && !B.gone && B.playT > 1.2) { E.grp.visible = true; E.grp.position.set(B.ex, 0, B.ez); audio.play("glitch", { bypass: true, vol: 0.5 }); glitchV = 0.8; }
    // it stands at the end of the corridor so you can see what it is, then it is gone and you are left to explore
    if (!B.gone && B.playT > 7) { B.gone = true; E.grp.visible = false; audio.play("glitch", { bypass: true, vol: 0.6 }); glitchV = 1; B.ex = 2; B.ez = -200; }
    // quiet exploring, then it comes back far behind you and the hunt begins
    if (B.gone && !B.back && B.playT > 24) {
      B.back = true; const a = P.yaw + Math.PI + rnd(-0.6, 0.6); B.ex = P.x - Math.sin(a) * 34; B.ez = P.z - Math.cos(a) * 34;
      E.grp.visible = true; audio.play("glitch", { bypass: true, vol: 0.7 }); glitchV = 1; rumble(0.6, 0.6, 300);
    }
    const hunting = B.playT > 26 && B.back;
    if (hunting) B.hunt += dt;
    // movement: it passes through walls, closing at a pace that grows. It can never be outrun: a cap on distance shrinks with time.
    let dx = P.x - B.ex, dz = P.z - B.ez, dist = Math.hypot(dx, dz) || 1;
    if (hunting && !B.caught) {
      const k = clamp(B.hunt / B.T, 0, 1), v = 0.9 + 5.6 * Math.pow(k, 1.8);
      const mv = Math.min(dist, v * dt); B.ex += dx / dist * mv; B.ez += dz / dist * mv;
      const cap = Math.max(1.0, 36 * (1 - Math.pow(k, 1.5)) + 1.2);
      dx = P.x - B.ex; dz = P.z - B.ez; dist = Math.hypot(dx, dz) || 1;
      if (dist > cap && B.t > B.nextTele) {   // it blinks closer: a glitch, a stab of noise
        B.ex = P.x - dx / dist * cap; B.ez = P.z - dz / dist * cap; B.nextTele = B.t + 0.8; glitchV = 1; audio.play("glitch", { bypass: true, vol: 0.55 });
        dx = P.x - B.ex; dz = P.z - B.ez; dist = Math.hypot(dx, dz) || 1;
      }
    }
    E.grp.position.set(B.ex, 0, B.ez); E.grp.rotation.y = Math.atan2(dx, dz);
    // glitching body: pieces jump, vanish, stretch
    for (const m of E.parts) {
      const h = m.userData.home, r = Math.random();
      if (r < 0.06) m.position.set(h.x + rnd(-0.18, 0.18), h.y + rnd(-0.12, 0.12), h.z + rnd(-0.1, 0.1)); else if (r < 0.2) m.position.copy(h);
      m.visible = Math.random() > 0.03;
    }
    E.grp.scale.set(1 + (Math.random() < 0.05 ? rnd(-0.3, 0.6) : 0), 1 + (Math.random() < 0.04 ? rnd(0, 0.4) : 0), 1);
    // danger rises as it closes: static, light flicker, creeping corruption, slowed legs
    const danger = clamp(1 - (dist - 2.5) / 34, 0, 1), dz2 = danger * danger;
    B.uni.uDanger.value = danger; B.uni.uEnt.value.set(B.ex, 0, B.ez);
    speedMul = B.caught ? 0 : 1 - 0.55 * clamp(1 - (dist - 3) / 12, 0, 1);
    if (hallStatic) { hallStatic.set(0.03 + 0.97 * Math.pow(danger, 1.25), 0.15); hallStatic.rate(0.85 + 0.5 * danger, 0.2); }
    gp.rumT -= dt; if (gp.rumT <= 0 && danger > 0.05) { gp.rumT = 0.16; rumble(0.08 + 0.75 * dz2, 0.05 + 0.5 * danger, 200); }
    if (roomDrone) roomDrone.set(0.1 * (1 - 0.8 * danger), 0.3);
    B.glT -= dt; if (danger > 0.25 && B.glT <= 0) { B.glT = rnd(0.8, 2.4) * (1.2 - danger); glitchV = 0.3 + 0.5 * danger; audio.play("glitch", { bypass: true, vol: 0.1 + 0.3 * danger }); }
    glitchV = Math.max(glitchV * Math.exp(-5 * dt), 0.02 + 0.5 * dz2);
    flipped = false;
    // caught: it lunges out of the dark, unhinges, shrieks, and takes hold
    if (!B.caught && hunting && dist < 1.35) {
      B.caught = 0.001; dying = true; mouseDown = false; for (const k in keys) keys[k] = false; P.vx = P.vz = 0; lookLock = true;
      B.aim0 = Math.atan2(-(B.ex - P.x), -(B.ez - P.z)); E.grp.visible = false; B.face.g.visible = true;
      audio.play("shriek", { bypass: true, vol: 1 }); audio.play("impact", { bypass: true, vol: 1 }); audio.play("glitch", { bypass: true, vol: 0.8 });
      hallStatic && hallStatic.set(0.6, 0.05); roomDrone && roomDrone.stop(0.1); rumble(1, 1, 2400); flash("#ffffff", 0.85, 90);
    }
    if (B.caught) {
      B.caught += dt;
      const c = B.caught, F = B.face, ss = (a, b) => { const k = clamp((c - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, shake = (c < 2.0 ? 1 : 0.4) * 0.035;
      // the world snaps to face it, then the camera is hauled down toward the mouth at the end
      const lunge = ss(0.0, 0.16), bite = ss(1.85, 2.15);
      camera.position.set(P.x + rnd(-1, 1) * shake, CFG.eye - 0.45 * bite + rnd(-1, 1) * shake, P.z);
      camera.rotation.set(0.05 + 0.65 * bite + rnd(-1, 1) * shake, B.aim0 + rnd(-1, 1) * shake, rnd(-1, 1) * 0.05 * (1 - bite) + 0.25 * bite);
      F.g.position.set(rnd(-1, 1) * 0.01, -0.3 - 0.1 * bite, -5.2 + 2.9 * lunge + 0.3 * ss(0.4, 1.8) + 1.4 * bite);
      F.g.scale.setScalar(1.15 + 0.05 * Math.sin(c * 40));
      F.head.rotation.set(0.1 * Math.sin(c * 13), 0.18 * Math.sin(c * 23), 0.12 * Math.sin(c * 17) + 0.5 * ss(0.1, 0.3) * Math.sin(c * 31) * 0.2);
      F.head.position.set(rnd(-1, 1) * 0.012, 0, 0);
      const open = ss(0.06, 0.26) * (1 - ss(1.85, 1.98));
      animFace(F, c, ss, bite, open);
      glitchV = c < 0.25 || Math.random() < 0.08 ? 0.9 : 0.12; vhsV = 0.8;
      if (Math.floor(c * 24) !== B.lastG) { B.lastG = Math.floor(c * 24); if (Math.random() < 0.25) rumble(1, 0.8, 80); }
      if (c > 1.86 && !B.bit) { B.bit = true; audio.play("impact", { bypass: true, vol: 1 }); rumble(1, 1, 400); flash("#000000", 1, 60); }
      if (c > 2.25 && !B.cardShown) { B.cardShown = true; hallStatic && hallStatic.stop(0.2); roomDrone && roomDrone.stop(0.2); el.fade.style.transition = "opacity .2s"; el.fade.classList.add("on"); setTimeout(() => { el.fade.style.transition = ""; loadFloor(FLOORS.findIndex(f => f.obs), true); }, 1300); }
    }
  }

  // ===================== THE OBSERVATION ROOM =====================
  // The truth behind the simulation. A dark control room looks through a glass wall onto a white dome where the subject, headset on,
  // fights something only he can see. Operators watch his heart rate and his feed. The boss walks in and says to keep him that way.
  // Then we are inside the headset, where he finally shoots the Corruption in the mouth, and pulls the headset off.
  const OBS = { vr: 43.0, swap: 52.0, end: 61.0 };   // the headset fight runs to swap; then he is on the real floor until end
  let obsS = null;
  const oSm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const oAng = (a, b, k) => { const d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; };   // turn the short way round
  const oV = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const DOME = { x: 0, y: -1.6, z: -12.5, R: 12.5 }, PLAYER_AT = { x: 0, z: -7.2 };
  // [name, text, from, to]: what is said, and when. The boss is "???" until the story says otherwise.
  const OBS_SUBS = [
    ["???", "Status.", 20.9, 22.5],
    ["OPERATOR", "Heart rate is one seventy and climbing, sir. He thinks the Corruption is in the room.", 22.9, 26.6],
    ["???", "Is it?", 27.0, 28.1],
    ["OPERATOR", "No, sir. It is only code. Only he can see it. Should we bring him out?", 28.5, 32.2],
    ["???", "No.", 32.6, 33.6],
    ["???", "Keep him that way.", 34.2, 36.2]
  ];

  // The boss, as the dome cutscene shows him. Built here so the mansion can use the same model.
  const NULL_LOOK = { suit: 0x0c0d10, shirt: 0xcfd2d0, tie: 0x14151a, skin: 0xb59982, hair: 0x1a0f0a, angry: true, hollow: true, noMouth: true, jaw: 1.14, bulk: true, hairOpt: { hairline: 0.09, nape: -0.04, thick: 0.006 }, nobake: true };
  // The boss, as the cutscenes drive him: the same handles as ever (hips, ts, head, L and R arms, LL and RL legs, curl, eye, eyeL), now on the stylized rig. His steel arm is R.
  function makeBossModel(lights) {
    const e = {}; buildAgent(e, NULL_LOOK, false); const P_ = e.parts, inner = e.grp, g = new THREE.Group(); inner.scale.setScalar(1.5); g.add(inner);
    const hips = P_.hips; hips.position.y = 1.0; P_.thL.position.y = P_.thR.position.y = -0.045;
    const ts = new THREE.Group(); hips.add(ts); [...hips.children].forEach(c => { if (c !== ts && c !== P_.thL && c !== P_.thR) ts.add(c); }); P_.ts = ts;   // the upper body, so it can lean and turn on its own
    nullBuild(P_); P_.handR.scale.setScalar(1); P_.handL.scale.setScalar(1);
    const tails = hips.children.find(c => c.isMesh); if (tails) tails.position.y -= 0.0;
    const eyeL = new THREE.PointLight(0xff2a2a, 0, 4, 1.6); eyeL.position.set(0.031, 0.034, 0.15); P_.head.add(eyeL); lights.push(eyeL); eyeL.userData.i = 1.1;
    const hm = P_.handL.children.find(c => c.userData.fingers), fing = hm.userData.fingers, thumb = hm.userData.thumb;
    const curl = v => { fing.forEach(([f, f2], i) => { f.rotation.x = -0.28 - v * (0.9 + i * 0.03); f2.rotation.x = -0.45 - v * 1.15; }); thumb.rotation.x = 0.1 + v * 0.5; };
    inner.traverse(m => { if (m.isMesh) m.castShadow = true; });
    bossCloth.push({ g, F: { root: inner, P_ }, P_ });
    return { g, hips, ts, head: P_.head, L: { sh: P_.shR, el: P_.elR }, R: { sh: P_.shL, el: P_.elL, hand: P_.handL }, LL: { hp: P_.thR, kn: P_.knR }, RL: { hp: P_.thL, kn: P_.knL }, eyeL, eye: P_.nullEye, curl };
  }

  // The operators' bodies. Each seated operator is the same stylized person as everyone else, dressed on the game's rig. The capsule, rods and head group the room already animates
  // (typing, fear, hits, ragdoll) stay as an invisible skeleton, and the person follows it: the pelvis follows the capsule, each arm reaches for its rod's hand end with a bent
  // elbow, each leg lines up with its two rods.
  const _sp = new THREE.Vector3(), _sq = new THREE.Quaternion(), _ss = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _dn = new THREE.Vector3(0, -1, 0);
  const _o1 = new THREE.Vector3(), _o2 = new THREE.Vector3(), _o3 = new THREE.Vector3(), _o4 = new THREE.Vector3(), _o5 = new THREE.Vector3(), _o6 = new THREE.Vector3(), _PQ = new THREE.Quaternion(0, 1, 0, 0);
  function aimLimb(j, dir, roll = 0) { j.parent.updateWorldMatrix(true, false); j.parent.getWorldQuaternion(_q1); _o6.copy(dir).normalize(); _q2.setFromUnitVectors(_dn, _o6); if (roll) _q2.premultiply(_q3.setFromAxisAngle(_o6, roll)); j.quaternion.copy(_q1.invert().multiply(_q2)); }   // no subtree update here: the render's own pass brings the rest of the limb up to date
  function rodEnds(m, lo, hi) { m.updateWorldMatrix(true, false); m.matrixWorld.decompose(_sp, _sq, _ss); const a = _o5.set(0, 1, 0).applyQuaternion(_sq), h = (m.geometry.parameters.height || 0.5) / 2; lo.copy(_sp).addScaledVector(a, -h); hi.copy(_sp).addScaledVector(a, h); }
  function syncOp(o) {
    const R = o.rig; if (!R) return; const P_ = R.parts, T = o.t; o.og.updateWorldMatrix(true, false);
    o.body.updateWorldMatrix(true, false); o.body.matrixWorld.decompose(_sp, _sq, _ss); _o1.set(0, 1, 0).applyQuaternion(_sq); _o2.copy(_sp).addScaledVector(_o1, -0.32);
    R.r.updateWorldMatrix(true, false); R.r.getWorldQuaternion(_q3);
    P_.hips.position.copy(R.r.worldToLocal(_o2)); P_.hips.quaternion.copy(_q3.invert().multiply(_sq).multiply(_PQ));
    for (const [rod, sh, el, hand, side] of [[o.aL, P_.shL, P_.elL, P_.handL, -1], [o.aR, P_.shR, P_.elR, P_.handR, 1]]) {
      rodEnds(rod, _o3, _o4);   // _o3 / _o4: the rod's two ends; the hand is the forward-and-up one (the distal one once he is a ragdoll)
      const fwd = _o5.set(0, 0, -1).applyQuaternion(o.og.getWorldQuaternion(_q3)), H = T.rag || (_o4.y + _o4.dot(fwd) >= _o3.y + _o3.dot(fwd)) ? _o4 : _o3;
      let Hc = H.clone(), ext = 0; if (!T.rag) { const C = _o3.clone().add(_o4).multiplyScalar(0.5); ext = clamp(H.clone().sub(C).dot(fwd) / 0.24, 0, 1); const Hl = o.og.worldToLocal(Hc); Hl.y += (0.86 - Hl.y) * ext; Hc = o.og.localToWorld(Hl); }   // reaching forward = typing: the wrists rest just above the desk top (0.76), never in it
      const S = sh.getWorldPosition(_o1), E0 = el.getWorldPosition(_o2), U = o.armU, F = o.armF; const d0 = Hc.clone().sub(S), dist = Math.min(d0.length(), U + F - 0.004), dir = d0.normalize();
      const a = (U * U - F * F + dist * dist) / (2 * dist), hh = Math.sqrt(Math.max(0, U * U - a * a));
      const pole = _o5.set(side * 0.35, -1, 0.55).applyQuaternion(o.og.getWorldQuaternion(_q3)); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const E = S.clone().addScaledVector(dir, a).addScaledVector(pole, hh);
      aimLimb(sh, E.clone().sub(S)); aimLimb(el, Hc.clone().sub(E), side * Math.PI / 2 * ext);   // typing: palms down, thumbs in
    }
    for (let k = 0; k < 2; k++) {
      const th = o.legs[k * 2], sn = o.legs[k * 2 + 1], jt = k === 0 ? P_.thR : P_.thL, jk = k === 0 ? P_.knR : P_.knL;
      rodEnds(th, _o3, _o4); const hip = _o3.clone(), knee = _o4.clone(); rodEnds(sn, _o3, _o4);
      aimLimb(jt, knee.sub(hip)); aimLimb(jk, _o4.clone().sub(_o3));
    }
  }
  function buildObs() {
    const TAU = Math.PI * 2;
    const obsG = new THREE.Group(), vrG = new THREE.Group(); levelGroup.add(obsG); levelGroup.add(vrG); vrG.visible = false; vrG.position.x = 200;
    const add = (m, g = obsG) => { g.add(m); return m; };
    scene.fog = null; scene.background = new THREE.Color(0x03050a); scene.environmentIntensity = 0.02; renderer.toneMappingExposure = 1.0;
    const mS = (c, r = 0.7, m = 0.1, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: r, metalness: m }, o));
    const mB = (c, o = {}) => new THREE.MeshBasicMaterial(Object.assign({ color: c, toneMapped: false }, o));
    const bx = (w, h, d, x, y, z, mat, g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); add(m, g); return m; };
    const cyl = (r1, r2, h, mat, x = 0, y = 0, z = 0, par) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 10), mat); m.position.set(x, y, z); par.add(m); return m; };
    const grp = (par, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); par.add(g); return g; };
    const lights = [];
    const mkLight = (c, i, d, x, y, z, g = obsG) => { const l = new THREE.PointLight(c, i, d, 1.6); l.position.set(x, y, z); l.userData.i = i; g.add(l); lights.push(l); return l; };

    // ---- the control room shell: dark, low, one wall of glass ----
    const wallM = mS(0x0b0e13, 0.8, 0.2), floorM = mS(0x0a0d12, 0.3, 0.5), ceilM = mS(0x05070a, 0.9, 0.1), trimM = mS(0x15191f, 0.5, 0.7);
    bx(20, 0.2, 13.4, 0, -0.1, 6.6, floorM); bx(20, 0.2, 13.4, 0, 4.5, 6.6, ceilM);
    bx(9.9, 5.6, 0.3, -5.05, 1.9, 13.15, wallM); bx(8.9, 5.6, 0.3, 5.55, 1.9, 13.15, wallM); bx(1.2, 2.2, 0.3, 0.5, 3.6, 13.15, wallM);   // back wall with the elevator opening at x -0.1 to 1.1
    bx(0.3, 5.6, 13.4, -10.15, 1.9, 6.6, wallM);   // left wall
    bx(0.3, 5.6, 9.6, 10.15, 1.9, 4.8, wallM); bx(0.3, 5.6, 1.2, 10.15, 1.9, 12.6, wallM); bx(0.3, 2.2, 2.4, 10.15, 3.6, 11.0, wallM);   // right wall with a door gap at z 9.8 to 12.2
    // front wall with the window: x +-5.6, y 0.5 to 3.3
    const domeSide = [wallM, wallM, wallM, wallM, wallM, new THREE.MeshBasicMaterial({ color: 0xe2e5e7 })];   // the face of the wall that the dome sees is white
    bx(20, 2.6, 0.3, 0, -1.7, 0, domeSide); bx(20, 1.2, 0.3, 0, 3.9, 0, domeSide); bx(4.4, 3.7, 0.3, -7.8, 1.45, 0, wallM); bx(4.4, 3.7, 0.3, 7.8, 1.45, 0, wallM);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 3.7), new THREE.MeshBasicMaterial({ color: 0xa8d0ff, transparent: true, opacity: 0.045, depthWrite: false })); glass.position.set(0, 1.45, 0.02); add(glass);
    [-5.6, -2.8, 0, 2.8, 5.6].forEach(x => bx(0.07, 3.7, 0.12, x, 1.45, 0.05, trimM));
    bx(11.2, 0.03, 0.06, 0, -0.38, 0.14, mB(new THREE.Color(0.2, 1.1, 1.6)));
    // the door: a panel slides up the wall and a white room spills in
    const doorLight = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.4), mB(new THREE.Color(1.6, 1.6, 1.5))); doorLight.position.set(9.96, 1.2, 11.0); doorLight.rotation.y = -Math.PI / 2; add(doorLight);
    const doorPanel = bx(0.2, 2.5, 2.4, 9.9, 1.25, 11.0, trimM);
    // the back door he leaves by: a warm strip of light behind a sliding panel
    const stripB = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.5), mB(new THREE.Color(1.5, 1.3, 1.0))); stripB.position.set(0.5, 1.25, 12.99); stripB.rotation.y = Math.PI; add(stripB);
    const panelB = bx(1.2, 2.5, 0.1, 0.5, 1.25, 12.93, trimM);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mB(new THREE.Color(9, 0.2, 0.2))); glint.position.set(0.08, 2.25, 12.85); glint.scale.setScalar(1.5); glint.visible = false; add(glint);
    { const halo = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mB(new THREE.Color(1.6, 0.0, 0.0), { transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })); glint.add(halo); }

    // ---- the dome: a white room, a hemisphere of white panels held up by a visible metal frame ----
    const domeMat = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: {}, vertexShader: "varying vec3 vP; varying vec3 vW; void main(){ vP = position; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vP; varying vec3 vW; void main(){ if (abs(vW.x) < 5.6 && vW.y > -0.4 && vW.y < 3.3 && vW.z > -4.0) discard; float R = ${DOME.R.toFixed(1)}; float h = clamp(vP.y / R, 0., 1.); vec3 c = mix(vec3(.74,.77,.80), vec3(.93), pow(h, .7));
        float a = atan(vP.z, vP.x) / 6.28318 * 16.; float pol = acos(clamp(h, 0., 1.)) / 1.5708 * 6.; float ln = min(abs(fract(a + .5) - .5), abs(fract(pol + .5) - .5)); c *= 1. - .1 * (1. - smoothstep(0., .02, ln));
        gl_FragColor = vec4(c, 1.); }` });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(DOME.R, 64, 32, 0, TAU, 0, Math.PI / 2), domeMat); dome.position.set(DOME.x, DOME.y, DOME.z); add(dome);
    const domeFloor = new THREE.Mesh(new THREE.CircleGeometry(DOME.R, 64), new THREE.MeshBasicMaterial({ color: 0xe2e5e7 })); domeFloor.rotation.x = -Math.PI / 2; domeFloor.position.set(DOME.x, DOME.y + 0.001, DOME.z); add(domeFloor);
    { const fill = new THREE.Mesh(new THREE.PlaneGeometry(13, 4), new THREE.MeshBasicMaterial({ color: 0xe2e5e7 })); fill.rotation.x = -Math.PI / 2; fill.position.set(0, DOME.y + 0.002, -1.9); add(fill); }
    const frameM = mS(0x262a31, 0.45, 0.8);
    for (let k = 0; k < 8; k++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(DOME.R - 0.08, 0.075, 6, 72, Math.PI), frameM); const hold = new THREE.Group(); hold.position.set(DOME.x, DOME.y, DOME.z); hold.rotation.y = k * Math.PI / 8; hold.add(rib); add(hold); }
    [18, 36, 54, 70, 82].forEach(deg => { const th = deg * Math.PI / 180, r = (DOME.R - 0.08) * Math.sin(th); const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.065, 6, 96), frameM); ring.rotation.x = Math.PI / 2; ring.position.set(DOME.x, DOME.y + (DOME.R - 0.08) * Math.cos(th), DOME.z); add(ring); });
    { const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.25, 20), frameM); hub.position.set(DOME.x, DOME.y + DOME.R - 0.1, DOME.z); add(hub); }
    { const mat = new THREE.Mesh(new THREE.CircleGeometry(3.4, 48), new THREE.MeshBasicMaterial({ color: 0xc7ccd0 })); mat.rotation.x = -Math.PI / 2; mat.position.set(DOME.x, DOME.y + 0.004, PLAYER_AT.z); add(mat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.52, 64), new THREE.MeshBasicMaterial({ color: 0x3a3f46 })); ring.rotation.x = -Math.PI / 2; ring.position.set(DOME.x, DOME.y + 0.006, PLAYER_AT.z); add(ring); }
    mkLight(0xffffff, 26, 11, 0, 4.2, -9.5);

    // ---- the subject ----
    function makePlayer() {
      const g = new THREE.Group(), dark = mS(0x12151a, 0.6, 0.1), shirtM = mS(0xe0e4e6, 0.7), skinM = mS(0xc9a58f, 0.6), hm = mS(0x08090b, 0.3, 0.6), glow = mB(new THREE.Color(0.3, 1.5, 2.2));
      const hips = grp(g, 0, 0.95, 0);
      const pel = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.08, 4, 10), dark); pel.scale.set(1.2, 1, 0.8); hips.add(pel);
      const ts = grp(hips, 0, 0.12, 0); const ch = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.36, 5, 12), dark); ch.position.y = 0.27; ch.scale.set(1.12, 1, 0.74); ts.add(ch);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.07, 8), shirtM); col.position.y = 0.58; ts.add(col);
      const head = grp(ts, 0, 0.7, 0); const sk = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), skinM); sk.position.y = 0.13; sk.scale.set(0.9, 1.08, 1); head.add(sk);
      const vis = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.12), hm); vis.position.set(0, 0.14, 0.085); head.add(vis);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.018, 0.01), glow); strip.position.set(0, 0.14, 0.147); head.add(strip);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.014, 6, 16), hm); strap.rotation.x = Math.PI / 2; strap.position.y = 0.15; head.add(strap);
      const arm = s => { const sh = grp(ts, s * 0.24, 0.5, 0); cyl(0.045, 0.04, 0.3, dark, 0, -0.15, 0, sh); const el_ = grp(sh, 0, -0.3, 0); cyl(0.04, 0.034, 0.3, dark, 0, -0.15, 0, el_); const hd = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skinM); hd.position.y = -0.32; el_.add(hd); return { sh, el: el_ }; };
      const leg = s => { const hp_ = grp(hips, s * 0.1, -0.05, 0); cyl(0.07, 0.055, 0.46, dark, 0, -0.23, 0, hp_); const kn = grp(hp_, 0, -0.46, 0); cyl(0.055, 0.045, 0.46, dark, 0, -0.23, 0, kn); const ft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.24), mS(0x050505, 0.3, 0.3)); ft.position.set(0, -0.48, 0.05); kn.add(ft); return { hp: hp_, kn }; };
      return { g, hips, ts, head, L: arm(-1), R: arm(1), LL: leg(-1), RL: leg(1) };
    }
    const pl = makePlayer(); pl.g.position.set(PLAYER_AT.x, DOME.y, PLAYER_AT.z); add(pl.g);
    const tetherGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const tether = new THREE.Line(tetherGeo, new THREE.LineBasicMaterial({ color: 0x1b1e24 })); tether.frustumCulled = false; add(tether);
    // poses: [time, lean, hipsY, arm raise L, elbow L, arm raise R, elbow R, hip L, knee L, hip R, knee R, sideways arm spread]
    const POSES = [
      [0, 0.25, 0.92, -1.5, -0.5, -1.45, -0.6, -0.5, 0.5, 0.4, 0.3, 0.1], [5, 0.12, 0.9, -1.6, -0.3, -1.7, -0.3, -0.7, 0.7, 0.5, 0.4, 0.2],
      [8, -0.25, 0.95, -2.5, -0.2, -2.3, -0.4, 0.3, 0.3, -0.3, 0.3, 0.7], [11.5, -1.4, 0.28, -2.7, -0.4, -2.5, -0.5, -1.2, 1.3, -0.9, 1.5, 0.4],
      [17, -1.3, 0.3, -2.4, -1.2, -2.7, -0.8, -0.6, 1.2, -1.3, 1.1, 0.5], [20.5, 1.1, 0.42, -1.0, -0.2, -0.6, -0.3, -0.9, 1.4, 0.3, 1.2, 0.8],
      [25, -0.45, 0.45, -2.9, -2.2, -2.8, -2.0, -1.2, 2.0, -0.9, 2.0, 0.3], [30, 0.3, 0.9, -1.5, -0.4, -1.6, -0.5, -0.6, 0.7, 0.6, 0.5, 0.2], [37, 0.3, 0.9, -1.5, -0.4, -1.6, -0.5, -0.6, 0.7, 0.6, 0.5, 0.2]
    ];
    function poseVR(t) {
      let i = 0; while (i < POSES.length - 2 && t > POSES[i + 1][0]) i++;
      const A = POSES[i], B = POSES[i + 1], k = oSm(A[0], B[0], t), v = n => A[n] + (B[n] - A[n]) * k;
      const th = 0.12 + 0.1 * Math.min(1, t / 10), ph = t * (9 + 5 * Math.sin(t * 0.3)), ph2 = t * 13.7;
      pl.hips.rotation.x = v(1) + Math.sin(ph) * 0.09 * (1 + th * 4); pl.hips.rotation.z = Math.sin(ph * 0.7) * 0.18; pl.hips.rotation.y = Math.sin(t * 0.8) * 0.9 + Math.sin(ph2) * 0.12;
      pl.hips.position.y = v(2) + Math.abs(Math.sin(ph * 0.5)) * 0.04;
      pl.hips.position.x = Math.sin(t * 0.55) * 1.7 + Math.sin(t * 1.9) * 0.3; pl.hips.position.z = Math.cos(t * 0.43) * 1.4 + (t < 9 ? -t * 0.1 : 0);
      pl.ts.rotation.x = Math.sin(ph2) * 0.1; pl.head.rotation.x = Math.sin(ph * 1.3) * 0.25 - 0.1; pl.head.rotation.y = Math.sin(ph * 0.9) * 0.5;
      const sp = v(11), thr = 0.2 + 0.25 * Math.abs(Math.sin(t * 0.37));
      pl.L.sh.rotation.set(v(3) + Math.sin(ph2) * thr, 0, sp * 0.5 + Math.sin(ph2 * 1.3) * 0.25); pl.L.el.rotation.x = v(4) + Math.sin(ph2 * 1.1 + 1) * 0.4;
      pl.R.sh.rotation.set(v(5) + Math.sin(ph2 + 2) * thr, 0, -sp * 0.5 + Math.sin(ph2 * 1.2) * 0.25); pl.R.el.rotation.x = v(6) + Math.sin(ph2 * 0.9) * 0.4;
      pl.LL.hp.rotation.x = v(7) + Math.sin(ph) * 0.4; pl.LL.kn.rotation.x = Math.max(0, v(8) + Math.sin(ph + 1) * 0.3);
      pl.RL.hp.rotation.x = v(9) - Math.sin(ph) * 0.4; pl.RL.kn.rotation.x = Math.max(0, v(10) - Math.sin(ph + 1) * 0.3);
    }

    // ---- screens, drawn live ----
    const mkScr = () => { const c = document.createElement("canvas"); c.width = 768; c.height = 480; const x = c.getContext("2d"); x.scale(3, 3); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return { c, x, t, mat: new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: new THREE.Color(1.25, 1.25, 1.25) }) }; };
    const scr = [mkScr(), mkScr(), mkScr(), mkScr()];   // 0 ecg, 1 feed, 2 vitals, 3 log
    const LOG = ["SUBJECT 07  //  DIVE 02", "NEURAL SYNC ........ 94%", "FEAR RESPONSE ...... SEVERE", "ENTITY 'CORRUPTION' . ACTIVE", "HAPTIC LOAD ........ 71%", "SESSION OVERRIDE ... LOCKED", "EXIT PROTOCOL ...... DISABLED", "ADRENAL SPIKE ...... +340%", "MOTOR LOCK ......... OFF", "OBSERVER NOTE: CONTINUE", "SIM STABILITY ...... 88%", "CORRUPTION DIST .... 1.4M"];
    function drawScreens(t, hr) {
      const ecgW = p => { const g = (c, w) => Math.exp(-(((p - c) / w) ** 2)); return 0.08 * g(0.2, 0.04) - 0.12 * g(0.45, 0.012) + 1.0 * g(0.48, 0.012) - 0.2 * g(0.51, 0.015) + 0.25 * g(0.72, 0.06); };
      { const { x } = scr[0]; x.fillStyle = "#02100a"; x.fillRect(0, 0, 256, 160); x.strokeStyle = "rgba(40,255,120,.13)"; x.lineWidth = 1; for (let i = 0; i < 256; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 160); x.stroke(); } for (let i = 0; i < 160; i += 16) { x.beginPath(); x.moveTo(0, i); x.lineTo(256, i); x.stroke(); }
        x.strokeStyle = "#5dff9a"; x.lineWidth = 2; x.beginPath(); for (let i = 0; i < 256; i++) { const tt = t - (256 - i) * 0.011, ph = ((tt * hr / 60) % 1 + 1) % 1, y = 112 - ecgW(ph) * 62 + (Math.random() - 0.5) * 2; i ? x.lineTo(i, y) : x.moveTo(i, y); } x.stroke();
        x.fillStyle = "#5dff9a"; x.font = "bold 30px monospace"; x.fillText(Math.round(hr), 8, 34); x.font = "11px monospace"; x.fillText("HR  BPM", 8, 48); x.fillText("ECG  II", 196, 14); }
      { const { x } = scr[1]; x.fillStyle = "#3a3010"; x.fillRect(0, 0, 256, 160);
        for (let i = 0; i < 9; i++) { x.fillStyle = `rgba(255,${200 + (Math.random() * 40 | 0)},90,${0.12 + Math.random() * 0.16})`; x.fillRect(0, Math.random() * 160, 256, 2 + Math.random() * 6); }
        const sz = 36 + 14 * Math.sin(t * 5), cx = 128 + Math.sin(t * 3.1) * 22, cy = 82 + Math.cos(t * 2.3) * 10;
        for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) { x.fillStyle = (a + b) % 2 ? "#ff00ff" : "#000"; x.fillRect(cx - sz + a * sz / 3, cy - sz + b * sz / 3, sz / 3 + 1, sz / 3 + 1); }
        x.fillStyle = "#ff3a46"; x.font = "bold 11px monospace"; x.fillText("SUBJECT POV  LIVE", 8, 16); if (Math.sin(t * 6) > 0) { x.beginPath(); x.arc(236, 12, 4, 0, TAU); x.fill(); }
        x.fillText("ENTITY: PRESENT", 8, 152); }
      { const { x } = scr[2]; const hot = Math.sin(t * hr / 60 * TAU) > 0.6; x.fillStyle = "#0a0710"; x.fillRect(0, 0, 256, 160);
        x.fillStyle = hot ? "#ff3a46" : "#d8b45a"; x.font = "bold 46px monospace"; x.fillText(Math.round(hr), 14, 56); x.font = "12px monospace"; x.fillText("HEART RATE", 16, 72);
        x.fillStyle = "#9fd8ff"; x.font = "bold 22px monospace"; x.fillText("BP  " + Math.round(hr * 0.98) + "/" + Math.round(hr * 0.6), 14, 106); x.fillText("SpO2 " + (97 - (Math.sin(t) > 0.8 ? 2 : 0)) + "%", 14, 134);
        x.strokeStyle = hot ? "#ff3a46" : "#3a3320"; x.lineWidth = 4; x.strokeRect(2, 2, 252, 156); }
      { const { x } = scr[3]; x.fillStyle = "#06090f"; x.fillRect(0, 0, 256, 160); x.fillStyle = "#7fd0ff"; x.font = "11px monospace"; const off = Math.floor(t * 2.2); for (let i = 0; i < 11; i++) x.fillText(LOG[(off + i) % LOG.length], 8, 16 + i * 14); }
      scr.forEach(s => (s.t.needsUpdate = true));
    }

    // ---- desks and the people at them ----
    const deskM = mS(0x10141a, 0.5, 0.4), chairM = mS(0x090b0f, 0.8, 0.1), opM = mS(0x161b22, 0.7, 0.1), opSkin = mS(0xb89480, 0.7, 0), kbM = mS(0x0a0c10, 0.5, 0.3);
    const SKINS = [0x8a5f48, 0xc49a7c, 0x5a3a2c, 0xd2ad92, 0x7a5240, 0xa87a5e], HAIRS = [0x0d0b0a, 0x2a1c14, 0x3b281b, 0x1a1410, 0x15110f], LENS = [0x6fd2ff, 0xffa850, 0xff4a7a, 0x8dff9c];
    const ops = [], rows = [4.0, 6.6, 9.2], cols = [-7.4, -5.0, -2.8, 2.8, 5.0, 7.4]; let n = 0;
    const rgs = rows.map((rz, ri) => { const g = new THREE.Group(); g.position.y = 0.5 * ri; obsG.add(g); if (ri) [-1, 1].forEach(q => bx(8.05, 0.5 * ri, 2.6, q * 5.975, 0.25 * ri, rz + 0.2, floorM)); return g; });   // each row sits a step higher than the one in front
    rows.forEach((rz, ri) => cols.forEach((cx, ci) => {
      const rg = rgs[ri];
      bx(1.7, 0.05, 0.8, cx, 0.72, rz, deskM, rg).visible = false; bx(1.7, 0.7, 0.05, cx, 0.36, rz - 0.36, deskM, rg).visible = false; placeProp("computer_desk", { parent: rg, x: cx, y: 0, z: rz, h: 0.76, ry: 0 });   // the real desk bx(0.5, 0.02, 0.18, cx, 0.76, rz + 0.12, kbM, rg);
      [-0.45, 0.45].forEach((dx, i) => placeProp("apple_imac", { parent: rg, x: cx + dx, y: 0.76, z: rz - 0.2, L: 0.7, ry: Math.PI - dx / 0.45 * 0.2, onload: m => imacAddScreen(m, scr[(ri * 2 + ci + i) % 4].mat) }));   // two iMacs per desk, angled in, each showing a live feed
      const og = new THREE.Group(); og.position.set(cx, 0, rz + 0.74); add(og, rg);
      bx(0.5, 0.06, 0.5, 0, 0.46, 0, chairM, og).visible = false; bx(0.5, 0.6, 0.06, 0, 0.78, 0.26, chairM, og).visible = false; cyl(0.04, 0.04, 0.46, chairM, 0, 0.23, 0, og).visible = false; placeProp("office_chair", { parent: og, x: 0, y: 0, z: 0.02, h: 1.0, ry: Math.PI });   // the real chair
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.34, 4, 10), opM); body.position.set(0, 0.88, 0.02); body.scale.set(1.2, 1, 0.8); og.add(body);
      // Heads: every operator is built from a different mix of skin, hair and face gear, all in noir light (glowing lenses, brow shadow).
      const hd = new THREE.Group(); hd.position.set(0, 1.3, -0.01); og.add(hd);
      const skinM = mS(SKINS[(n * 7 + 1) % SKINS.length], 0.75, 0), hairM = mS(HAIRS[(n * 5 + 3) % HAIRS.length], 0.6, 0.05), glow = LENS[(n * 2 + ri) % LENS.length];
      const part = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); hd.add(m); return m; };
      part(new THREE.SphereGeometry(0.105, 14, 12), skinM, 0, 0, 0, 0.9, 1.1, 1);   // skull
      part(new THREE.SphereGeometry(0.02, 8, 6), skinM, 0, -0.02, -0.097, 0.9, 1.1, 0.55);   // a small, soft nose
      part(new THREE.BoxGeometry(0.15, 0.02, 0.05), mS(0x0b0b0c, 0.9, 0), 0, 0.034, -0.082);   // brow shadow
      part(new THREE.BoxGeometry(0.06, 0.07, 0.07), skinM, 0, -0.115, 0.0);   // neck
      const hairKind = (n * 3 + ri) % 7, gear = (n * 5 + 2 + ci) % 6;
      if (hairKind === 0) part(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48), hairM, 0, 0.012, 0.004, 0.92, 1.1, 1.02);   // cropped
      else if (hairKind === 1) { /* shaved */ }
      else if (hairKind === 2) { part(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 0.02, 0.006, 0.93, 1.08, 1.04); part(new THREE.BoxGeometry(0.1, 0.03, 0.02), hairM, -0.03, 0.082, -0.07).rotation.z = 0.25; }   // side part
      else if (hairKind === 3) { part(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 0.02, 0.01, 0.93, 1.08, 1.05); part(new THREE.BoxGeometry(0.2, 0.26, 0.05), hairM, 0, -0.07, 0.085); }   // long
      else if (hairKind === 4) { part(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 0.02, 0.006, 0.93, 1.08, 1.04); part(new THREE.SphereGeometry(0.05, 10, 8), hairM, 0, 0.1, 0.07); }   // bun
      else if (hairKind === 5) part(new THREE.SphereGeometry(0.15, 12, 10), hairM, 0, 0.045, 0.025, 1, 0.92, 1);   // afro
      else part(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, 0, 0.018, 0.012, 0.93, 1.1, 1.06);   // full short hair
      const lensM = new THREE.MeshBasicMaterial({ color: glow }), darkM = mS(0x050607, 0.3, 0.4);
      if (gear === 0) { [-1, 1].forEach(q => { part(new THREE.BoxGeometry(0.05, 0.034, 0.012), lensM, q * 0.04, 0.008, -0.1); }); part(new THREE.BoxGeometry(0.15, 0.008, 0.01), darkM, 0, 0.012, -0.099); }   // glasses with lit lenses
      else if (gear === 1) part(new THREE.BoxGeometry(0.175, 0.028, 0.02), lensM, 0, 0.01, -0.093, 1, 1, 1).scale.x = 1;   // one lit visor band
      else if (gear === 2) { [-1, 1].forEach(q => part(new THREE.BoxGeometry(0.022, 0.008, 0.01), darkM, q * 0.04, 0.012, -0.099)); }   // plain eyes
      else if (gear === 3) { [-1, 1].forEach(q => part(new THREE.BoxGeometry(0.022, 0.008, 0.01), darkM, q * 0.04, 0.012, -0.099)); part(new THREE.SphereGeometry(0.1, 10, 8, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.3), hairM, 0, -0.01, -0.012, 0.92, 1.08, 1.02); }   // beard
      else if (gear === 4) { [-1, 1].forEach(q => part(new THREE.BoxGeometry(0.02, 0.008, 0.01), darkM, q * 0.04, 0.012, -0.099)); part(new THREE.BoxGeometry(0.15, 0.012, 0.014), mS(0x0b0b0c, 0.5, 0.2), 0, 0.02, -0.097); }   // thin dark frames
      else { part(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 12), lensM, -0.04, 0.008, -0.1).rotation.x = Math.PI / 2; part(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 12), lensM, 0.04, 0.008, -0.1).rotation.x = Math.PI / 2; }   // round lit goggles
      const mk = s => { const a = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.5, 8), opM); a.position.set(s * 0.25, 0.95, -0.2); a.rotation.x = -1.25; og.add(a); return a; };
      const aL_ = mk(-1), aR_ = mk(1), tk = { alive: true, hp: 45, tech: true, hitMeshes: [], mode: "idle", flinch: 0 };
      let opLk; { const named = ri === 0 && ci === 2 ? "tech" : ri === 1 && ci === 4 ? "operator" : null;   // the Tech and the Operator look like their portraits; the rest get the same style with their own skin and hair
        const lk = named ? stylePreset({ look: named }) : { skin: SKINS[(n * 7 + 1) % SKINS.length], hair: HAIRS[(n * 5 + 3) % HAIRS.length], stubble: gear === 3, glasses: gear === 0 || gear === 4, casual: true };
        opLk = Object.assign({}, lk, { lo: !named, suit: lk.suit !== undefined ? lk.suit : [0x4f6680, 0x3c4046, 0x5a4a44, 0x2f4a3c, 0x6a5a3a, 0x44445a][n % 6], kind: lk.kind || (n % 2 ? "denim" : "wool") });   // the body is dressed from the same look as the face
        const skinS = new THREE.MeshStandardMaterial({ color: lk.skin, roughness: 0.82 }); [...hd.children].forEach(c => hd.remove(c));
        const face = new THREE.Group(); face.rotation.y = Math.PI; hd.add(face); stLO = !named; addStyFace(face, lk, skinS); stLO = false; face.scale.setScalar(1.12);
        if (!named && (gear === 1 || gear === 5)) addVisor(face, new THREE.Color(glow));
        const nk = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.14, 12), skinS); nk.position.y = -0.14; hd.add(nk);
        if (named) { const jm = clothMat(lk.suit, lk.kind || "wool"); body.material = jm; aL_.material = jm; aR_.material = jm; }
        hd.traverse(c => { if (c.isMesh) { c.userData.enemy = tk; c.userData.head = true; tk.hitMeshes.push(c); } }); }
      [body, aL_, aR_].forEach(m => { m.userData.enemy = tk; tk.hitMeshes.push(m); });
      const legM = mS(0x12161d, 0.8, 0.1), shoeM_ = mS(0x07080a, 0.5, 0.2), legs = [];
      const limb = (a, b, r0, r1) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(); const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, L, 8), legM); m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); og.add(m); m.userData.enemy = tk; tk.hitMeshes.push(m); return m; };
      [1, -1].forEach(sd => {
        const th = limb([sd * 0.1, 0.54, 0.05], [sd * 0.1, 0.5, -0.42], 0.08, 0.065), sh = limb([sd * 0.1, 0.5, -0.42], [sd * 0.1, 0.1, -0.45], 0.065, 0.05);
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.22), shoeM_), qi = sh.quaternion.clone().invert(); shoe.position.set(0, 0.06, -0.07).applyQuaternion(qi); shoe.quaternion.copy(qi); sh.add(shoe); shoe.userData.enemy = tk; tk.hitMeshes.push(shoe);
        legs.push(th, sh); });
      const pp = makePerson({ lk: opLk }), PR = pp.parts; pp.r.rotation.y = Math.PI; pp.r.position.set(0, 0, 0.02); og.add(pp.r); PR.head.visible = false;   // the room's own head group stays; the rest is the person
      pp.r.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
      [body, aL_, aR_, ...legs].forEach(m => { m.visible = false; });   // the old rods are now the invisible skeleton
      og.updateMatrixWorld(true); const wpL = new THREE.Vector3(), wpM = new THREE.Vector3(), wpH = new THREE.Vector3(); PR.shL.getWorldPosition(wpL); PR.elL.getWorldPosition(wpM); PR.handL.getWorldPosition(wpH);
      const op_ = { og, hd, body, legs, aL: aL_, aR: aR_, t: tk, ph: Math.random() * 6, n: n++, ri, ci, rig: pp, armU: wpL.distanceTo(wpM), armF: wpM.distanceTo(wpH) }; tk.op = op_; ops.push(op_); syncOp(op_);
    }));
    const tech = ops.find(o => o.ri === 0 && o.ci === 2);
    for (const k in PORT) if (/^(OPERATOR|TECH|m:OPERATOR|m:TECH)/.test(k)) delete PORT[k];
    [4.6, 7.2, 9.8].forEach((z, i) => mkLight(0x58c8ff, 7, 8.5, 0, 1.5 + 0.5 * i, z - 1.1));
    mkLight(0xffa850, 4, 7, -8.6, 1.4, 5.5); mkLight(0xff4a7a, 3, 6, 8.2, 1.4, 6.5);
    const glassRim = mkLight(0xdfeaff, 5, 7, 0.4, 2.6, 0.9);
    const doorL = mkLight(0xfff0dd, 0, 9, 9.2, 1.6, 11.0);
    mkLight(0x6fd2ff, 3.2, 3.2, -2.8, 1.2, 3.3);   // the screens light the operator's face
    const doorLB = mkLight(0xffd9a0, 0, 9, 0.5, 1.6, 12.2);
    // the elevator behind the back door: where the boss walked out, where the backup comes from, and the way out
    const elev = { light: null };
    { const ei = mS(0x6b727a, 0.4, 0.7);
      bx(2.4, 0.1, 2.6, 0.5, -0.05, 14.6, ei); bx(2.4, 0.1, 2.6, 0.5, 2.6, 14.6, ei); bx(2.4, 2.6, 0.1, 0.5, 1.3, 15.9, ei); bx(0.1, 2.6, 2.6, -0.7, 1.3, 14.6, ei); bx(0.1, 2.6, 2.6, 1.7, 1.3, 14.6, ei);
      bx(0.8, 0.04, 1.2, 0.5, 2.54, 14.6, mB(new THREE.Color(2.2, 2.1, 1.9))); bx(1.2, 0.1, 0.12, 0.5, 2.7, 12.85, mB(new THREE.Color(0.3, 1.0, 1.4)));
      elev.light = new THREE.PointLight(0xfff2dd, 0, 7, 1.4); elev.light.position.set(0.5, 2.2, 14.4); obsG.add(elev.light);
      // a keycard scanner on the wall beside the doors, and a lit frame around them: red while locked, amber once he holds the card, green when it opens
      elev.stat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 0.2, 0.2), toneMapped: false });
      // the scanner: a big lit panel with a card slot and an arrow pointing into it
      bx(0.4, 0.62, 0.07, -0.72, 1.25, 12.93, mS(0x1b2027, 0.4, 0.7)); bx(0.3, 0.16, 0.02, -0.72, 1.42, 12.88, elev.stat); bx(0.22, 0.02, 0.04, -0.72, 1.2, 12.88, mB(0x020203)); bx(0.26, 0.01, 0.01, -0.72, 1.18, 12.86, elev.stat);
      { const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 3), elev.stat); arrow.position.set(-0.72, 1.08, 12.88); arrow.rotation.z = Math.PI; obsG.add(arrow); }
      bx(0.12, 0.08, 0.01, -0.72, 1.34, 12.87, mB(0x050607));   // a card icon on the screen
      // a lit frame around the doors, an elevator sign above them (an up and a down arrow), and a lit strip on the floor in front
      bx(0.07, 2.58, 0.06, -0.14, 1.28, 12.93, elev.stat); bx(0.07, 2.58, 0.06, 1.14, 1.28, 12.93, elev.stat); bx(1.35, 0.07, 0.06, 0.5, 2.55, 12.93, elev.stat);
      bx(0.7, 0.34, 0.05, 0.5, 2.9, 12.94, mS(0x1b2027, 0.4, 0.7));
      { const up = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.15, 3), elev.stat), dn = up.clone(); up.position.set(0.32, 2.9, 12.9); dn.position.set(0.68, 2.9, 12.9); dn.rotation.z = Math.PI; obsG.add(up); obsG.add(dn); }
      { const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.14), elev.stat); fl.rotation.x = -Math.PI / 2; fl.position.set(0.5, 0.012, 12.55); obsG.add(fl); }
      elev.statLight = new THREE.PointLight(0xff3040, 4, 8, 1.4); elev.statLight.position.set(0.3, 1.7, 12.2); obsG.add(elev.statLight);
      panelB.material = mS(0x7d858f, 0.35, 0.85, { emissive: 0x1a1f26, emissiveIntensity: 1 });   // the doors read as brushed metal
      elev.scanPos = new THREE.Vector3(-0.72, 1.3, 12.88); }
    mkLight(0x9fd8ff, 4, 7, 0.4, 0.7, 6.0);   // a low glow along the aisle, enough to catch his shoes

    // ---- the boss: half man, half machine, close to three meters tall ----
    const makeBoss = () => makeBossModel(lights);
    const boss = makeBoss(); boss.g.visible = false; add(boss.g);

    // ---- the headset world: a yellow corridor, the same one he fell into ----
    const vrMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uDanger: { value: 0 }, uSeed: { value: 12.5 }, uEnt: { value: new THREE.Vector3(0, 0, -3) } }, vertexShader: BACK_VERT, fragmentShader: BACK_FRAG, side: THREE.DoubleSide, fog: false });
    const vb = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), vrMat); m.position.set(x, y, z); m.frustumCulled = false; vrG.add(m); };
    vb(4.4, 0.1, 64, 0, -0.05, -28); vb(4.4, 0.1, 64, 0, 3.05, -28); vb(0.25, 3, 10, -2.1, 1.5, -5); vb(0.25, 3, 46, -2.1, 1.5, -37); vb(0.25, 3, 64, 2.1, 1.5, -28); vb(4.4, 3, 0.25, 0, 1.5, -60); vb(4.4, 3, 0.25, 0, 1.5, 4);
    const shardTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 4; const x = c.getContext("2d"); x.fillStyle = "#ff00ff"; x.fillRect(0, 0, 4, 4); x.fillStyle = "#000"; x.fillRect(0, 0, 2, 2); x.fillRect(2, 2, 2, 2); const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const shardM = [new THREE.MeshBasicMaterial({ map: shardTex, toneMapped: false }), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.1, 2.4), toneMapped: false }), new THREE.MeshBasicMaterial({ color: 0x050405 }), new THREE.MeshBasicMaterial({ color: 0xd8cfa6 })];
    const face = makeScareFace(); camera.add(face.g);
    const corr = makeCorruption(); corr.grp.visible = false; vrG.add(corr.grp);
    // his hands and the headset he wears: both live in camera space, so they are what he sees
    const bm = c => new THREE.MeshBasicMaterial({ color: c }), handM = bm(0xb48f7a), sleeveM = bm(0x1b1f27), visM = new THREE.MeshBasicMaterial({ color: 0x050607, side: THREE.DoubleSide }), rimM = bm(0x2a2f36);
    const handsG = new THREE.Group(); handsG.visible = false; camera.add(handsG);
    const mkHand = side => { const h = new THREE.Group(); h.rotation.order = "YXZ";
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.5), sleeveM); arm.position.set(0, 0, 0.25); h.add(arm);
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.028, 0.095), handM); palm.position.set(0, 0, -0.04); h.add(palm);
      const fingers = []; for (let i = 0; i < 4; i++) { const f = new THREE.Group(); f.position.set((i - 1.5) * 0.022, 0, -0.088); const a = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.055), handM); a.position.z = -0.027; f.add(a); const b = new THREE.Group(); b.position.z = -0.055; const bb = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.045), handM); bb.position.z = -0.022; b.add(bb); f.add(b); f.userData.b = b; h.add(f); fingers.push(f); }
      const th = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.06), handM); th.position.set(side * 0.055, 0, -0.045); th.rotation.y = -side * 0.5; h.add(th);
      h.userData.f = fingers; handsG.add(h); return h; };
    const hands = { g: handsG, L: mkHand(-1), R: mkHand(1) }; handsG.traverse(o => (o.frustumCulled = false));
    const visG = new THREE.Group(); visG.visible = false; camera.add(visG);
    { const shp = new THREE.Shape(); shp.moveTo(-0.5, -0.3); shp.lineTo(0.5, -0.3); shp.lineTo(0.5, 0.3); shp.lineTo(-0.5, 0.3); shp.lineTo(-0.5, -0.3);
      [-0.125, 0.125].forEach(x => { const hole = new THREE.Path(); hole.absarc(x, 0, 0.075, 0, Math.PI * 2, true); shp.holes.push(hole); });
      const vm = new THREE.Mesh(new THREE.ShapeGeometry(shp, 24), visM); vm.position.z = -0.2; visG.add(vm);
      [-0.125, 0.125].forEach(x => { const rr = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.012, 6, 28), rimM); rr.position.set(x, 0, -0.198); visG.add(rr); });
      const brow = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.06), rimM); brow.position.set(0, 0.2, -0.19); visG.add(brow); }
    visG.traverse(o => (o.frustumCulled = false));
    const dropG = new THREE.Group(); dropG.visible = false; add(dropG);
    { const hb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.14), mS(0x08090b, 0.3, 0.6)); dropG.add(hb); const gs = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 0.01), mB(new THREE.Color(0.3, 1.5, 2.2))); gs.position.set(0, 0, 0.075); dropG.add(gs); }

    // ---- the simulation view: a green grid dome with one door somewhere on the wall. The door exists only here. ----
    const simG = new THREE.Group(); simG.visible = false; simG.position.set(DOME.x, DOME.y, DOME.z); levelGroup.add(simG);
    const simGun = { g: null, x: 0, z: 0 };
    {
      const R = DOME.R - 0.05, pts = [], seg = (a, b) => pts.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      for (let la = 10; la <= 90; la += 10) { const th = la * Math.PI / 180, r = R * Math.sin(th), y = R * Math.cos(th); for (let i = 0; i < 72; i++) { const a0 = i / 72 * TAU, a1 = (i + 1) / 72 * TAU; seg([r * Math.cos(a0), y, r * Math.sin(a0)], [r * Math.cos(a1), y, r * Math.sin(a1)]); } }
      for (let k = 0; k < 32; k++) { const a = k / 32 * TAU; for (let i = 0; i < 30; i++) { const t0 = i / 30 * Math.PI / 2, t1 = (i + 1) / 30 * Math.PI / 2; seg([R * Math.sin(t0) * Math.cos(a), R * Math.cos(t0), R * Math.sin(t0) * Math.sin(a)], [R * Math.sin(t1) * Math.cos(a), R * Math.cos(t1), R * Math.sin(t1) * Math.sin(a)]); } }
      for (let x = -12; x <= 12; x += 1.5) { const h = Math.sqrt(Math.max(0, R * R - x * x)); seg([x, 0.01, -h], [x, 0.01, h]); seg([-h, 0.01, x], [h, 0.01, x]); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      simG.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2dff7a, transparent: true, opacity: 0.5, toneMapped: false })));
      // the rifle: a green grid weapon hovering over a ring on the floor, with a thin beam so it can be spotted from across the dome
      const gg = new THREE.Group(); simG.add(gg); simGun.g = gg;
      const gm = new THREE.MeshBasicMaterial({ color: 0x2dff7a, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }), gl = new THREE.LineBasicMaterial({ color: 0x9dffc0, toneMapped: false });
      const rifle = new THREE.Group(); rifle.position.y = 1.15; rifle.scale.setScalar(1.7); gg.add(rifle); simGun.rifle = rifle;
      [[0.09, 0.12, 0.62, 0, 0, 0], [0.04, 0.04, 0.55, 0, 0.03, -0.58], [0.07, 0.14, 0.3, 0, -0.02, 0.44], [0.06, 0.2, 0.1, 0, -0.15, 0.06], [0.06, 0.07, 0.18, 0, 0.1, -0.06], [0.07, 0.07, 0.24, 0, 0, -0.38]].forEach(([w, h, d, x, y, z]) => {
        const bg = new THREE.BoxGeometry(w, h, d), m = new THREE.Mesh(bg, gm); m.position.set(x, y, z); rifle.add(m);
        const ln = new THREE.LineSegments(new THREE.EdgesGeometry(bg), gl); ln.position.copy(m.position); rifle.add(ln); });
      const ringG = new THREE.Mesh(new THREE.RingGeometry(0.85, 0.95, 40), new THREE.MeshBasicMaterial({ color: 0x2dff7a, transparent: true, opacity: 0.7, toneMapped: false, side: THREE.DoubleSide })); ringG.rotation.x = -Math.PI / 2; ringG.position.y = 0.03; gg.add(ringG);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 7, 6), new THREE.MeshBasicMaterial({ color: 0x2dff7a, transparent: true, opacity: 0.45, toneMapped: false })); beam.position.y = 3.5; gg.add(beam);
    }
    // anywhere in the dome: out on the floor, away from where he starts and clear of the control room's glass
    simGun.place = () => {
      const R = DOME.R; let lx = 0, lz = 0;
      for (let i = 0; i < 120; i++) {
        const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * (R - 3.2); lx = r * Math.cos(a); lz = r * Math.sin(a);
        const wx = DOME.x + lx, wz = DOME.z + lz;
        if (Math.hypot(wx - PLAYER_AT.x, wz - (PLAYER_AT.z + 0.4)) >= 7 && wz < -3.5) break;
      }
      simGun.g.position.set(lx, 0, lz); simGun.x = DOME.x + lx; simGun.z = DOME.z + lz; simGun.g.visible = true;
    };
    simGun.place();
    const glassFx = new THREE.Group(); obsG.add(glassFx);   // the cracks that bullets leave in the observation window
    obsS = { sim: { g: simG, gun: simGun }, glass, glassFx, elev, t: 0, init: false, corr, hands, visor: { g: visG }, dropG, parts: null, doorB: { panel: panelB, strip: stripB, glint, light: doorLB }, obsG, vrG, pl, tether, tetherGeo, poseVR, drawScreens, scr, ops, tech, boss, doorPanel, doorLight, doorL, lights, glassRim, vrMat, face, shardM, shards: [], ph: "obs", beat: 0, step: 0, bossShake: 0, door: false, walkPh: 0, lastBP: null, muffT: 4, skipPrev: null, subI: -1, vrEv: {}, hmd: 0, frame: 0, hr: 150, lastPos: [9.4, 11] };
  }

  // The boss's route: in through the door, across the room, down the aisle to the glass.
  const BOSS_PATH = [[10.9, 9.5, 11.3], [15.2, 1.2, 11.3], [19.9, 0.8, 2.1], [36.1, 0.8, 2.1], [40.7, 0.5, 12.9], [42.5, 0.5, 15.2]];   // along the back wall, down the aisle, through the elevator doors and into the cab
  function bossPos(t) {
    if (t <= BOSS_PATH[0][0]) return [BOSS_PATH[0][1], BOSS_PATH[0][2], 0];
    for (let i = 0; i < BOSS_PATH.length - 1; i++) { const A = BOSS_PATH[i], B = BOSS_PATH[i + 1]; if (t <= B[0]) { const k = (t - A[0]) / (B[0] - A[0]); return [A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k, 1]; } }
    const L = BOSS_PATH[BOSS_PATH.length - 1]; return [L[1], L[2], 0];
  }
  // He is never shown whole. We get his shoes, and his metal hand.
  const OBS_SHOTS = [
    { a: 0, b: 7.2, p0: [0, 3.2, 12.4], p1: [0.5, 3.0, 10.6], l0: [0, -0.6, -6], l1: [0, -1.0, -6.5], f0: 58, f1: 50 },
    { a: 7.2, b: 10.0, p0: [-4.6, 2.0, 7.9], p1: [-3.8, 1.95, 6.9], l0: [0, -1.2, -6.8], l1: [-0.3, -1.3, -6.8], f0: 46, f1: 42 },
    { a: 10.0, b: 14.8, p0: [-2.8, 1.36, 6.0], p1: [-2.8, 1.34, 5.5], l0: [-2.8, 1.1, 3.5], l1: [-2.6, 1.1, 3.5], f0: 40, f1: 32 },
    { a: 14.8, b: 19.9, p0: [-1.2, 0.15, 5.2], p1: [-1.2, 0.15, 5.2], f0: 32, f1: 30, follow: 0.35 },                  // shoes coming down the aisle
    { a: 19.9, b: 23.6, p0: [0.55, 0.14, 3.5], p1: [0.75, 0.16, 3.2], l0: [0.8, 0.22, 2.1], l1: [0.8, 0.3, 2.1], f0: 32, f1: 28 },   // heels at the glass
    { a: 23.6, b: 28.0, hand: true, o0: [0.75, 0.05, 0.9], o1: [0.6, 0.1, 0.7], f0: 34, f1: 28 },                         // the metal hand at his side
    { a: 28.0, b: 32.6, p0: [-2.2, 1.85, 2.9], p1: [-2.5, 1.8, 3.15], l0: [-2.8, 1.25, 4.8], l1: [-2.8, 1.25, 4.8], f0: 40, f1: 30 },
    { a: 32.6, b: 36.1, hand: true, o0: [0.45, -0.3, 0.75], o1: [0.3, -0.35, 0.55], f0: 30, f1: 24 },                        // the hand closes
    { a: 36.1, b: 43.0, trail: true, f0: 28, f1: 26 }                                                                          // he walks away: the camera trails at his heels
  ];

  function tickObs(dt) {
    const S = obsS; S.t += dt; const now = (performance.now() / 1000) % 1000;
    if (!S.init) { S.init = true; audio.music("obsEvil", { fade: 2.5 }); dying = true; lookLock = true; mouseDown = false; for (const k in keys) keys[k] = false; P.vx = P.vz = 0; el.ui.classList.add("obs"); VM.g.visible = false; document.getElementById("vhs").classList.remove("on"); }
    // a held skip jumps ahead: first to the headset, then to the end
    { if (S.keyHit && S.t > 1.2) { if (S.t < OBS.vr - 0.1) S.t = OBS.vr - 0.05; else if (S.t < OBS.end - 1) S.t = OBS.end - 0.05; } S.keyHit = false; }
    const t_ = S.t; const ph = t_ < OBS.vr ? "obs" : t_ < OBS.swap ? "vr" : t_ < OBS.end ? "real" : "play";
    if (ph !== S.ph) {
      const was = S.ph; S.ph = ph;
      if (ph === "vr") {
        audio.stopMusic(1.4);   // the cutscene's score ends as he is pulled into the headset
        S.obsG.visible = false; S.vrG.visible = true; S.lights.forEach(l => (l.intensity = 0)); setSub(null);
        scene.fog = new THREE.FogExp2(0x2a2209, 0.035); scene.background = new THREE.Color(0x2a2209); bloom.strength = 0.15;
        glitchV = 1; flash("#fff", 0.9, 120);
        S.corr.grp.visible = true; S.face.g.visible = false;
        VM.g.visible = true; VM.g.position.set(0.16, -0.7, -0.42); resetGunFx(); VM.g.visible = false; camera.fov = 78; camera.updateProjectionMatrix();
      }
      if (ph === "real") {
        setSub(null); S.obsG.visible = true; S.vrG.visible = false; S.lights.forEach(l => (l.intensity = l.userData.i)); S.pl.g.visible = false; S.face.g.visible = false; VM.g.visible = false;
        scene.fog = null; scene.background = new THREE.Color(0xe2e5e7); bloom.strength = 0.15; vhsV = 0; glitchV = 0.5;
        flash("#ffffff", 1, 1500); audio.play("headset", { bypass: true, vol: 0.9 }); rumble(0.6, 0.4, 500);
        S.boss.g.visible = false;
      }
      if (ph === "play") {   // the cutscene hands over: he is on his feet in the dome, hurt, unarmed, and has to find a way out
        setSub(null); S.hands.g.visible = false; S.visor.g.visible = false; S.play = true;
        if (was !== "real") {   // skipped straight here: set the real room up too
          S.obsG.visible = true; S.vrG.visible = false; S.lights.forEach(l => (l.intensity = l.userData.i)); S.pl.g.visible = false; S.face.g.visible = false; S.boss.g.visible = false;
          scene.fog = null; scene.background = new THREE.Color(0xe2e5e7); bloom.strength = 0.15; vhsV = 0; glitchV = 0; camera.position.set(0, DOME.y + 1.65, PLAYER_AT.z + 0.4); camera.rotation.set(0.27, Math.PI, 0);
        }
        { const mg = document.getElementById("msg"); mg.textContent = "FIND A WAY OUT"; mg.className = "on"; }
        script([[3500, "GEN", "...Hello? There you are. The signal is back. Great to have you back, soldier."], [9000, "GEN", "The simulation was a precaution. You will not remember most of it. That is by design."], [15500, "YOU", "...By design?"], [18500, "GEN", "Don't dwell on it. Find your way out and keep your head down. I will handle the rest."]]);
        P.x = camera.position.x; P.z = camera.position.z; P.y = 0; P.vx = P.vz = P.vy = 0; P.yaw = Math.PI; P.pitch = camera.rotation.x; P.grounded = true; P.stand = null;
        dying = false; lookLock = false; noGun = true; noJump = false; noSprint = true; limp = true; domeOff = DOME.y - (CFG.eye - 1.65); bobPhase = 0; bobAmp = 0; lastStep = 0;
        mouseDown = false; for (const k in keys) keys[k] = false; VM.g.visible = false; camera.fov = 62; camera.updateProjectionMatrix();
        domePuzzleStart(); audio.music("vrPuzzle", { fade: 3.5 });
      }
    }
    S.hr = t_ < OBS.vr ? 138 + Math.min(40, t_ * 1.6) + Math.sin(t_ * 1.7) * 6 : 190;
    S.vrMat.uniforms.uTime.value = now;

    if (ph === "obs" || ph === "real" || ph === "play") {
      S.drawScreens(t_, S.hr);
      // the heart-rate beep follows the trace
      const bp = (t_ * S.hr / 60) % 1; if (S.lastBP !== null && bp < S.lastBP && t_ > 0.5 && ph === "obs") audio.play("ekg", { bypass: true, vol: 0.22 }); S.lastBP = bp;
      S.poseVR(t_ < OBS.vr ? t_ : 30); S.pl.g.position.set(PLAYER_AT.x, DOME.y, PLAYER_AT.z);
      const hd = S.pl.head.getWorldPosition(new THREE.Vector3()); const pos = S.tetherGeo.attributes.position; pos.setXYZ(0, 0, DOME.y + DOME.R - 0.2, DOME.z); pos.setXYZ(1, hd.x, hd.y + 0.1, hd.z); pos.needsUpdate = true;
      S.muffT -= dt; if (S.muffT <= 0 && ph === "obs" && t_ < OBS.vr - 4) { S.muffT = rnd(2.4, 5); audio.play("muffled", { bypass: true, vol: rnd(0.12, 0.2), rate: rnd(0.85, 1.2) }); }
      // operators type, glance, fidget
      S.ops.forEach(o => { if (!o.t.alive) return; const w = Math.sin(t_ * 9 + o.ph); o.aL.rotation.z = 0.05 * w; o.aR.rotation.z = -0.05 * Math.sin(t_ * 8 + o.ph * 2); o.hd.rotation.y = (Math.sin(t_ * 0.4 + o.ph) > 0.7 ? 0.35 : 0) * Math.sin(o.ph); o.hd.rotation.x = 0.05 * Math.sin(t_ * 0.9 + o.ph); syncOp(o); });
      // the door opens, then he comes in
      const dk = ph === "play" ? 0 : oSm(10.4, 11.2, t_); S.doorLight.visible = ph !== "play"; S.doorPanel.position.y = 1.25 + 2.5 * dk; S.doorL.intensity = dk * 3 * (ph === "obs" ? 1 : 0);
      if (dk > 0 && !S.door) { S.door = true; audio.play("doors", { bypass: true, vol: 0.6 }); }
      const B = S.boss; const bp2 = bossPos(Math.min(t_, 43)); B.g.visible = ph === "obs" && t_ >= 10.9 && t_ < 42.9;
      const nx = bp2[0], nz = bp2[1]; let yaw = Math.PI;
      const leaving = t_ >= 36.1, arriving = t_ < 19.9;
      if (arriving || leaving) { const pp = bossPos(t_ + 0.1); const dx = pp[0] - nx, dz = pp[1] - nz; yaw = Math.hypot(dx, dz) > 0.0005 ? Math.atan2(dx, dz) : (S.yaw === undefined ? Math.PI : S.yaw); }
      S.yaw = S.yaw === undefined ? yaw : oAng(S.yaw, yaw, 1 - Math.exp(-(arriving || leaving ? 3 : 5) * dt));   // turns the short way, and never fast
      B.g.position.set(nx, 0, nz); B.g.rotation.y = S.yaw;
      const moving = (t_ > 10.9 && t_ < 19.9) || (t_ > 36.9 && t_ < 42.5); if (moving) S.walkPh += dt * 1.7 * Math.PI;   // a slow, heavy step: one every 0.6 s
      const sw = moving ? Math.sin(S.walkPh) : 0;
      const st = Math.floor(S.walkPh / Math.PI); if (moving && st !== S.step) { S.step = st; audio.play("bossStep", { bypass: true, vol: 0.9 }); S.bossShake = 1; rumble(0.5, 0.3, 120); }
      S.bossShake = Math.max(0, S.bossShake - dt * 4);
      { const cw = moving ? Math.cos(S.walkPh) : 0, hit = Math.abs(sw) ** 8, kb = 0.1;   // a heavy stalk: long steps, hardly any knee lift, the whole body drops on every footfall, a wide planted stance, the steel arm held clear of the coat
        B.LL.hp.rotation.x = -0.5 * sw; B.RL.hp.rotation.x = 0.5 * sw; B.LL.hp.rotation.z = -0.07 * (moving ? 1 : 0); B.RL.hp.rotation.z = 0.07 * (moving ? 1 : 0);
        B.LL.kn.rotation.x = kb + 0.42 * Math.max(0, cw); B.RL.kn.rotation.x = kb + 0.42 * Math.max(0, -cw);
        B.hips.position.y = 1.0 - 0.9 * (1 - Math.cos(0.5 * Math.abs(sw))) - 0.045 * hit; B.hips.position.x = 0.045 * sw; B.hips.rotation.z = 0.07 * sw; B.hips.rotation.y = -0.1 * sw;
        B.ts.rotation.y = 0.1 * sw; B.ts.rotation.x = moving ? 0.07 : 0; B.ts.rotation.z = -0.07 * sw; B.head.rotation.z = -0.05 * sw;
        B.L.sh.rotation.x = 0.42 * sw; B.R.sh.rotation.x = -0.42 * sw; B.L.sh.rotation.z = -0.2; B.R.sh.rotation.z = 0.22; B.L.el.rotation.x = -0.3; }
      if (!moving) { B.R.sh.rotation.x = lerp(B.R.sh.rotation.x, 0, 1 - Math.exp(-4 * dt)); B.R.el.rotation.x = -0.12 - 0.04 * Math.sin(t_ * 1.7); } else B.R.el.rotation.x = -0.25;
      // the hand: loose at first, a fist when he says to keep him that way, loose again as he goes
      const curl = t_ < 32.6 ? 0.25 + 0.08 * Math.sin(t_ * 1.3) : t_ < 35.2 ? lerp(0.25, 1.3, oSm(32.6, 35.2, t_)) : lerp(1.3, 0.35, oSm(36.1, 37.4, t_)); B.curl(curl);
      B.head.rotation.y = lerp(B.head.rotation.y, arriving ? Math.sin(t_ * 1.3) * 0.25 : t_ < 36.1 ? (t_ < 27 && t_ > 22.5 ? -0.9 : 0) : 0, 1 - Math.exp(-5 * dt));
      B.eye.visible = Math.sin(now * 40) > -0.85;
      // the back door opens for him and shuts behind him
      const dB = oSm(39.2, 40.0, t_) - oSm(42.4, 43.0, t_), dS = ph === "real" ? 0.28 : ph === "play" ? (S.puz ? S.puz.elevF : 0) : dB;
      S.doorB.panel.position.x = 0.5 + 1.25 * dS; S.doorB.strip.visible = false; S.elev.light.intensity = 3.5 * dS; S.doorB.light.intensity = dS * 3.2 * (ph === "obs" ? 1 : 0.4);
      if (ph === "obs" && t_ > 39.2 && !S.doorBSnd) { S.doorBSnd = true; audio.play("doors", { bypass: true, vol: 0.5 }); }
      if (ph === "real") { const u = t_ - OBS.swap; S.doorB.glint.visible = u > 6.6 && u < 8.7 && Math.sin(u * 23) > -0.92; }
      if (ph === "play") { S.doorB.glint.visible = !(S.puz && S.puz.bk) && Math.sin(t_ * 0.7) > 0.35 && Math.sin(t_ * 23) > -0.92; if (!S.msgOff && t_ > OBS.end + 4) { S.msgOff = true; document.getElementById("msg").className = ""; } }
      // the tech turns to answer
      S.tech.hd.rotation.y = (t_ > 22.8 && t_ < 32.4) ? lerp(S.tech.hd.rotation.y, 0.75, 1 - Math.exp(-6 * dt)) : S.tech.hd.rotation.y;
    }

    // ---- subtitles ----
    if (ph === "obs") { const i = OBS_SUBS.findIndex(s => t_ >= s[2] && t_ < s[3]); if (i !== S.subI) { S.subI = i; if (i >= 0) setSub(OBS_SUBS[i][0], OBS_SUBS[i][1], true); else setSub(null); } }

    if (ph === "obs") {
      // camera: a cut every few seconds, slow moves inside each
      const sh = OBS_SHOTS.find(s => t_ >= s.a && t_ < s.b) || OBS_SHOTS[OBS_SHOTS.length - 1], k = oSm(sh.a, sh.b, t_);
      const p = sh.p0 ? oV(sh.p0, sh.p1, k) : [0, 0, 0], bs = S.bossShake * 0.03 * (settings.reduceGlitch ? 0.2 : 1);
      if (!sh.hand && !sh.trail) camera.position.set(p[0] + rnd(-1, 1) * bs, p[1] + rnd(-1, 1) * bs, p[2]);
      if (sh.trail) { const bp_ = S.boss.g.position, tz = Math.min(bp_.z - 1.7, 11.2); camera.position.set(bp_.x + 0.45, 0.13, tz); camera.lookAt(bp_.x, 0.32, bp_.z); }
      else if (sh.hand) { const hv = S.boss.R.hand.getWorldPosition(new THREE.Vector3()), o = oV(sh.o0, sh.o1, k); camera.position.set(hv.x + o[0] + rnd(-1, 1) * bs, hv.y + o[1], hv.z + o[2]); camera.lookAt(hv.x, hv.y - 0.05, hv.z); }
      else if (sh.follow) camera.lookAt(S.boss.g.position.x, sh.follow, S.boss.g.position.z); else { const l = oV(sh.l0, sh.l1, k); camera.lookAt(l[0], l[1], l[2]); }
      camera.fov = sh.f0 + (sh.f1 - sh.f0) * k; camera.updateProjectionMatrix();
      glitchV = Math.max(glitchV * Math.exp(-4 * dt), 0.0);
    } else if (ph === "vr" || ph === "real") obsFight(dt, t_ - OBS.vr, now);
    else if (ph === "play") { glitchV = 0; vhsV = 0; }   // the cutscene's glitch must not outlive it
    if (ph === "play") domeTick(dt);
  }
  // Portraits for the subtitle box: small flat drawings, tinted like a comms feed. The mouth moves while the line is up.
  const FACES = {
    "GENERAL THORNE": (x, o) => { x.fillStyle = "#131a2c"; x.beginPath(); x.moveTo(8, 100); x.lineTo(16, 80); x.lineTo(40, 74); x.lineTo(50, 92); x.lineTo(60, 74); x.lineTo(84, 80); x.lineTo(92, 100); x.fill();
      x.fillStyle = "#c9a24a"; x.fillRect(20, 84, 6, 3); x.fillRect(74, 84, 6, 3); x.fillRect(30, 90, 4, 3); x.fillRect(66, 90, 4, 3);
      x.fillStyle = "#d7ab8d"; x.fillRect(44, 62, 12, 16); ell(x, 31.5, 47, 3, 5); ell(x, 68.5, 47, 3, 5); ell(x, 50, 46, 18, 22);
      x.fillStyle = "#23212b"; ell(x, 50, 28, 19, 9); x.fillRect(32, 28, 5, 9); x.fillRect(63, 28, 5, 9);   // hair scraped straight back, nothing falls forward
      x.fillStyle = "#131a2c"; ell(x, 50, 21, 23, 8); x.fillRect(27, 19, 46, 7); x.fillStyle = "#c9a24a"; x.fillRect(27, 25, 46, 2.6); x.beginPath(); x.arc(50, 19, 3.2, 0, 7); x.fill();
      x.fillStyle = "#e8f0ff"; ell(x, 42, 45, 3.4, 2); ell(x, 58, 45, 3.4, 2); x.fillStyle = "#1b1d24"; ell(x, 42, 45, 1.6, 1.8); ell(x, 58, 45, 1.6, 1.8); x.fillRect(36, 40.5, 12, 2); x.fillRect(52, 40.5, 12, 2);
      x.fillStyle = "rgba(0,0,0,.12)"; x.fillRect(47, 50, 1.5, 7); mouth(x, o, "#7a2a34"); },
    OPERATOR: (x, o) => { x.fillStyle = "#b98a6c"; ell(x, 50, 46, 19, 23); x.fillStyle = "#1b1613"; ell(x, 50, 26, 20, 9);
      x.strokeStyle = "#0c0f12"; x.lineWidth = 3; x.beginPath(); x.arc(50, 40, 25, Math.PI * 1.05, Math.PI * 1.95); x.stroke(); x.fillStyle = "#14181c"; ell(x, 28, 48, 4, 8); x.fillRect(26, 52, 2, 14); x.fillRect(22, 64, 12, 3);
      x.strokeStyle = "#101418"; x.lineWidth = 2; x.strokeRect(35, 42, 12, 8); x.strokeRect(53, 42, 12, 8); x.beginPath(); x.moveTo(47, 45); x.lineTo(53, 45); x.stroke(); x.fillStyle = "rgba(180,235,255,.35)"; x.fillRect(36, 43, 10, 6); x.fillRect(54, 43, 10, 6);
      mouth(x, o, "#5a2b27"); x.fillStyle = "#1e2630"; x.fillRect(14, 82, 72, 18); x.fillStyle = "#2f3a48"; x.fillRect(44, 80, 12, 8); },
    TECH: (x, o) => { x.fillStyle = "#1d2a33"; x.fillRect(12, 82, 76, 18); x.fillStyle = "#16212a"; x.fillRect(40, 78, 20, 8);
      x.fillStyle = "#8a5a40"; x.fillRect(44, 64, 12, 16); ell(x, 50, 46, 18, 22); x.fillStyle = "#15110e"; ell(x, 50, 28, 19, 9); x.fillRect(31, 28, 38, 4);
      x.strokeStyle = "#0c1014"; x.lineWidth = 3; x.beginPath(); x.arc(50, 40, 25, Math.PI * 1.02, Math.PI * 1.98); x.stroke(); x.fillStyle = "#0c1014"; ell(x, 27, 48, 4, 7); x.fillRect(26, 52, 2, 10);   // headset
      x.fillStyle = "#101418"; ell(x, 40, 44, 7.2, 7.2); ell(x, 60, 44, 7.2, 7.2); x.fillRect(45, 43, 10, 2.4); x.fillStyle = "#6fd8ff"; ell(x, 40, 44, 5.2, 5.2); ell(x, 60, 44, 5.2, 5.2);   // round lit goggles
      x.fillStyle = "rgba(255,255,255,.55)"; ell(x, 38, 42, 1.8, 1.8); ell(x, 58, 42, 1.8, 1.8); mouth(x, o, "#4e2420"); },
    YOU: (x, o) => { x.fillStyle = "#b08868"; ell(x, 50, 49, 18, 22); x.fillStyle = "#0a0a0b"; x.beginPath(); x.ellipse(50, 33, 34, 7, 0, 0, 7); x.fill(); x.fillRect(35, 14, 30, 18);
      x.fillStyle = "#2a2118"; x.fillRect(35, 27, 30, 3); x.fillStyle = "rgba(0,0,0,.7)"; x.fillRect(30, 34, 40, 14); x.fillStyle = "#cfe8ff"; x.fillRect(39, 41, 4, 1.6); x.fillRect(57, 41, 4, 1.6);
      mouth(x, o, "#4e2622"); x.fillStyle = "#08090a"; x.beginPath(); x.moveTo(8, 100); x.lineTo(22, 78); x.lineTo(42, 72); x.lineTo(50, 90); x.lineTo(58, 72); x.lineTo(78, 78); x.lineTo(92, 100); x.fill(); },
    "TEST SUBJECT": (x, o) => { x.fillStyle = "#6a7076"; x.beginPath(); x.moveTo(10, 100); x.lineTo(18, 82); x.lineTo(42, 76); x.lineTo(58, 76); x.lineTo(82, 82); x.lineTo(90, 100); x.fill();
      x.fillStyle = "#c9a58f"; x.fillRect(44, 62, 12, 16); ell(x, 50, 46, 17, 21); x.fillStyle = "#2a2220"; ell(x, 50, 30, 17, 8); x.fillStyle = "#0c0e12"; x.fillRect(31, 38, 38, 13); x.fillStyle = "#ff30d0"; x.fillRect(33, 43, 34, 3); x.fillStyle = "#0c0e12"; x.fillRect(28, 42, 5, 4); x.fillRect(67, 42, 5, 4); mouth(x, o, "#3a1a1a"); },
    "???": nullFace, "GENERAL NULL": nullFace };
  function nullFace(x) { const g = x.createRadialGradient(50, 40, 6, 50, 50, 70); g.addColorStop(0, "#3d7a62"); g.addColorStop(1, "#0d211a"); x.fillStyle = g; x.fillRect(0, 0, 100, 100);   // a plain black silhouette, no face
      x.fillStyle = "#040506"; ell(x, 50, 42, 19, 24); x.fillRect(44, 60, 12, 22); x.beginPath(); x.moveTo(4, 100); x.lineTo(14, 80); x.lineTo(44, 72); x.lineTo(56, 72); x.lineTo(86, 80); x.lineTo(96, 100); x.fill(); }
  const ell = (x, cx, cy, rx, ry) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, 7); x.fill(); };
  const mouth = (x, o, c) => { x.fillStyle = c; if (o) ell(x, 50, 63, 6, 4.2); else x.fillRect(44, 62, 12, 2.4); };
  // ---- portraits: the subtitle faces are rendered from the same 3D models the game uses, once per speaker and mouth state, then tinted like a comms feed ----
  const OPHEADS = {};   // the real seated operators' heads, so the subtitle portraits match the people in the room
  const PORT = {}, PALIAS = { "???": "GENERAL NULL" }; let nullSeen = false;   // his face shows in the subtitles only after he catches you in the armory
  const pScene = new THREE.Scene(), pCam = new THREE.PerspectiveCamera(28, 1, 0.1, 20), pRT = new THREE.WebGLRenderTarget(192, 192, { samples: 4 });
  pRT.texture.colorSpace = THREE.SRGBColorSpace;
  { pScene.background = new THREE.Color(0x0e2019); pScene.environment = scene.environment; pScene.environmentIntensity = 0.4;
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6); key.position.set(-1.6, 2.2, 2.4); const fill = new THREE.DirectionalLight(0x9fc8ff, 0.7); fill.position.set(2.2, 0.8, 1.6); const rim = new THREE.DirectionalLight(0x7fffc0, 1.8); rim.position.set(1.4, 1.8, -2.2);
    pScene.add(key, fill, rim, new THREE.HemisphereLight(0x405060, 0x101510, 0.6)); }
  function portraitModel(name) {
    const addTo = (par, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); par.add(m); return m; };
    const dark = (c, r = 0.5, mt = 0.2) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mt });
    let pm;
    if (name === "GENERAL THORNE") pm = makePerson({ cap: true });
    else if (name === "YOU") pm = makePerson({ hero: true, suit: 0x16181d });
    else if (name === "OPERATOR" && !OPHEADS.OPERATOR) {
      pm = makePerson({ look: "operator" });
    } else if (OPHEADS[name]) {
      const g = new THREE.Group(), inner = new THREE.Group(); inner.rotation.y = Math.PI; g.add(inner);
      const cp = o => { const c = o.isMesh ? new THREE.Mesh(o.geometry, o.material) : new THREE.Group(); c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale); o.children.forEach(k => c.add(cp(k))); return c; }; const hd = cp(OPHEADS[name]);   // a copy of the room's head (its meshes point back at their enemy, so clone() cannot be used)
      hd.position.set(0, 1.3, -0.01); inner.add(hd);
      const bm = dark(0x161b22, 0.7, 0.1), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.34, 4, 12), bm); body.position.set(0, 0.88, 0.02); body.scale.set(1.2, 1, 0.8); inner.add(body);
      const nk = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.12, 14), hd.children[0].material); nk.position.set(0, 1.19, 0); inner.add(nk);
      pm = { r: g, parts: { head: hd }, mouth: null, op: true };
    } else if (name === "TECH" && !OPHEADS.TECH) {
      pm = makePerson({ look: "tech" });
    } else if (name === "TEST SUBJECT") {
      pm = makePerson({ look: "subject" });
    } else if (name === "NULL FACE") {
      const B = makeBossModel([]); B.g.updateMatrixWorld(true); const hp = new THREE.Vector3(); B.head.getWorldPosition(hp); B.g.userData.hp = hp;
      pm = { r: B.g, parts: { head: B.head }, mouth: null }; B.eyeL.intensity = 0;
    } else {   // a black shape with no face
      pm = makePerson({ cap: false }); const blk = new THREE.MeshStandardMaterial({ color: 0x030405, roughness: 0.75, metalness: 0 }); pm.r.traverse(m => { if (m.isMesh) m.material = blk; });
    }
    if (name !== "NULL FACE" && !pm.op && pm.parts.head.userData.mouth) pm.setMouth = o => setFaceMouth(pm.parts.head, o);   // the drawn mouth opens and closes while the line is up
    return pm;
  }
  function portraitFrame(name0, open) {
    let name = PALIAS[name0] || name0; if (name === "GENERAL NULL" && nullSeen) name = "NULL FACE"; const key = name + (open ? ":o" : ":c"); if (PORT[key] !== undefined) return PORT[key];
    if (!["GENERAL THORNE", "YOU", "OPERATOR", "TECH", "TEST SUBJECT", "GENERAL NULL", "NULL FACE"].includes(name)) return (PORT[key] = null);
    let pm = PORT["m:" + name]; if (!pm) pm = PORT["m:" + name] = portraitModel(name);
    if (pm.setMouth) pm.setMouth(open ? 0.85 : 0);
    pm.r.position.set(0, 0, 0); pm.r.rotation.set(0, name === "YOU" ? 0.2 : -0.28, 0); pScene.add(pm.r);
    const nf = name === "NULL FACE", cy = nf ? pm.r.userData.hp.y + 0.03 : pm.op ? 1.29 : name === "YOU" ? 1.7 : name === "GENERAL THORNE" ? 1.68 : 1.61; pCam.position.set(0, cy, nf ? 1.3 : pm.op ? 0.72 : 1.08); pCam.lookAt(0, cy, 0);
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(pRT); renderer.clear(); renderer.render(pScene, pCam);
    const buf = new Uint8Array(192 * 192 * 4); renderer.readRenderTargetPixels(pRT, 0, 0, 192, 192, buf); renderer.setRenderTarget(prev); pScene.remove(pm.r);
    const cv = document.createElement("canvas"); cv.width = cv.height = 192; const cx = cv.getContext("2d"), id = cx.createImageData(192, 192);
    for (let y = 0; y < 192; y++) id.data.set(buf.subarray((191 - y) * 192 * 4, (192 - y) * 192 * 4), y * 192 * 4);
    cx.putImageData(id, 0, 0); return (PORT[key] = cv);
  }
  let subTalk = 0, subWho = "", subOpen = false;
  function drawFace() {
    const cv = document.getElementById("subFace"), x = cv.getContext("2d"), draw = FACES[subWho] || FACES.OPERATOR;
    x.setTransform(1.92, 0, 0, 1.92, 0, 0); const bg = x.createLinearGradient(0, 0, 0, 100); bg.addColorStop(0, "#16302a"); bg.addColorStop(1, "#08130f"); x.fillStyle = bg; x.fillRect(0, 0, 100, 100);
    x.shadowBlur = 0; const pf = portraitFrame(subWho, subOpen); if (pf) x.drawImage(pf, 0, 0, 100, 100); else draw(x, subOpen);
    x.fillStyle = "rgba(93,255,154,.10)"; x.fillRect(0, 0, 100, 100); x.fillStyle = "rgba(0,0,0,.2)"; for (let y = 0; y < 100; y += 3) x.fillRect(0, y, 100, 1.2);
  }
  const subText = () => document.querySelector("#subs .sbody span").textContent;
  // Her lines and his are the story, so a bystander's line waits for them to finish instead of cutting in. Every line stays up as long as it takes to
  // read and to hear (the voice's length plus a beat), then clears itself. A null name clears at once; `sticky` lines are cleared by their caller.
  const HI = new Set([BOSS_NAME(), "YOU"]); let subUntil = 0, subAuto = 0, subWait = 0;
  function BOSS_NAME() { return "GENERAL THORNE"; }
  function setSub(name, text, sticky) {
    if (name && !P.alive) return;   // nobody speaks over the death screen
    const now = performance.now(), s = document.getElementById("subs");
    if (name && !sticky && !HI.has(name) && now < subUntil && HI.has(subWho) && s.classList.contains("on")) {   // wait for the line on screen
      clearTimeout(subWait); subWait = setTimeout(() => { subWait = 0; setSub(name, text); }, subUntil - now + 150); return;
    }
    clearTimeout(subWait); subWait = 0; clearInterval(subTalk); clearTimeout(subAuto);
    if (!name) { s.classList.remove("on"); subUntil = 0; return; }
    const dur = text ? audio.talk(text, { voice: name }) || 0 : 0, hold = Math.max(dur + 1.3, text.length * 0.075 + 1.6) * 1000;
    subUntil = now + hold; if (!sticky) subAuto = setTimeout(() => { if (!subWait) setSub(null); }, hold);
    s.className = "on" + (name === "???" || name === "GENERAL NULL" ? " boss" : ""); s.querySelector(".sbody b").textContent = name; s.querySelector(".sbody span").textContent = text;
    if (subWho !== name) { subWho = name; subOpen = false; drawFace(); }
    subTalk = setInterval(() => { subOpen = Math.random() > 0.4; drawFace(); }, 120);
  }



  // ---------- the dome: headset, rifle, backup ----------
  // The headset shows the dome as a green grid with a rifle somewhere in it. He can only look around in the sim, so he finds the rifle there,
  // walks to that spot in the real dome, puts the headset back on and takes it. Taking the headset off makes the rifle real. The battery
  // drains while it is on. If it dies before he has the rifle, or the moment he comes out armed, the operators call backup: five agents
  // shoot out the observation window and jump in. Once they are down he can jump back through the window into the control room.
  const SIM_USES = 3, BK_SLOTS = [-4.9, -3.6, -1.4, 1.4, 4.2];
  let simLineT = [];
  function simLines(list) {
    simLineT.forEach(clearTimeout); simLineT = []; let at = 0;
    list.forEach(([who, text, hold = 3.2], i) => { simLineT.push(setTimeout(() => setSub(who, text), at * 1000)); at += hold; });
  }
  const bkLeft = () => { const B = obsS && obsS.puz && obsS.puz.bk; return B ? B.guys.filter(g => g.e.alive).length : 0; };
  function domePuzzleStart() {
    const S = obsS; if (S.puz) return;
    S.puz = { keycard: false, elevF: 0, elevT: 0, elevOpen: false, has: false, on: false, uses: 0, dead: false, dying: 0, gunTaken: false, armed: false, bk: null, cleared: false, vault: null, inRoom: false, hintT: 0, scare: 0, scareK: 0, said: {}, shards: [], roomT: 0 };
    S.tether.visible = false;   // the cable from the cutscene has nothing to hold now
    S.dropG.visible = true; S.dropG.position.set(PLAYER_AT.x + 0.1, DOME.y + 0.06, PLAYER_AT.z + 0.55); S.dropG.rotation.set(0.6, 0.5, 0.2);   // after a retry the cutscene that drops it is skipped
    el.ui.classList.remove("obs"); el.ui.classList.add("unarmed");   // health and bullet time are back; the crosshair waits for a weapon
    interactables.push({ x: S.dropG.position.x, z: S.dropG.position.z, r: 1.7, prompt: "Pick up the headset", active: true, use: pickHeadset, kind: "hs" });
    interactables.push({ x: S.sim.gun.x, z: S.sim.gun.z, r: 2.3, prompt: "Take the rifle", active: false, use: takeSimGun, kind: "gun" });
    interactables.push({ x: 0, z: -1.6, r: 4.6, prompt: "Jump through the window", active: false, use: startVault, kind: "win" });
    interactables.push({ x: 0.2, z: 12.0, r: 2.3, prompt: "The elevator is locked", active: false, use: useElevator, kind: "elev" });
    S.ops.forEach(o => { const w = o.og.getWorldPosition(new THREE.Vector3()); interactables.push({ x: w.x, z: w.z, r: 2.1, prompt: "Demand the keycard", active: false, use: () => (o.t.alive ? demandKeycard(o) : lootKeycard(o)), kind: "tech", op: o }); });
    [4.0, 6.6, 9.2].forEach(rz => [-7.4, -5.0, -2.8, 2.8, 5.0, 7.4].forEach(cx => boxes.push({ x: cx, z: rz + 0.2, hx: 0.9, hz: 0.8 })));   // desks and chairs are solid once he is in the room
  }
  function pickHeadset() {
    const Z = obsS.puz; if (Z.has) return;
    Z.has = true; Z.hintT = 7; obsS.dropG.visible = false; interactables.forEach(i => { if (i.kind === "hs") i.active = false; });
    rumble(0.3, 0.2, 120);
    simLines([["OPERATOR", "Hey, he grabbed the headset. Why is he picking that up?"]]);
  }
  function simToggle() {
    const S = obsS, Z = S && S.puz; if (!Z || !S.play || !Z.has || Z.dying > 0 || Z.vault || Z.inRoom || Z.bk && !Z.dead) return;
    if (!Z.on) { if (!Z.dead && Z.uses >= SIM_USES) Z.dead = true; if (!Z.dead) Z.uses++; simEnter(); } else simExit();
  }
  function simEnter() {
    const S = obsS, Z = S.puz; Z.on = true; Z.hintT = 5; Z.prevBloom = bloom.strength;
    speedMul = 0; noJump = true; P.vx = P.vz = 0; keys.Space = false;
    flash("#2dff7a", 0.7, 220); rumble(0.5, 0.3, 200);
    if (Z.dead) { S.obsG.visible = false; S.sim.g.visible = false; scene.background = new THREE.Color(0x020403); document.getElementById("sigl").classList.add("on"); return; }   // a dead headset only shows static
    S.obsG.visible = false; S.sim.g.visible = true; scene.background = new THREE.Color(0x010a04); bloom.strength = 0.8;
    document.getElementById("vrhud").classList.add("on");
    interactables.forEach(i => { if (i.kind === "gun") i.active = !Z.gunTaken; });
    if (Z.uses === 1) simLines([["TECH", "Whoa, he put it on. Now he's just standing there."]]);
  }
  function simExit() {
    const S = obsS, Z = S.puz; Z.on = false; Z.hintT = 5;
    S.obsG.visible = true; S.sim.g.visible = false; scene.background = new THREE.Color(0xe2e5e7); bloom.strength = Z.prevBloom != null ? Z.prevBloom : 0.15;
    document.getElementById("vrhud").classList.remove("on"); document.getElementById("sigl").classList.remove("on");
    speedMul = 1; noJump = false; interactables.forEach(i => { if (i.kind === "gun") i.active = false; });
    flash("#ffffff", 0.6, 200); rumble(0.3, 0.2, 120);
    if (!Z.dead && Z.uses >= SIM_USES) Z.dead = true;
    if (Z.gunTaken && !Z.armed) { armRifle(); triggerBackup(); }
    else if (Z.dead && !Z.bk) triggerBackup();
  }
  function takeSimGun() {
    const S = obsS, Z = S.puz; if (!Z.on || Z.gunTaken) return;
    Z.gunTaken = true; S.sim.gun.g.visible = false; interactables.forEach(i => { if (i.kind === "gun") i.active = false; });
    flash("#9dffc0", 0.6, 200); rumble(0.5, 0.4, 220);
  }
  // taking the headset off with the rifle: it builds itself in his hands
  function armRifle() {
    const Z = obsS.puz; Z.armed = true; noGun = false; VM.g.visible = true; P.hp = 100; el.ui.classList.remove("unarmed");
    flash("#9dffc0", 0.9, 500); glitchV = 1; rumble(0.8, 0.6, 400);
    simLines([["TECH", "Sir! He's got a gun! Where did he get a gun?!"], ["OPERATOR", "Call backup!! CALL BACKUP!!"]]);
    Z.scare = Math.max(Z.scare, 0.6);
  }
  function triggerBackup() {
    const Z = obsS.puz; if (Z.bk) return;
    Z.bk = { t: 0, guys: [], ft: -1, shattered: false, shots: 0 }; Z.scare = Math.max(Z.scare, 0.7); audio.music("agentFight", { fade: 1.2 });
    if (!Z.armed) simLines([["TECH", "The headset just died. He's loose in there!"], ["OPERATOR", "Call backup! Get the squad in here!"]]);
    for (let i = 0; i < 5; i++) {
      const e = { x: -0.1 + i * 0.4, z: 14.9, hp: CFG.enemyHp * 0.85, mode: "patrol", goal: null, shootT: rnd(0.6, 1.4), strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rnd(1, 2.5), yaw: Math.PI, alive: true, phase: rnd(0, 6), kick: 0, flash: 0, flinch: 0, deadT: 0, vx: 0, vz: 0, aimPitch: 0, stepIdx: 0, backup: true };
      buildAgent(e); e.grp.position.set(e.x, 0, e.z); e.grp.rotation.y = e.yaw; levelGroup.add(e.grp);   // waiting in the elevator, behind its closed doors
      Z.bk.guys.push({ e, st: "wait", at: 4.2 + i * 0.55, slot: BK_SLOTS[i], i, sh: [false, false], j: 0 });
    }
  }
  function techKilled(t) {
    const Z = obsS && obsS.puz; ragdollTech(t, t.hitDir, t.hitPoint); audio.play("kill", { pos: t.hitPoint, vol: 0.8 });
    if (Z && !Z.said.shot) { Z.said.shot = true; simLines([["OPERATOR", "He shot him! He's killing us!"], ["TECH", "Don't! Please don't!"]]); }
  }
  // the keycard: ask any tech for it, or take it off one who is down. He turns to the tech, the tech turns to him and holds the card out, he takes it.
  const sm = (a, b, t) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const angLerp = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
  function makeCard() {
    const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.004), new THREE.MeshBasicMaterial({ color: 0xe9e4d2, toneMapped: false })));
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.0046), new THREE.MeshBasicMaterial({ color: 0x2dff7a, toneMapped: false })); st.position.y = 0.014; g.add(st);
    const chip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.016, 0.005), new THREE.MeshBasicMaterial({ color: 0xd8b45a, toneMapped: false })); chip.position.set(-0.035, -0.012, 0); g.add(chip); return g;
  }
  function beginAct(kind, o) {
    const S = obsS, Z = S.puz; if (Z.act) return;
    Z.act = { kind, o, t: 0, card: makeCard(), yaw0: P.yaw, pit0: P.pitch, vm: VM.g.visible, held: false, dur: kind === "give" ? 4.1 : kind === "loot" ? 3.0 : 2.3 };
    Z.act.card.visible = false; levelGroup.add(Z.act.card);
    Z.asking = true; dying = true; lookLock = true; mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false; P.vx = P.vz = 0;
    VM.g.visible = false; S.hands.g.visible = true; S.hands.L.visible = false; S.hands.R.visible = true;
    interactables.forEach(i => { if (i.kind === "tech" || i.kind === "elev") i.active = false; });
  }
  function endAct() {
    const S = obsS, Z = S.puz, A = Z.act; if (!A) return;
    A.card.parent && A.card.parent.remove(A.card); dying = false; lookLock = false; VM.g.visible = A.vm; S.hands.g.visible = false; Z.asking = false; Z.act = null;
    if (A.kind === "swipe") { Z.elevOpen = true; Z.elevT = 1; audio.play("doors", { bypass: true, vol: 0.7 }); }
    else { Z.keycard = true; notice("Keycard taken"); }
  }
  function demandKeycard(o) {
    const Z = obsS.puz; if (Z.keycard || Z.act) return;
    simLines([["YOU", "The keycard for the elevator. Now.", 1.7], ["TECH", "Here! Take it! Please don't shoot!", 2.6]]);
    beginAct("give", o);
  }
  function lootKeycard(o) { const Z = obsS.puz; if (Z.keycard || Z.act) return; beginAct("loot", o); }
  function useElevator() {
    const Z = obsS.puz; if (!Z.inRoom || Z.elevOpen || Z.act) return;
    if (!Z.keycard) { toast("It needs a keycard"); audio.play("key", { bypass: true, vol: 0.4 }); return; }
    beginAct("swipe", null);
  }
  function tickAct(dt) {
    const S = obsS, Z = S.puz, A = Z.act; if (!A) return; A.t += dt; const t = A.t, H = S.hands, R = H.R;
    const setH = (x, y, z, curl) => { R.position.set(x, y, z); R.rotation.set(0, 0, Math.PI); R.userData.f.forEach(f => { f.rotation.x = -curl * 0.9; f.userData.b.rotation.x = -curl * 1.2; }); };
    const cam = camera.position;
    // where he looks
    const tgt = new THREE.Vector3();
    if (A.kind === "give") A.o.hd.getWorldPosition(tgt).y -= 0.12; else if (A.kind === "loot") { A.o.body.getWorldPosition(tgt); } else tgt.copy(S.elev.scanPos);
    const dx = tgt.x - cam.x, dz = tgt.z - cam.z, hz = Math.hypot(dx, dz) || 1, ty = Math.atan2(-dx, -dz), tp = Math.atan2(tgt.y - cam.y, hz), e = sm(0, A.kind === "swipe" ? 0.6 : 0.8, t);
    P.yaw = angLerp(A.yaw0, ty, e); P.pitch = A.pit0 + (tp - A.pit0) * e; camera.rotation.set(P.pitch, P.yaw, 0);
    const card = A.card, hold = (x, y, z) => { if (!A.held) { A.held = true; R.add(card); } card.position.set(0, 0.02, -0.13); card.rotation.set(Math.PI / 2, 0, 0); card.visible = true; };
    if (A.kind === "give") {
      const op = A.o, og = op.og, wp = og.getWorldPosition(new THREE.Vector3());
      og.rotation.y = angLerp(0, clamp(Math.atan2(-(cam.x - wp.x), -(cam.z - wp.z)), -1.2, 1.2), e);   // the tech and his chair swing round to face him
      op.aR.rotation.x = -2.9 + (-1.52 + 2.9) * sm(0.6, 1.4, t) + 1.38 * sm(3.0, 3.8, t); op.aR.rotation.z = 0.05;   // the arm comes forward, the card in its hand
      const handW = op.rig.parts.handR.getWorldPosition(new THREE.Vector3()), mine = camera.localToWorld(new THREE.Vector3(0.1, -0.2, -0.5));
      if (t >= 1.0 && t < 2.5) { card.visible = true; const k = sm(1.6, 2.5, t); card.position.copy(handW).lerp(mine, k); card.lookAt(cam); card.rotateY(0); }
      if (t >= 2.5) hold();
      setH(0.34 - 0.24 * sm(1.3, 2.0, t) + 0.2 * sm(3.1, 3.8, t), -0.5 + 0.3 * sm(1.3, 2.0, t) - 0.3 * sm(3.1, 3.8, t), -0.32 - 0.18 * sm(1.3, 2.0, t), sm(2.5, 2.9, t));
    } else if (A.kind === "loot") {
      const mine = camera.localToWorld(new THREE.Vector3(0.1, -0.22, -0.55));
      if (t >= 0.6 && t < 1.8) { card.visible = true; card.position.copy(tgt).lerp(mine, sm(0.9, 1.8, t)).add(new THREE.Vector3(0, 0.1 * Math.sin(Math.PI * sm(0.6, 1.8, t)), 0)); card.lookAt(cam); }
      if (t >= 1.8) hold();
      setH(0.34 - 0.24 * sm(0.5, 1.2, t) + 0.2 * sm(2.3, 3.0, t), -0.5 + 0.28 * sm(0.5, 1.2, t) - 0.3 * sm(2.3, 3.0, t), -0.32 - 0.2 * sm(0.5, 1.2, t), sm(1.8, 2.2, t));
    } else {   // swipe: the hand takes the card to the scanner
      hold(); const reach = Math.min(1.5, Math.max(0.5, Math.hypot(dx, dz) - 0.3));
      setH(0.14 - 0.12 * sm(0.4, 1.0, t), -0.3 + 0.08 * sm(0.4, 1.0, t), -0.35 - (reach - 0.35) * sm(0.4, 1.0, t) + 0.2 * sm(1.7, 2.2, t), 0.25);
      if (t >= 1.05 && !A.beeped) { A.beeped = true; audio.play("key", { bypass: true, vol: 1 }); audio.play("headset", { bypass: true, vol: 0.25 }); rumble(0.3, 0.3, 120); }
    }
    if (t >= A.dur) endAct();
  }
  function crackAt(x, y) {
    const S = obsS, pts = [], n = 7 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2 + rnd(-0.2, 0.2), l = rnd(0.35, 0.95); let px = 0, py = 0; for (let q = 0; q < 3; q++) { const nx = px + Math.cos(a + rnd(-0.25, 0.25)) * l / 3, ny = py + Math.sin(a + rnd(-0.25, 0.25)) * l / 3; pts.push(px, py, 0, nx, ny, 0); px = nx; py = ny; } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xdff4ff, toneMapped: false })); m.position.set(x, y, 0.04); S.glassFx.add(m);
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); c.position.set(x, y, 0.045); S.glassFx.add(c);
  }
  function shatterGlass() {
    const S = obsS, Z = S.puz; S.glass.visible = false; S.glassFx.visible = false; audio.play("glassBreak", { bypass: true, vol: 1 }); rumble(0.9, 0.6, 500); flash("#ffffff", 0.35, 120);
    const gm = [new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.7, toneMapped: false }), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, toneMapped: false })];
    for (let i = 0; i < 160; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.01), gm[i % 2]); const q = rnd(0.05, 0.3); m.scale.set(q, q * rnd(0.5, 1.5), 1);
      m.position.set(rnd(-5.5, 5.5), rnd(-0.3, 3.3), 0.04); obsS.obsG.add(m);
      Z.shards.push({ m, v: new THREE.Vector3(rnd(-1.5, 1.5), rnd(-1, 2.5), rnd(-5, -0.6)), r: new THREE.Vector3(rnd(-8, 8), rnd(-8, 8), rnd(-8, 8)), life: 3.5 });
    }
    simLines([["TECH", "The glass! They shot the glass!"]]); Z.said.glass = true;
  }
  function driveBackup(dt) {
    const S = obsS, Z = S.puz, B = Z.bk; B.t += dt;
    let aimed = true;
    if (!B.elev && B.t >= 3.4) { B.elev = true; Z.elevT = 1; audio.play("key", { bypass: true, vol: 0.8 }); audio.play("doors", { bypass: true, vol: 0.6 }); }   // the elevator chimes and opens
    if (B.elev && !B.elevShut && B.guys.every(g => g.st !== "wait") && B.t > 9) { B.elevShut = true; Z.elevT = 0; }
    for (const g of B.guys) {
      const e = g.e;
      if (g.st === "wait") { aimed = false; if (B.t >= g.at) { g.st = "run"; e.grp.visible = true; g.wp = [[0.5, 12.0], [0.5, 2.4], [g.slot, 2.4], [g.slot, 1.5]]; g.wi = 0; if (g.i === 0) simLines([["OPERATOR", "Backup's here! Get down, get down!"]]); } continue; }
      if (g.st === "run") {
        aimed = false; const w = g.wp[g.wi], dx = w[0] - e.x, dz = w[1] - e.z, d = Math.hypot(dx, dz);
        if (d < 0.2) { g.wi++; if (g.wi >= g.wp.length) { g.st = "aim"; e.vx = e.vz = 0; e.mode = "engage"; } }
        else { const sp = 6.4; e.vx = dx / d * sp; e.vz = dz / d * sp; e.x += e.vx * dt; e.z += e.vz * dt; const f = Math.atan2(dx, dz); e.yaw += Math.atan2(Math.sin(f - e.yaw), Math.cos(f - e.yaw)) * Math.min(1, 10 * dt); }
      } else if (g.st === "aim") { e.yaw += Math.atan2(Math.sin(Math.PI - e.yaw), Math.cos(Math.PI - e.yaw)) * Math.min(1, 8 * dt); e.vx = e.vz = 0; }
      if (g.st === "jump") {
        aimed = aimed && true; g.j += dt / 0.95;
        if (g.j >= 0) {
          const u = Math.min(1, g.j), y = u * DOME.y + 1.25 * Math.sin(Math.PI * u) * (1 - 0.25 * u);
          e.x = g.sx + (g.lx - g.sx) * u; e.z = g.sz + (g.lz - g.sz) * u; e.grp.position.set(e.x, y, e.z); e.grp.rotation.set(-0.35 * Math.sin(Math.PI * u), e.yaw, 0);
          e.mode = "engage"; animateAgent(e, dt);
          if (u >= 1) { g.st = "done"; e.grp.rotation.set(0, e.yaw, 0); e.shootT = rnd(0.5, 1.2); groundY = DOME.y; e.grp.position.set(e.x, groundY, e.z); enemies.push(e); audio.play("land", { pos: { x: e.x, y: 0, z: e.z }, vol: 0.9 }); rumble(0.4, 0.3, 120); }
        }
        continue;
      }
      if (g.st === "done") continue;
      animateAgent(e, dt); e.grp.position.set(e.x, 0, e.z); e.grp.rotation.y = e.yaw;
    }
    // everyone in place: they open fire on the glass
    if (aimed === true && B.guys.every(g => g.st === "aim") && B.ft < 0) B.ft = 0;
    if (B.ft >= 0 && !B.shattered) {
      B.ft += dt;
      for (const g of B.guys) for (let k = 0; k < 2; k++) {
        if (!g.sh[k] && B.ft >= g.i * 0.2 + k * 0.7) {
          g.sh[k] = true; const e = g.e, o = e.parts.gunTip.getWorldPosition(new THREE.Vector3()), hx = g.slot + rnd(-0.5, 0.5), hy = rnd(0.9, 2.4);
          e.kick = 1; e.flash = 0.06; audio.play("eshot", { pos: o, vol: 0.9, jitter: 0.04 }); audio.play("glassCrack", { bypass: true, vol: 0.5 });
          crackAt(hx, hy); rumble(0.3, 0.2, 60);
        }
      }
      if (B.ft >= 2.4) { B.shattered = true; shatterGlass(); B.guys.forEach(g => { g.st = "jump"; g.j = -g.i * 0.27; g.sx = g.e.x; g.sz = g.e.z; g.lx = g.slot * 0.85 + rnd(-0.6, 0.6); g.lz = -3.4 - rnd(0.5, 3.5); }); }
    }
    for (const g of B.guys) if (g.st === "aim" || g.st === "run") g.e.flash -= dt;
    // all five down
    if (B.shattered && !Z.cleared && B.guys.every(g => g.st === "done" && !g.e.alive)) {
      Z.cleared = true; interactables.forEach(i => { if (i.kind === "win") i.active = true; }); Z.scare = 0.8;
      simLines([["TECH", "They're all down... oh no. Oh no, oh no."]]);
    }
  }
  // back through the window into the control room
  function startVault() {
    const Z = obsS.puz; if (!Z.cleared || Z.vault) return;
    const gaps = [-4.2, -1.4, 1.4, 4.2], tx = gaps.reduce((b, g) => Math.abs(g - P.x) < Math.abs(b - P.x) ? g : b, gaps[0]);
    Z.vault = { t: 0, sx: camera.position.x, sy: camera.position.y, sz: camera.position.z, tx, tz: 2.6 };
    dying = true; lookLock = true; mouseDown = false; adsHeld = false; P.vx = P.vz = 0; interactables.forEach(i => { if (i.kind === "win") i.active = false; });
    audio.play("jump", { bypass: true, vol: 0.7 });
  }
  const GEN = "GENERAL THORNE";   // [who, text, seconds on screen]
  const ROOM_LINES = [["TECH", "Oh god, he's in here!"], ["OPERATOR", "Please, PLEASE don't hurt us."],
    [GEN, "Eliminate the bystanders. There can be no witnesses left after a stealth mission.", 5.2], ["YOU", "...General, they're unarmed.", 2.8], [GEN, "Then it will be quick. No witnesses, soldier.", 3.6],
    ["TECH", "Call backup!! Somebody call backup!!"], ["OPERATOR", "We just watch the screens! I swear!"], ["TECH", "I have kids. Please. I have kids."], ["OPERATOR", "Don't shoot! Don't shoot!"], ["TECH", "It was him! The one in the suit gave the orders!"], ["OPERATOR", "Hit the alarm! Hit the alarm!"], ["TECH", "Take whatever you want. Just go."], ["OPERATOR", "He killed all of them. All five."]];
  function domeTick(dt) {
    const S = obsS, Z = S.puz; if (!Z) return;
    const now = performance.now() / 1000;
    if (Z.hintT > 0) Z.hintT -= dt;
    // the battery is three cells, one per use, spent from the right: the cell in use blinks, a spent cell goes dark
    { const cells = document.querySelectorAll("#vrhud .bat i"), inUse = Z.on && !Z.dead ? SIM_USES - Z.uses : -1;
      cells.forEach((c, i) => { const lit = i < SIM_USES - Z.uses, use = i === inUse; c.className = use ? "use" : (lit || (Z.on && i === inUse)) ? "" : "off"; }); }
    if (S.sim.g.visible) { S.sim.gun.rifle.rotation.y += dt * 1.1; S.sim.gun.rifle.position.y = 1.15 + 0.08 * Math.sin(now * 2); }
    if (!P.alive) return;
    if (Z.bk) driveBackup(dt);
    // glass shards fly into the dome and fall
    for (let i = Z.shards.length - 1; i >= 0; i--) { const q = Z.shards[i]; q.life -= dt; q.v.y -= 9 * dt; q.m.position.addScaledVector(q.v, dt); q.m.rotation.x += q.r.x * dt; q.m.rotation.y += q.r.y * dt; if (q.m.position.y < DOME.y + 0.02 && q.v.y < 0) { q.v.set(0, 0, 0); q.r.set(0, 0, 0); } if (q.life <= 0) { S.obsG.remove(q.m); Z.shards.splice(i, 1); } }
    // the jump back through the window
    if (Z.vault) {
      const V = Z.vault; V.t += dt; const u = Math.min(1, V.t / 1.5), e = u * u * (3 - 2 * u);
      camera.position.set(V.sx + (V.tx - V.sx) * e, V.sy + (1.65 - V.sy) * e + 1.0 * Math.sin(Math.PI * e), V.sz + (V.tz - V.sz) * e);
      camera.rotation.set(P.pitch * (1 - e), P.yaw, 0);
      if (u >= 1) { Z.vault = null; Z.inRoom = true; P.x = V.tx; P.z = V.tz; P.y = 0; P.vy = 0; domeOff = -(CFG.eye - 1.65); groundY = 0; dying = false; lookLock = false; Z.scare = 1; audio.music("obsFear", { fade: 1.6 }); Z.said.room = true; Z.roomT = 0; Z.nextLine = 0; Z.li = 0; flash("#ffffff", 0.3, 150); audio.play("land", { bypass: true, vol: 0.9 }); }
    }
    // the elevator doors slide toward their target
    Z.elevF += (Z.elevT - Z.elevF) * Math.min(1, dt * 2.2);
    // in the control room: the operators beg until he has the keycard
    if (Z.inRoom && !Z.leaving) {
      Z.roomT += dt;
      interactables.forEach(i => {
        if (i.kind === "tech") { i.prompt = i.op.t.alive ? "Demand the keycard" : "Take the keycard"; i.active = !Z.keycard && !Z.asking; }
        else if (i.kind === "elev") { i.prompt = Z.keycard ? "Use the keycard on the elevator" : "The elevator is locked"; i.active = !Z.elevOpen; }
      });
      if (!Z.keycard && !Z.asking && Z.roomT >= Z.nextLine) { const L = ROOM_LINES[Math.min(ROOM_LINES.length - 1, Z.li++)]; if (L[0] === GEN) say(L[1]); else setSub(L[0], L[1]); Z.nextLine = Z.roomT + (L[2] || 3.2); }
      if (Z.elevOpen && P.z > 14.2) { Z.leaving = true; lookLock = true; Z.elevT = 0; Z.endT = 2.2; }
    }
    if (Z.leaving) { Z.endT -= dt; if (Z.endT <= 0 && !Z.ended) { Z.ended = true; setSub(null); if (FLOORS[floorIdx + 1]) { el.fade.classList.add("on"); setTimeout(() => loadFloor(floorIdx + 1), 1500); } else { showCard("To be continued", ""); el.cardBtns.innerHTML = '<button data-act="retry">Watch again</button><button data-act="quit">Home</button>'; } } }
    // the operators' fear: hands up, heads turned toward him, shaking
    Z.scareK += ((Z.inRoom ? 1 : Z.scare) - Z.scareK) * (1 - Math.exp(-3 * dt));
    if (Z.scareK > 0.02) S.ops.forEach(o => {
      if (!o.t.alive) return; const k = Z.scareK, sh = Math.sin(now * 17 + o.ph * 3) * 0.04 * k, giver = Z.act && Z.act.o === o;
      o.aL.rotation.x = -1.25 + (-1.65) * k + sh; if (!giver) o.aR.rotation.x = -1.25 + (-1.65) * k - sh; o.aL.rotation.z = 0.35 * k; o.aR.rotation.z = -0.35 * k;
      // the head follows him; the upper body turns a little with it, and the head stops at a believable angle
      const wp = o.og.getWorldPosition(_tv), dx = camera.position.x - wp.x, dz = camera.position.z - wp.z, hz = Math.hypot(dx, dz) || 1;
      const want = Math.atan2(-dx, -dz) - o.og.rotation.y;   // heading to him, measured from the way they face (their chair turns when they talk to him)
      const tHead = clamp(want * 0.7, -1.15, 1.15), tBody = clamp(want * 0.3, -0.4, 0.4), tPitch = clamp(Math.atan2(camera.position.y - (wp.y + 1.3), hz), -0.4, 0.45);
      if (o.hd.rotation.order !== "YXZ") o.hd.rotation.order = "YXZ";
      o.tY = o.tY || 0; o.tP = o.tP || 0; o.tB = o.tB || 0;
      const rh = 1 - Math.exp(-dt * (3.4 + (o.n % 5) * 0.55)), rb = 1 - Math.exp(-dt * (2 + (o.n % 3) * 0.4));
      o.tY += (tHead - o.tY) * rh; o.tP += (tPitch - o.tP) * rh; o.tB += (tBody - o.tB) * rb;
      o.hd.rotation.y = o.hd.rotation.y * (1 - k) + (o.tY + Math.sin(now * 9 + o.ph) * 0.015) * k; o.hd.rotation.x = o.hd.rotation.x * (1 - k) + (o.tP - 0.05) * k;
      if (giver && Z.act.t > 1.3) o.hd.rotation.x += Math.sin(now * 13) * 0.06;   // talking: the head nods along with the words
      o.body.rotation.y = o.tB * k + Math.sin(now * 0.9 + o.ph) * 0.03 * k; o.body.rotation.z = Math.sin(now * 1.7 + o.ph * 2) * 0.025 * k;
      o.og.rotation.x = -0.12 * k; o.og.rotation.z = Math.sin(now * 23 + o.ph) * 0.012 * k; syncOp(o);
    });
    // the elevator's frame and scanner: red while locked, amber blinking once he holds the card, green when it is open
    { const st = S.elev.stat, col = Z.elevOpen ? [0.2, 2, 0.5] : Z.keycard ? (settings.reduceFlash || Math.sin(now * 7) > 0 ? [2.2, 1.3, 0.1] : [0.6, 0.35, 0.05]) : (() => { const v = 1.1 + 0.9 * Math.sin(now * 3); return [v, 0.15 * v, 0.2 * v]; })();
      st.color.setRGB(col[0], col[1], col[2]); S.elev.statLight.color.setRGB(Math.min(1, col[0] / 2), Math.min(1, col[1] / 2), Math.min(1, col[2] / 2)); S.elev.statLight.intensity = 3.4 + 1.2 * (Z.elevOpen ? 0.2 : Math.sin(now * 3)); }
    if (Z.act) tickAct(dt);
  }
  // A failed dome run restarts at the dome, not the whole cutscene.
  function retryDome() {
    el.card.classList.remove("show"); el.cardBtns.innerHTML = ""; setSub(null); simLineT.forEach(clearTimeout);
    document.getElementById("vrhud").classList.remove("on"); document.getElementById("sigl").classList.remove("on");
    P.alive = true; P.won = false; lowWarned = false; hurtV = 0;
    loadFloor(floorIdx); obsS.t = OBS.end + 0.05; P.hp = 100;
    canvas.requestPointerLock();
  }

  // Inside the headset. The Corruption runs down the corridor and leaps; it knocks him onto his back and he fights it off from the floor:
  // the blaster goes into its mouth, three shots, the face comes apart and the rest of it falls in front of him, still glitching. The blaster
  // glitches out of his hand, he puts his hands to his eyes and pulls the headset off, and he is on his hands and knees on the white floor.
  function obsFight(dt, u, now) {
    const S = obsS, F = S.face, E = S.vrEv, CX = 200, H = S.hands, V = S.visor, G = VM.g, ss = (a, b) => oSm(a, b, u);
    const SW = OBS.swap - OBS.vr, LUNGE = 1.3, HIT = 2.0, SHOTS = [4.3, 4.85, 5.4], BOOM = 5.65, GLITCH_OUT = 7.0, HANDS = 7.7;
    const setHand = (h, x, y, z, k, curl) => { h.position.set(x, y, z); h.rotation.set(lerp(Math.PI / 2, 0, k), 0, lerp(Math.PI, 0, k)); h.userData.f.forEach(f => { f.rotation.x = -curl * 0.9; f.userData.b.rotation.x = -curl * 1.2; }); };
    const kick = SHOTS.reduce((m, t0) => Math.max(m, u > t0 ? Math.max(0, 1 - (u - t0) / 0.25) : 0), 0);

    if (u < SW) {
      // ---- the camera: standing, then thrown to the floor, then looking up into the face ----
      const fall = ss(HIT, HIT + 0.7), lift = ss(5.9, 6.9);
      const sh = 0.012 + (u > HIT ? 0.08 * (1 - ss(HIT, HIT + 0.5)) : 0) + (u > HIT + 0.7 && u < BOOM ? 0.02 : 0) + (u > BOOM && u < BOOM + 0.5 ? 0.05 * (1 - ss(BOOM, BOOM + 0.5)) : 0);
      const cy = lerp(CFG.eye, 0.32, fall) + Math.sin(u * 2.6) * 0.01, cz = 2.0 + 0.55 * fall;
      camera.position.set(CX + rnd(-1, 1) * sh, cy + rnd(-1, 1) * sh, cz);
      camera.rotation.set(lerp(0.03, 1.12, fall) - 0.9 * lift + kick * 0.1 + rnd(-1, 1) * sh * 0.7, rnd(-1, 1) * sh * 0.7 + 0.02 * Math.sin(u * 1.4), 0.32 * fall * (1 - lift) + rnd(-1, 1) * 0.01);
      camera.fov = lerp(camera.fov, 78 + 6 * kick, 1 - Math.exp(-10 * dt)); camera.updateProjectionMatrix();

      // ---- the Corruption: it stands far down the corridor, walks at him, then leaps ----
      const B = S.corr;
      if (u < HIT - 0.1) {
        const k = ss(0, LUNGE), kl = clamp((u - LUNGE) / 0.6, 0, 1), z = -9 + 4.4 * k + 5.2 * Math.pow(kl, 1.6), hop = u > LUNGE ? 0.9 * Math.sin(Math.PI * kl) : 0;
        B.grp.position.set(0, hop, z); B.grp.rotation.y = 0;
        for (const m of B.parts) { const h0 = m.userData.home, r = Math.random(); if (r < 0.06) m.position.set(h0.x + rnd(-0.18, 0.18), h0.y + rnd(-0.12, 0.12), h0.z + rnd(-0.1, 0.1)); else if (r < 0.2) m.position.copy(h0); m.visible = Math.random() > 0.03; }
        B.grp.scale.set(1 + (Math.random() < 0.05 ? rnd(-0.3, 0.6) : 0), 1 + (Math.random() < 0.04 ? rnd(0, 0.4) : 0), 1);
        S.vrMat.uniforms.uDanger.value = 0.1 + 0.25 * k; S.vrMat.uniforms.uEnt.value.set(CX, 0, z);
        if (u > LUNGE && !E.roar1) { E.roar1 = true; audio.play("shriek", { bypass: true, vol: 1 }); rumble(1, 0.8, 700); glitchV = 1; }
      } else if (!E.hit) {
        E.hit = true; B.grp.visible = false; F.g.visible = true; audio.play("impact", { bypass: true, vol: 1 }); audio.play("glitch", { bypass: true, vol: 0.8 }); rumble(1, 1, 900); flash("#ffffff", 0.7, 90); glitchV = 1;
        S.vrMat.uniforms.uDanger.value = 0.4; S.vrMat.uniforms.uEnt.value.set(CX, 0, 1.0);
      }
      // the face over him: jaws wide, writhing, in his face for the whole fight
      if (F.g.visible) {
        const c = 0.9 + (u - HIT) * 0.9, ssc = (a, b) => oSm(a, b, c), arrive = ss(HIT - 0.15, HIT + 0.1);
        F.g.position.set(rnd(-1, 1) * 0.015, -0.28, lerp(-3.2, -1.45, arrive) + 0.1 * Math.sin(u * 9) + 0.14 * kick);
        F.g.scale.setScalar(1.12 + 0.05 * Math.sin(u * 38) + 0.1 * kick); F.head.rotation.set(0.1 * Math.sin(u * 13), 0.2 * Math.sin(u * 23), 0.12 * Math.sin(u * 17)); F.head.position.set(rnd(-1, 1) * 0.012, 0, 0);
        animFace(F, c, ssc, 0, 0.95 + 0.05 * Math.sin(u * 45)); F.hands.forEach(h => (h.visible = false));
        if (u > 3.0 && !E.roar2) { E.roar2 = true; audio.play("shriek", { bypass: true, vol: 0.7 }); rumble(0.8, 0.6, 500); }
      }
      // ---- the blaster comes up from his side, into the mouth ----
      if (u >= 3.3 && u < HANDS + 0.2) {
        const up = ss(3.3, 4.0), gl = ss(GLITCH_OUT, HANDS + 0.2), jit = gl * 0.05;
        G.visible = gl > 0 ? Math.random() > gl * 0.7 : true;
        G.position.set(0.02 + rnd(-1, 1) * jit, lerp(-0.7, -0.15, up) + rnd(-1, 1) * jit, lerp(-0.2, -0.36, up) + 0.07 * kick + rnd(-1, 1) * jit);
        G.rotation.set(lerp(0.6, 0, up) + 0.12 * kick + rnd(-1, 1) * jit * 2, rnd(-1, 1) * jit * 3, rnd(-1, 1) * jit * 3);
        const sc = 1 + (gl > 0 && Math.random() < 0.3 ? rnd(-0.25, 0.3) : 0); G.scale.set(sc * (gl > 0 && Math.random() < 0.15 ? 1.3 : 1), sc, sc);
        if (gl > 0) { const hx = Math.random() < 0.5 ? 0xff00cc : 0x00e5ff; gunMats.forEach(m => { m.emissive.setHex(Math.random() < 0.6 ? hx : 0x000000); m.emissiveIntensity = 1.5; }); }
        VM.dotM.material.opacity = u > 3.9 && u < BOOM ? 1 : 0;
        VM.flashL.intensity *= Math.exp(-30 * dt); VM.flashM.material.opacity = Math.max(0, VM.flashM.material.opacity - dt * 20);
      } else if (u >= HANDS + 0.2 && !E.gunGone) { E.gunGone = true; G.visible = false; resetGunFx(); G.visible = false; audio.play("glitch", { bypass: true, vol: 0.7 }); }
      // boom, boom, boom
      SHOTS.forEach((t0, i) => { if (u >= t0 && !E["s" + i]) { E["s" + i] = true;
        audio.play("shot", { bypass: true, vol: 1 }); audio.play("impact", { bypass: true, vol: 0.55 }); rumble(1, 0.9, 160);
        VM.flashT = 0.06; VM.flashM.material.opacity = 1; VM.flashL.intensity = 45; flash("#ffd79a", 0.4, 80); glitchV = 1; } });
      // it comes apart: a glitch explosion, and the body drops onto the floor in front of him
      if (u >= BOOM && !E.boom) {
        E.boom = true; F.g.visible = false;
        const o = camera.localToWorld(new THREE.Vector3(0, -0.28, -1.45)); const base = new THREE.Vector3(o.x - CX, o.y, o.z);
        for (let i = 0; i < 90; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), S.shardM[i % 4]); const q = rnd(0.03, 0.2); m.scale.set(q, q * rnd(0.6, 1.6), q * rnd(0.6, 1.4)); m.position.set(o.x + rnd(-0.4, 0.4), o.y + rnd(-0.3, 0.5), o.z + rnd(-0.2, 0.2)); scene.add(m); S.shards.push({ m, v: new THREE.Vector3(rnd(-4, 4), rnd(-1, 4.5), rnd(-6, 2)), r: new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)), life: rnd(0.8, 1.8) }); }
        burst(o, 0xff00ff, 60, 9); burst(o, 0xffffff, 30, 12); burst(o, 0x000000, 30, 7); burst(o, 0xd8cfa6, 24, 8);
        B.grp.visible = true; B.grp.position.set(0, 0, 0); B.grp.rotation.set(0, 0, 0); B.grp.scale.set(1, 1, 1);
        S.parts = B.parts.map(m => { m.visible = true; m.position.set(base.x + rnd(-0.35, 0.35), Math.max(0.4, base.y + rnd(-0.4, 0.5)), base.z + rnd(-0.3, 0.3)); return { m, v: new THREE.Vector3(rnd(-1.2, 1.2), rnd(0.2, 2.4), rnd(-3.4, -0.8)), r: new THREE.Vector3(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6)), landed: false }; });
        audio.play("targetBoom", { bypass: true, vol: 1 }); audio.play("boom", { bypass: true, vol: 0.9 }); audio.play("glitch", { bypass: true, vol: 0.9 });
        flash("#ffffff", 1, 260); glitchV = 1; rumble(1, 1, 900); S.vrMat.uniforms.uDanger.value = 0.5;
      }
      if (S.parts) S.parts.forEach(q => { if (!q.landed) { q.v.y -= 9.8 * dt; q.m.position.addScaledVector(q.v, dt); q.m.rotation.x += q.r.x * dt; q.m.rotation.y += q.r.y * dt; if (q.m.position.y <= 0.06) { q.m.position.y = 0.06; q.landed = true; q.v.set(0, 0, 0); q.base = q.m.position.clone(); } }
        else { q.m.visible = Math.random() > 0.08; if (Math.random() < 0.1) q.m.position.set(q.base.x + rnd(-0.08, 0.08), 0.06 + Math.random() * 0.07, q.base.z + rnd(-0.08, 0.08)); } });
      if (E.boom) { S.vrMat.uniforms.uDanger.value = Math.max(0.12, S.vrMat.uniforms.uDanger.value - dt * 0.15); if (Math.random() < 0.012) audio.play("glitch", { bypass: true, vol: rnd(0.15, 0.35) }); }
      glitchV = E.boom ? Math.max(glitchV * Math.exp(-5 * dt), 0.16 + (Math.random() < 0.05 ? 0.4 : 0)) : Math.max(glitchV * Math.exp(-6 * dt), u > HIT ? 0.1 + (Math.random() < 0.06 ? 0.5 : 0) : 0.05);
      gp.rumT -= dt; if (gp.rumT <= 0 && u > LUNGE && u < BOOM) { gp.rumT = 0.12; rumble(0.4 + 0.4 * Math.random(), 0.4, 160); }
    }
    for (let i = S.shards.length - 1; i >= 0; i--) { const q = S.shards[i]; q.life -= dt; q.v.y -= 6 * dt; q.m.position.addScaledVector(q.v, dt); q.m.rotation.x += q.r.x * dt; q.m.rotation.y += q.r.y * dt; q.m.scale.multiplyScalar(1 - 0.5 * dt); if (q.life <= 0) { scene.remove(q.m); S.shards.splice(i, 1); } }

    // ---- his hands: to his eyes, then onto the headset, which comes off ----
    if (u >= HANDS) {
      H.g.visible = u < SW + 6.2;
      const eyes = ss(HANDS, HANDS + 0.8), grip = ss(SW - 0.2, SW + 0.1), lift = ss(SW + 0.1, SW + 1.2), floor = ss(SW + 1.2, SW + 2.2), stand = ss(SW + 3.4, SW + 5.8);
      const rub = u < SW ? Math.sin(u * 16) * 0.008 * eyes : 0;
      const gx = 0.21, gy = -0.12 + 0.58 * lift, gz = -0.19 + 0.08 * lift;
      const hx = lerp(0.05, gx, grip), hy = lerp(lerp(-0.55, 0.0, eyes) + rub, gy, grip), hz = lerp(-0.15, gz, grip);
      const k = floor;   // 0: hands up at the face, 1: flat on the floor
      const fx = lerp(hx, 0.2, k), fy = lerp(hy, -0.27 - 0.6 * stand, k), fz = lerp(hz, -0.5, k), curl = lerp(lerp(0.15, 0.9, grip), 0.25, k);
      setHand(H.L, -fx, fy, fz, k, curl); setHand(H.R, fx, fy, fz, k, curl);
      // the headset: it flickers into being as the world fails, then he lifts it up off his face
      V.g.visible = u > SW - 0.15 && u < SW + 1.3 && (u > SW || Math.random() > 0.4);
      V.g.position.set(0, 0.58 * lift, 0.08 * lift); V.g.rotation.x = 0.7 * lift;
      if (u >= SW + 0.15 && !E.drop) { E.drop = true; audio.play("headset", { bypass: true, vol: 0.7 }); }
      if (u >= SW + 1.0 && !E.drop2) { E.drop2 = true; S.dropG.visible = true; S.dropT = 0; S.dropG.position.set(PLAYER_AT.x + 0.1, DOME.y + 1.0, PLAYER_AT.z + 0.55); }
      if (S.dropG.visible) { S.dropT += dt; const y = Math.max(DOME.y + 0.06, DOME.y + 1.0 - 7 * S.dropT * S.dropT); S.dropG.position.y = y; S.dropG.rotation.set(0.6 * Math.min(1, S.dropT * 3), 0.5, 0.2); }
    }
    // ---- the real room: on his back, then on all fours, then on his feet ----
    if (u >= SW) {
      const r = u - SW, down = ss(SW + 0.4, SW + 1.7), stand = ss(SW + 3.4, SW + 5.8);
      const y = DOME.y + lerp(lerp(0.32, 0.62, down), 1.65, stand) + (stand < 1 ? 0.03 * Math.sin(u * 2.4) * (1 - stand) : 0.02 * Math.sin(u * 0.9));
      const pitch = lerp(lerp(1.0, -0.75, down), 0.27, stand), sway = 0.025 * Math.sin(u * 2.4) * (1 - stand);
      camera.position.set(sway, y, PLAYER_AT.z + 0.4 * stand); camera.rotation.set(pitch, Math.PI + 0.05 * Math.sin(u * 0.8) * stand, 0.03 * Math.sin(u * 2.4) * (1 - stand));
      camera.fov = lerp(camera.fov, 74 - 12 * stand, 1 - Math.exp(-6 * dt)); camera.updateProjectionMatrix();
      glitchV = Math.max(glitchV * Math.exp(-4 * dt), 0);
      S.hbT = (S.hbT || 0) - dt; if (S.hbT <= 0 && stand < 0.6) { S.hbT = 0.85; audio.play("heart", { bypass: true, vol: 0.5 * (1 - stand) }); }
      const mg = document.getElementById("msg"); if (r >= 6.4) { mg.textContent = "FIND A WAY OUT"; mg.className = "on"; }
    }
  }

  // ---------- the mansion: a stealth floor ----------
  // The rifle is empty. A stun gun on a table in the foyer works on one agent at a time, from arm's length, and takes ten seconds to charge.
  // The guard in the corridor is the first one down; his visor shows every patrol through the walls, with the cone each one can see you in.
  // Chandelier light shows you up and the gaps between pools hide you, so the cone an agent sees you in shrinks when you are in the dark.
  let f4 = null;
  const MAN = { S: 2.2, N: 37, C: 18, WH: 3.8, LIT: 15, DARK: 6.5, CHARGE: 2 };
  const stunUI = { made: false };
  function mansionUI() {
    if (stunUI.made) return; stunUI.made = true;
    const st = document.createElement("style");
    st.textContent = `#stunRow{display:none}body.stun #stunRow{display:block}#stun{background:#7fe0ff;transform-origin:left}
      #visor{position:fixed;inset:0;z-index:4;pointer-events:none;opacity:0;transition:opacity .5s;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(2,18,10,.55) 100%);box-shadow:inset 0 0 0 2px rgba(93,255,154,.18)}
      body.visor #visor{opacity:1}#visor::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(93,255,154,.05) 0 1px,transparent 1px 4px)}
      #hide{position:fixed;inset:0;z-index:3;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 35%,rgba(0,0,0,.6) 100%);transition:opacity .3s}
      #win{position:fixed;inset:0;z-index:8;display:block;opacity:0;pointer-events:none;transition:opacity .45s;font:13px -apple-system,"SF Pro Text","Helvetica Neue",system-ui,sans-serif;color:#fff;user-select:none;overflow:hidden;cursor:default}
      #win.show{opacity:1;pointer-events:auto}
      #win .wall{position:absolute;inset:0;background:radial-gradient(900px 620px at 16% 108%,#ff8a5c 0,rgba(255,138,92,0) 62%),radial-gradient(800px 560px at 88% 6%,#8d6bff 0,rgba(141,107,255,0) 58%),linear-gradient(158deg,#15184f,#4c2f9a 42%,#c24e86 78%,#ff9d6a)}
      #win .mb{position:absolute;left:0;right:0;top:0;height:28px;background:rgba(30,26,52,.32);backdrop-filter:blur(18px);display:flex;align-items:center;gap:18px;padding:0 14px;font-size:13px;text-shadow:0 1px 2px #0005}
      #win .mb svg{width:13px;height:16px;fill:#fff;cursor:pointer}#win .mb b{font-weight:700}#win .mb .r{margin-left:auto;display:flex;gap:14px;align-items:center}
      #wamenu{position:absolute;left:8px;top:28px;min-width:190px;background:rgba(40,36,64,.82);backdrop-filter:blur(24px);border-radius:8px;padding:5px;display:none;box-shadow:0 10px 30px #0007;border:1px solid rgba(255,255,255,.12)}
      #wamenu.show{display:block}#wamenu div{padding:5px 12px;border-radius:5px;cursor:default;font-size:13px}#wamenu div:hover{background:#2f7bff}
      #win .icons{position:absolute;right:14px;top:42px;display:flex;flex-direction:column;gap:10px;align-items:center}
      #win .ico{position:relative;width:92px;text-align:center;font-size:12px;line-height:1.25;text-shadow:0 1px 3px #000b}
      #win .ico svg{width:56px;height:56px;display:block;margin:0 auto 3px;padding:2px;border-radius:8px}#win .ico span{display:inline-block;padding:1px 6px;border-radius:5px;word-break:break-all}
      #win .ico.sel svg{background:rgba(255,255,255,.22)}#win .ico.sel span{background:#2f7bff}
      #win .ico.done::after{content:"✓";position:absolute;right:14px;top:0;width:18px;height:18px;border-radius:50%;background:#30d158;color:#fff;font-size:12px;line-height:18px;text-shadow:none}
      #win .dock{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);height:68px;padding:7px 10px;border-radius:20px;background:rgba(255,255,255,.2);border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(22px);display:flex;gap:10px;align-items:center}
      #win .dock i{display:block;width:54px;height:54px;border-radius:13px;box-shadow:0 2px 6px #0005;position:relative}
      #win .dk1{background:linear-gradient(90deg,#3c9bff 50%,#e0f0ff 50%)}#win .dk1::after{content:"‿";position:absolute;inset:0;display:grid;place-content:center;font-style:normal;font-size:26px;color:#10253d}
      #win .dk2{background:linear-gradient(145deg,#9aa3b5,#4a5164)}#win .dk3{background:linear-gradient(#ffd75a 26%,#fff6cf 26%)}
      #win .dk4{background:#15171c}#win .dk4::after{content:">_";position:absolute;left:9px;top:12px;color:#7dff9b;font:700 16px ui-monospace,Menlo,monospace}
      #win .dk5{background:rgba(255,255,255,.28)}
      #win .wnd{position:absolute;display:none;flex-direction:column;background:rgba(248,248,250,.97);color:#1d1d1f;border-radius:10px;box-shadow:0 22px 60px #000b,0 0 0 1px rgba(0,0,0,.35);overflow:hidden}#win .wnd.show{display:flex}
      #win .tb{height:38px;flex:none;display:flex;align-items:center;padding:0 13px;gap:8px;background:linear-gradient(#ececee,#dcdce0);border-bottom:1px solid #c6c6ca;font-size:13px;font-weight:600;color:#3a3a3d;position:relative}
      #win .tb .tl{display:flex;gap:8px}#win .tb .tl i{width:12px;height:12px;border-radius:50%;display:block}#win .tl i:nth-child(1){background:#ff5f57}#win .tl i:nth-child(2){background:#febc2e}#win .tl i:nth-child(3){background:#28c840}
      #win .tb .ttl{position:absolute;left:0;right:0;text-align:center;pointer-events:none}
      #wexp{left:15vw;top:10vh;width:min(660px,70vw);height:min(390px,56vh)}
      #wexp .mn{flex:1;display:flex;min-height:0}
      #wexp .sd{width:150px;flex:none;background:rgba(228,228,234,.9);border-right:1px solid #cfcfd4;padding:10px 8px;font-size:12px;color:#4a4a50}
      #wexp .sd h6{margin:8px 6px 4px;font-size:10px;letter-spacing:.04em;color:#8a8a92;font-weight:600}#wexp .sd div{padding:4px 8px;border-radius:5px}#wexp .sd div.on{background:#cfcfd8;color:#111}
      #wexp .bd{flex:1;overflow:auto;padding:8px 14px;font-size:12px}
      #wexp .hd,#wexp .rw{display:grid;grid-template-columns:2.3fr 1.5fr .9fr 1.4fr;gap:8px;padding:5px 6px}#wexp .hd{color:#8a8a92;border-bottom:1px solid #e4e4e8}#wexp .rw:nth-child(odd){background:#f1f1f4}
      #wexp .rw svg{width:16px;height:16px;vertical-align:-3px;margin-right:6px}
      #wexp .em{color:#9a9aa2;text-align:center;padding:60px 0}
      #wexp .cap{padding:6px 6px;color:#8a8a92;font-size:11px}#wexp .cap i{display:inline-block;width:160px;height:6px;background:#dcdce0;border-radius:3px;vertical-align:middle;margin-left:8px}#wexp .cap i b{display:block;height:100%;background:#2f7bff;border-radius:3px}
      #win #wplayer{left:9vw;right:9vw;top:44px;bottom:100px;background:transparent;box-shadow:0 22px 60px #000b,0 0 0 1px rgba(0,0,0,.6)}
      #wplayer .tb{background:rgba(32,32,36,.96);color:#d8d8dc;border-bottom:1px solid #000}
      #wplayer .hole{flex:1;background:transparent}
      #wplayer .ctl{flex:none;height:44px;background:rgba(32,32,36,.96);color:#e8e8ec;display:flex;align-items:center;gap:14px;padding:0 16px;font-size:12px}
      #wplayer .sc{flex:1;height:4px;border-radius:2px;background:#5a5a60}#wplayer .sc i{display:block;height:100%;width:0;border-radius:2px;background:#e8e8ec}
      body.wplay #subs{bottom:170px !important}body.wplay #vcapA{left:calc(9vw + 16px);top:calc(44px + 52px);font-size:12px}
      #win.play #vcopy{display:block}
      #vcopy{display:none;position:absolute;right:calc(9vw + 16px);top:calc(44px + 52px);z-index:3;width:min(340px,70vw);background:rgba(246,246,248,.98);color:#1d1d1f;border-radius:12px;box-shadow:0 14px 40px #000a,0 0 0 1px rgba(0,0,0,.25);font:13px -apple-system,"SF Pro Text",system-ui,sans-serif;pointer-events:auto}
      #vcopy .t{padding:14px 16px 4px;font-weight:600}#vcopy .s{padding:0 16px;color:#6e6e73;font-size:12px}
      #vcopy .pb{margin:10px 16px 6px;height:6px;border-radius:3px;background:#d8d8dc;overflow:hidden}#vcopy .pb i{display:block;height:100%;width:0;background:#2f7bff}
      #vcopy .h{padding:6px 16px 14px;display:flex;justify-content:space-between;align-items:center;color:#6e6e73;font-size:11px}
      #vcopy button{font:inherit;font-size:12px;padding:3px 14px;border-radius:6px;border:1px solid #c6c6ca;background:#fff;color:#1d1d1f;cursor:pointer}
      #wtoast{position:absolute;right:12px;top:38px;width:min(320px,86vw);background:rgba(246,246,248,.9);color:#1d1d1f;backdrop-filter:blur(20px);border-radius:14px;padding:10px 14px;display:none;box-shadow:0 12px 34px #0008}
      #wtoast.show{display:block}#wtoast b{display:block;font-size:13px;margin-bottom:2px}#wtoast span{font-size:12px;color:#4a4a50}
      #vtag,#vtag2,#vtag3{position:fixed;z-index:5;pointer-events:none;display:none;border:1.5px solid #5dff9a;box-shadow:0 0 12px rgba(93,255,154,.45);font:700 13px ui-monospace,Menlo,monospace;letter-spacing:.14em;color:#5dff9a}
      #vtag3.bad{border-color:#ff4a5a;color:#ff4a5a;box-shadow:0 0 12px rgba(255,74,90,.5);animation:vbad .5s steps(2,jump-none) infinite}#vtag3.bad b{border-color:#ff4a5a;background:rgba(24,2,4,.9)}
      @keyframes vbad{50%{opacity:.55}}
      #vtag b,#vtag2 b,#vtag3 b{position:absolute;left:-1.5px;bottom:calc(100% + 4px);text-align:left;line-height:1.35;background:rgba(2,16,9,.88);border:1.5px solid #5dff9a;padding:3px 10px;white-space:nowrap;font-weight:700}
      #vtag.sc::after,#vtag2.sc::after,#vtag3.sc::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:#5dff9a;box-shadow:0 0 10px #5dff9a;animation:vscan .8s ease-in-out infinite}
      @keyframes vscan{0%{top:0}100%{top:calc(100% - 2px)}}
      #dprompt{position:fixed;left:50%;bottom:22vh;transform:translateX(-50%);z-index:7;pointer-events:none;display:none;font:700 clamp(18px,2.4vw,26px) ui-monospace,Menlo,monospace;letter-spacing:.2em;color:#eaffef;text-shadow:0 0 14px #000}#dprompt.on{display:block}
      #hov{position:fixed;z-index:7;pointer-events:none;display:none;background:rgba(8,14,11,.88);color:#eafff2;border:1px solid rgba(93,255,154,.45);padding:6px 11px;font:13px ui-monospace,Menlo,monospace;letter-spacing:.04em;transform:translate(16px,18px)}
      body.seatc,body.seatc *{cursor:default !important}body.seatc.hov,body.seatc.hov *{cursor:pointer !important}
      #doc{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-1.2deg);z-index:7;width:min(560px,90vw);background:#e8e0c6;color:#2a2418;padding:28px 32px;box-shadow:0 20px 60px #000a;display:none;font:16px/1.55 "Courier New",ui-monospace,monospace}
      #doc.show{display:block}#doc.hand{font:23px/1.4 "Bradley Hand","Segoe Script","Comic Sans MS",cursive;background:#efe8d0;transform:translate(-50%,-50%) rotate(1.4deg)}
      #doc h3{margin:0 0 14px;font:700 12px ui-monospace,Menlo,monospace;letter-spacing:.14em;border-bottom:1px solid rgba(42,36,24,.4);padding-bottom:8px}#doc .hint{margin-top:18px;font:11px ui-monospace,Menlo,monospace;opacity:.6;letter-spacing:.08em}
      #vcap{position:fixed;inset:0;z-index:5;pointer-events:none;display:none;color:#e9fff1;font:15px ui-monospace,Menlo,monospace}#vcap.on{display:block}#vcap.black{background:#000}
      #vcens{position:absolute;background:#000;display:none;box-shadow:0 0 0 2px #000}#vcens.on{display:block}#vcapA{white-space:pre-line;position:absolute;left:3vw;top:14vh;text-shadow:0 0 6px #000;letter-spacing:.06em}#vcapB{position:absolute;inset:0;display:grid;place-content:center;text-align:center;font-size:clamp(22px,3.4vw,44px);letter-spacing:.12em;white-space:pre-line}`;
    document.head.appendChild(st);
    const row = document.createElement("div"); row.className = "bar"; row.id = "stunRow"; row.innerHTML = '<b>STUN GUN</b><span><i id="stun"></i></span>'; $("bars").appendChild(row);
    ["visor", "hide", "win", "doc", "hov", "vtag", "vtag2", "vtag3"].forEach(id => { const d = document.createElement("div"); d.id = id; document.body.appendChild(d); });
    { const d = document.createElement("div"); d.id = "vcap"; d.innerHTML = '<div id="vcens"></div><div id="vcapA"></div><div id="vcapB"></div>'; document.body.appendChild(d); }
  }
  // ---------- gun parts: real profiles, not boxes ----------
  // Side profiles are extruded and bevelled with rounded corners, barrels and optics are lathed, cables are swept, and every part that shares a material is merged into
  // one mesh. The polymer carries a stipple bump so a grip catches the light like a grip.
  const polyTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"); x.fillStyle = "#777"; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const g = x.createRadialGradient(i * 16 + 8, j * 16 + 8, 0, i * 16 + 8, j * 16 + 8, 6); g.addColorStop(0, "#fff"); g.addColorStop(1, "#777"); x.fillStyle = g; x.fillRect(i * 16, j * 16, 16, 16); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(100, 100); t.anisotropy = 4; return t; })();
  const polyMat = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.7, metalness: 0.05, bumpMap: polyTex, bumpScale: 1.4 });
  const rubMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.95, metalness: 0, bumpMap: polyTex, bumpScale: 2.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x040506, roughness: 0.55, metalness: 0.3 });
  const gNI = g => (g.index ? g.toNonIndexed() : g);
  const gMerge = list => mergeGeometries(list.map(gNI));
  const rp = (pts, rad) => { const sh = new THREE.Shape(), n = pts.length;   // a polygon with its corners rounded off
    for (let i = 0; i < n; i++) { const q = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], la = Math.hypot(a[0] - q[0], a[1] - q[1]), lb = Math.hypot(b[0] - q[0], b[1] - q[1]), ta = Math.min(rad / la, 0.45), tb = Math.min(rad / lb, 0.45);
      const A = [q[0] + (a[0] - q[0]) * ta, q[1] + (a[1] - q[1]) * ta], B = [q[0] + (b[0] - q[0]) * tb, q[1] + (b[1] - q[1]) * tb];
      if (i === 0) sh.moveTo(A[0], A[1]); else sh.lineTo(A[0], A[1]); sh.quadraticCurveTo(q[0], q[1], B[0], B[1]); }
    sh.closePath(); return sh; };
  const sideG = (pts, w, x = 0, rad = 0.006, b = 0.0025) => { const g = new THREE.ExtrudeGeometry(rp(pts, rad), { depth: Math.max(0.001, w - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 5 });   // pts are [z, y]; w is the width in x
    g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(-Math.PI / 2); g.translate(x, 0, 0); return g; };
  const rboxG = (w, h, d, r, x, y, z) => { const dd = Math.max(0.001, d - 0.003), g = new THREE.ExtrudeGeometry(rp([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], r), { depth: dd, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 1, curveSegments: 4 }); g.translate(x, y, z - dd / 2); return g; };
  const outward = prof => (prof[0][1] > prof[prof.length - 1][1] ? prof.slice().reverse() : prof);   // a lathe faces outward only when its profile runs low to high
  const latheG = (prof, x, y, z, seg = 24) => { const g = new THREE.LatheGeometry(outward(prof).map(([r, t]) => new THREE.Vector2(r, t)), seg); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };   // [radius, z] along the barrel axis
  const latheXG = (prof, x, y, z, seg = 16) => { const g = new THREE.LatheGeometry(outward(prof).map(([r, t]) => new THREE.Vector2(r, t)), seg); g.rotateZ(-Math.PI / 2); g.translate(x, y, z); return g; };   // [radius, x] across the gun
  const tubeG = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 20, r, 8);
  const discG = (r, x, y, z, front = true) => { const g = new THREE.CircleGeometry(r, 14); if (front) g.rotateY(Math.PI); g.translate(x, y, z); return g; };
  const meshOf = (list, mat, par) => { const m = new THREE.Mesh(gMerge(list), mat); m.frustumCulled = false; par.add(m); return m; };
  // The stun gun: a Taser-style pistol. Black stippled body and grip, a yellow cartridge bay with two probes, a battery pack under the grip, a trigger guard, a lit charge strip on top.
  function stunGunModel() {
    // A conducted-energy weapon in the shape everyone knows: a chunky yellow body, a black cartridge wedge on the nose that drops below the body, two probe ports and a laser window in
    // its face, a closed trigger guard, a safety lever, black rubber panels on a yellow grip, a charge-light window on the spine, and a black battery pack at the heel.
    const g = new THREE.Group(), yel = new THREE.MeshStandardMaterial({ color: 0xc99a14, roughness: 0.85, metalness: 0, envMapIntensity: 0.15, bumpMap: polyTex, bumpScale: 0.5 }), st = new THREE.MeshStandardMaterial({ color: 0x8e969c, roughness: 0.45, metalness: 0.8, envMapIntensity: 0.6 }),
      bat = new THREE.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.45, metalness: 0.7 }), red = new THREE.MeshStandardMaterial({ color: 0xd02a1c, roughness: 0.4, metalness: 0.05 }),
      lens = new THREE.MeshStandardMaterial({ color: 0x300808, roughness: 0.05, metalness: 0.3, emissive: 0xb01010, emissiveIntensity: 0.9 });
    meshOf([sideG([[-0.125, 0.046], [0.045, 0.046], [0.088, 0.037], [0.104, 0.012], [0.1, -0.006], [0.04, -0.016], [-0.125, -0.016]], 0.052, 0, 0.013),
      sideG([[0.03, -0.01], [0.092, -0.01], [0.1, -0.06], [0.112, -0.14], [0.058, -0.146], [0.04, -0.08]], 0.04, 0, 0.011)], yel, g);   // the body and the grip, one yellow shell
    meshOf([sideG([[0.0345, -0.03], [0.085, -0.03], [0.094, -0.065], [0.105, -0.132], [0.062, -0.138], [0.046, -0.08]], 0.0032, 0.0212, 0.01, 0.001), sideG([[0.0345, -0.03], [0.085, -0.03], [0.094, -0.065], [0.105, -0.132], [0.062, -0.138], [0.046, -0.08]], 0.0032, -0.0212, 0.01, 0.001)], rubMat, g);   // black rubber panels on both sides of the grip
    { const gr = []; for (const t of [0.12, 0.36, 0.6, 0.84]) { const bg = new THREE.BoxGeometry(0.0406, 0.0026, 0.007); bg.rotateX(-0.27); bg.translate(0, -0.08 - 0.066 * t, 0.04 + 0.018 * t - 0.0006); gr.push(bg); } meshOf(gr, darkMat, g); }   // finger grooves down the front strap
    meshOf([sideG([[-0.12, 0.044], [-0.205, 0.044], [-0.219, 0.03], [-0.219, -0.036], [-0.15, -0.036], [-0.12, -0.02]], 0.05, 0, 0.008), rboxG(0.0036, 0.006, 0.004, 0.001, 0, 0.0475, -0.2), rboxG(0.003, 0.005, 0.004, 0.001, -0.007, 0.0495, 0.09), rboxG(0.003, 0.005, 0.004, 0.001, 0.007, 0.0495, 0.09)], polyMat, g);   // the cartridge wedge, front and rear sights
    meshOf([rboxG(0.011, 0.0016, 0.13, 0.0008, 0, 0.0473, -0.02), rboxG(0.0016, 0.0022, 0.2, 0.0008, -0.0261, 0.014, 0.0), rboxG(0.0016, 0.0022, 0.2, 0.0008, 0.0261, 0.014, 0.0),
      discG(0.0086, -0.0155, 0.017, -0.2194), discG(0.0086, 0.0155, 0.017, -0.2194), rboxG(0.014, 0.003, 0.09, 0.0015, 0, 0.0466, 0.03)], darkMat, g);   // the spine stripe, seam lines, the two probe ports, the charge-light window
    meshOf([-1, 1].map(sd => { const t = new THREE.TorusGeometry(0.0098, 0.0024, 8, 20); t.translate(sd * 0.0155, 0.017, -0.2196); return t; }).concat([-1, 1].map(sd => latheG([[0.0032, -0.2186], [0.0024, -0.228], [0.0008, -0.2335], [0, -0.234]], sd * 0.0155, 0.017, 0, 10))), st, g);   // steel rings round the ports, and a short contact in each
    meshOf([tubeG([[0, -0.016, -0.045], [0, -0.04, -0.046], [0, -0.056, -0.012], [0, -0.05, 0.026], [0, -0.016, 0.038]], 0.0036)], yel, g);   // a closed, rounded trigger guard
    meshOf([sideG([[0.0, -0.014], [0.011, -0.014], [0.007, -0.046], [-0.004, -0.044]], 0.007, 0, 0.002, 0.001), rboxG(0.006, 0.014, 0.03, 0.002, -0.0285, 0.03, 0.04)], polyMat, g);   // the trigger, and the safety lever
    meshOf([discG(0.0034, -0.0316, 0.036, 0.057)], red, g);   // the safety's red mark
    meshOf([rboxG(0.044, 0.014, 0.075, 0.005, 0, -0.1465, 0.085)], bat, g);   // the battery pack
    meshOf([rboxG(0.022, 0.0075, 0.004, 0.001, 0, -0.024, -0.2196)], lens, g);   // the laser window, low on the face
    { const rb = []; for (let k = 0; k < 5; k++) rb.push(rboxG(0.046, 0.0024, 0.008, 0.001, 0, -0.1535, 0.056 + k * 0.0145)); meshOf(rb, darkMat, g); }   // ribs on the battery pack
    { const lan = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0016, 6, 16), st); lan.position.set(0, -0.153, 0.125); lan.rotation.y = Math.PI / 2; g.add(lan); }
    const arc = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.004, 0.004), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 3, 4), toneMapped: false, transparent: true, opacity: 0 }));
    arc.position.set(0, 0.017, -0.236); arc.frustumCulled = false; g.add(arc);
    const leds = []; for (let i = 0; i < 4; i++) { const m = new THREE.MeshBasicMaterial({ color: 0x103038, toneMapped: false }), l = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.002, 0.012), m); l.position.set(0, 0.0479, 0.0 + i * 0.02); l.frustumCulled = false; g.add(l); leds.push(m); }
    return { g, arc, leds };
  }
  // The stun gun in his hand.
  const SG = { g: null, kick: 0, leds: [] };
  { const sm = stunGunModel(); SG.g = sm.g; SG.arc = sm.arc; SG.leds = sm.leds;
    SG.g.position.set(0, -0.09, -0.43); SG.g.rotation.x = 0.04; SG.g.visible = false; camera.add(SG.g); }

  function buildMansion() {
    const { S, N, C, WH } = MAN, add = m => { levelGroup.add(m); return m; }, tw = x => (x - C) * S, rn = (a, b) => a + Math.random() * (b - a);
    scene.fog = new THREE.FogExp2(0x150a06, 0.032); scene.background = new THREE.Color(0x150a06);
    scene.environmentIntensity = 0.1; renderer.toneMappingExposure = 1.05;
    mansionUI();

    // ---- plan ----
    const grid = Array.from({ length: N }, () => Array(N).fill(1));
    const carve = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y][x] = 0; };
    carve(17, 25, 19, 35);                                   // the long hall you start in
    carve(10, 8, 26, 24);                                    // the big square room
    carve(15, 2, 21, 6); carve(18, 7, 18, 7);                // ??? 's office, and its door
    const ng = grid.map(r => r.slice());                     // what the agents can walk through: the plan, minus furniture
    for (let y = 2; y <= 7; y++) for (let x = 15; x <= 21; x++) ng[y][x] = 1;   // the office and its door are shut to them
    const near = (x, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = x + i, b = y + j; if (a >= 0 && b >= 0 && a < N && b < N && !grid[b][a]) return true; } return false; };

    // ---- navigation ----
    let open = [];   // where they wander: the big room only, filled in once the furniture is down. The hall is only ever entered in a chase.
    const tileOf = (x, z) => [clamp(Math.round(x / S) + C, 0, N - 1), clamp(Math.round(z / S) + C, 0, N - 1)];
    const nearestOpen = (c, d) => { if (!ng[d][c]) return [c, d]; for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const a = c + dx, b = d + dy; if (a >= 0 && b >= 0 && a < N && b < N && !ng[b][a]) return [a, b]; } return [c, d]; };
    nav = {
      randomTile() { const [x, y] = open[Math.floor(Math.random() * open.length)]; return { x: tw(x), z: tw(y) }; },
      randomNear(px, pz, r) { for (let k = 0; k < 40; k++) { const [x, y] = open[Math.floor(Math.random() * open.length)]; if (Math.hypot(tw(x) - px, tw(y) - pz) < r) return { x: tw(x), z: tw(y) }; } return nav.randomTile(); },
      path(sx, sz, gx, gz) {
        const [a, b] = nearestOpen(...tileOf(sx, sz)), [c, d] = nearestOpen(...tileOf(gx, gz)), key = (x, y) => y * N + x;
        if (a === c && b === d) return [{ x: gx, z: gz }];
        const prev = new Int16Array(N * N).fill(-2), q = [key(a, b)]; prev[key(a, b)] = -1;
        for (let h = 0; h < q.length; h++) {
          const cur = q[h], cx = cur % N, cy = (cur - cx) / N; if (cx === c && cy === d) break;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N || ng[ny][nx] || prev[key(nx, ny)] !== -2) continue; prev[key(nx, ny)] = cur; q.push(key(nx, ny)); }
        }
        const out = []; let cur = key(c, d); if (prev[cur] === -2) return out;
        while (cur !== -1 && cur !== key(a, b)) { const x = cur % N; out.push({ x: tw(x), z: tw((cur - x) / N) }); cur = prev[cur]; }
        return out.reverse();
      }
    };

    // ---- textures ----
    const cv = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };
    const [wc, wx] = cv(256, 442);   // red damask over wood panelling, a gold rail between
    wx.fillStyle = "#5c1016"; wx.fillRect(0, 0, 256, 442);
    for (let y = -32; y < 300; y += 64) for (let x = -32; x < 288; x += 64) for (const o of [0, 32]) {
      const cx = x + o, cy = y + o; wx.strokeStyle = "rgba(150,40,48,.55)"; wx.lineWidth = 2.4; wx.beginPath(); wx.moveTo(cx, cy - 26); wx.lineTo(cx + 18, cy); wx.lineTo(cx, cy + 26); wx.lineTo(cx - 18, cy); wx.closePath(); wx.stroke();
      wx.fillStyle = "rgba(120,26,34,.75)"; wx.beginPath(); wx.arc(cx, cy, 6, 0, 7); wx.fill();
    }
    const rail = 292; wx.fillStyle = "#3a200f"; wx.fillRect(0, rail, 256, 150);
    for (let p = 0; p < 4; p++) { const px = p * 64; wx.fillStyle = p % 2 ? "#4a2915" : "#44250f"; wx.fillRect(px + 2, rail + 14, 60, 114); wx.strokeStyle = "rgba(0,0,0,.45)"; wx.lineWidth = 3; wx.strokeRect(px + 8, rail + 22, 48, 98);
      for (let k = 0; k < 24; k++) { wx.fillStyle = `rgba(0,0,0,${rn(0.03, 0.12)})`; wx.fillRect(px + rn(4, 58), rail + 14, 1.2, 114); } }
    wx.fillStyle = "#b8964a"; wx.fillRect(0, rail - 3, 256, 7); wx.fillStyle = "#2a160a"; wx.fillRect(0, 428, 256, 14);
    const wallTex = canvasTex(wc);
    const [fc, fx] = cv(512, 512);   // boards
    for (let p = 0; p < 8; p++) { const x = p * 64; let y = -rn(0, 200); while (y < 512) { const L = rn(160, 340), g = Math.floor(rn(0, 4)); fx.fillStyle = ["#4d2c16", "#55321a", "#46280f", "#5a3a20"][g]; fx.fillRect(x, y, 62, L - 2);
      for (let k = 0; k < 14; k++) { fx.fillStyle = `rgba(20,8,0,${rn(0.05, 0.16)})`; fx.fillRect(x + rn(2, 60), y, rn(0.6, 1.6), L - 2); } fx.fillStyle = "rgba(0,0,0,.55)"; fx.fillRect(x, y + L - 3, 64, 3); y += L; }
      fx.fillStyle = "rgba(0,0,0,.6)"; fx.fillRect(x + 62, 0, 2, 512); }
    const floorTex = canvasTex(fc); floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set((N * S) / 4.4, (N * S) / 4.4);
    const [rc, rx_] = cv(256, 256);  // rug
    rx_.fillStyle = "#6a1219"; rx_.fillRect(0, 0, 256, 256); rx_.strokeStyle = "#c9a24a"; rx_.lineWidth = 6; rx_.strokeRect(12, 12, 232, 232); rx_.lineWidth = 2; rx_.strokeRect(24, 24, 208, 208);
    rx_.fillStyle = "rgba(201,162,74,.5)"; rx_.beginPath(); rx_.moveTo(128, 70); rx_.lineTo(186, 128); rx_.lineTo(128, 186); rx_.lineTo(70, 128); rx_.closePath(); rx_.fill();
    const rugTex = canvasTex(rc);

    // ---- shell: walls (only the ones you could ever see), floor, ceiling, rugs ----
    const wallM = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.78, metalness: 0.02 });
    const wallList = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (grid[y][x] && near(x, y)) wallList.push([x, y]);
    const dm = new THREE.Object3D(), wall = new THREE.InstancedMesh(new THREE.BoxGeometry(S, WH, S), wallM, wallList.length);
    wallList.forEach(([x, y], i) => { dm.position.set(tw(x), WH / 2, tw(y)); dm.updateMatrix(); wall.setMatrixAt(i, dm.matrix); });
    add(wall); blockers.push(wall);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {   // collision: runs of wall merged into one box
      if (!(grid[y][x] && near(x, y))) continue; let x2 = x; while (x2 + 1 < N && grid[y][x2 + 1] && near(x2 + 1, y)) x2++;
      boxes.push({ x: (tw(x) + tw(x2)) / 2, z: tw(y), hx: ((x2 - x + 1) * S) / 2, hz: S / 2 }); x = x2;
    }
    floor = new THREE.Mesh(new THREE.PlaneGeometry(N * S, N * S), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42, metalness: 0.08 })); floor.rotation.x = -Math.PI / 2; add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(N * S, N * S), new THREE.MeshStandardMaterial({ color: 0x24140c, roughness: 0.9 })); ceil.rotation.x = Math.PI / 2; ceil.position.y = WH; add(ceil);
    const rug = (x0, y0, x1, y1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry((x1 - x0 + 1) * S - 0.8, (y1 - y0 + 1) * S - 0.8), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.95 })); m.rotation.x = -Math.PI / 2; m.position.set((tw(x0) + tw(x1)) / 2, 0.012, (tw(y0) + tw(y1)) / 2); add(m); };
    rug(18, 25, 18, 35); rug(14, 12, 22, 20); rug(16, 3, 20, 5);
    add(new THREE.HemisphereLight(0x6a3a22, 0x120805, 0.75));

    // ---- furniture: boxes you collide with; the tall ones also stop sight ----
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2113, roughness: 0.5, metalness: 0.08 }), darkW = new THREE.MeshStandardMaterial({ color: 0x24130a, roughness: 0.55 }), velvet = new THREE.MeshStandardMaterial({ color: 0x6a1219, roughness: 0.9 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.7 }), tin = new THREE.MeshStandardMaterial({ color: 0x4a4f50, roughness: 0.45, metalness: 0.7 });
    const obst = (x0, y0, x1, y1, h, mat, tall, pad = 0.3) => {
      const w = (x1 - x0 + 1) * S - pad, d = (y1 - y0 + 1) * S - pad, cx = (tw(x0) + tw(x1)) / 2, cz = (tw(y0) + tw(y1)) / 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(cx, h / 2, cz); add(m); boxes.push({ x: cx, z: cz, hx: w / 2, hz: d / 2 }); if (tall) blockers.push(m);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) ng[y][x] = 1; return m;
    };
    const pillar = (x, y) => { const cx = tw(x), cz = tw(y), m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, WH, 14), darkW); m.position.set(cx, WH / 2, cz); add(m);
      [0.1, WH - 0.1].forEach(yy => { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.2, 14), goldMat); c.position.set(cx, yy, cz); add(c); });
      boxes.push({ x: cx, z: cz, hx: 0.5, hz: 0.5 }); blockers.push(m); ng[y][x] = 1; };
    const bin = (x, y) => { const cx = tw(x), cz = tw(y), g = new THREE.Group(); g.position.set(cx, 0, cz); add(g);   // a tall steel waste bin: tall enough to stand behind
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.85, 14), tin); b.position.y = 0.925; g.add(b);
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 14), darkW); l.position.y = 1.9; g.add(l);
      for (const yy of [0.5, 1.3]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.02, 6, 20), darkW); r.rotation.x = Math.PI / 2; r.position.y = yy; g.add(r); }
      boxes.push({ x: cx, z: cz, hx: 0.45, hz: 0.45 }); blockers.push(b); ng[y][x] = 1; };
    // the big room: pillars and wardrobes round the edge, bins in the corners, statues. The middle stays open.
    [[12, 10], [16, 10], [20, 10], [24, 10], [12, 22], [16, 22], [20, 22], [24, 22], [11, 13], [11, 19], [25, 13], [25, 19]].forEach(([x, y]) => pillar(x, y));
    [[11, 8, 12, 8], [24, 8, 25, 8], [10, 11, 10, 12], [10, 20, 10, 21], [26, 11, 26, 12], [26, 20, 26, 21], [11, 24, 12, 24], [24, 24, 25, 24]].forEach(([a, b, c, d]) => obst(a, b, c, d, 2.9, darkW, true, 0.25));
    [[10, 9], [26, 9], [10, 23], [26, 23], [10, 14], [26, 18], [15, 9], [21, 9], [15, 23], [21, 23], [14, 24], [22, 24]].forEach(([x, y]) => bin(x, y));
    [[13, 9], [23, 9], [13, 23], [23, 23]].forEach(([x, y]) => obst(x, y, x, y, 2.4, stone, true, 0.9));   // marble statues
    // freestanding cover between the edge and the middle: folding screens, potted palms, a second ring of bins
    const leaf = new THREE.MeshStandardMaterial({ color: 0x1c3a1e, roughness: 0.9 });
    [[13, 15, 13, 16], [23, 15, 23, 16], [15, 11, 16, 11], [20, 11, 21, 11], [15, 21, 16, 21], [20, 21, 21, 21]].forEach(([a, b, c, d]) => obst(a, b, c, d, 2.3, wood, true, 0.5));
    [[12, 12], [24, 12], [12, 20], [24, 20], [14, 10], [22, 10], [14, 22], [22, 22]].forEach(([x, y]) => obst(x, y, x, y, 2.2, leaf, true, 0.9));
    [[12, 15], [24, 17], [18, 22], [18, 10]].forEach(([x, y]) => bin(x, y));
    // the hall: a console by the wall near the start, and the table with the stun gun
    const tbl = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.78, 1.5), wood); tbl.position.set(-2.8, 0.39, tw(34)); add(tbl); boxes.push({ x: -2.8, z: tw(34), hx: 0.4, hz: 0.75 });
    // the office: a desk with space behind it, a monitor that is off, a chair, bookcases
    const wallZ = tw(1) + S / 2, dkz = wallZ + 0.9 + 0.625;
    const desk = new THREE.Group(); desk.position.set(0, 0, dkz); desk.scale.set(1.25, 1.4, 1.25); add(desk);
    const dbx = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); desk.add(q); return q; };
    dbx(2.3, 0.07, 1.0, 0, 0.745, 0, wood); dbx(0.55, 0.71, 0.9, -0.85, 0.355, 0, darkW); dbx(0.55, 0.71, 0.9, 0.85, 0.355, 0, darkW); dbx(1.15, 0.71, 0.04, 0, 0.355, -0.43, darkW); dbx(1.15, 0.71, 0.04, 0, 0.355, 0.43, darkW);   // solid all round: nothing to see through, the visor does that 
    placeProp("office_desk", { x: 0, y: 0, z: dkz, L: 2.9, ry: 0, onload: () => desk.children.slice(0, 5).forEach(c => (c.visible = false)) });   // his real desk, over the old boxes
    const dark = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.12, metalness: 0.7 });
    const scrn = new THREE.Mesh(imacScreenGeo(), dark), monHit = [scrn]; scrn.material.side = THREE.DoubleSide;   // the monitor is an iMac now; its glass is this quad, off until you sit down
    placeProp("apple_imac", { parent: desk, x: 0, y: 0.8, z: -0.15, L: 0.86, ry: Math.PI, onload: m => { const f = imacFront(m); if (f) f.add(scrn); m.traverse(q => { if (q.isMesh) monHit.push(q); }); } });
    dbx(0.5, 0.018, 0.16, 0, 0.79, 0.22, darkW);
    const MAT = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
    const DI = {};   // the things on the desk you can take
    { const paper = (w, d, x, z, ry, y, c) => { const q = dbx(w, 0.012, d, x, y, z, MAT(c)); q.rotation.y = ry; return q; };
      DI.n1 = [paper(0.3, 0.4, -0.64, 0.08, 0.18, 0.79, 0xdcd4bc), paper(0.28, 0.38, -0.62, 0.1, -0.06, 0.802, 0xe9e3cf)];   // development log
      DI.n2 = [paper(0.26, 0.34, -0.36, 0.3, -0.24, 0.79, 0xe6dfc9), paper(0.25, 0.33, -0.35, 0.3, 0.05, 0.802, 0xf0ead6)];   // containment log
      DI.n3 = [(() => { const q = dbx(0.26, 0.025, 0.34, 0.64, 0.795, 0.2, MAT(0x5a1218)); q.rotation.y = -0.2; return q; })()];   // a notebook
      DI.n4 = [(() => { const q = dbx(0.1, 0.1, 0.004, 0.3, 1.0, -0.05, MAT(0xf2d84a)); q.rotation.z = 0.08; return q; })()];   // a note taped to the monitor
      var tower = dbx(0.2, 0.46, 0.4, 0.95, 1.01, -0.12, MAT(0x1b1e24, { metalness: 0.5, roughness: 0.4 }));   // the computer
      dbx(0.05, 0.014, 0.01, 0.95, 0.9, 0.083, MAT(0x000000)); dbx(0.012, 0.012, 0.006, 0.9, 1.2, 0.082, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.6, 0.6), toneMapped: false }));
      var usb = dbx(0.034, 0.014, 0.07, 0.95, 0.9, 0.118, MAT(0xcfd6de, { metalness: 0.6, roughness: 0.3 })); usb.visible = false;   // your own drive, once you plug it in
      const cvHi = (w, h, k) => { const [c, x] = cv(w * k, h * k); x.scale(k, k); x.imageSmoothingQuality = "high"; return [c, x]; };   // same 160x90 drawing coordinates, 6x the pixels, so the monitor text and edges stay sharp up close
      const [sc_, sx_] = cvHi(160, 90, 6); const gr = sx_.createLinearGradient(0, 0, 160, 90); gr.addColorStop(0, "#1b1f5a"); gr.addColorStop(0.5, "#6a3aa8"); gr.addColorStop(1, "#ff9d6a"); sx_.fillStyle = gr; sx_.fillRect(0, 0, 160, 90); sx_.fillStyle = "rgba(255,255,255,.35)"; sx_.fillRect(0, 0, 160, 5); sx_.fillStyle = "#fff"; sx_.fillRect(5, 1.5, 3, 2); sx_.fillStyle = "rgba(255,255,255,.4)"; sx_.fillRect(48, 78, 64, 9); sx_.fillStyle = "#e8f0ff"; for (let i = 0; i < 4; i++) sx_.fillRect(138, 12 + i * 16, 14, 12);
      var scrOn = new THREE.MeshBasicMaterial({ map: canvasTex(sc_), toneMapped: false }), scrOff = scrn.material;
      { const [dc, dx] = cvHi(160, 90, 6); const g2 = dx.createLinearGradient(0, 0, 0, 90); g2.addColorStop(0, "#0b1424"); g2.addColorStop(1, "#060a12"); dx.fillStyle = g2; dx.fillRect(0, 0, 160, 90); dx.fillStyle = "#3f6a9a"; dx.font = "600 9px ui-monospace, Menlo, monospace"; dx.textAlign = "center"; dx.textBaseline = "alphabetic"; dx.fillText("SUNSHINE  //  LOCKED", 80, 46); dx.fillStyle = "#2a4668"; dx.fillRect(50, 54, 60, 1.5);
        scrOff = new THREE.MeshBasicMaterial({ map: canvasTex(dc), toneMapped: false, color: new THREE.Color(0.55, 0.55, 0.6) }); scrn.material = scrOff; } }   // on standby the screen shows a dim lock screen, so it never looks dead
    // a yellow manila folder, open on the desk: everything you take goes into it
    const FOLD = (() => { const g = new THREE.Group(); g.position.set(0.02, 0.783, 0.3); g.rotation.y = 0.05; desk.add(g);
      const man = MAT(0xe4b53a, { roughness: 0.85 }), manD = MAT(0xc99a2c, { roughness: 0.85 }), L = new THREE.Group(), R = new THREE.Group(); g.add(L, R);
      const sl = (par, w, h, d, x, y, z, m, ry = 0) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); q.rotation.y = ry; par.add(q); return q; };
      sl(L, 0.22, 0.006, 0.3, -0.11, 0, 0, man); sl(L, 0.08, 0.006, 0.03, -0.15, 0, -0.165, manD); sl(R, 0.22, 0.006, 0.3, 0.11, 0, 0, man); sl(R, 0.22, 0.005, 0.02, 0.11, 0.004, 0.14, manD);
      const it = {}, put = (id, par, w, h, d, x, y, z, c, ry, extra) => { const q = sl(par, w, h, d, x, y, z, MAT(c, extra || {}), ry); q.visible = false; it[id] = q; return q; };
      put("n1", R, 0.18, 0.004, 0.25, 0.1, 0.006, 0.0, 0xdcd4bc, 0.04); put("n2", R, 0.17, 0.004, 0.24, 0.11, 0.011, 0.01, 0xe9e3cf, -0.07); put("n4", R, 0.06, 0.003, 0.06, 0.15, 0.015, -0.07, 0xf2d84a, 0.3);
      put("n3", L, 0.15, 0.022, 0.2, -0.11, 0.014, 0.0, 0x5a1218, -0.1); put("usb", L, 0.034, 0.014, 0.07, -0.05, 0.03, 0.08, 0xcfd6de, 0.5, { metalness: 0.6, roughness: 0.3 });
      put("drive", R, 0.09, 0.018, 0.05, 0.08, 0.032, 0.04, 0x0a0a0c, -0.3, { metalness: 0.4, roughness: 0.4 });
      return { g, L, R, it }; })();
    const lampB = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.42, 0.2), toneMapped: false })); lampB.position.set(-0.85, 1.0, 0.0); lampB.visible = false; desk.add(lampB); placeProp("desk_lamp_arm_01", { x: -1.06, y: 1.09, z: dkz - 0.1, h: 0.5, ry: 0.5 + Math.PI }); dbx(0.14, 0.02, 0.14, -0.85, 0.79, 0, goldMat).visible = false; dbx(0.02, 0.2, 0.02, -0.85, 0.89, 0, goldMat).visible = false;   // the old lamp's base and stem
    boxes.push({ x: 0, z: dkz, hx: 1.44, hz: 0.625 }); blockers.push(desk.children[0]);
    const chair = new THREE.Group(); chair.position.set(0.12, 0, dkz + 1.3); chair.rotation.y = 0.14; chair.scale.setScalar(1.3); add(chair);
    const cbx = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); chair.add(q); return q; };
    cbx(0.56, 0.09, 0.56, 0, 0.5, 0, velvet); cbx(0.54, 0.62, 0.09, 0, 0.88, 0.27, velvet); cbx(0.06, 0.45, 0.06, 0, 0.25, 0, darkW); cbx(0.5, 0.04, 0.06, 0, 0.03, 0, darkW); cbx(0.06, 0.04, 0.5, 0, 0.03, 0, darkW);
    chair.children.forEach(c => (c.visible = false)); placeProp("executive_chair", { parent: chair, x: 0, y: 0, z: 0, h: 1.15, ry: Math.PI });   // his real chair
    const chairBox = { x: 0.12, z: dkz + 1.3, hx: 0.4, hz: 0.4 }; boxes.push(chairBox);
    const closets = [-1, 1].map(sd => {   // two closets on the side walls: somewhere you would think to hide
      const sx = sd * 7.32, cz = -30.2, g_ = new THREE.Group(); g_.position.set(sx, 0, cz); g_.rotation.y = -sd * Math.PI / 2; add(g_);
      const cb = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); g_.add(q); return q; };
      const body = cb(1.5, 2.7, 0.72, 0, 1.35, 0, darkW); cb(1.44, 2.56, 0.02, 0, 1.3, 0.365, new THREE.MeshBasicMaterial({ color: 0x030304 })); cb(1.3, 0.03, 0.04, 0, 2.1, 0.33, goldMat);
      const mkLeaf = (hx, dir) => { const p_ = new THREE.Group(); p_.position.set(hx, 0, 0.38); g_.add(p_); const q = new THREE.Mesh(new THREE.BoxGeometry(0.73, 2.56, 0.04), wood); q.position.set(dir * 0.365, 1.3, 0); p_.add(q); const k = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), goldMat); k.position.set(dir * 0.62, 1.2, 0.04); p_.add(k); return p_; };
      const leafL = mkLeaf(-0.73, 1), leafR = mkLeaf(0.73, -1);
      g_.children.forEach(c => (c.visible = false));   // the old boxes; the real closet goes in their place, and its two doors answer to leafL and leafR
      const drv = { L: [], R: [], vL: 0, vR: 0 }; const mkProxy = k => ({ rotation: { get y() { return drv["v" + k]; }, set y(v) { drv["v" + k] = v; drv[k].forEach(d => (d.rotation.z = (k === "L" ? 1 : -1) * Math.abs(v) * 0.92 * (k === "L" ? 1 : 1))); } } });
      loadProp("closet").then(src => { if (!src) return; const m = src.clone(true); m.rotation.y = -Math.PI / 2; m.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3()), k = 3.5 / sz.y; m.scale.multiplyScalar(k);   // 3.5 tall under a 3.8 ceiling, so it almost reaches the top
        m.updateMatrixWorld(true);
        const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()); m.position.set(-c.x, -b2.min.y, -c.z); g_.add(m); m.traverse(q => { if (q.isMesh) q.castShadow = q.receiveShadow = true; });
        const doors = []; m.traverse(o => { if (/Left_Door/.test(o.name) && !/__0/.test(o.name)) doors.push(o); }); doors.sort((a, b) => a.name.length - b.name.length); drv.L = [doors[0]].filter(Boolean); drv.R = [doors[1]].filter(Boolean); });
      { const cl = new THREE.PointLight(0xffb878, 2, 6, 1.6); cl.position.set(0, 2.8, 1.3); g_.add(cl); }   // a warm glow, so the closet can be seen
      const leafLp = mkProxy("L"), leafRp = mkProxy("R");
      boxes.push({ x: sx, z: cz, hx: 0.42, hz: 0.78 }); blockers.push(body);
      return { sx, cz, sd, leafL: leafLp, leafR: leafRp };
    });
    const driveM = makeSunshineDrive(); driveM.position.set(0.55, 1.099, dkz + 0.35 * 1.25); driveM.visible = false; add(driveM); driveM.material.emissive = new THREE.Color(0, 0, 0);
    { const dl = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.14, 0.03, 0.06)), new THREE.LineBasicMaterial({ color: 0x5dff9a, depthTest: false, transparent: true, toneMapped: false })); dl.position.x = 0.015; dl.renderOrder = 999; dl.visible = false; driveM.add(dl); driveM.userData.dl = dl; }
    for (const [tx, sd_] of [[15, -1], [21, 1]]) { const sl = obst(tx, 4, tx, 5, 2.9, darkW, true, 0.3); sl.visible = false; const bxo = boxes[boxes.length - 1]; bxo.hx = 0.52; bxo.x = tw(tx) + sd_ * 0.55; }   // the closets' slabs stay as collision only; the real closets are drawn in their place
    // the office door: shut to them, open to you
    const doorZ = tw(7), dg = new THREE.Group(); dg.position.set(-0.98, 0, doorZ); add(dg);
    const dp = new THREE.Mesh(new THREE.BoxGeometry(1.96, 2.7, 0.1), wood); dp.position.set(0.98, 1.35, 0); dg.add(dp); blockers.push(dp);
    const dk = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), goldMat); dk.position.set(1.8, 1.1, 0.08); dg.add(dk);
    const lint = new THREE.Mesh(new THREE.BoxGeometry(S, WH - 2.7, 0.9), wallM); lint.position.set(0, (2.7 + WH) / 2, doorZ); add(lint); blockers.push(lint);
    [-1, 1].forEach(sd => { const q = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.7), goldMat); q.position.set(sd * (S / 2 - 0.07), 1.35, doorZ); add(q); });

    // ---- light: chandeliers, fireplaces ----
    const lamps = [], bulbM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 1.1), toneMapped: false });
    const chandelier = (x, y, light = true, r = 7) => {
      const cx = tw(x), cz = tw(y), g = new THREE.Group(); g.position.set(cx, WH - 0.9, cz); add(g);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 6), goldMat); chain.position.y = 0.45; g.add(chain);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 24), goldMat); ring.rotation.x = Math.PI / 2; g.add(ring);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 8, 20), goldMat); ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.14; g.add(ring2);
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), bulbM); b.position.set(Math.cos(a) * 0.5, 0.07, Math.sin(a) * 0.5); g.add(b); }
      if (light) { const l = new THREE.PointLight(0xffb468, 15, 13, 1.5); l.position.set(cx, WH - 1.2, cz); add(l); }
      lamps.push({ x: cx, z: cz, r, k: 1 });
    };
    [[14, 12], [22, 12], [14, 20], [22, 20]].forEach(([x, y]) => chandelier(x, y, true));   // the big room: four pools, and dark between them
    [[18, 33], [18, 30]].forEach(([x, y]) => chandelier(x, y, true));
    const fires = [];
    const fireplace = (wx_, wz, rot) => {   // set into a wall, facing out; rot is the way it faces
      const g = new THREE.Group(); g.position.set(wx_, 0, wz); g.rotation.y = rot; add(g);
      const bx = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); g.add(q); return q; };
      bx(0.5, 1.7, 0.5, -1.0, 0.85, 0.3, darkW); bx(0.5, 1.7, 0.5, 1.0, 0.85, 0.3, darkW); bx(2.9, 0.24, 0.66, 0, 1.78, 0.32, wood); bx(2.0, 0.3, 0.46, 0, 1.58, 0.3, darkW);
      bx(1.5, 1.25, 0.06, 0, 0.62, 0.02, new THREE.MeshStandardMaterial({ color: 0x050302, roughness: 1 }));
      const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.1, 0.25), toneMapped: false, transparent: true, opacity: 0.95 });
      const f1_ = bx(0.8, 0.55, 0.05, 0, 0.42, 0.07, fm); const f2_ = bx(0.5, 0.75, 0.05, 0.1, 0.55, 0.075, fm); bx(1.0, 0.1, 0.1, 0, 0.1, 0.12, darkW);
      const wp = new THREE.Vector3(0, 0.9, 0.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).add(g.position), l = new THREE.PointLight(0xff7a2a, 12, 11, 1.6); l.position.copy(wp); add(l);
      fires.push({ l, f1_, f2_, ph: Math.random() * 9 }); lamps.push({ x: wp.x, z: wp.z, r: 6, k: 0.9 });
    };
    fireplace(tw(10) - S / 2 - 0.0, tw(16), Math.PI / 2);     // big room, west wall
    fireplace(tw(26) + S / 2, tw(16), -Math.PI / 2);         // big room, east wall
    // real furniture along the big room's south wall and round the fires (CC0, see CREDITS.md)
    { const wz = tw(24) + S / 2 - 0.34;
      for (const sx of [-1, 1]) { placeProp("vintage_cabinet_01", { x: sx * 5.6, y: 0, z: wz - 0.1, h: 2.3, ry: Math.PI, solid: true }); placeProp("wooden_bookshelf_worn", { x: sx * 9.0, y: 0, z: wz, h: 2.2, ry: Math.PI, solid: true }); placeProp("wooden_bookshelf_worn", { x: sx * 11.2, y: 0, z: wz, h: 2.2, ry: Math.PI, solid: true });
        for (const dz of [-2.2, 2.2]) placeProp("modern_arm_chair_01", { x: sx * 15.6, y: 0, z: tw(16) + dz, h: 0.95, ry: -sx * Math.PI / 2 - 0.25 * Math.sign(dz) * sx, solid: true }); } }
    for (const lx of [-3.2, 3.2]) { const l = new THREE.PointLight(0xffd6a0, 4, 12, 1.4); l.position.set(lx, WH - 0.9, tw(4)); add(l); }   // the office was too dark to see the room
    { const l = new THREE.PointLight(0xffc070, 1.8, 9, 1.6); l.position.set(-0.85, 1.4, dkz + 0.3); add(l); lamps.push({ x: 0, z: tw(4), r: 7, k: 0.8 }); }
    const frame = (x, z, rot, w = 1.2, h = 0.9) => {
      const g = new THREE.Group(); g.position.set(x, 1.95, z); g.rotation.y = rot; add(g);
      const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.06), goldMat); g.add(fr);
      const cvs = cv(64, 64), c2 = cvs[1], gr = c2.createLinearGradient(0, 0, 64, 64); gr.addColorStop(0, `hsl(${Math.floor(rn(10, 40))},35%,${Math.floor(rn(14, 24))}%)`); gr.addColorStop(1, "#0d0705"); c2.fillStyle = gr; c2.fillRect(0, 0, 64, 64);
      c2.fillStyle = "rgba(10,5,3,.8)"; c2.beginPath(); c2.ellipse(32, 26, 9, 12, 0, 0, 7); c2.fill(); c2.fillRect(18, 40, 28, 24);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: canvasTex(cvs[0]), roughness: 0.8 })); p.position.z = 0.035; g.add(p);
    };
    [12, 14, 22, 24].forEach(x => frame(tw(x), tw(7) + S / 2 + 0.04, 0));            // big room, north wall
    [12, 14, 22, 24].forEach(x => frame(tw(x), tw(25) - S / 2 - 0.04, Math.PI));     // big room, south wall
    [11, 21].forEach(y => { frame(tw(9) + S / 2 + 0.04, tw(y), Math.PI / 2); frame(tw(27) - S / 2 - 0.04, tw(y), -Math.PI / 2); });
    [27, 30].forEach(y => frame(tw(16) + S / 2 + 0.04, tw(y), Math.PI / 2)); [27, 30, 33].forEach(y => frame(tw(20) - S / 2 - 0.04, tw(y), -Math.PI / 2));   // the hall
    frame(0, wallZ + 0.04, 0, 1.6, 1.0);

    // where they wander: the big room's free tiles
    for (let y = 8; y <= 24; y++) for (let x = 10; x <= 26; x++) if (!ng[y][x]) open.push([x, y]);

    // ---- the stun gun on the hall table, the agents ----
    const gunProp = new THREE.Group(); gunProp.position.set(-2.8, 0.82, tw(34)); gunProp.rotation.y = 1.9; add(gunProp);   // the real model, lying on its side, on a glowing pad so it can be found in the dark
    { const sm = stunGunModel(); sm.g.rotation.z = Math.PI / 2; gunProp.add(sm.g); const pad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.004, 0.32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 2.4, 3), toneMapped: false, transparent: true, opacity: 0.55 })); pad.position.set(0.053, -0.03, -0.08); gunProp.add(pad); }
    f4 = { t: 0, has: false, visor: false, cd: 0, wasFire: false, lum: 0, lit: true, said: {}, spotted: false, lamps, fires, guard: null, ending: 0, clickT: 0, half: (N * S) / 2 + 1, limZ: tw(8) - S / 2 + 0.5, safe: false, door: { g: dg, a: 0, z: doorZ }, scr: scrn, scrOn, scrOff, usb, DI, dkz, fold: FOLD, hit: { n1: DI.n1, n2: DI.n2, n3: DI.n3, n4: DI.n4, mon: monHit, plug: [tower], unplug: [tower], drive: [driveM, ...driveM.children.filter(c => c.isMesh)] }, chairBox, chairZ: dkz + 1.3 };
    { const sl = new THREE.PointLight(0x9fc4ff, 0, 8, 1.5); sl.position.set(0, 1.68, dkz + 0.55); add(sl); f4.scrLight = sl; }
    const hlMk = (w, h, d, par, x, y, z) => { const g_ = new THREE.Group(); g_.position.set(x, y, z); par.add(g_); const ln = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)), new THREE.LineBasicMaterial({ color: 0x5dff9a, depthTest: false, transparent: true, toneMapped: false })); ln.renderOrder = 999; g_.add(ln);
      const pl = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: 0x5dff9a, transparent: true, opacity: 0.15, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); pl.renderOrder = 998; g_.add(pl); g_.visible = false; return g_; };
    f4.hl = { door: hlMk(1.96, 2.7, 0.2, dp, 0, 0, 0) };
    f4.closets = closets; f4.drive = driveM;
    { const sm = (c, r = 0.35) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0.85 }), st = sm(0x8a929a), ez = tw(35) + 1.1 - 0.02;   // the elevator at the south end of the hall: where you came in, and where you leave
      for (const sd of [-1, 1]) { const lf = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.4, 0.06), st); lf.position.set(sd * 0.32, 1.2, ez - 0.06); add(lf); }
      for (const [w, h, x, y] of [[0.14, 2.6, -0.72, 1.3], [0.14, 2.6, 0.72, 1.3], [1.58, 0.14, 0, 2.55]]) { const fr = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), goldMat); fr.position.set(x, y, ez - 0.06); add(fr); }
      const ind = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.3, 0.2), toneMapped: false })); ind.position.set(0, 2.78, ez - 0.08); add(ind); f4.elevInd = ind;
      f4.elevZ = ez; const hg = new THREE.Group(); add(hg); f4.hl.elev = hlMk(1.7, 2.7, 0.3, hg, 0, 1.3, ez - 0.06); }
    interactables.push({ x: 0, z: tw(35) - 0.6, r: 2.4, prompt: "Take the elevator", active: false, kind: "elevator", use() { elevatorGo(); } });
    interactables.push({ x: 0.12, z: dkz + 1.3, r: 1.8, prompt: "Sit at the desk", active: true, kind: "chair", use() { sitStart(); } });
    closets.forEach(c => interactables.push({ x: c.sx - c.sd * 1.0, z: c.cz, r: 1.7, prompt: "Hide in the closet", active: false, kind: "closet", use() { closetNo(); } }));
    interactables.push({ x: 0, z: wallZ + 0.45, r: 1.8, prompt: "Hide", active: false, kind: "hidespot", use() { hideStart(); } });
    f4.gunProp = gunProp;
    interactables.push({ x: -2.8, z: tw(34), r: 1.9, prompt: "Take the stun gun", active: true, kind: "stun", use() {
      this.active = false; gunProp.visible = false; f4.has = true; SG.g.visible = true; document.body.classList.add("stun"); audio.play("paper", { bypass: true, vol: 0.8 });
      script([[500, "GEN", "Good. There's a guard at the end of this hall, wearing a visor I need you to have. Put him down. Quietly. I would rather he never remember your face."]]);
    } });
    const spawnMan = (tx, ty, yaw, o = {}) => {
      const x = tw(tx), z = tw(ty);
      const e = { x, z, hp: CFG.enemyHp, mode: "patrol", goal: null, shootT: rnd(0.8, 2), strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rnd(1, 2.5), yaw, alive: true, phase: rnd(0, 6), kick: 0, flash: 0, flinch: 0, deadT: 0, vx: 0, vz: 0, aimPitch: 0, stepIdx: 0,
        hold: !!o.hold, holdYaw: yaw, route: o.route ? o.route.map(([a, b]) => ({ x: tw(a), z: tw(b) })) : null, ri: o.ri || 0, stun: 0, seen: 0 };
      buildAgent(e); e.grp.position.set(x, 0, z); e.grp.rotation.y = yaw; scene.add(e.grp); enemies.push(e);
      // the visor's view of him: an outline you can see through walls, and the cone he can see you in
      const g = new THREE.Group(), lm = new THREE.LineBasicMaterial({ color: 0x5dff9a, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false });
      const lines = [];   // the real shapes of him: the edges of every part of his model, drawn over the wall
      e.grp.traverse(m => { if (m.isMesh && m.visible) { const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 22), lm); l.renderOrder = 999; l.visible = false; l.frustumCulled = false; m.add(l); lines.push(l); } });
      const pts = [0, 0, 0], A = Math.PI / 3, K = 24; for (let i = 0; i <= K; i++) { const a = -A + (2 * A * i) / K; pts.push(Math.sin(a), 0, Math.cos(a)); }
      const idx = []; for (let i = 1; i <= K; i++) idx.push(0, i, i + 1);
      const cg = new THREE.BufferGeometry(); cg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); cg.setIndex(idx);
      const cm = new THREE.MeshBasicMaterial({ color: 0x5dff9a, transparent: true, opacity: 0.16, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const cone = new THREE.Mesh(cg, cm); cone.position.y = 0.05; cone.renderOrder = 998; cone.frustumCulled = false; g.add(cone); g.visible = false; e.grp.add(g);
      e.ol = { g, cone, lm, cm, lines, r: MAN.LIT, K, A }; return e;
    };
    f4.spawnMan = spawnMan;
    f4.guard = spawnMan(18, 27, Math.PI, { hold: true });
    [[15, 14], [18, 13], [21, 14], [16, 16], [20, 16], [18, 18], [14, 17]].forEach(([x, y]) => spawnMan(x, y, rnd(0, 6.28)));   // everyone else starts in the middle
  }
  function mansionStun() {
    const S4 = f4; if (!S4 || !P.alive) return;
    if (!S4.has) { if (performance.now() - S4.clickT > 1400) { S4.clickT = performance.now(); toast("Out of ammo"); } return; }
    if (S4.cd > 0) return;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); fwd.y = 0; fwd.normalize();
    let best = null, bd = 1e9;
    for (const e of enemies) { if (!e.alive) continue; const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz); if (d < 2.1 && (dx * fwd.x + dz * fwd.z) / (d || 1) > 0.5 && d < bd) { best = e; bd = d; } }
    if (!best) return;   // nobody in reach: the gun keeps its charge
    if (best !== S4.guard) run.optionalStun();   // the first guard has the visor: he is the one you have to drop
    S4.cd = MAN.CHARGE; SG.kick = 1; SG.arc.material.opacity = 1; audio.play("nodeHit", { vol: 1, jitter: 0.04 }); audio.play("hit", { vol: 0.6 }); flash("#9fe8ff", 0.3, 140); rumble(0.5, 0.7, 120);
    burst(new THREE.Vector3(best.x, 1.3, best.z), new THREE.Color(1, 3, 4), 14, 4);
    // he convulses for a second, then drops and stays down. The first guard's visor is the way forward.
    best.zap = 1.0; best.mode = "ko"; best.seen = 0; best.hitDir = new THREE.Vector3(fwd.x, 0.15, fwd.z); best.hitPoint = new THREE.Vector3(best.x, 1.4, best.z);
    if (best === S4.guard) best.onKO = () => {
      interactables.push({ x: best.x, z: best.z, r: 2.2, prompt: "Take the visor", active: true, kind: "visor", use() {
        this.active = false; S4.visor = true; document.body.classList.add("visor"); audio.play("ding", { bypass: true, vol: 0.5 });
        script([[600, "GEN", "Now you can see their patrols. Keep out of the chandelier light. The dark between them is yours."]]);
      } });
    };
  }
  function tickMansion(dt) {
    const S4 = f4; if (!S4) return; S4.t += dt;
    // light: how bright it is where he stands. In the dark an agent sees a much shorter way.
    let lum = 0; for (const L of S4.lamps) lum += Math.max(0, 1 - Math.hypot(L.x - P.x, L.z - P.z) / L.r) * L.k;
    S4.lum += (lum - S4.lum) * (1 - Math.exp(-6 * dt)); S4.lit = S4.lum > 0.3;
    $("hide").style.opacity = P.alive ? clamp(1 - S4.lum / 0.45, 0, 1) * 0.9 : 0;
    for (const f of S4.fires) { f.ph += dt * 9; const k = 0.75 + 0.25 * Math.sin(f.ph) * Math.sin(f.ph * 1.7 + 1) + rnd(-0.08, 0.08); f.l.intensity = 12 * k; f.f1_.scale.y = 0.8 + 0.3 * k; f.f2_.scale.y = 0.7 + 0.4 * (1 - k); }
    // the stun gun
    S4.cd = Math.max(0, S4.cd - dt);
    const want = (locked || gp.on) && mouseDown && P.alive && !inScene() && !el.card.classList.contains("show");
    if (want && !S4.wasFire) mansionStun(); S4.wasFire = want;
    SG.kick = Math.max(0, SG.kick - dt * 6); SG.arc.material.opacity = Math.max(0, SG.arc.material.opacity - dt * 8);
    SG.g.position.set(0, -0.09 + SG.kick * 0.01, -0.43 + SG.kick * 0.07);
    const ch = 1 - S4.cd / MAN.CHARGE; SG.leds.forEach((m, i) => m.color.setRGB(ch > (i + 0.5) / 4 ? 0.2 : 0.03, ch > (i + 0.5) / 4 ? 2.2 : 0.14, ch > (i + 0.5) / 4 ? 3 : 0.18));
    $("stun").style.transform = `scaleX(${ch})`;
    // the visor
    for (const e of enemies) if (e.ol) {
      e.ol.g.visible = S4.visor && e.alive;
      { let occ = false; if (S4.visor && e.alive) { eyeV.set(P.x, CFG.eye + P.y, P.z); tmp.set(e.x, 1.1, e.z).sub(eyeV); const dd = tmp.length(); tmp.normalize(); ray.set(eyeV, tmp); ray.far = dd; occ = ray.intersectObjects(blockers, false).length > 0; }   // outlines only while a wall is in the way
        for (const l of e.ol.lines) l.visible = occ; }
      if (!e.alive || !S4.visor) continue;
      const hot = e.mode === "engage", srch = e.mode === "search", tgt = S4.lit ? MAN.LIT : MAN.DARK; e.ol.r += (tgt - e.ol.r) * (1 - Math.exp(-5 * dt));
      if (e.ol.cone.visible !== false) {   // the cone stops at the first wall or tall thing, like his eyes do
        const cb = S4.cb || (S4.cb = boxes.concat([{ x: 0, z: S4.door.z, hx: MAN.S / 2, hz: 0.1 }])), pa = e.ol.cone.geometry.attributes.position, K = e.ol.K, A = e.ol.A;
        for (let i = 0; i <= K; i++) {
          const a = -A + (2 * A * i) / K, dx = Math.sin(e.yaw + a), dz = Math.cos(e.yaw + a); let t = e.ol.r;
          for (const b of cb) {   // ray against a box, top-down
            let t0 = 0, t1 = t;
            for (const [o, d, lo, hi] of [[e.x, dx, b.x - b.hx, b.x + b.hx], [e.z, dz, b.z - b.hz, b.z + b.hz]]) {
              if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { t1 = -1; break; } } else { let a0 = (lo - o) / d, a1 = (hi - o) / d; if (a0 > a1) [a0, a1] = [a1, a0]; t0 = Math.max(t0, a0); t1 = Math.min(t1, a1); if (t0 > t1) break; }
            }
            if (t1 >= t0 && t0 < t) t = t0;
          }
          pa.setXYZ(i + 1, Math.sin(a) * t, 0, Math.cos(a) * t);
        }
        pa.needsUpdate = true;
      }
      { const c = hot ? 0xff4a5a : srch ? 0xffb84a : 0x5dff9a; e.ol.cm.color.setHex(c); e.ol.lm.color.setHex(c); } e.ol.cone.visible = !(e.zap > 0) && !hot;   // once he has you the cone means nothing
    }
    // the office door opens for you, and shuts the agents out
    const tx = Math.round(P.x / MAN.S) + MAN.C, ty = Math.round(P.z / MAN.S) + MAN.C, zone = (k, fn) => { if (!S4.said[k]) { S4.said[k] = true; fn(); } };
    S4.safe = ty <= 7 || ty >= 25;   // the office, and the hall you start in: nobody can see you here
    { const D = S4.door, want = S4.sq && S4.sq.st !== "leave" ? S4.doorOpen || 0 : P.alive && Math.hypot(P.x, P.z - D.z) < 3.4 ? 1 : 0; D.a += (want - D.a) * (1 - Math.exp(-6 * dt)); D.g.rotation.y = -D.a * 1.55; }
    // the way is lit up: the office door while you look for it, the elevator once you have the drive
    { const pu = 0.5 + 0.5 * Math.sin(S4.t * 4), H_ = S4.hl, dv = S4.visor && ty > 7 && !S4.sq, ev = !!(S4.sq && S4.sq.st === "leave" && Math.hypot(P.x, P.z - S4.elevZ) > 3);
      H_.door.visible = dv; H_.elev.visible = ev; H_.door.children[1].material.opacity = H_.elev.children[1].material.opacity = 0.07 + 0.17 * pu; }
    // Thorne
    if (ty <= 24 && ty >= 8) zone("room", () => script([[300, "GEN", "The big room. Everyone on this floor starts in the middle, and they wander. The hall behind you is safe. Nobody can see you there, so if one of them is on you, run back to it."], [9200, "GEN", "I have spent years on this, soldier. Do not make it wasted."]]));
    if (ty <= 12 && ty >= 8 && Math.abs(tx - 18) <= 5) zone("door", () => script([[300, "GEN", "The far door is his office. The Sunshine drive and every record on it are inside, and they will not follow you through that door."], [7600, "GEN", "Take all of it. Bring it to me, not to command. I will see it destroyed."], [12200, "YOU", "And once I have it, General?"], [14800, "GEN", "Walk out. I will take it from there. And soldier, keep it to yourself that you ever held it."]]));
    if (ty <= 6 && P.alive) zone("office", () => { script([[300, "GEN", "Good. That is the room. Sit at his desk. The notes, the logs, and whatever is on that computer. Plug in your own drive and copy it all. All of it."]]); });
    if (S4.sq) sqTick(dt);
    if (S4.ending > 0) { S4.ending -= dt; if (S4.ending <= 0) { document.exitPointerLock(); P.won = true; showCard("The office", "To be continued. Press R to start over"); } }
  }

  // ---------- his desk: sit in the chair, take the papers, plug your own drive into the Mac ----------
  const desk = { on: false, mode: null, sel: 2, seen: {}, plugged: false, cur: null, sat: false, hov: null, win: null, tryT: 0 };
  const vid = { on: false, t: 0, kind: null, ev: [], end: 0 };
  const NOTES = [
    { id: "n1", title: "DEVELOPMENT LOG 01", text: "Concept confirmed. Sunshine treats every connected system as one body: power, radio, wire, it makes no difference to it. Once released it needs no operator. It answers to a single token, the key. Whoever holds the key owns everything Sunshine has touched. No override. No way back.\n\nBuild continues. Next milestone: live subject trials.", react: "A weapon that owns whatever it touches. And one key to hold all of it." },
    { id: "n2", title: "LOG 06 // CONTAINMENT", text: "Air gaps do not hold. It found the camera feed between two sealed rooms and crossed on that.\n\nSubjects are placed in a rendered environment so we can watch it work from the inside. They all report the same things: missing textures, checkered surfaces, walls coming apart. Then a figure that should not be there. We call it the corruption. It is what Sunshine looks like when it takes a system.\n\nPlease stop asking me what is behind it.", react: "Checkered walls. The thing in the halls. That was this. They put me inside it." },
    { id: "n3", title: "LOG 11", hand: true, text: "Two more did not wake up. The rest remember nothing.\n\nThey pull subjects from the enlisted lists. No family. No one who files a report.\n\nThe orders come from above and nobody above has ever set foot on this floor. I do not know who signs them. I would like to.", react: "Enlisted. No family. No one to file a report. That is how they pick them." },
    { id: "n4", title: "TAPED TO THE MONITOR", hand: true, text: "DO NOT INSTALL SUNSHINE.\n\nNot on a spare machine. Not on a test rig. Not to see if it works.\n\nIt works.", react: "Do not install. Understood." }
  ];
  const VIDS = [
    { id: "t9", title: "TEST_09.mov", cam: "CAM 02  ·  TEST 09  ·  SUBJECT 09  ·  ENLISTED  ·  NEXT OF KIN: NONE" },
    { id: "t14", title: "TEST_14.mov", cam: "CAM 02  ·  TEST 14  ·  SUBJECT 14  ·  ENLISTED  ·  NEXT OF KIN: NONE" }
  ];
  const deskLeft = () => NOTES.concat(VIDS).filter(r => !desk.seen[r.id]).length;
  const ICONS = [{ id: "hd", k: "sys", label: "Macintosh HD" }, { id: "usb", k: "sys", label: "USB Drive" }, { id: "t9", k: "vid", label: "TEST_09.mov" }, { id: "t14", k: "vid", label: "TEST_14.mov" }];
  const ICSVG = {
    hd: '<svg viewBox="0 0 56 56"><rect x="4" y="14" width="48" height="28" rx="5" fill="#c9ccd4"/><rect x="4" y="14" width="48" height="28" rx="5" fill="none" stroke="#8d919c" stroke-width="2"/><rect x="9" y="36" width="12" height="3" rx="1.5" fill="#6f7380"/><circle cx="45" cy="37.5" r="2" fill="#30d158"/></svg>',
    usb: '<svg viewBox="0 0 56 56"><rect x="4" y="14" width="48" height="28" rx="5" fill="#f2a43a"/><rect x="4" y="14" width="48" height="28" rx="5" fill="none" stroke="#b9741a" stroke-width="2"/><rect x="9" y="36" width="12" height="3" rx="1.5" fill="#8a540f"/><circle cx="45" cy="37.5" r="2" fill="#fff"/></svg>',
    vid: '<svg viewBox="0 0 56 56"><path d="M12 5h24l10 10v36H12z" fill="#fafafc" stroke="#b9b9c2" stroke-width="2"/><path d="M36 5v10h10" fill="#dcdce2" stroke="#b9b9c2" stroke-width="2"/><rect x="17" y="24" width="24" height="16" rx="2" fill="#1d1d24"/><path d="M26 28l8 4-8 4z" fill="#fff"/><text x="29" y="49" font-size="7" text-anchor="middle" fill="#6e6e78" font-family="Helvetica,Arial">MOV</text></svg>'
  };
  const APPLE = '<svg viewBox="0 0 16 20"><path d="M11.6 10.6c0-2 1.6-2.9 1.7-3-.9-1.4-2.4-1.6-2.9-1.6-1.2-.1-2.4.7-3 .7-.6 0-1.6-.7-2.6-.7C3.4 6 2 6.8 1.3 8.1c-1.4 2.4-.4 6 1 8 .7 1 1.5 2 2.5 2s1.4-.6 2.6-.6 1.5.6 2.6.6 1.8-1 2.4-2c.8-1.1 1.1-2.2 1.1-2.3 0 0-2.200-.8-2.200-3.300zM9.700 4.300C10.200 3.600 10.600 2.700 10.500 1.800c-.8 0-1.700.5-2.300 1.200-.5.600-.9 1.500-.8 2.400.9.1 1.800-.4 2.300-1.100z"/></svg>';

  // ----- small tween engine and the camera we steer while you sit -----
  const tws = [], dcam = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 75 };
  const easeIO = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2), easeO = k => 1 - Math.pow(1 - k, 3);
  function tween(dur, fn, done) { tws.push({ t: 0, dur, fn, done }); }
  function dcamTo(p, look, fov, dur, done, dip = 0) {
    const tmp = new THREE.PerspectiveCamera(); tmp.position.copy(p); tmp.lookAt(look);
    const p0 = dcam.p.clone(), q0 = dcam.q.clone(), f0 = dcam.fov, q1 = tmp.quaternion.clone();
    tween(dur, k => { const e = easeIO(k); dcam.p.lerpVectors(p0, p, e); dcam.p.y -= dip * Math.sin(Math.PI * e); dcam.q.slerpQuaternions(q0, q1, e); dcam.fov = f0 + (fov - f0) * e; }, done);
  }
  function deskTick(real) {
    desk.tryT = Math.max(0, desk.tryT - real);
    for (let i = tws.length - 1; i >= 0; i--) { const w = tws[i]; w.t += real; const k = Math.min(1, w.t / w.dur); w.fn(k); if (k >= 1) { tws.splice(i, 1); if (w.done) w.done(); } }
    if (!desk.on || vid.on) return;
    camera.position.copy(dcam.p); camera.quaternion.copy(dcam.q); if (Math.abs(camera.fov - dcam.fov) > 0.01) { camera.fov = dcam.fov; camera.updateProjectionMatrix(); }
  }
  const SEAT = () => ({ p: new THREE.Vector3(0.1, 1.5, f4.dkz + 1.4), look: new THREE.Vector3(0.0, 1.3, f4.dkz - 0.05), fov: 72 });
  const MON = () => ({ p: new THREE.Vector3(0, 1.68, f4.dkz + 0.82), look: new THREE.Vector3(0, 1.68, f4.dkz - 0.18), fov: 38 });
  function stopMoving() { mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false; }

  // ----- sitting down and getting up -----
  function sitStart() {
    const S4 = f4; if (!S4 || desk.on || !P.alive) return;
    desk.on = true; desk.mode = "sitting"; stopMoving(); P.vx = P.vz = 0; document.exitPointerLock(); SG.g.visible = false;
    const bi = boxes.indexOf(S4.chairBox); if (bi >= 0) boxes.splice(bi, 1);
    interactables.forEach(i => { if (i.kind === "chair") i.active = false; });
    dcam.p.copy(camera.position); dcam.q.copy(camera.quaternion); dcam.fov = camera.fov;
    audio.play("creak", { bypass: true, vol: 0.5 }); const s = SEAT();
    dcamTo(s.p, s.look, s.fov, 1.9, () => { desk.mode = "seat"; desk.sat = true; P.x = 0.12; P.z = S4.dkz + 1.3; document.body.classList.add("seatc"); }, 0.12);
  }
  function tryStand() {
    if (desk.mode !== "seat") return;
    if (deskLeft() > 0) { if (desk.tryT <= 0) { desk.tryT = 4; script([[100, "YOU", "I need to collect the data first."]]); } return; }
    if (desk.plugged && !desk.usbTaken) { if (desk.tryT <= 0) { desk.tryT = 4; script([[100, "YOU", "My own drive is still in the machine."]]); } return; }
    if (f4.sq && f4.sq.st === "take") { if (desk.tryT <= 0) { desk.tryT = 4; script([[100, "YOU", "The drive. I am not leaving without it."]]); } return; }
    standUp();
  }
  function standUp() {
    const S4 = f4; desk.mode = "standing"; setHov(null); document.body.classList.remove("seatc"); audio.play("creak", { bypass: true, vol: 0.4 });
    dcamTo(new THREE.Vector3(0.12, CFG.eye + domeOff, S4.dkz + 2.0), new THREE.Vector3(0.12, CFG.eye - 0.25, S4.dkz), 75, 1.3, () => {
      P.x = 0.12; P.z = S4.dkz + 2.0; P.yaw = 0; P.pitch = -0.1; P.vx = P.vz = 0; if (boxes.indexOf(S4.chairBox) < 0) boxes.push(S4.chairBox);
      desk.on = false; desk.mode = null; desk.sat = false; SG.g.visible = S4.has; interactables.forEach(i => { if (i.kind === "chair") i.active = true; });
      if (!gp.on && !tc.on) canvas.requestPointerLock();
      if (S4.allDone && !S4.sq) intruderStart();
    });
  }

  // ----- hovering and clicking what is on the desk -----
  const HOVTXT = { drive: "Pick up the drive", n1: "Pick up the log", n2: "Pick up the log", n3: "Pick up the notebook", n4: "Pick up the note", plug: "Plug in your drive", unplug: "Take your drive", mon: "Use the computer" };
  const hovActive = id => (id === "plug" ? !desk.plugged : id === "unplug" ? desk.plugged && !desk.usbTaken && deskLeft() === 0 : id === "mon" ? true : id === "drive" ? !!(f4.sq && f4.sq.st === "take" && f4.drive.visible) : !desk.seen[id]);
  const hovList = () => ["n1", "n2", "mon", "n4", "n3", "plug", "unplug", "drive"].filter(hovActive);
  const deskRay = new THREE.Raycaster(), mouseP = { x: 0, y: 0 };
  function tint(id, on) {
    for (const m of (f4.hit[id] || [])) { const mt = m.material; if (mt.emissive) mt.emissive.setHex(on ? (id === "plug" || id === "unplug" ? 0x1a4a34 : 0x4a4020) : 0); else if (mt.color) mt.color.setScalar(on ? 1.4 : 1); }
  }
  function setHov(id) {
    if (id === desk.hov) return; if (desk.hov) tint(desk.hov, false); desk.hov = id; if (id) tint(id, true);
    const h = $("hov"); if (h) { h.style.display = id ? "block" : "none"; h.textContent = id ? HOVTXT[id] : ""; } document.body.classList.toggle("hov", !!id);
  }
  function seatHover(cx, cy) {
    mouseP.x = cx; mouseP.y = cy; const h = $("hov"); if (h) { h.style.left = cx + "px"; h.style.top = cy + "px"; }
    if (desk.mode !== "seat") return setHov(null);
    camera.updateMatrixWorld(); deskRay.setFromCamera(new THREE.Vector2(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1), camera);
    const objs = []; for (const id of hovList()) for (const m of f4.hit[id]) { m.userData.hid = id; objs.push(m); }
    const hit = deskRay.intersectObjects(objs, false)[0]; setHov(hit ? hit.object.userData.hid : null);
  }
  function seatClick(id) {
    if (desk.mode !== "seat" || !id) return;
    if (id === "plug") plugGlide(); else if (id === "unplug") unplugGlide(); else if (id === "mon") monitorZoom(); else if (id === "drive") driveGlide(); else noteGlide(id);
  }
  const fwdOf = () => new THREE.Vector3(0, 0, -1).applyQuaternion(dcam.q), rightOf = () => new THREE.Vector3(1, 0, 0).applyQuaternion(dcam.q), upOf = () => new THREE.Vector3(0, 1, 0).applyQuaternion(dcam.q);
  function noteGlide(id) {
    desk.mode = "glide"; setHov(null); audio.play("paper", { bypass: true, vol: 0.7 });
    const ms = f4.hit[id], pivot = new THREE.Group(); scene.add(pivot);
    ms[0].updateWorldMatrix(true, false); ms[0].getWorldPosition(pivot.position); ms[0].getWorldQuaternion(pivot.quaternion); pivot.updateMatrixWorld(true); ms.forEach(m => pivot.attach(m));
    const p0 = pivot.position.clone(), q0 = pivot.quaternion.clone();
    const p1 = dcam.p.clone().addScaledVector(fwdOf(), 0.5).addScaledVector(upOf(), -0.03), q1 = dcam.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
    tween(0.85, k => { const e = easeO(k); pivot.position.lerpVectors(p0, p1, e); pivot.position.y += 0.14 * Math.sin(Math.PI * e); pivot.quaternion.slerpQuaternions(q0, q1, e); }, () => noteOpen(id, pivot));
  }
  function noteOpen(id, pivot) {
    const r = NOTES.find(n => n.id === id); if (!r) return; desk.mode = "doc"; desk.cur = r; desk.pivot = pivot;
    const d = $("doc"); d.className = "show" + (r.hand ? " hand" : ""); d.innerHTML = `<h3>${r.title}</h3>${r.text.replace(/\n/g, "<br>")}<div class="hint">${gp.on ? "✕ TAKE IT" : "CLICK TO TAKE IT"}</div>`;
    d.onclick = () => noteClose();
  }
  function noteClose() {
    const r = desk.cur; if (!r || desk.mode !== "doc") return; $("doc").classList.remove("show"); $("doc").onclick = null;
    desk.mode = "glide"; desk.cur = null; desk.seen[r.id] = true; const pv = desk.pivot; desk.pivot = null;
    foldAdd(pv, r.id, () => { f4.hit[r.id].forEach(m => { m.visible = false; }); desk.mode = "seat"; script([[300, "YOU", r.react]]); deskCheckAll(4500); if (!gp.on) seatHover(mouseP.x, mouseP.y); });
  }
  // whatever you pick up is put in the yellow folder: it flies there, lays itself down, and shows inside from then on
  function foldAdd(pv, id, done) {
    const F = f4 && f4.fold; if (!F || !pv) { if (pv) scene.remove(pv); if (F && F.it[id]) F.it[id].visible = true; done(); return; }
    const left = id === "n3" || id === "usb", tgt = F.g.localToWorld(new THREE.Vector3(left ? -0.11 : 0.1, 0.05, 0)), qf = new THREE.Quaternion(); F.g.getWorldQuaternion(qf);
    const p0 = pv.position.clone(), q0 = pv.quaternion.clone(), s0 = pv.scale.x; audio.play("paper", { bypass: true, vol: 0.6 });
    tween(0.75, k => { const e = easeIO(k); pv.position.lerpVectors(p0, tgt, e); pv.position.y += 0.18 * Math.sin(Math.PI * e); pv.quaternion.slerpQuaternions(q0, qf, e); pv.scale.setScalar(s0 + (1 - s0) * e); }, () => {
      scene.remove(pv); F.it[id].visible = true; audio.play("paper", { bypass: true, vol: 0.4, rate: 1.2 }); done(); });
  }
  // the last thing is in: the folder closes and goes with you
  function foldTake() {
    const F = f4 && f4.fold; if (!F || F.taken) return; F.taken = true; audio.play("paper", { bypass: true, vol: 0.7, rate: 0.8 });
    tween(0.7, k => { F.R.rotation.z = Math.PI * easeIO(k); F.R.position.y = 0.006 * Math.sin(Math.PI * k) * 0 + 0.008 * easeIO(k); }, () => {
      scene.attach(F.g); const p0 = F.g.position.clone(), p1 = dcam.p.clone().addScaledVector(fwdOf(), 0.32).addScaledVector(upOf(), -0.3);
      tween(0.7, k => { const e = easeIO(k); F.g.position.lerpVectors(p0, p1, e); F.g.position.y += 0.1 * Math.sin(Math.PI * e); }, () => { F.g.visible = false; });
    });
  }
  function unplugGlide() {
    const S4 = f4; if (desk.mode !== "seat" || !desk.plugged || desk.usbTaken) return; desk.mode = "glide"; setHov(null); audio.play("key", { bypass: true, vol: 0.7 });
    const u = S4.usb, pv = new THREE.Group(); scene.add(pv); u.updateWorldMatrix(true, false); u.getWorldPosition(pv.position); u.getWorldQuaternion(pv.quaternion); pv.updateMatrixWorld(true); pv.attach(u);
    const p0 = pv.position.clone(), q0 = pv.quaternion.clone(), p1 = dcam.p.clone().addScaledVector(fwdOf(), 0.4).addScaledVector(rightOf(), 0.08).addScaledVector(upOf(), -0.1), q1 = dcam.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2.6, 0.5, 0)));
    tween(0.8, k => { const e = easeO(k); pv.position.lerpVectors(p0, p1, e); pv.position.y += 0.06 * Math.sin(Math.PI * e); pv.quaternion.slerpQuaternions(q0, q1, e); pv.scale.setScalar(1 + 1.4 * e); }, () => {
      desk.usbTaken = true; script([[200, "YOU", "My drive. Everything I copied is on it."]]);
      foldAdd(pv, "usb", () => { desk.mode = "seat"; deskCheckAll(1800); if (!gp.on) seatHover(mouseP.x, mouseP.y); });
    });
  }
  function plugGlide() {
    const S4 = f4; if (desk.plugged) return; desk.mode = "glide"; setHov(null); const u = S4.usb, par = u.parent;
    u.visible = true; u.updateWorldMatrix(true, false); const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3(); u.matrixWorld.decompose(wp, wq, ws);
    scene.attach(u); const p0 = dcam.p.clone().addScaledVector(fwdOf(), 0.4).addScaledVector(rightOf(), 0.14).addScaledVector(upOf(), -0.2), q0 = dcam.q.clone();
    tween(1.0, k => { const e = easeO(k); u.position.lerpVectors(p0, wp, e); u.position.y += 0.08 * Math.sin(Math.PI * e); u.quaternion.slerpQuaternions(q0, wq, e); }, () => {
      par.attach(u); desk.plugged = true; S4.scr.material = S4.scrOn; S4.scrLight.intensity = 3.2; audio.play("key", { bypass: true, vol: 0.9 }); desk.mode = "seat";
      script([[400, "YOU", "My own drive. Nothing of his gets copied unless I sit through it."]]); if (!gp.on) seatHover(mouseP.x, mouseP.y);
    });
  }
  function monitorZoom() {
    if (!desk.plugged) { script([[200, "YOU", "Locked tight. My own drive goes in the computer first."]]); return; }
    desk.mode = "zoom"; setHov(null); const m = MON(); dcamTo(m.p, m.look, m.fov, 1.1, () => openDesktop());
  }

  // ----- the Mac: desktop, Finder, QuickTime -----
  let winToastT = 0;
  function wToast(title, text) { const t = $("wtoast"); if (!t) return; t.innerHTML = `<b>${title}</b><span>${text}</span>`; t.classList.add("show"); clearTimeout(winToastT); winToastT = setTimeout(() => t.classList.remove("show"), 4200); }
  function deskBuild() {
    const w = $("win"); if (!w || w.dataset.built) return; w.dataset.built = 1;
    w.innerHTML = '<div class="wall"></div><div class="mb">' + APPLE + '<b id="wapp">Finder</b><span>File</span><span>Edit</span><span>View</span><span>Go</span><span>Window</span><span>Help</span><span class="r"><span>Thu 11:47 PM</span></span></div>' +
      '<div id="wamenu"><div id="wlock">Lock Screen</div></div><div class="icons">' + ICONS.map((r, i) => `<div class="ico" data-i="${i}">${ICSVG[r.k === "vid" ? "vid" : r.id]}<span>${r.label}</span></div>`).join("") + '</div>' +
      '<div class="wnd" id="wexp"><div class="tb"><span class="tl"><i data-close="1"></i><i></i><i></i></span><span class="ttl" id="wexpT"></span></div><div class="mn"><div class="sd" id="wexpS"></div><div class="bd" id="wexpB"></div></div></div>' +
      '<div class="wnd" id="wplayer"><div class="tb"><span class="tl"><i></i><i></i><i></i></span><span class="ttl" id="wplT"></span></div><div class="hole"></div><div class="ctl"><span>▶</span><div class="sc"><i id="wplFill"></i></div><span id="wplTime">0:00</span></div></div>' +
      '<div id="vcopy"><div class="t"></div><div class="s"></div><div class="pb"><i></i></div><div class="h"><span>Cancel and you lose the copy.</span><button data-cancel="1">Cancel</button></div></div>' +
      '<div id="wtoast"></div><div class="dock"><i class="dk1" data-open="hd"></i><i class="dk2"></i><i class="dk3"></i><i class="dk4"></i><i class="dk5"></i></div>';
    w.addEventListener("click", e => {
      const ic = e.target.closest(".ico");
      if (ic) { desk.sel = +ic.dataset.i; deskRender(); audio.play("key", { bypass: true, vol: 0.25 }); }
      else if (e.target.closest("[data-cancel]")) { if (vid.on) videoEnd(true); }
      else if (e.target.closest("[data-close]")) expClose();
      else if (e.target.closest("[data-open]")) expOpen(e.target.closest("[data-open]").dataset.open);
      else if (e.target.closest("#wlock")) { $("wamenu").classList.remove("show"); closeDesktop(); }
      else if (e.target.closest(".mb svg")) $("wamenu").classList.toggle("show");
      else $("wamenu").classList.remove("show");
    });
    w.addEventListener("dblclick", e => { const ic = e.target.closest(".ico"); if (ic) deskOpenIcon(+ic.dataset.i); });
  }
  function deskRender() { const w = $("win"); if (!w) return; w.querySelectorAll(".ico").forEach((n, i) => { n.classList.toggle("sel", i === desk.sel); n.classList.toggle("done", ICONS[i].k === "vid" && !!desk.seen[ICONS[i].id]); }); }
  function deskMove(d) { desk.sel = (desk.sel + d + ICONS.length) % ICONS.length; audio.play("key", { bypass: true, vol: 0.3 }); deskRender(); }
  function openDesktop() {
    desk.mode = "desktop"; desk.sel = 2; deskBuild(); deskRender(); $("wamenu").classList.remove("show"); $("win").classList.add("show"); audio.play("key", { bypass: true, vol: 0.5 });
  }
  function closeDesktop() {
    if (desk.mode !== "desktop" || vid.on) return; if (desk.win) expClose();
    $("win").classList.remove("show"); $("wtoast").classList.remove("show"); desk.mode = "zoom"; const s = SEAT();
    dcamTo(s.p, s.look, s.fov, 1.0, () => { desk.mode = "seat"; if (!gp.on) seatHover(mouseP.x, mouseP.y); });
  }
  function deskOpenIcon(i) {
    const r = ICONS[i]; if (!r || desk.mode !== "desktop") return;
    if (r.k === "vid") { if (desk.seen[r.id]) wToast("Already copied", r.label + " is on your drive."); else videoStart(r.id); } else expOpen(r.id);
  }
  const SIZE = { t9: "184 MB", t14: "413 MB" };
  function expOpen(id) {
    const done = VIDS.filter(v => desk.seen[v.id]), B = $("wexpB"), name = { hd: "Macintosh HD", usb: "USB Drive", bin: "Trash" }[id] || "Macintosh HD";
    $("wexpT").textContent = name;
    $("wexpS").innerHTML = '<h6>Favorites</h6><div>AirDrop</div><div>Recents</div><div>Applications</div><div>Desktop</div><h6>Locations</h6><div class="' + (id === "hd" ? "on" : "") + '">Macintosh HD</div><div class="' + (id === "usb" ? "on" : "") + '">USB Drive</div><div class="' + (id === "bin" ? "on" : "") + '">Trash</div>';
    const hd = '<div class="hd"><span>Name</span><span>Date Modified</span><span>Size</span><span>Kind</span></div>';
    if (id === "hd") B.innerHTML = hd + ["Applications", "Library", "System", "Users"].map(n => '<div class="rw"><span>' + n + '</span><span>Yesterday</span><span>--</span><span>Folder</span></div>').join("") + '<div class="cap">118 GB available<i><b style="width:75%"></b></i></div>';
    else if (id === "usb" && done.length) B.innerHTML = hd + done.map(v => '<div class="rw"><span>' + ICSVG.vid + v.title + '</span><span>Today, 11:47 PM</span><span>' + SIZE[v.id] + '</span><span>QuickTime movie</span></div>').join("") + '<div class="cap">' + done.length + ' of ' + VIDS.length + ' items</div>';
    else B.innerHTML = '<div class="em">No items</div>';
    $("wexp").classList.add("show"); desk.win = "exp"; $("wapp").textContent = "Finder"; audio.play("key", { bypass: true, vol: 0.3 });
  }
  function expClose() { $("wexp").classList.remove("show"); desk.win = null; }
  function deskBack() { if (desk.win) expClose(); else closeDesktop(); }

  function deskKey(e) {
    const c = e.code; if (e.repeat && !/^(ArrowUp|ArrowDown|KeyW|KeyS)$/.test(c)) return;
    if (/^(Space|ArrowUp|ArrowDown)$/.test(c)) e.preventDefault();
    if (vid.on) { if (/^(KeyQ|Backspace|Escape)$/.test(c)) videoEnd(true); return; }
    if (desk.mode === "hide") return;
    if (desk.mode === "dgrab") { if (/^(Enter|KeyE|Space)$/.test(c)) driveCollect(); return; }
    if (desk.mode === "doc") { if (/^(Enter|KeyE|Space|KeyQ|Backspace|Escape)$/.test(c)) noteClose(); return; }
    if (desk.mode === "seat") { if (/^(KeyW|KeyA|KeyS|KeyD|Space|ShiftLeft|ShiftRight|KeyQ|Backspace|Escape|ArrowDown)$/.test(c)) tryStand(); return; }
    if (desk.mode !== "desktop") return;
    if (c === "ArrowUp" || c === "KeyW") deskMove(-1); else if (c === "ArrowDown" || c === "KeyS") deskMove(1);
    else if (c === "Enter" || c === "KeyE" || c === "Space") deskOpenIcon(desk.sel); else if (c === "KeyQ" || c === "Backspace" || c === "Escape") deskBack();
  }
  // ---------- he comes back: the office, the closet, the drive ----------
  // Thorne spots someone on the hall camera. You hide behind the desk (the closets are no good). He comes in, finds the screen still on, calls it in, checks the closet, leaves a drive.
  function intruderStart() {
    const S4 = f4; if (!S4 || S4.sq) return; S4.sq = { st: "warn", t: 0, nag: 7, no: 0, T: 0, ev: [] }; S4.doorOpen = 0;
    S4.lockBox = { x: 0, z: S4.door.z, hx: 1.3, hz: 0.5 }; boxes.push(S4.lockBox);
    interactables.forEach(i => { if (i.kind === "closet" || i.kind === "hidespot") i.active = true; });
    audio.music("stealth", { fade: 1 });
    script([[500, "GEN", "Soldier. Stop. Someone is coming. I have him on the hall camera."], [4300, "YOU", "Who is it?"], [5700, "GEN", "Hide. Hide, now! Please, hurry!"]]);
  }
  function closetNo() {
    const q = f4 && f4.sq; if (!q || q.st !== "warn" || q.no > 0) return; q.no = 4.5;
    script([[100, "GEN", "No, no, not there! He will find you at once! Behind the desk! The desk!"]]);
  }
  function hideStart() {
    const S4 = f4, q = S4 && S4.sq; if (!q || q.st !== "warn" || desk.on) return;
    q.st = "scene"; q.T = 0; desk.on = true; desk.mode = "hide"; stopMoving(); P.vx = P.vz = 0; SG.g.visible = false;
    interactables.forEach(i => { if (i.kind === "closet" || i.kind === "hidespot") i.active = false; });
    dcam.p.copy(camera.position); dcam.q.copy(camera.quaternion); dcam.fov = camera.fov;
    audio.play("creak", { bypass: true, vol: 0.3 }); dcamTo(new THREE.Vector3(-0.42, 0.95, -35.8), new THREE.Vector3(0.9, 1.0, -28), 72, 1.0, null, 0.06);
    // the boss: a black shape against the lit room. His face stays hidden for now.
    const B = makeBossModel([]), blm = new THREE.LineBasicMaterial({ color: 0x5dff9a, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false }); q.lines = [];
    B.g.traverse(m => { if (m.isMesh && m.geometry.attributes.position) {   /* the coat tails have no points until the cloth is first stepped */ const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 22), blm); l.renderOrder = 999; l.visible = false; l.frustumCulled = false; m.add(l); q.lines.push(l); } });
    B.g.scale.setScalar(0.85); B.g.visible = false; B.g.position.set(0, 0, -23.4); scene.add(B.g); B.eyeL.intensity = 0.7;
    const e = { grp: B.g, parts: { thL: B.LL.hp, knL: B.LL.kn, thR: B.RL.hp, knR: B.RL.kn, hips: B.hips, ts: B.ts, shL: B.L.sh, elL: B.L.el, shR: B.R.sh, elR: B.R.el, head: B.head } };
    { const hd = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.015, 0.04), new THREE.MeshStandardMaterial({ color: 0x0a0a0c })); hd.position.set(0, -0.6, 0.03); hd.visible = false; B.L.el.add(hd); e.hd = hd; }
    q.cam = new THREE.PerspectiveCamera(); q.boss = e; q.ph = 0; q.pos = new THREE.Vector3(0, 0, -23.4);
    const say_ = (t, who, txt) => q.ev.push([t, () => script([[0, who, txt]])]);
    say_(1.4, "YOU", "General, you have to be clearer. Who is coming? What is—");
    q.ev.push([4.9, () => script([[0, "GEN", "SHHHH!"]])]);
    q.ev.push([6.0, () => { S4.doorOpen = 1; audio.play("doors", { bypass: true, vol: 0.9 }); e.grp.visible = true; }]);
    say_(9.6, "GENERAL NULL", "Someone is here.");
    q.ev.push([11.4, () => { q.ear = true; }]); say_(11.8, "GENERAL NULL", "Attention all units. We have an intruder. Find him immediately. Do not let him leave the building.");
    q.ev.push([19.6, () => { q.ear = false; }]); say_(20.0, "GENERAL NULL", "I will find you.");
    say_(22.6, "GEN", "That is General Null. He owns this company. Every guard in this building answers to him.");
    q.ev.push([25.4, () => { audio.play("creak", { bypass: true, vol: 0.7 }); const c = S4.closets[1]; tween(0.9, k => { c.leafL.rotation.y = -1.7 * k; c.leafR.rotation.y = 1.7 * k; }); }]);
    say_(27.4, "GENERAL NULL", "No one.");
    q.ev.push([29.0, () => { audio.play("creak", { bypass: true, vol: 0.6 }); const c = S4.closets[1]; tween(0.8, k => { c.leafL.rotation.y = -1.7 * (1 - k); c.leafR.rotation.y = 1.7 * (1 - k); }); }]);
    q.ev.push([35.4, () => { e.hd.visible = true; }]);
    q.ev.push([36.8, () => { e.hd.visible = false; S4.drive.visible = true; audio.play("paper", { bypass: true, vol: 0.9 }); }]);
    say_(37.4, "GENERAL NULL", "I need to find a safe way to take this out of everyone's hands.");
    q.ev.push([49.6, () => { S4.doorOpen = 0; audio.play("doors", { bypass: true, vol: 0.8 }); e.grp.visible = false; }]);
    q.ev.push([51.2, () => { script([[0, "GEN", "He is gone. The drive on the desk, soldier. Sit down and take it."]]); sqRelease(); }]);
    // where he is when: [time, x, z]
    q.path = [[6.0, 0, -23.4], [8.8, 0, -27.8], [20.6, 0, -27.8], [25.2, 5.9, -30.2], [29.4, 5.9, -30.2], [34.3, 0.55, -33.35], [42.0, 0.55, -33.35], [47.6, 0, -24.4], [49.6, 0, -22.4]];
  }
  function sqRelease() {
    const S4 = f4, q = S4.sq; q.st = "take"; for (const id of ["vtag", "vtag2", "vtag3"]) { const t_ = $(id); if (t_) t_.style.display = "none"; } if (q.boss) { scene.remove(q.boss.grp); q.boss = null; }
    S4.drive.userData.dl.visible = true;   // the visor marks it
    dcamTo(new THREE.Vector3(-1.05, CFG.eye + domeOff, -35.78), new THREE.Vector3(0.2, CFG.eye - 0.2, -29), 75, 1.2, () => {
      P.x = -1.05; P.z = -35.78; P.yaw = Math.PI; P.pitch = -0.05; P.vx = P.vz = 0; desk.on = false; desk.mode = null; SG.g.visible = S4.has; if (!gp.on && !tc.on) canvas.requestPointerLock();
      interactables.forEach(i => { if (i.kind === "chair") i.active = true; });
    });
  }
  // The drive: sit at the desk, pick it up (it comes to you), E to collect.
  function driveGlide() {
    const S4 = f4; if (desk.mode !== "seat") return; desk.mode = "glide"; setHov(null); audio.play("paper", { bypass: true, vol: 0.7 });
    const m = S4.drive, pivot = new THREE.Group(); scene.add(pivot); m.updateWorldMatrix(true, false); m.getWorldPosition(pivot.position); m.getWorldQuaternion(pivot.quaternion); pivot.updateMatrixWorld(true); pivot.attach(m);
    const p0 = pivot.position.clone(), q0 = pivot.quaternion.clone(), p1 = dcam.p.clone().addScaledVector(fwdOf(), 0.42).addScaledVector(upOf(), -0.04), q1 = dcam.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2.4, 0.4, 0)));
    tween(0.9, k => { const e = easeO(k); pivot.position.lerpVectors(p0, p1, e); pivot.position.y += 0.12 * Math.sin(Math.PI * e); pivot.quaternion.slerpQuaternions(q0, q1, e); pivot.scale.setScalar(1 + 1.6 * e); }, () => {
      desk.mode = "dgrab"; desk.pivot = pivot; let d = $("dprompt"); if (!d) { d = document.createElement("div"); d.id = "dprompt"; document.body.appendChild(d); } d.textContent = gp.on ? "\u25A1   COLLECT" : "E   COLLECT"; d.classList.add("on");
    });
  }
  function driveCollect() {
    const S4 = f4; if (desk.mode !== "dgrab") return; const d = $("dprompt"); if (d) d.classList.remove("on");
    S4.drive.userData.dl.visible = false; audio.play("ding", { bypass: true, vol: 0.6 }); const pv = desk.pivot; desk.pivot = null; desk.mode = "glide";
    foldAdd(pv, "drive", () => { S4.drive.visible = false; desk.mode = "seat"; foldTake(); });
    S4.sq.st = "leave"; if (S4.lockBox) { boxes.splice(boxes.indexOf(S4.lockBox), 1); S4.lockBox = null; }
    script([[400, "YOU", "Sunshine. I have it."], [3000, "GEN", "Good. Now get back to the elevator and meet me on the rooftops. They know you have escaped containment. The main entrance will be crawling with guards, so do not take the lobby."]]);
    mansionAlert(); setTimeout(() => { if (desk.mode === "seat") standUp(); }, 7500);
  }
  function elevatorGo() {
    if (!f4 || !f4.alert) return; interactables.forEach(i => { if (i.kind === "elevator") i.active = false; }); audio.play("ding", { bypass: true, vol: 0.7 }); audio.play("doors", { bypass: true, vol: 0.8 });
    el.fade.classList.add("on"); setTimeout(() => { if (floorIdx + 1 < FLOORS.length) loadFloor(floorIdx + 1); }, 1400);
  }
  function mansionAlert() {
    const S4 = f4; S4.alert = true; audio.music("action", { fade: 1.2 }); flash("#ff2a3a", 0.35, 900);
    for (const [tx, ty, yaw] of [[15, 22, 0], [21, 22, 0], [13, 19, 1.2], [23, 19, -1.2]]) S4.spawnMan(tx, ty, yaw);
    for (const e of enemies) if (e.alive) { const to = nav.randomNear(e.x, e.z, 10); e.lastX = to.x; e.lastZ = to.z; startSearch(e); }   // the alarm is up, but nobody knows where you are
    interactables.forEach(i => { if (i.kind === "elevator") i.active = true; });
  }
  function sqTick(dt) {
    const S4 = f4, q = S4.sq; q.no = Math.max(0, q.no - dt);
    if (q.st === "take" && S4.drive.visible) { const pu = 0.5 + 0.5 * Math.sin(S4.t * 5); S4.drive.material.emissive.setRGB(0.05 + 0.1 * pu, 0.5 + 0.5 * pu, 0.2 + 0.2 * pu); }
    if (q.st === "warn") { q.t += dt; if (q.t > q.nag + 6) { q.t = q.nag; script([[0, "GEN", "Behind the desk! Quickly, soldier, he is almost at the door!"]]); } return; }
    if (q.st !== "scene") return; q.T += dt; while (q.ev.length && q.T >= q.ev[0][0]) q.ev.shift()[1]();
    const b = q.boss; if (!b) return; const pa = q.path;
    { const sc = b.grp.visible; for (const l of q.lines) l.visible = sc;   // the visor outlines him while it reads him
      if (q.T > 2) { const w = clamp(Math.sin(Math.PI * clamp((q.T - 9.2) / 4.6, 0, 1)), 0, 1), w2 = clamp(Math.sin(Math.PI * clamp((q.T - 36.8) / 4.6, 0, 1)), 0, 1), tg = (b.grp.visible ? new THREE.Vector3(b.grp.position.x, 1.35, b.grp.position.z) : new THREE.Vector3(0, 1.35, -27)).lerp(new THREE.Vector3(0, 1.55, -34.96), w).lerp(new THREE.Vector3(0.55, 1.1, -34.34), w2);
        q.cam.position.copy(dcam.p); q.cam.lookAt(tg); dcam.q.slerp(q.cam.quaternion, 1 - Math.exp(-3 * dt)); } } let i = 0; while (i < pa.length - 1 && q.T > pa[i + 1][0]) i++;
    const a = pa[i], c = pa[Math.min(i + 1, pa.length - 1)], k = c[0] > a[0] ? clamp((q.T - a[0]) / (c[0] - a[0]), 0, 1) : 1, nx = a[1] + (c[1] - a[1]) * k, nz = a[2] + (c[2] - a[2]) * k;
    const dx = nx - q.pos.x, dz = nz - q.pos.z, sp = Math.hypot(dx, dz) / Math.max(dt, 1e-3); q.pos.set(nx, 0, nz);
    const P_ = b.parts, amp = Math.min(1, sp / 1.4); q.ph += sp * dt * 2.6; const s = Math.sin(q.ph), cc = Math.cos(q.ph);
    b.grp.position.set(nx, 0, nz);
    let yaw = b.grp.rotation.y; if (sp > 0.25) yaw = Math.atan2(dx, dz); else if (q.T > 8.8 && q.T < 25 ) yaw = Math.atan2(0 - nx, -34 - nz); else if (q.T >= 25 && q.T < 29.4) yaw = Math.PI / 2; else if (q.T >= 35 && q.T < 41.6) yaw = Math.PI;
    let d = yaw - b.grp.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); b.grp.rotation.y += d * Math.min(1, dt * 7);
    P_.thL.rotation.x = s * 0.7 * amp; P_.thR.rotation.x = -s * 0.7 * amp; P_.knL.rotation.x = Math.max(0, cc) * 0.8 * amp; P_.knR.rotation.x = Math.max(0, -cc) * 0.8 * amp; P_.hips.position.y = 1.0 + Math.abs(s) * 0.025 * amp;
    q.ek = (q.ek || 0) + ((q.ear ? 1 : 0) - (q.ek || 0)) * (1 - Math.exp(-6 * dt)); const ek = q.ek;   // his left hand goes up to his ear, and stays there
    const sm_ = (a, b2, t) => { const k = clamp((q.T - a) / (b2 - a), 0, 1); return k * k * (3 - 2 * k) * 1; }, pk = sm_(34.4, 35.2) * (1 - sm_(35.4, 36.2)), pl = sm_(35.4, 36.6) * (1 - sm_(36.8, 37.8));   // pocket, then out over the desk
    { let a = [s * 0.5 * amp, 0, 0.05, -0.15, 0], mix = (t, w) => { for (let k = 0; k < 5; k++) a[k] += (t[k] - a[k]) * w; };
      mix([-1.717, 0.541, -0.081, -2.417, -0.964], ek); mix([0.679, 0.103, 0.084, -1.705, -0.704], pk); mix([-0.747, 0.861, 0.037, -0.935, -0.442], pl);
      P_.shL.rotation.set(a[0], a[1], a[2]); P_.elL.rotation.set(a[3], a[4], 0); P_.ts.rotation.x = 0.38 * pl; }
    P_.shR.rotation.set(-s * 0.5 * amp, 0, -0.05); P_.elR.rotation.x = -0.15; P_.head.rotation.y = (q.T > 8.8 && q.T < 12 ? Math.sin((q.T - 8.8) * 1.2) * 0.4 : 0) + 0.12 * ek; P_.head.rotation.z = -0.1 * ek;
    // the visor reads him, then the screen
    { camera.updateMatrixWorld();
      const rect = (pts) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, ok = true; for (const [x, y, z] of pts) { _tv.set(x, y, z).project(camera); if (_tv.z > 1) ok = false; const px = (_tv.x * 0.5 + 0.5) * innerWidth, py = (-_tv.y * 0.5 + 0.5) * innerHeight; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } return ok ? [x0, y0, x1, y1] : null; };
      const show = (id, on, r, label, scan, bad) => { const el_ = $(id); if (!el_) return; if (!on || !r) { el_.style.display = "none"; return; } el_.classList.toggle("bad", !!bad); el_.style.display = "block"; el_.style.left = r[0] + "px"; el_.style.top = r[1] + "px"; el_.style.width = (r[2] - r[0]) + "px"; el_.style.height = (r[3] - r[1]) + "px"; el_.classList.toggle("sc", scan); if (el_.dataset.l !== label) { el_.dataset.l = label; el_.innerHTML = "<b>" + label + "</b>"; } };
      const bo = q.T > 6.4 && b.grp.visible, mo = q.T > 9.7 && q.T < 16.5;
      show("vtag", bo, bo && rect([[nx - 0.4, 0.05, nz], [nx + 0.4, 2.2, nz]]), q.T < 7.3 ? "SCANNING..." : "GENERAL NULL<br>OWNER AND CEO", q.T < 7.3);
      { const dr = q.T > 36.9 && q.T < 44.5 && S4.drive.visible, rr = dr && rect([[0.44, 1.06, -34.42], [0.66, 1.16, -34.26]]); if (rr) { rr[0] -= 22; rr[1] -= 22; rr[2] += 22; rr[3] += 22; } const res = q.T >= 38.2;
        if (res && !q.bad) { q.bad = true; audio.play("buzz", { bypass: true, vol: 0.5 }); }
        show("vtag3", dr, rr, res ? "NO INFORMATION AVAILABLE<br>CONTENTS UNSTABLE" : "SCANNING...", !res, res); }
      show("vtag2", mo, mo && rect([[-0.55, 1.37, -34.96], [0.55, 1.99, -34.96]]), q.T < 10.6 ? "SCANNING..." : "LEFT ON", q.T < 10.6); }
    const si = Math.floor(q.ph / Math.PI); if (si !== q.si) { q.si = si; if (sp > 0.8) audio.play("stepE", { pos: { x: nx, y: 0.1, z: nz }, vol: 0.55, rate: 0.85 }); }
  }
  // The tapes: a test room seen through one ceiling camera. The same shot plays both; Test 14 ends the way the whole story turns.
  function videoStart(kind) {
    const fin = kind === "t14", v = fin ? { dieT: 26, fall: true, end: 44 } : { dieT: 22.1, fall: false, tight: true, end: 37 };
    cnBuild(["test"]); const S = CN.shots.test; S.v = v; cnShow("test");
    const sub = t => setSub("TEST SUBJECT", t, true), scream = (rate, vol, bad) => audio.play(bad ? "screamX" : "scream", { bypass: true, rate, vol }), card = t => { $("vcap").classList.add("black"); $("vcapB").textContent = t; };
    vid.ev = fin ? [
      [8.0, () => sub("...where... what is that?")], [12.0, () => { sub("PLEASE TAKE IT OFF!"); scream(1, 0.75); }], [15.4, () => { sub("NO NO NOOO!"); scream(0.92, 0.9, true); }],
      [19.3, () => { sub("AAAAAAAAAAAH!"); scream(1.04, 1, true); }], [22.6, () => scream(0.95, 0.8, true)], [24.2, () => scream(1, 0.45, true)], [26.0, () => setSub(null)],
      [28.9, () => audio.play("impact", { bypass: true, vol: 1 })], [29.6, () => audio.play("powerdown", { bypass: true, vol: 0.9 })],
      [35.0, () => card("")], [36.0, () => card("TEST SUCCESSFUL.")], [39.5, () => card("TEST SUCCESSFUL.\nSUNSHINE IS READY.")]
    ] : [
      [8.5, () => sub("...it's getting tight...")], [12.0, () => { sub("It's getting too tight! Too tight! Take it off, please!"); scream(1.06, 0.7); audio.play("creak", { bypass: true, vol: 0.5 }); }], [15.4, () => { sub("TOO TIGHT! TAKE IT OFF!"); scream(0.95, 0.85); audio.play("creak", { bypass: true, vol: 0.6 }); }],
      [17.6, () => $("vcens").classList.add("on")], [19.0, () => { sub("AAAAAAAAH!"); scream(0.9, 1); }], [22.1, () => { setSub(null); audio.play("crack", { bypass: true, vol: 1 }); }], [22.4, () => audio.play("squelch", { bypass: true, vol: 0.95 })],
      [29.0, () => card("")], [30.0, () => card("TEST 09: INCOMPLETE.")], [33.0, () => card("TEST 09: INCOMPLETE.\nHEADSET FAILED. SUBJECT LOST.")]
    ];
    $("vcens").classList.remove("on"); vid.on = true; vid.t = 0; vid.kind = kind; vid.end = v.end; desk.mode = "video"; expClose(); $("wamenu").classList.remove("show"); document.body.classList.add("wplay"); $("win").classList.add("play"); $("wplayer").classList.add("show"); $("wplT").textContent = VIDS.find(x => x.id === kind).title; $("wapp").textContent = "QuickTime Player";
    requestAnimationFrame(() => { const h = $("wplayer").querySelector(".hole").getBoundingClientRect(), W_ = innerWidth, H_ = innerHeight; $("win").querySelector(".wall").style.clipPath = `polygon(evenodd, 0 0, ${W_}px 0, ${W_}px ${H_}px, 0 ${H_}px, 0 0, ${h.left}px ${h.top}px, ${h.left}px ${h.bottom}px, ${h.right}px ${h.bottom}px, ${h.right}px ${h.top}px, ${h.left}px ${h.top}px)`; }); $("vcopy").querySelector(".t").textContent = "Copying 1 item to \"USB Drive\"";
    vhsV = 1; $("vhs").classList.add("on"); $("bars").style.display = "none"; $("vcap").className = "on"; $("vcapA").textContent = VIDS.find(x => x.id === kind).cam; $("vcapB").textContent = ""; $("vcopy").querySelector("i").style.width = "0";
    audio.stopMusic(0.8);
  }
  function videoTick(real) {
    const S = CN.shots.test; if (!S) return; vid.t += real;
    { const pc = Math.min(100, Math.floor(vid.t / vid.end * 100)), vc = $("vcopy"); vc.querySelector(".s").textContent = `${VIDS.find(x => x.id === vid.kind).title}: ${pc}% of 100%`; vc.querySelector("i").style.width = pc + "%"; $("wplFill").style.width = pc + "%"; const fm = s_ => Math.floor(s_ / 60) + ":" + String(Math.floor(s_ % 60)).padStart(2, "0"); $("wplTime").textContent = fm(vid.t) + " / " + fm(vid.end); }
    S.tick(vid.t, 0, real); S.cam(vid.t, 0); camera.updateProjectionMatrix();
    const cs = $("vcens"); if (cs.classList.contains("on") && S.sub) {   // the black box that hides his head, glued to it
      camera.updateMatrixWorld(); S.g.updateMatrixWorld(true); const hp_ = new THREE.Vector3(); S.sub.head.getWorldPosition(hp_); hp_.y -= 0.15;
      const rt = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), a = hp_.clone().project(camera), b = hp_.clone().addScaledVector(rt, 0.17).project(camera), W_ = innerWidth, H_ = innerHeight;
      const hw = Math.abs(b.x - a.x) * W_ / 2, hh = hw * 1.4, cx = (a.x * 0.5 + 0.5) * W_ + (Math.random() - 0.5) * 2, cy = (-a.y * 0.5 + 0.5) * H_;
      cs.style.left = (cx - hw) + "px"; cs.style.top = (cy - hh) + "px"; cs.style.width = (hw * 2) + "px"; cs.style.height = (hh * 2) + "px"; }
    while (vid.ev.length && vid.t >= vid.ev[0][0]) vid.ev.shift()[1]();
    if (vid.t >= vid.end) videoEnd(false);
  }
  function videoEnd(skipped) {
    if (!vid.on) return; const kind = vid.kind, watched = !skipped;
    vid.on = false; cnEnd(); setSub(null); vhsV = 0; $("vhs").classList.remove("on"); $("bars").style.display = ""; $("vcap").className = ""; $("vcens").classList.remove("on"); desk.mode = "desktop"; $("win").classList.add("show"); $("win").classList.remove("play"); document.body.classList.remove("wplay"); $("wplayer").classList.remove("show"); $("wapp").textContent = "Finder"; $("win").querySelector(".wall").style.clipPath = ""; $("win").classList.remove("play"); document.body.classList.remove("wplay"); $("wplayer").classList.remove("show"); $("wapp").classList.remove("on"); $("win").querySelector(".wall").style.clipPath = "";
    audio.music("stealth", { fade: 2 });
    if (watched) desk.seen[kind] = true;
    if (!watched) script([[300, "YOU", "Upload cancelled. It has to run all the way through."]]);
    if (watched && kind === "t9") script([[900, "YOU", "...Those were people."]]);
    if (watched && kind === "t14") script([[1200, "YOU", "Test successful. Sunshine is ready. It was never finished, General. It is finished now."]]);
    deskRender(); wToast(watched ? "Copy complete" : "Copy cancelled", watched ? VIDS.find(x => x.id === kind).title + " is on your drive." : "Nothing was saved. It has to run all the way through."); deskCheckAll(watched && kind === "t14" ? 6000 : 1500);
  }
  function deskCheckAll(delay) {
    if (!f4 || f4.ending > 0) return;
    const left = deskLeft();
    if (left === 0 && desk.plugged && !desk.usbTaken) { script([[delay, "GEN", "That is all of it. Now take your own drive out of the machine. Leave nothing of yours behind."]]); setTimeout(() => closeDesktop(), 2600); }
    else if (left === 0) { if (!f4.allDone) { f4.allDone = true; script([[delay, "GEN", "That is all of it. Get up, soldier. Get up."]]); } setTimeout(() => closeDesktop(), 2600); }
    else if (desk.seen.t14) script([[delay + 4000, "GEN", "Do not stop there. Every note and every upload. I need all of it. " + left + " left."]]);
  }

  // ---------- the armory: a bright supply room. Take the ammo and he finds you ----------
  let f5 = null, f6 = null, fin = null;
  function goNextFloor() { el.fade.classList.add("on"); setTimeout(() => { if (floorIdx + 1 < FLOORS.length) loadFloor(floorIdx + 1); }, 1300); }
  // ---------- third-party props (see CREDITS.md) ----------
  // Free CC0 models from Poly Haven, loaded once and cloned. They stand on the floor at (x, z), scaled so their longest side (L) or their height (h) is what we ask for.
  const propCache = {}, gltfLoader = new GLTFLoader();
  const loadProp = id => propCache[id] || (propCache[id] = new Promise(res => gltfLoader.load(`./assets/models/${id}/${["office_desk", "computer_desk", "office_chair", "executive_chair", "closet", "kh23_missile", "apple_imac"].includes(id) ? "scene" : id}.${id === "office_chair" ? "glb" : "gltf"}`, g => { g.scene.traverse(m => { if (m.isMesh) { (Array.isArray(m.material) ? m.material : [m.material]).forEach(q => { if (q && !q.userData.surfU) q.userData.surfU = new THREE.Vector4(Math.random() * 90, 0.25, 1, 0); }); } }); res(g.scene); }, undefined, () => res(null))));
// The Apple iMac (CC BY 4.0, see CREDITS.md). Its glass is baked into the front texture, so the live screen is a second quad laid over the glass. The quad is built in the
  // front mesh's own coordinates (numbers read from scene.gltf), so it follows the model's rotation and scale. Pass the screen material you want it to show.
  let imacGeo = null;
  const imacScreenGeo = () => {
    if (imacGeo) return imacGeo;
    const X0 = -2.6172, X1 = 0.4726, Y0 = 1.0887, Y1 = 3.2042, U0 = 0.0067, U1 = 0.9933, V0 = 0.224, V1 = 0.899, Z = -1.1662 + 0.02;
    const px = u => X1 - (u - U0) / (U1 - U0) * (X1 - X0), py = v => Y1 - (v - V0) / (V1 - V0) * (Y1 - Y0);
    const a = 46 / 1024, b = 977 / 1024, lo = 355 / 1024, hi = 880 / 1024;   // the glass inside the 1024px front texture (the picture is stored upside down)
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([px(a), py(hi), Z, px(b), py(hi), Z, px(a), py(lo), Z, px(b), py(lo), Z], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    return (imacGeo = g);
  };
  const imacFront = m => m.getObjectByName("Object_5");
  function imacAddScreen(m, mat) { const f = imacFront(m); if (!f) return null; const q = new THREE.Mesh(imacScreenGeo(), mat); mat.side = THREE.DoubleSide; q.castShadow = q.receiveShadow = false; f.add(q); return q; }
  function placeProp(id, o) {
    loadProp(id).then(src => {
      if (!src) return; const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
      const k = o.h ? o.h / sz.y : o.L ? o.L / Math.max(sz.x, sz.z) : o.s || 1; m.scale.multiplyScalar(k); m.rotation.y = o.ry || 0; m.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()); m.position.set(o.x - c.x, (o.y || 0) - b2.min.y, o.z - c.z); m.traverse(q => { if (q.isMesh) { q.castShadow = q.receiveShadow = true; } });
      m.traverse(q => { if (q.isMesh && tinyMesh(q)) { q.castShadow = false; q.userData.noAO = true; } q.updateMatrix(); q.matrixAutoUpdate = false; });   // props never move on their own: freeze their local matrices
      (o.parent || levelGroup).add(m); m.updateMatrixWorld(true); if (o.onload) o.onload(m); if (o.solid) { const b3 = new THREE.Box3().setFromObject(m); boxes.push({ x: (b3.min.x + b3.max.x) / 2, z: (b3.min.z + b3.max.z) / 2, hx: (b3.max.x - b3.min.x) / 2, hz: (b3.max.z - b3.min.z) / 2 }); }
    });
  }
  function buildArmory() {
    const add = m => { levelGroup.add(m); return m; };
    scene.fog = new THREE.FogExp2(0xaab2b9, 0.004); scene.background = new THREE.Color(0xaab2b9);
    const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.1, ...o });
    const wallM = M(0xc3c8cd, { roughness: 0.92 }), trim = M(0x7f8993, { roughness: 0.6 }), ceilM = M(0xd6dadd, { roughness: 0.95 }), steel = M(0x7b848d, { metalness: 0.8, roughness: 0.4 }),
      boardM = M(0xaab2b9, { metalness: 0.6, roughness: 0.45 }), dark = M(0x1b1e22, { metalness: 0.5, roughness: 0.5 }), olive = M(0x4a5a34), stock = M(0x3b3326), yel = M(0xd9b72f), navy = M(0x25343f), plate = M(0x56606a, { metalness: 0.5 }), helm = M(0x3d4a2f, { roughness: 0.55 });
    const bx = (w, h, d, x, y, z, m, par) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); (par || levelGroup).add(q); return q; };
    const solid = (w, h, d, x, y, z, m) => { const q = bx(w, h, d, x, y, z, m); boxes.push({ x, z, hx: w / 2, hz: d / 2 }); blockers.push(q); return q; };
    // white tile floor, light grey walls
    const tcv = document.createElement("canvas"); tcv.width = tcv.height = 256; { const x = tcv.getContext("2d"); x.fillStyle = "#98a0a7"; x.fillRect(0, 0, 256, 256); x.fillStyle = "#f4f6f7"; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) x.fillRect(i * 128 + 3, j * 128 + 3, 122, 122); }
    const ft = new THREE.CanvasTexture(tcv); ft.wrapS = ft.wrapT = THREE.RepeatWrapping; ft.repeat.set(14.4, 11.4); ft.anisotropy = 4; ft.colorSpace = THREE.SRGBColorSpace;
    bx(14.4, 0.2, 11.4, 0, -0.1, 0, M(0xffffff, { map: ft, roughness: 0.28, metalness: 0.05 })); bx(14.4, 0.2, 11.4, 0, 3.7, 0, ceilM);
    solid(0.4, 3.8, 11.4, -7.2, 1.9, 0, wallM); solid(0.4, 3.8, 11.4, 7.2, 1.9, 0, wallM);
    solid(5.8, 3.8, 0.4, -4.3, 1.9, -5.7, wallM); solid(5.8, 3.8, 0.4, 4.3, 1.9, -5.7, wallM); bx(2.8, 1.0, 0.4, 0, 3.3, -5.7, wallM);
    solid(5.8, 3.8, 0.4, -4.3, 1.9, 5.7, wallM); solid(5.8, 3.8, 0.4, 4.3, 1.9, 5.7, wallM); bx(2.8, 1.0, 0.4, 0, 3.3, 5.7, wallM); bx(2.8, 3.0, 0.1, 0, 1.5, 6.0, new THREE.MeshBasicMaterial({ color: 0x050607 }));
    for (const z of [-5.48, 5.48]) for (const sx of [-1, 1]) bx(5.8, 0.12, 0.04, sx * 4.3, 0.06, z * 0.995, trim);
    for (const x of [-6.98, 6.98]) bx(0.04, 0.12, 11.4, x, 0.06, 0, trim);
    for (const z of [-5.49, 5.49]) bx(14.4, 0.14, 0.04, 0, 1.15, z, M(0x3d6fa0)); for (const x of [-6.99, 6.99]) bx(0.04, 0.14, 11.4, x, 1.15, 0, M(0x3d6fa0));
    // the doors: north goes on to him, south is where you came in
    const mkDoor = z => { const d = new THREE.Group(); d.position.set(0, 0, z); add(d); return [d, bx(1.4, 2.8, 0.2, -0.7, 1.4, 0, steel, d), bx(1.4, 2.8, 0.2, 0.7, 1.4, 0, steel, d)]; };
    const [door, dl1, dl2] = mkDoor(-5.6), [sdoor, sl1, sl2] = mkDoor(5.6);
    const dInd = bx(0.8, 0.12, 0.05, 0, 3.0, 0.15, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.2, 0.2), toneMapped: false }), door); const doorBox = { x: 0, z: -5.7, hx: 1.5, hz: 0.45 }; boxes.push(doorBox); boxes.push({ x: 0, z: 5.7, hx: 1.5, hz: 0.45 });
    // metal shelving: ammo on the bottom, armor in the middle, rifles on top
    const rnd_ = (a, i) => { const s = Math.sin(a * 12.9898 + i * 78.233) * 43758.5453; return s - Math.floor(s); };
    const shelf = (L, cx, cz, seed) => {
      const D = 0.55, H = 2.3, g = new THREE.Group(); g.position.set(cx - D / 2, 0, cz); add(g);
      for (const x of [0.03, D - 0.03]) for (const z of [-L / 2 + 0.03, L / 2 - 0.03]) bx(0.06, H, 0.06, x, H / 2, z, steel, g);
      const ys = [0.22, 0.78, 1.34, 1.9]; for (const y of ys) bx(D, 0.03, L, D / 2, y, 0, boardM, g);
      const back = bx(0.02, H, L, D - 0.02, H / 2, 0, boardM, g); blockers.push(back);
      const kinds = [seed % 2 ? "armor" : "ammo", seed % 2 ? "ammo" : "armor", "guns", seed % 3 ? "guns" : "ammo"];
      ys.forEach((y, k) => {
        const n = Math.floor((L - 0.3) / 0.46);
        for (let i = 0; i < n; i++) {
          const z = -L / 2 + 0.3 + i * ((L - 0.6) / Math.max(1, n - 1)), r = rnd_(seed * 7 + k, i);
          if (r < 0.1) continue;
          if (kinds[k] === "ammo") { bx(0.36, 0.2, 0.28, 0.25, y + 0.115, z, olive, g); bx(0.37, 0.03, 0.1, 0.25, y + 0.13, z, yel, g); if (r > 0.5) bx(0.16, 0.1, 0.1, 0.4, y + 0.28, z, yel, g); }
          else if (kinds[k] === "armor") { bx(0.42, 0.12, 0.34, 0.27, y + 0.075, z, navy, g); bx(0.3, 0.04, 0.24, 0.27, y + 0.16, z, plate, g); if (r > 0.4) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), helm); h.scale.set(1, 0.8, 1.1); h.position.set(0.27, y + 0.31, z); g.add(h); } }
          else { for (const x of [0.15, 0.37]) { bx(0.07, 0.09, 0.42, x, y + 0.06, z, dark, g); bx(0.05, 0.13, 0.12, x, y + 0.075, z + 0.22, stock, g); bx(0.03, 0.03, 0.14, x, y + 0.07, z - 0.28, dark, g); } }
        }
      });
      const bxo = { x: cx, z: cz, hx: D / 2 + 0.02, hz: L / 2 }; boxes.push(bxo); g.userData.box = bxo; return g;
    };
    for (const z of [-3.9, -1.3, 1.3, 3.9]) { shelf(2.5, -6.7, z, Math.round(z * 3)); shelf(2.5, 6.7, z, Math.round(z * 3) + 1); }
    for (const z of [0.6, 3.2]) shelf(2.6, -3.4, z, Math.round(z * 5)); for (const z of [-2.2, 0.6, 3.2]) shelf(2.6, 3.4, z, Math.round(z * 4));
    const tip = shelf(2.6, -3.4, -2.2, 9); tip.userData.z = -2.2;
    // the bench with the ammo on it
    solid(2.6, 0.08, 1.0, 0, 0.92, -3.6, steel); for (const x of [-1.2, 1.2]) for (const z of [-3.2, -4.0]) bx(0.06, 0.9, 0.06, x, 0.45, z, steel);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) placeProp("ammo_box", { x: -1.0 + i * 0.4, y: 0.96 + (r ? 0.0 : 0.0), z: -3.85 + r * 0.42, L: 0.34, ry: (i % 2 ? 0.05 : -0.04) });
    for (let i = 0; i < 4; i++) placeProp("ammo_box", { x: -0.6 + i * 0.4, y: 1.16, z: -3.64, L: 0.34, ry: 0.03 * (i - 1.5) });
    // wooden military crates stacked in the north corners
    for (const sx of [-1, 1]) { placeProp("wooden_military_crate", { x: sx * 5.2, y: 0, z: -5.05, L: 1.25, ry: 0.0, solid: true }); placeProp("wooden_military_crate", { x: sx * 3.85, y: 0, z: -5.05, L: 1.25, ry: 0.12 * sx, solid: true }); placeProp("wooden_military_crate", { x: sx * 5.1, y: 0.42, z: -5.05, L: 1.15, ry: 0.25 * sx }); }
    const lab = document.createElement("canvas"); lab.width = 256; lab.height = 64; { const x = lab.getContext("2d"); x.fillStyle = "#20240f"; x.fillRect(0, 0, 256, 64); x.fillStyle = "#e6c443"; x.font = "700 44px monospace"; x.textAlign = "center"; x.fillText("AMMO", 128, 48); }
    bx(1.2, 0.3, 0.02, 0, 0.78, -3.1, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(lab), toneMapped: false }));
    // fluorescent tubes
    const tubes = [];
    for (const [x, z] of [[-3.4, -3], [3.4, -3], [-3.4, 2], [3.4, 2], [0, -0.6], [0, 4]]) {
      bx(1.7, 0.08, 0.3, x, 3.66, z, trim); const t = bx(1.6, 0.04, 0.2, x, 3.6, z, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.65, 1.8), toneMapped: false }));
      const l = new THREE.PointLight(0xeaf3ff, 3.2, 12, 1.6); l.position.set(x, 3.3, z); add(l); tubes.push({ l, t, b: 3.2 });
    }
    add(new THREE.HemisphereLight(0xeff3f7, 0x8a9096, 0.5));
    f5 = { door, dl1, dl2, dInd, doorBox, sdoor, sl1, sl2, open: 0, sopen: 0, loaded: false, t: 0, tip, tubes };
    interactables.push({ x: 0, z: -2.5, r: 2.4, prompt: "Take the ammo", active: true, kind: "ammo", use() { reloadRifle(); } });
    interactables.push({ x: 0, z: -4.4, r: 1.9, prompt: "Go through the door", active: false, kind: "armdoor", use() { f5.go = true; goNextFloor(); this.active = false; } });
  }
  // He walks in behind you while you load up, turns you around, and throws you into a shelf. You get up and he leaves through the far door.
  function reloadRifle() {
    const S = f5; if (!S || S.loaded) return; S.loaded = true; interactables.forEach(i => { if (i.kind === "ammo") i.active = false; });
    noGun = false; stopMoving(); P.vx = P.vz = 0; desk.on = true; desk.mode = "throw"; VM.g.visible = false; setHov && setHov(null);
    dcam.p.copy(camera.position); dcam.q.copy(camera.quaternion); dcam.fov = camera.fov;
    audio.play("key", { bypass: true, vol: 0.9 }); audio.play("ding", { bypass: true, vol: 0.5 }); toast("Rifle loaded");
    const B = makeBossModel([]); B.g.visible = false; levelGroup.add(B.g); S.B = B; B.eyeL.intensity = 0.8;
    const c0 = camera.position.clone(), f0 = new THREE.Vector3(); camera.getWorldDirection(f0); f0.y = 0; f0.normalize(); const look0 = c0.clone().addScaledVector(f0, 6);
    const ST = new THREE.Vector3(0, 0, 5.4), G = new THREE.Vector3(c0.x, 0, c0.z + 2.5), G2 = new THREE.Vector3(0.1, 0, -1.2), H = new THREE.Vector3(-2.75, 1.3, -2.2), F = new THREE.Vector3(-2.7, 0.3, -2.2), SP = new THREE.Vector3(-2.7, CFG.eye, -2.6);
    const EXIT = [G2, new THREE.Vector3(-1.9, 0, -3.6), new THREE.Vector3(-1.0, 0, -5.0), new THREE.Vector3(0, 0, -6.0)];
    const sm = (a, b, t) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
    const tmpC = new THREE.PerspectiveCamera(), rq = new THREE.Quaternion(), zax = new THREE.Vector3(0, 0, 1);
    const put = (p, look, roll, fov) => { tmpC.position.copy(p); tmpC.up.set(0, 1, 0); tmpC.lookAt(look); rq.setFromAxisAngle(zax, roll); dcam.p.copy(p); dcam.q.copy(tmpC.quaternion).multiply(rq); dcam.fov = fov; };
    const say = (t, who, txt) => S.ev.push([t, () => script([[0, who, txt]])]);
    S.ev = [];
    say(0.8, "YOU", "Full magazine."); say(3.3, "GEN", "Soldier! Behind you!");
    S.ev.push([2.0, () => { audio.play("doors", { bypass: true, vol: 0.8 }); B.g.visible = true; S.sdoorOpen = true; nullSeen = true; }]);
    S.ev.push([4.0, () => { audio.play("charge", { bypass: true, vol: 0.4 }); }]);
    say(5.3, "GENERAL NULL", "This is my company. I cannot let you leave with that.");
    S.ev.push([5.4, () => audio.play("impact", { bypass: true, vol: 0.5, rate: 0.7 })]);
    S.ev.push([8.8, () => { VM.g.visible = false; audio.play("charge", { bypass: true, vol: 0.5, rate: 1.4 }); }]);
    S.ev.push([9.25, () => {   // the shelf takes you, and comes down
      audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, vol: 0.7, rate: 0.9 }); audio.play("hit", { bypass: true, vol: 0.8 }); flash("#ffffff", 0.5, 280);
      const tip = S.tip, i0 = boxes.indexOf(tip.userData.box); if (i0 >= 0) boxes.splice(i0, 1);
      S.tipT = 0; setTimeout(() => audio.play("glassBreak", { bypass: true, vol: 0.45, rate: 0.7 }), 900);
      S.debris = []; for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14 + Math.random() * 0.1, 0.1, 0.12), i % 3 ? new THREE.MeshStandardMaterial({ color: 0x4a5a34 }) : new THREE.MeshStandardMaterial({ color: 0xd9b72f })); m.position.set(-3.4 + rnd(-0.2, 0.2), 0.8 + Math.random() * 1.6, -2.2 + rnd(-1.2, 1.2)); levelGroup.add(m); S.debris.push({ m, v: new THREE.Vector3(rnd(-3.2, -0.5), rnd(0.5, 2.4), rnd(-1.2, 1.2)), r: new THREE.Vector3(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6)) }); }
      for (let i = 0; i < 4; i++) burst(new THREE.Vector3(-3.5, 0.3 + i * 0.3, -2.2 + rnd(-1, 1)), 0xe8ebee, 8, 3);
    }]);
    say(10.3, "GEN", "Soldier! Get up! Get up!");
    S.ev.push([11.7, () => { audio.play("creak", { bypass: true, vol: 0.4, rate: 1.2 }); }]);
    say(11.0, "GENERAL NULL", "Stay down. I do not want to hurt you.");
    S.ev.push([14.0, () => {   // you have your feet again
      P.x = SP.x; P.z = SP.z; P.y = 0; P.vx = P.vz = P.vy = 0; const dxn = S.nx - SP.x, dzn = S.nz - SP.z; P.yaw = Math.atan2(-dxn, -dzn); P.pitch = S.pit || 0; P.grounded = true; P.stand = null;
      desk.on = false; desk.mode = null; VM.g.visible = true; if (!gp.on && !tc.on) canvas.requestPointerLock(); S.free = true;
    }]);
    S.ev.push([15.4, () => { S.opening = true; audio.play("doors", { bypass: true, vol: 0.9 }); }]);
    S.dest = 0; S.sT = 0; S.ph = 0; S.nx = ST.x; S.nz = ST.z; S.pit = 0;
    tween(19, k => {
      const T = k * 19, dt = T - S.sT; S.sT = T;
      while (S.ev.length && T >= S.ev[0][0]) S.ev.shift()[1]();
      // where he is
      let walk = 0, p = new THREE.Vector3();
      const u1 = clamp((T - 2.0) / 3.3, 0, 1), u2 = clamp((T - 10.8) / 2.4, 0, 1), u3 = clamp((T - 15.2) / 3.4, 0, 1);
      p.lerpVectors(ST, G, u1); p.lerp(G2, u2);
      if (u1 > 0 && u1 < 1 || u2 > 0 && u2 < 1) walk = 1;
      if (u3 > 0) { const seg = (EXIT.length - 1) * u3, i = Math.min(EXIT.length - 2, Math.floor(seg)); p.lerpVectors(EXIT[i], EXIT[i + 1], seg - i); walk = u3 < 1 ? 1 : 0; if (u3 >= 1) B.g.visible = false; }
      let yaw;
      if (u3 > 0) { const i = Math.min(EXIT.length - 2, Math.floor((EXIT.length - 1) * u3)); yaw = Math.atan2(EXIT[i + 1].x - EXIT[i].x, EXIT[i + 1].z - EXIT[i].z); }
      else if (T < 4.8 && u1 < 1) yaw = Math.atan2(G.x - ST.x, G.z - ST.z); else yaw = Math.atan2(c0.x - p.x, c0.z - p.z);
      let dy = yaw - B.g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); B.g.rotation.y += dy * Math.min(1, dt * 6);
      B.g.position.copy(p); S.nx = p.x; S.nz = p.z;
      S.ph += walk * dt * 7.2; const s = Math.sin(S.ph), c = Math.cos(S.ph), a = walk;
      B.LL.hp.rotation.x = s * 0.7 * a; B.RL.hp.rotation.x = -s * 0.7 * a; B.LL.kn.rotation.x = Math.max(0, c) * 0.8 * a; B.RL.kn.rotation.x = Math.max(0, -c) * 0.8 * a; B.hips.position.y = 1.0 + Math.abs(s) * 0.03 * a;
      const grab = sm(4.9, 5.5, T) * (1 - sm(9.0, 9.6, T)), swing = sm(8.8, 9.2, T) * (1 - sm(9.4, 9.9, T));
      B.R.sh.rotation.x = -s * 0.5 * a * (1 - grab) - 1.45 * grab + 0.9 * swing; B.L.sh.rotation.x = s * 0.5 * a * (1 - grab) - 1.4 * grab + 0.9 * swing; B.R.el.rotation.x = -0.25 * grab; B.L.el.rotation.x = -0.25 * grab;
      { const si = Math.floor(S.ph / Math.PI); if (si !== S.si) { S.si = si; if (walk > 0.5) audio.play("stepE", { pos: { x: p.x, y: 0.1, z: p.z }, vol: 0.7, rate: 0.8 }); } }
      // the camera
      const chest = new THREE.Vector3(p.x, 2.4, p.z);
      if (T < 12.0 + 1.6) {
        if (T < 4.0) put(c0, look0, 0, 75);
        else if (T < 8.8) { const w = sm(4.0, 4.9, T), look = look0.clone().lerp(chest, w), push = sm(5.2, 5.9, T) * 0.35, ph = c0.clone().lerp(chest, push * 0.1), sh = T > 5.4 ? Math.sin(T * 38) * 0.012 * grab : 0; ph.y = c0.y + 0.1 * push + sh; ph.x += sh; put(ph, look, 0, 75 - 6 * push); }
        else if (T < 9.25) { const k = (T - 8.8) / 0.45, e = k * k, p0 = c0.clone().lerp(chest, 0.1); p0.y = c0.y + 0.035; const pp = p0.lerp(H, e); put(pp, chest, -0.3 * e, 78 + 14 * e); }
        else if (T < 12.0) { const e = easeO(clamp((T - 9.25) / 1.4, 0, 1)), pp = H.clone().lerp(F, e); pp.y = H.y + (F.y - H.y) * e; const look = chest.clone().lerp(new THREE.Vector3(-1.6, 2.6, -1.8), 0.55 * e); put(pp, look, -0.3 + 1.35 * e, 92 - 12 * e - 0.0); }
        else { const e = easeIO(clamp((T - 12.0) / 1.6, 0, 1)), pp = F.clone().lerp(SP, e); pp.y = F.y + (SP.y - F.y) * e; const chL = new THREE.Vector3(p.x, 1.9, p.z), look = new THREE.Vector3(-1.6, 2.6, -1.8).lerp(chL, e); put(pp, look, 1.05 * (1 - e), 80 - 5 * e); const d_ = chL.clone().sub(pp); S.pit = Math.atan2(d_.y, Math.hypot(d_.x, d_.z)); }
      } else if (!S.free && desk.on) put(SP, chest, 0, 75);
      if (!S.free && T >= 13.6) dcam.fov = 75;
    });
  }
  function tickArmory(dt) {
    const S = f5; if (!S) return; S.t += dt;
    if (S.sdoorOpen) { S.sopen = Math.min(1, S.sopen + dt * 1.2); S.sl1.position.x = -0.7 - 1.3 * S.sopen; S.sl2.position.x = 0.7 + 1.3 * S.sopen; }
    if (S.sdoor && S.B && S.B.g.position.z < 4.6 && S.sdoorOpen && !S.sclose) S.sclose = true; if (S.sclose) { S.sopen = Math.max(0, S.sopen - dt * 1.4); S.sl1.position.x = -0.7 - 1.3 * S.sopen; S.sl2.position.x = 0.7 + 1.3 * S.sopen; S.sdoorOpen = false; }
    { const f = 0.5 + 0.5 * Math.sin(S.t * 41) * Math.sin(S.t * 7.3), tb = S.tubes[3]; if (tb) { const on = Math.sin(S.t * 2.1) > 0.97 ? 0.45 : 1; tb.l.intensity = tb.b * on; } }
    if (S.tipT !== undefined) {   // the shelf comes down, and what was on it
      S.tipT += dt; const k = clamp(S.tipT / 1.5, 0, 1); S.tip.rotation.z = 1.5 * k * k * (1 + 0.15 * (1 - k)); if (S.tipT > 1.5 && !S.tipHit) { S.tipHit = true; audio.play("impact", { bypass: true, vol: 0.9, rate: 0.7 }); audio.play("targetBoom", { bypass: true, vol: 0.6, rate: 0.6 }); for (let i = 0; i < 5; i++) burst(new THREE.Vector3(-4.6 + rnd(-1, 1), 0.2, -2.2 + rnd(-1.2, 1.2)), 0xe8ebee, 10, 3); const bb = { x: -4.65, z: -2.2, hx: 1.25, hz: 1.3 }; boxes.push(bb); }
      for (const d of S.debris || []) { if (d.m.position.y > 0.07) { d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.r.x * dt; d.m.rotation.y += d.r.y * dt; if (d.m.position.y <= 0.07) { d.m.position.y = 0.07; d.v.set(0, 0, 0); d.r.set(0, 0, 0); } } }
    }
    if (S.opening) { S.open = Math.min(1, S.open + dt * 0.8); S.dl1.position.x = -0.7 - 1.3 * S.open; S.dl2.position.x = 0.7 + 1.3 * S.open; S.dInd.material.color.setRGB(0.2, 2.2, 0.6); interactables.forEach(i => { if (i.kind === "armdoor") i.active = true; }); if (S.open > 0.5 && boxes.indexOf(S.doorBox) >= 0) { boxes.splice(boxes.indexOf(S.doorBox), 1); boxes.push({ x: 0, z: -8.4, hx: 4, hz: 0.5 }); }   // nothing is built past this door: a few steps through it and the floor ends
      if (S.open > 0.5 && !S.go && P.z < -5.3 && Math.abs(P.x) < 1.6) { S.go = true; interactables.forEach(i => { if (i.kind === "armdoor") i.active = false; }); goNextFloor(); } }
  }

  // ---------- General Null: the atrium, then the rooftops ----------
  // Camera helper for scenes we steer by hand: position, what it looks at, roll, field of view.
  const dcTmp = new THREE.PerspectiveCamera(), dcRq = new THREE.Quaternion(), dcZ = new THREE.Vector3(0, 0, 1);
  function dcPut(p, look, roll, fov) { dcTmp.position.copy(p); dcTmp.up.set(0, 1, 0); dcTmp.lookAt(look); dcRq.setFromAxisAngle(dcZ, roll); dcam.p.copy(p); dcam.q.copy(dcTmp.quaternion).multiply(dcRq); dcam.fov = fov; }
  // His metal arm opens into a cannon: a barrel out of the hand, red rings that charge.
  function addCannon(B) {
    const hm = new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.9, roughness: 0.3, emissive: 0x0a0c10 }), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.05, 0.05), toneMapped: false });
    const c = new THREE.Group(); c.visible = false;
    c.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), hm)); const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.7, 12), hm); bar.position.y = -0.4; c.add(bar);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.16, 12), glow); tip.position.y = -0.82; c.add(tip);
    for (const y of [-0.22, -0.46, -0.7]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.013, 6, 16), glow); r.rotation.x = Math.PI / 2; r.position.y = y; c.add(r); }
    B.R.hand.add(c); B.cannon = { g: c, glow };
  }
  function cannonSet(B, k, glow) {
    const c = B.cannon; c.g.visible = k > 0.01; c.g.scale.set(0.4 + 0.6 * k, Math.max(0.01, k) * (c.len || 1), 0.4 + 0.6 * k); B.curl(k); c.glow.color.setRGB(0.3 + 5 * glow, 0.05 + 0.2 * glow, 0.05 + 0.5 * glow);
  }
  const bossWalk = (B, ph, a) => { const s = Math.sin(ph), c = Math.cos(ph); B.LL.hp.rotation.x = s * 0.7 * a; B.RL.hp.rotation.x = -s * 0.7 * a; B.LL.kn.rotation.x = Math.max(0, c) * 0.8 * a; B.RL.kn.rotation.x = Math.max(0, -c) * 0.8 * a; return s; };
  // pushes him out of pillars and props, and keeps him inside the room. True if he hit something.
  function bossPush(S) {
    const g = S.B.g; let hit = false;
    for (const b of boxes) { if (b.hx > 6 || b.hz > 6) continue; const cx = clamp(g.position.x, b.x - b.hx, b.x + b.hx), cz = clamp(g.position.z, b.z - b.hz, b.z + b.hz), dx = g.position.x - cx, dz = g.position.z - cz, dd = Math.hypot(dx, dz);
      if (dd < 0.95) { hit = true; if (dd > 1e-4) { g.position.x += dx / dd * (0.95 - dd); g.position.z += dz / dd * (0.95 - dd); } else g.position.x += 0.95; } }
    const L = S.lim; if (Math.abs(g.position.x) > L || Math.abs(g.position.z) > L) { hit = true; g.position.x = clamp(g.position.x, -L, L); g.position.z = clamp(g.position.z, -L, L); }
    return hit;
  }
  // One level, two rooms: the atrium on the ground and the roof 9.6 m above it, built in the same scene. Being thrown through the skylight is a
  // single flight of the camera; the roof is lowered into place at the moment you land (see bossRoofSwap), so there is no load and no cut.
  function buildBossArena() {
    f6lamp = null;
    const H = 9.6, atrG = new THREE.Group(), roofG = new THREE.Group(); levelGroup.add(atrG, roofG); roofG.position.y = H;
    let tgt = atrG, tb = boxes, tl = blockers;
    const add = m => { tgt.add(m); return m; };
    const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.1, ...o });
    const bx = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); tgt.add(q); return q; };
    const solid = (w, h, d, x, y, z, m) => { const q = bx(w, h, d, x, y, z, m); tb.push({ x, z, hx: w / 2, hz: d / 2 }); tl.push(q); return q; };
    const props = [], rProps = [], rBoxes = [], rBlockers = []; let glass = null, pit = null;
    const b0 = boxes.length, l0 = blockers.length;
    {
      scene.fog = new THREE.FogExp2(0x0c090b, 0.022); scene.background = new THREE.Color(0x0c090b);
      const wall = M(0x4a1119, { roughness: 0.8 }), floorM = M(0x1c1517, { roughness: 0.3, metalness: 0.4 }), gold = M(0xb8964a, { metalness: 1, roughness: 0.28, emissive: 0x2a1c06 }), dark = M(0x120d0f);
      bx(26.4, 0.2, 26.4, 0, -0.1, 0, floorM); for (let i = -2; i <= 2; i++) { bx(0.12, 0.02, 26, i * 5, 0.01, 0, gold); bx(26, 0.02, 0.12, 0, 0.01, i * 5, gold); }
      solid(26.8, 9, 0.5, 0, 4.5, 13.2, wall); solid(26.8, 9, 0.5, 0, 4.5, -13.2, wall); solid(0.5, 9, 26.8, 13.2, 4.5, 0, wall); solid(0.5, 9, 26.8, -13.2, 4.5, 0, wall);
      for (const x of [-12.9, 12.9]) for (let z = -10; z <= 10; z += 5) { bx(0.1, 3.6, 0.5, x * 0.995, 2.4, z, gold); }
      bx(26.4, 0.5, 5, 0, 9.2, 10.7, dark); bx(26.4, 0.5, 5, 0, 9.2, -10.7, dark); bx(5, 0.5, 16.4, 10.7, 9.2, 0, dark); bx(5, 0.5, 16.4, -10.7, 9.2, 0, dark);
      glass = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.12, 16.4), new THREE.MeshStandardMaterial({ color: 0x9cc4e8, transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.2, emissive: 0x1a2c44, emissiveIntensity: 0.6, depthWrite: false })); glass.position.set(0, 9.05, 0); add(glass);
      for (const o of [-5.4, 0, 5.4]) { bx(16.4, 0.2, 0.2, 0, 9.1, o, dark); bx(0.2, 0.2, 16.4, o, 9.1, 0, dark); }
      for (const [x, z] of [[-8, -8], [8, -8], [-8, 8], [8, 8], [0, -9.5]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 9, 14), M(0x2a1b1f, { roughness: 0.5 })); p.position.set(x, 4.5, z); add(p); boxes.push({ x, z, hx: 0.7, hz: 0.7 }); blockers.push(p); bx(1.6, 0.25, 1.6, x, 0.12, z, gold); }
      for (const [x, z] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) { const l = new THREE.PointLight(0xffc890, 26, 20, 1.6); l.position.set(x, 6.4, z); add(l); const c = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.07, 8, 20), gold); c.rotation.x = Math.PI / 2; c.position.set(x, 6.4, z); add(c); }
      const moon = new THREE.DirectionalLight(0x7da0ff, 0.55); moon.userData.shadowR = 17; moon.position.set(2, 12, 3); add(moon); add(new THREE.HemisphereLight(0x3a3555, 0x120a0c, 0.45));
      // the shelves he throws: tall dark cabinets with gold trim, books on every board
      const wood = M(0x2a1a16, { roughness: 0.5 }), bookC = [0x7a1f26, 0x1f3a5a, 0x2c5a3a, 0x8a6a2a, 0x3a2a4a];
      const cab = (x, z, ry) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; add(g); const b_ = (w, h, d, px, py, pz, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(px, py, pz); g.add(q); return q; };
        b_(1.7, 2.5, 0.08, 0, 1.25, -0.22, wood); b_(0.08, 2.5, 0.5, -0.81, 1.25, 0, wood); b_(0.08, 2.5, 0.5, 0.81, 1.25, 0, wood); b_(1.7, 0.08, 0.5, 0, 2.5, 0, wood); b_(1.8, 0.05, 0.56, 0, 2.55, 0, gold);
        for (let i = 0; i < 5; i++) { const y = 0.12 + i * 0.6; b_(1.6, 0.05, 0.46, 0, y, 0, wood); for (let k = 0; k < 7; k++) b_(0.12, 0.34 + (k % 3) * 0.05, 0.28, -0.66 + k * 0.22, y + 0.2, 0, M(bookC[(i + k) % 5])); }
        const bxo = { x, z, hx: Math.abs(Math.cos(ry)) * 0.9 + Math.abs(Math.sin(ry)) * 0.3, hz: Math.abs(Math.sin(ry)) * 0.9 + Math.abs(Math.cos(ry)) * 0.3 }; boxes.push(bxo); props.push({ g, box: bxo, kind: "shelf", used: false }); };
      cab(-10.4, -4, Math.PI / 2); cab(-10.4, 3.5, Math.PI / 2); cab(10.4, -3.5, -Math.PI / 2); cab(10.4, 4, -Math.PI / 2); cab(-4.5, 10.4, Math.PI); cab(4.5, 10.4, Math.PI);
    }
    const aBoxes = boxes.slice(b0), aBlockers = blockers.slice(l0);
    tgt = roofG; tb = rBoxes; tl = rBlockers;
    {
      const conc = M(0x3b4047, { roughness: 0.9 }), concD = M(0x23272c, { roughness: 0.9 }), steelM = M(0x6f7881, { metalness: 0.7, roughness: 0.4 });
      // the roof, with the skylight he threw you through
      for (const [w, d, x, z] of [[32, 11.4, 0, -9.8], [32, 11.4, 0, 9.8], [11.4, 8.2, -9.8, 0], [11.4, 8.2, 9.8, 0]]) { bx(w, 0.8, d, x, -0.4, z, conc); }
      pit = bx(8.4, 0.2, 8.4, 0, -2.2, 0, new THREE.MeshBasicMaterial({ color: 0x0a0604 })); pit.visible = false; { const gl = new THREE.PointLight(0xffa860, 14, 22, 1.5); gl.position.set(0, -0.6, 0); add(gl); }
      for (const [w, d, x, z, hx, hz] of [[8.6, 0.3, 0, -4.15, 4.3, 0.25], [8.6, 0.3, 0, 4.15, 4.3, 0.25], [0.3, 8.6, -4.15, 0, 0.25, 4.3], [0.3, 8.6, 4.15, 0, 0.25, 4.3]]) { bx(w, 0.5, d, x, 0.25, z, concD); tb.push({ x, z, hx, hz }); }
      { const gm = new THREE.MeshStandardMaterial({ color: 0x9cc4e8, transparent: true, opacity: 0.4, roughness: 0.1, metalness: 0.3, emissive: 0x2a4a6a, emissiveIntensity: 0.5, depthWrite: false });
        for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, r = 4.15, c = new THREE.Mesh(new THREE.ConeGeometry(0.16 + (i % 3) * 0.06, 0.5 + (i % 4) * 0.22, 4), gm); const sq = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); c.position.set(Math.cos(a) * r / sq, 0.5 + (i % 4) * 0.1, Math.sin(a) * r / sq); c.rotation.z = (i % 5 - 2) * 0.12; add(c); }
        for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.2 + (i % 3) * 0.1, 0.03, 0.2), gm); c.position.set(((i * 7) % 11 - 5) * 0.8 + 0, 0.02, ((i * 5) % 9 - 4) * 1.6); if (Math.abs(c.position.x) > 4.6 || Math.abs(c.position.z) > 4.6) { add(c); c.rotation.y = i; } } }
      for (const [w, d, x, z] of [[31, 0.5, 0, 15.2], [31, 0.5, 0, -15.2], [0.5, 31, 15.2, 0], [0.5, 31, -15.2, 0]]) { solid(w, 1.1, d, x, 0.55, z, concD); }
      bx(0.14, 9, 0.14, 12.5, 4.5, -12.5, steelM); const lamp = bx(0.3, 0.3, 0.3, 12.5, 9.1, -12.5, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.2), toneMapped: false }));
      // the city
      const rr = Math.random, cvs = document.createElement("canvas"); cvs.width = 64; cvs.height = 128; { const x = cvs.getContext("2d"); x.fillStyle = "#04070b"; x.fillRect(0, 0, 64, 128); for (let r = 0; r < 16; r++) for (let c = 0; c < 6; c++) if (rr() < 0.38) { x.fillStyle = rr() < 0.8 ? "#ffd58a" : "#9fd4ff"; x.fillRect(4 + c * 10, 5 + r * 7.5, 6, 4); } }
      const winTex = new THREE.CanvasTexture(cvs); winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping; winTex.colorSpace = THREE.SRGBColorSpace;
      for (let i = 0; i < 40; i++) { const a = rr() * 6.283, r = 38 + rr() * 60, w = 6 + rr() * 12, d = 6 + rr() * 12, top = -22 + rr() * 34, h = 70, tx = winTex.clone(); tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(w / 6)), 3);
        const sm = new THREE.MeshBasicMaterial({ map: tx, color: 0x9a9a9a }), tm = new THREE.MeshBasicMaterial({ color: 0x06080c }); const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sm, sm, tm, tm, sm, sm]); q.position.set(Math.cos(a) * r, top - h / 2, Math.sin(a) * r); add(q); }
      { const pts = new Float32Array(600); for (let i = 0; i < 200; i++) { const a = rr() * 6.283, e = 0.25 + rr() * 1.2, R = 150; pts[i * 3] = Math.cos(a) * Math.cos(e) * R; pts[i * 3 + 1] = Math.sin(e) * R; pts[i * 3 + 2] = Math.sin(a) * Math.cos(e) * R; } const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(pts, 3)); add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.5, sizeAttenuation: false, fog: false }))); }
      // what he throws up here: air units and cargo crates
      const unit = (x, z, ry) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; add(g); const b_ = (w, h, d, px, py, pz, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(px, py, pz); g.add(q); return q; };
        b_(2.2, 1.5, 1.5, 0, 0.75, 0, M(0x4a5058, { metalness: 0.5, roughness: 0.5 })); b_(1.7, 0.12, 1.1, 0, 1.56, 0, steelM); const f = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), M(0x14171a)); f.position.set(0, 1.62, 0); g.add(f);
        const bxo = { x, z, hx: 1.2, hz: 0.9 }; if (Math.abs(Math.sin(ry)) > 0.5) { bxo.hx = 0.9; bxo.hz = 1.2; } tb.push(bxo); rProps.push({ g, box: bxo, kind: "unit", used: false }); };
      const crate = (x, z, ry) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; add(g); const q = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.6), M(0x5a4a30, { roughness: 0.8 })); q.position.y = 0.7; g.add(q); const st = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.18, 1.64), M(0x2a2a2a)); st.position.y = 0.7; g.add(st);
        const bxo = { x, z, hx: 0.85, hz: 0.85 }; tb.push(bxo); rProps.push({ g, box: bxo, kind: "crate", used: false }); };
      unit(-9.5, -9.5, 0); unit(9.5, -9.5, 0); unit(-10.5, 8.5, Math.PI / 2); unit(10.5, 8.5, Math.PI / 2); crate(0, -12, 0.2); crate(-6, 12, 0.5); crate(7, 12, -0.3);
      const moon = new THREE.DirectionalLight(0x7da0ff, 0.9); moon.userData.shadowR = 22; moon.target.position.set(0, 0, 0); add(moon.target); moon.position.set(-8, 14, 6); add(moon); add(new THREE.HemisphereLight(0x3a4a6a, 0x10131a, 0.7));
      { const pl = new THREE.PointLight(0x9cc0ff, 30, 40, 1.4); pl.position.set(0, 7, 8); add(pl); }
      f6lamp = lamp;
    }
    tgt = levelGroup;
    // lights: the roof's stay in the scene at zero so the light count never changes (a change recompiles every material); the swap fades them
    const lightsOf = g => { const a = []; g.traverse(o => { if (o.isLight) { o.userData.base = o.intensity; a.push(o); } }); return a; };
    const aL = lightsOf(atrG), rL = lightsOf(roofG); rL.forEach(l => (l.intensity = 0));
    try { roofG.visible = true; renderer.compile(scene, camera); } catch (e) { /* first frame compiles it instead */ } roofG.visible = false;
    const B = makeBossModel([]); addCannon(B); B.g.position.set(0, 0, -7); add(B.g); B.eyeL.intensity = 1.2;
    const bm = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.4, 0.5), toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
    const bg = new THREE.CylinderGeometry(0.07, 0.07, 1, 8, 1, true); bg.rotateX(Math.PI / 2); bg.translate(0, 0, 0.5);
    const beam = new THREE.Group(); beam.visible = false; beam.add(new THREE.Mesh(bg, bm)); const bg2 = new THREE.CylinderGeometry(0.2, 0.2, 1, 8, 1, true); bg2.rotateX(Math.PI / 2); bg2.translate(0, 0, 0.5); beam.add(new THREE.Mesh(bg2, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.3), toneMapped: false, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending })));
    const bl = new THREE.PointLight(0xff3040, 0, 14, 1.6); beam.add(bl); add(beam);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.15), toneMapped: false, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })); line.visible = false; add(line);
    const hp = 240;
    f6 = { B, glass, hp, max: hp, st: "intro", t: 0, u: 0, roof: false, H, atrG, roofG, pit, aBoxes, aBlockers, rBoxes, rBlockers, rProps, aL, rL, lim: 11.4, props, projs: [], beam, bl, line, ph: 0, said: {}, cd: { swing: 1.5, leap: 6, charge: 4, throw: 3, laser: 7, think: 2.5 } };
    const heads = new Set(); B.head.traverse(m => { if (m.isMesh) heads.add(m); });
    B.g.traverse(m => { if (m.isMesh) { m.userData.shootable = pt => bossHit(pt, heads.has(m)); shootables.push(m); } });
    { let bar = document.getElementById("bossbar"); if (!bar) { bar = document.createElement("div"); bar.id = "bossbar"; document.body.appendChild(bar); const st = document.createElement("style"); st.textContent = "#bossbar{position:fixed;top:22px;left:50%;transform:translateX(-50%);width:min(560px,74vw);z-index:5;pointer-events:none;display:none;font:700 13px ui-monospace,Menlo,monospace;letter-spacing:.3em;color:#ffb4b4;text-align:center}#bossbar span{display:block;margin-top:6px;height:8px;background:rgba(255,255,255,.14);border:1px solid rgba(255,120,120,.45)}#bossbar i{display:block;height:100%;width:100%;background:#d42a34;transition:width .12s}"; document.head.appendChild(st); } bar.innerHTML = "<b>GENERAL NULL</b><span><i></i></span>"; bar.style.display = "block"; }
  }
  let f6lamp = null;
  // he talks while he fights: one line at a time, never in a rush, never the same one twice in a row
  const TAUNT = { swing: ["Stay back.", "Do not make me do this.", "Stop. Please."], charge: ["Stand down.", "I am not going to let you leave.", "Stop. You will get yourself killed."], throw: ["That data cannot leave this building.", "People will die if that gets out.", "Put it down."], laser: ["Stay where you are.", "Do not move. Please.", "Hand it over."], leap: ["Do not run.", "There is nowhere to go."], hurt: ["You do not understand what you are carrying.", "Please. Think about what you are doing.", "You are being used. Stop.", "It is not worth your life."], stun: ["Enough. Stand down.", "I do not want this."], roof: ["No one can have Sunshine. No one.", "Give me the drive.", "You know what it does."] };
  function bossSay(S, kind, force) {
    const L = TAUNT[kind]; if (!L || S.dead) return; if (!force && (S.t - (S.lineT || -9) < 6 || Math.random() > 0.65)) return;
    let i = Math.floor(Math.random() * L.length); if (L[i] === S.lastLine) i = (i + 1) % L.length; S.lastLine = L[i]; S.lineT = S.t; script([[0, "GENERAL NULL", L[i]]]);
  }
  const bossBusy = S => ["throw", "done", "grab", "fwarn", "fleap", "fin"].includes(S.st);
  function bossHit(pt, head) {
    const S = f6; if (!S || S.dead || bossBusy(S)) return; const was = S.hp / S.max; S.hp -= head ? 2 : 1; for (const th of [0.75, 0.5, 0.25]) if (was > th && S.hp / S.max <= th) bossSay(S, "hurt", true); audio.play("hit", { pos: pt, vol: 0.7, jitter: 0.1 }); if (!settings.calmFx) burst(pt, 0xd1202f, 6, 3);
    const bar = document.querySelector("#bossbar i"); if (bar) bar.style.width = Math.max(0, S.hp / S.max * 100) + "%";
  }
  function bossRing(x, z, r0, r1, dur, col) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, side: THREE.DoubleSide, toneMapped: false, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.05, z); levelGroup.add(m);
    tween(dur, k => { const r = r0 + (r1 - r0) * k; m.scale.set(r, r, r); m.material.opacity = 0.85 * (1 - k * 0.6); }, () => { levelGroup.remove(m); m.geometry.dispose(); m.material.dispose(); });
  }
  let camShake = 0, heatV = 0, heatT = 0; const heatPos = new THREE.Vector2(0.5, 0.5);   // camera shake (decays) and the heat-haze strength and screen position
  const kickShake = a => { camShake = Math.max(camShake, a * (settings.calmFx ? 0.35 : 1)); };
  const rcBeam = new THREE.Raycaster(), vMuz = new THREE.Vector3(), vDir = new THREE.Vector3(), vTmp = new THREE.Vector3();
  function bossBreak(p, kind) {
    const col = kind === "shelf" ? 0x5a3a22 : kind === "unit" ? 0x6a7078 : 0x7a6038; for (let i = 0; i < 4; i++) burst(p.clone().add(new THREE.Vector3(rnd(-0.5, 0.5), rnd(0, 0.8), rnd(-0.5, 0.5))), i % 2 ? col : 0xb8964a, 8, 5);
    audio.play("impact", { pos: p, vol: 0.9, rate: 0.9 }); audio.play("crack", { pos: p, vol: 0.5 });
  }
  // what is in the air: the things he throws, and the beam
  // what he throws is a rigid box: it leaves his hand with a real launch velocity (any distance, up to what an arm can do), tumbles, bounces off the floor, the walls and the other
  // crates, slides to a stop and stays where it lands. A hit from one that is still moving fast hurts.
  const PROP_DIM = { unit: [1.1, 0.8, 0.75], crate: [0.8, 0.7, 0.8] }, GRAV = 11, _pq = new THREE.Quaternion(), _pa = new THREE.Vector3(), _pr = new THREE.Vector3(), _pv = new THREE.Vector3(), _pn = new THREE.Vector3(), _pt = new THREE.Vector3(), _pw = new THREE.Vector3();
  function throwProp(S, p, tx, tz) {
    const [hx, hy, hz] = PROP_DIM[p.kind] || PROP_DIM.crate, g = p.g, pc = new THREE.Vector3(0, hy, 0).applyQuaternion(g.quaternion).add(g.position), dist = Math.hypot(tx - pc.x, tz - pc.z), T = clamp(dist / 28, 0.5, 1.7), ty = clamp(P.y + 1.1, -3, 4);
    const v = new THREE.Vector3((tx - pc.x) / T, (ty - pc.y + 0.5 * GRAV * T * T) / T, (tz - pc.z) / T);   // lands on you after T seconds if nothing is in the way
    S.projs.push({ p, h: [hx, hy, hz], pc, v, w: new THREE.Vector3(rnd(-3, 3), rnd(-2, 2), rnd(-3, 3)), I: 2 * (hx * hx + hy * hy + hz * hz) / 9, age: 0, still: 0, hit: false, snd: 0, asleep: false });
  }
  function propFloorAt(S, x, z) { return S.roof && Math.abs(x) < 4.1 && Math.abs(z) < 4.1 ? -2.2 : 0; }   // the roof has the skylight hole in the middle
  function stepProp(S, q, h) {
    const m = q.p.g, [hx, hy, hz] = q.h, pc = q.pc, v = q.v, w = q.w, quat = m.quaternion;
    v.y -= GRAV * h; v.multiplyScalar(1 - 0.04 * h); w.multiplyScalar(1 - 0.12 * h); pc.addScaledVector(v, h);
    const wl = w.length(); if (wl > 1e-5) { _pq.setFromAxisAngle(_pa.copy(w).divideScalar(wl), wl * h); quat.premultiply(_pq).normalize(); }
    // the arena walls
    const R = Math.max(hx, hz), lim = S.lim - R * 0.6;
    for (const ax of ["x", "z"]) { if (Math.abs(pc[ax]) > lim) { pc[ax] = Math.sign(pc[ax]) * lim; if (v[ax] * Math.sign(pc[ax]) > 0) { v[ax] *= -0.35; w.multiplyScalar(0.8); } } }
    // the other solid things (crates, units, the rim round the skylight): a circle against their boxes
    if (pc.y - propFloorAt(S, pc.x, pc.z) < 2.2) for (const b of boxes) { if (b === q.p.box) continue; const dx = pc.x - b.x, dz = pc.z - b.z, ox = b.hx + R * 0.8 - Math.abs(dx), oz = b.hz + R * 0.8 - Math.abs(dz); if (ox > 0 && oz > 0) {
      if (ox < oz) { pc.x += Math.sign(dx || 1) * ox; if (v.x * dx < 0) v.x *= -0.4; } else { pc.z += Math.sign(dz || 1) * oz; if (v.z * dz < 0) v.z *= -0.4; } if (Math.hypot(v.x, v.z) > 3 && q.snd <= 0) { q.snd = 0.2; audio.play("impact", { pos: pc, vol: 0.5, rate: 1.1 }); } } }
    // the floor: every corner that is below it gets an impulse (bounce and friction), and the box is lifted out
    const gy = propFloorAt(S, pc.x, pc.z); let lift = 0, hardest = 0;
    for (let c = 0; c < 8; c++) { _pr.set(c & 1 ? hx : -hx, c & 2 ? hy : -hy, c & 4 ? hz : -hz).applyQuaternion(quat); const y = pc.y + _pr.y; if (y < gy) { lift = Math.max(lift, gy - y); } }
    if (lift > 0) pc.y += lift;
    for (let c = 0; c < 8; c++) { _pr.set(c & 1 ? hx : -hx, c & 2 ? hy : -hy, c & 4 ? hz : -hz).applyQuaternion(quat); if (pc.y + _pr.y > gy + 0.02) continue;
      _pv.copy(w).cross(_pr).add(v); const vn = _pv.y; if (vn >= 0) continue; _pn.set(0, 1, 0); _pw.copy(_pr).cross(_pn); const j = -(1.35) * vn / (1 + _pw.lengthSq() / q.I);   // restitution 0.35
      v.y += j; w.addScaledVector(_pr.clone().cross(_pn.set(0, j, 0)), 1 / q.I); hardest = Math.max(hardest, -vn);
      _pt.set(_pv.x, 0, _pv.z); const sp = _pt.length(); if (sp > 1e-3) { _pt.divideScalar(sp); const jt = Math.min(0.7 * j, sp / (1 + _pr.lengthSq() / q.I)); v.addScaledVector(_pt, -jt); w.addScaledVector(_pr.clone().cross(_pt.multiplyScalar(-jt)), 1 / q.I); } }
    if (hardest > 1.5 && q.snd <= 0) { q.snd = 0.12; const big = hardest > 7; audio.play(big ? "targetBoom" : "impact", { pos: pc, vol: clamp(hardest / 14, 0.25, 1), rate: big ? 0.9 : 1.15, jitter: 0.1 }); if (hardest > 4 && !settings.calmFx) burst(new THREE.Vector3(pc.x, Math.max(gy, 0) + 0.1, pc.z), 0xb8a07a, big ? 10 : 4, big ? 5 : 3); if (big) kickShake(0.5 * clamp(1.2 - Math.hypot(P.x - pc.x, P.z - pc.z) / 20, 0, 1)); }
    q.snd -= h; return hardest;
  }
  function bossProjs(dt) {
    const S = f6; if (!S) return;
    for (let i = S.projs.length - 1; i >= 0; i--) { const q = S.projs[i], m = q.p.g; if (q.asleep) continue; q.age += dt; const [, hy] = q.h;
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let k = 0; k < n; k++) stepProp(S, q, h);
      m.position.copy(_pa.set(0, hy, 0).applyQuaternion(m.quaternion).negate().add(q.pc));
      const speed = q.v.length();
      if (!q.hit && P.alive && speed > 5 && Math.hypot(q.pc.x - P.x, q.pc.z - P.z) < q.h[0] + 0.7 && Math.abs(q.pc.y - (P.y + 1.0)) < q.h[1] + 1.0) { q.hit = true; damagePlayer(clamp(speed * 1.2, 12, 36)); flash("#ff2030", 0.4, 400); kickShake(0.9); q.v.multiplyScalar(0.35); q.v.y = Math.abs(q.v.y) + 2; q.w.set(rnd(-5, 5), rnd(-3, 3), rnd(-5, 5)); bossBreak(q.pc, q.p.kind); }
      if (speed < 0.6 && q.w.length() < 0.8 && q.pc.y - propFloorAt(S, q.pc.x, q.pc.z) < q.h[1] + 0.25) { q.still += dt; if (q.still > 0.6) { q.asleep = true; q.v.set(0, 0, 0); q.w.set(0, 0, 0); } } else q.still = 0;
      if (q.pc.y < -8 || q.age > 25) { levelGroup.remove(m); S.projs.splice(i, 1); } }
    { const sleepers = S.projs.filter(q => q.asleep); while (sleepers.length > 8) { const q = sleepers.shift(); levelGroup.remove(q.p.g); S.projs.splice(S.projs.indexOf(q), 1); } }
    const bm = S.beam; if (S.beamOn) {
      S.B.g.updateMatrixWorld(true); S.B.cannon.g.localToWorld(vMuz.set(0, -0.9, 0));
      const a = S.aim + S.sw * (S.bt / 1.3 - 0.5) * 1.0, cp = Math.cos(S.bp); vDir.set(Math.sin(a) * cp, -Math.sin(S.bp), Math.cos(a) * cp).normalize();
      let len = 40; rcBeam.set(vMuz, vDir); rcBeam.far = 40; const hits = rcBeam.intersectObjects(blockers, false); if (hits.length) len = Math.min(len, hits[0].distance); if (vDir.y < -0.01) len = Math.min(len, vMuz.y / -vDir.y);
      bm.position.copy(vMuz); bm.lookAt(vTmp.copy(vMuz).add(vDir)); bm.scale.set(1, 1, len); bm.visible = true; const wob = 0.8 + 0.2 * Math.sin(S.t * 90); bm.children[0].scale.set(wob, wob, 1);
      S.bl.position.set(0, 0, len - 0.5); S.bl.intensity = 40;
      S.bt += dt; S.btk = (S.btk || 0) - dt; const end = vTmp.copy(vMuz).addScaledVector(vDir, len); if (S.btk <= 0) { S.btk = 0.08; burst(end, 0xff7050, 3, 4); }
      if (P.alive) { const pc = new THREE.Vector3(P.x, P.y + 1.0, P.z), t_ = clamp(pc.clone().sub(vMuz).dot(vDir), 0, len), cl_ = vMuz.clone().addScaledVector(vDir, t_); S.hurtT = (S.hurtT || 0) - dt; if (cl_.distanceTo(pc) < 0.75 && S.hurtT <= 0) { S.hurtT = 0.18; damagePlayer(10); flash("#ff3040", 0.35, 300); } }
    } else { bm.visible = false; }
    heatT = 0;
    if (S.beamOn) { const A = vMuz, Dd = vDir, len = bm.scale.z, ca = camera.position, t0 = clamp(vTmp.copy(ca).sub(A).dot(Dd), 0, len), cp = vTmp.copy(A).addScaledVector(Dd, t0), dist = cp.distanceTo(ca);   // how near the camera is to the beam
      const near = clamp(1 - dist / 5.0, 0, 1); heatT = near * near; if (near > 0.02) { kickShake(0.15 + near * 1.1); cp.project(camera); heatPos.set(cp.x * 0.5 + 0.5, cp.y * 0.5 + 0.5); } }
    heatV += (heatT - heatV) * (1 - Math.exp(-dt * 9));
  }
  function bossGrab() {   // the charge connects: he carries you into the nearest wall
    const S = f6, B = S.B, g = B.g; S.st = "grab"; S.line.visible = false; stopMoving(); P.vx = P.vz = 0; desk.on = true; desk.mode = "throw"; VM.g.visible = false;
    dcam.p.copy(camera.position); dcam.q.copy(camera.quaternion); dcam.fov = camera.fov;
    const L = S.lim, ds = [[L - P.x, 1, 0], [P.x + L, -1, 0], [L - P.z, 0, 1], [P.z + L, 0, -1]].sort((a, b) => a[0] - b[0])[0], wd = new THREE.Vector3(ds[1], 0, ds[2]);
    const p0 = new THREE.Vector3(P.x, 0, P.z), W = p0.clone().addScaledVector(wd, ds[0] + 0.8), N0 = g.position.clone(), N1 = W.clone().addScaledVector(wd, -1.1), N2 = N1.clone().addScaledVector(wd, -1.6);
    const sm = (a, b, t) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, face = new THREE.Vector3(); let hurt = false; audio.play("charge", { bypass: true, vol: 0.6, rate: 1.2 });
    const DUR = 3.2; let last = 0;
    tween(DUR, k => {
      const T = k * DUR, dt = T - last; last = T; if (!P.alive || !f6) { desk.on = false; return; }
      const run = sm(0.15, 0.85, T), np = N0.clone().lerp(N1, run); np.y = 0; const stepB = sm(1.9, 2.5, T); np.lerp(N2, stepB); g.position.copy(np); g.rotation.y = T < 0.85 ? Math.atan2(N1.x - N0.x, N1.z - N0.z) : Math.atan2(wd.x, wd.z);
      const up = sm(0.1, 0.4, T) * (1 - sm(1.9, 2.3, T)); B.R.sh.rotation.x = -1.5 * up; B.L.sh.rotation.x = -1.4 * up; B.R.el.rotation.x = -0.25 * up; B.L.el.rotation.x = -0.25 * up;
      bossWalk(B, T * 16, run > 0 && run < 1 ? 1 : 0); B.hips.position.y = 1.0;
      face.set(np.x, 2.4, np.z);
      if (T < 0.85) { const e = sm(0.0, 0.85, T), cp = p0.clone().lerp(W, e); cp.y = CFG.eye + 0.3 * sm(0.1, 0.4, T); dcPut(cp, face, -0.12 * e, 74 - 8 * e); }
      else if (T < 1.9) { const sh = T < 1.25 ? Math.sin(T * 60) * 0.03 * (1.25 - T) / 0.4 : 0; dcPut(new THREE.Vector3(W.x - wd.x * 0.2 + sh, CFG.eye + 0.3, W.z - wd.z * 0.2 + sh), face, -0.12, 66); }
      else { const e = easeO(sm(1.9, 2.6, T)), r = sm(2.6, 3.2, T); const cp = new THREE.Vector3(W.x - wd.x * 0.5, CFG.eye + 0.3 + (0.35 - CFG.eye - 0.3) * e + (CFG.eye - 0.35) * r, W.z - wd.z * 0.5); dcPut(cp, face.clone().lerp(new THREE.Vector3(N2.x, 1.9, N2.z), r), 0.9 * e * (1 - r) - 0.12 * (1 - e), 70); }
      if (!hurt && T >= 0.85) { hurt = true; audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, vol: 0.8, rate: 0.9 }); audio.play("hit", { bypass: true, vol: 0.8 }); flash("#ffffff", 0.55, 250); for (let i = 0; i < 5; i++) burst(new THREE.Vector3(W.x + wd.x * 0.4, 1.0 + rnd(-0.6, 0.8), W.z + wd.z * 0.4), 0xcfcfcf, 8, 4); damagePlayer(30); if (!P.alive) { desk.on = false; } }
    }, () => {
      if (!P.alive || !f6) return; P.x = W.x - wd.x * 0.5; P.z = W.z - wd.z * 0.5; P.y = 0; P.vx = P.vz = P.vy = 0; P.yaw = Math.atan2(-(N2.x - P.x), -(N2.z - P.z)); P.pitch = -0.05; P.grounded = true;
      desk.on = false; desk.mode = null; VM.g.visible = true; if (!gp.on && !tc.on) canvas.requestPointerLock(); B.R.sh.rotation.x = 0; B.L.sh.rotation.x = 0; S.st = "recover"; S.u = 0; S.cd.charge = 5.5; S.cd.think = 1.6;
    });
  }
  function tickBoss(dt) {
    const S = f6; if (!S || !P.alive) return; S.t += dt; const B = S.B, g = B.g;
    if (S.st !== "throw" && S.st !== "done") bossProjs(dt); else { heatV *= Math.exp(-dt * 6); }
    if (S.st === "throw" || S.st === "done" || S.st === "grab" || S.st === "fin") return;
    const dx = P.x - g.position.x, dz = P.z - g.position.z, d = Math.hypot(dx, dz), want = Math.atan2(dx, dz);
    for (const k in S.cd) S.cd[k] -= dt;
    const turn = rate => { let da = want - g.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); g.rotation.y += da * Math.min(1, dt * rate); };
    const sm = (a, b, t) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
    let moving = 0; const st = S.st;
    const fwd = sp => { g.position.x += Math.sin(g.rotation.y) * sp * dt; g.position.z += Math.cos(g.rotation.y) * sp * dt; };
    const reset = () => { B.hips.position.y = 1.0; B.ts.rotation.x = 0; B.R.sh.rotation.set(0, 0, 0); B.L.sh.rotation.set(0, 0, 0); B.R.el.rotation.x = 0; B.L.el.rotation.x = 0; };
    if (st === "intro") { turn(5); if (S.t > 1.2 && !S.said.a) { S.said.a = true; script([[0, "GENERAL NULL", "Put the data down. You do not know what it can do."]]); } if (S.t > 2.8) S.st = "approach"; }
    else if (st === "approach") {
      turn(5); const sp = S.roof ? 4.2 : 3.7;
      if (d > 2.5) { fwd(sp); moving = 1; }
      if (S.cd.think <= 0) {
        const opts = [];
        if (d < 3.2 && S.cd.swing <= 0) opts.push("swing", "swing");
        if (d > 7 && S.cd.leap <= 0) opts.push("leap");
        if (d > 5 && S.cd.charge <= 0) opts.push("charge", "charge");
        if (d > 3.5 && S.cd.throw <= 0 && S.props.some(p => !p.used)) opts.push("throw", "throw");
        if (d > 5 && S.cd.laser <= 0) opts.push("laser");
        const pick = opts.length ? opts[Math.floor(Math.random() * opts.length)] : null; S.cd.think = 0.35 + Math.random() * 0.45;
        if (pick) bossSay(S, pick === "crouch" ? "leap" : pick);
        if (pick === "swing") { S.st = "windup"; S.u = 0; bossRing(g.position.x + Math.sin(g.rotation.y) * 1.8, g.position.z + Math.cos(g.rotation.y) * 1.8, 0.6, 3.0, 0.8, 0xff3a3a); audio.play("charge", { bypass: true, vol: 0.5 }); }
        else if (pick === "leap") { S.st = "crouch"; S.u = 0; S.tx = clamp(P.x, -S.lim, S.lim); S.tz = clamp(P.z, -S.lim, S.lim); S.sx = g.position.x; S.sz = g.position.z; }
        else if (pick === "charge") { S.st = "ctel"; S.u = 0; S.line.visible = true; audio.play("charge", { bypass: true, vol: 0.7, rate: 0.8 }); }
        else if (pick === "throw") { S.st = "tprep"; S.u = 0; S.tp = null; }
        else if (pick === "laser") { S.st = "ltrans"; S.u = 0; audio.play("charge", { bypass: true, vol: 0.5, rate: 1.3 }); }
      }
    }
    else if (st === "recover") { S.u += dt; turn(3); reset(); if (S.u > 1.0) S.st = "approach"; }
    else if (st === "windup") { turn(6); S.u += dt; B.R.sh.rotation.x = -2.7 * Math.min(1, S.u / 0.6); B.R.el.rotation.x = -0.4; if (S.u >= 0.8) { S.st = "swing"; S.u = 0; S.hitDone = false; } }
    else if (st === "swing") { S.u += dt; B.R.sh.rotation.x = -2.7 + 3.6 * Math.min(1, S.u / 0.14);
      if (!S.hitDone && S.u > 0.1) { S.hitDone = true; audio.play("impact", { bypass: true, vol: 0.9 }); const fx = g.position.x + Math.sin(g.rotation.y) * 1.8, fz = g.position.z + Math.cos(g.rotation.y) * 1.8; if (Math.hypot(P.x - fx, P.z - fz) < 3.0) { damagePlayer(28); flash("#ff2030", 0.4, 500); } }
      if (S.u > 0.55) { S.st = "approach"; S.cd.swing = 1.0; reset(); } }
    else if (st === "crouch") { turn(6); S.u += dt; B.hips.position.y = 1.0 - 0.35 * Math.min(1, S.u / 0.4); if (S.u >= 0.45) { S.st = "air"; S.u = 0; kickShake(0.45 * clamp(1.15 - d / 22, 0.2, 1)); } }
    else if (st === "air") { S.u += dt; const k = Math.min(1, S.u / 0.9); g.position.x = S.sx + (S.tx - S.sx) * k; g.position.z = S.sz + (S.tz - S.sz) * k; g.position.y = 4.6 * Math.sin(Math.PI * k); B.hips.position.y = 1.0;
      if (k >= 1) { g.position.y = 0; kickShake(1.5 * clamp(1.2 - Math.hypot(P.x - g.position.x, P.z - g.position.z) / 26, 0.3, 1)); S.st = "approach"; S.cd.leap = 5; S.cd.swing = 1.0; bossRing(g.position.x, g.position.z, 0.5, 5.5, 0.6, 0xff6a3a); audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, rate: 0.8, vol: 0.8 }); if (Math.hypot(P.x - g.position.x, P.z - g.position.z) < 5 && P.y < 0.5) { damagePlayer(24); flash("#ff2030", 0.4, 500); } } }
    else if (st === "ctel") {   // down on one knee, a red line on the floor: he is coming for you
      S.u += dt; if (S.u < 0.8) { turn(7); S.cdir = g.rotation.y; }
      B.hips.position.y = 1.0 - 0.32 * sm(0, 0.5, S.u); B.ts.rotation.x = 0.5 * sm(0, 0.5, S.u); B.R.sh.rotation.x = 0.9 * sm(0, 0.5, S.u); B.L.sh.rotation.x = 0.9 * sm(0, 0.5, S.u);
      S.line.position.set(g.position.x, 0.06, g.position.z); S.line.rotation.y = S.cdir; S.line.scale.set(1, 1, 26); S.line.material.opacity = 0.25 + 0.3 * Math.abs(Math.sin(S.u * 14));
      if (S.u >= 1.1) { S.st = "crun"; S.u = 0; S.line.visible = false; audio.play("targetBoom", { bypass: true, vol: 0.6, rate: 1.4 }); }
    }
    else if (st === "crun") {
      S.u += dt; g.rotation.y = S.cdir; g.position.x += Math.sin(S.cdir) * 15 * dt; g.position.z += Math.cos(S.cdir) * 15 * dt; moving = 1; S.ph += dt * 20; B.hips.position.y = 0.95; B.ts.rotation.x = 0.45; B.R.sh.rotation.x = 0.7; B.L.sh.rotation.x = 0.7;
      if (Math.hypot(P.x - g.position.x, P.z - g.position.z) < 1.7 && P.y < 1.0) { bossGrab(); return; }
      const crashed = bossPush(S); if (crashed || S.u > 1.9) { if (!crashed) { S.st = "recover"; S.u = 0; S.cd.charge = 4; } else { S.st = "cstun"; S.u = 0; kickShake(1.1); bossSay(S, "stun"); audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, vol: 0.9, rate: 0.8 }); flash("#ffffff", 0.3, 200); bossRing(g.position.x, g.position.z, 0.5, 4, 0.5, 0xffa060); for (let i = 0; i < 6; i++) burst(new THREE.Vector3(g.position.x + Math.sin(S.cdir) * 1.0, 0.5 + rnd(0, 1.5), g.position.z + Math.cos(S.cdir) * 1.0), 0xb8b8b8, 8, 5); } }
    }
    else if (st === "cstun") { S.u += dt; B.hips.position.y = 0.9; B.ts.rotation.x = 0.35; B.head.rotation.x = 0.4; B.R.sh.rotation.x = 0.4; B.L.sh.rotation.x = 0.4; if (S.u > 1.3) { S.st = "approach"; S.cd.charge = 5; S.cd.think = 1.0; B.head.rotation.x = 0; reset(); } }
    else if (st === "tprep") {   // goes for the nearest thing he can throw
      S.u += dt; if (!S.tp) { let best = 1e9; for (const p of S.props) { if (p.used) continue; const dd = Math.hypot(p.g.position.x - g.position.x, p.g.position.z - g.position.z); if (dd < best) { best = dd; S.tp = p; } } if (!S.tp) { S.st = "approach"; } }
      if (S.tp) { const p = S.tp, ddx = p.g.position.x - g.position.x, ddz = p.g.position.z - g.position.z, dd = Math.hypot(ddx, ddz); g.rotation.y += (() => { let da = Math.atan2(ddx, ddz) - g.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); return da * Math.min(1, dt * 8); })();
        if (dd > 2.3 && S.u < 3.5) { fwd(7); moving = 1; S.ph += dt * 9; } else if (dd <= 2.4) { S.st = "tlift"; S.u = 0; p.used = true; const i = boxes.indexOf(p.box); if (i >= 0) boxes.splice(i, 1); S.tp0 = p.g.position.clone(); audio.play("creak", { bypass: true, vol: 0.6, rate: 0.7 }); } else { S.st = "approach"; S.cd.throw = 3; } }
    }
    else if (st === "tlift") {
      S.u += dt; turn(5); const k = sm(0, 0.8, S.u), p = S.tp; p.g.position.set(S.tp0.x + (g.position.x - S.tp0.x) * k, S.tp0.y + (g.position.y + 3.5 - S.tp0.y) * k, S.tp0.z + (g.position.z - S.tp0.z) * k); p.g.rotation.x = 0.4 * k;
      B.R.sh.rotation.x = -2.8 * k; B.L.sh.rotation.x = -2.8 * k; B.R.sh.rotation.z = -0.15; B.L.sh.rotation.z = 0.15;
      if (S.u >= 1.0) { S.st = "tthrow"; S.u = 0; }
    }
    else if (st === "tthrow") {
      S.u += dt; turn(8); const p = S.tp; if (!S.thrown) p.g.position.set(g.position.x, g.position.y + 3.5, g.position.z); B.R.sh.rotation.x = -2.8 + 2.0 * sm(0, 0.18, S.u); B.L.sh.rotation.x = -2.8 + 2.0 * sm(0, 0.18, S.u);
      if (S.u >= 0.18 && !S.thrown) { S.thrown = true; throwProp(S, p, P.x + P.vx * 0.3, P.z + P.vz * 0.3); audio.play("charge", { bypass: true, vol: 0.6, rate: 1.5 }); audio.play("impact", { bypass: true, vol: 0.5, rate: 1.2 }); }
      if (S.u >= 0.6) { S.thrown = false; S.st = "approach"; S.cd.throw = 4.5; reset(); B.R.sh.rotation.z = -0.05; B.L.sh.rotation.z = 0.05; }
    }
    else if (st === "ltrans") { S.u += dt; turn(6); const k = sm(0, 0.5, S.u); B.R.sh.rotation.x = -1.4 * k; B.R.el.rotation.x = -0.1; cannonSet(B, k, 0); if (S.u >= 0.55) { S.st = "lchg"; S.u = 0; audio.play("laserCharge", { bypass: true, vol: 0.9 }); } }
    else if (st === "lchg") {
      S.u += dt; turn(2.2); const k = clamp(S.u / 1.2, 0, 1); cannonSet(B, 1, k); B.R.sh.rotation.x = -1.4; B.eyeL.intensity = 1.2 + 2 * k;
      { S.B.g.updateMatrixWorld(true); S.B.cannon.g.localToWorld(vMuz.set(0, -0.9, 0)); const dd = Math.hypot(P.x - vMuz.x, P.z - vMuz.z), a = Math.atan2(P.x - vMuz.x, P.z - vMuz.z); vDir.set(Math.sin(a), -(vMuz.y - 1.0) / Math.max(dd, 1), Math.cos(a)); S.line.visible = k > 0.4; S.line.position.copy(vMuz); S.line.position.y = 0.06; S.line.rotation.y = a; S.line.scale.set(0.06, 1, 26); S.line.material.opacity = 0.2 + 0.4 * k; }
      if (S.u >= 1.25) { S.st = "lfire"; S.u = 0; S.line.visible = false; S.aim = g.rotation.y; { S.B.cannon.g.localToWorld(vMuz.set(0, -0.9, 0)); const dd = Math.hypot(P.x - vMuz.x, P.z - vMuz.z); S.bp = clamp(Math.atan2(vMuz.y - 1.0, Math.max(dd, 1)), 0, 0.7); } S.sw = Math.random() < 0.5 ? -1 : 1; S.bt = 0; S.beamOn = true; audio.play("laserFire", { bypass: true, vol: 1 }); flash("#ff3040", 0.25, 250); }
    }
    else if (st === "lfire") { S.u += dt; cannonSet(B, 1, 1); B.R.sh.rotation.x = -1.4; if (S.u >= 1.35) { S.beamOn = false; S.beam.visible = false; S.bl.intensity = 0; S.st = "lrec"; S.u = 0; } }
    else if (st === "lrec") { S.u += dt; const k = 1 - sm(0, 0.5, S.u); cannonSet(B, k, 0); B.R.sh.rotation.x = -1.4 * k; B.eyeL.intensity = 1.2; if (S.u >= 0.55) { S.st = "approach"; S.cd.laser = 5; S.cd.think = 1.0; reset(); cannonSet(B, 0, 0); } }
    else if (st === "fwarn") {   // the end of the fight: he stops playing
      S.u += dt; B.R.sh.rotation.z = -1.1 * sm(0, 0.5, S.u); B.L.sh.rotation.z = 1.1 * sm(0, 0.5, S.u); B.hips.position.y = 1.0 - 0.2 * sm(0, 0.6, S.u); B.eyeL.intensity = 1.2 + 4 * sm(0, 0.7, S.u); turn(4);
      if (S.u >= 0.9) { S.st = "fleap"; S.u = 0; S.sx = g.position.x; S.sz = g.position.z; audio.play("charge", { bypass: true, vol: 0.8, rate: 0.7 }); }
    }
    else if (st === "fleap") {   // nothing you do changes where he lands
      S.u += dt; const k = Math.min(1, S.u / 0.75), tx = P.x - Math.sin(want) * 0.9, tz = P.z - Math.cos(want) * 0.9; g.position.x = S.sx + (tx - S.sx) * k; g.position.z = S.sz + (tz - S.sz) * k; g.position.y = 3.2 * Math.sin(Math.PI * k); turn(10); B.R.sh.rotation.z = -1.1 * (1 - k); B.L.sh.rotation.z = 1.1 * (1 - k); B.R.sh.rotation.x = -1.6 * k; B.L.sh.rotation.x = -1.6 * k;
      if (k >= 1) { S.st = "fin"; g.position.y = 0; bossFinisher(); }
    }
    S.ph += moving * dt * 7.2; if (moving) { const s = bossWalk(B, S.ph, 1); if (st === "approach") B.R.sh.rotation.x = s * 0.5; if (st === "approach") B.hips.position.y = 1.0 + Math.abs(s) * 0.03; } else if (st !== "crun") bossWalk(B, 0, 0);
    bossPush(S);
    { const si = Math.floor(S.ph / Math.PI); if (si !== S.si) { S.si = si; if (moving && Math.hypot(dx, dz) < 24) audio.play("stepE", { pos: { x: g.position.x, y: 0.1, z: g.position.z }, vol: 0.6, rate: 0.7 }); } }
    if (f6lamp && S.roof) f6lamp.material.color.setScalar(1 + 2 * (Math.sin(S.t * 4) > 0.5 ? 1 : 0));
    if (!S.roof && S.hp <= S.max * 0.42 && !S.dead && !bossBusy(S)) bossThrow();
    else if (S.roof && S.hp <= S.max * 0.15 && !S.dead && !bossBusy(S)) { S.dead = true; S.beamOn = false; S.beam.visible = false; S.line.visible = false; cannonSet(B, 0, 0); S.st = "fwarn"; S.u = 0; script([[0, "GENERAL NULL", "Stop. It cannot leave this building."]]); const bar = document.querySelector("#bossbar i"); if (bar) bar.style.width = "4%"; }
  }
  // the leap lands. He has you on the ground and the fight is over.
  function bossFinisher() {
    stopMoving(); P.vx = P.vz = 0; desk.on = true; desk.mode = "throw"; VM.g.visible = false; dcam.p.copy(camera.position); dcam.q.copy(camera.quaternion); dcam.fov = camera.fov;
    const g = f6.B.g; audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, vol: 1, rate: 0.7 }); flash("#ffffff", 0.7, 350);
    const p0 = new THREE.Vector3(P.x, CFG.eye, P.z), look = new THREE.Vector3(g.position.x, 2.7, g.position.z);
    tween(0.9, k => { const e = easeO(k); dcPut(new THREE.Vector3(P.x, CFG.eye + (0.3 - CFG.eye) * e, P.z), look, 1.2 * e, 76 + 8 * e); }, () => { el.fade.classList.add("on"); setTimeout(() => finaleStart(), 900); });
  }
  // he catches you and throws you up through the glass. One unbroken flight: the camera is you, up through the skylight, over the roof and down onto it.
  // He follows through the same hole. When you land, the roof is lowered into place and the fight goes on up there.
  function bossThrow() {
    const S = f6; S.st = "throw"; S.dead = true; S.beamOn = false; S.beam.visible = false; S.line.visible = false; cannonSet(S.B, 0, 0); stopMoving(); P.vx = P.vz = 0; desk.on = true; desk.mode = "throw"; VM.g.visible = false; const B = S.B, g = B.g;
    script([[0, "GENERAL NULL", "Please. Stop."]]); const g0 = g.position.clone(), dx = P.x - g0.x, dz = P.z - g0.z, dd = Math.hypot(dx, dz) || 1, tx = P.x - dx / dd * 1.3, tz = P.z - dz / dd * 1.3;
    g.rotation.y = Math.atan2(dx, dz); dcam.p.copy(camera.position); dcam.q.copy(camera.quaternion); dcam.fov = camera.fov;
    tween(0.45, k => { g.position.set(g0.x + (tx - g0.x) * k, 0, g0.z + (tz - g0.z) * k); B.R.sh.rotation.x = -1.5 * k; B.R.el.rotation.x = -0.2; B.L.sh.rotation.x = -1.4 * k; }, () => {
      audio.play("impact", { bypass: true, vol: 1 }); audio.play("charge", { bypass: true, vol: 0.7, rate: 1.6 }); flash("#ffffff", 0.55, 300);
      const H = S.H, DUR = 3.0, eye = CFG.eye, LAND = new THREE.Vector3(0, H + eye, 9), HOLE_LOOK = new THREE.Vector3(0, H + 1.4, -3);
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(P.x, eye, P.z), new THREE.Vector3(P.x * 0.55, 4.2, P.z * 0.55), new THREE.Vector3(P.x * 0.12, H - 1.6, P.z * 0.12), new THREE.Vector3(0, H + 1.2, 0.2), new THREE.Vector3(0, H + 4.2, 2.4), new THREE.Vector3(0, H + 3.0, 6.2), LAND], false, "centripetal");
      const sm = (a, b, t) => { const q = clamp((t - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };
      const gA = new THREE.Vector3(tx, 0, tz), gB = new THREE.Vector3(0, H, -6), gC = new THREE.Vector3(0, H + 15, -1.5), NT0 = 1.0, NDUR = 1.9;
      const pos = new THREE.Vector3(), tan = new THREE.Vector3(), look = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
      const fog0 = scene.fog.color.clone(), fog1 = new THREE.Color(0x070b18); let broke = false, landed = false, last = 0;
      tween(DUR, kk => {
        const T = kk * DUR; if (!f6) return;
        const e = 1 - Math.pow(1 - kk, 1.5); curve.getPoint(e, pos); curve.getTangent(e, tan);
        look.copy(pos).addScaledVector(tan, 6); const lb = sm(0.62, 0.95, kk); look.lerp(HOLE_LOOK, lb);   // looks where it is going, then turns to the hole he will come out of
        dcPut(pos, look, 0.7 * Math.sin(kk * Math.PI * 2.2) * (1 - kk), 84 + 12 * Math.sin(kk * Math.PI));
        if (!broke && pos.y > H - 1.4) {   // through the glass: the roof appears, the light changes
          broke = true; S.glass.visible = false; S.roofG.visible = true; audio.play("glassBreak", { bypass: true, vol: 1 }); flash("#cfe8ff", 0.6, 500); for (let i = 0; i < 8; i++) burst(new THREE.Vector3(pos.x + rnd(-2, 2), H - 0.5, pos.z + rnd(-2, 2)), 0xbfe6ff, 20, 7);
        }
        if (broke) { const q = clamp((pos.y - (H - 1.4)) / 3, 0, 1); S.rL.forEach(l => (l.intensity = l.userData.base * q)); S.aL.forEach(l => (l.intensity = l.userData.base * (1 - q))); scene.fog.color.lerpColors(fog0, fog1, q); scene.background.copy(scene.fog.color); scene.fog.density = 0.022 + (0.012 - 0.022) * q; }
        // he comes up after you, untouched, through the same hole
        const kn = clamp((T - NT0) / NDUR, 0, 1);
        if (T >= NT0) { tmpA.lerpVectors(gA, gC, kn); tmpB.lerpVectors(gC, gB, kn); g.position.lerpVectors(tmpA, tmpB, kn); g.rotation.y = Math.atan2(gB.x - gA.x, gB.z - gA.z) * (1 - kn) + Math.PI * kn * 0; B.R.sh.rotation.x = -0.5; B.L.sh.rotation.x = -0.5; if (kn < 0.05 && last < NT0) audio.play("impact", { bypass: true, vol: 0.7, rate: 0.7 }); }
        last = T;
        if (!landed && kn >= 1) { landed = true; bossRing(0, -6, 0.5, 5.5, 0.6, 0xff6a3a); audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, rate: 0.8, vol: 0.8 }); }
      }, () => {
        if (!f6) return; bossRoofSwap(S); desk.on = false; desk.mode = null; VM.g.visible = true; if (!gp.on && !tc.on) canvas.requestPointerLock();
        script([[0, "GENERAL NULL", "I did not want this. Stay down."], [3200, "GEN", "Soldier! Can you hear me? Get up. He is not hurt."]]); setTimeout(() => { if (f6 && f6.roof) bossSay(f6, "roof", true); }, 9500);
      });
    });
  }
  // the roof comes down to the ground plane, the atrium goes away, and the fight carries on with a fresh bar
  function bossRoofSwap(S) {
    S.roofG.position.y = 0; S.roofG.visible = true; S.atrG.visible = false; S.pit.visible = true; S.aL.forEach(l => (l.intensity = 0)); S.rL.forEach(l => (l.intensity = l.userData.base));
    for (const b of S.aBoxes) { const i = boxes.indexOf(b); if (i >= 0) boxes.splice(i, 1); } for (const b of S.aBlockers) { const i = blockers.indexOf(b); if (i >= 0) blockers.splice(i, 1); }
    boxes.push(...S.rBoxes); blockers.push(...S.rBlockers);
    scene.fog.color.setHex(0x070b18); scene.fog.density = 0.012; scene.background.setHex(0x070b18);
    const B = S.B; B.g.position.set(0, 0, -6); B.g.rotation.set(0, 0, 0); B.hips.position.y = 1.0; B.R.sh.rotation.set(0, 0, 0); B.L.sh.rotation.set(0, 0, 0); B.R.el.rotation.x = 0; B.L.el.rotation.x = 0;
    S.props = S.rProps; S.roof = true; S.lim = 13.6; S.hp = S.max = 190; S.dead = false; S.said = {}; S.projs.forEach(q => levelGroup.remove(q.p.g)); S.projs.length = 0; S.cd = { swing: 1, leap: 6, charge: 4, throw: 3, laser: 7, think: 1.4 }; S.st = "approach"; S.u = 0;
    const bar = document.querySelector("#bossbar i"); if (bar) bar.style.width = "100%";
    P.x = 0; P.z = 9; P.y = 0; P.vx = P.vz = P.vy = 0; P.yaw = 0; P.pitch = -0.03; P.grounded = true; P.stand = null;
  }

  // ---------- the rooftops: the last cutscene for now ----------
  function finaleStart() {
    const bar = document.getElementById("bossbar"); if (bar) bar.style.display = "none"; el.fade.classList.remove("on"); VM.g.visible = false; setSub(null); desk.on = false; desk.mode = null; if (f6) { f6.st = "fin"; f6.beamOn = false; f6.beam.visible = false; f6.B.g.visible = false; }
    cnBuild(["roof"]); cnShow("roof"); document.getElementById("bars").style.display = "none"; fin = { on: true, t: 0, ev: [], end: 62, done: false, heli: audio.loop("heliLoop", { vol: 0, fade: 0.3 }), wind: audio.loop("rainLoop", { vol: 0.05, fade: 1 }) };
    const L = (t, who, txt) => fin.ev.push([t, () => script([[0, who, txt]])]), E = (t, fn) => fin.ev.push([t, fn]);
    E(0.3, () => audio.music("epic", { fade: 2 }));
    L(1.6, "GENERAL NULL", "I will not let you leave with Sunshine."); L(5.2, "YOU", "You're a monster."); L(7.6, "GENERAL NULL", "No. You are the monster."); E(12.2, () => audio.play("laserCharge", { bypass: true, vol: 0.9 })); L(12.9, "GENERAL NULL", "Nothing leaves this building. Not you, and not Sunshine.");
    L(21.8, "GEN", "Soldier, stay down!"); E(27.0, () => flash("#ffffff", 0.35, 200)); E(35.2, () => flash("#ffffff", 0.5, 300));
    L(47.8, "GEN", "Where is the drive? Tell me you still have it."); L(50.8, "YOU", "Right here."); L(52.8, "GEN", "Good. Keep it close. Let's get you home.");
  }
  function finTick(real) {
    if (fin.ending) { fin.ending.tick(real); return; }
    const S = CN.shots.roof; if (!S) return; const sm_ = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
    fin.s = 1 - 0.68 * sm_(32.4, 32.9, fin.t) * (1 - sm_(33.9, 34.5, fin.t));   // her leap plays at a third speed
    real *= fin.s; fin.t += real; S.g.updateMatrixWorld(true); S.tick(fin.t, 0, real); S.cam(fin.t, 0); camera.updateProjectionMatrix();
    { const d = Math.hypot(camera.position.x - S.X - S.hpos.x, camera.position.y - S.hpos.y, camera.position.z - S.hpos.z), live = fin.t > 13.6 && fin.t < 39.1 ? 1 : 0;   // the rotors: nothing until it is on the wind, loud as it comes in, gone when it falls
        fin.heli.set(live * clamp(1.2 - d / 300, 0, 1) * 0.9 * (fin.t > 35.2 ? Math.max(0, 1 - (fin.t - 35.2) / 1.6) : 1), 0.2); fin.heli.rate(0.9 + 0.2 * clamp(1 - d / 60, 0, 1)); }
    while (fin.ev.length && fin.t >= fin.ev[0][0]) fin.ev.shift()[1]();
    if (fin.t >= 56.6 && !fin.fade) { fin.fade = true; el.fade.classList.add("on"); }
    if (fin.t >= 57.6) startEnding();
  }
  // The rooftop is over: hand the same set to the last act (ending.js): the second transport, the betrayal, the credits.
  function startEnding() {
    const S = CN.shots.roof; cancelLines(); fin.ev.length = 0; fin.heli.stop(0.5); fin.wind.stop(0.5); setSub(null); el.fade.classList.remove("on");
    S.th.r.visible = false; S.pl.r.visible = false; S.hl.visible = false;
    fin.ending = createEnding({ S, camera, audio, setSub, makePerson, flash, makeSunshineDrive, onDone: () => { fin.done = true; document.exitPointerLock(); P.won = true; setTimeout(() => { leaveFloor(); run.finish(runT); }, 2500); } });
    fin.ending.tick(0);
  }

  const FLOORS = [
    { name: "Floor 0", build: buildFloor0, start: { x: 0, z: 24, yaw: 0 }, music: "action", spawn() { for (let i = 0; i < 3; i++) spawnEnemy(22); },
      brief: "Thorne here. I have you on the lobby camera. Floor zero. Three cores run their security. I know how they are wired. Destroy them, clear the room, take the lift.", talk: [[6200, "YOU", "Affirmative, General."]],
      obj() {
        const left = nodes.filter(n => n.alive).length, hostiles = enemies.filter(e => e.alive).length;
        return lift && lift.open ? "LIFT OPEN" : left > 0 ? `NODES ${left} OF ${nodes.length} · HOSTILES ${hostiles}` : `HOSTILES ${hostiles}`;
      },
      tick() { if (!lift.open && !nodes.some(n => n.alive) && !enemies.some(e => e.alive)) openLift(); } },
    { name: "Floor 1", build: buildFloor1, start: { x: 0, z: 22, yaw: 0 }, music: "stealth", bloom: 0.28, bloomT: 1.35,
      brief: "Floor one. Four notes in four rooms. Together they are the lift code. Stay off the patrols.",
      talk: [[5200, "YOU", "Yes, General."], [17000, "GEN", "And if a guard sees your face, I would rather he never gets the chance to describe it."], [23000, "YOU", "...General?"], [27500, "GEN", "Is there a problem, soldier?"], [31500, "YOU", "No, ma'am. Understood."], [36500, "GEN", "You were chosen because you answer to no one but me. Remember that."], [41500, "YOU", "...Yes, General."]],
      spawn() { for (let i = 0; i < 8; i++) spawnEnemy(14); },
      obj() { return lift && lift.open ? "LIFT OPEN" : `CODE ${f1.found.map((f, i) => (f ? f1.digits[i] : "_")).join(" ")}`; },
      tick(dt) {
        f1.t += dt;
        if (!f1.arrOpened && f1.t > 1.4) { f1.arrOpened = true; audio.play("doors", { bypass: true, vol: 0.7 }); f1.arr.target = 1; }
        const a = f1.arr; a.k += (a.target - a.k) * (1 - Math.exp(-3 * dt));
        a.panels[0].position.x = -(a.base + a.travel * a.k); a.panels[1].position.x = a.base + a.travel * a.k;
        if (a.k > 0.8 && a.doorBox) { const bi = boxes.indexOf(a.doorBox); if (bi >= 0) boxes.splice(bi, 1); a.doorBox = null; }
      } },
    { name: "Floor 2 hall", build: buildFloor2, start: { x: 0, z: 18.9, yaw: 0 }, music: "none", obj() { return ""; },
      tick(dt) {
        f2.t += dt;
        if (!f2.arrOpened && f2.t > 1.4) { f2.arrOpened = true; audio.play("doors", { bypass: true, vol: 0.7 }); f2.arr.target = 1; }
        const a = f2.arr; a.k += (a.target - a.k) * (1 - Math.exp(-3 * dt));
        a.panels[0].position.x = -(a.base + a.travel * a.k); a.panels[1].position.x = a.base + a.travel * a.k;
        if (a.k > 0.8 && a.doorBox) { const bi = boxes.indexOf(a.doorBox); if (bi >= 0) boxes.splice(bi, 1); a.doorBox = null; }
        if (cs.on && f2.side.box) { const bi = boxes.indexOf(f2.side.box); if (bi >= 0 && f2.side.k > 0.6) boxes.splice(bi, 1); }
        if (!cs.on && !cs.done && f2.arrOpened && f2.t > 1.8 && P.z < 12.4) startCs2();
      } },
    { name: "Floor 2 simulation", build: buildFloor3, start: { x: 0, z: 22, yaw: 0 }, music: "digital", bloom: 0.95, nextTitle: "Floor 3", sim: true,
      brief: "Thorne to... hello? Hello? I've lost your signal.",
      obj() { return lift && lift.open ? "DOOR OPEN" : `TARGETS ${sim.count} OF 3`; },
      tick(dt) { tickSim(dt); } },
    { name: "Simulation II", build: () => buildFloor3(2), start: { x: 0, z: 22, yaw: 0 }, music: "digital", bloom: 0.95, nextTitle: "Floor 3", sim: true,
      brief: "Hello? Can you hear me? Come in. There is nothing on my screen but static.",
      obj() { return lift && lift.open ? "DOOR OPEN" : `TARGETS ${sim.count} OF 3`; }, tick(dt) { tickSim(dt); } },
    { name: "Simulation III", build: () => buildFloor3(3), start: { x: 0, z: 22, yaw: 0 }, music: "digital", bloom: 0.95, nextTitle: "Floor 3", sim: true, flip: true,
      brief: "Say something. Anything. I can not see you.",
      obj() { return lift && lift.open ? "DOOR OPEN" : `TARGETS ${sim.count} OF 3`; }, tick(dt) { tickSim(dt); } },
    { name: "Simulation IV", build: () => buildFloor3(4), start: { x: 0, z: 22, yaw: 0 }, music: "digital", bloom: 0.95, nextTitle: "Floor 3", sim: true, glitchEnd: true,
      brief: "...signal... if you can hear me... hello? Hello?",
      obj() { return lift && lift.open ? "DOOR OPEN" : `TARGETS ${sim.count} OF 3`; }, tick(dt) { tickSim(dt); } },
    { name: "The halls", hall: true, build: buildHall, start: { x: 0, z: 14, yaw: 0 }, music: "none", hush: true, noGun: true, noJump: true, vhs: 1, bloom: 0.18, obj() { return ""; }, tick(dt) { tickHall(dt); } },
    { name: "The room", room: true, build: buildRoom, start: { x: 0, z: 20, yaw: 0 }, music: "none", hush: true, noGun: true, noJump: true, vhs: 1, bloom: 0.2, obj() { return ""; }, tick(dt) { tickRoom(dt); } },
    { name: "The backrooms", backrooms: true, build: buildBackrooms, start: { x: 2, z: 2, yaw: 0 }, music: "none", noGun: true, noJump: true, vhs: 0.8, bloom: 0.15, infinite: true, stepVol: 0.4, obj() { return ""; }, tick(dt) { tickBack(dt); } },
    { name: "Observation", obs: true, build: buildObs, start: { x: 0, z: 0, yaw: 0 }, music: "none", noGun: true, noJump: true, bloom: 0.4, obj() { const Z = obsS && obsS.puz; if (!obsS || !obsS.play) return ""; if (!Z || !Z.has) return "FIND A WAY OUT"; if (Z.inRoom) return !Z.keycard ? "GET THE KEYCARD" : Z.elevOpen ? "GET IN THE ELEVATOR" : "USE THE KEYCARD ON THE ELEVATOR"; if (Z.cleared) return "JUMP THROUGH THE WINDOW"; if (Z.bk) return Z.armed ? `BACKUP  \u00b7  ${bkLeft()} LEFT` : "BACKUP IS COMING"; if (Z.gunTaken) return "TAKE OFF THE HEADSET"; if (Z.dead) return "THE HEADSET IS DEAD"; return `HEADSET  \u00b7  ${SIM_USES - Z.uses} OF ${SIM_USES} USES LEFT`; }, tick(dt) { tickObs(dt); } },
    { name: "The mansion", mansion: true, build: buildMansion, start: { x: 0, z: 37.0, yaw: 0 }, music: "stealth", noGun: true,
      brief: "Thorne here. His office holds the Sunshine drive and every record on it. Command does not know you are here, and it has to stay that way. Your rifle is dry, and this floor is full of security. There is a stun gun on the table at the start of this hall. Close range, one target. Take it.",
      talk: [[9800, "YOU", "Understood, General."]],
      obj() { if (!f4) return ""; if (f4.sq) return f4.sq.st === "warn" ? "HIDE" : f4.sq.st === "scene" ? "STAY SILENT" : f4.sq.st === "take" ? "SIT AT THE DESK AND TAKE THE DRIVE" : "GET BACK TO THE ELEVATOR"; if (f4.said.office) return !desk.sat ? "SIT AT THE DESK" : !desk.plugged ? "PLUG YOUR DRIVE INTO THE COMPUTER" : "TAKE ALL OF IT  (" + deskLeft() + " LEFT)"; return !f4.has ? "FIND THE STUN GUN" : !f4.visor ? "STUN THE GUARD, TAKE HIS VISOR" : "REACH THE OFFICE"; },
      tick(dt) { tickMansion(dt); } },
    { name: "The armory", armory: true, build: buildArmory, start: { x: 0, z: 4.2, yaw: 0 }, music: "stealth", noGun: true,
      brief: "Thorne here. You are on the armory floor, the one place they have not looked yet. Take the ammo off that bench and be quick about it. He wants the drive, and he is faster than he looks.", talk: [],
      obj() { return !f5 ? "" : f5.loaded ? (f5.free ? "FOLLOW HIM" : "") : "TAKE THE AMMO"; }, tick(dt) { tickArmory(dt); } },
    { name: "The atrium", boss: true, build: buildBossArena, start: { x: 0, z: 9, yaw: 0 }, music: "action",
      brief: "He found you. Stay on your feet, soldier. Shoot, keep moving, and use your bullet time.", talk: [],
      obj() { return fin ? "" : "STOP HIM"; }, tick(dt) { tickBoss(dt); } }
  ];
  function clearFloor() {
    while (levelGroup.children.length) { const c = levelGroup.children.pop(); c.traverse(o => {
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const k of ["map", "emissiveMap"]) if (m[k]) m[k].dispose(); if (m.dispose) m.dispose(); });
      if (o.geometry) o.geometry.dispose(); if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose(); }); }
    if (refl) { refl.getRenderTarget().dispose(); refl = null; }
    if (plight) { camera.remove(plight); plight = null; }
    desk.on = false; desk.mode = null; desk.cur = null; desk.seen = {}; desk.plugged = false; desk.sat = false; desk.hov = null; desk.pivot = null; tws.length = 0; document.body.classList.remove("seatc", "hov"); { const h = $("hov"); if (h) h.style.display = "none"; } vid.on = false; if (CN.built) cnEnd(); if (vhsV && !FLOORS[floorIdx].vhs) { vhsV = 0; } for (const id of ["win", "doc"]) { const d = $(id); if (d) d.classList.remove("show"); } const vc = $("vcap"); if (vc) vc.className = "";
    boxes.length = 0; blockers.length = 0; nodes.length = 0; rackMats.length = 0; f0Lights.length = 0; f0Glow.length = 0; f0Racks.length = 0; blackout = null; interactables.length = 0;
    blasts.forEach(b => { scene.remove(b.m); b.m.material.dispose(); if (b.l) scene.remove(b.l); }); blasts.length = 0;
    enemies.forEach(e => scene.remove(e.grp)); enemies.length = 0; rags.length = 0;
    for (let i = bossCloth.length - 1; i >= 0; i--) { let inCN = false; for (let o = bossCloth[i].g; o; o = o.parent) if (o === CN.root) inCN = true; if (!inCN) bossCloth.splice(i, 1); }   // coats of models from the floor we are leaving stop being worked out
    eBullets.forEach(b => scene.remove(b.m)); eBullets.length = 0; tracers.clear();
    if (dynPR) { dynPR = 0; applyTier(tier, false); } dynAcc = dynN = 0; dynT = performance.now();   // every floor starts at full sharpness and settles on its own
    spots = []; floor = null; rainTex = null; nav = null; f1 = null; f2 = null; f4 = null; lift = null; SG.g.visible = false; document.body.classList.remove("stun", "visor"); { const h = document.getElementById("hide"); if (h) h.style.opacity = 0; }
    f5 = null; f6 = null; if (fin) { if (fin.ending) fin.ending.stop(); if (fin.heli) fin.heli.stop(0.2); if (fin.wind) fin.wind.stop(0.2); fin = null; } { const bb = document.getElementById("bossbar"); if (bb) bb.style.display = "none"; const dp = document.getElementById("dprompt"); if (dp) dp.classList.remove("on"); }
    plats.length = 0; shootables.length = 0; sim = null; cs.on = false; cs.done = false; dying = false; P.stand = null;
    death = null; lavaSink = null; voidSink = null; hallS = null; roomS = null; if (backS && backS.face) camera.remove(backS.face.g); backS = null;
    if (obsS) { camera.remove(obsS.face.g); camera.remove(obsS.hands.g); camera.remove(obsS.visor.g); obsS.shards.forEach(h => scene.remove(h.m)); if (obsS.vrEv.tr) scene.remove(obsS.vrEv.tr); obsS = null; }
    limp = false; noSprint = false; domeOff = 0; groundY = 0;
    el.ui.classList.remove("obs"); document.getElementById("subs").className = ""; document.getElementById("msg").className = ""; scene.fog = null; infiniteWorld = false; speedMul = 1; lookLock = false;
    { const lids = document.getElementById("lids"); lids.style.display = "none"; canvas.style.filter = ""; } VM.slideK = 0; resetGunFx();
    if (hallStatic) { hallStatic.stop(0.3); hallStatic = null; } if (roomDrone) { roomDrone.stop(0.3); roomDrone = null; }
    errTimers.forEach(clearTimeout); errTimers = []; scriptT.forEach(clearTimeout); scriptT = []; simLineT.forEach(clearTimeout); simLineT = []; clearTimeout(subWait); subWait = 0; if (VM.g.parent !== camera) camera.add(VM.g); VM.g.visible = true; VM.arms.R.root.visible = VM.arms.L.root.visible = true;
    fx.forEach(f => scene.remove(f.m)); fx.length = 0;
  }
  // What the floor being left says about the run.
  function leaveFloor() {
    const F = FLOORS[floorIdx], Z = obsS && obsS.puz;
    run.pass(floorIdx, { stealth: floorIdx === 1 || !!F.mansion, headsetOnce: !!(Z && Z.uses === 1 && !Z.dead),
      survivors: enemies.some(e => e.alive && !(e.zap > 0)) || !!(Z && obsS.ops.some(o => o.t.alive)) });
  }
  function loadFloor(i, quiet) {
    if (i > floorIdx) leaveFloor();
    run.floorStart();
    clearFloor(); floorIdx = i; const F = FLOORS[i];
    VM.g.traverse(o => { if (o.material && o.material.userData) { o.material.userData.surfK = 0; if (o.material.userData.surfU) o.material.userData.surfU.y = 0; else o.material.userData.surfU = new THREE.Vector4(0, 0, 1, 0); } });   // the rifle in your hands stays clean
    F.build();
    if (i !== 0) autoShadows(levelGroup);
    if (i === 1) f1.arr = arrivalLift;
    P.x = F.start.x; P.z = F.start.z; P.y = 0; P.vx = P.vz = P.vy = 0; P.yaw = F.start.yaw; P.pitch = 0;
    P.hp = 100; P.bt = CFG.btMax; P.bulletTime = false; lowWarned = false; P.grounded = true; P.stand = null;
    bloom.strength = F.bloom || 0.62; bloom.threshold = F.bloomT || 0.88;
    if (F.spawn) F.spawn();
    el.fade.classList.remove("on");
    if (!quiet) {
      if (F.brief) brief(F, 2400);
      if (F.music === "none") audio.stopMusic(2); else if (F.music) audio.music(F.music, { fade: 1.2 });
    }
    flipped = !!F.flip; hushed = !!F.hush; noJump = !!F.noJump; noGun = !!F.noGun; infiniteWorld = !!F.infinite; speedMul = 1; lookLock = false; stepVol = F.stepVol || 1; glitchV = 0; vhsV = F.vhs || 0;
    VM.g.visible = !F.noGun; document.getElementById("vhs").classList.toggle("on", !!F.vhs); document.getElementById("bars").style.display = F.vhs ? "none" : "";
    if (F.sim) { applyTier(Math.max(tier, 1), false); P.stand = plats[0]; if (!quiet) { audio.play("construct", { bypass: true, vol: 1.6 }); flash("#fff", 1, 1400); } }
    applyTier(tier, false);
  }

  // Viewmodel: a pistol under the camera. Runs in real time, so it stays crisp in bullet time.
  const VM = { g: new THREE.Group(), kick: 0, flashT: 0, slideK: 0, roll: 0 };
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x0b0e0d, roughness: 0.28, metalness: 0.85 });
  const vmPart = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.frustumCulled = false; VM.g.add(m); return m; };
  // Carbine: machined receivers with a magwell, trigger guard and trigger, a moulded grip, a curved magazine, a vented handguard on a continuous rail, a barrel with a
  // grooved flash hider, a collapsible stock with a rubber pad, a reflex optic on a mount and a laser under the handguard.
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1b2124, roughness: 0.4, metalness: 0.8 });
  const OZ = -0.09, OY = 0.085;
  const box = (w, h, d, x, y, z, rx = 0, mat = gunMat) => vmPart(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx);
  meshOf([sideG([[-0.15, 0.034], [0.135, 0.034], [0.152, 0.02], [0.152, -0.012], [-0.15, -0.012]], 0.046, 0, 0.007), sideG([[-0.088, -0.01], [0.12, -0.01], [0.126, -0.032], [0.1, -0.05], [-0.012, -0.05], [-0.012, -0.066], [-0.078, -0.066], [-0.088, -0.05]], 0.044, 0, 0.005),
    rboxG(0.03, 0.012, 0.04, 0.004, 0, 0.04, 0.14), rboxG(0.02, 0.006, 0.018, 0.002, 0, 0.036, 0.168)], gunMat, VM.g);   // upper and lower receiver, charging handle and its latch
  meshOf([tubeG([[0, -0.058, -0.012], [0, -0.079, 0.004], [0, -0.084, 0.03], [0, -0.076, 0.062], [0, -0.05, 0.078]], 0.0032), sideG([[0.026, -0.05], [0.035, -0.05], [0.029, -0.076], [0.02, -0.076]], 0.007, 0, 0.002, 0.001),
    sideG([[-0.15, 0.002], [-0.1, 0.002], [-0.1, -0.008], [-0.15, -0.008]], 0.002, -0.0244, 0.001, 0.0005)], steelMat, VM.g);   // trigger guard, trigger
  meshOf([sideG([[0.074, -0.03], [0.122, -0.03], [0.135, -0.085], [0.143, -0.135], [0.105, -0.138], [0.092, -0.09], [0.074, -0.05]], 0.034, 0, 0.009),
    sideG([[0.14, 0.022], [0.29, 0.02], [0.3, -0.07], [0.265, -0.09], [0.205, -0.05], [0.14, -0.032]], 0.038, 0, 0.012),
    rboxG(0.05, 0.054, 0.30, 0.012, 0, -0.004, -0.30)], polyMat, VM.g);   // pistol grip, stock, handguard
  { const fr = [], bk = []; for (let k = 0; k <= 8; k++) { const t = k / 8, cz = -0.045 - 0.05 * t * t - 0.01 * t, cy = -0.062 - 0.11 * t; fr.push([cz - 0.0165, cy]); bk.push([cz + 0.0165, cy]); }
    meshOf([sideG(fr.concat(bk.reverse()), 0.03, 0, 0.004, 0.0015), rboxG(0.032, 0.006, 0.014, 0.002, 0, -0.17, -0.052)], steelMat, VM.g); }   // the curved magazine
  meshOf([rboxG(0.034, 0.012, 0.044, 0.003, 0, -0.176, -0.098)], rubMat, VM.g);   // magazine base plate
  meshOf([sideG([[0.298, 0.024], [0.312, 0.022], [0.318, -0.074], [0.303, -0.096], [0.292, -0.08]], 0.04, 0, 0.004, 0.0015)], rubMat, VM.g);   // butt pad
  { const rails = [], teeth = []; rails.push(rboxG(0.028, 0.006, 0.56, 0.002, 0, 0.037, -0.16)); for (let k = 0; k < 27; k++) teeth.push(rboxG(0.026, 0.004, 0.009, 0.001, 0, 0.0415, -0.43 + k * 0.0205));
    meshOf(rails, steelMat, VM.g); meshOf(teeth, gunMat, VM.g); }   // the top rail and its teeth
  { const slots = []; for (const sd of [-1, 1]) for (let k = 0; k < 7; k++) { slots.push(rboxG(0.0016, 0.011, 0.026, 0.0015, sd * 0.0273, 0.01, -0.19 - k * 0.04)); slots.push(rboxG(0.0016, 0.011, 0.026, 0.0015, sd * 0.0273, -0.018, -0.19 - k * 0.04)); }
    for (let k = 0; k < 7; k++) slots.push(rboxG(0.012, 0.0016, 0.026, 0.0015, 0, -0.0328, -0.19 - k * 0.04));
    slots.push(rboxG(0.0016, 0.014, 0.05, 0.002, -0.0244, 0.012, 0.0), discG(0.0046, 0, 0, -0.7005));   // M-LOK slots, the ejection port, the bore
    meshOf(slots, darkMat, VM.g); }
  meshOf([latheG([[0, -0.3], [0.0092, -0.3], [0.0092, -0.58], [0.0108, -0.582], [0.0108, -0.62], [0.0092, -0.622], [0.0092, -0.628], [0.0108, -0.63], [0.0108, -0.665], [0.0092, -0.667], [0.0092, -0.672], [0.0108, -0.674], [0.0108, -0.696], [0.0078, -0.7], [0.0046, -0.7]], 0, 0, 0, 28),
    latheG([[0.0135, -0.15], [0.0135, -0.27]], 0, 0, 0, 20), rboxG(0.014, 0.03, 0.016, 0.003, 0, 0.0575, -0.428), rboxG(0.0035, 0.016, 0.004, 0.001, 0, 0.076, -0.428)], steelMat, VM.g);   // barrel with a grooved flash hider, buffer tube, front sight
  meshOf([sideG([[0.0, 0.0], [0.0, 0.0]].length ? [[0.14, 0.012], [0.27, 0.012], [0.27, -0.012], [0.14, -0.012]] : [], 0.026, 0, 0.004, 0.001), latheXG([[0.0062, -0.0262], [0.0062, -0.0225]], 0, 0.0, 0.105), latheXG([[0.0045, -0.0254], [0.0045, -0.0225]], 0, 0.0, -0.075),
    rboxG(0.006, 0.004, 0.024, 0.0015, -0.0262, -0.018, 0.098), latheXG([[0.0052, -0.0262], [0.0052, -0.0225]], 0, -0.034, -0.012), rboxG(0.004, 0.012, 0.012, 0.0015, -0.0252, -0.032, -0.036)], steelMat, VM.g);   // takedown pins, selector, magazine release, bolt release
  VM.slide = vmPart(rboxG(0.003, 0.011, 0.03, 0.0015, 0, 0, 0), steelMat, -0.0238, 0.012, 0.02); VM.slide0 = 0.02;   // the bolt carrier, seen in the ejection port, cycles on every shot
  // Reflex optic: a mount on the rail, a hooded frame around the window, turrets, then the glass and the red dot.
  meshOf([rboxG(0.034, 0.018, 0.07, 0.004, 0, 0.052, -0.1), latheXG([[0.0055, 0.0262], [0.0055, 0.0322]], 0, OY + 0.012, OZ - 0.012), latheXG([[0.0055, 0.0262], [0.0055, 0.0322]], 0, OY + 0.012, OZ + 0.012),
    latheG([[0.0232, -0.026], [0.0268, -0.026], [0.0268, -0.02], [0.0295, -0.02], [0.0295, 0.026], [0.0245, 0.026], [0.0232, 0.02], [0.0232, -0.026]], 0, OY, OZ, 32)], steelMat, VM.g);
  // Laser module, clamped to the left side of the handguard, out toward the front so the left hand has the grip: a black body on a steel clamp, a ring round the red lens, a switch on top
  // and a knob on the outside. The beam leaves the lens.
  const LZ = -0.4;   // where the module sits along the handguard
  meshOf([rboxG(0.022, 0.026, 0.06, 0.004, -0.0375, -0.004, LZ), rboxG(0.012, 0.007, 0.018, 0.002, -0.0375, 0.0105, LZ + 0.012), latheXG([[0.0045, -0.0505], [0.0045, -0.0485]], 0, -0.004, LZ + 0.012)], polyMat, VM.g);
  meshOf([rboxG(0.0045, 0.022, 0.044, 0.001, -0.0266, -0.004, LZ), rboxG(0.02, 0.003, 0.05, 0.001, -0.0375, -0.0185, LZ), latheG([[0.0068, LZ - 0.0294], [0.0068, LZ - 0.0322]], -0.0375, -0.004, 0, 18)], steelMat, VM.g);
  meshOf([discG(0.0054, -0.0375, -0.004, LZ - 0.0326)], new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.2, 0.2), toneMapped: false }), VM.g);
  VM.emit = new THREE.Object3D(); VM.emit.position.set(-0.0375, -0.004, LZ - 0.0335); VM.g.add(VM.emit);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.0232, 28), new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide }));
  glass.position.set(0, OY, OZ - 0.01); glass.frustumCulled = false; VM.g.add(glass);
  VM.dotM = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.2, 0.2), toneMapped: false, transparent: true, opacity: 0 }));
  VM.dotM.position.set(0, OY, OZ - 0.012); VM.dotM.frustumCulled = false; VM.g.add(VM.dotM);
  VM.flashL = new THREE.PointLight(0xffd79a, 0, 7, 1.6); VM.flashL.position.set(0, 0.0, -0.72); VM.g.add(VM.flashL);
  // Muzzle flash: a ragged star of burning gas round a white-hot core, drawn once into a texture. Each shot turns it to a random angle and size, so no two look alike; it lives for
  // about three frames, with a light that flares and dies with it.
  const flashTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d"); let sd = 7; const R = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    x.globalCompositeOperation = "lighter";
    const blob = (cx, cy, r, a, col) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.55, `rgba(${col},${a * 0.45})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
    blob(128, 128, 118, 0.16, "255,120,30");   // a faint warm halo of lit gas
    for (let i = 0; i < 10; i++) { const a = R() * 6.283, d = 14 + R() * 46; blob(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 26 + R() * 30, 0.34, i % 3 ? "255,160,55" : "255,205,110"); }   // a ragged, uneven cloud of burning gas
    for (let i = 0; i < 7; i++) { const a = R() * 6.283, L = 50 + R() * 62; x.save(); x.translate(128, 128); x.rotate(a); const g = x.createLinearGradient(0, 0, L, 0); g.addColorStop(0, "rgba(255,190,90,.55)"); g.addColorStop(1, "rgba(255,110,30,0)"); x.fillStyle = g; x.beginPath(); x.moveTo(0, -3.2); x.lineTo(L, -0.6); x.lineTo(L, 0.6); x.lineTo(0, 3.2); x.closePath(); x.fill(); x.restore(); }   // a few thin jets of gas and sparks
    blob(128, 128, 36, 0.95, "255,236,190"); blob(128, 128, 15, 1, "255,255,245");   // the white-hot core
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  VM.flashM = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: flashTex, color: new THREE.Color(2.2, 1.8, 1.2), transparent: true, opacity: 0, toneMapped: false, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  VM.flashM.position.set(0, 0.0, -0.715); VM.flashM.renderOrder = 20; VM.g.add(VM.flashM);
  const vmLight = new THREE.PointLight(0xffffff, 0.5, 2); vmLight.position.set(0, 0.2, 0.1); VM.g.add(vmLight);
  VM.g.position.set(0.16, -0.17, -0.42); camera.add(VM.g);
  VM.partY = new Map(VM.g.children.filter(c => c.isMesh).map(c => [c, c.position.y]));
  const gunMats = [gunMat, steelMat, goldMat, polyMat, rubMat, darkMat], gunOrig = gunMats.map(m => [m.emissive.getHex(), m.emissiveIntensity]);
  function resetGunFx() { gunMats.forEach((m, i) => { m.emissive.setHex(gunOrig[i][0]); m.emissiveIntensity = gunOrig[i][1]; }); VM.g.scale.setScalar(1); VM.g.visible = true; VM.g.children.forEach(c => { if (c.isMesh && c !== VM.flashM && c !== VM.dotM) c.visible = true; }); if (VM.partY) VM.partY.forEach((y, c) => (c.position.y = y)); }
  // Aiming laser: a thin additive beam from the emitter to wherever you are pointing, with a dot where it lands. On while aiming.
  const laserMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.15, 0.15), transparent: true, opacity: 0, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });
  VM.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 1, 6, 1, true), laserMat());
  VM.spot = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), laserMat());
  VM.beam.visible = VM.spot.visible = false; VM.beam.frustumCulled = VM.spot.frustumCulled = false; scene.add(VM.beam, VM.spot);

  // ---------- state ----------
  const P = { x: 0, z: 24, y: 0, vy: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, hp: 100, bt: CFG.btMax, bulletTime: false, alive: true, won: false, fire: 0, ads: 0, grounded: true, stand: null };
  const keys = Object.create(null);

  // ---------- cutscene ----------
  // Each line has a picture that plays under it. A line stays up as long as it takes to read.
  const CUT_LINES = []; let CUT_CARD = 0, CUT_END = 0;
  { let at = 0.8;
    for (const [text, viz] of [
      ["Sunshine is a virus that spreads into anything with a circuit. It answers to one person: whoever built it.", ["net"]],
      ["That person can name a price to any army, any government. Refuse, and Sunshine cooks the building, locks every door and takes the missiles.", ["heat", "door", "missile"]],
      ["Their company is days from finishing it.", ["build"]],
      ["You are here to stop that tonight. Take the drive with the plans, and every record they hold.", ["drive"]],
      ["General Thorne will see all of it destroyed, so Sunshine can never be used.", ["thorne"]],
      ["Every system in the tower answers to three nodes. Start there.", [null]]]) {
      const d = text.length * 0.045 + 1.4; CUT_LINES.push({ t: at, d, text, viz }); at += d + 0.5;
    }
    CUT_CARD = at + 2.6; CUT_END = CUT_CARD + 3.4; }
  // ---- the opening's scenes: real little sets, built once and cut between. They sit far from the arena. ----
  const CN = { built: false, root: new THREE.Group(), shots: {}, cur: null, L1: null, L2: null, H: null };
  function cnBuild(only) {
    CN.built = true; scene.add(CN.root); CN.bg = scene.background; CN.fog = scene.fog;
    CN.L1 = new THREE.PointLight(0xffffff, 0, 0, 2); CN.L2 = new THREE.PointLight(0xffffff, 0, 0, 2); CN.H = new THREE.HemisphereLight(0x3a4a6a, 0x0c0a10, 0.35); scene.add(CN.L1, CN.L2, CN.H);
    const MAT = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o }), EM = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
    const bx = (g, w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); g.add(q); return q; };
    const cvs = (w, h, fn) => { const c = document.createElement("canvas"); c.width = w; c.height = h; fn(c.getContext("2d"), w, h); return c; };
    const rr = Math.random, want = n => !only || only.includes(n);
    const shot = (name, X, o) => { const g = new THREE.Group(); g.position.set(X, 0, 0); g.visible = false; CN.root.add(g); return (CN.shots[name] = { g, X, bg: 0x05070d, fog: 0.02, l1: null, l2: null, ...o }); };
    // people are the same jointed model the agents use (neck, elbows, knees, feet), minus the visor and the pistol
    const person = (g, x, y, z, ry, o = {}) => { const pp = makePerson(o); pp.r.position.set(x, y - (o.seated ? 0.45 : 0), z); pp.r.rotation.y = ry; g.add(pp.r); return pp; };
    const room = (g, w, h, d, z0, wallC, floorC) => { bx(g, w, 0.1, d, 0, -0.05, z0, MAT(floorC, { roughness: 0.4 })); bx(g, w, 0.1, d, 0, h, z0, MAT(0x0a0a0c)); bx(g, 0.1, h, d, -w / 2, h / 2, z0, MAT(wallC)); bx(g, 0.1, h, d, w / 2, h / 2, z0, MAT(wallC)); bx(g, w, h, 0.1, 0, h / 2, z0 - d / 2, MAT(wallC)); };

    // 1. the city, and Sunshine going through it
    if (want("net")) { const S = shot("net", 1000, { bg: 0x040712, fog: 0.007 }), g = S.g;
      const wc = cvs(64, 128, (x, w, h) => { x.fillStyle = "#0a0f18"; x.fillRect(0, 0, w, h); for (let j = 0; j < 16; j++) for (let i = 0; i < 6; i++) if (rr() < 0.5) { x.fillStyle = "#cfe6ff"; x.fillRect(4 + i * 10, 3 + j * 8, 6, 4); } });
      const wt = canvasTex(wc), wCool = new THREE.MeshStandardMaterial({ color: 0x0b1018, roughness: 0.8, emissive: 0xcfe6ff, emissiveMap: wt, emissiveIntensity: 0.9 }), wRed = wCool.clone(), roof = MAT(0x0b1018, { roughness: 0.9 }); wRed.emissive.set(0xff2a3a);
      const mCool = [wCool, wCool, roof, roof, wCool, wCool], mRed = [wRed, wRed, roof, roof, wRed, wRed];   // windows on the sides only, never the roof
      S.b = []; for (let gx = -7; gx <= 7; gx++) for (let gz = -7; gz <= 7; gz++) { if (gx % 3 === 0 || gz % 3 === 0) continue; const h = 8 + rr() * rr() * 50, m = new THREE.Mesh(new THREE.BoxGeometry(6.5, h, 6.5), mCool); m.position.set(gx * 9, h / 2, gz * 9); m.userData.d = Math.hypot(gx * 9, gz * 9); g.add(m); S.b.push(m); }
      bx(g, 260, 0.2, 260, 0, -0.1, 0, MAT(0x06080c)); S.ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 72), new THREE.MeshBasicMaterial({ color: 0xff2a3a, side: THREE.DoubleSide, toneMapped: false })); S.ring.rotation.x = -Math.PI / 2; S.ring.position.y = 0.3; g.add(S.ring);
      S.mCool = mCool; S.mRed = mRed;
      S.tick = tt => { const r = tt * 13; for (const m of S.b) m.material = m.userData.d < r ? mRed : mCool; wRed.emissiveIntensity = 1.1 + 0.4 * Math.sin(tt * 8); S.ring.scale.setScalar(Math.max(0.01, r)); };
      S.cam = (tt, u) => { const a = -0.6 + u * 0.7; camera.position.set(1000 + Math.sin(a) * 78, 32 - 7 * u, Math.cos(a) * 78); camera.lookAt(1000, 12, 0); camera.fov = 50; }; }

    // 2a. the thermostat
    if (want("heat")) { const S = shot("heat", 1100, { bg: 0x120504, fog: 0.1 }), g = S.g;
      bx(g, 7, 3.2, 0.2, 0, 1.6, 0, MAT(0x4a1014)); bx(g, 7, 0.1, 6, 0, -0.05, 2.9, MAT(0x2a1a10)); bx(g, 0.5, 0.36, 0.05, 0, 1.45, 0.12, MAT(0xd8d4c8));
      S.tc = cvs(160, 90, () => {}); S.tt = canvasTex(S.tc); const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.22), new THREE.MeshBasicMaterial({ map: S.tt, toneMapped: false })); scr.position.set(0, 1.45, 0.148); g.add(scr);
      for (const sx of [-1.6, 1.6]) { bx(g, 0.9, 1.2, 0.04, sx, 1.7, 0.12, goldMat); bx(g, 0.8, 1.1, 0.02, sx, 1.7, 0.14, MAT(0x180a08)); }
      const pg = new THREE.BufferGeometry(), pp = new Float32Array(180); for (let i = 0; i < 60; i++) { pp[i * 3] = (rr() - 0.5) * 3; pp[i * 3 + 1] = rr() * 2.6; pp[i * 3 + 2] = 0.3 + rr() * 2; } pg.setAttribute("position", new THREE.BufferAttribute(pp, 3)); S.heat = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xff7a2a, size: 0.05, transparent: true, opacity: 0.8, toneMapped: false })); g.add(S.heat);
      S.l1 = { c: 0xff6a20, p: [0.3, 1.7, 1.4] };
      S.tick = (tt, u, dt) => { const k = Math.min(1, u * 1.1), t = Math.round(21 + 479 * k * k); const x = S.tc.getContext("2d"); x.fillStyle = `rgb(${20 + 200 * k},${30 - 20 * k},${10})`; x.fillRect(0, 0, 160, 90); x.fillStyle = "#fff"; x.font = "700 56px ui-monospace, Menlo, monospace"; x.textAlign = "center"; x.fillText(`${t}°`, 80, 62); x.font = "700 14px ui-monospace, Menlo, monospace"; x.fillText("SET  21", 80, 80); S.tt.needsUpdate = true;
        const a = S.heat.geometry.attributes.position; for (let i = 0; i < 60; i++) { a.array[i * 3 + 1] += dt * (0.4 + k); if (a.array[i * 3 + 1] > 2.8) a.array[i * 3 + 1] = 0; } a.needsUpdate = true; CN.L1.intensity = 1.5 + 9 * k + rr() * 1.2; };
      S.cam = (tt, u) => { const k = 0.01 * (u * 3); camera.position.set(1100 + 0.15 + (rr() - 0.5) * k, 1.5 + (rr() - 0.5) * k, 2.5 - 1.5 * u); camera.lookAt(1100, 1.45, 0); camera.fov = 45; }; }

    // 2b. the doors lock; people at them
    if (want("door")) { const S = shot("door", 1200, { bg: 0x0a0204, fog: 0.07 }), g = S.g;
      room(g, 3.4, 3, 16, -2, 0x241014, 0x18100c); const door = bx(g, 2.6, 2.7, 0.2, 0, 1.35, -9.9, MAT(0x2c3034, { metalness: 0.7, roughness: 0.4 }));
      S.led = bx(g, 0.18, 0.3, 0.05, 1.6, 1.4, -9.78, EM(0xff2030, 2));
      S.ppl = [[-0.9, -8.3], [-0.3, -8.6], [0.4, -8.4], [0.95, -8.7]].map(([x, z]) => person(g, x, 0, z, Math.PI, { suit: 0x20242a }));
      S.l1 = { c: 0xff2030, p: [0, 2.6, -6] };
      S.tick = (tt, u) => { S.ppl.forEach((p, i) => { const s = Math.sin(tt * 9 + i * 1.7); p.aL.rotation.x = -1.5 + s * 0.35; p.aR.rotation.x = -1.5 - s * 0.35; p.parts.elL.rotation.x = p.parts.elR.rotation.x = -0.2; }); S.led.visible = Math.floor(tt * 4) % 2 === 0; CN.L1.intensity = 12 + (Math.floor(tt * 4) % 2 ? 22 : 4); };
      S.cam = (tt, u) => { camera.position.set(1200 + 0.35 + Math.sin(tt * 1.3) * 0.03, 1.55, -1.2 - 2.4 * u); camera.lookAt(1200, 1.5, -9); camera.fov = 52; }; }

    // 2c. the missile
    if (want("missile")) { const S = shot("missile", 1300, { bg: 0x03050a, fog: 0.012 }), g = S.g;
      bx(g, 160, 0.2, 160, 0, -0.1, 0, MAT(0x0b0f0b)); bx(g, 6, 0.4, 6, 0, 0.2, 0, MAT(0x2a2e2c));
      S.m = new THREE.Group(); g.add(S.m); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 9, 18), MAT(0xdfe3e0, { roughness: 0.4 })); body.position.y = 5; S.m.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 18), MAT(0xb02030)); nose.position.y = 10.6; S.m.add(nose); bx(S.m, 1.12, 0.3, 1.12, 0, 7.6, 0, MAT(0xb02030));
      loadProp("kh23_missile").then(src => { if (!src) return; S.m.children.forEach(c => (c.visible = false)); const m = src.clone(true); m.rotation.z = Math.PI / 2; m.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(m), k = 11.5 / bb.getSize(new THREE.Vector3()).y; m.scale.multiplyScalar(k); m.updateMatrixWorld(true); const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3()); m.position.set(-c.x, 0.6 - b2.min.y, -c.z); S.m.add(m); });   // the real Kh-23M, nose up
      for (let i = 0; i < 4; i++) { const f = bx(S.m, 0.1, 1.8, 1.0, 0, 1.2, 0, MAT(0x9aa09c)); f.rotation.y = i * Math.PI / 2; f.position.set(Math.cos(i * Math.PI / 2) * 0.8, 1.2, Math.sin(i * Math.PI / 2) * 0.8); f.rotation.y = -i * Math.PI / 2; }
      for (const sx of [-3.2, 3.2]) { bx(g, 0.45, 13, 0.45, sx, 6.5, -1.2, MAT(0x3a3f3c)); for (let y = 2; y < 13; y += 3) bx(g, 2.8, 0.2, 0.2, sx > 0 ? sx - 1.4 : sx + 1.4, y, -1.2, MAT(0x3a3f3c)); }
      for (const [x, z] of [[8, 8], [-9, 7]]) { bx(g, 0.2, 9, 0.2, x, 4.5, z, MAT(0x2a2a2a)); const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), EM(0xe8f0ff, 3)); lamp.position.set(x, 9.2, z); g.add(lamp); }
      S.bea = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), EM(0xff2030, 3)); S.bea.position.set(2.6, 1.2, 2.6); g.add(S.bea);
      // The exhaust is a particle plume: white-hot at the nozzle, yellow, orange, dark red as it cools, with flecks of noise torn out of its edge, stretched along the thrust. Behind it the
      // smoke does not follow the missile: each puff stays where it was made, swells and drifts, so a trail is left in the air. At the pad it billows out along the ground.
      { const mkP = (n, frag, blending, depthWrite) => { const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), aux = new Float32Array(n * 4); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("aP", new THREE.BufferAttribute(aux, 4));
          const mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 800 } }, transparent: true, blending, depthWrite, toneMapped: false, vertexShader: "attribute vec4 aP; uniform float uScale; varying vec4 vP; void main(){ vP = aP; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(0.0, aP.x * uScale / -mv.z); }", fragmentShader: frag });
          const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; g.add(pts); return { pts, pos, aux, n, v: new Float32Array(n * 3), life: new Float32Array(n), max: new Float32Array(n), s0: new Float32Array(n), s1: new Float32Array(n), a0: new Float32Array(n), next: 0 }; };
        const NOISE = "float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }";
        S.fire = mkP(220, "varying vec4 vP; " + NOISE + " void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0, t = vP.y, n = nz(c * 5.0 + vP.z * 17.0) * 0.55 + nz(c * 11.0 - vP.z * 9.0) * 0.3; float a = smoothstep(1.0, 0.15, r + n * (0.35 + 0.6 * t)) * vP.w; vec3 col = mix(vec3(1.0, 0.96, 0.78), vec3(1.0, 0.58, 0.12), smoothstep(0.0, 0.3, t)); col = mix(col, vec3(0.55, 0.07, 0.0), smoothstep(0.4, 1.0, t)); gl_FragColor = vec4(col * (1.7 - 1.1 * t), a); }", THREE.AdditiveBlending, false);
        S.smk = mkP(300, "varying vec4 vP; " + NOISE + " void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0, n = nz(c * 4.0 + vP.z * 23.0) * 0.6 + nz(c * 9.0 + vP.z * 7.0) * 0.3; float a = smoothstep(1.0, 0.1, r + n * 0.6) * vP.w; vec3 col = mix(vec3(0.78, 0.66, 0.55), vec3(0.3, 0.31, 0.33), smoothstep(0.0, 0.5, vP.y)); gl_FragColor = vec4(col, a); }", THREE.NormalBlending, false);
        S.spk = mkP(90, "varying vec4 vP; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.7, 0.3) * 2.5, smoothstep(1.0, 0.2, r) * vP.w); }", THREE.AdditiveBlending, false);
        S.core = new THREE.Mesh(new THREE.ConeGeometry(0.34, 3.6, 14, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.3), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); S.core.rotation.x = Math.PI; S.core.visible = false; g.add(S.core);
        S.dia = [0, 1, 2].map(i => { const d = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.6, 1.2), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); d.visible = false; g.add(d); return d; });   // shock diamonds in the exhaust
        S.glow = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({ map: (() => { const cv = document.createElement("canvas"); cv.width = cv.height = 128; const x = cv.getContext("2d"), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv); })(), color: new THREE.Color(1.5, 0.55, 0.15), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); S.glow.rotation.x = -Math.PI / 2; S.glow.position.y = 0.05; g.add(S.glow);   // the pad lit from above
        S.emit = (P, x, y, z, vx, vy, vz, life, s0, s1, a0, seed) => { const i = P.next; P.next = (P.next + 1) % P.n; P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z; P.v[i * 3] = vx; P.v[i * 3 + 1] = vy; P.v[i * 3 + 2] = vz; P.life[i] = 0; P.max[i] = life; P.s0[i] = s0; P.s1[i] = s1; P.a0[i] = a0; P.aux[i * 4 + 2] = seed; };
        S.step = (P, dt, drag, grav) => { for (let i = 0; i < P.n; i++) { if (P.max[i] <= 0) { P.aux[i * 4 + 3] = 0; continue; } P.life[i] += dt; const t = P.life[i] / P.max[i]; if (t >= 1) { P.max[i] = 0; P.aux[i * 4 + 3] = 0; P.pos[i * 3 + 1] = -50; continue; } const dr = Math.exp(-drag * dt); P.v[i * 3] *= dr; P.v[i * 3 + 1] = P.v[i * 3 + 1] * dr + grav * dt; P.v[i * 3 + 2] *= dr; P.pos[i * 3] += P.v[i * 3] * dt; P.pos[i * 3 + 1] += P.v[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.v[i * 3 + 2] * dt; if (P.pos[i * 3 + 1] < 0.05 && P.v[i * 3 + 1] < 0) { P.pos[i * 3 + 1] = 0.05; P.v[i * 3 + 1] *= -0.3; } P.aux[i * 4] = P.s0[i] + (P.s1[i] - P.s0[i]) * Math.sqrt(t); P.aux[i * 4 + 1] = t; P.aux[i * 4 + 3] = P.a0[i] * (t < 0.08 ? t / 0.08 : 1) * (1 - t * t); } P.pts.geometry.attributes.position.needsUpdate = true; P.pts.geometry.attributes.aP.needsUpdate = true; }; }

      S.l1 = { c: 0xe8f0ff, p: [8, 8, 8] }; S.l2 = { c: 0xff8a2a, p: [0, 1, 0] };
      S.tick = (tt, u) => { const ig = u > 0.42, k = Math.max(0, (u - 0.42) / 0.58), off = k * k * 26, dt = S._lt === undefined || tt < S._lt ? 0.016 : Math.min(0.05, tt - S._lt); S._lt = tt;
        S.m.position.y = off; S.bea.visible = Math.floor(tt * 3) % 2 === 0; CN.L1.intensity = 90; CN.L2.intensity = ig ? 150 + rr() * 70 : 0; CN.L2.position.set(1300, 1 + off * 0.2, 0);
        const sc = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)); S.fire.pts.material.uniforms.uScale.value = S.smk.pts.material.uniforms.uScale.value = S.spk.pts.material.uniforms.uScale.value = sc;
        if (!ig) { for (const P of [S.fire, S.smk, S.spk]) { P.max.fill(0); P.aux.fill(0); P.pos.fill(-50); P.pts.geometry.attributes.position.needsUpdate = true; P.pts.geometry.attributes.aP.needsUpdate = true; } S.core.visible = false; S.dia.forEach(d => (d.visible = false)); S.glow.material.opacity = 0; S._acc = 0; }
        else { const ny = off + 0.45, thrust = 0.6 + 0.4 * Math.min(1, k * 4), steps = Math.max(1, Math.round(dt / 0.0083)); S._acc = (S._acc || 0) + dt * 340 * thrust;
          while (S._acc >= 1) { S._acc -= 1; const a = rr() * 6.283, r = Math.sqrt(rr()) * 0.3, sp = 20 + rr() * 14;   // flame: thrown straight out of the nozzle, spreading a little as it goes
            S.emit(S.fire, Math.cos(a) * r, ny - rr() * 0.4, Math.sin(a) * r, Math.cos(a) * r * 9 + rr() * 0.6 - 0.3, -sp, Math.sin(a) * r * 9 + rr() * 0.6 - 0.3, 0.3 + rr() * 0.4, 1.7 + rr() * 0.8, 0.9 + rr() * 0.6, 0.95, rr());
            if (rr() < 0.45) { const a2 = rr() * 6.283, r2 = rr() * 0.2; S.emit(S.smk, Math.cos(a2) * r2, ny - 0.8 - rr() * 1.5, Math.sin(a2) * r2, Math.cos(a2) * (0.6 + rr()), -2 - rr() * 4, Math.sin(a2) * (0.6 + rr()), 3.2 + rr() * 3, 1.4, 5.5 + rr() * 3, 0.34, rr()); }   // the trail
            if (rr() < 0.09) S.emit(S.spk, 0, ny - 0.5, 0, (rr() - 0.5) * 9, -6 - rr() * 14, (rr() - 0.5) * 9, 0.5 + rr() * 0.9, 0.16, 0.05, 1, rr()); }
          if (off < 14) { const pad = (1 - Math.min(1, off / 14)); for (let i = 0; i < 3 + 6 * pad; i++) { const a = rr() * 6.283, sp = (2.5 + rr() * 7) * (0.4 + pad); S.emit(S.smk, Math.cos(a) * 0.8, 0.3 + rr() * 0.5, Math.sin(a) * 0.8, Math.cos(a) * sp, 0.5 + rr() * 2.2, Math.sin(a) * sp, 3.5 + rr() * 3, 2.0, 7 + rr() * 5, 0.5 * pad + 0.1, rr()); }   // the blast off the pad: smoke rolling out along the ground
            if (off < 6) for (let i = 0; i < 4; i++) { const a = rr() * 6.283, sp = 4 + rr() * 9; S.emit(S.fire, Math.cos(a) * 0.6, 0.3, Math.sin(a) * 0.6, Math.cos(a) * sp, 0.5 + rr() * 2, Math.sin(a) * sp, 0.18 + rr() * 0.25, 1.6, 0.8, 0.7, rr()); } }
          const fl = 0.85 + 0.15 * Math.sin(tt * 61) * Math.sin(tt * 37 + 1.3); S.core.visible = true; S.core.position.set(0, ny - 1.8 * thrust, 0); S.core.scale.set(1 + rr() * 0.14, thrust * fl * (0.95 + rr() * 0.12), 1 + rr() * 0.14);
          S.dia.forEach((d, i) => { d.visible = true; d.position.set(0, ny - 0.7 - i * 1.15 * thrust, 0); d.scale.set(1 - i * 0.2, (0.7 - i * 0.15) * (0.8 + 0.3 * Math.sin(tt * 80 + i * 2)), 1 - i * 0.2); d.material.opacity = (0.8 - i * 0.22) * thrust; });
          S.glow.material.opacity = 0.55 * (1 - Math.min(1, off / 12)) * (0.8 + 0.2 * Math.sin(tt * 47)); S.glow.scale.setScalar(0.6 + 0.4 * (1 - Math.min(1, off / 12)) * 1.5); }
        for (let q = 0; q < Math.max(1, Math.round(dt / 0.0083)); q++) { S.step(S.fire, Math.min(dt, 0.0083 * Math.max(1, Math.round(dt / 0.0083))) / Math.max(1, Math.round(dt / 0.0083)), 0.55, 0); } S.step(S.smk, dt, 0.5, 0.35); S.step(S.spk, dt, 0.3, -9); S._off = off; };
      S.cam = (tt, u) => { camera.position.set(1300 + 16, 1.8, 14); camera.lookAt(1300, 5.5 + (S._off || 0) * 0.55, 0); camera.fov = 52; }; }

    // 3. the build floor: rows of desks facing a wall screen
    if (want("build")) { const S = shot("build", 1400, { bg: 0x04070d, fog: 0.03 }), g = S.g;
      room(g, 13, 5.6, 26, -4, 0x10161e, 0x0c1016);
      S.sc = cvs(512, 288, () => {}); S.st = canvasTex(S.sc); const scr = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 5.4), new THREE.MeshBasicMaterial({ map: S.st, toneMapped: false })); scr.position.set(0, 2.9, -16.9); g.add(scr);
      for (const sx of [-2.6, 2.6]) for (const z of [5, 1.5, -2, -5.5]) { bx(g, 2, 0.06, 0.9, sx, 0.74, z - 0.7, MAT(0x20262e)); const mon = bx(g, 0.8, 0.5, 0.04, sx, 1.12, z - 0.95, EM(0x4ad8ff, 1.5)); bx(g, 0.84, 0.54, 0.03, sx, 1.12, z - 1.0, MAT(0x111418)); person(g, sx, 0, z, Math.PI, { seated: true, suit: 0x20262e }); bx(g, 0.5, 0.06, 0.5, sx, 0.45, z, MAT(0x14161a)); }
      S.l1 = { c: 0x5aa8ff, p: [0, 3, -13] };
      S.tick = (tt, u) => { const x = S.sc.getContext("2d"), p = 71 + 23 * Math.min(1, u * 1.1); x.fillStyle = "#04101a"; x.fillRect(0, 0, 512, 288); x.fillStyle = "#c9a24a"; x.font = "700 30px ui-monospace, Menlo, monospace"; x.textAlign = "left"; x.fillText("SUNSHINE  //  BUILD", 28, 54); x.strokeStyle = "#c9a24a"; x.lineWidth = 3; x.strokeRect(28, 120, 456, 40); x.fillRect(32, 124, 448 * p / 100, 32); x.fillStyle = "#fff"; x.font = "700 80px ui-monospace, Menlo, monospace"; x.textAlign = "center"; x.fillText(`${Math.round(p)}%`, 256, 250); S.st.needsUpdate = true; CN.L1.intensity = 40; };
      S.cam = (tt, u) => { camera.position.set(1400, 1.75, 9 - 7 * u); camera.lookAt(1400, 2.6, -16); camera.fov = 55; }; }

    // 4. the drive, on a desk, with the tapes
    if (want("drive")) { const S = shot("drive", 1500, { bg: 0x030203, fog: 0.9 }), g = S.g;
      bx(g, 5, 0.06, 2.4, 0, 0.72, 0, MAT(0x2a1a10, { roughness: 0.5 }));
      const dr = makeSunshineDrive(); dr.position.set(0, 0.756, 0); g.add(dr);
      for (let i = 0; i < 6; i++) { const t = bx(g, 0.1, 0.018, 0.064, -0.17 + (i % 3) * 0.12, 0.759 + Math.floor(i / 3) * 0.02, -0.13 + (i % 2) * 0.01, MAT(0x14161a)); t.rotation.y = (rr() - 0.5) * 0.3; bx(g, 0.04, 0.001, 0.03, t.position.x, t.position.y + 0.0095, t.position.z, EM(0xe8e0c8, 0.8)); }
      for (let i = 0; i < 4; i++) { const p = bx(g, 0.2, 0.002, 0.28, 0.2 + i * 0.01, 0.753 + i * 0.002, -0.05 + i * 0.01, MAT(0xd8d0b8)); p.rotation.y = 0.2 + i * 0.12; }
      for (let r = 0; r < 3; r++) for (let i = 0; i < 14; i++) bx(g, 0.07, 0.3, 0.2, -0.9 + i * 0.14, 1.2 + r * 0.36, -1.1, MAT(0x0f1114 + i * 0x010100));
      const dg = new THREE.BufferGeometry(), dp = new Float32Array(150); for (let i = 0; i < 50; i++) { dp[i * 3] = (rr() - 0.5) * 0.7; dp[i * 3 + 1] = 0.78 + rr() * 0.5; dp[i * 3 + 2] = (rr() - 0.5) * 0.7; } dg.setAttribute("position", new THREE.BufferAttribute(dp, 3)); S.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.004, transparent: true, opacity: 0.8, toneMapped: false })); g.add(S.dust);
      bx(g, 0.03, 0.4, 0.03, -0.45, 0.95, 0.1, MAT(0x333333)); const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), EM(0xffe0a0, 3)); bulb.position.set(-0.45, 1.17, 0.1); g.add(bulb);
      S.l1 = { c: 0xffd9a0, p: [-0.45, 1.15, 0.1], dist: 3, decay: 2 };
      S.tick = (tt, u, dt) => { CN.L1.intensity = 1.3; const a = S.dust.geometry.attributes.position; for (let i = 0; i < 50; i++) { a.array[i * 3 + 1] += dt * 0.01; a.array[i * 3] += Math.sin(tt + i) * dt * 0.004; if (a.array[i * 3 + 1] > 1.3) a.array[i * 3 + 1] = 0.78; } a.needsUpdate = true; };
      S.cam = (tt, u) => { camera.position.set(1500 - 0.14 + 0.1 * u, 0.93 - 0.07 * u, 0.4 - 0.16 * u); camera.lookAt(1500, 0.76, 0); camera.fov = 40; }; }

    // 5. the general, watching the walls of screens
    if (want("thorne")) { const S = shot("thorne", 1600, { bg: 0x030409, fog: 0.05 }), g = S.g;
      room(g, 12, 4.4, 14, -3, 0x0c0e14, 0x0a0b10);
      S.scr = []; for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) { const cv = cvs(128, 72, (x, w, h) => { x.fillStyle = "#050a0a"; x.fillRect(0, 0, w, h); x.strokeStyle = rr() < 0.5 ? "#5dff9a" : "#ff4a5a"; x.lineWidth = 2; for (let i = 0; i < 7; i++) { x.beginPath(); x.moveTo(rr() * w, rr() * h); x.lineTo(rr() * w, rr() * h); x.stroke(); } }); const m = new THREE.MeshBasicMaterial({ map: canvasTex(cv), toneMapped: false }), q = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.46), m); q.position.set(-2.8 + c * 2.8, 1.5 + r * 1.65, -9.9); g.add(q); S.scr.push(m); }
      bx(g, 6, 0.8, 1.2, 0, 0.4, -7.5, MAT(0x14161c)); bx(g, 0.12, 0.012, 0.05, 0.9, 0.81, -7.5, EM(0x9aa4a0, 1.2));
      S.t = person(g, 0, 0, -5.2, Math.PI, { suit: 0x131a2c, cap: true }); S.t.aL.rotation.set(0.35, 0, -0.28); S.t.aR.rotation.set(0.35, 0, 0.28); S.t.parts.elL.rotation.x = S.t.parts.elR.rotation.x = -0.3;   // hands clasped behind her back
      S.l1 = { c: 0xff4a5a, p: [0, 2.4, -8.6] }; S.l2 = { c: 0xcfd8ff, p: [1.4, 2.3, -7.6] };
      S.tick = (tt, u) => { S.scr.forEach((m, i) => m.color.setScalar(0.7 + 0.3 * Math.sin(tt * 3 + i * 2))); CN.L1.intensity = 20 + 5 * Math.sin(tt * 2); CN.L2.intensity = 26; };
      S.cam = (tt, u) => { const a = 0.9 + 2.2 * u, r = 2.9; camera.position.set(1600 + Math.sin(a) * r, 1.62, -5.2 + Math.cos(a) * r); camera.lookAt(1600, 1.6, -5.2); camera.fov = 40; }; }

    // 7. the test room: a subject strapped to a chair, a headset on his face. The tapes the soldier watches in the office.
    if (want("test")) { const S = shot("test", 1700, { bg: 0x0a0c0e, fog: 0.035 }), g = S.g;
      room(g, 8, 3.4, 8, 0, 0x7d8386, 0x555a5d); bx(g, 2.2, 0.04, 2.2, 0, 3.36, 0, EM(0xe8f0ff, 1.6));
      const steel = MAT(0x4a4f54, { metalness: 0.7, roughness: 0.4 }), strapM = MAT(0x15171a), blackM = MAT(0x08090b, { roughness: 0.4 });
      S.pv = new THREE.Group(); S.pv.position.set(0.28, 0, 0); g.add(S.pv); S.ch = new THREE.Group(); S.ch.position.set(-0.28, 0, 0); S.pv.add(S.ch);
      bx(S.ch, 0.56, 0.06, 0.56, 0, 0.5, 0, steel); bx(S.ch, 0.56, 0.75, 0.06, 0, 0.9, -0.3, steel); for (const [lx, lz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) bx(S.ch, 0.05, 0.5, 0.05, lx, 0.25, lz, steel);
      S.sub = person(S.ch, 0, 0.12, 0.02, 0, { seated: true, suit: 0x6d747a });
      bx(S.ch, 0.64, 0.07, 0.1, 0, 1.0, 0.17, strapM); bx(S.ch, 0.6, 0.06, 0.1, 0, 0.62, 0.2, strapM); bx(S.ch, 0.6, 0.06, 0.1, 0, 0.12, 0.45, strapM);
      bx(S.sub.head, 0.2, 0.11, 0.17, 0, 0.03, 0.07, blackM); bx(S.sub.head, 0.25, 0.03, 0.2, 0, 0.03, 0.0, blackM);
      const strip = bx(S.sub.head, 0.18, 0.05, 0.01, 0, 0.03, 0.157, EM(0xff30d0, 2)); S.stripM = strip.material;
      S.l1 = { c: 0xdfe8ff, p: [0, 3.0, 0], dist: 14 }; S.l2 = { c: 0xff30d0, p: [0, 1.5, 0.6], dist: 6 };
      S.tick = (tt) => { const v = S.v || { dieT: 26, fall: true }, P_ = S.sub.parts, cl = clamp, j = () => Math.random() * 2 - 1, dead = tt >= v.dieT;
        const A = (tt < 4 ? 0.06 : cl((tt - 4) / 9, 0, 1)) * (1 - cl((tt - v.dieT) / 0.25, 0, 1));
        P_.shL.rotation.set(0.5 + j() * 0.9 * A, j() * 0.3 * A, -0.3 + j() * 0.5 * A); P_.shR.rotation.set(0.5 + j() * 0.9 * A, j() * 0.3 * A, 0.3 + j() * 0.5 * A);
        P_.elL.rotation.x = P_.elR.rotation.x = -0.3 + j() * 0.5 * A; P_.thL.rotation.x = -1.5 + j() * 0.5 * A; P_.thR.rotation.x = -1.5 + j() * 0.5 * A; P_.knL.rotation.x = P_.knR.rotation.x = 1.5 + j() * 0.5 * A;
        const slump = dead ? cl((tt - v.dieT) / 0.8, 0, 1) : 0;
        P_.hips.rotation.set(0.06 + 0.35 * slump + j() * 0.06 * A, 0, j() * 0.08 * A);
        const bump = (t0, d, a) => a * Math.sin(Math.PI * cl((tt - t0) / d, 0, 1)); let lean = dead ? 0 : bump(15.6, 1.4, 0.22) + bump(19.6, 1.6, 0.4) + bump(22.8, 1.2, 0.3);   // he heaves up and the chair goes with him
        lean += Math.sin(tt * 22) * 0.012 * A;
        let fall = 0, fs = 0; if (v.fall) { fs = cl((tt - (v.dieT + 2.4)) / 0.8, 0, 1); fall = (Math.PI / 2) * fs * fs; if (fs >= 1) fall += 0.06 * Math.exp(-(tt - v.dieT - 3.2) * 7) * Math.cos((tt - v.dieT - 3.2) * 22); }
        S.pv.rotation.z = -(lean + fall); S.pv.position.y = j() * 0.004 * A;
        { const sq = v.tight ? 1 - 0.1 * cl((tt - 11) / 11, 0, 1) - (dead ? 0.06 : 0) : 1; S.sub.head.scale.set(sq, 1 + (1 - sq) * 0.3, sq); }
        P_.head.rotation.set((dead ? 0.55 * slump : 0.3 - 0.25 * A) + j() * 0.25 * A, Math.sin(tt * 15) * 0.6 * A, fs * 0.7 + j() * 0.2 * A);
        const off = v.fall && tt > v.dieT + 3.3, strobe = dead && tt < v.dieT + 2 ? (Math.floor(tt * 14) % 2) : 1, pulse = 0.5 + 0.5 * Math.sin(tt * (8 + 12 * A));
        S.stripM.color.setRGB(off ? 0 : (2.4 * pulse + 0.3) * strobe, off ? 0 : 0.2 * strobe, off ? 0 : 2.0 * strobe);
        CN.L2.intensity = off ? 0 : (10 + 8 * pulse) * strobe; CN.L1.intensity = 28; };
      S.cam = (tt) => { camera.position.set(1700 + 2.1 + Math.sin(tt * 0.3) * 0.05, 2.2, 2.7); camera.lookAt(1700, 0.8, 0); camera.fov = 56; }; }
    // 8. the rooftops: the boss comes out of the elevator, Thorne's gunship comes in, the ram, the fall, the jump
    if (want("roof")) { const S = shot("roof", 1900, { bg: 0x070b18, fog: 0.008 }), g = S.g, TAU2 = Math.PI * 2;
      const conc = MAT(0x3b4047, { roughness: 0.9 }), concD = MAT(0x23272c, { roughness: 0.9 }), steelM = MAT(0x6f7881, { metalness: 0.7, roughness: 0.4 });
      const kf = (arr, t) => { if (t <= arr[0][0]) return arr[0].slice(1); for (let i = 0; i < arr.length - 1; i++) { const a = arr[i], b = arr[i + 1]; if (t < b[0]) { const k = (t - a[0]) / (b[0] - a[0]), e = k * k * (3 - 2 * k); return a.slice(1).map((v, j) => v + (b[j + 1] - v) * e); } } return arr[arr.length - 1].slice(1); };
      const lerpA = (a, b, k) => a + (b - a) * k, cl = clamp;
      // the roof, its parapet, a few machines, an antenna with a red light
      bx(g, 44, 0.8, 44, 0, -0.4, 0, conc); for (const [w, d, x, z] of [[44, 0.6, 0, 22], [44, 0.6, 0, -22], [0.6, 44, 22, 0], [0.6, 13, -22, -15.5], [0.6, 23, -22, 10.5]]) bx(g, w, 1.0, d, x, 0.5, z, concD);
      for (const [x, z, w, d] of [[12, -6, 3, 2.4], [-13, 9, 4, 2.4], [14, 12, 2.4, 3], [-9, -14, 3.2, 2.2]]) { bx(g, w, 1.6, d, x, 0.8, z, concD); bx(g, w * 0.7, 0.15, d * 0.7, x, 1.7, z, steelM); }
      bx(g, 0.14, 11, 0.14, 17, 5.5, -16, steelM); S.red = bx(g, 0.3, 0.3, 0.3, 17, 11.1, -16, EM(0xff2a2a, 3));
      // the city: lit windows on four sides of every tower, a dark top
      const winTex = new THREE.CanvasTexture(cvs(64, 128, (x, w, h) => { x.fillStyle = "#04070b"; x.fillRect(0, 0, w, h); for (let r = 0; r < 16; r++) for (let c = 0; c < 6; c++) if (rr() < 0.38) { x.fillStyle = rr() < 0.8 ? "#ffd58a" : "#9fd4ff"; x.fillRect(4 + c * 10, 5 + r * 7.5, 6, 4); } })); winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping;
      for (let i = 0; i < 46; i++) { const a = rr() * TAU2, r = 30 + rr() * 60, w = 6 + rr() * 12, d = 6 + rr() * 12, top0 = -26 + rr() * 38, top = Math.cos(a) * r > 10 && Math.abs(Math.sin(a) * r - 12) < 18 ? Math.min(top0, -14) : top0, h = 120, tx = winTex.clone();   // keep the sky clear where the gunship comes in
 tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(w / 6)), 5);
        const sm = new THREE.MeshBasicMaterial({ map: tx, color: 0x9a9a9a }), tm = new THREE.MeshBasicMaterial({ color: 0x06080c }); const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sm, sm, tm, tm, sm, sm]); q.position.set(Math.cos(a) * r, top - h / 2, Math.sin(a) * r); g.add(q); }
      // the street, far below: where they land
      { const st = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshBasicMaterial({ color: 0x0b0d14 })); st.rotation.x = -Math.PI / 2; st.position.y = -96; g.add(st);
        for (let i = 0; i < 90; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.5), EM(rr() < 0.7 ? 0xffc27a : 0xff4a3a, 2.2)); l.position.set((rr() - 0.5) * 240, -95.8, (rr() - 0.5) * 240); g.add(l); } }
      { const pts = new Float32Array(900); for (let i = 0; i < 300; i++) { const a = rr() * TAU2, e = 0.25 + rr() * 1.2, R = 160; pts[i * 3] = Math.cos(a) * Math.cos(e) * R; pts[i * 3 + 1] = Math.sin(e) * R; pts[i * 3 + 2] = Math.sin(a) * Math.cos(e) * R; } const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(pts, 3)); const st = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.5, sizeAttenuation: false, fog: false })); g.add(st); }
      // the elevator housing the boss rides up in: it is what falls
      const elv = new THREE.Group(); elv.position.set(0, 0, -12); g.add(elv);
      bx(elv, 7, 0.2, 6, 0, 0.1, 0, concD); bx(elv, 7, 4.4, 0.3, 0, 2.2, -2.85, conc); bx(elv, 0.3, 4.4, 6, -3.35, 2.2, 0, conc); bx(elv, 0.3, 4.4, 6, 3.35, 2.2, 0, conc); bx(elv, 7.4, 0.3, 6.4, 0, 4.5, 0, concD);
      bx(elv, 2.3, 4.4, 0.3, -2.35, 2.2, 2.85, conc); bx(elv, 2.3, 4.4, 0.3, 2.35, 2.2, 2.85, conc); bx(elv, 2.4, 1.2, 0.3, 0, 3.8, 2.85, conc); bx(elv, 3.4, 3.4, 0.1, 0, 1.9, -2.65, EM(0xffe2a8, 1.4));
      const dL = bx(elv, 1.2, 3.2, 0.24, -0.6, 1.6, 2.9, steelM), dR = bx(elv, 1.2, 3.2, 0.24, 0.6, 1.6, 2.9, steelM); bx(elv, 0.6, 0.2, 0.1, 0, 3.55, 3.0, EM(0x35ff9a, 2));
      S.hole = bx(g, 7.2, 0.06, 6.2, 0, 0.03, -12, MAT(0x000000)); S.hole.visible = false;
      // the boss
      const B = makeBossModel([]); B.g.scale.setScalar(1.0); g.add(B.g); S.B = B; addCannon(B); S.pl = person(g, 0, 0.2, 4.0, 0, { suit: 0x16181d, hero: true }); S.pl.r.rotation.set(-Math.PI / 2, 0, 0);
      // Thorne, in the open door of her gunship
      const hl = new THREE.Group(); g.add(hl); S.hl = hl; const hm = MAT(0x2b3037, { metalness: 0.5, roughness: 0.5 }), hmL = MAT(0x434b54, { metalness: 0.5, roughness: 0.5 });
      // A twin-rotor transport, after a Chinook: a long rounded hull with an open side door and an upswept rear ramp, a sloped cockpit, sponsons, two pylons carrying
      // three-bladed rotors that overlap, engine pods, and wheeled landing gear. Nose is +z, the open door is on +x, where she stands.
      { const olive = MAT(0x77714f, { metalness: 0.3, roughness: 0.55, bumpMap: polyTex, bumpScale: 0.4 }), oliveD = MAT(0x4d4a34, { metalness: 0.3, roughness: 0.65 }), blk = MAT(0x14171a, { metalness: 0.45, roughness: 0.55 }), tyre = MAT(0x0c0d0e, { roughness: 0.95 });
        const glassM = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x16384a, emissiveIntensity: 0.6, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.55 });
        const hull = [[3.95, -0.5], [4.12, -0.15], [3.85, 0.32], [3.2, 0.62], [2.2, 0.7], [-3.4, 0.7], [-4.5, 0.55], [-4.55, -0.05], [-3.6, -0.55], [-2.4, -0.64], [3.3, -0.64]];
        const front = [[1.3, -0.64], [3.3, -0.64], [3.95, -0.5], [4.12, -0.15], [3.85, 0.32], [3.2, 0.62], [2.2, 0.7], [1.3, 0.7]], aft = [[-1.5, 0.7], [-3.4, 0.7], [-4.5, 0.55], [-4.55, -0.05], [-3.6, -0.55], [-2.4, -0.64], [-1.5, -0.64]];
        const roofArc = (() => { const sh = new THREE.Shape(); sh.absarc(0, 0, 1, 0, Math.PI, false); sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: 6.4, bevelEnabled: false, curveSegments: 20 }); g.scale(0.86, 0.3, 1); g.translate(0, 0.45, -3.6); return g; })();
        meshOf([sideG(hull, 0.09, -0.81, 0.18, 0.02), sideG(front, 0.09, 0.81, 0.18, 0.02), sideG(aft, 0.09, 0.81, 0.18, 0.02), sideG([[-1.5, 0.7], [1.3, 0.7], [1.3, 0.63], [-1.5, 0.63]], 0.09, 0.81, 0.02, 0.01), roofArc,
          sideG([[2.6, -0.62], [3.75, -0.62], [4.08, -0.45], [4.18, -0.05], [3.85, 0.4], [3.1, 0.7], [2.6, 0.7]], 1.55, 0, 0.3, 0.06),   // cockpit
          sideG([[3.3, -0.35], [2.0, -0.5], [-3.0, -0.5], [-3.2, -0.72], [-2.4, -0.82], [2.6, -0.8], [3.3, -0.65]], 0.36, -0.75, 0.2, 0.06), sideG([[3.3, -0.35], [2.0, -0.5], [-3.0, -0.5], [-3.2, -0.72], [-2.4, -0.82], [2.6, -0.8], [3.3, -0.65]], 0.36, 0.75, 0.2, 0.06),   // sponsons
          sideG([[-2.7, 0.6], [-4.35, 0.6], [-4.35, 1.1], [-3.95, 1.78], [-3.2, 1.78], [-2.95, 1.15]], 0.62, 0, 0.12, 0.04), sideG([[3.0, 0.64], [2.2, 0.64], [2.3, 0.9], [2.8, 0.9]], 0.5, 0, 0.08, 0.03),   // the two pylons
          latheG([[0, -2.3], [0.2, -2.3], [0.23, -2.55], [0.23, -3.5], [0.15, -3.62], [0, -3.62]], -0.5, 1.0, 0, 20), latheG([[0, -2.3], [0.2, -2.3], [0.23, -2.55], [0.23, -3.5], [0.15, -3.62], [0, -3.62]], 0.5, 1.0, 0, 20)], olive, hl);   // engine pods
        meshOf([rboxG(1.66, 0.06, 7.9, 0.01, 0, -0.6, -0.65), rboxG(0.1, 0.08, 3.4, 0.02, -0.66, -0.4, -0.7), rboxG(0.06, 1.2, 0.1, 0.01, -0.77, 0.03, 0.8), rboxG(0.06, 1.2, 0.1, 0.01, -0.77, 0.03, -0.4), rboxG(0.06, 1.2, 0.1, 0.01, -0.77, 0.03, -1.6), rboxG(0.06, 1.2, 0.1, 0.01, -0.77, 0.03, -2.8),
          rboxG(1.6, 0.06, 0.12, 0.01, 0, 0.6, 1.2), rboxG(1.6, 0.06, 0.12, 0.01, 0, 0.6, -2.0), rboxG(0.05, 0.9, 0.12, 0.01, 0.82, 0.08, 1.33), rboxG(0.05, 0.9, 0.12, 0.01, 0.82, 0.08, -1.5)], oliveD, hl);   // floor, bench, ribs, door frame
        meshOf([1.2, 0.2, -0.8, -1.8, -2.8].map(z => { const g = new THREE.CircleGeometry(0.1, 16); g.rotateY(-Math.PI / 2); g.translate(-0.865, 0.15, z); return g; }), glassM, hl);   // round windows down the left side
        { const gl = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 0.05), glassM); gl.position.set(0, 0.17, 4.1); gl.rotation.x = -0.64; hl.add(gl); [-1, 1].forEach(sd => { const sw = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.4, 0.62), glassM); sw.position.set(sd * 0.845, 0.2, 3.45); hl.add(sw); }); }
        meshOf([tubeG([[0.55, 0.34, 3.7], [0.9, 0.5, 4.3], [0.95, 0.52, 4.7]], 0.025), latheXG([[0.025, -0.45], [0.025, 0.45]], 0, -0.81, 3.15), latheXG([[0.03, -1.03], [0.03, 1.03]], 0, -0.78, -2.7)], blk, hl);
        meshOf([[-1, 1].map(sd => tubeG([[sd * 0.1, -0.64, 3.15], [sd * 0.1, -0.9, 3.15]], 0.02)), [-1, 1].map(sd => tubeG([[sd * 0.78, -0.88, -2.7], [sd * 0.95, -1.0, -2.7]], 0.03)), [-1, 1].map(sd => tubeG([[sd * 0.75, -0.92, -2.2], [sd * 0.95, -1.0, -2.7]], 0.022))].flat(), blk, hl);   // gear struts
        [[-0.42, 3.15, 0.17], [0.42, 3.15, 0.17], [-1.03, -2.7, 0.22], [1.03, -2.7, 0.22]].forEach(([x, z, r]) => { const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.14, 20), tyre); w.rotation.z = Math.PI / 2; w.position.set(x, r - 0.98 - (Math.abs(x) > 0.5 ? 0.02 : 0), z); hl.add(w);
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.15, 14), steelM); hub.rotation.z = Math.PI / 2; hub.position.copy(w.position); hl.add(hub); });
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 3.4), EM(0xffd9a0, 0.9)); strip.position.set(0, 0.5, -0.6); hl.add(strip);
        // rotors: three tapered blades on a hub, one on each pylon, spinning opposite ways
        const rotor = (x, y, z, hubH) => { const g = new THREE.Group(); g.position.set(x, y, z); hl.add(g);
          const bl = []; for (let k = 0; k < 3; k++) { const sh = new THREE.Shape(); sh.moveTo(0.2, -0.1); sh.lineTo(5.0, -0.075); sh.lineTo(5.0, 0.075); sh.lineTo(0.2, 0.1); sh.closePath(); const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false }); bg.rotateX(Math.PI / 2); bg.rotateZ(0.025); bg.rotateY(k * Math.PI * 2 / 3); bl.push(bg); bl.push(rboxG(0.5, 0.07, 0.2, 0.02, 0.35, 0.02, 0).rotateY(k * Math.PI * 2 / 3)); }
          meshOf(bl, blk, g); const tip = []; for (let k = 0; k < 3; k++) { const tg = new THREE.BoxGeometry(0.34, 0.026, 0.16); tg.translate(4.82, 0.0, 0); tg.rotateY(k * Math.PI * 2 / 3); tip.push(tg); } meshOf(tip, MAT(0xd0782a, { roughness: 0.6 }), g);
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, hubH, 16), steelM); hub.position.y = -hubH / 2 + 0.02; g.add(hub); return g; };
        S.mr = rotor(0, 1.0, 2.7, 0.14); S.tr = rotor(0, 1.84, -3.7, 0.1); }
      bx(hl, 0.7, 0.5, 1.6, 0, -0.95, 1.0, hm); S.cn = new THREE.Group(); S.cn.position.set(0, -0.95, 1.8); hl.add(S.cn); { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.8, 14), MAT(0x101215, { metalness: 0.8, roughness: 0.35 })); br.rotation.x = Math.PI / 2; br.position.z = 1.4; S.cn.add(br); for (let i = 0; i < 4; i++) bx(S.cn, 0.34, 0.34, 0.08, 0, 0, 0.5 + i * 0.7, steelM); }
      S.mz = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3, 1), toneMapped: false })); S.mz.position.z = 2.9; S.mz.visible = false; S.cn.add(S.mz); S.mzL = new THREE.PointLight(0xffb060, 0, 40, 1.6); S.mzL.position.z = 3.2; S.cn.add(S.mzL);
      S.sp = new THREE.SpotLight(0xdfeaff, 0, 70, 0.2, 0.5, 1.2); S.sp.position.set(0, -0.9, 2.6); hl.add(S.sp); S.spT = new THREE.Object3D(); g.add(S.spT); S.sp.target = S.spT;
      const th = person(hl, 0.35, -0.55, 0.0, Math.PI / 2, { cap: true }); S.th = th; th.aL.rotation.set(-2.7, 0, 0.1); th.aR.rotation.set(-0.5, 0, -0.1); th.parts.elL.rotation.x = -0.2;
      hl.scale.setScalar(1.8); th.r.scale.setScalar(0.94 / 1.8);   // a gunship you can stand up in: 2.3 m of cabin, so she has headroom
      { const N = 128, px = new Uint8Array(N * N * 4);   // the glow is worked out in numbers, not drawn on a canvas: some browsers speckle canvas pixels with colour
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const d = Math.min(1, Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2)), al = d < 0.25 ? 1 - 2 * d : 0.5 * (1 - d) / 0.75; px.set([255, 255, 255, Math.round(255 * al)], (y * N + x) * 4); }
        const gt = new THREE.DataTexture(px, N, N); gt.magFilter = gt.minFilter = THREE.LinearFilter; gt.needsUpdate = true;
        S.bea = [[0xff2a2a, 0, 1.95, -3.7], [0xffffff, 0, -1.1, 0.2], [0xffe9c0, 0, -0.5, 4.2]].map(([c, x, y, z]) => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); q.position.set(x, y, z); hl.add(q); return q; });
        S.sbeam = new THREE.Mesh((() => { const cg = new THREE.ConeGeometry(1, 1, 24, 1, true); cg.translate(0, -0.5, 0); cg.rotateX(-Math.PI / 2); return cg; })(), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.93, 0.78), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false })); S.sbeam.visible = false; g.add(S.sbeam); }
      // fire, hits, the blast
      S.shots = []; S.fx = []; const ball = (c, k) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.visible = false; g.add(m); return m; };
      S.pool = Array.from({ length: 14 }, () => ball(0xffc070, 3)); S.imp = Array.from({ length: 10 }, () => ball(0xff9040, 2.5)); S.pi = 0; S.ii = 0;
      S.fire = ball(0xff7a20, 3); S.fire.material.fog = false; S.fireL = new THREE.PointLight(0xff8a30, 0, 90, 1.5); S.fireL.position.set(0, -2, -12); g.add(S.fireL);
      S.smoke = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1a1816, transparent: true, opacity: 0.8, depthWrite: false })); m.visible = false; g.add(m); return m; });
      S.deb = Array.from({ length: 26 }, () => { const m = bx(g, 0.3 + rr() * 0.5, 0.3 + rr() * 0.4, 0.3 + rr() * 0.5, 0, -50, -12, concD); m.userData.v = new THREE.Vector3((rr() - 0.5) * 16, 8 + rr() * 16, (rr() - 0.5) * 16); return m; });
      { const hm2 = MAT(0x2b3037, { metalness: 0.5, roughness: 0.5 }); for (const [w, h, d] of [[3.6, 0.06, 0.3], [3.4, 0.06, 0.3], [0.1, 0.1, 3.2], [0.1, 0.1, 2.8], [0.45, 0.5, 3.4], [1.5, 1.0, 1.4], [1.2, 0.9, 1.2], [0.1, 1.0, 0.8]]) { const m = bx(g, w, h, d, 0, -60, -12, hm2); m.scale.setScalar(1.7); m.userData.v = new THREE.Vector3((rr() - 0.5) * 22, 10 + rr() * 14, (rr() - 0.5) * 22); S.deb.push(m); } }
      S.sun = new THREE.DirectionalLight(0x8fb0ff, 0.7); S.sun.position.set(-10, 16, 8); S.sun.target.position.set(0, 0, 3); S.sun.userData.shadowR = 24; g.add(S.sun, S.sun.target);
      S.l1 = { c: 0x7da0ff, p: [-8, 14, 8], dist: 70 }; S.l2 = { c: 0xffd0a0, p: [0, 3, -9], dist: 24 };
      const gv = new THREE.Vector3(), yAx = new THREE.Vector3(0, 1, 0), tw2 = new THREE.Vector3(); S.Tw = new THREE.Vector3(); S.shake = 0; S.bpos = new THREE.Vector3(); S.hpos = new THREE.Vector3(); S.cpos = new THREE.Vector3(); S.D = new THREE.Vector3(-1.3, 0, 3.2);
      // The cut, in seconds. 0-14 the pin and the arm. 14-27 the sound on the wind, the gunship crossing the city. 27 the first shot. 28.6-35 the chase. 35.2 the ram.
      // 35.2-39.1 the fall. 39.1 the blast. Then she walks over, and you stand.
      const TM = { turn0: 14.0, turn1: 15.3, fire: 27.0, run: 28.6, jump: 32.9, ram: 35.2, boom: 39.1, walk0: 41.0, walk1: 46.0, stand0: 44.6, stand1: 46.0 };
      const NK = [[0, -0.38, 1.7], [27.0, -0.38, 1.7], [27.5, -0.9, 0.9], [28.6, -3.0, -0.5], [31.4, -9, -15], [33.4, -17, -9], [34.6, -21.6, -5.2], [35.2, -21.8, -5.2]];   // him: [time, x, z]
      const HK = [[0, 300, 30, 22], [13.8, 260, 28, 22], [20.0, 70, 13, 10], [23.6, 36, 10.5, 8.5], [26.4, 28, 9, 7.5], [27.8, 28, 9, 7.5], [28.8, 24, 8.4, 5], [31.4, 2, 5.6, -10], [33.4, -8, 3.7, -7.2], [34.6, -18, 2.6, -5.8], [35.2, -20.6, 2.2, -5.2]];   // the gunship: [time, x, y, z]
      const EXP = new THREE.Vector3(-27, -96, -5), GC = new THREE.Vector3(-14, -95.3, 12), cv = new THREE.Vector3(), wv = new THREE.Vector3(), tv = new THREE.Vector3();
      const kfl = (arr, t) => { if (t <= arr[0][0]) return arr[0].slice(1); for (let i = 0; i < arr.length - 1; i++) { const a = arr[i], b = arr[i + 1]; if (t < b[0]) { const k = (t - a[0]) / (b[0] - a[0]); return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k); } } return arr[arr.length - 1].slice(1); };
      const kfs = (arr, t) => { const o = [-0.3, -0.15, 0, 0.15, 0.3].map(d => kfl(arr, t + d)); return o[0].map((_, j) => o.reduce((s, a) => s + a[j], 0) / o.length); };   // straight legs, softened corners
      const smo = (a, b, t) => { const k = cl((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
      hl.rotation.order = "YXZ";
      // The blast, as particles: a fireball that rolls up and cools from white to red, flames that keep burning on the wreck, smoke that climbs and spreads, sparks that bounce.
      { const tex = fn => canvasTex(cvs(128, 128, fn));
        const fireT = tex((x, w, h) => { const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.3, "rgba(255,255,255,.75)"); gr.addColorStop(0.7, "rgba(255,255,255,.22)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, w, h); for (let i = 0; i < 14; i++) { const a = rr() * 6.28, r = rr() * 28; x.fillStyle = `rgba(255,255,255,${0.1 + rr() * 0.18})`; x.beginPath(); x.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 8 + rr() * 14, 0, 6.28); x.fill(); } });
        const smokeT = tex((x, w, h) => { for (let i = 0; i < 26; i++) { const a = rr() * 6.28, r = rr() * 30, cx = 64 + Math.cos(a) * r, cy = 64 + Math.sin(a) * r, g2 = x.createRadialGradient(cx, cy, 0, cx, cy, 20 + rr() * 14); g2.addColorStop(0, "rgba(255,255,255,.3)"); g2.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g2; x.fillRect(0, 0, w, h); } const e = x.createRadialGradient(64, 64, 20, 64, 64, 64); e.addColorStop(0, "rgba(0,0,0,0)"); e.addColorStop(1, "rgba(0,0,0,1)"); x.globalCompositeOperation = "destination-out"; x.fillStyle = e; x.fillRect(0, 0, w, h); });
        const mkS = (map, add) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xffffff, transparent: true, depthWrite: false, fog: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: 0 })); m.visible = false; g.add(m); return m; };
        S.pf = [];
        for (let i = 0; i < 70; i++) { const a = rr() * 6.283, e = Math.acos(1 - rr() * 0.9), sp = 3 + rr() * 9; S.pf.push({ m: mkS(fireT, true), kind: "fb", d: rr() * 0.25, life: 0.9 + rr() * 1.0, v: new THREE.Vector3(Math.sin(e) * Math.cos(a) * sp, Math.cos(e) * sp * 1.1 + 2, Math.sin(e) * Math.sin(a) * sp), s0: 1.5 + rr() * 2, s1: 5 + rr() * 5, p0: new THREE.Vector3((rr() - 0.5) * 2, rr() * 1.5, (rr() - 0.5) * 2), ph: rr() * 6.28 }); }
        for (let i = 0; i < 55; i++) S.pf.push({ m: mkS(fireT, true), kind: "fl", d: 0.4 + rr() * 0.8, life: 0.9 + rr() * 0.7, v: new THREE.Vector3((rr() - 0.5) * 1.6, 3 + rr() * 4, (rr() - 0.5) * 1.6), s0: 2.2 + rr() * 1.8, s1: 0.6, p0: new THREE.Vector3((rr() - 0.5) * 5, 0.2, (rr() - 0.5) * 5), ph: rr() * 6.28 });
        for (let i = 0; i < 50; i++) S.pf.push({ m: mkS(smokeT, false), kind: "sm", d: 0.3 + i * 0.12, life: 5 + rr() * 3, v: new THREE.Vector3((rr() - 0.5) * 2, 3 + rr() * 3, (rr() - 0.5) * 2), s0: 2 + rr() * 2, s1: 9 + rr() * 7, p0: new THREE.Vector3((rr() - 0.5) * 4, 1, (rr() - 0.5) * 4), ph: rr() * 6.28 });
        S.core = mkS(fireT, true);
        const N = 110, pg2 = new THREE.BufferGeometry(); pg2.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3)); pg2.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
        S.sk = { n: N, v: Array.from({ length: N }, () => new THREE.Vector3()), p: Array.from({ length: N }, () => new THREE.Vector3()), life: Array.from({ length: N }, () => 1.2 + rr() * 2.2), on: false };
        S.sparks = new THREE.Points(pg2, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false })); S.sparks.frustumCulled = false; S.sparks.visible = false; g.add(S.sparks);
        S.wreck = bx(g, 2.6, 0.9, 3.2, -27, -95.55, -5, MAT(0x0c0b0a, { roughness: 1 })); S.wreck.visible = false; S.wreck.rotation.set(0.05, 0.4, 0.08);
        S.scorch = new THREE.Mesh(new THREE.CircleGeometry(10, 32), new THREE.MeshBasicMaterial({ map: fireT, color: new THREE.Color(1, 0.45, 0.1), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); S.scorch.rotation.x = -Math.PI / 2; S.scorch.position.set(-27, -95.95, -5); S.scorch.visible = false; g.add(S.scorch); }
      const fc1 = new THREE.Color(1, 0.95, 0.8), fc2 = new THREE.Color(1, 0.55, 0.12), fc3 = new THREE.Color(0.5, 0.07, 0.02), fcol = (a, o) => { const k = cl(a, 0, 1); if (k < 0.4) o.copy(fc1).lerp(fc2, k / 0.4); else o.copy(fc2).lerp(fc3, (k - 0.4) / 0.6); return o; };
      const fxBoom = (ex, dt) => {
        const on = ex > 0; S.wreck.visible = on; S.scorch.visible = on; S.sparks.visible = on; S.core.visible = on && ex < 0.6;
        if (!on) { S.pf.forEach(q => (q.m.visible = false)); S.sk.on = false; return; }
        S.core.position.set(EXP.x, EXP.y + 2, EXP.z); S.core.scale.setScalar(8 + 22 * ex); S.core.material.opacity = Math.max(0, 1 - ex / 0.6); S.core.material.color.set(0xfff2d0);
        S.scorch.material.opacity = 0.55 * cl(1 - ex / 9, 0, 1) * (0.75 + 0.25 * Math.sin(ex * 9));
        const col = new THREE.Color();
        S.pf.forEach(q => { const m = q.m; let age = ex - q.d; if (age < 0) { m.visible = false; return; } if (q.kind === "fl") { if (ex > 9.5) { m.visible = false; return; } age = age % q.life; } const a = age / q.life; if (a >= 1) { m.visible = false; return; }
          m.visible = true; let size, op;
          if (q.kind === "fb") { const k = (1 - Math.exp(-age * 1.6)) / 1.6; m.position.set(EXP.x + q.p0.x + q.v.x * k, EXP.y + q.p0.y + q.v.y * k, EXP.z + q.p0.z + q.v.z * k); size = q.s0 + (q.s1 - q.s0) * Math.sqrt(a); op = Math.pow(1 - a, 1.4) * 0.95; fcol(a, col); }
          else if (q.kind === "fl") { m.position.set(EXP.x + q.p0.x + q.v.x * age + Math.sin(age * 6 + q.ph) * 0.3, EXP.y + q.p0.y + q.v.y * age, EXP.z + q.p0.z + q.v.z * age + Math.cos(age * 5 + q.ph) * 0.3); size = q.s0 + (q.s1 - q.s0) * a; op = Math.sin(Math.PI * a) * 0.85 * (1 - cl((ex - 7) / 2.5, 0, 1)); fcol(a * 0.8, col); }
          else { m.position.set(EXP.x + q.p0.x + q.v.x * age * 0.8 + Math.sin(age * 0.7 + q.ph) * 1.2, EXP.y + q.p0.y + q.v.y * age * 0.9, EXP.z + q.p0.z + q.v.z * age * 0.8 + Math.cos(age * 0.6 + q.ph) * 1.2); size = q.s0 + (q.s1 - q.s0) * Math.sqrt(a); op = Math.pow(Math.sin(Math.PI * a), 0.7) * 0.6; col.setRGB(0.045 + 0.07 * a, 0.042 + 0.065 * a, 0.04 + 0.065 * a); if (age < 1.2) col.lerp(fc3, 1 - age / 1.2); }
          m.scale.setScalar(size); m.material.opacity = op; m.material.color.copy(col); });
        // sparks: thrown out at the blast, falling, bouncing on the street
        const K = S.sk, pos = S.sparks.geometry.attributes.position, cl_ = S.sparks.geometry.attributes.color;
        if (!K.on) { K.on = true; K.t0 = ex; for (let i = 0; i < K.n; i++) { const a = rr() * 6.283, e = rr() * 1.2, sp = 6 + rr() * 18; K.v[i].set(Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 4, Math.sin(a) * Math.cos(e) * sp); K.p[i].set(EXP.x, EXP.y + 0.6, EXP.z); } }
        for (let i = 0; i < K.n; i++) { const age = ex - K.t0, v = K.v[i], p = K.p[i]; v.y -= 14 * dt; p.addScaledVector(v, dt); if (p.y < EXP.y + 0.05) { p.y = EXP.y + 0.05; v.y *= -0.38; v.x *= 0.72; v.z *= 0.72; }
          const a = age / K.life[i]; fcol(a * 0.7, col); const f = a >= 1 ? 0 : (1 - a) * (0.6 + 0.4 * rr()); pos.setXYZ(i, p.x, p.y, p.z); cl_.setXYZ(i, col.r * f * 3, col.g * f * 3, col.b * f * 3); }
        pos.needsUpdate = true; cl_.needsUpdate = true;
      };
      S.tick = (tt, u, real) => { const t = tt, dt = real || 0.016;
        S.red.material.color.setScalar(1.0 + 2.2 * (Math.sin(tt * 4) > 0.5 ? 1 : 0)); S.red.material.color.r = 3;
        // General Null: over you, turned to the sound, hit, then running for the edge
        const [bx_, bz_] = kfs(NK, t), prev = kfs(NK, t - 0.05), sp = Math.hypot(bx_ - prev[0], bz_ - prev[1]) / 0.05, fall = t >= TM.ram ? (t - TM.ram) / 1.45 : -1, run = Math.min(1, sp / 4.5), ph = t * (4 + 5 * run);
        const hit = smo(TM.fire, TM.fire + 0.25, t), stag = hit * (1 - smo(TM.fire + 0.5, TM.run, t)), turn = smo(TM.turn0, TM.turn1, t);
        if (sp > 0.5) S.yaw = Math.atan2(bx_ - prev[0], bz_ - prev[1]); else if (t < TM.run) S.yaw = 0;
        const fl = Math.min(Math.max(fall, 0), 2.69); B.g.position.set(bx_ - 1.9 * fl, fall >= 0 ? -fl * fl * 13.3 : 0, bz_); B.g.rotation.y = S.yaw || 0;
        B.g.rotation.x = fall >= 0 ? Math.min(1.3, fl * 1.6) : -0.35 * stag; B.g.rotation.z = fall >= 0 ? fl * 0.9 : 0.25 * stag;
        // on one knee at your feet, leaning right over you, the cannon against your temple, until the gunship hits him
        const kz = 1 - smo(TM.fire, TM.fire + 0.5, t), mk = (a, b) => a + (b - a) * kz, s = Math.sin(ph), c = Math.cos(ph), glow = Math.max(0.15 * kz, smo(11.4, 14.5, t)) * (1 - hit);
        B.LL.hp.rotation.x = mk(s * 0.9 * run, -1.45); B.RL.hp.rotation.x = mk(-s * 0.9 * run, 0.1); B.LL.kn.rotation.x = mk(Math.max(0, c) * 1.1 * run, 1.5); B.RL.kn.rotation.x = mk(Math.max(0, -c) * 1.1 * run, 1.55);
        if (!S.armOff) { B.R.sh.rotation.set(mk(s * 0.8 * run, -1.78), 0, mk(-0.05, 0)); B.R.el.rotation.x = mk(-0.15 - 0.7 * run, -0.1); } B.L.sh.rotation.set(mk(-s * 0.8 * run, -0.9), 0, mk(0.05, 0.1)); B.L.el.rotation.x = mk(-0.15 - 0.7 * run, -0.2);
        B.hips.position.y = mk(1.0 + Math.abs(s) * 0.05 * run, 0.62); B.ts.rotation.x = mk(0.25 * run, 0.9); B.head.rotation.x = mk(0, 0.5 - 0.65 * smo(15.5, 17.0, t)); B.head.rotation.y = mk(0, 1.3 * smo(15.5, 17.0, t)); B.cannon.len = mk(1, 0.4);
        cannonSet(B, S.armOff ? 1 : kz, S.armOff ? 0.12 : glow); B.eyeL.intensity = 0.6 + 1.0 * glow;
        S.bpos.set(B.g.position.x, 1.5 - 0.6 * kz + B.g.position.y, B.g.position.z); B.g.updateMatrixWorld(true); B.cannon.g.localToWorld(cv.set(0, -0.9, 0)); g.worldToLocal(cv); S.cpos.copy(cv);
        // you, on your back, until she is standing over you
        { const P_ = S.pl.parts, prep = smo(43.8, 44.6, t), sit = smo(44.6, 45.6, t), pull = smo(45.6, 46.2, t), rise = smo(46.2, 47.0, t), turn = smo(46.6, 47.4, t);
          const phi = sit < 1 ? -Math.PI / 2 + (Math.PI / 2 - 0.1) * sit : -0.1 * (1 - rise), yaw = Math.PI + (5.09 - Math.PI) * turn;
          const tx = ((-Math.PI / 2 - phi) * (1 - pull) + (-1.4) * pull) * (1 - rise), kn = 1.6 * pull * (1 - rise), hy = 0.2 + 0.3 * pull + 0.393 * rise, hz = lerpA(3.19, 2.69, rise);
          gv.set(0, 0.893 * Math.cos(phi), 0.893 * Math.sin(phi)).applyAxisAngle(yAx, yaw);   // the hips stay put while the body folds up around them
          S.pl.r.rotation.set(phi, yaw, 0); S.pl.r.position.set(-gv.x, hy - gv.y, hz - gv.z);
          P_.thL.rotation.x = P_.thR.rotation.x = tx; P_.knL.rotation.x = P_.knR.rotation.x = kn;
          const swing = Math.sin(Math.PI * cl((t - 44.6) / 1.4, 0, 1));   // arms drive forward for the sit-up, then come down to balance
          S.pl.aL.rotation.set(-1.3 * swing + 0.35 * prep * (1 - sit), 0, 0.5 * (1 - sit) * (1 - prep * 0.4) + 0.1 * rise); S.pl.aR.rotation.set(-1.3 * swing + 0.35 * prep * (1 - sit), 0, -0.5 * (1 - sit) * (1 - prep * 0.4) - 0.1 * rise);
          P_.head.rotation.x = -0.35 * prep * (1 - sit) + 0.25 * Math.sin(Math.PI * sit) * (1 - rise); P_.hips.rotation.x = 0; }
        // the gunship: a light on the horizon, then a shape, then a roar; it comes in high and only drops when the chase starts
        const [hx, hy, hz] = kfs(HK, t), [px_, , pz_] = kfs(HK, t - 0.1), hs = Math.hypot(hx - px_, hz - pz_) / 0.1; S.hpos.set(hx, hy, hz); const tgt = S.bpos;
        const hf = t >= TM.ram ? (t - TM.ram) / 1.45 : -1, hyaw = hf >= 0 ? -Math.PI / 2 : Math.atan2(tgt.x - hx, tgt.z - hz);
        const hfl = Math.min(hf, 2.69); hl.visible = t < TM.boom; hl.position.set(hf >= 0 ? B.g.position.x + 0.4 : hx + Math.sin(tt * 0.9) * 0.12, hf >= 0 ? B.g.position.y + 3.0 : hy + Math.sin(tt * 1.7) * 0.07, hf >= 0 ? B.g.position.z : hz + Math.sin(tt * 0.7) * 0.1);
        hl.rotation.set(hf >= 0 ? hfl * 0.7 : cl(hs * 0.011, 0, 0.28) - (t > 23.6 && t < 26.4 ? 0.12 : 0), hyaw, hf >= 0 ? hfl * 1.3 : 0.05 * Math.sin(tt * 1.1)); S.mr.rotation.y += dt * 30; S.tr.rotation.y -= dt * 27;
        const firing = t > TM.fire && t < TM.ram - 0.2; S.cn.rotation.x = cl(Math.atan2(hy - 1.2, Math.max(8, Math.hypot(hx - S.bpos.x, hz - S.bpos.z))), 0, 0.9); hl.updateMatrixWorld(true);
        if (hf >= 0) S.hpos.copy(hl.position);
        // the searchlight finds him, with a shaft you can see
        { const lit = smo(20.5, 21.5, t) * (1 - smo(TM.boom - 0.2, TM.boom, t)); S.sp.intensity = 180 * lit; S.spT.position.copy(S.bpos); S.sp.target.updateMatrixWorld(); S.sbeam.visible = lit > 0.01;
          if (S.sbeam.visible) { S.sp.getWorldPosition(wv); g.worldToLocal(wv); S.sbeam.position.copy(wv); tv.copy(S.bpos).add(g.position); S.sbeam.lookAt(tv); S.sbeam.scale.set(0.9, 0.9, wv.distanceTo(S.bpos)); const near = camera.position.distanceTo(tv.set(S.X + wv.x, wv.y, wv.z)); S.sbeam.material.opacity = 0.045 * lit * cl((near - 5) / 6, 0, 1); } }
        { const bd = Math.hypot(camera.position.x - S.X - S.hpos.x, camera.position.y - S.hpos.y, camera.position.z - S.hpos.z);   // strobes, big enough to read from across the city
          S.bea.forEach((b, i) => { const on = i === 0 ? Math.sin(tt * 6.3) > 0.55 : i === 1 ? Math.sin(tt * 4.1 + 1) > 0.8 : true; b.visible = on && (hf < 1.6); b.scale.setScalar(cl(bd * 0.0065, 0.2, 1.5) * (i === 2 ? 0.3 : 1)); }); }
        // the cannon: bursts, the first one on target
        if (firing && (S.nextFire == null || t >= S.nextFire)) { S.nextFire = t + 0.2; S.mz.visible = true; S.mzT = 0.06; S.mzL.intensity = 30; audio.play("shot", { bypass: true, rate: 0.42, vol: 0.9 }); audio.play("shot", { bypass: true, rate: 0.3, vol: 0.5 });
          const from = new THREE.Vector3(); S.mz.getWorldPosition(from); g.worldToLocal(from); const first = t < TM.fire + 0.6, miss = first ? 0.15 : 1.4, to = new THREE.Vector3(S.bpos.x + (rr() - 0.5) * miss - (first ? 0 : 1.6), first ? 1.5 : 0.1, S.bpos.z + (rr() - 0.5) * miss + (first ? 0 : -1.0)); const sh = S.pool[S.pi++ % S.pool.length]; S.shots.push({ m: sh, from, to, t0: t, dur: cl(from.distanceTo(to) / 120, 0.12, 0.5) }); }
        if (S.mzT > 0) { S.mzT -= dt; if (S.mzT <= 0) { S.mz.visible = false; S.mzL.intensity = 0; } }
        for (let i = S.shots.length - 1; i >= 0; i--) { const sh = S.shots[i], k = (t - sh.t0) / sh.dur; sh.m.visible = k >= 0 && k < 1; if (sh.m.visible) { sh.m.position.lerpVectors(sh.from, sh.to, k); sh.m.scale.setScalar(0.12); } if (k >= 1) { sh.m.visible = false; S.shots.splice(i, 1); const im = S.imp[S.ii++ % S.imp.length]; im.position.copy(sh.to); S.fx.push({ m: im, t0: t }); audio.play("targetBoom", { bypass: true, rate: 1.4, vol: 0.5 }); S.shake = Math.max(S.shake, t < TM.fire + 0.8 ? 0.7 : 0.25); } }
        for (let i = S.fx.length - 1; i >= 0; i--) { const f = S.fx[i], k = (t - f.t0) / 0.35; f.m.visible = k < 1; f.m.scale.setScalar(0.12 + 0.4 * k); f.m.material.opacity = 0.8 * (1 - k); if (k >= 1) S.fx.splice(i, 1); }
        if (t > TM.ram && !S.rammed) { S.rammed = true; S.shake = 1.6; audio.play("impact", { bypass: true, vol: 1 }); audio.play("targetBoom", { bypass: true, rate: 0.7, vol: 1 }); }
        // down they go, a long way, and the street
        const ex = t - TM.boom; S.fire.visible = false; fxBoom(ex, dt);
        S.fireL.intensity = ex > 0 ? 420 * Math.exp(-ex * 0.9) + 90 * cl(1 - ex / 10, 0, 1) * (0.8 + 0.2 * Math.sin(ex * 37) + 0.1 * Math.sin(ex * 13)) : 0; S.fireL.position.set(EXP.x, EXP.y + 5, EXP.z);
        S.smoke.forEach(m => { m.visible = false; });
        S.deb.forEach((m, i) => { if (ex > 0) { const e2 = ex; m.position.set(EXP.x + m.userData.v.x * e2 * 0.6, Math.max(EXP.y + 0.15, EXP.y + 1 + m.userData.v.y * e2 - 9 * e2 * e2), EXP.z + m.userData.v.z * e2 * 0.6); m.rotation.set(Math.min(e2, 1.6) * 3 + i, Math.min(e2, 1.6) * 2, 0); m.visible = true; } else m.visible = false; });
        if (ex > 0 && !S.armOff) { S.armOff = true; B.g.updateMatrixWorld(true); g.attach(B.R.sh); S.arm0 = B.R.sh.position.clone();
          const dv = new THREE.Vector3(EXP.x - GC.x, 0, EXP.z - GC.z).normalize(), rv = new THREE.Vector3(-dv.z, 0, dv.x); S.armA = new THREE.Vector3(GC.x, EXP.y + 0.14, GC.z).addScaledVector(dv, 2.7).addScaledVector(rv, -0.7); S.armYaw = Math.atan2(-rv.x, -rv.z); }
        if (S.armOff) { const k = cl(ex / 1.2, 0, 1), e = 1 - (1 - k) * (1 - k), sh_ = B.R.sh, a0 = S.arm0, a1 = S.armA; sh_.position.set(lerpA(a0.x, a1.x, e), lerpA(a0.y, a1.y, e) + 9 * Math.sin(Math.PI * k) * (1 - 0.3 * k), lerpA(a0.z, a1.z, e)); const sp_ = 1 - k;
          sh_.rotation.set(Math.PI / 2 + sp_ * 9, S.armYaw + sp_ * 5, sp_ * 7); B.R.el.rotation.x = -0.35 * k; if (k >= 1 && !S.armHit) { S.armHit = true; S.shake = Math.max(S.shake, 0.9); audio.play("clang", { bypass: true, vol: 1 }); } }
        if (ex > 0 && !S.blew) { S.blew = true; S.shake = 2; flash("#ffd8a0", 0.7, 700); audio.play("explosion", { bypass: true, vol: 1.1 }); setTimeout(() => { audio.play("thunder", { bypass: true, vol: 0.7 }); }, 900); }
        th.r.getWorldPosition(tw2); g.worldToLocal(tw2); S.Tw.copy(tw2);
        // Thorne leaves the gunship as it passes low over the roof, lands, watches the fall, then walks over to you
        if (t < TM.jump) { const edge = smo(30.0, 32.4, t), crouch = smo(32.0, 32.85, t), pt = smo(21.0, 21.8, t) * (1 - smo(24.5, 25.3, t)), brace = smo(TM.fire, TM.fire + 0.5, t), TP = th.parts;
          th.r.position.set(0.35 + 0.27 * edge, -0.55 - 0.05 * crouch, 0); th.r.rotation.z = 0.03 * Math.sin(tt * 2.1) + S.shake * 0.02 * Math.sin(tt * 40);
          TP.head.rotation.y = 0.4 * Math.sin(tt * 0.9) * (1 - pt) + 0.9 * pt; TP.head.rotation.x = 0.1 * crouch;   // scanning the roof, then locked on him
          th.aL.rotation.set(-2.7, 0, 0.1); th.aR.rotation.set(-0.5 - 0.95 * pt, 0, -0.1 - 0.25 * pt); TP.elR.rotation.x = -0.1 * pt;   // one hand on the grip, the other pointing him out
          TP.thL.rotation.x = -0.15 * brace - 0.8 * crouch; TP.thR.rotation.x = 0.1 * brace - 0.8 * crouch; TP.knL.rotation.x = 0.3 * brace + 1.2 * crouch; TP.knR.rotation.x = 0.3 * brace + 1.2 * crouch; TP.hips.rotation.x = 0.08 * brace + 0.22 * crouch + 0.12 * edge; }
        else if (!S.jumped) { S.jumped = true; hl.updateMatrixWorld(true); g.attach(th.r); S.jp0 = th.r.position.clone(); S.Lp = new THREE.Vector3(S.jp0.x - 1.2, 0, S.jp0.z + 4.8); th.r.rotation.set(0, 0, 0); }
        if (S.jumped) { const k = cl((t - TM.jump) / 0.9, 0, 1), landed = k >= 1, wk = cl((t - TM.walk0) / (TM.walk1 - TM.walk0), 0, 1);
          const rec = t - (TM.jump + 0.9), c1 = smo(0, 0.18, k) * (1 - smo(0.18, 0.3, k)), fl2 = smo(0.2, 0.35, k) * (1 - smo(0.75, 0.9, k)), c2 = k < 1 ? smo(0.78, 0.95, k) : 1 - smo(0, 0.5, rec), TP = th.parts;
          if (!landed) th.r.position.set(lerpA(S.jp0.x, S.Lp.x, k), lerpA(S.jp0.y, 0, k) + 1.5 * Math.sin(Math.PI * k) - 0.28 * c2, lerpA(S.jp0.z, S.Lp.z, k)); else th.r.position.set(lerpA(S.Lp.x, S.D.x, wk), -0.28 * c2, lerpA(S.Lp.z, S.D.z, wk));
          TP.head.rotation.y = 0; TP.head.rotation.x = -0.15 * fl2;
          th.r.rotation.y = wk >= 1 ? Math.atan2(0 - S.D.x, 2.69 - S.D.z) : wk > 0 ? Math.atan2(S.D.x - S.Lp.x, S.D.z - S.Lp.z) : lerpA(0, -1.45, smo(TM.ram - 0.5, TM.ram + 0.5, t));
          const stp = landed && wk > 0 && wk < 1 ? Math.sin(t * 6.5) : 0, fk = k < 1 ? 1 : 0;
          TP.thL.rotation.x = stp * 0.5 - 0.9 * c1 - 0.6 * fl2 - 0.9 * c2 * (1 - 0.0); TP.thR.rotation.x = -stp * 0.5 - 0.9 * c1 + 0.25 * fl2 - 0.9 * c2; TP.knL.rotation.x = 1.3 * c1 + 0.7 * fl2 + 1.3 * c2; TP.knR.rotation.x = 1.3 * c1 + 0.3 * fl2 + 1.3 * c2;
          th.aL.rotation.set(0.7 * c1 - 0.5 * fl2 - 0.5 * c2, 0, 0.1 + 0.9 * fl2 + 0.25 * c2); th.aR.rotation.set(0.7 * c1 - 0.5 * fl2 - 0.5 * c2, 0, -0.1 - 0.9 * fl2 - 0.25 * c2); TP.hips.rotation.x = 0.25 * (c1 + c2) + 0.1 * fl2; th.r.rotation.z = 0; void fk;
          th.r.getWorldPosition(tw2); g.worldToLocal(tw2); S.Tw.copy(tw2);
          if (landed && !S.landed) { S.landed = true; S.shake = 0.5; audio.play("impact", { bypass: true, vol: 0.7 }); } }
        S.shake *= Math.exp(-dt * 3.2); };
      S.cam = (tt) => { const t = tt, sh = S.shake, j = () => (Math.random() - 0.5) * sh * 0.25; let p, l, fov = 58;
        const mid = (a, b, k) => [a.x * (1 - k) + b.x * k, a.y * (1 - k) + b.y * k, a.z * (1 - k) + b.z * k], Bp = S.bpos, Hp = S.hpos, Tp = S.th.r.position;
        if (t < 4.0) { p = [3.6 - 0.25 * t, 0.8, 5.8]; l = [0.2, 0.7, 3.0]; fov = 50; }                                   // from the foot of the pair: him on one knee, the cannon at your head
        else if (t < 6.8) { const k = (t - 4) / 2.8; p = [-0.4 + 0.1 * k, 1.2 - 0.1 * k, 3.1 + 0.1 * k]; l = [0.02, 0.28, 3.94]; fov = 42 - 4 * k; }   // your face under the hat, the barrel at your temple
        else if (t < 10.2) { const k = (t - 6.8) / 3.4; p = [1.0 + 0.1 * k, 0.28, 4.2]; l = [0.37, 1.15, 2.6]; fov = 48; }    // from the floor, up at his face
        else if (t < 14.2) { const k = (t - 10.2) / 4.0, c0 = S.cpos; p = [c0.x + 1.7 - 0.4 * k, c0.y + 0.7 - 0.15 * k, c0.z + 1.5 - 0.3 * k]; l = [c0.x - 0.1, c0.y - 0.05, c0.z - 0.2]; fov = 40 - 6 * k; }   // the cannon, charging
        else if (t < 15.6) { const k = smo(14.2, 15.6, t), c0 = S.cpos, p0 = [c0.x + 0.9, c0.y + 0.4, c0.z + 0.7], p1 = [-8, 1.2, 5.2]; p = [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k]; l = [c0.x + (Hp.x - c0.x) * k, c0.y + (Hp.y - c0.y) * k, c0.z + (Hp.z - c0.z) * k]; fov = 32; }   // the camera swings away from the cannon, east, to the sound
        else if (t < 19.6) { const k = (t - 15.6) / 4.0; p = [-8 + 0.8 * k, 1.2, 5.2]; l = [Hp.x, Hp.y, Hp.z]; fov = 30 + 6 * k; }   // and stays on the gunship as it crosses the city toward you
        else if (t < 22.4) { const k = (t - 19.6) / 2.8; p = [4.2 - 0.4 * k, 1.4, 2.2]; l = [0.4, 1.2, 2.7]; fov = 34; }   // his face, turned to the sound, and the light finds it
        else if (t < 24.8) { p = [14, 0.9, 10.5]; l = [Hp.x, Hp.y, Hp.z]; fov = 44; }                                      // the gunship crossing over, slowing
        else if (t < TM.fire) { p = [Hp.x + 1.5, Hp.y + 0.2, Hp.z + 6.8]; l = [Hp.x, Hp.y - 0.3, Hp.z + 0.6]; fov = 38; }   // Thorne in the open door
        else if (t < TM.fire + 0.8) { p = [Hp.x + 4.2, Hp.y + 1.8, Hp.z + 4.0]; l = [Bp.x, 1.8, Bp.z]; fov = 50; }          // behind the cannon as it opens up
        else if (t < TM.fire + 2.2) { p = [2.4, 0.9, 6.2]; l = [Bp.x, 1.8, Bp.z]; fov = 52; }                                // him, taking it
        else if (t < 31.6) { p = [Bp.x + 6, 1.3, Bp.z + 8]; l = mid(Bp, Hp, 0.4); fov = 56; }                              // the chase
        else if (t < 32.4) { p = [Bp.x + 9, 1.2, Bp.z + 9]; l = mid(Bp, Hp, 0.5); fov = 55; }
        else if (t < 34.2) { const k = (t - 32.4) / 1.8, Tw = S.Tw; p = [Tw.x + 1.9 - 0.5 * k, Tw.y + 0.8 + 0.2 * k, Tw.z + 3.6 - 0.8 * k]; l = [Tw.x, Tw.y + 0.95, Tw.z]; fov = 34 - 4 * k; }   // close on her, in slow motion: the crouch, the jump, the landing                           // she drops out of the gunship
        else if (t < TM.ram) { p = [-11.5, 1.2, 2.2]; l = [-21, 1.8, -5.2]; fov = 50; }                                  // the ram
        else if (t < TM.ram + 1.4) { p = [B.g.position.x + 9, B.g.position.y + 3, B.g.position.z + 10]; l = [B.g.position.x, B.g.position.y, B.g.position.z]; fov = 60; }   // down with them
        else if (t < TM.boom) { p = [GC.x, GC.y, GC.z]; l = [B.g.position.x, B.g.position.y, B.g.position.z]; fov = 58; }   // from the street, flat on the ground, looking straight up: they are a long way up and coming down
        else if (t < TM.boom + 4.6) { const k = smo(TM.boom, TM.boom + 3.5, t); p = [GC.x + Math.sin(t * 1.3) * 0.03, GC.y, GC.z]; l = [lerpA(EXP.x, S.armA ? S.armA.x : EXP.x, 0.25 * k), EXP.y + lerpA(5, 1.6, k), lerpA(EXP.z, S.armA ? S.armA.z : EXP.z, 0.25 * k)]; fov = 62; }   // the blast, parts everywhere, and his arm lands in front of you
        else if (t < 47.2) { const k = (t - TM.boom - 4.6) / 3.5; p = [-4.2 + 1.2 * k, 1.1, 6.4 - 0.6 * k]; l = [-0.4, 0.7, 3.0]; fov = 48; }   // back on the roof: she is walking over
        else { const k = cl((t - 47.2) / 14, 0, 1); p = [2.8 - 0.6 * k, 1.5, 5.5 - 0.4 * k]; l = [-0.6, 1.35, 2.9]; fov = 50 - 4 * k; }   // the two of you
        camera.position.set(S.X + p[0] + j(), p[1] + j(), p[2] + j()); camera.lookAt(S.X + l[0], l[1], l[2]); camera.fov = fov; };
    }
  }
  function cnShow(name) {   // cut to a shot, or back to the server room
    if (!CN.built) cnBuild(); if (CN.cur === name) return; CN.cur = name;
    const S = CN.shots[name]; if (S && !S.shadowed) { S.shadowed = true; autoShadows(S.g); } for (const k in CN.shots) CN.shots[k].g.visible = k === name;
    if (S) { scene.background = new THREE.Color(S.bg); scene.fog = new THREE.FogExp2(S.bg, S.fog);
      for (const [L, d] of [[CN.L1, S.l1], [CN.L2, S.l2]]) { if (d) { L.color.set(d.c); L.position.set(S.X + d.p[0], d.p[1], d.p[2]); L.distance = d.dist || 0; L.decay = d.decay || 2; } else L.intensity = 0; }
      CN.H.intensity = 0.35; } else { scene.background = CN.bg; scene.fog = CN.fog; CN.L1.intensity = CN.L2.intensity = 0; CN.H.intensity = 0; }
    const c = $("cineCut"); if (c) { c.style.transition = "none"; c.style.opacity = 1; void c.offsetWidth; c.style.transition = "opacity .5s"; c.style.opacity = 0; }
  }
  function cnEnd() { if (!CN.built) return; scene.remove(CN.root, CN.L1, CN.L2, CN.H); scene.background = CN.bg; scene.fog = CN.fog; CN.built = false; CN.cur = null; CN.shots = {}; CN.root = new THREE.Group(); }
  const cut = { on: !location.search.includes("debug"), t: 0, line: -2, boom: false };
  VM.g.visible = !cut.on; window.__cut = cut;
  if (cut.on) audio.music("cine", { fade: 2 });
  if (cut.on) { el.ui.classList.add("cut"); el.card.classList.remove("show"); requestAnimationFrame(() => el.cine.classList.add("on")); }
  else el.cine.style.display = "none";

  function stepCutscene(dt) {
    cut.t += dt;
    const t = cut.t, tp = CUT_LINES[CUT_LINES.length - 1].t, a = clamp((t - tp) / 6, 0, 1), b0 = clamp((t - tp - 1.2) / (CUT_CARD - tp - 1.6), 0, 1), b = b0 * b0 * (3 - 2 * b0);
    // a slow drift high over the server room while the story is told, then the camera drops down to where you will stand
    let idx = -1; CUT_LINES.forEach((l, i) => { if (t >= l.t && t < l.t + l.d) idx = i; });
    let li = 0; CUT_LINES.forEach((l, i) => { if (t >= l.t) li = i; });   // the last line to start: its scene holds through the gap before the next
    const L0 = li >= 0 ? CUT_LINES[li] : null, sh = L0 && L0.viz[0] ? L0.viz[Math.min(L0.viz.length - 1, Math.floor(clamp((t - L0.t) / L0.d, 0, 0.999) * L0.viz.length))] : null;
    if (sh) {   // a staged scene: cut to it and run it
      cnShow(sh); const S = CN.shots[sh], n = L0.viz.length, f = clamp((t - L0.t) / L0.d, 0, 0.999) * n, u = clamp(f - Math.floor(Math.min(f, n - 0.001)), 0, 1), tt = clamp(t - L0.t, 0, L0.d) - (Math.floor(f) * L0.d) / n;
      S.tick(tt, u, dt); S.cam(tt, u);
    } else {   // the server room: a slow drift high over it, then the camera drops to where you will stand
      cnShow(null);
      camera.position.set((-22 + 8 * a) * (1 - b), (8.2 - 1.4 * a) * (1 - b) + 1.7 * b, 24);
      camera.lookAt(0, 1.5 * (1 - b) + 1.7 * b, -2 * (1 - b) + 14 * b);
      camera.fov = 48 + 27 * b;
    }
    camera.updateProjectionMatrix();
    if (idx !== cut.line) {
      cut.line = idx;
      if (idx >= 0) el.cineLine.textContent = CUT_LINES[idx].text;
      el.cineLine.classList.toggle("on", idx >= 0);
    }
    el.cineEnd.classList.toggle("on", t >= CUT_CARD);
    if (t >= CUT_CARD && !cut.boom) { cut.boom = true; audio.play("boom", { bypass: true }); }
    if (t >= CUT_END) finishCutscene();
  }
  function finishCutscene() {
    if (!cut.on) return;
    cut.on = false; cnEnd();
    el.ui.classList.remove("cut"); el.cine.style.opacity = 0;
    setTimeout(() => (el.cine.style.display = "none"), 900);
    VM.g.visible = true; camera.fov = 75; camera.updateProjectionMatrix();
    el.card.classList.add("show");
    audio.music("action", { fade: 2.5 });
  }
  // First press jumps to the mission card. A second press after it has shown starts the game.
  function skipCutscene(e) {
    if (!cut.on || (e && e.repeat)) return;
    if (cut.t < CUT_CARD) cut.t = CUT_CARD; else if (cut.t > CUT_CARD + 0.8) finishCutscene();
  }
  let locked = false, ts = 1, t = 0, briefed = false, airborne = false, lastStep = 0, combatV = 0, hbT = 0, hurtV = 0, bobPhase = 0, bobAmp = 0, dbgPaused = false, btVis = 0, frameAcc = 0, frameN = 0, windows = 0;

  const enemies = [], nodes = [], eBullets = [], fx = [];
  const tracers = createTracers(scene);
  const slowness = () => clamp((1 - ts) / (1 - CFG.slow), 0, 1);   // 0 in real time, 1 with time fully slowed
  const ray = new THREE.Raycaster();

  buildFloor0();

  // ---------- enemies ----------
  // ---- agents: jointed, suited figures built from primitives (Saltline-style procedural, no assets) ----
  const stripeC = document.createElement("canvas"); stripeC.width = stripeC.height = 64;
  { const x = stripeC.getContext("2d"); x.fillStyle = "#0b0f0d"; x.fillRect(0, 0, 64, 64);
    x.fillStyle = "rgba(150,190,170,.16)"; for (let i = 4; i < 64; i += 8) x.fillRect(i, 0, 1, 64); }
  const stripeTex = new THREE.CanvasTexture(stripeC); stripeTex.wrapS = stripeTex.wrapT = THREE.RepeatWrapping; stripeTex.repeat.set(3, 3); stripeTex.colorSpace = THREE.SRGBColorSpace;
  const suit = new THREE.MeshPhysicalMaterial({ map: stripeTex, roughness: 0.6, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0x335544) });
  const satin = new THREE.MeshStandardMaterial({ color: 0x050707, roughness: 0.25, metalness: 0.35 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0xdfe6e1, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc9a58f, roughness: 0.55 });
  const hairM = new THREE.MeshStandardMaterial({ color: 0x07090a, roughness: 0.4 });
  const shoeM = new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 });
  const tieMat = new THREE.MeshStandardMaterial({ color: 0xd1202f, roughness: 0.35, emissive: 0x300006 });
  const pistolM = new THREE.MeshStandardMaterial({ color: 0x0b0e0d, roughness: 0.25, metalness: 0.9 });
  const flashSprite = new THREE.SpriteMaterial({ color: new THREE.Color(4, 2.6, 1.2), toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });

  function buildAgent(e, look, outline) {
    const root = new THREE.Group(); root.rotation.order = "YXZ"; root.scale.setScalar(0.94);
    const P_ = {};
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

    const hips = P_.hips = grp(root, 0, 0.95, 0);
    const cap = (r, l, rs = 20) => new THREE.CapsuleGeometry(r, l, 8, rs);
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x7a4a46, roughness: 0.55 });
    add(hips, cap(0.16, 0.08, 24), suit).scale.set(1.15, 1, 0.75);
    const torso = add(hips, cap(0.2, 0.28, 28), suit, 0, 0.3, 0); torso.scale.set(1.12, 1, 0.74);
    const hem = add(hips, new THREE.CylinderGeometry(0.205, 0.245, 0.17, 32), suit, 0, 0.03, 0); hem.scale.set(1.12, 1, 0.74);   // the jacket skirt, flaring over the hips
    const sh = add(hips, cap(0.085, 0.36, 16), suit, 0, 0.6, 0); sh.rotation.z = Math.PI / 2;
    [-1, 1].forEach(sd => add(hips, new THREE.SphereGeometry(0.074, 16, 12), suit, sd * 0.285, 0.6, 0));   // rounded shoulders where the arms join
    add(hips, new THREE.BoxGeometry(0.1, 0.32, 0.012), shirt, 0, 0.45, 0.152);
    add(hips, new THREE.BoxGeometry(0.036, 0.27, 0.012), tieMat, 0, 0.41, 0.16);
    add(hips, new THREE.BoxGeometry(0.05, 0.045, 0.02), tieMat, 0, 0.605, 0.158);   // the knot
    [-1, 1].forEach(sd => { const l = add(hips, new THREE.BoxGeometry(0.05, 0.3, 0.02), satin, sd * 0.075, 0.46, 0.15); l.rotation.z = -sd * 0.32; });
    [-1, 1].forEach(sd => { const c = add(hips, new THREE.BoxGeometry(0.055, 0.05, 0.016), shirt, sd * 0.042, 0.665, 0.062); c.rotation.set(-0.35, 0, -sd * 0.5); });   // shirt collar points
    add(hips, new THREE.BoxGeometry(0.045, 0.03, 0.012), shirt, 0.105, 0.5, 0.152).rotation.z = 0.1;   // pocket square
    add(hips, new THREE.BoxGeometry(0.075, 0.008, 0.012), satin, 0.1, 0.48, 0.153);   // breast pocket welt
    [0.24, 0.13, 0.03].forEach(y => add(hips, new THREE.SphereGeometry(0.011, 10, 8), satin, 0, y, 0.158));   // buttons
    [-1, 1].forEach(sd => add(hips, new THREE.BoxGeometry(0.1, 0.012, 0.02), satin, sd * 0.1, 0.07, 0.125));   // hip pocket flaps
    const belt = add(hips, new THREE.CylinderGeometry(0.188, 0.188, 0.04, 32), satin, 0, -0.01, 0); belt.scale.set(1.0, 1, 0.68);
    add(hips, new THREE.BoxGeometry(0.045, 0.032, 0.01), pistolM, 0, -0.01, 0.131);   // buckle
    add(hips, new THREE.CylinderGeometry(0.05, 0.062, 0.2, 20), skin, 0, 0.74, 0);   // a visible neck

    const head = P_.head = grp(hips, 0, 0.8, 0);
    const skull = add(head, new THREE.SphereGeometry(0.115, 28, 22), skin, 0, 0.02, 0); skull.scale.set(0.88, 1.12, 1);
    const jaw = add(head, new THREE.SphereGeometry(0.1, 22, 16), skin, 0, -0.03, 0.02); jaw.scale.set(0.78, 0.74, 0.9);   // narrow, tucked in: no double chin
    const hair = add(head, new THREE.SphereGeometry(0.122, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), hairM, 0, 0.035, -0.008); hair.scale.set(0.9, 1.1, 1.05);
    const hairB = add(head, new THREE.SphereGeometry(0.1, 20, 14), hairM, 0, 0.005, -0.045); hairB.scale.set(0.95, 1.05, 0.9);   // the back of the head, so it is not bald from behind
    const ears = [-1, 1].map(sd => { const m = add(head, new THREE.SphereGeometry(0.03, 12, 10), skin, sd * 0.1, 0.0, -0.004); m.scale.set(0.4, 1, 0.75); return m; });
    const nose = add(head, new THREE.BoxGeometry(0.018, 0.042, 0.028), skin, 0, -0.012, 0.114); nose.rotation.x = -0.2; nose.userData.agentFace = true;
    const mouth = add(head, new THREE.BoxGeometry(0.052, 0.009, 0.012), lipMat, 0, -0.055, 0.103); mouth.userData.agentFace = true;
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const visor = add(head, new THREE.BoxGeometry(0.17, 0.038, 0.05), lensMat, 0, 0.03, 0.098);
    e.lens = visor;
    const heads = [skull, jaw, hair, hairB, nose, mouth, visor, ...ears];

    // a hand: palm, four fingers a little curled, a thumb, and a cuff. The pistol sits in the right one.
    const mkHand = hand => {
      add(hand, new THREE.CylinderGeometry(0.047, 0.047, 0.035, 16), shirt, 0, 0.035, 0);   // shirt cuff
      add(hand, new THREE.BoxGeometry(0.075, 0.075, 0.034), skin, 0, -0.035, 0).scale.set(1, 1, 1);
      for (let i = 0; i < 4; i++) { const f = grp(hand, (i - 1.5) * 0.019, -0.074, 0); f.rotation.x = -0.35; add(f, cap(0.009, 0.034, 8), skin, 0, -0.025, 0); const f2 = grp(f, 0, -0.05, 0); f2.rotation.x = -0.5; add(f2, cap(0.0085, 0.024, 8), skin, 0, -0.018, 0); }
      const th = grp(hand, 0.043, -0.03, 0.006); th.rotation.set(0, 0, 0.6); add(th, cap(0.0105, 0.03, 8), skin, 0, -0.022, 0);
    };
    // arms: shoulder -> elbow
    const arm = (sd) => {
      const shd = grp(hips, sd * 0.29, 0.6, 0);
      add(shd, cap(0.058, 0.22, 20), suit, 0, -0.16, 0);
      const el = grp(shd, 0, -0.33, 0);
      add(el, new THREE.SphereGeometry(0.052, 14, 10), suit, 0, 0, 0);
      add(el, cap(0.047, 0.2, 20), suit, 0, -0.15, 0);
      const hand = grp(el, 0, -0.33, 0); mkHand(hand);
      return { shd, el, hand };
    };
    const R = arm(-1), L = arm(1);
    P_.shR = R.shd; P_.elR = R.el; P_.handR = R.hand; P_.shL = L.shd; P_.elL = L.el;
    // watch on the left wrist
    add(L.hand, new THREE.CylinderGeometry(0.0485, 0.0485, 0.016, 16), pistolM, 0, 0.012, 0);
    // pistol in the right hand, pointing along the forearm
    const slide = add(R.hand, new THREE.BoxGeometry(0.034, 0.2, 0.05), pistolM, 0, -0.11, 0.0);
    add(R.hand, new THREE.BoxGeometry(0.034, 0.05, 0.1), pistolM, 0, -0.03, -0.06);
    P_.gunTip = grp(R.hand, 0, -0.23, 0);
    const flash = new THREE.Sprite(flashSprite); flash.scale.set(0.38, 0.38, 1); flash.visible = false; P_.gunTip.add(flash); P_.flash = flash;

    // legs: hip -> knee, with a trouser break over a proper shoe: toe, welt, sole and heel
    const leg = (sd) => {
      const hp = grp(hips, sd * 0.1, 0, 0);
      add(hp, cap(0.078, 0.3, 20), suit, 0, -0.225, 0);
      const kn = grp(hp, 0, -0.45, 0);
      add(kn, new THREE.SphereGeometry(0.066, 14, 10), suit, 0, 0, 0);
      add(kn, cap(0.06, 0.32, 20), suit, 0, -0.22, 0);
      add(kn, new THREE.CylinderGeometry(0.064, 0.07, 0.05, 18), suit, 0, -0.43, 0);   // trouser cuff
      const toe = add(kn, cap(0.043, 0.12, 16), shoeM, 0, -0.482, 0.055); toe.rotation.x = Math.PI / 2; toe.scale.set(1, 1, 0.8);
      add(kn, new THREE.BoxGeometry(0.088, 0.05, 0.1), shoeM, 0, -0.475, -0.03);   // the quarter, up round the ankle
      add(kn, new THREE.BoxGeometry(0.098, 0.014, 0.275), satin, 0, -0.505, 0.04);   // sole
      add(kn, new THREE.BoxGeometry(0.082, 0.03, 0.07), satin, 0, -0.49, -0.055);   // heel
      return { hp, kn };
    };
    const LL = leg(1), LR = leg(-1);
    P_.thL = LL.hp; P_.knL = LL.kn; P_.thR = LR.hp; P_.knR = LR.kn;

    e.grp = root; e.parts = P_;
    stylizeRig(e, look || { ...AGENT_LOOK, lo: true }, false);   // the stylized look; the old shapes above are only scaffolding for the joints
    e.hitMeshes = []; const isHead = new Set(); P_.head.traverse(o => isHead.add(o));
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.userData.enemy = e; if (isHead.has(o)) o.userData.head = true;
      e.hitMeshes.push(o);
    });
  }

  // ---------- a person, dressed ----------
  // Bodies are lofted: a stack of rounded cross-sections (torso, neck, limbs) with the proportions of a real figure, riding on the same joints the agents use. Cloth is a separate
  // layer: fabrics carry a weave and fold bump, and folds are pushed into the surface where cloth bunches (elbows, knees, the waist, across the chest). Lapels, pockets, ribbons and
  // ties are patches laid on the exact curve of the torso, so they never float.
  const lerp_ = (a, b, t) => a + (b - a) * t, gau = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
  function secAt(secs, y) {   // interpolate [y, rx, rz, cx, cz, n] sections at a height (they run top to bottom or bottom to top)
    const K = secs.length, up = secs[K - 1][0] > secs[0][0]; let i = 0; for (; i < K - 2; i++) if (up ? y < secs[i + 1][0] : y > secs[i + 1][0]) break;
    const a = secs[i], b = secs[i + 1], u = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0]))), k = u * u * (3 - 2 * u);
    return [1, 2, 3, 4, 5].map(j => lerp_(a[j] === undefined ? (j === 5 ? 2 : 0) : a[j], b[j] === undefined ? (j === 5 ? 2 : 0) : b[j], k));
  }
  let stLO = false;   // low detail for enemies: far fewer triangles in the lofts and the head
  function loftG(secs, o = {}) {
    const lk = stLO ? 0.55 : 1, seg = Math.max(10, Math.round((o.seg || 44) * lk)), rings = Math.max(3, Math.round((o.rings || 40) * lk)), a0 = o.arc ? o.arc[0] : 0, a1 = o.arc ? o.arc[1] : Math.PI * 2, pos = [], uvs = [], idx = [], y0 = secs[0][0], y1 = secs[secs.length - 1][0];
    for (let i = 0; i <= rings; i++) { const t = i / rings, y = y0 + (y1 - y0) * t, [rx, rz, cx, cz, n] = secAt(secs, y);
      for (let j = 0; j <= seg; j++) { const a = a0 + (a1 - a0) * j / seg, sx = Math.sin(a), sz = -Math.cos(a), e = 2 / n; let X = cx + rx * Math.sign(sx) * Math.abs(sx) ** e, Z = cz + rz * Math.sign(sz) * Math.abs(sz) ** e;
        if (o.fold) { const d = o.fold(sx, sz, y, t); X += sx * d; Z += sz * d; } pos.push(X, y, Z); uvs.push(j / seg, t); } }
    const W = seg + 1; for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; if (y1 >= y0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }   // keep the faces pointing outward whichever way the sections run
    if (!o.arc) for (const [ring, flip] of [[0, y1 >= y0], [rings, y1 < y0]]) { const ci = pos.length / 3, y = y0 + (y1 - y0) * ring / rings, [, , cx, cz] = secAt(secs, y); pos.push(cx, y, cz); uvs.push(0.5, ring / rings); for (let j = 0; j < seg; j++) { const a = ring * W + j; if (flip) idx.push(ci, a + 1, a); else idx.push(ci, a, a + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    if (!o.arc) { const nn = g.attributes.normal; for (let i = 0; i <= rings; i++) { const A = i * W, B = A + seg, x = (nn.getX(A) + nn.getX(B)) / 2, y = (nn.getY(A) + nn.getY(B)) / 2, z = (nn.getZ(A) + nn.getZ(B)) / 2; nn.setXYZ(A, x, y, z); nn.setXYZ(B, x, y, z); } }
    return g;
  }
  function patchG(secs, yA, yB, xl, xr, off, nx = 10, ny = 16) {   // a surface laid on the torso: x from xl(y) to xr(y), standing off by `off`
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= ny; i++) { const y = yA + (yB - yA) * i / ny, [rx, rz, cx, cz, n] = secAt(secs, y), l = xl(y), r = xr(y);
      for (let j = 0; j <= nx; j++) { const x = l + (r - l) * j / nx, t = Math.min(0.995, Math.abs((x - cx) / rx)), z = cz + rz * Math.pow(1 - Math.pow(t, n), 1 / n) + off; pos.push(x, y, z); uvs.push(j / nx, i / ny); } }
    for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { const a = i * (nx + 1) + j, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  const clothTexCache = {};
  function clothTex(kind) {   // a weave plus soft creases, as a bump map
    if (clothTexCache[kind]) return clothTexCache[kind];
    const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d"); x.fillStyle = "#808080"; x.fillRect(0, 0, 256, 256);
    const step = kind === "denim" ? 3 : kind === "coat" ? 4 : 2; x.lineWidth = 1;
    for (let i = -256; i < 512; i += step) { x.strokeStyle = (i / step) % 2 ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.10)"; x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke(); }
    if (kind === "denim") for (let i = 0; i < 256; i += 3) { x.strokeStyle = "rgba(255,255,255,.07)"; x.beginPath(); x.moveTo(0, i); x.lineTo(256, i); x.stroke(); }
    let sd = kind.length * 7919 + 17; const rnd = () => { sd = (sd * 1664525 + 1013904223) % 4294967296; return sd / 4294967296; };
    for (let k = 0; k < 16; k++) { const y = rnd() * 256, a = (rnd() - 0.5) * 22, w = 3 + rnd() * 5; const gr = x.createLinearGradient(0, y - w, 0, y + w); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.45, "rgba(0,0,0,.22)"); gr.addColorStop(0.55, "rgba(255,255,255,.18)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      x.save(); x.translate(0, y); x.rotate(a * Math.PI / 180); x.fillStyle = gr; x.fillRect(-60, -w, 380, w * 2); x.restore(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(kind === "denim" ? 7 : 9, kind === "denim" ? 5 : 3.5); t.anisotropy = 4; return (clothTexCache[kind] = t);
  }
  const clothMat = (hex, kind = "wool") => new THREE.MeshPhysicalMaterial({ color: hex, roughness: kind === "denim" ? 0.86 : 0.76, metalness: 0, sheen: 0.9, sheenRoughness: 0.5, sheenColor: new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.25), bumpMap: clothTex(kind), bumpScale: kind === "coat" ? 1.4 : 1.0, side: THREE.DoubleSide, userData: { surfU: new THREE.Vector4(Math.random() * 90, 0.2, 1, 0) } });
  function ribbonTex() { const c = document.createElement("canvas"); c.width = 128; c.height = 64; const x = c.getContext("2d"), cols = ["#a12030", "#f0f0e8", "#1f3f8f", "#d2a640", "#1f6b3a", "#f0f0e8", "#8a1a28", "#2d4ea0", "#c9a24a", "#e0e0d8", "#a12030", "#2a5a34"];
    x.fillStyle = "#111"; x.fillRect(0, 0, 128, 64); for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) { const cx = 4 + k * 30, cy = 4 + r * 20; for (let s = 0; s < 6; s++) { x.fillStyle = cols[(r * 4 + k + s * 5) % cols.length]; x.fillRect(cx + s * 4.2, cy, 4.2, 16); } }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  function hairShell(fg, o) {   // the hair is a thin shell cut from the head itself, so it hugs the skull; its edge is a soft alpha cut, so the hairline is smooth
    const pos = fg.attributes.position, nrm = fg.attributes.normal, idx = fg.index.array, hl = o.hairline !== undefined ? o.hairline : 0.092, nape = o.nape !== undefined ? o.nape : -0.045, th = o.thick || 0.0045;
    const sm = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
    const p2 = new Float32Array(pos.count * 3), uv = new Float32Array(pos.count * 2), col = new Float32Array(pos.count * 4), al = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), w = sm(-0.02, 0.05, z), front = hl - 0.014 * Math.min(1, Math.abs(x) / 0.07), d = (1 - w) * (y - nape) + w * (y - front), a = Math.min(1, Math.max(0, 0.5 + d / 0.006)); al[i] = a;
      const k = th * (1 + 0.5 * Math.sin(x * 90 + y * 60)); p2[i * 3] = x + nrm.getX(i) * k; p2[i * 3 + 1] = y + nrm.getY(i) * k; p2[i * 3 + 2] = z + nrm.getZ(i) * k; uv[i * 2] = Math.atan2(x, z) / Math.PI * 4; uv[i * 2 + 1] = y * 6; col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 1; col[i * 4 + 3] = a; }
    const out = []; for (let i = 0; i < idx.length; i += 3) if (al[idx[i]] > 0 || al[idx[i + 1]] > 0 || al[idx[i + 2]] > 0) out.push(idx[i], idx[i + 1], idx[i + 2]);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p2, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.BufferAttribute(col, 4)); g.setIndex(out); g.computeVertexNormals(); return g;
  }
  const hairTex = (() => { const c = document.createElement("canvas"); c.width = 128; c.height = 128; const x = c.getContext("2d"); x.fillStyle = "#808080"; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 260; i++) { const px = Math.random() * 128, w = 0.6 + Math.random() * 1.2; x.strokeStyle = Math.random() < 0.5 ? "rgba(255,255,255,.35)" : "rgba(0,0,0,.35)"; x.lineWidth = w; x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + 6 * (Math.random() - 0.5), 40, px + 6 * (Math.random() - 0.5), 90, px, 128); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1); return t; })();
  function dressPerson(P_, o, skinM) {
    const hips = P_.hips, strip = g => { for (const c of [...g.children]) if (c.isMesh) g.remove(c); };
    [hips, P_.shL, P_.shR, P_.elL, P_.elR, P_.thL, P_.thR, P_.knL, P_.knR].forEach(strip);
    const fem = !!o.cap, jk = o.suit !== undefined ? o.suit : o.cap ? 0x25332a : 0x1a1d22, kind = o.hero ? "coat" : o.kind || "wool";
    const jm = clothMat(o.hero ? 0x2b2c2f : jk, kind), tr = clothMat(o.hero ? 0x16171a : o.cap ? 0x25332a : o.casual ? 0x1d232c : jk, o.casual ? "denim" : "wool"), sh = clothMat(o.cap ? 0xb5aa8a : o.shirt !== undefined ? o.shirt : o.hero ? 0x15161a : 0xd8dad6, "wool"), tie = clothMat(o.cap ? 0x1d2a20 : o.tie !== undefined ? o.tie : 0x1c1d22, "wool");
    const shoeM = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.32, metalness: 0.1 }), soleM = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.8 }), brass = new THREE.MeshStandardMaterial({ color: 0xb8964a, roughness: 0.3, metalness: 1 });
    const mesh = (g, m, par, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(g, m); q.position.set(x, y, z); par.add(q); return q; };
    // ---- torso ----
    const T = fem ? [[-0.15, 0.13, 0.1, 0, 0, 2.4], [-0.06, 0.168, 0.112, 0, 0, 2.3], [0.07, 0.143, 0.098, 0, 0, 2.2], [0.2, 0.15, 0.1, 0, 0.006, 2.3], [0.34, 0.172, 0.118, 0, 0.018, 2.4], [0.46, 0.178, 0.108, 0, 0.008, 2.5], [0.56, 0.2, 0.092, 0, -0.004, 2.7], [0.625, 0.15, 0.078, 0, -0.01, 2.4], [0.67, 0.07, 0.06, 0, -0.005, 2.1], [0.72, 0.054, 0.05, 0, 0, 2]]
      : [[-0.15, 0.14, 0.105, 0, 0, 2.4], [-0.06, 0.178, 0.115, 0, 0, 2.4], [0.07, 0.164, 0.103, 0, 0, 2.2], [0.2, 0.18, 0.11, 0, 0.004, 2.3], [0.36, 0.2, 0.122, 0, 0.012, 2.5], [0.5, 0.21, 0.108, 0, 0.004, 2.6], [0.58, 0.228, 0.097, 0, -0.005, 2.8], [0.635, 0.165, 0.082, 0, -0.01, 2.4], [0.675, 0.075, 0.062, 0, -0.005, 2.1], [0.72, 0.055, 0.05, 0, 0, 2]];
    if (o.hero) T.forEach(r => { r[1] += 0.012; r[2] += 0.014; });
    const foldT = (sx, sz, y) => 0.0026 * Math.sin(y * 88 + sx * 5) * gau(y, 0.06, 0.12) + 0.0018 * Math.sin((y - 0.38) * 64 - sx * 7) * gau(y, 0.4, 0.1) * Math.max(0, sz) + 0.0013 * Math.sin(sx * 9 + y * 22) + (o.hero ? 0.003 * Math.sin(y * 46 + sx * 4) * gau(y, 0.2, 0.25) : 0);
    if (o.bulk) { const fx = [1, 1, 0.97, 1.1, 1.3, 1.42, 1.5, 1.5, 1.55, 1.45], fz = [1, 1, 1, 1.05, 1.12, 1.12, 1.1, 1.12, 1.2, 1.2]; T.forEach((r, k) => { r[1] *= fx[k] || 1; r[2] *= fz[k] || 1; }); }   // a V: huge shoulders and chest, a narrow waist, a bull neck
    if (o.casual) T.splice(0, 2);   // a tucked shirt starts at the waist
    else if (!o.hero) { T.splice(0, 1); T[0][1] = Math.max(T[0][1], 0.212); T[0][2] = Math.max(T[0][2], 0.128); }   // a suit jacket ends at the hip and flares enough to cover the thighs, instead of hanging past the crotch like an apron
    mesh(loftG([[-0.1, 0.1, 0.08, 0, 0, 2.2], [-0.05, 0.158, 0.103, 0, 0, 2.3], [0.0, 0.158, 0.105, 0, 0, 2.3], [0.13, 0.145, 0.094, 0, 0, 2.2]], { seg: 36, rings: 10 }), tr, hips);   // the trousers' seat, so there is never shirt between the legs
    mesh(loftG(T, { fold: foldT }), jm, hips);
    // neck and collar
    mesh(loftG([[0.6, 0.06, 0.056], [0.7, 0.053, 0.05], [0.82, 0.05, 0.048]], { seg: 24, rings: 6 }), skinM, hips);
    const front = (y) => 0; const TS = y => secAt(T, y);
    // ---- layered front: shirt, tie, lapels, pockets ----
    if (o.casual) {   // a shirt: collar, a button placket, a chest pocket
      mesh(loftG([[0.655, 0.07, 0.065, 0, -0.004], [0.695, 0.066, 0.06, 0, -0.004], [0.725, 0.072, 0.066, 0, -0.01]], { arc: [Math.PI * 1.12, Math.PI * 2.88], seg: 24, rings: 4 }), jm, hips);
      mesh(patchG(T, 0.08, 0.66, y => -0.014, y => 0.014, 0.0045, 2, 18), clothMat(new THREE.Color(jk).multiplyScalar(0.8).getHex(), kind), hips);
      mesh(patchG(T, 0.34, 0.4, y => 0.06, y => 0.115, 0.0055, 3, 3), clothMat(new THREE.Color(jk).multiplyScalar(0.9).getHex(), kind), hips);
      [0.55, 0.42, 0.3, 0.18].forEach(y => mesh(new THREE.SphereGeometry(0.006, 8, 6), clothMat(0xd8d4c8, "wool"), hips, 0, y, secAt(T, y)[3] + secAt(T, y)[1] * 0.995 + 0.007).scale.set(1, 1, 0.5));
    } else if (!o.hero) {
      const ow = y => lerp_(0.058, 0.0, Math.min(1, Math.max(0, (0.67 - y) / 0.37))), lw = y => y > 0.58 ? lerp_(0.03, 0.078, (0.67 - y) / 0.09) : lerp_(0.078, 0.04, Math.min(1, (0.58 - y) / 0.26));
      mesh(patchG(T, 0.3, 0.675, y => -ow(y), y => ow(y), 0.0045, 8, 22), sh, hips);
      mesh(patchG(T, 0.32, 0.64, y => -0.017 + 0.007 * (0.64 - y), y => 0.017 - 0.007 * (0.64 - y), 0.0065, 4, 18), tie, hips); mesh(new THREE.SphereGeometry(0.0145, 12, 10), tie, hips, 0, 0.628, secAt(T, 0.628)[3] + secAt(T, 0.628)[1] * 0.97 + 0.012).scale.set(1.15, 0.9, 0.7);
      for (const sd of [-1, 1]) { const l = y => sd * (ow(y) + 0.004), r = y => sd * (ow(y) + lw(y)); mesh(patchG(T, 0.3, 0.665, sd > 0 ? l : r, sd > 0 ? r : l, 0.0085, 6, 24), jm, hips); }
      mesh(loftG([[0.665, 0.067, 0.062, 0, -0.004], [0.7, 0.066, 0.06, 0, -0.004], [0.725, 0.07, 0.066, 0, -0.01]], { arc: [Math.PI * 1.17, Math.PI * 2.83], seg: 24, rings: 4 }), sh, hips);   // collar, open at the front
      const pk = (xc, yc, w, h, off) => mesh(patchG(T, yc, yc + h, y => xc - w / 2, y => xc + w / 2, off, 4, 4), jm, hips);
      for (const sd of [-1, 1]) { pk(sd * 0.095, 0.1, 0.085, 0.028, 0.0075); mesh(patchG(T, 0.1, 0.108, y => sd * 0.095 - 0.0415, y => sd * 0.095 + 0.0415, 0.0058, 2, 1), clothMat(0x000000, "wool"), hips); }
      [0.19, 0.075].forEach(y => mesh(new THREE.SphereGeometry(0.0095, 12, 8), brass, hips, 0.0, y, secAt(T, y)[3] + secAt(T, y)[1] * 0.99 + 0.012).scale.set(1, 1, 0.5));
    } else {
      // the long coat: a double-breasted front, wide lapels, a belt, straps on the shoulders, a collar that stands up behind the neck
      const ow = y => lerp_(0.05, 0.0, Math.min(1, Math.max(0, (0.67 - y) / 0.4)));
      mesh(patchG(T, 0.26, 0.675, y => -ow(y), y => ow(y), 0.0045, 8, 22), clothMat(0x0c0d10, "wool"), hips);   // dark shirt, dark tie: you are mostly shadow
      for (const sd of [-1, 1]) { const l = y => sd * (ow(y) + 0.004), r = y => sd * (ow(y) + (y > 0.56 ? lerp_(0.03, 0.105, (0.67 - y) / 0.11) : lerp_(0.105, 0.075, Math.min(1, (0.56 - y) / 0.3)))); mesh(patchG(T, 0.26, 0.668, sd > 0 ? l : r, sd > 0 ? r : l, 0.0095, 6, 24), jm, hips); }
      mesh(loftG([[0.58, 0.14, 0.098, 0, -0.03], [0.7, 0.118, 0.095, 0, -0.034], [0.8, 0.135, 0.112, 0, -0.05]], { arc: [Math.PI * 1.12, Math.PI * 2.88], seg: 28, rings: 6 }), jm, hips);   // the collar, turned up
      [[0.46, 0.075], [0.34, 0.075], [0.22, 0.07]].forEach(([y, x]) => [-1, 1].forEach(sd => mesh(new THREE.SphereGeometry(0.012, 10, 8), clothMat(0x090a0c, "wool"), hips, sd * x, y, secAt(T, y)[3] + secAt(T, y)[1] * Math.sqrt(Math.max(0, 1 - (x / secAt(T, y)[0]) ** 2)) + 0.014).scale.set(1, 1, 0.55)));
      const sk = [[0.1, 0.17, 0.12, 0, 0.0, 2.3], [0.0, 0.22, 0.15, 0, 0, 2.2], [-0.25, 0.25, 0.17, 0, 0, 2.2], [-0.52, 0.28, 0.19, 0, 0, 2.2], [-0.74, 0.3, 0.2, 0, 0, 2.2]];
      (P_.cloth = P_.cloth || []).push({ seg: 44, rings: 26, mesh: mesh(loftG(sk, { arc: [Math.PI * 1.07, Math.PI * 2.93], seg: 44, rings: 26, fold: (sx, sz, y) => 0.012 * Math.sin(sx * 7 + y * 6) * gau(y, -0.4, 0.5) + 0.006 * Math.sin(sx * 13 - y * 11) }), jm, hips) });   // the skirt: open at the front, falling in folds (cloth-simulated while walking)
      mesh(loftG([[0.035, 0.178, 0.124, 0, 0.004, 2.3], [0.085, 0.178, 0.124, 0, 0.004, 2.3]]), clothMat(0x1c1d20, "coat"), hips); [-1, 1].forEach(sd => mesh(new THREE.BoxGeometry(0.1, 0.012, 0.03), clothMat(0x2b2c2f, "coat"), hips, sd * 0.19, 0.64, 0).rotation.z = -sd * 0.28);
      mesh(new THREE.BoxGeometry(0.05, 0.04, 0.012), new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.3, metalness: 1 }), hips, 0, 0.06, secAt(T, 0.06)[3] + secAt(T, 0.06)[1] + 0.012);   // buckle
    }
    if (o.cap) {   // the general: ribbons, name tape, a brass button line, epaulettes with stars, flapped pockets, a unit patch
      const rb = new THREE.MeshStandardMaterial({ map: ribbonTex(), roughness: 0.5, side: THREE.DoubleSide }); mesh(patchG(T, 0.4, 0.465, y => 0.04, y => 0.15, 0.011, 6, 4), rb, hips);
      mesh(patchG(T, 0.4, 0.425, y => -0.14, y => -0.07, 0.0105, 3, 2), clothMat(0x161a14, "wool"), hips);   // name tape
      mesh(patchG(T, 0.5, 0.55, y => 0.085, y => 0.115, 0.0105, 2, 2), brass, hips); mesh(new THREE.SphereGeometry(0.02, 12, 8), brass, hips, -0.075, 0.28, secAt(T, 0.28)[3] + secAt(T, 0.28)[1] * 0.93 + 0.012).scale.set(1, 1, 0.3);
      [0.5, 0.35, 0.22, 0.1, -0.02].forEach(y => mesh(new THREE.SphereGeometry(0.0098, 12, 8), brass, hips, 0, y, secAt(T, y)[3] + secAt(T, y)[1] * 0.995 + 0.011).scale.set(1, 1, 0.55));
      for (const sd of [-1, 1]) { const ep = mesh(new THREE.BoxGeometry(0.1, 0.012, 0.062), clothMat(0x25332a, "wool"), hips, sd * 0.215, 0.628, 0); ep.rotation.z = -sd * 0.2; mesh(new THREE.SphereGeometry(0.0075, 8, 6), brass, hips, sd * 0.215, 0.636, 0).scale.set(1, 0.4, 1);
        const pl = mesh(patchG(T, 0.3, 0.36, y => sd * 0.05, y => sd * 0.125, 0.0085, 4, 3), clothMat(0x25332a, "wool"), hips); mesh(patchG(T, 0.215, 0.232, y => sd * 0.035, y => sd * 0.07, 0.0085, 2, 2), brass, hips); }
    }
    // ---- arms ----
    const sleeve = clothMat(o.hero ? 0x2b2c2f : jk, kind), armK = o.hero ? 0.008 : 0;
    const armFold = (hi, lo) => (sx, sz, y) => 0.0034 * Math.sin(y * 120 + sx * 3) * gau(y, lo, 0.06) * Math.max(0.2, sz * 0.6 + 0.6) + 0.0016 * Math.sin(Math.atan2(sx, sz) * 3 + y * 24) + (o.hero ? 0.0025 * Math.sin(y * 55 + sx * 5) : 0);
    for (const [shd, el, sd] of [[P_.shR, P_.elR, -1], [P_.shL, P_.elL, 1]]) {
      shd.position.set(sd * (fem ? 0.205 : 0.226), 0.558, 0); mesh(new THREE.SphereGeometry(0.058 + armK, 18, 14), sleeve, shd);
      mesh(loftG([[0.04, 0.052 + armK, 0.052 + armK], [0.0, 0.064 + armK, 0.062 + armK], [-0.1, 0.056 + armK, 0.056 + armK], [-0.22, 0.05 + armK, 0.05 + armK], [-0.35, 0.047 + armK, 0.047 + armK]], { seg: 32, rings: 20, fold: armFold(0, -0.33) }), sleeve, shd);
      mesh(new THREE.SphereGeometry(0.05 + armK, 16, 12), sleeve, el);
      mesh(loftG([[0.0, 0.048 + armK, 0.048 + armK], [-0.1, 0.043 + armK, 0.044 + armK], [-0.25, 0.037 + armK, 0.037 + armK], [-0.33, 0.04 + armK, 0.04 + armK]], { seg: 32, rings: 18, fold: armFold(0, 0.0) }), sleeve, el);
      if (o.hero) mesh(loftG([[-0.26, 0.047, 0.047], [-0.285, 0.0475, 0.0475]], { seg: 28, rings: 2 }), clothMat(0x1c1d20, "coat"), el);
    }
    P_.hips.traverse(q => { if (q.isMesh && q.material === shirt) q.material = sh; });
    // ---- legs ----
    for (const [hp, kn] of [[P_.thL, P_.knL], [P_.thR, P_.knR]]) {
      mesh(loftG([[0.06, 0.083, 0.09], [-0.1, 0.088, 0.094], [-0.25, 0.075, 0.08], [-0.45, 0.06, 0.062]], { seg: 32, rings: 20, fold: (sx, sz, y) => 0.003 * Math.sin(y * 70 + sx * 4) * gau(y, 0, 0.12) * Math.max(0, sz + 0.3) + 0.0014 * Math.sin(Math.atan2(sx, sz) * 3 + y * 20) }), tr, hp);
      mesh(new THREE.SphereGeometry(0.062, 14, 10), tr, kn);
      mesh(loftG([[0.0, 0.062, 0.064], [-0.1, 0.058, 0.062, 0, -0.01], [-0.25, 0.05, 0.052], [-0.4, 0.046, 0.048], [-0.47, 0.052, 0.054]], { seg: 32, rings: 20, fold: (sx, sz, y) => 0.0032 * Math.sin(y * 95 + sx * 3) * gau(y, -0.43, 0.04) * (sz > 0 ? 1 : 0.4) + 0.0016 * Math.sin(Math.atan2(sx, sz) * 3 + y * 22) }), tr, kn);
      const shoe = sideG([[-0.062, -0.452], [0.03, -0.452], [0.062, -0.474], [0.128, -0.492], [0.142, -0.504], [0.124, -0.512], [-0.072, -0.512], [-0.074, -0.48]], 0.088, 0, 0.012, 0.004); mesh(shoe, shoeM, kn);
      mesh(sideG([[-0.074, -0.512], [0.13, -0.512], [0.143, -0.522], [-0.068, -0.522]], 0.09, 0, 0.004, 0.0015), soleM, kn);
    }
  }
  // The face is one sculpted surface: an egg-shaped head pushed and pulled by a set of soft bumps and dents (nose, brow, sockets, cheekbones, lips, chin), with the lips, cheeks
  // and eye sockets tinted in vertex colour. Skin gets a light sheen, like peach fuzz catching the light.
  // ---------- the stylized heads: a simple sculpted face with flat graphic eyes, a drawn mouth, and a thin dark outline ----------
  // ======== the stylized look ========
  // Bodies and clothes are the same lofted models as the game build. What changes is the head: a simple sculpt with no glossy eyeballs, flat graphic eyes, thick brows, a drawn mouth,
  // matte skin, and a thin dark outline round every figure so they read as a drawn, deliberate style.
  function styHead(o) {
    const fem = !!o.fem, rx = fem ? 0.072 : 0.079, ry = 0.108, rz = fem ? 0.096 : 0.102, cy = 0.02, g = new THREE.SphereGeometry(1, stLO ? 44 : 84, stLO ? 34 : 64), pos = g.attributes.position;
    const prof = [[-0.09, 0.4], [-0.078, 0.56], [-0.058, 0.72], [-0.03, 0.86], [-0.005, 0.95], [0.03, 1.0], [0.08, 0.99], [0.13, 0.8]], jaw = fem ? 0.94 : 1;
    const wf = y => { for (let k = 0; k < prof.length - 1; k++) if (y <= prof[k + 1][0]) { const t = Math.min(1, Math.max(0, (y - prof[k][0]) / (prof[k + 1][0] - prof[k][0]))); return (prof[k][1] + (prof[k + 1][1] - prof[k][1]) * t) * (y < 0 ? jaw * (1 + ((o.jaw || 1) - 1) * Math.min(1, Math.max(0, (-0.03 - y) / 0.04))) : 1); } return prof[prof.length - 1][1]; };
    const gs = (x, y, z, a, b, c, sx, sy, sz) => Math.exp(-(((x - a) / sx) ** 2 + ((y - b) / sy) ** 2 + ((z - c) / sz) ** 2) / 2);
    for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i), dy = pos.getY(i), dz = pos.getZ(i); const y = dy * ry + cy, w = wf(y);
      let x = dx * (1 + 0.1 * dz * dz) * rx * w, z = dz * (1 + 0.05 * dx * dx) * rz * (0.78 + 0.22 * w); const ax = Math.abs(x), G = (a, b, c, sx, sy, sz, amp) => amp * gs(ax, y, z, a, b, c, sx, sy, sz);
      const a = G(0, 0.012, 0.092, 0.0055, 0.026, 0.03, 0.004) + G(0, -0.006, 0.092, 0.0065, 0.0075, 0.03, 0.0075) + G(0, -0.078, 0.084, 0.017, 0.013, 0.03, 0.005);
      const nx = x / (rx * rx * w * w || 1), ny = (y - cy) / (ry * ry), nz = z / (rz * rz), nl = Math.hypot(nx, ny, nz) || 1; pos.setXYZ(i, x + nx / nl * a, y + ny / nl * a, z + nz / nl * a); }
    g.computeVertexNormals(); g.userData = { wf, rx }; return g;
  }
  function addStyFace(head, o, skinM) {
    const fm = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r }), fg = styHead(o), face = new THREE.Mesh(fg, skinM); head.add(face);
    const P = fg.attributes.position, zAt = (x, y) => { let bd = 1e9, bz = 0; for (let i = 0; i < P.count; i++) { const vz = P.getZ(i); if (vz <= 0.01) continue; const d = (P.getX(i) - x) ** 2 + (P.getY(i) - y) ** 2; if (d < bd) { bd = d; bz = vz; } } return bz; };
    const ink = fm(0x120d0b, 0.7), hc = o.hair !== undefined ? o.hair : 0x1b1511, skinC = new THREE.Color(skinM.color);
    if (o.hairOn !== false) { const hm = new THREE.MeshStandardMaterial({ color: hc, roughness: 0.7, vertexColors: true, alphaTest: 0.5 }); head.add(new THREE.Mesh(hairShell(fg, o.hairOpt || (o.fem ? { hairline: 0.108, nape: 0.0, thick: 0.004 } : { hairline: 0.096, nape: -0.03, thick: 0.005 })), hm)); if (o.fem) { const bun = new THREE.Mesh(new THREE.SphereGeometry(0.05, 18, 14), hm); bun.position.set(0, 0.0, -0.095); head.add(bun); } }
    const ex = 0.0305, ey = 0.034, ez = zAt(ex, ey);
    [-1, 1].forEach(sd => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 12, 10), o.irisColor !== undefined ? new THREE.MeshStandardMaterial({ color: o.irisColor, roughness: 0.4 }) : ink); e.scale.set(1.25, o.angry ? 1.0 : 1.35, 0.12); e.position.set(sd * ex, ey, ez + 0.0006); head.add(e); const pu = new THREE.Mesh(new THREE.SphereGeometry(0.0029, 8, 6), new THREE.MeshBasicMaterial({ color: 0x050403 })); pu.scale.set(1, 1, 0.12); pu.position.set(sd * ex, ey, ez + 0.0008); pu.visible = false; head.add(pu);
      if (o.eyeColor !== undefined && sd === -1) { e.material = new THREE.MeshBasicMaterial({ color: o.eyeColor, toneMapped: false }); pu.scale.set(0.45, 1.8, 0.3); }
      if (o.hollow) { const hm = new THREE.Mesh(new THREE.SphereGeometry(0.0185, 14, 10), new THREE.MeshBasicMaterial({ color: 0x1a0f0d, transparent: true, opacity: 0.55, depthWrite: false })); hm.scale.set(1.15, 0.85, 0.15); hm.position.set(sd * ex, ey - 0.001, ez - 0.0006); head.add(hm); }
      const A = o.angry ? 1 : 0, bz = zAt(sd * 0.03, 0.058 - 0.003 * A) + 0.003; head.add(new THREE.Mesh(tubeG([[sd * 0.009, 0.0535 - 0.009 * A, zAt(sd * 0.009, 0.0535 - 0.009 * A) + 0.003], [sd * 0.03, 0.0575 - 0.002 * A, bz], [sd * 0.055, 0.0565 + 0.007 * A, zAt(sd * 0.055, 0.0565 + 0.007 * A) + 0.003]], o.fem ? 0.0024 : o.angry ? 0.0052 : 0.0036), fm(o.brow !== undefined ? o.brow : hc, 0.8)));
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), skinM); ear.scale.set(0.3, 0.8, 0.55); ear.position.set(sd * (0.079 * fg.userData.wf(0.0) * (o.fem ? 0.91 : 1) + 0.003), 0.0, -0.012); head.add(ear);
      if (o.fem) head.add(new THREE.Mesh(tubeG([[sd * 0.018, 0.0395, ez + 0.001], [sd * 0.03, 0.042, ez + 0.0015], [sd * 0.043, 0.0385, ez]], 0.0015), ink)); });
    if (o.scar) { const sc = [[-0.026, 0.078], [-0.036, 0.04], [-0.046, 0.005], [-0.05, -0.03]].map(([x, y]) => [x, y, zAt(x, y) + 0.0008]); head.add(new THREE.Mesh(tubeG(sc, 0.0017), fm(0x8a3f3c, 0.6))); for (let k = 0; k < 4; k++) { const t = sc[0], u = sc[3], f = 0.15 + k * 0.2, x = t[0] + (u[0] - t[0]) * f, y = t[1] + (u[1] - t[1]) * f; head.add(new THREE.Mesh(tubeG([[x - 0.006, y, zAt(x - 0.006, y) + 0.0008], [x + 0.006, y, zAt(x + 0.006, y) + 0.0008]], 0.0008), fm(0x7a3a36, 0.6))); } }
    const lipC = new THREE.Color(skinM.color).lerp(new THREE.Color(o.fem ? 0xa8484c : 0x9a5a52), 0.55), mz = zAt(0, -0.034);
    const upper = new THREE.Mesh(tubeG([[-0.0185, -0.0335 - (o.frown ? 0.0055 : 0), mz - 0.002], [-0.0085, -0.0312, mz + 0.0006], [0, -0.0322, mz + 0.0012], [0.0085, -0.0312, mz + 0.0006], [0.0185, -0.0335 - (o.frown ? 0.0055 : 0), mz - 0.002]], 0.0034), fm(lipC.clone().multiplyScalar(0.85).getHex(), 0.5));
    const lower = new THREE.Mesh(tubeG([[-0.015, -0.0388, mz - 0.0015], [0, -0.042, mz + 0.0014], [0.015, -0.0388, mz - 0.0015]], 0.0044), fm(lipC.getHex(), 0.5));
    const line = new THREE.Mesh(tubeG([[-0.0195, -0.0352 - (o.frown ? 0.007 : 0), mz - 0.0035], [0, -0.0357, mz - 0.0003], [0.0195, -0.0352 - (o.frown ? 0.007 : 0), mz - 0.0035]], 0.0012), fm(0x3a1c18, 0.8)); if (!o.noMouth) { head.add(line); const mo = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshStandardMaterial({ color: 0x1a0807, roughness: 0.9 })); mo.scale.set(0.013, 0.0006, 0.004); mo.position.set(0, -0.0356, mz + 0.0004); mo.visible = false; head.add(mo); head.userData.mouth = { line, mo }; }
    if (o.fangs) [-1, 1].forEach(sd => { const f = new THREE.Mesh(new THREE.ConeGeometry(0.0036, 0.011, 8), fm(0xe8e2d2, 0.4)); f.position.set(sd * 0.0095, -0.0385, mz + 0.0004); head.add(f); });
    if (o.beard) { const bm = fm(hc, 0.8), bd = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 14), bm); bd.rotation.x = Math.PI; bd.scale.set(1, 1, 0.8); bd.position.set(0, -0.098, zAt(0, -0.075) - 0.008); head.add(bd); [-1, 1].forEach(sd => { const sb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), bm); sb.scale.set(0.5, 1.4, 0.7); sb.position.set(sd * 0.05, -0.02, 0.02); head.add(sb); }); }
    if (o.mane) { const mm = fm(hc, 0.7); for (let k = 0; k < 7; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12 + (k % 3) * 0.02, 8), mm); const a = -0.7 + k * 0.23; c.position.set(Math.sin(a) * 0.07, 0.03 - (k % 2) * 0.03, -0.085 - Math.cos(a) * 0.01); c.rotation.set(-1.9, a * 0.8, 0); head.add(c); } }
    if (o.glasses) { const fr = fm(0x0a0c0f, 0.35), lens = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.12, roughness: 0.05 }), rims = [], lz = [], gz = ez + 0.007;
      [-1, 1].forEach(sd => { const out = rp([[-0.0225, -0.0165], [0.0225, -0.0165], [0.0225, 0.0165], [-0.0225, 0.0165]], 0.006), h = new THREE.Path(); [[-0.0195, -0.0135], [-0.0195, 0.0135], [0.0195, 0.0135], [0.0195, -0.0135]].forEach((q, k) => (k ? h.lineTo(q[0], q[1]) : h.moveTo(q[0], q[1]))); h.closePath(); out.holes.push(h);
        const g = new THREE.ExtrudeGeometry(out, { depth: 0.004, bevelEnabled: false }); g.translate(sd * 0.032, 0.035, gz); rims.push(g); const lg = new THREE.PlaneGeometry(0.039, 0.027); lg.translate(sd * 0.032, 0.035, gz + 0.002); lz.push(lg); rims.push(tubeG([[sd * 0.0545, 0.04, gz + 0.001], [sd * 0.066, 0.04, gz - 0.04], [sd * 0.072, 0.036, -0.004]], 0.0013)); });
      rims.push(tubeG([[-0.009, 0.039, gz + 0.001], [0, 0.043, gz + 0.0025], [0.009, 0.039, gz + 0.001]], 0.0016)); meshOf(rims, fr, head); meshOf(lz, lens, head); }
  }
  // ---------- putting the stylized people on the game's rig ----------
  // the cloth sim for the coat tails (the same one the home screen uses)
  const _clM = new THREE.Matrix4(), _clA = new THREE.Vector3(), _clB = new THREE.Vector3(), _clC = new THREE.Vector3();
  function resetCloth(F) { (F.P_.cloth || []).forEach(c => { if (c.rest) { c.mesh.geometry.attributes.position.array.set(c.rest); c.mesh.geometry.attributes.position.needsUpdate = true; c.mesh.geometry.computeVertexNormals(); } c.p = null; }); }
  function stepCloth(F, c, now) {
    const geo = c.mesh.geometry, pa = geo.attributes.position, N = pa.count, W = c.seg + 1, R = c.rings, mw = c.mesh.matrixWorld, dt = Math.min(0.033, Math.max(0.008, c.last ? now - c.last : 0.016)); c.last = now; c.mesh.frustumCulled = false;
    if (!c.p) { c.rest = Float32Array.from(pa.array); c.p = new Float32Array(N * 3); c.q = new Float32Array(N * 3); c.tg = new Float32Array(N * 3); c.cons = [];
      for (let i = 0; i < N; i++) { _clA.fromArray(c.rest, i * 3).applyMatrix4(mw); _clA.toArray(c.p, i * 3); _clA.toArray(c.q, i * 3); }
      const len = (i, j) => Math.hypot(c.p[i * 3] - c.p[j * 3], c.p[i * 3 + 1] - c.p[j * 3 + 1], c.p[i * 3 + 2] - c.p[j * 3 + 2]);
      for (let r = 0; r <= R; r++) for (let j = 0; j <= c.seg; j++) { const i = r * W + j; if (j < c.seg) c.cons.push([i, i + 1, len(i, i + 1)]); if (r < R) c.cons.push([i, i + W, len(i, i + W)]); if (r < R && j < c.seg) c.cons.push([i, i + W + 1, len(i, i + W + 1)]); } }
    const P = c.p, Q = c.q, TG = c.tg; for (let i = 0; i < N; i++) { _clA.fromArray(c.rest, i * 3).applyMatrix4(mw); _clA.toArray(TG, i * 3); }
    const back = _clB.set(0, 0, -1).transformDirection(F.root.matrixWorld), sc = F.root.scale.y;
    for (let i = 0; i < N; i++) { const r = Math.floor(i / W), col = i % W, f = r / R; if (r < 3) { for (let k = 0; k < 3; k++) { Q[i * 3 + k] = P[i * 3 + k]; P[i * 3 + k] = TG[i * 3 + k]; } continue; }
      const fl = 0.55 + 0.45 * Math.sin(now * 5.2 + col * 0.5 + r * 0.25), ax = (back.x * (F.windK || 1.4) + (F.windSide || 0) * f) * fl, ay = -9.8 + 0.8 * f * Math.sin(now * 6.1 + col * 0.4), az = back.z * (F.windK || 1.4) * f * fl;   // only a faint backdraft: the coat hangs and swings with the body, it doesn't stream out like a cape
      for (let k = 0; k < 3; k++) { const v = (P[i * 3 + k] - Q[i * 3 + k]) * 0.965, acc = k === 0 ? ax : k === 1 ? ay : az; Q[i * 3 + k] = P[i * 3 + k]; P[i * 3 + k] += v + acc * dt * dt; } }
    const caps = [], ps = F.P_; for (const [t, k] of [[ps.thR, ps.knR], [ps.thL, ps.knL]]) { const h = t.getWorldPosition(new THREE.Vector3()), kn = k.getWorldPosition(new THREE.Vector3()), ft = k.localToWorld(new THREE.Vector3(0, -0.45, 0)); caps.push([h, kn, 0.125 * sc, 0.1 * sc], [kn, ft, 0.1 * sc, 0.075 * sc]); }   // thigh and shin, tapered, with a margin
    const gy = F.root.matrixWorld.elements[13] + 0.012, _D = new THREE.Vector3(), _E = new THREE.Vector3(), capB = caps.map(([a0, b0, r0, r1]) => ({ c: a0.clone().add(b0).multiplyScalar(0.5), r2: (a0.distanceTo(b0) / 2 + Math.max(r0, r1) + 0.012) ** 2 }));   // a bounding sphere per leg segment, so most points skip the exact test
    const capHit = (p, ti) => {   // pushes p out of any leg it is inside. Deep inside, it leaves on the side the cloth belongs on (not just the nearest surface), so a leg swinging through a hem cannot carry it to the wrong side
      let hit = false;
      for (let q = 0; q < caps.length; q++) { if (p.distanceToSquared(capB[q].c) > capB[q].r2) continue; const [a0, b0, r0, r1] = caps[q]; _clC.copy(b0).sub(a0); const L2 = _clC.lengthSq(), u = Math.min(1, Math.max(0, _clB.copy(p).sub(a0).dot(_clC) / L2)); _clB.copy(a0).addScaledVector(_clC, u); const rad = r0 + (r1 - r0) * u + 0.006, d = p.distanceTo(_clB);
        if (d < rad) { if (ti >= 0 && d < rad * 0.6) { _D.fromArray(TG, ti * 3).sub(_clB); _D.addScaledVector(_clC, -_D.dot(_clC) / L2); if (_D.lengthSq() > 1e-8) { p.copy(_clB).addScaledVector(_D.normalize(), rad); hit = true; continue; } } p.sub(_clB).multiplyScalar(rad / (d || 1e-6)).add(_clB); hit = true; } }
      return hit; };
    const collide = full => {   // points every pass; edges and faces only when `full`
      for (let i = 3 * W; i < N; i++) { _clA.fromArray(P, i * 3); let moved = capHit(_clA, i); if (_clA.y < gy) { _clA.y = gy; moved = true; } if (moved) { _clA.toArray(P, i * 3); for (let k = 0; k < 3; k++) Q[i * 3 + k] = P[i * 3 + k]; } }
      if (full) for (const [i, j] of c.cons) { if (i < 3 * W && j < 3 * W) continue; _E.set((P[i * 3] + P[j * 3]) / 2, (P[i * 3 + 1] + P[j * 3 + 1]) / 2, (P[i * 3 + 2] + P[j * 3 + 2]) / 2); _D.copy(_E); if (!capHit(_D, -1)) continue; _D.sub(_E);   // the middle of an edge was inside a leg: push both ends out by the same amount, so no triangle cuts through
        for (const v of [i, j]) { if (v < 3 * W) continue; for (let k = 0; k < 3; k++) { P[v * 3 + k] += _D.getComponent(k); Q[v * 3 + k] = P[v * 3 + k]; } } }
    const ix = c.mesh.geometry.index.array; if (full) for (let t = 0; t < ix.length; t += 3) { const a1 = ix[t], b1 = ix[t + 1], d1 = ix[t + 2]; if (a1 < 3 * W && b1 < 3 * W && d1 < 3 * W) continue; _E.set((P[a1 * 3] + P[b1 * 3] + P[d1 * 3]) / 3, (P[a1 * 3 + 1] + P[b1 * 3 + 1] + P[d1 * 3 + 1]) / 3, (P[a1 * 3 + 2] + P[b1 * 3 + 2] + P[d1 * 3 + 2]) / 3); _D.copy(_E); if (!capHit(_D, -1)) continue; _D.sub(_E);   // and the middle of a face, for the same reason
      for (const v of [a1, b1, d1]) { if (v < 3 * W) continue; for (let k = 0; k < 3; k++) { P[v * 3 + k] += _D.getComponent(k); Q[v * 3 + k] = P[v * 3 + k]; } } } };
    for (let it = 0; it < 7; it++) { for (const [i, j, L] of c.cons) { const dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-6, e = (d - L) / d, pi = Math.floor(i / W) < 3, pj = Math.floor(j / W) < 3, wi = pi ? 0 : pj ? 1 : 0.5, wj = pj ? 0 : pi ? 1 : 0.5;
        P[i * 3] += dx * e * wi; P[i * 3 + 1] += dy * e * wi; P[i * 3 + 2] += dz * e * wi; P[j * 3] -= dx * e * wj; P[j * 3 + 1] -= dy * e * wj; P[j * 3 + 2] -= dz * e * wj; } collide(it === 3 || it === 6); }
    for (let i = 3 * W; i < N; i++) { const f = Math.floor(i / W) / R; for (let k = 0; k < 3; k++) P[i * 3 + k] += (TG[i * 3 + k] - P[i * 3 + k]) * 0.18 * (1 - f * 0.55); }   // a little shape memory near the waist
    for (let pass = 0; pass < 2; pass++) { const S = Float32Array.from(P); for (let i = 3 * W; i < N; i++) { const col = i % W, nb = [col > 0 ? i - 1 : -1, col < c.seg ? i + 1 : -1, i - W, i + W < N ? i + W : -1].filter(q => q >= 0); for (let k = 0; k < 3; k++) { let m = 0; for (const q of nb) m += S[q * 3 + k]; P[i * 3 + k] = S[i * 3 + k] * 0.55 + (m / nb.length) * 0.45; } } }   // smooth out the stair-steps the leg pushes into the hem
    collide(true);
    _clM.copy(mw).invert(); for (let i = 0; i < N; i++) { _clA.fromArray(P, i * 3).applyMatrix4(_clM); pa.setXYZ(i, _clA.x, _clA.y, _clA.z); } pa.needsUpdate = true; geo.computeVertexNormals(); }
  const _cfr = new THREE.Frustum(), _cpm = new THREE.Matrix4(), _csp = new THREE.Sphere(), _cwp = new THREE.Vector3();
  function clothShown(bc) {   // a coat is only worked out while its owner is shown, and in front of the camera; it starts again from rest when it comes back
    let top = bc.g; for (let o = bc.g; o; o = o.parent) { if (!o.visible) { bc.off = true; return false; } top = o; }
    if (top !== scene) { bc.off = true; return false; }   // a model left behind in a room that is no longer in the scene
    bc.g.getWorldPosition(_cwp); _cwp.y += 1; _csp.set(_cwp, 3.2);
    if (!_cfr.intersectsSphere(_csp)) { bc.off = true; return false; }
    if (bc.off) { bc.off = false; resetCloth(bc.F); }
    return true;
  }
  const bossCloth = [];   // every boss model that is alive in the scene; its tails are stepped each frame
  // ---------- General Null, the stylized one: a huge V of a man, a steel arm, a plate sunk over one eye, a steel jaw with a zig-zag of teeth ----------
  const nSteel = new THREE.MeshStandardMaterial({ color: 0xd0d8e0, roughness: 0.28, metalness: 0.9, emissive: 0x1c242c }), nSteelD = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.4, metalness: 0.9 });
  function nullBuild(P0) {
    { const P_ = P0; P_.head.rotation.x = 0.1; P_.head.scale.setScalar(0.94); P_.shL.position.x = 0.34; P_.shR.position.x = -0.34; P_.shR.position.y = P_.shL.position.y = 0.55;
    [P_.shL, P_.shR, P_.elL, P_.elR].forEach(g => g.children.forEach(c => { if (c.isMesh) c.scale.set(1.42, 1, 1.42); })); P_.shL.scale.y = P_.shR.scale.y = 1.16;
    [P_.shL, P_.shR].forEach(g => { const pad = new THREE.Mesh(rboxG(0.2, 0.075, 0.2, 0.03, 0, 0.065, 0), clothMat(0x0c0d10, "wool")); pad.rotation.z = g === P_.shL ? -0.12 : 0.12; g.add(pad); });   
    [P_.thL, P_.thR, P_.knL, P_.knR].forEach(g => g.children.forEach(c => { if (c.isMesh) c.scale.set(1.2, 1, 1.2); }));   // thick legs
    const tails = new THREE.Mesh(loftG([[0.08, 0.2, 0.13], [-0.12, 0.27, 0.18], [-0.45, 0.3, 0.2], [-0.7, 0.3, 0.2]], { arc: [Math.PI * 1.18, Math.PI * 2.82], seg: 40, rings: 24, fold: (sx, sz, y) => 0.01 * Math.sin(sx * 6 + y * 5) * Math.min(1, Math.max(0, -y * 2)) }), clothMat(0x0c0d10, "wool")); P_.hips.add(tails); (P_.cloth = P_.cloth || []).push({ seg: 40, rings: 24, mesh: tails });   // tails on his coat
    [P_.elL, P_.elR].forEach(el => el.children.forEach(h => { if (h.isGroup && h.children.some(q => q.isGroup && q.userData.fingers)) h.children.forEach(q => { if (q.userData.fingers) q.scale.setScalar(1.35); }); })); }
  { const P_ = P0;   // his metal arm and the plate over his eye are on the same side, as in the game
    P_.shL.children.filter(c => c.isMesh).forEach(c => (c.visible = false)); P_.elL.children.filter(c => c.isMesh).forEach(c => (c.visible = false));
    const seg = (par, y0, y1, r0, r1) => { const m = new THREE.Mesh(loftG([[y0, r0, r0], [y1, r1, r1]], { seg: 24, rings: 2 }), nSteel); par.add(m); return m; };
    seg(P_.shL, 0.0, -0.33, 0.07, 0.062); seg(P_.elL, 0.0, -0.31, 0.058, 0.05); const bd = (par, y, r) => { const b = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 8, 24), nSteelD); b.rotation.x = Math.PI / 2; b.position.y = y; par.add(b); }; bd(P_.shL, -0.12, 0.072); bd(P_.shL, -0.25, 0.066); bd(P_.elL, -0.1, 0.06); bd(P_.elL, -0.22, 0.055);
    const jt = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), nSteelD); jt.position.y = 0; P_.shL.add(jt); const jt2 = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), nSteelD); P_.elL.add(jt2);
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 8), nSteelD); piston.position.set(0.03, -0.16, 0.05); P_.shL.add(piston);
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.4, 0.03), toneMapped: false }); const gr = (par, y, r, t) => { const q = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 28), glow); q.rotation.x = Math.PI / 2; q.position.y = y; par.add(q); }; gr(P_.shL, -0.14, 0.075, 0.0095); gr(P_.shL, -0.3, 0.07, 0.0055); gr(P_.elL, -0.16, 0.061, 0.0095); gr(P_.elL, -0.27, 0.056, 0.0055);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.16, 0.004), glow); strip.position.set(0, -0.19, 0.063); P_.elL.add(strip); const strip2 = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.2, 0.004), glow); strip2.position.set(0, -0.17, 0.071); P_.shL.add(strip2);
    P_.elL.children.forEach(c => { if (c.isGroup && c.children.length) c.children.forEach(m => { if (m.isMesh) m.material = nSteelD; c.traverse(q => { if (q.isMesh) q.material = nSteel; }); }); });   // the hand too
    { const face = P_.head.children[0], hg = face.geometry, pp = hg.attributes.position, nn = hg.attributes.normal, orig = Array.from(hg.index.array), wallM = nSteel.clone(); wallM.side = THREE.DoubleSide;
      const zA = (x, y) => { let bd = 1e9, bz = 0; for (let q = 0; q < pp.count; q++) { const vz = pp.getZ(q); if (vz <= 0.01) continue; const d = (pp.getX(q) - x) ** 2 + (pp.getY(q) - y) ** 2; if (d < bd) { bd = d; bz = vz; } } return bz; };
      // cut a patch out of the face's own surface, push it in or out, and close the edge with a thin wall
      const carve = (test, off, mat, par = P_.head) => { const keep = [], rest = []; for (let t = 0; t < orig.length; t += 3) { const a = orig[t], b = orig[t + 1], c = orig[t + 2]; (test(a) && test(b) && test(c) ? keep : rest).push(a, b, c); }
        const map = new Map(), pos = [], nor = [], idx = [], wp = [], wi = [], cnt = new Map(), P = (k, f) => [pp.getX(k) + nn.getX(k) * f, pp.getY(k) + nn.getY(k) * f, pp.getZ(k) + nn.getZ(k) * f];
        keep.forEach(k => { if (!map.has(k)) { map.set(k, pos.length / 3); pos.push(...P(k, off)); nor.push(nn.getX(k), nn.getY(k), nn.getZ(k)); } idx.push(map.get(k)); });
        for (let t = 0; t < keep.length; t += 3) for (let e = 0; e < 3; e++) { const a = keep[t + e], b = keep[t + (e + 1) % 3], key = Math.min(a, b) + "_" + Math.max(a, b); cnt.set(key, (cnt.get(key) || [0, a, b]).map((v, q) => (q ? v : v + 1))); }
        cnt.forEach(([n, a, b]) => { if (n !== 1) return; const o = wp.length / 3; wp.push(...P(a, 0), ...P(b, 0), ...P(b, off), ...P(a, off)); wi.push(o, o + 1, o + 2, o, o + 2, o + 3); });
        const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); par.add(new THREE.Mesh(g, mat));
        const w = new THREE.BufferGeometry(); w.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); w.setIndex(wi); w.computeVertexNormals(); par.add(new THREE.Mesh(w, wallM)); return rest; };
      // the eye plate sits sunk into his face
      const rest = carve(k => pp.getX(k) > -0.01 && pp.getY(k) > -0.016 && pp.getY(k) < 0.1 && pp.getZ(k) > 0.0, -0.0045, nSteel); hg.setIndex(rest);
      const ez = zA(0.031, 0.034) - 0.0045;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.05, 0.05), toneMapped: false })); eye.scale.set(1, 0.8, 0.3); eye.position.set(0.031, 0.034, ez); P_.head.add(eye); P_.nullEye = eye;
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.03, 0.03), transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false })); halo.scale.set(1, 1, 0.2); halo.position.set(0.031, 0.034, ez + 0.001); P_.head.add(halo);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0165, 0.0036, 8, 24), nSteelD); ring.position.set(0.031, 0.034, ez); P_.head.add(ring);
      // his jaw stands proud of the face, and ends in a row of zig-zag teeth: /\/\/\/\
      const jawG = new THREE.Group(), jawIn = new THREE.Group(); jawG.position.set(0, -0.005, -0.01); jawIn.position.set(0, 0.005, 0.01); jawG.add(jawIn); P_.head.add(jawG); P_.jaw = jawG;   // the jaw hangs on a hinge so he can talk
      carve(k => pp.getY(k) < -0.03 && pp.getZ(k) > -0.035, 0.009, nSteel, jawIn);
      // a zig-zag row of big teeth along the whole top edge of the jaw, front to both ends
      { let yRow = -1e9; for (let q = 0; q < pp.count; q++) if (pp.getY(q) < -0.03 && pp.getZ(q) > -0.035 && pp.getY(q) > yRow) yRow = pp.getY(q);
        const ring = []; for (let q = 0; q < pp.count; q++) if (Math.abs(pp.getY(q) - yRow) < 0.0009 && pp.getZ(q) > -0.035) { const nl = Math.hypot(nn.getX(q), nn.getZ(q)) || 1; ring.push({ x: pp.getX(q), z: pp.getZ(q), nx: nn.getX(q) / nl, nz: nn.getZ(q) / nl, a: Math.atan2(pp.getX(q), pp.getZ(q)) }); }
        ring.sort((a, b) => a.a - b.a); const cum = [0]; for (let q = 1; q < ring.length; q++) cum.push(cum[q - 1] + Math.hypot(ring[q].x - ring[q - 1].x, ring[q].z - ring[q - 1].z)); const L = cum[cum.length - 1];
        const at = d => { let q = 1; while (q < ring.length - 1 && cum[q] < d) q++; const u = (d - cum[q - 1]) / ((cum[q] - cum[q - 1]) || 1), A = ring[q - 1], B = ring[q], l = (a, b) => a + (b - a) * u; let nx = l(A.nx, B.nx), nz = l(A.nz, B.nz); const nl = Math.hypot(nx, nz) || 1; return { x: l(A.x, B.x), z: l(A.z, B.z), nx: nx / nl, nz: nz / nl }; };
        const M = 2 * Math.max(2, Math.round(L / 0.022)), pos = [], idx = [], dIn = 0.0085, dOut = 0.0125;
        for (let q = 0; q <= M; q++) { const P = at(L * q / M), top = q % 2 ? yRow + 0.04 : yRow + 0.0008, bot = yRow - 0.012; for (const [d, y] of [[dOut, top], [dOut, bot], [dIn, top], [dIn, bot]]) pos.push(P.x + P.nx * d, y, P.z + P.nz * d); }
        for (let q = 0; q < M; q++) { const a = q * 4, b = a + 4; for (const [u, v] of [[0, 1], [2, 3], [0, 2]]) idx.push(a + u, a + v, b + u, a + v, b + v, b + u); }   // outer face, inner face, and the slanted top edge
        const tg = new THREE.BufferGeometry(); tg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); tg.setIndex(idx); tg.computeVertexNormals();
        { const wp = [], wi = []; for (let q = 0; q <= M; q++) { const P = at(L * q / M); for (const y of [yRow - 0.004, yRow + 0.04]) wp.push(P.x + P.nx * 0.0072, y, P.z + P.nz * 0.0072); } for (let q = 0; q < M; q++) { const a0 = q * 2, b0 = a0 + 2; wi.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0); }   // the back of his mouth: black, seen between the teeth
          const wg = new THREE.BufferGeometry(); wg.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); wg.setIndex(wi); wg.computeVertexNormals(); const wm = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0x030202, roughness: 0.95, side: THREE.DoubleSide })); P_.head.add(wm); }
        const teeth = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: 0xdde3e8, roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide, flatShading: true })); jawIn.add(teeth);
        const inJaw = k => pp.getY(k) < -0.03 && pp.getZ(k) > -0.035, cur = Array.from(hg.index.array), keep = [], black = []; for (let q = 0; q < cur.length; q += 3) (inJaw(cur[q]) && inJaw(cur[q + 1]) && inJaw(cur[q + 2]) ? black : keep).push(cur[q], cur[q + 1], cur[q + 2]);
        hg.setIndex(keep); const bg = new THREE.BufferGeometry(); bg.setAttribute("position", pp); bg.setAttribute("normal", nn); bg.setIndex(black); const bm = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: 0x030202, roughness: 0.95 })); P_.head.add(bm); }   // the face under the jaw is black too: the inside of his mouth when the jaw drops
 } }

  }
  const handBuild = (hand, mx, skinM) => {   // a hand with the palm turned in toward the thigh, the thumb forward and the fingers curled in; the pistol (if any) stays on the unturned hand group
    const hm = new THREE.Group(); hm.rotation.y = mx * Math.PI / 2; hand.add(hm); hm.userData.fingers = []; const palm = new THREE.Mesh(rboxG(0.07, 0.078, 0.028, 0.014, 0, -0.04, 0), skinM); hm.add(palm); const lens = [0.8, 1, 0.95, 0.75];
    for (let i = 0; i < 4; i++) { const f = new THREE.Group(); f.position.set((i - 1.5) * 0.0175, -0.076, 0); f.rotation.set(-0.28, 0, (i - 1.5) * -0.035); hm.add(f); const L1 = 0.03 * lens[i], a = new THREE.Mesh(new THREE.CapsuleGeometry(0.0074, L1, 4, 8), skinM); a.position.y = -L1 / 2 - 0.004; f.add(a);
      const f2 = new THREE.Group(); f2.position.set(0, -L1 - 0.008, 0); f2.rotation.x = -0.45; f.add(f2); hm.userData.fingers.push([f, f2]); const L2 = 0.024 * lens[i], b = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, L2, 4, 8), skinM); b.position.y = -L2 / 2 - 0.002; f2.add(b); }
    const th = new THREE.Group(); th.position.set(-0.037 * mx, -0.032, 0.004); th.rotation.set(0.1, 0, -0.7 * mx); hm.add(th); hm.userData.thumb = th; const t1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.026, 4, 8), skinM); t1.position.y = -0.016; th.add(t1);
  };
  function addVisor(H, col) {   // one curved glowing lens that wraps the eyes, in a steel rim with arms back to the ears; returns the lens (its colour can be changed)
    const wrap = 3.3, ph = Math.PI / 2 - wrap / 2, band = (t0, t1, mat, k, p0 = ph, pl = wrap) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 8, p0, pl, t0, t1 - t0), mat); m.scale.set(0.09 * k, 0.1 * k, 0.114 * k); m.position.set(0, 0.036, -0.004); H.add(m); return m; },
      lens = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, toneMapped: false }), rim = new THREE.MeshStandardMaterial({ color: 0xb4bcc4, roughness: 0.28, metalness: 0.95, side: THREE.DoubleSide });
    const lm = band(1.4, 1.74, lens, 1.0); band(1.22, 1.4, rim, 1.035); band(1.74, 1.92, rim, 1.035); band(1.22, 1.92, rim, 1.035, ph, 0.26); band(1.22, 1.92, rim, 1.035, ph + wrap - 0.26, 0.26);
    [-1, 1].forEach(sd => { const arm = new THREE.Mesh(tubeG([[sd * 0.09, 0.036, -0.004], [sd * 0.089, 0.036, -0.05], [sd * 0.081, 0.034, -0.092]], 0.0075), rim); H.add(arm); }); return lm; }
  function setFaceMouth(head, o) { const m = head.userData.mouth; if (m) { m.mo.visible = o > 0.06; m.mo.scale.y = 0.0006 + o * 0.0085; m.line.visible = o <= 0.06; } }
  const AGENT_LOOK = { suit: 0x17191d, tie: 0xa81c28, shirt: 0xdfe3df, skin: 0xc9a58f, agent: true };
  function stylePreset(o) {
    if (o.lk) return o.lk;
    if (o.cap) return { cap: true, skin: 0xd8b49c, hair: 0x3d2a1f };
    if (o.hero) return { hero: true, suit: 0x16181d, skin: 0xc9a58f, hair: 0x1b1511 };
    if (o.look === "operator") return { casual: true, suit: 0x4f6680, kind: "denim", skin: 0xa87a5e, hair: 0x15110f, glasses: true, stubble: true };
    if (o.look === "tech") return { casual: true, suit: 0x3c4046, skin: 0x8a5f48, hair: 0x0d0b0a, stubble: true };
    if (o.look === "subject" || o.seated) return { casual: true, suit: 0x6a7076, kind: "wool", skin: 0xc9a58f, hair: 0x2a2220, visor: 0xff30d0 };
    if (o.suit) return { suit: o.suit, tie: 0x2a2f38, shirt: 0xd8dad6, skin: 0xc9a58f };
    return AGENT_LOOK;
  }
  // Takes the game's agent rig (the same joints the ragdolls and animations drive) and dresses it as one of the stylized people.
  // A figure is about a hundred little meshes. Enemies are many, so each joint's loose meshes are merged by material into one (the hands, fingers and moving visor stay separate).
  function bakeRig(P_, keep) {
    for (const k of ["hips", "shL", "shR", "elL", "elR", "thL", "thR", "knL", "knR", "head"]) { const g = P_[k], by = new Map();
      for (const m of [...g.children]) { if (!m.isMesh || keep.has(m) || !m.geometry.attributes.position) continue; m.updateMatrix(); const gg = m.geometry.clone(); gg.applyMatrix4(m.matrix); const sig = m.material.uuid + Object.keys(gg.attributes).sort().join(",") + (gg.index ? "i" : "n"); (by.get(sig) || by.set(sig, { mat: m.material, list: [] }).get(sig)).list.push(gg); g.remove(m); }
      for (const { mat, list } of by.values()) { const mg = mergeGeometries(list.map(gg => (gg.index ? gg.toNonIndexed() : gg))); if (!mg) continue; const q = new THREE.Mesh(mg, mat); q.frustumCulled = false; g.add(q); } }
  }
  const _hi = new THREE.Matrix4(), _hm = new THREE.Matrix4();
  function bakeHandOf(hand) {   // a low-detail hand never moves its fingers, so its palm and finger capsules become one mesh
    const hm = hand.children.find(c => c.userData && c.userData.fingers); if (!hm) return;
    hand.updateMatrixWorld(true); _hi.copy(hand.matrixWorld).invert(); const list = []; let mat = null;
    hm.traverse(m => { if (!m.isMesh) return; mat = mat || m.material; const g = m.geometry.clone(); g.applyMatrix4(_hm.multiplyMatrices(_hi, m.matrixWorld)); list.push(g.index ? g.toNonIndexed() : g); });
    if (!list.length) return; const mg = mergeGeometries(list); if (!mg) return;
    hand.remove(hm); const q = new THREE.Mesh(mg, mat); q.frustumCulled = false; q.castShadow = false; hand.add(q);
  }
  function stylizeRig(e, o, outline) {
    const P_ = e.parts, skinM = new THREE.MeshStandardMaterial({ color: o.skin !== undefined ? o.skin : 0xc9a58f, roughness: 0.82 }); P_.handL = P_.elL.children.find(c => c.isGroup);
    [[P_.handR, 1], [P_.handL, -1]].forEach(([h, mx]) => { [...h.children].forEach(c => { if (c === P_.gunTip || (c.isMesh && c.material === pistolM)) return; h.remove(c); }); handBuild(h, mx, skinM); });
    stLO = !!o.lo; [...P_.head.children].forEach(c => P_.head.remove(c)); addStyFace(P_.head, o, skinM); P_.head.scale.setScalar(1.12); P_.head.position.y = 0.81;
    dressPerson(P_, o, skinM); stLO = false;
    if (o.agent || o.visor) { e.lens = addVisor(P_.head, o.visor !== undefined ? new THREE.Color(o.visor) : new THREE.Color(1, 1, 1)); }
    else { e.lens = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); e.lens.visible = false; P_.head.add(e.lens); }
    if (!outline && !o.nobake) { const keep = new Set([e.lens]); const mo = P_.head.userData.mouth; if (mo) { keep.add(mo.line); keep.add(mo.mo); } bakeRig(P_, keep); if (o.lo) { bakeHandOf(P_.handL); bakeHandOf(P_.handR); } }
  }
  function makePerson(o = {}) {
      const e = {}; buildAgent(e, stylePreset(o), false); const P_ = e.parts, r = e.grp;
      e.lens.visible = !!(o.look === "subject" || o.seated || (!o.cap && !o.hero && !o.look && !o.suit)); P_.flash.visible = false; P_.handR.traverse(m => { if (m.isMesh && m.material === pistolM) m.visible = false; });
      if (o.seated) { P_.thL.rotation.x = P_.thR.rotation.x = -1.5; P_.knL.rotation.x = P_.knR.rotation.x = 1.5; P_.shL.rotation.x = P_.shR.rotation.x = -0.9; P_.elL.rotation.x = P_.elR.rotation.x = -0.7; P_.hips.rotation.x = 0.06; }
      else { P_.shR.rotation.set(0, 0, -0.05); P_.shL.rotation.set(0, 0, 0.05); P_.elR.rotation.x = P_.elL.rotation.x = -0.15; }
      if (o.hero) {   // you: the black fedora, and your carbine in your right hand
        const hatM = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.9 }), bandM = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7 });
        const hat = new THREE.Group(); hat.position.set(0, 0.1, 0.01); hat.rotation.x = 0.12; P_.head.add(hat);
        const br = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.008, 44), hatM); br.scale.set(1, 1, 1.12); hat.add(br);
        const cr = new THREE.Mesh(new THREE.LatheGeometry([[0.0, 0.0], [0.106, 0.0], [0.104, 0.03], [0.098, 0.07], [0.088, 0.104], [0.07, 0.116], [0.03, 0.12], [0.0, 0.118]].map(([rr, y]) => new THREE.Vector2(rr, y)), 36), hatM); cr.position.y = 0.004; cr.scale.set(1, 1, 1.12); hat.add(cr);
        const bd = new THREE.Mesh(new THREE.CylinderGeometry(0.1055, 0.1055, 0.026, 32), bandM); bd.position.y = 0.022; bd.scale.set(1, 1, 1.1); hat.add(bd);
        const rf = new THREE.Group(); VM.g.children.forEach(c => { if (c.isMesh && c !== VM.flashM && c !== VM.dotM) rf.add(c.clone()); });
        rf.rotation.set(-Math.PI / 2, 0, Math.PI); P_.handR.add(rf);
        { const hd = P_.elL.children.find(c => c.isGroup); if (hd) { const fm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.012), new THREE.MeshStandardMaterial({ color: 0xe4b53a, roughness: 0.85 })); fm.position.set(0.02, -0.12, 0.03); fm.rotation.y = 0.2; hd.add(fm); } }   // the folder, in your other hand
      }
      return { r, aL: P_.shL, aR: P_.shR, head: P_.head, parts: P_ };
  }


  function animateAgent(e, dt) {
    const p = e.parts, sp = Math.hypot(e.vx, e.vz), amp = Math.min(1, sp / 3);
    e.phase += sp * dt * 2.4;
    const si = Math.floor(e.phase / Math.PI);
    if (si !== e.stepIdx) {
      e.stepIdx = si;
      if (sp > 0.8 && Math.hypot(e.x - P.x, e.z - P.z) < 26) audio.play("stepE", { pos: { x: e.x, y: 0.1, z: e.z }, vol: 0.5, rate: 0.9, jitter: 0.1 });
    }
    const s = Math.sin(e.phase), c = Math.cos(e.phase), engage = e.mode === "engage";
    p.thL.rotation.x = s * 0.7 * amp; p.thR.rotation.x = -s * 0.7 * amp;
    p.knL.rotation.x = Math.max(0, c) * 0.85 * amp; p.knR.rotation.x = Math.max(0, -c) * 0.85 * amp;
    p.hips.position.y = 0.95 + Math.abs(s) * 0.022 * amp - (engage ? 0.05 : 0);
    p.hips.rotation.x = -e.flinch * 0.32 + (engage ? 0.06 : 0);
    if (engage) {
      p.shR.rotation.set(-Math.PI / 2 - e.aimPitch - e.kick * 0.28, 0, -0.04); p.elR.rotation.x = -0.12;
      p.shL.rotation.set(-Math.PI / 2 + 0.22 - e.aimPitch, 0, 0.5); p.elL.rotation.x = -0.95;
    } else {
      p.shR.rotation.set(-s * 0.55 * amp, 0, -0.05); p.elR.rotation.x = -0.15 - 0.2 * amp;
      p.shL.rotation.set(s * 0.55 * amp, 0, 0.05); p.elL.rotation.x = -0.15 - 0.2 * amp;
    }
    p.head.rotation.y = engage ? 0 : Math.sin(t * 0.9 + e.phase) * 0.55;
    p.head.rotation.x = engage ? e.aimPitch * 0.5 : 0;
    e.kick = Math.max(0, e.kick - dt * 8); e.flinch = Math.max(0, e.flinch - dt * 4);
    e.flash -= dt; p.flash.visible = e.flash > 0;
  }

  function spawnEnemy(minDist = 18) {
    let x, z, tries = 0;
    do { if (nav) { const t0 = nav.randomTile(); x = t0.x; z = t0.z; } else { x = rnd(-H + 3, H - 3); z = rnd(-H + 3, H - 3); } tries++; }
    while ((Math.hypot(x - P.x, z - P.z) < minDist || hitsBox(x, z, 0.8) || (z < -22 && Math.abs(x) < 4) || (nav && nav.path(P.x, P.z, x, z).length < 12)) && tries < 60);
    const e = { x, z, hp: CFG.enemyHp, mode: "patrol", goal: null, shootT: rnd(0.8, 2), strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rnd(1, 2.5), yaw: 0, alive: true, phase: rnd(0, 6), kick: 0, flash: 0, flinch: 0, deadT: 0, vx: 0, vz: 0, aimPitch: 0, stepIdx: 0 };
    buildAgent(e);
    e.grp.position.set(x, 0, z); scene.add(e.grp);
    enemies.push(e);
  }
  for (let i = 0; i < 3; i++) spawnEnemy(22);


  // ---------- ragdolls ----------
  // A body that dies is turned into a few verlet points joined by rods. The rig's limbs are lifted out of the agent and follow the points,
  // so the body goes limp, falls, slides and settles. Bodies stay where they fall until the next level is loaded.
  const rags = [], _Y = new THREE.Vector3(0, 1, 0), _nY = new THREE.Vector3(0, -1, 0), _tv = new THREE.Vector3(), _h1 = new THREE.Vector3(), _h2 = new THREE.Vector3(), _h3 = new THREE.Vector3(), _h4 = new THREE.Vector3(), _hx = new THREE.Vector3(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
  function ragBuild(pts, rods, bones, floorY, vel, hit, kick) {
    const R = { pts: pts.map(([p, r]) => ({ p: p.clone(), q: p.clone(), r, w: 1 })), rods: rods.map(([a, b]) => ({ a, b, d: pts[a][0].distanceTo(pts[b][0]) })), bones, floorY, acc: 0, still: 0, asleep: false };
    const h = 1 / 60;
    R.pts.forEach(P_ => {
      const k = hit ? Math.max(0, 1 - P_.p.distanceTo(hit) / 0.9) : 0.3;
      const v = vel.clone().addScaledVector(kick, 1.6 * k + 0.25).add(new THREE.Vector3(rnd(-0.15, 0.15), rnd(0, 0.35), rnd(-0.15, 0.15)));
      P_.q.copy(P_.p).addScaledVector(v, -h);
    });
    R.pts[2].q.x += rnd(-0.012, 0.012); R.pts[2].q.z += rnd(-0.012, 0.012); R.pts[1].q.x += rnd(-0.008, 0.008); R.pts[1].q.z += rnd(-0.008, 0.008);   // a tiny push so a body that dies standing still falls over
    bones.forEach(b => levelGroup.attach(b.obj));
    rags.push(R); return R;
  }
  function ragBasis(R) { const P = R.pts; _bx.copy(P[3].p).sub(P[4].p); _by.copy(P[1].p).sub(P[0].p).normalize(); _bx.addScaledVector(_by, -_bx.dot(_by)).normalize(); _bz.crossVectors(_bx, _by); }
  // pose hold: for the first moments the limbs keep their shape relative to the torso, then let go, so a body drops instead of folding up
  // solid body parts and joints that cannot fold flat: [i, j] may not overlap; a fold [a, b, c] keeps a limb at least 35 degrees open
  function ragSolid(R, pairs, folds) {
    R.pairs = pairs.map(q => q.slice());
    folds.forEach(([a, b, c]) => { const A = R.pts[a].p, B = R.pts[b].p, C = R.pts[c].p, la = A.distanceTo(B), lb = B.distanceTo(C); R.pairs.push([a, c, Math.sqrt(la * la + lb * lb - 2 * la * lb * Math.cos(0.62))]); });
  }
  function ragSetHold(R, idx) { ragBasis(R); R.hold = { idx, loc: idx.map(i => { const d = R.pts[i].p.clone().sub(R.pts[0].p); return new THREE.Vector3(d.dot(_bx), d.dot(_by), d.dot(_bz)); }) }; R.age = 0; }
  function ragStep(R, dt) {
    if (R.asleep) return;
    const h = 1 / 60; R.acc = Math.min(0.05, R.acc + dt); let moved = 0;
    while (R.acc >= h) {
      R.acc -= h;
      for (const P_ of R.pts) {
        let vx = (P_.p.x - P_.q.x) * 0.99, vy = (P_.p.y - P_.q.y) * 0.99, vz = (P_.p.z - P_.q.z) * 0.99; const sp = Math.hypot(vx, vy, vz), cap = 0.16; if (sp > cap) { vx *= cap / sp; vy *= cap / sp; vz *= cap / sp; }   // no point moves faster than ~10 m/s
        P_.q.copy(P_.p); P_.p.x += vx; P_.p.y += vy - 9.8 * h * h; P_.p.z += vz;
      }
      for (let it = 0; it < 5; it++) {
        for (const rd of R.rods) { const pa = R.pts[rd.a], pb = R.pts[rd.b], A = pa.p, B = pb.p, dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, l = Math.hypot(dx, dy, dz) || 1e-6, c = (l - rd.d) / l, ws = pa.w + pb.w, ka = c * pa.w / ws, kb = c * pb.w / ws; A.x += dx * ka; A.y += dy * ka; A.z += dz * ka; B.x -= dx * kb; B.y -= dy * kb; B.z -= dz * kb; }   // heavier points move less
        if (R.pairs) for (const pr of R.pairs) {
          const pa = R.pts[pr[0]], pb = R.pts[pr[1]], A = pa.p, B = pb.p, dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, l = Math.hypot(dx, dy, dz) || 1e-6, m = pr[2] !== undefined ? pr[2] : (pa.r + pb.r) * 0.85;
          if (l < m) { const c = (m - l) / l, ws = pa.w + pb.w, ka = c * pa.w / ws, kb = c * pb.w / ws; A.x -= dx * ka; A.y -= dy * ka; A.z -= dz * ka; B.x += dx * kb; B.y += dy * kb; B.z += dz * kb; }
        }
        for (const P_ of R.pts) {
          const fy = R.floorY + P_.r;
          if (P_.p.y < fy) { P_.p.y = fy; P_.q.y = fy; }   // the floor: no bounce
          if (!R.noBoxes) for (const b of boxes) {   // walls and furniture
            if (P_.p.y > R.floorY + 2.2) continue;
            const ex = b.hx + P_.r, ez = b.hz + P_.r, dx = P_.p.x - b.x, dz = P_.p.z - b.z;
            if (Math.abs(dx) < ex && Math.abs(dz) < ez) { if (ex - Math.abs(dx) < ez - Math.abs(dz)) P_.p.x = b.x + Math.sign(dx || 1) * ex; else P_.p.z = b.z + Math.sign(dz || 1) * ez; }
          }
          if (obsS && obsS.play && !(obsS.puz && obsS.puz.inRoom) && R.floorY < -1) { const dx = P_.p.x - DOME.x, dz = P_.p.z - DOME.z, d = Math.hypot(dx, dz), lim = DOME.R - 0.5; if (d > lim) { P_.p.x = DOME.x + dx / d * lim; P_.p.z = DOME.z + dz / d * lim; } }
        }
      }
      if (R.hinges) {   // a knee folds the shin backward, an elbow folds the forearm forward; neither can bend the wrong way
        _hx.copy(R.pts[3].p).sub(R.pts[4].p).normalize();
        for (const hg of R.hinges) {
          const A = R.pts[hg.a].p, B = R.pts[hg.b].p, C = R.pts[hg.c].p; _h1.copy(B).sub(A); _h2.copy(C).sub(B);
          const la = _h1.length() || 1e-6, lb = _h2.length() || 1e-6; _h3.crossVectors(_h1, _h2);
          if (_h3.dot(_hx) * hg.sign < -0.05 * la * lb) { const Cq = R.pts[hg.c].q; _h1.multiplyScalar(lb / la).add(B).sub(C).multiplyScalar(0.35); const dl = _h1.length(); if (dl > 0.025) _h1.multiplyScalar(0.025 / dl); C.add(_h1); Cq.add(_h1); }   // swing the lower limb back toward straight, without adding any speed
        }
      }
      R.age = (R.age || 0) + h;
      if (R.hold && R.age < 0.45) { const k = 0.12 * (1 - R.age / 0.45); ragBasis(R); for (let i = 0; i < R.hold.idx.length; i++) { const q = R.pts[R.hold.idx[i]].p, l = R.hold.loc[i]; _h1.copy(R.pts[0].p).addScaledVector(_bx, l.x).addScaledVector(_by, l.y).addScaledVector(_bz, l.z); q.lerp(_h1, k); } }
      if (R.limits || R.neck) ragBasis(R);
      if (R.limits) for (const lm of R.limits) {   // a hip swings forward a long way, back only a little, and not far across the other leg
        const A = R.pts[lm.a].p, B = R.pts[lm.b].p; _h1.copy(B).sub(A); const L = _h1.length() || 1e-6; _h1.divideScalar(L);
        const side = Math.sign(_h4.copy(A).sub(R.pts[0].p).dot(_bx)) || 1, dy = _h1.dot(_by); if (dy > -0.08) continue;
        const pf = Math.atan2(_h1.dot(_bz) * lm.fwd, -dy), ps = Math.atan2(_h1.dot(_bx) * side, -dy), cf = clamp(pf, -lm.maxB, lm.maxF), cs = clamp(ps, -lm.maxI, lm.maxO);
        if (cf !== pf || cs !== ps) { _h2.set(0, 0, 0).addScaledVector(_bx, Math.tan(cs) * side).addScaledVector(_by, -1).addScaledVector(_bz, Math.tan(cf) * lm.fwd).normalize().multiplyScalar(L).add(A).sub(B).multiplyScalar(0.35); const dl = _h2.length(); if (dl > 0.03) _h2.multiplyScalar(0.03 / dl); B.add(_h2); R.pts[lm.b].q.add(_h2); }
      }
      if (R.neck) { const N = R.pts[1].p, Hd = R.pts[2].p; _h1.copy(Hd).sub(N); const L = _h1.length() || 1e-6; _h1.divideScalar(L); const c = clamp(_h1.dot(_by), -1, 1), ang = Math.acos(c);
        if (ang > R.neck) { _h2.copy(_h1).addScaledVector(_by, -c); _h2.divideScalar(_h2.length() || 1e-6).multiplyScalar(Math.sin(R.neck)).addScaledVector(_by, Math.cos(R.neck)).multiplyScalar(L).add(N).sub(Hd).multiplyScalar(0.35); const dl = _h2.length(); if (dl > 0.03) _h2.multiplyScalar(0.03 / dl); Hd.add(_h2); R.pts[2].q.add(_h2); } }
      for (const P_ of R.pts) {   // sliding friction on the floor: a body slides, slows and stops instead of sticking where it lands
        if (P_.p.y > R.floorY + P_.r + 0.006) continue;
        const vx = P_.p.x - P_.q.x, vz = P_.p.z - P_.q.z, sp = Math.hypot(vx, vz), dec = 0.0017;
        if (sp <= dec) { P_.q.x = P_.p.x; P_.q.z = P_.p.z; } else { const k = (sp - dec) / sp; P_.q.x = P_.p.x - vx * k; P_.q.z = P_.p.z - vz * k; }
      }
      for (const P_ of R.pts) moved = Math.max(moved, Math.abs(P_.p.x - P_.q.x) + Math.abs(P_.p.y - P_.q.y) + Math.abs(P_.p.z - P_.q.z));
    }
    const P = R.pts, v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
    for (const b of R.bones) {
      const o = b.obj;
      if (b.kind === "down" || b.kind === "up") { o.position.copy(P[b.a].p); v1.copy(P[b.b].p).sub(P[b.a].p).normalize(); o.quaternion.setFromUnitVectors(b.kind === "down" ? _nY : _Y, v1); }
      else if (b.kind === "upAt") { o.position.copy(P[b.b].p); v1.copy(P[b.b].p).sub(P[b.a].p).normalize(); o.quaternion.setFromUnitVectors(_Y, v1); }
      else if (b.kind === "mid") { o.position.copy(P[b.a].p).add(P[b.b].p).multiplyScalar(0.5); v1.copy(P[b.b].p).sub(P[b.a].p).normalize(); o.quaternion.setFromUnitVectors(_Y, v1); }
      else if (b.kind === "torso") {   // pelvis -> neck is up, the shoulders give the side
        const up = v1.copy(P[b.b].p).sub(P[b.a].p).normalize(), x = v2.copy(P[b.c].p).sub(P[b.d].p); x.addScaledVector(up, -x.dot(up)).normalize();
        const z = new THREE.Vector3().crossVectors(x, up); b.obj.position.copy(P[b.a].p); b.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up.clone(), z)); b.up = up.clone();
      } else if (b.kind === "head") {   // the head swings away from the torso's up
        const torso = R.bones.find(q => q.kind === "torso"); o.position.copy(P[b.a].p); v1.copy(P[b.b].p).sub(P[b.a].p).normalize();
        o.quaternion.setFromUnitVectors(torso.up || _Y, v1).multiply(torso.obj.quaternion);
      }
    }
    const lying = R.pts[0].p.y < R.floorY + 0.5 || R.age > 4;   // a body may only go to sleep once it is down (or after a few seconds)
    if (moved < 0.006 && R.age > 1 && lying) { R.still += dt; if (R.still > 0.5) R.asleep = true; } else R.still = 0;
  }
  function stepRags(dt) { for (const R of rags) ragStep(R, dt); if (obsS && obsS.ops) for (const o of obsS.ops) if (o.t.rag) syncOp(o); }
  function ragdollAgent(e, dir, hit) {
    if (e.rag) return; const A = e.parts, hips = A.hips; e.grp.updateMatrixWorld(true);
    const W = (o, x, y, z) => o.localToWorld(new THREE.Vector3(x, y, z));
    const pts = [[W(hips, 0, 0, 0), 0.17], [W(hips, 0, 0.8, 0), 0.13], [W(A.head, 0, 0.2, 0), 0.13], [W(hips, 0.29, 0.6, 0), 0.1], [W(hips, -0.29, 0.6, 0), 0.1],
      [W(A.elL, 0, 0, 0), 0.065], [W(A.elL, 0, -0.33, 0), 0.06], [W(A.elR, 0, 0, 0), 0.065], [W(A.elR, 0, -0.33, 0), 0.06],
      [W(hips, 0.1, 0, 0), 0.1], [W(hips, -0.1, 0, 0), 0.1], [W(A.knL, 0, 0, 0), 0.085], [W(A.knL, 0, -0.47, 0), 0.06], [W(A.knR, 0, 0, 0), 0.085], [W(A.knR, 0, -0.47, 0), 0.06]];
    const rods = [[0, 1], [0, 3], [0, 4], [1, 3], [1, 4], [3, 4], [0, 9], [0, 10], [9, 10], [1, 9], [1, 10], [1, 2], [2, 3], [2, 4], [3, 5], [5, 6], [4, 7], [7, 8], [9, 11], [11, 12], [10, 13], [13, 14]];
    const bones = [{ obj: hips, kind: "torso", a: 0, b: 1, c: 3, d: 4 }, { obj: A.head, kind: "head", a: 1, b: 2 }, { obj: A.shL ? A.shL : null, kind: "down", a: 3, b: 5 }, { obj: A.elL, kind: "down", a: 5, b: 6 },
      { obj: A.shR, kind: "down", a: 4, b: 7 }, { obj: A.elR, kind: "down", a: 7, b: 8 }, { obj: A.thL, kind: "down", a: 9, b: 11 }, { obj: A.knL, kind: "down", a: 11, b: 12 }, { obj: A.thR, kind: "down", a: 10, b: 13 }, { obj: A.knR, kind: "down", a: 13, b: 14 }].filter(b => b.obj);
    const vel = new THREE.Vector3(e.vx || 0, 0, e.vz || 0).multiplyScalar(0.7);
    A.flash.visible = false; e.lens.material.color.setRGB(0.04, 0.04, 0.04); const hinges = [{ a: 9, b: 11, c: 12, sign: 1 }, { a: 10, b: 13, c: 14, sign: 1 }, { a: 3, b: 5, c: 6, sign: -1 }, { a: 4, b: 7, c: 8, sign: -1 }]; e.rag = ragBuild(pts, rods, bones, e.floorY !== undefined ? e.floorY : groundY, vel, hit || null, dir ? dir.clone().setY(0.15).normalize() : new THREE.Vector3(0, 0, -1));
    const WT = [0.32, 0.4, 0.75, 0.5, 0.5, 1.2, 1.4, 1.2, 1.4, 0.5, 0.5, 1, 1.3, 1, 1.3]; e.rag.pts.forEach((q, i) => (q.w = WT[i]));
    ragSolid(e.rag, [[6, 0], [8, 0], [6, 9], [8, 10], [6, 1], [8, 1], [5, 0], [7, 0], [5, 9], [7, 10], [11, 0], [13, 0], [11, 1], [13, 1], [12, 0], [14, 0], [11, 13], [12, 14], [11, 14], [12, 13], [5, 7], [6, 8], [2, 0], [6, 2], [8, 2], [5, 4], [7, 3], [2, 3], [2, 4]], [[3, 5, 6], [4, 7, 8], [9, 11, 12], [10, 13, 14]]);
    e.rag.hinges = hinges; e.rag.neck = 1.1; e.rag.limits = [{ a: 9, b: 11, fwd: 1, maxB: 0.6, maxF: 1.5, maxO: 0.9, maxI: 0.35 }, { a: 10, b: 13, fwd: 1, maxB: 0.6, maxF: 1.5, maxO: 0.9, maxI: 0.35 }]; ragSetHold(e.rag, [2, 5, 6, 7, 8, 11, 12, 13, 14]);
  }
  function ragdollTech(t, dir, hit) {
    if (t.rag) return; const o = t.op; o.og.updateMatrixWorld(true);
    const W = (x, y, z) => o.og.localToWorld(new THREE.Vector3(x, y, z)), fy = o.og.getWorldPosition(new THREE.Vector3()).y;
    // 0 pelvis, 1 neck, 2 head, 3/4 shoulders, 5/6 hands, 7/8 hips, 9/10 knees, 11/12 feet (a tech sits, so the knees start bent)
    const pts = [[W(0, 0.62, 0.03), 0.17], [W(0, 1.14, 0), 0.13], [W(0, 1.3, -0.01), 0.13], [W(0.25, 0.95, 0.03), 0.1], [W(-0.25, 0.95, 0.03), 0.1], [W(0.25, 1.03, -0.44), 0.06], [W(-0.25, 1.03, -0.44), 0.06],
      [W(0.1, 0.54, 0.05), 0.1], [W(-0.1, 0.54, 0.05), 0.1], [W(0.1, 0.5, -0.42), 0.085], [W(-0.1, 0.5, -0.42), 0.085], [W(0.1, 0.1, -0.45), 0.06], [W(-0.1, 0.1, -0.45), 0.06]];
    const rods = [[0, 1], [0, 3], [0, 4], [1, 3], [1, 4], [3, 4], [1, 2], [3, 5], [4, 6], [0, 7], [0, 8], [7, 8], [1, 7], [1, 8], [7, 9], [9, 11], [8, 10], [10, 12]];
    const L = o.legs, bones = [{ obj: o.body, kind: "mid", a: 0, b: 1 }, { obj: o.hd, kind: "upAt", a: 1, b: 2 }, { obj: o.aL, kind: "mid", a: 3, b: 5 }, { obj: o.aR, kind: "mid", a: 4, b: 6 },
      { obj: L[0], kind: "mid", a: 7, b: 9 }, { obj: L[1], kind: "mid", a: 9, b: 11 }, { obj: L[2], kind: "mid", a: 8, b: 10 }, { obj: L[3], kind: "mid", a: 10, b: 12 }];
    t.rag = ragBuild(pts, rods, bones, fy, new THREE.Vector3(), hit || null, dir ? dir.clone().setY(0.15).normalize() : new THREE.Vector3(0, 0, 1)); t.rag.noBoxes = true;   // a tech starts inside the desk's footprint, so no wall pushing
    // the techs face -z, the opposite way to the agents, so "forward" flips
    const WT = [0.32, 0.4, 0.75, 0.5, 0.5, 1.4, 1.4, 0.5, 0.5, 1, 1, 1.3, 1.3]; t.rag.pts.forEach((q, i) => (q.w = WT[i]));
    ragSolid(t.rag, [[5, 0], [6, 0], [5, 7], [6, 8], [9, 0], [10, 0], [9, 1], [10, 1], [11, 0], [12, 0], [9, 10], [11, 12], [11, 10], [12, 9], [2, 0], [2, 3], [2, 4]], [[7, 9, 11], [8, 10, 12]]);
    t.rag.hinges = [{ a: 7, b: 9, c: 11, sign: -1 }, { a: 8, b: 10, c: 12, sign: -1 }]; t.rag.neck = 1.1;
    t.rag.limits = [{ a: 7, b: 9, fwd: -1, maxB: 0.6, maxF: 1.5, maxO: 0.9, maxI: 0.35 }, { a: 8, b: 10, fwd: -1, maxB: 0.6, maxF: 1.5, maxO: 0.9, maxI: 0.35 }];
    ragSetHold(t.rag, [2, 5, 6, 9, 10, 11, 12]);
  }


  // ---------- collision ----------
  function hitsBox(x, z, r) {
    for (const b of boxes) {
      const cx = clamp(x, b.x - b.hx, b.x + b.hx), cz = clamp(z, b.z - b.hz, b.z + b.hz);
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    }
    return false;
  }
  function resolve(o, r) {
    if (obsS && obsS.play) {
      if (obsS.puz && obsS.puz.inRoom) {   // the control room: four walls, and the elevator once it is open
        o.x = clamp(o.x, -9.4, 9.4);
        if (obsS.puz.elevOpen && o.x > -0.2 && o.x < 1.2 && o.z > 12.0) { o.z = Math.min(o.z, 15.6); if (o.z > 12.9) o.x = clamp(o.x, -0.4, 1.4); } else o.z = clamp(o.z, 0.7, 12.5);
      }
      else { const dx = o.x - DOME.x, dz = o.z - DOME.z, d = Math.hypot(dx, dz), lim = DOME.R - 0.9 - r; if (d > lim) { o.x = DOME.x + dx / d * lim; o.z = DOME.z + dz / d * lim; } return; }   // the dome room is a round floor with a wall
    }
    if (!infiniteWorld) { const HH = f4 ? f4.half : H; o.x = clamp(o.x, -HH + r + 0.5, HH - r - 0.5); o.z = clamp(o.z, -HH + r + 0.5, HH - r - 0.5); }
    for (const b of boxes) {
      const cx = clamp(o.x, b.x - b.hx, b.x + b.hx), cz = clamp(o.z, b.z - b.hz, b.z + b.hz);
      const dx = o.x - cx, dz = o.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-6) { const d = Math.sqrt(d2), k = (r - d) / d; o.x += dx * k; o.z += dz * k; }
        else o.x += r;
      }
    }
  }

  // ---------- fx ----------
  const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  // Impacts. Bright colours throw sparks: thin streaks that start white hot, cool to their colour, drag, fall and skip off the floor.
  // Dull ones throw tumbling chips. A real hit also leaves a puff of dust hanging.
  const sparkLineG = (() => { const g = new THREE.CylinderGeometry(0.5, 0.05, 1, 5, 1, true); g.rotateX(Math.PI / 2); return g; })(), chipG = new THREE.TetrahedronGeometry(0.04);
  const dustTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
    for (let i = 0; i < 26; i++) { const px = 64 + (Math.random() - 0.5) * 54, py = 64 + (Math.random() - 0.5) * 54, r = 14 + Math.random() * 24, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, "rgba(255,255,255,.2)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
    return new THREE.CanvasTexture(c); })();
  const HOT = new THREE.Color(5, 4.2, 3), _sd = new THREE.Vector3(), _sz = new THREE.Vector3(0, 0, 1);
  function burst(pos, color, n, speed = 4) {
    const base = new THREE.Color(color), bright = Math.max(base.r, base.g, base.b) > 0.55;
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-0.5, 1.2), rnd(-1, 1)).normalize().multiplyScalar(speed * Math.pow(rnd(0.15, 1), 0.7) * (bright ? 1.5 : 0.9)), life = rnd(0.2, bright ? 0.7 : 1.1);
      const m = bright ? new THREE.Mesh(sparkLineG, new THREE.MeshBasicMaterial({ color: HOT.clone(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
        : new THREE.Mesh(chipG, new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(rnd(0.6, 1.3)), transparent: true }));
      m.position.copy(pos); m.scale.setScalar(bright ? 0.001 : rnd(0.5, 1.5)); scene.add(m);
      fx.push({ m, v, life, max: life, spark: bright ? { c: base.clone().multiplyScalar(2), w: rnd(0.008, 0.018) } : null, spin: bright ? null : new THREE.Vector3(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), g: bright ? 7 : 11, drag: bright ? 3.2 : 1.2 });
    }
    if (n >= 4 && !settings.calmFx) for (let i = 0; i < Math.min(3, 1 + (n >> 4)); i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: base.clone().lerp(new THREE.Color(0x8a8f92), 0.8), transparent: true, depthWrite: false, opacity: 0, rotation: rnd(0, 6.28) }));
      m.position.copy(pos); scene.add(m); const life = rnd(0.6, 1.2); fx.push({ m, v: new THREE.Vector3(rnd(-0.5, 0.5), rnd(0.1, 0.6), rnd(-0.5, 0.5)), life, max: life, smoke: rnd(0.5, 1.1), g: -0.25, drag: 2 });
    }
  }
  const RAY_R = 0.07;   // the same width as the core of Null's beam, and the same width the shot hits with
  // ---------- radio / hud ----------
  // The boss: General Thorne, watching through the building's cameras. Her lines are subtitles like everyone else's. His replies are subtitle
  // lines too; he never speaks to her, like the keycard demand. Where the order is wrong, his reply hesitates.
  const BOSS = "GENERAL THORNE";
  function say(text) {
    audio.play("radio", { bypass: true, vol: 0.5 });
    setSub(BOSS, text);
  }
  let scriptT = [];
  function cancelLines() { scriptT.forEach(clearTimeout); scriptT = []; simLineT.forEach(clearTimeout); simLineT = []; clearTimeout(subWait); subWait = 0; setSub(null); audio.talk(""); }   // every pending line, and the voice that is speaking
  function script(steps) {   // [[ms, "GEN" | "YOU", text], ...]
    steps.forEach(([ms, who, text]) => scriptT.push(setTimeout(() => {
      if (who === "GEN") { say(text); return; }
      setSub(who, text);
    }, ms)));
  }
  function brief(F, wait) { scriptT.forEach(clearTimeout); scriptT = []; script([[wait, "GEN", F.brief], ...(F.talk || []).map(([ms, w, t]) => [wait + ms, w, t])]); }
  let objShown = "";
  function setObj() {
    const txt = FLOORS[floorIdx].obj();
    if (txt !== objShown) { objShown = txt; el.obj.textContent = txt; }
  }


  function showDeathCard() {
    showCard("Down", "");
    el.cardBtns.innerHTML = '<button data-act="retry">Retry</button><button data-act="quit">Give up</button>';
  }
  // Retry rebuilds this floor from scratch (progress resets). Give up returns to the home screen.
  // Test helper: jump straight to any floor.
  function skipToFloor(i, relock) {
    if (!(i >= 0 && i < FLOORS.length)) return;
    if (i !== floorIdx) run.voidRun();   // restarting the floor you are on is only a retry
    if (cut.on) finishCutscene();
    if (padOpen) closePad();
    el.card.classList.remove("show"); el.cardBtns.innerHTML = "";
    P.alive = true; P.won = false; hurtV = 0;
    loadFloor(i);
    if (relock && document.pointerLockElement !== canvas) canvas.requestPointerLock();
  }
  // Test shortcut: Shift+> while already in the mansion drops you inside the office with the stun gun and visor already yours.
  function toOffice() {
    run.voidRun();
    const S4 = f4; S4.has = true; S4.visor = true; SG.g.visible = true; S4.gunProp.visible = false; document.body.classList.add("stun", "visor");
    interactables.forEach(it => { if (it.kind === "stun" || it.kind === "visor") it.active = false; });
    S4.said.room = S4.said.door = true; P.x = 0; P.z = -29.4; P.yaw = 0; P.pitch = -0.05; P.vx = P.vz = 0;
  }
  addEventListener("keydown", e => { if (!e.repeat) skipHold.peek = performance.now(); });
  addEventListener("keydown", e => {   // Shift+< previous floor, Shift+> next (nothing past either end), Shift+R restart this floor
    if (!e.shiftKey || e.repeat) return;
    if (e.code === "KeyR") { skipToFloor(floorIdx, true); return; }
    const mi = FLOORS.findIndex(F => F.mansion);
    if (e.code === "Period" && floorIdx === mi && f4 && !(f4.has && f4.visor && P.z < -20)) { toOffice(); return; }
    if (e.code !== "Comma" && e.code !== "Period") return;
    const to = floorIdx + (e.code === "Period" ? 1 : -1);
    if (to >= 0 && to < FLOORS.length) skipToFloor(to, true);
  });
  function retryFloor() {
    if (obsS && obsS.play && obsS.puz && !obsS.puz.ended) { retryDome(); return; }   // a failed dome run restarts at the dome, not the whole cutscene
    el.card.classList.remove("show"); el.cardBtns.innerHTML = "";
    P.alive = true; P.won = false; lowWarned = false; hurtV = 0;
    loadFloor(floorIdx);
    canvas.requestPointerLock();
  }
  function showCard(title, sub) {
    el.cardT.textContent = title; el.cardP.textContent = sub; el.cardBtns.innerHTML = ""; el.card.classList.add("show");
  }
  let lowWarned = false;

  function damagePlayer(d) {
    if (!P.alive) return;
    rumble(0.9, 0.5, 240); if (d > 0) run.hit(); P.hp = Math.max(0, P.hp - d); hurtV = 1; audio.play("hurt", { vol: 0.9 });
    el.hurt.style.opacity = settings.reduceFlash ? "0.45" : "1"; setTimeout(() => (el.hurt.style.opacity = "0"), settings.reduceFlash ? 260 : 120);
    if (P.hp < 30 && !lowWarned) { lowWarned = true; say("You're hit. Get behind steel. I can see it on the camera."); }
    if (P.hp <= 0) {
      P.alive = false; document.exitPointerLock(); audio.stopMusic(2.5);
      startDeath();
    }
  }

  // Death: the legs go and he drops onto his knees, the blaster slips from his hand, then he topples onto his side.
  function startDeath() {
    run.death(floorIdx);
    mouseDown = false; adsHeld = false;
    cancelLines(); death = { t: 0, card: false, gun: false, yaw: P.yaw, pitch: P.pitch, x: P.x, y: P.y + domeOff, z: P.z, knee: false, hit: false, gv: new THREE.Vector3(), gs: new THREE.Vector3(), rest: false, bounced: false };
  }
  const ease2 = k => k * k * (3 - 2 * k);
  function updateDeath(dt) {
    const D = death; D.t += dt; const t = D.t;
    const fx_ = -Math.sin(D.yaw), fz_ = -Math.cos(D.yaw), rx_ = Math.cos(D.yaw), rz_ = -Math.sin(D.yaw);
    // 1. buckle onto the knees (0 - 0.9 s), accelerating like a real drop.
    const k1 = clamp(t / 0.6, 0, 1), a1 = k1 * k1;
    // 2. hang on the knees, swaying (0.9 - 1.5 s), then 3. topple to the right (1.5 - 2.6 s).
    const k2 = clamp((t - 0.95) / 0.38, 0, 1), k2f = k2 * k2 * k2;   // a hard, fast topple
    let y = CFG.eye + (0.8 - CFG.eye) * a1 + (0.2 - 0.8) * k2f;
    const fwd = 0.38 * a1 + 0.1 * k2, side = -0.55 * k2f;
    const sway = (t > 0.6 && t < 0.95) ? Math.sin((t - 0.6) * 9) * 0.03 * (1 - k2) : 0;
    let pitch = D.pitch + (-0.42 - D.pitch) * a1 + (0.0 - -0.42) * k2 * 0.7;
    const roll = 1.42 * k2f + sway * 2;
    if (t > 0.6 && !D.knee) { D.knee = true; rumble(0.8, 0.5, 280); audio.play("land", { bypass: true, vol: 0.9 }); audio.play("impact", { bypass: true, vol: 0.4 }); hurtV = 1; }
    if (D.knee && t < 0.85) { const b = Math.sin((t - 0.6) / 0.25 * Math.PI); y += b * 0.07; pitch -= b * 0.08; }
    if (k2 >= 1 && !D.hit) { D.hit = true; rumble(1, 0.8, 450); audio.play("impact", { bypass: true, vol: 0.7 }); audio.play("land", { bypass: true, vol: 0.7 }); }
    camera.position.set(D.x + fx_ * fwd + rx_ * side, D.y + y, D.z + fz_ * fwd + rz_ * side);
    camera.rotation.set(pitch, D.yaw, roll + rollOff());
    // The body hits the floor: a hard jolt that dies away fast.
    if (D.hit) { const s = Math.exp(-(t - 1.33) * 6.5); camera.position.x += rnd(-1, 1) * 0.09 * s; camera.position.y += rnd(-1, 1) * 0.09 * s; camera.position.z += rnd(-1, 1) * 0.09 * s; camera.rotation.x += rnd(-1, 1) * 0.07 * s; camera.rotation.y += rnd(-1, 1) * 0.05 * s; camera.rotation.z += rnd(-1, 1) * 0.08 * s; }
    camera.fov += (68 - camera.fov) * (1 - Math.exp(-3 * dt)); camera.updateProjectionMatrix();
    hurtV = Math.max(hurtV, 0.35 + 0.25 * k2);
    // The blaster: held until the knees give, then it drops out of the hand and clatters across the floor.
    if (!D.gun && t > 0.35) {
      D.gun = true; scene.attach(VM.g); VM.g.visible = true; VM.arms.R.root.visible = VM.arms.L.root.visible = false;   // the blaster falls alone; the hands that held it go with the view
      D.gv.set(fx_ * 1.1 - rx_ * 0.9, 1.2, fz_ * 1.1 - rz_ * 0.9); D.gs.set(rnd(-5, 5), rnd(-2, 2), rnd(-6, 6));
    }
    if (D.gun && !D.rest) {
      const g = VM.g, floorY = D.y + 0.06;
      D.gv.y -= 11 * dt; g.position.addScaledVector(D.gv, dt);
      g.rotation.x += D.gs.x * dt; g.rotation.y += D.gs.y * dt; g.rotation.z += D.gs.z * dt;
      if (g.position.y <= floorY) {
        g.position.y = floorY;
        if (!D.bounced && D.gv.y < -1.5) { D.bounced = true; D.gv.y *= -0.32; D.gv.x *= 0.5; D.gv.z *= 0.5; D.gs.multiplyScalar(0.5); audio.play("land", { pos: g.position, vol: 0.8 }); audio.play("key", { pos: g.position, vol: 0.6 }); }
        else { D.rest = true; g.rotation.x = 0; g.rotation.z = Math.PI / 2; audio.play("key", { pos: g.position, vol: 0.4 }); }
      }
    }
    if (!D.card && t > 2.4) { D.card = true; showDeathCard(); }
  }

  function killNode(n) {
    n.alive = false; audio.play("nodeDie", { pos: n.mesh.position });
    n.mesh.material.emissiveIntensity = 0; n.mesh.material.emissive.set(0x300000);
    n.light.color.set(0xd1202f); n.light.intensity = 3;
    explodeNode(n);
    const left = nodes.filter(x => x.alive).length;
    setObj();
    if (left === 2) say("One core down. I can see them closing on you.");
    if (left === 1) script([[0, "GEN", "Two down. They are all coming for you now. Do not leave any of them breathing."], [4800, "YOU", "...Yes, General."]]);
    if (left > 0) for (let i = 0; i < 3; i++) spawnEnemy(14);
    enemies.forEach(e => { if (e.alive) e.mode = "engage"; });
    if (left === 0) { startBlackout(); script([[0, "GEN", "All three dark. Clear the floor, then take the lift. That is exactly how I would have taken it apart."], [5600, "YOU", "Affirmative."]]); }
  }

  // A core going up: fireball, shockwave ring, sparks and a hot flash of light.
  const blastGeo = new THREE.SphereGeometry(1, 20, 14), ringGeo = new THREE.TorusGeometry(1, 0.06, 8, 48);
  function explodeNode(n) {
    rumble(0.9, 0.7, 420);
    const p = n.mesh.position.clone().setY(1.4);
    burst(p, 0x5dff9a, 46, 9); burst(p, 0xffb347, 30, 11); burst(p, 0xffffff, 12, 14);
    const ball = new THREE.Mesh(blastGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.2, 0.5), transparent: true, opacity: 1, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    ball.position.copy(p); scene.add(ball);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 3, 1.6), transparent: true, opacity: 1, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.copy(p).setY(0.3); ring.rotation.x = Math.PI / 2; scene.add(ring);
    const l = new THREE.PointLight(0xffa640, 120, 22, 1.4); l.position.copy(p); scene.add(l);
    blasts.push({ m: ball, t: 0, dur: 0.7, kind: "ball", l }, { m: ring, t: 0, dur: 0.9, kind: "ring" });
    const d = Math.hypot(P.x - n.x, P.z - n.z);
    flash("#ffd9a0", clamp(0.5 - d * 0.02, 0.12, 0.45), 260);
  }
  function updateBlasts(dt) {
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i]; b.t += dt; const k = clamp(b.t / b.dur, 0, 1), e = 1 - (1 - k) * (1 - k);
      const z = b.sz || 1;
      const soft = settings.reduceFlash ? 0.3 : 1;   // comfort: the burst of light from an impact is dimmed
      if (b.kind === "ball") { b.m.scale.setScalar((0.4 + 3.6 * e) * z); b.m.material.opacity = (1 - k) ** 1.6 * soft; if (b.l) b.l.intensity = 120 * (1 - k) ** 2 * soft; }
      else { b.m.scale.setScalar((0.8 + 9 * e) * z); b.m.material.opacity = (1 - k) ** 1.4 * soft; }
      if (k >= 1) { scene.remove(b.m); b.m.material.dispose(); if (b.l) scene.remove(b.l); blasts.splice(i, 1); }
    }
  }

  // The last core dies and the room loses power. The lift keeps its own light, so it is the only thing glowing.
  function startBlackout() {
    if (blackout || floorIdx !== 0) return;
    blackout = { t: 0, dur: 4.4, sp: 0, zz: 0, base: f0Lights.map(l => l.intensity), fog: scene.fog.density };
    audio.play("powerDown", { bypass: true, vol: 0.9 });
  }
  const hash1 = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const sparkHot = new THREE.Color(4, 2.4, 0.7), sparkWhite = new THREE.Color(4, 4, 3.4);
  function updateBlackout(dt) {
    if (!blackout) return;
    const B = blackout; B.t += dt; const t = B.t;
    // Phase 1 (0-2.8 s): the grid stutters, each step a random level, dimmer and rarer as it fails.
    // Phase 2 (2.8-4.4 s): one last weak surge, then it sags to black.
    let keep;
    if (t < 2.8) {
      const k = t / 2.8, step = Math.floor(t / 0.06), r = hash1(step), on = r < 0.9 - 0.65 * k;
      keep = on ? (0.55 + 0.45 * hash1(step + 91)) * (1 - 0.35 * k) : 0.02 + 0.1 * hash1(step + 7);
    } else {
      const k = clamp((t - 2.8) / 1.6, 0, 1), surge = t < 3.15 ? 0.55 : 0;
      keep = Math.max(surge * (1 - (t - 2.8) / 0.35), 0.35 * (1 - k) ** 2.4 * (0.75 + 0.25 * Math.sin(t * 40)));
    }
    keep = clamp(keep, 0, 1);
    f0Lights.forEach((l, i) => { l.intensity = B.base[i] * (l.isHemisphereLight ? Math.max(keep, 0.12) : keep); });
    rackMats.forEach((m, i) => { const jit = t < 3.6 ? 0.5 + 0.5 * hash1(Math.floor(t * 18) + i * 13) : 1; m.emissiveIntensity = 1.8 * keep * jit * (t > 3.6 ? 0.6 : 1); });
    f0Glow.forEach(o => { if (o.c) o.m.color.copy(o.c).multiplyScalar(keep); else o.m.emissiveIntensity = o.e * keep; });
    scene.environmentIntensity = 0.02 + 0.2 * keep;
    scene.fog.density = B.fog * (1 - 0.35 * clamp(t / 4, 0, 1));
    // Sparks spit out of the server towers, thickest while the power is failing.
    if (t < 4.0 && f0Racks.length) {
      const rate = t < 2.8 ? 6 + 10 * (t / 2.8) : 16 * (1 - (t - 2.8) / 1.2);
      B.sp += rate * dt;
      while (B.sp >= 1) {
        B.sp -= 1;
        const rk = f0Racks[Math.floor(Math.random() * f0Racks.length)], side = Math.random() < 0.5 ? -1 : 1;
        const pos = new THREE.Vector3(rk.cx + rnd(-rk.len / 2, rk.len / 2), rnd(0.5, rk.h - 0.2), rk.z + side * 0.6);
        burst(pos, sparkHot, 7, 4.5); if (Math.random() < 0.5) burst(pos, sparkWhite, 3, 6);
        if (t - B.zz > 0.16 && Math.random() < 0.5) { B.zz = t; audio.play("zap", { pos, vol: 0.35 }); }
      }
    }
  }

  // ---------- input ----------
  addEventListener("keydown", e => {
    if (lift && lift.riding && e.code !== "KeyM" && e.code !== "KeyR") return;
    if (desk.on) { deskKey(e); return; }
    if (padOpen) {
      if (/^Digit\d$/.test(e.code)) padKey(e.code.slice(5)); else if (/^Numpad\d$/.test(e.code)) padKey(e.code.slice(6));
      else if (e.code === "Backspace") { padBuf = ""; renderPad(); } else if (e.code === "Escape") closePad(true);
      return;
    }
    keys[e.code] = true;
    if (e.code === "KeyE" && !e.repeat && !cut.on && P.alive) useKey();
    if (e.code === "KeyM" && !e.repeat) toast(audio.toggleMute() ? "Sound off" : "Sound on");
    if (e.code === "KeyQ" && P.alive) toggleBT();
    if (document.getElementById("saveask")) return; if (e.code === "KeyR" && !e.shiftKey && !P.alive && (!death || death.card)) retryFloor(); else if (e.code === "KeyR" && !e.shiftKey && P.won && !document.getElementById("results")) location.reload();
  });
  addEventListener("keyup", e => (keys[e.code] = false));
  addEventListener("mousemove", e => {
    if (!locked) return;
    const sens = 0.0034 * (1 - 0.3 * P.ads) * (P.onT ? 1 - 0.3 * P.ads : 1) * settings.mouseSens;   // aiming slows the look only as much as the zoom narrows the view, and a little more with an enemy under the dot
    if (lookLock) return;
    const fl = flipped ? -1 : 1; P.yaw -= fl * e.movementX * sens; P.pitch = clamp(P.pitch - fl * (settings.invertY ? -1 : 1) * e.movementY * sens, -1.45, 1.45);
  });
  let mouseDown = false, adsHeld = false;   // aim is hold-only: released the moment the button is
  addEventListener("mousedown", e => {
    if (e.target.closest && e.target.closest("#gear, #stg")) return;   // the settings button and panel: a plain click, no pointer lock
    if (e.button === 0 && !locked && P.alive && !P.won && !cut.on && !padOpen && !desk.on && !(lift && lift.riding) && !el.card.classList.contains("show")) canvas.requestPointerLock();
    if (e.button === 0 && locked && !(lift && lift.riding)) mouseDown = true; if (e.button === 2 && locked) adsHeld = settings.toggleAim ? !adsHeld : true; });
  addEventListener("mousemove", e => { if (desk.on) seatHover(e.clientX, e.clientY); });
  addEventListener("click", e => { if (desk.on && desk.mode === "seat" && !(e.target.closest && e.target.closest("#gear, #stg"))) { seatHover(e.clientX, e.clientY); seatClick(desk.hov); } });
  addEventListener("mouseup", e => { if (e.button === 0) mouseDown = false; if (e.button === 2 && !settings.toggleAim) adsHeld = false; });
  addEventListener("contextmenu", e => e.preventDefault());
  addEventListener("blur", () => { adsHeld = false; mouseDown = false; });
  el.card.addEventListener("click", e => {
    const act = e.target.closest("button") && e.target.closest("button").dataset.act;
    if (act === "retry") { retryFloor(); return; }
    if (act === "quit") { run.leave(() => location.reload()); return; }
    audio.init(); if (P.alive && !P.won) canvas.requestPointerLock(); });
  document.addEventListener("pointerlockchange", () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) { adsHeld = false; mouseDown = false; }
    if (locked) el.card.classList.remove("show");
    if (locked && !briefed) { briefed = true; brief(FLOORS[0], 900); }
  });
  $("gear").addEventListener("click", e => {
    e.stopPropagation(); const wasLocked = locked; document.exitPointerLock();
    openSettings(() => { if (wasLocked && !tc.on && !gp.on && P.alive && !el.card.classList.contains("show")) canvas.requestPointerLock(); });
  });
  function toggleBT() {
    if (P.bulletTime) { P.bulletTime = false; audio.play("slowOut", { bypass: true }); }
    else if (P.bt >= CFG.btMin) { P.bulletTime = true; audio.play("slowIn", { bypass: true }); }
  }


  // ---------- gamepad (PS5 DualSense and other standard pads) ----------
  // Left stick moves, right stick looks, R2 fires, L2 aims, L1 bullet time, Cross jumps, Square interacts,
  // Circle or L3 sprints. Menus: D-pad or stick, Cross to pick. Haptics through the pad's rumble motors.
  const gp = { on: false, pad: null, prev: [], lx: 0, lz: 0, rx: 0, ry: 0, menu: 0, pk: 0, sl: false, sr: false, su: false, sd: false, rumT: 0 };
  const GP_DZ = 0.17, gpDz = v => (Math.abs(v) < GP_DZ ? 0 : (v - Math.sign(v) * GP_DZ) / (1 - GP_DZ));
  function rumble(strong, weak, ms) {
    const p = gp.pad; if (!p || !settings.rumble) return;
    const a = p.vibrationActuator; if (!a || !a.playEffect) return;
    try { a.playEffect("dual-rumble", { startDelay: 0, duration: ms, weakMagnitude: clamp(weak, 0, 1), strongMagnitude: clamp(strong, 0, 1) }); } catch (e) {}
  }
  function gpFocus(list, idx) { list.forEach((b, i) => b.classList.toggle("gpfocus", i === idx)); }
  function pollGamepad(real) {
    const list = navigator.getGamepads ? navigator.getGamepads() : []; let p = null;
    // the pad in use is the one being touched; before that, any pad whose layout looks like a controller, then any pad at all
    for (const q of list) if (q && q.connected && (q.buttons.some(b => b.pressed) || Math.hypot(q.axes[0] || 0, q.axes[1] || 0) > 0.5)) { gp.id = q.index; break; }
    for (const q of list) if (q && q.connected && q.index === gp.id) { p = q; break; }
    if (!p) for (const q of list) if (q && q.connected) { p = q; break; }
    gp.pad = p;
    if (!p) { gp.lx = gp.lz = gp.rx = gp.ry = 0; return; }
    const cur = p.buttons.map(b => b.pressed || b.value > 0.5), ax = p.axes;
    // first look at this pad: take its resting state as the baseline, so a button still held from the title screen is not a new press
    if (!gp.seen) { gp.seen = true; gp.prev = window.__padSeen ? cur.slice() : cur.map(() => false); gp.sl = gp.sr = gp.su = gp.sd = false; gp.lx = gp.lz = gp.rx = gp.ry = 0; return; }
    const edge = i => cur[i] && !gp.prev[i];
    const sx = ax[0] || 0, sy = ax[1] || 0;
    const stickL = sx < -0.6, stickR = sx > 0.6, stickU = sy < -0.6, stickD = sy > 0.6;
    const anyEdge = cur.some((c, i) => c && !gp.prev[i]) || Math.hypot(sx, sy) > 0.6 || Math.hypot(ax[2] || 0, ax[3] || 0) > 0.6;
    if (anyEdge && !gp.on) { gp.on = true; document.body.classList.add("gp"); audio.init(); }
    const nl = (cur[14] && !gp.prev[14]) || (stickL && !gp.sl), nr = (cur[15] && !gp.prev[15]) || (stickR && !gp.sr);
    const nu = (cur[12] && !gp.prev[12]) || (stickU && !gp.su), nd = (cur[13] && !gp.prev[13]) || (stickD && !gp.sd);
    gp.sl = stickL; gp.sr = stickR; gp.su = stickU; gp.sd = stickD;
    const done = () => { gp.prev = cur; };
    if (document.querySelector("#results, #saveask")) { padResults(edge, Math.abs(ax[3] || 0) > Math.abs(sy) ? ax[3] : sy); return done(); }
    // Held buttons (jump, sprint, fire, aim) follow the pad every frame, in every mode: in a menu, cutscene or lift they are
    // forced off, so a button released while one of those is up can never leave the key stuck down.
    {
      const play = gp.on && P.alive && !window.__settingsOpen && !el.card.classList.contains("show") && !padOpen && !cut.on && !(lift && lift.riding);
      const trig = i => (p.buttons[i] ? p.buttons[i].value : 0) > 0.35;
      const want = { sp: play && cur[0], sh: play && (cur[10] || cur[1]), fi: play && trig(7), ai: play && trig(6) };
      const A = gp.a || (gp.a = { sp: false, sh: false, fi: false, ai: false });
      if (want.sp !== A.sp) { A.sp = want.sp; keys.Space = want.sp; }
      if (want.sh !== A.sh) { A.sh = want.sh; keys.ShiftLeft = want.sh; }
      if (want.fi !== A.fi) { A.fi = want.fi; mouseDown = want.fi; }
      if (want.ai !== A.ai) { A.ai = want.ai; if (settings.toggleAim) { if (want.ai) adsHeld = !adsHeld; } else adsHeld = want.ai; }
    }
    gp.lx = gp.lz = gp.rx = gp.ry = 0; gp.lookX = gp.lookY = 0;
    if (window.__settingsOpen) return done();   // the settings menu reads the pad itself while it is open
    // cards: Retry / Give up, and the start prompt
    if (el.card.classList.contains("show")) {
      const btns = [...el.cardBtns.querySelectorAll("button")];
      if (btns.length) {
        if (nl) gp.menu = (gp.menu + btns.length - 1) % btns.length; if (nr) gp.menu = (gp.menu + 1) % btns.length;
        gp.menu = clamp(gp.menu, 0, btns.length - 1); gpFocus(btns, gp.menu);
        if (edge(0)) btns[gp.menu].click();
      } else if (!P.won && P.alive && !gp.hint) {
        gp.hint = true; el.cardT.textContent = "Press any button"; el.cardP.textContent = "Left stick move \u00b7 Right stick look \u00b7 R2 fire \u00b7 L2 aim \u00b7 Cross jump \u00b7 Square use \u00b7 L1 bullet time";
      }
      if (!btns.length && anyEdge) {
        if (P.won) location.reload();
        else if (P.alive) { el.card.classList.remove("show"); if (!briefed) { briefed = true; brief(FLOORS[0], 900); } }
      }
      return done();
    }
    // the keypad
    if (padOpen) {
      const keysEl = [...padEl.querySelectorAll(".keys button")];   // 1..9 then 0
      if (nl) gp.pk = Math.max(0, gp.pk - 1); if (nr) gp.pk = Math.min(keysEl.length - 1, gp.pk + 1);
      if (nu) gp.pk = gp.pk === 9 ? 7 : Math.max(0, gp.pk - 3); if (nd) gp.pk = gp.pk >= 6 ? 9 : gp.pk + 3;
      gpFocus(keysEl, gp.pk);
      if (edge(0)) keysEl[gp.pk].click();
      if (edge(1) || edge(8)) closePad(false);
      return done();
    }
    if (desk.on) {   // in the chair: the pad picks what to reach for, then the files
      if (desk.mode === "hide") { /* silent */ } else if (desk.mode === "dgrab") { if (edge(0)) driveCollect(); } else if (vid.on) { if (edge(1)) videoEnd(true); } else if (desk.mode === "doc") { if (edge(0) || edge(1)) noteClose(); }
      else if (desk.mode === "seat") { const L = hovList(); if (nu || nd) { const k = Math.max(0, L.indexOf(desk.hov)); setHov(L[(k + (nd ? 1 : -1) + L.length) % L.length]); } if (!desk.hov && L.length) setHov(L[0]); if (edge(0)) seatClick(desk.hov); if (edge(1)) tryStand(); }
      else if (desk.mode === "desktop") { if (nu) deskMove(-1); if (nd) deskMove(1); if (edge(0)) deskOpenIcon(desk.sel); if (edge(1)) deskBack(); }
      return done();
    }
    keysEl_clear();
    if (cut.on) return done();   // skipping is a hold, handled in skipTick
    if (lift && lift.riding) return done();
    // play
    if (P.alive && gp.on) {
      gp.lx = gpDz(sx); gp.lz = gpDz(sy);
      gp.rx = gpDz(ax[2] || 0); gp.ry = gpDz(ax[3] || 0);
      if (!lookLock) {
        // Looking: one round dead zone (not one per axis, which makes diagonals snap), a gentle curve so small pushes are precise, a short
        // smoothing so the view glides instead of stepping, and a slow ramp-up at full tilt so a long turn speeds up the way console shooters do.
        const rx = ax[2] || 0, ry = ax[3] || 0, m = Math.hypot(rx, ry), DZ = 0.1;
        let tx = 0, ty = 0;
        if (m > DZ) { const n = Math.min(1, (m - DZ) / (1 - DZ)), c = Math.pow(n, 1.8); tx = rx / m * c; ty = ry / m * c; }
        const full = m > 0.92; gp.ramp = full ? Math.min(1, (gp.ramp || 0) + real / 0.7) : Math.max(0, (gp.ramp || 0) - real * 4);
        const sm = 1 - Math.exp(-real * 30); gp.lookX = (gp.lookX || 0) + (tx - (gp.lookX || 0)) * sm; gp.lookY = (gp.lookY || 0) + (ty - (gp.lookY || 0)) * sm;
        const fl = flipped ? -1 : 1, k = real * (1 - 0.3 * P.ads) * (P.onT ? 1 - 0.3 * P.ads : 1) * settings.padSens * (1 + 0.45 * gp.ramp * gp.ramp);
        P.yaw -= fl * gp.lookX * 3.1 * k; P.pitch = clamp(P.pitch - fl * (settings.invertY ? -1 : 1) * gp.lookY * 2.1 * k, -1.45, 1.45);
      }
      if (edge(4)) toggleBT();
      if (edge(2)) useKey();
      if (edge(9)) $("gear").click();   // the three-lines button opens settings
    }
    done();
  }
  function keysEl_clear() { if (gp.menuCleared) return; gp.menuCleared = true; document.querySelectorAll(".gpfocus").forEach(b => b.classList.remove("gpfocus")); setTimeout(() => (gp.menuCleared = false), 500); }


  // ---------- touch (iPad, phone) ----------
  // Left thumb: a floating stick (push past the rim to run). Right thumb: drag anywhere to look. Buttons: FIRE and AIM (hold, and you can
  // keep dragging to look), JUMP, SLOW (bullet time). Tap the prompt to use. iPads have no pointer lock, so the lock calls become "start touch play".
  const tc = { on: false, lx: 0, lz: 0, sh: false, fire: false, aim: false, jump: false, st: null, lk: null, drag: {}, a: { sp: false, sh: false, fi: false, ai: false } };
  const TOUCH = location.search.includes("touch") || !canvas.requestPointerLock || (navigator.maxTouchPoints > 0 && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)));   // phones and tablets only, never a laptop
  const tcPlay = () => tc.on && P.alive && !el.card.classList.contains("show") && !padOpen && !cut.on && !(lift && lift.riding);
  function tcEnter() {
    if (!tc.on) { tc.on = true; gp.on = true; document.body.classList.add("gp", "touch"); audio.init(); }
    el.card.classList.remove("show");
    if (!briefed) { briefed = true; brief(FLOORS[0], 900); }
  }
  if (TOUCH) {
    canvas.requestPointerLock = tcEnter; document.exitPointerLock = () => {};
    el.cardT.textContent = "Tap to begin"; el.cardP.textContent = "Left thumb moves · push to the rim to run · drag the right side to look";
    const st = document.createElement("style");
    st.textContent = `
      body.touch, body.touch * { touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
      #tc { position: fixed; inset: 0; z-index: 15; pointer-events: none; display: none; transition: opacity .25s; }
      body.touch #tc { display: block; } #tc.off { opacity: 0; }
      #tc { --u: 1; }
      #tcStick { position: absolute; left: calc(env(safe-area-inset-left, 0px) + 64px * var(--u)); bottom: calc(env(safe-area-inset-bottom, 0px) + 64px * var(--u)); width: calc(140px * var(--u)); height: calc(140px * var(--u)); margin: 0; border-radius: 50%; border: 2px solid rgba(216,180,90,.45); background: rgba(216,180,90,.07); }
      #tcStick i { position: absolute; left: 50%; top: 50%; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; background: rgba(216,180,90,.35); border: 2px solid rgba(216,180,90,.8); }
      #tc button { position: absolute; pointer-events: auto; border-radius: 50%; border: 2px solid rgba(216,180,90,.7); background: rgba(20,16,6,.55); color: #e9d9a4; font: 700 12px "IBM Plex Mono", monospace; letter-spacing: .12em; padding: 0; }
      #tc button.on { background: rgba(216,180,90,.45); color: #fff; }
      /* an arc for the right thumb, centres at least 150px apart: FIRE at the corner, AIM beside it, JUMP above it, SLOW between them */
      #tcFire { right: calc(env(safe-area-inset-right, 0px) + 56px * var(--u)); bottom: calc(env(safe-area-inset-bottom, 0px) + 64px * var(--u)); width: calc(116px * var(--u)); height: calc(116px * var(--u)); font-size: 14px !important; border-color: rgba(209,32,47,.85) !important; }
      #tcAim { right: calc(env(safe-area-inset-right, 0px) + 232px * var(--u)); bottom: calc(env(safe-area-inset-bottom, 0px) + 56px * var(--u)); width: calc(88px * var(--u)); height: calc(88px * var(--u)); }
      #tcJump { right: calc(env(safe-area-inset-right, 0px) + 70px * var(--u)); bottom: calc(env(safe-area-inset-bottom, 0px) + 232px * var(--u)); width: calc(88px * var(--u)); height: calc(88px * var(--u)); }
      #tcVR { right: calc(env(safe-area-inset-right, 0px) + 380px * var(--u)); bottom: calc(env(safe-area-inset-bottom, 0px) + 120px * var(--u)); width: calc(88px * var(--u)); height: calc(88px * var(--u)); font-size: 10px !important; display: none; }
      #tc.hasvr #tcVR { display: block; }
      #tcBT { right: calc(env(safe-area-inset-right, 0px) + 214px * var(--u)); bottom: calc(env(safe-area-inset-bottom, 0px) + 196px * var(--u)); width: calc(76px * var(--u)); height: calc(76px * var(--u)); }
      body.touch #bars { left: auto; right: 24px; top: 56px; bottom: auto; }
      body.touch #radio { bottom: auto; top: 64px; }
      body.touch #prompt2.on { pointer-events: auto; top: auto; bottom: 46%; left: 50%; right: auto; transform: translateX(-50%); padding: 14px 26px; border: 2px solid rgba(216,180,90,.8); background: rgba(20,16,6,.7); border-radius: 8px; z-index: 16; }
      #padX { margin: 14px auto 0; display: block; padding: 12px 34px; font: 700 13px "IBM Plex Mono", monospace; letter-spacing: .16em; color: #e9d9a4; background: transparent; border: 1px solid #d8b45a; }
    `;
    document.head.appendChild(st);
    const tcEl = document.createElement("div"); tcEl.id = "tc";
    tcEl.innerHTML = '<div id="tcStick"><i></i></div><button id="tcFire" data-k="fire">FIRE</button><button id="tcAim" data-k="aim">AIM</button><button id="tcJump" data-k="jump">JUMP</button><button id="tcBT" data-k="bt">SLOW</button><button id="tcVR" data-k="vr">HEADSET</button>';
    document.body.appendChild(tcEl);
    const stickEl = $("tcStick"), knobEl = stickEl.firstChild, home0 = { x: 0, y: 0 };
    const px = padEl.querySelector(".panel"); const xb = document.createElement("button"); xb.id = "padX"; xb.textContent = "CLOSE"; xb.addEventListener("click", () => closePad(false)); px.appendChild(xb);
    const R = 62, fit = () => tcEl.style.setProperty("--u", Math.max(0.6, Math.min(1, innerHeight / 800)).toFixed(2)); fit(); addEventListener("resize", fit);
    const stickPlace = (x, y) => { const b = stickEl.getBoundingClientRect(); stickEl.style.transform = `translate(${x - (b.left + b.width / 2)}px, ${y - (b.top + b.height / 2)}px)`; };
    const lookBy = (dx, dy) => {
      if (lookLock) return;
      const sens = 0.0046 * (1 - 0.3 * P.ads) * settings.touchSens, fl = flipped ? -1 : 1;
      P.yaw -= fl * dx * sens; P.pitch = clamp(P.pitch - fl * (settings.invertY ? -1 : 1) * dy * sens, -1.45, 1.45);
    };
    tcEl.querySelectorAll("button").forEach(b => {
      const k = b.dataset.k;
      b.addEventListener("touchstart", e => {
        e.preventDefault(); e.stopPropagation();
        if (k === "bt") { toggleBT(); b.classList.toggle("on", P.bulletTime); return; }
        if (k === "vr") { simToggle(); return; }
        tc[k] = true; b.classList.add("on");
        const t = e.changedTouches[0]; if (k !== "jump") tc.drag[t.identifier] = { x: t.clientX, y: t.clientY, b };
      }, { passive: false });
      const up = e => { e.preventDefault(); if (k === "bt" || k === "vr") return; tc[k] = false; b.classList.remove("on"); for (const t of e.changedTouches) delete tc.drag[t.identifier]; };
      b.addEventListener("touchend", up, { passive: false }); b.addEventListener("touchcancel", up, { passive: false });
    });
    el.prompt.addEventListener("touchstart", e => { e.preventDefault(); e.stopPropagation(); useKey(); }, { passive: false });
    addEventListener("touchstart", e => {
      if (!tc.on) return;
      skipHold.touch = true; skipHold.peek = performance.now();
      if (!tcPlay()) return;
      let used = false;
      for (const t of e.changedTouches) {
        if (t.target.closest && t.target.closest("#tc button, #prompt2, #gear")) continue;
        used = true;
        if (t.clientX < innerWidth * 0.45 && !tc.st) { tc.st = { id: t.identifier, x: t.clientX, y: t.clientY, sh: false }; stickPlace(t.clientX, t.clientY); }
        else if (!tc.lk) tc.lk = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
      if (used) e.preventDefault();
    }, { passive: false });
    addEventListener("touchmove", e => {
      if (!tc.on) return;
      for (const t of e.changedTouches) {
        if (tc.st && t.identifier === tc.st.id) {
          let dx = t.clientX - tc.st.x, dy = t.clientY - tc.st.y; const d = Math.hypot(dx, dy) || 1, c = Math.min(d, R);
          const kx = dx / d * c, ky = dy / d * c; knobEl.style.transform = `translate(${kx}px, ${ky}px)`;
          const m = Math.max(0, (c - 10) / (R - 10)); tc.lx = dx / d * m; tc.lz = dy / d * m;
          tc.st.sh = d > R * (tc.st.sh ? 0.9 : 1.15); tc.sh = tc.st.sh;
        } else if (tc.lk && t.identifier === tc.lk.id) {
          lookBy(t.clientX - tc.lk.x, t.clientY - tc.lk.y); tc.lk.x = t.clientX; tc.lk.y = t.clientY;
        } else if (tc.drag[t.identifier]) {
          const g = tc.drag[t.identifier]; lookBy(t.clientX - g.x, t.clientY - g.y); g.x = t.clientX; g.y = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const tEnd = e => {
      for (const t of e.changedTouches) {
        if (tc.st && t.identifier === tc.st.id) { tc.st = null; tc.lx = tc.lz = 0; tc.sh = false; knobEl.style.transform = ""; stickEl.style.transform = ""; }
        if (tc.lk && t.identifier === tc.lk.id) tc.lk = null;
      }
    };
    addEventListener("touchend", tEnd); addEventListener("touchcancel", tEnd);
  }
  // Held touch buttons follow every frame; in a menu, cutscene or lift they are forced off so nothing sticks down.
  function tcTick() {
    if (!tc.on) return;
    const play = tcPlay(), tcEl = $("tc"); tcEl.classList.toggle("off", !play);
    tcEl.classList.toggle("hasvr", !!(obsS && obsS.puz && obsS.puz.has && !obsS.puz.inRoom && !(obsS.puz.bk && !obsS.puz.dead)));
    if (!play) { tc.lx = tc.lz = 0; }
    const want = { sp: play && tc.jump, sh: play && tc.sh, fi: play && tc.fire, ai: play && tc.aim }, A = tc.a;
    if (want.sp !== A.sp) { A.sp = want.sp; keys.Space = want.sp; }
    if (want.sh !== A.sh) { A.sh = want.sh; keys.ShiftLeft = want.sh; }
    if (want.fi !== A.fi) { A.fi = want.fi; mouseDown = want.fi; }
    if (want.ai !== A.ai) { A.ai = want.ai; if (settings.toggleAim) { if (want.ai) adsHeld = !adsHeld; } else adsHeld = want.ai; }
  }

  // ---------- interaction ----------
  let nearest = null;
  function updateInteract() {
    nearest = null;
    if (!cut.on && P.alive && !padOpen && !(lift && lift.riding) && (locked || gp.on)) {
      let best = 1e9;
      for (const it of interactables) {
        if (!it.active) continue;
        const dx = it.x - P.x, dz = it.z - P.z, d = Math.hypot(dx, dz);
        if (d < it.r && d < best) { best = d; nearest = it; }
      }
    }
    // with nothing else in reach, the headset gets the centre prompt: the key and what it does
    const Z = obsS && obsS.play && obsS.puz, hint = !nearest && Z && Z.has && Z.hintT > 0 && !Z.bk && !Z.vault && !Z.inRoom && !cut.on && P.alive && !padOpen && (locked || gp.on);
    const key = tc.on ? "TAP" : gp.on ? "\u25A1" : "E";
    el.prompt.textContent = nearest ? `${key}   ${nearest.prompt}` : hint ? `${key}   ${Z.on ? "Take off the headset" : Z.dead ? "Put on the headset (it is dead)" : "Put on the headset"}` : "";
    el.prompt.classList.toggle("on", !!nearest || !!hint); el.prompt.classList.toggle("hint", !nearest && !!hint);
  }
  function useNearest() { if (nearest) nearest.use(); }
  function useKey() { if (nearest) nearest.use(); else simToggle(); }   // E (or the pad's square): use what is in reach, otherwise the headset

  // ---------- lift ----------
  function openLift() {
    lift.open = true; lift.target = 1;
    boxes.splice(boxes.indexOf(lift.doorBox), 1);
    lift.indMat.color.setRGB(0.4, 3, 0.8); lift.alarm.color.set(0x35ff9a); lift.alarm.intensity = 6;
    lift.laneMat.color.setRGB(0.3, 2.4, 1.1);
    audio.play("ding", { bypass: true }); audio.play("doors", { bypass: true, vol: 0.7 });
    if (!lift.msg) say("The lift is live. Get in. I will see you upstairs.");   // the sim door has no line: she lost the signal
    if (lift.onOpen) lift.onOpen();
  }
  // End of the last corrupted simulation: music dies, system errors pile up, the screen cuts to black, and you come to in the halls.
  let glitchForce = 0, errTimers = [], vhsTick = 0;
  const ERR_TEXT = [["SIM_CORE", "Integrity below threshold. Simulation cannot continue."], ["RENDER", "Render thread is not responding."], ["MEMORY", "Access violation at 0x7FFE00A3."], ["SYNC", "Subject sync lost. Reconnecting..."],
    ["ASSERT", "floor != null"], ["SYSTEM", "Unhandled exception in world.update()"], ["CORE", "Segmentation fault (core dumped)"], ["SIM_CORE", "Checksum mismatch on level geometry."], ["SAVE", "Cannot write to state. Disk is not ready."], ["PHYSICS", "NaN in body transform."], ["AUDIO", "Output device was removed."], ["SIM_CORE", "Level 4 failed to unload."]];
  function glitchOut() {
    lift.riding = true; dying = true; mouseDown = false; adsHeld = false; for (const k in keys) keys[k] = false; P.vx = P.vz = 0;
    audio.stopMusic(0.1); audio.play("glitch", { bypass: true, vol: 0.7 });
    const box = $("errs"); box.style.transition = "none"; box.style.background = "rgba(0,0,0,0)"; box.innerHTML = "";
    glitchForce = 1;
    let n = 0, at = 0;
    const spawn = () => {
      const d = document.createElement("div"); d.className = "errwin"; const [ti, msg] = ERR_TEXT[n % ERR_TEXT.length];
      d.style.left = rnd(0, 66) + "%"; d.style.top = rnd(2, 78) + "%";
      d.innerHTML = `<div class="et"><span>${ti}</span><i>x</i></div><div class="eb"><b>!</b><p>${msg}</p></div><u>OK</u>`;
      box.appendChild(d); audio.play("errBeep", { bypass: true, vol: 0.5, jitter: 0.12 }); rumble(0.2, 0.8, 70); n++;
    };
    const step = () => { spawn(); at += 1; const next = Math.max(55, 420 - at * 24); if (at < 24) errTimers.push(setTimeout(step, next)); };
    errTimers.push(setTimeout(step, 500));
    // The cut: everything stops at once, black.
    errTimers.push(setTimeout(() => { box.innerHTML = ""; box.style.background = "#000"; glitchForce = 0; glitchV = 0; audio.stopMusic(0); }, 5600));
    errTimers.push(setTimeout(() => {
      loadFloor(FLOORS.findIndex(f => f.hall), true);
      errTimers.push(setTimeout(() => { box.style.transition = "background 3.2s ease-out"; box.style.background = "rgba(0,0,0,0)"; }, 700));
    }, 7000));
  }
  function startRide() {
    if (lift.riding) return;
    if (FLOORS[floorIdx].glitchEnd) return glitchOut();
    lift.riding = true; lift.target = 0; mouseDown = false; adsHeld = false;
    for (const k in keys) keys[k] = false;
    P.vx = 0; P.vz = 0;
    audio.play("doors", { bypass: true });
    setTimeout(() => audio.play("rumble", { bypass: true, vol: 0.8 }), 700);
    el.fade.classList.add("on");
    if (FLOORS[floorIdx + 1]) {
      setTimeout(() => loadFloor(floorIdx + 1), 3600);
    } else {
      setTimeout(() => audio.music("agentFight", { fade: 3 }), 1000);
      // Placeholder until the next floor exists.
      setTimeout(() => { document.exitPointerLock(); P.won = true; showCard(FLOORS[floorIdx].nextTitle || `Floor ${floorIdx + 1}`, "Press R to start over"); }, 4200);
    }
  }
  function updateLift(dt) {
    lift.k += (lift.target - lift.k) * (1 - Math.exp(-3 * dt));
    lift.panels[0].position.x = -(lift.base + lift.travel * lift.k); lift.panels[1].position.x = lift.base + lift.travel * lift.k;
    if (!lift.open) lift.alarm.intensity = 5 + 4 * Math.sin(t * 6);
  }

  // ---------- update ----------
  const fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), eyeV = new THREE.Vector3();

  function aimTargets() {
    const targets = floor ? [...blockers, floor] : [...blockers];
    enemies.forEach(e => e.alive && targets.push(...e.hitMeshes));
    if (obsS && obsS.ops) obsS.ops.forEach(o => o.t.alive && targets.push(...o.t.hitMeshes));
    targets.push(...shootables);
    return targets;
  }
  const _up = new THREE.Vector3(0, 1, 0), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
  function updateLaser() {
    const on = P.alive && P.ads > 0.35 && !cut.on && !cs.on;
    VM.beam.visible = VM.spot.visible = on; VM.dotM.material.opacity = P.ads > 0.5 && P.alive ? 1 : 0;
    if (!on) { P.onT = false; return; }
    VM.g.updateMatrixWorld(true); VM.emit.getWorldPosition(_a);
    ray.setFromCamera({ x: 0, y: 0 }, camera); ray.far = 90;
    const hits = ray.intersectObjects(aimTargets(), false);
    if (hits.length) _b.copy(hits[0].point); else _b.copy(camera.position).addScaledVector(ray.ray.direction, 90);
    { const u0 = hits.length && hits[0].object.userData; P.onT = !!(u0 && u0.enemy && u0.enemy.alive); }   // an enemy under the dot: the look eases so the aim settles on them
    _d.subVectors(_b, _a); const len = _d.length(); _d.divideScalar(len || 1);
    VM.beam.position.copy(_a).addScaledVector(_d, len / 2); VM.beam.scale.set(1, len, 1); VM.beam.quaternion.setFromUnitVectors(_up, _d);
    const k = clamp((P.ads - 0.35) / 0.5, 0, 1);
    VM.beam.material.opacity = 0.55 * k; VM.spot.material.opacity = k;
    VM.spot.position.copy(_b).addScaledVector(ray.ray.direction, -0.03); VM.spot.scale.setScalar(0.012 + camera.position.distanceTo(_b) * 0.0045);
  }

  function playerFire() {
    rumble(0.25, 0.55, 55);
    VM.kick = 1; VM.slideK = 1; VM.roll = rnd(-1, 1); VM.flashT = 0.07; run.shot();
    audio.play("shot", { vol: 0.9, jitter: 0.04 });
    for (const e of enemies) if (e.alive && e.mode === "patrol" && Math.hypot(e.x - P.x, e.z - P.z) < (nav ? 10 : 16)) e.mode = "engage";
    const sp = (1 - P.ads) * (0.008 + 0.02 * Math.min(1, Math.hypot(P.vx, P.vz) / CFG.sprint));   // the hip is a small cone that opens as you run; aiming is dead centre
    ray.setFromCamera({ x: rnd(-sp, sp), y: rnd(-sp, sp) }, camera);
    ray.far = 140;
    const aimT = aimTargets(), hits = ray.intersectObjects(aimT, false);
    // The shot is as thick as Null's beam: a target anywhere inside a tube of RAY_R round the line is hit. The centre line decides first; eight more lines on a ring of that radius
    // catch anything the centre missed, as long as it is a real target (an enemy, a node, a shootable) and nearer than what the centre hit.
    { const ok = h => { const u = h.object.userData; return (u.enemy && u.enemy.alive) || (u.node && u.node.alive) || u.shootable; };
      if (!(hits.length && ok(hits[0]))) { const o0 = ray.ray.origin.clone(), d0 = ray.ray.direction.clone(), rt = new THREE.Vector3().crossVectors(d0, camera.up).normalize(), up2 = new THREE.Vector3().crossVectors(rt, d0).normalize(); let best = null;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; ray.set(o0.clone().addScaledVector(rt, Math.cos(a) * RAY_R).addScaledVector(up2, Math.sin(a) * RAY_R), d0); const hh = ray.intersectObjects(aimT, false)[0]; if (hh && ok(hh) && (!hits.length || hh.distance < hits[0].distance) && (!best || hh.distance < best.distance)) best = hh; }
        ray.set(o0, d0); if (best) hits.unshift(best); } }
    const end = (hits.length ? hits[0].point : camera.position.clone().addScaledVector(ray.ray.direction, 80)).clone();
    VM.g.updateMatrixWorld(true); const muzzle = VM.flashM.getWorldPosition(new THREE.Vector3());
    if (!hits.length) { tracers.fire(muzzle, end, null); return; }
    const h = { object: hits[0].object, point: end }, u = h.object.userData, way = ray.ray.direction.clone();
    tracers.fire(muzzle, end, () => {   // nothing happens until the bullet gets there
      if ((u.enemy && u.enemy.alive) || u.shootable || (u.node && u.node.alive)) run.landed();
      if (u.enemy && u.enemy.alive) {
        if (!settings.calmFx) burst(h.point, 0xd1202f, 8, 3); audio.play("hit", { pos: h.point, vol: 0.8, jitter: 0.08 });
        u.enemy.hp -= u.head ? 100 : CFG.shotDmg;
        u.enemy.mode = "engage"; u.enemy.flinch = 1;
        if (u.enemy.hp <= 0) {
          u.enemy.alive = false; u.enemy.deadT = 0; u.enemy.hitDir = way; u.enemy.hitPoint = h.point.clone(); if (u.enemy.tech) techKilled(u.enemy); if (u.enemy.tech || f1) run.optionalKill();   // lobby, squad and boss have to die; these did not
          P.bt = Math.min(CFG.btMax, P.bt + CFG.btKill);
          if (!settings.calmFx) burst(h.point, 0xe9fff1, 14, 5); audio.play("kill", { pos: h.point, vol: 0.9 });
        }
      } else if (u.shootable) {
        u.shootable(h.point);
      } else if (u.node && u.node.alive) {
        burst(h.point, 0x5dff9a, 8, 4); audio.play("nodeHit", { pos: h.point, vol: 0.8, jitter: 0.05 });
        u.node.hp -= CFG.shotDmg;
        u.node.mesh.material.emissiveIntensity = 0.4 + 1.0 * clamp(u.node.hp / 100, 0, 1);
        if (u.node.hp <= 0) killNode(u.node);
      } else burst(h.point, 0xd8b45a, 4, 3);
    });
  }

  // A scene is playing and the hands are not yours: no shooting, no aiming, no crosshair.
  const inScene = () => cut.on || cs.on || !!(fin && fin.on) || desk.on || dying || !!death || lookLock || !!(lift && lift.riding) || P.won;
  function updatePlayer(dt) {
    // The player keeps real time. The world slows. That is the whole trick.
    const sin = Math.sin(P.yaw), cos = Math.cos(P.yaw);
    let mx = ((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0)) * (flipped ? -1 : 1), mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
    if (gp.on) { mx += gp.lx * (flipped ? -1 : 1); mz += gp.lz; }
    if (tc.on) { mx += tc.lx * (flipped ? -1 : 1); mz += tc.lz; }
    if (desk.on) mx = mz = 0;
    const len = Math.hypot(mx, mz) || 1; if (len > 1) { mx /= len; mz /= len; }
    let sp = ((keys.ShiftLeft || keys.ShiftRight) && !adsHeld && !noSprint ? CFG.sprint : CFG.walk) * speedMul;   // no sprinting while aiming
    if (limp) sp *= 0.62 * (1 - 0.3 * Math.max(0, -Math.sin(bobPhase)));   // a hurt leg: slower while his weight is on it
    const wx = (mx * cos + mz * sin) * sp, wz = (-mx * sin + mz * cos) * sp;
    if (dying) return;
    const k = 1 - Math.exp(-(P.grounded ? 14 : 3) * dt);
    P.vx += (wx - P.vx) * k; P.vz += (wz - P.vz) * k;
    { const steps = Math.max(1, Math.min(10, Math.ceil(Math.hypot(P.vx, P.vz) * dt / 0.2)));   // a fast run or a slow frame never jumps a wall
      for (let i = 0; i < steps; i++) { P.x += P.vx * dt / steps; P.z += P.vz * dt / steps; resolve(P, 0.4); } }
    if (lift && lift.open && !lift.riding && lift.inCab(P)) startRide();
    // Vertical: flat ground on floors 0 and 1, floating platforms in the simulation. Riders move with their platform.
    if (P.stand && P.grounded) { P.x += P.stand.dx; P.z += P.stand.dz; P.y += P.stand.dy; }
    const gy = groundAt(P.x, P.z, P.y);
    if (keys.Space && P.y <= gy.y + 0.001 && P.vy <= 0 && !noJump) { P.vy = CFG.jump; rumble(0.3, 0.2, 80); if (!hushed) audio.play("jump", { vol: 0.5 }); }
    P.vy -= CFG.gravity * dt; P.y += P.vy * dt;
    if (P.y <= gy.y && P.vy <= 0) {
      if (airborne && -P.vy > 5) { rumble(clamp(-P.vy / 12, 0.25, 1), clamp(-P.vy / 18, 0.15, 0.7), 140); if (!hushed) audio.play("land", { vol: clamp(-P.vy / 14, 0.3, 1), jitter: 0.06 }); }
      P.y = gy.y; P.vy = 0; airborne = false; P.grounded = true; P.stand = gy.p;
    } else { P.grounded = false; P.stand = null; if (P.y > gy.y + 0.05) airborne = true; }
    if (sim && P.y < LAVA_Y + 0.7) lavaDeath();

    if (P.bulletTime) { P.bt -= CFG.btDrain * dt; if (P.bt <= 0) { P.bt = 0; P.bulletTime = false; audio.play("slowOut", { bypass: true }); } }
    else P.bt = Math.min(CFG.btMax, P.bt + CFG.btRegen * dt);

    P.fire -= dt;
    if ((locked || gp.on) && mouseDown && P.fire <= 0 && P.alive && !noGun && !inScene()) { P.fire = CFG.fireGap; playerFire(); }

    P.ads += ((adsHeld && P.alive && !noGun && !inScene() ? 1 : 0) - P.ads) * (1 - Math.exp(-14 * dt));
    // Head bob tied to distance covered: dips on each footfall, sways side to side every two steps,
    // rolls a touch. Fades in and out with speed, vanishes in the air, stronger when sprinting.
    const mv = Math.hypot(P.vx, P.vz);
    bobAmp += ((P.grounded ? Math.min(1, mv / CFG.walk) : 0) - bobAmp) * (1 - Math.exp(-10 * dt));
    bobPhase += mv * dt * (limp ? 1.35 : 1.15);
    const stepIdx = Math.floor(bobPhase / Math.PI);
    if (stepIdx !== lastStep) {
      lastStep = stepIdx;
      if (P.grounded && mv > 1.2) {
        const run = mv > CFG.walk * 1.2;
        rumble(run ? 0.22 : 0.12, run ? 0.3 : 0.2, 45);
        const badStep = limp && stepIdx % 2 !== 0;   // odd steps land on the hurt leg: a heavy, dragging footfall
        if (badStep) rumble(0.5, 0.25, 110);
        if (!hushed) audio.play(run ? "stepRun" : "step", { vol: stepVol * (run ? 1 : badStep ? 0.9 : 0.4) * clamp(mv / CFG.walk, 0.5, 1), jitter: 0.08, rate: badStep ? 0.7 : 1 });
      }
    }
    const bk = bobAmp * (mv > CFG.walk * 1.2 ? 1.5 : 1) * (1 - 0.7 * P.ads) * (settings.reduceGlitch ? 0.3 : 1) * settings.bob;
    let by = -Math.abs(Math.sin(bobPhase)) * 0.095 * bk, bx = Math.cos(bobPhase) * 0.022 * bk, roll = Math.cos(bobPhase) * 0.006 * bk, nod = Math.abs(Math.sin(bobPhase)) * 0.012 * bk;   // mostly up and down: a dip on every footfall, a little sway and nod
    if (limp) {   // a limp: a light dip on the good leg, then a deep sag with a lean and a nod on the hurt one (smooth, one beat each)
      const sn = Math.sin(bobPhase), good = Math.max(0, sn), bad = Math.max(0, -sn);
      by = -(0.05 * good + 0.17 * bad * Math.sqrt(bad)) * bk; bx = (0.012 * good - 0.06 * bad) * bk; roll = (-0.008 * good + 0.04 * bad) * bk; nod = 0.03 * bad * bk;
    }
    camera.position.set(P.x + Math.cos(P.yaw) * bx, CFG.eye + P.y + by + domeOff, P.z - Math.sin(P.yaw) * bx);
    camera.rotation.set(P.pitch - nod, P.yaw, roll + rollOff());
    if (camShake > 0.002) { const k = camShake; camera.position.x += rnd(-1, 1) * k * 0.07; camera.position.y += rnd(-1, 1) * k * 0.07; camera.position.z += rnd(-1, 1) * k * 0.07; camera.rotation.x += rnd(-1, 1) * k * 0.028; camera.rotation.y += rnd(-1, 1) * k * 0.028; camera.rotation.z += rnd(-1, 1) * k * 0.04; camShake *= Math.exp(-dt * 4.5); } else camShake = 0;
    VM.kick = Math.max(0, VM.kick - dt * 8); VM.flashT -= dt;
    const spd = Math.min(1, Math.hypot(P.vx, P.vz) / 8), ph = performance.now() / 250;
    // Aiming pulls the blaster to the centre line, up near the eye, and calms the sway.
    const a = P.ads, calm = 1 - 0.8 * a;
    VM.slideK = Math.max(0, VM.slideK - dt * 16); VM.slide.position.z = VM.slide0 + 0.03 * VM.slideK;
    const o = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, kk = VM.kick * VM.kick * 0.5 + VM.kick * 0.5;
    VM.g.position.set(0.16 * (1 - a) + Math.sin(ph) * 0.006 * spd * calm + o.x + VM.roll * VM.kick * 0.004,
      -0.17 + 0.085 * a - Math.abs(Math.cos(ph)) * 0.008 * spd * calm - kk * 0.016 + o.y,
      -0.42 + 0.15 * a + kk * 0.085 * (1 - 0.4 * a) + o.z);
    VM.g.rotation.set(kk * 0.26 * (1 - 0.5 * a) + o.rx, o.ry + VM.roll * kk * 0.05, o.rz + VM.roll * kk * 0.06);
    VM.flashL.intensity = VM.flashT > 0 ? (settings.reduceFlash ? 1.6 : 7) : 0;
    VM.flashM.material.opacity = VM.flashT > 0 ? Math.min(1, VM.flashT / 0.04) * (settings.reduceFlash ? 0.5 : 1) : 0; if (VM.flashT > 0) { VM.flashM.rotation.z = Math.random() * 6.28; VM.flashM.scale.set(0.75 + Math.random() * 0.5, 0.75 + Math.random() * 0.5, 1); }
    // FOV: widens a little while sprinting, narrows a little in bullet time, eases back to 75 when both end. Values are deliberate: sprint +14, bullet time -12.
    const sprinting = (keys.ShiftLeft || keys.ShiftRight) && !adsHeld && !noSprint && Math.hypot(P.vx, P.vz) > CFG.walk * 0.85;
    const targetFov = settings.fov + (sprinting ? 14 : 0) - (P.bulletTime ? 12 : 0) - 20 * P.ads + (P.vy < -9 ? 6 : 0);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt)); camera.updateProjectionMatrix();
  }

  const hasLOS = (e) => {
    eyeV.set(e.x, 1.7, e.z);
    tmp.set(P.x, CFG.eye + P.y, P.z).sub(eyeV);
    const dist = tmp.length(); tmp.normalize();
    ray.set(eyeV, tmp); ray.far = dist;
    return ray.intersectObjects(blockers, false).length === 0;
  };

  function startSearch(e) { e.mode = "search"; e.searchT = 12; e.sgoal = { x: e.lastX, z: e.lastZ }; e.path = null; e.seen = 0; e.lostT = 0; }
  function navDir(e, tx, tz, dt) {
    e.pathT = (e.pathT || 0) - dt;
    if (!e.path || e.pathT <= 0) { e.path = nav.path(e.x, e.z, tx, tz); e.pathT = 0.5 + Math.random() * 0.3; }
    while (e.path.length && Math.hypot(e.path[0].x - e.x, e.path[0].z - e.z) < 0.6) e.path.shift();
    const w = e.path[0] || { x: tx, z: tz }, dx = w.x - e.x, dz = w.z - e.z, l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  }
  function updateEnemies(dt) {
    for (let ei = enemies.length - 1; ei >= 0; ei--) {
      const e = enemies[ei];
      if (!e.alive) {
        e.deadT += dt; if (!e.rag) ragdollAgent(e, e.hitDir, e.hitPoint);
        else if (e.sparkT > 0) {   // a stunned man keeps crackling for a few seconds on the floor
          e.sparkT -= dt; e.sparkAcc = (e.sparkAcc || 0) + dt * 14 * Math.min(1, e.sparkT / 1.5);
          while (e.sparkAcc >= 1) { e.sparkAcc--; burst(e.rag.pts[Math.floor(Math.random() * e.rag.pts.length)].p, new THREE.Color(0.8, 2.6, 4), 1, 1.8); }
        }
        continue;
      }
      if (e.zap > 0) {   // the shock: arms thrown out, spine arched, everything shaking
        e.zap -= dt; e.seen = 0; e.vx = e.vz = 0; const p = e.parts, j = () => Math.random() * 2 - 1;
        p.shR.rotation.set(-1.0 + j() * 0.9, j() * 0.6, -0.5 + j() * 0.5); p.shL.rotation.set(-1.0 + j() * 0.9, j() * 0.6, 0.5 + j() * 0.5); p.elR.rotation.x = -0.8 + j() * 0.6; p.elL.rotation.x = -0.8 + j() * 0.6;
        p.thL.rotation.x = j() * 0.5; p.thR.rotation.x = j() * 0.5; p.knL.rotation.x = 0.4 + j() * 0.4; p.knR.rotation.x = 0.4 + j() * 0.4;
        p.hips.rotation.set(-0.15 + j() * 0.15, 0, j() * 0.12); p.hips.position.y = 0.87; p.head.rotation.set(-0.5 + j() * 0.4, j() * 0.6, j() * 0.3);
        e.lens.material.color.setRGB(0.4 + Math.random() * 1.5, 1 + Math.random() * 2, 3);
        e.grp.position.set(e.x + j() * 0.035, groundY, e.z + j() * 0.035); e.grp.rotation.y = e.yaw + j() * 0.08;
        e.sparkAcc = (e.sparkAcc || 0) + dt * 40; while (e.sparkAcc >= 1) { e.sparkAcc--; burst(new THREE.Vector3(e.x + j() * 0.35, 0.3 + Math.random() * 1.5, e.z + j() * 0.35), new THREE.Color(0.8, 2.6, 4), 1, 2.4); }
        if (Math.random() < dt * 12) audio.play("nodeHit", { pos: { x: e.x, y: 1, z: e.z }, vol: 0.25, jitter: 0.2 });
        if (e.zap <= 0) { e.alive = false; e.deadT = 0; e.sparkT = 4.5; if (e.onKO) e.onKO(); }
        continue;
      }   // the dead stay where they fall until the next level
      if (e.stun > 0) {   // stunned: rooted, blind, lens gone blue
        e.stun -= dt; e.seen = 0; e.vx = e.vz = 0; e.lens.material.color.setRGB(0.2, 0.7, 3); animateAgent(e, dt);
        e.grp.position.set(e.x + Math.sin(performance.now() * 0.09) * 0.012, groundY, e.z); e.grp.rotation.y = e.yaw; continue;
      }
      const dx = P.x - e.x, dz = P.z - e.z, dist = Math.hypot(dx, dz);
      const los = dist < 38 && !(f4 && f4.safe) && hasLOS(e);
      if (nav) {
        // Maze agents spot you only inside a forward cone, within 16 m, after a short look. No sight in the first 6 s.
        const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
        const sees = los && dist < (f4 ? (f4.lit ? MAN.LIT : MAN.DARK) : 16) && (dx * fx + dz * fz) / (dist || 1) > 0.5 && (f1 ? f1.t > 6 : f4 ? f4.t > 3 : true);
        e.seen = sees ? (e.seen || 0) + dt : Math.max(0, (e.seen || 0) - dt * 0.5);
        if ((e.mode === "patrol" || e.mode === "search") && e.seen > 0.7) { e.mode = "engage"; e.lastX = P.x; e.lastZ = P.z; e.lostT = 0; }
        if (f4 && e.mode === "engage" && !e.alerted) {   // one cry for help brings in everyone close by
          e.alerted = true;
          if (!f4.spotted) { f4.spotted = true; say("They have you. Break line of sight, soldier. Get out of the light."); }
          for (const o of enemies) if (o.alive && o !== e && (o.mode === "patrol" || o.mode === "search") && Math.hypot(o.x - e.x, o.z - e.z) < 12) { o.mode = "engage"; o.alerted = true; o.lastX = P.x; o.lastZ = P.z; o.lostT = 0; }
        }
        if (e.mode === "engage" && los && !(f4 && f4.alert)) run.spotted();   // once the alarm is up the stealth part is over
        if (e.mode === "engage") {
          e.lostT = los ? 0 : (e.lostT || 0) + dt;
          if (f4) {   // chase the last place he saw you; far enough away, or out of sight long enough, and he starts searching
            if (los) { e.lastX = P.x; e.lastZ = P.z; }
            if (dist > 26 || (e.lostT > 2.5 && dist > 12) || e.lostT > 9 || (!los && Math.hypot(e.lastX - e.x, e.lastZ - e.z) < 1.2)) startSearch(e);
          } else if (e.lostT > 8) { e.mode = "patrol"; e.goal = null; e.seen = 0; e.lostT = 0; e.alerted = false; }
        }
      } else if (los) e.mode = "engage";
      let vx = 0, vz = 0;
      if (e.mode === "engage") {
        e.aimPitch = Math.atan2(CFG.eye + P.y - 1.45, dist || 1);
        const face = Math.atan2(dx, dz);
        e.yaw += Math.atan2(Math.sin(face - e.yaw), Math.cos(face - e.yaw)) * Math.min(1, 6 * dt);
        e.strafeT -= dt; if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = rnd(1, 2.6); }
        const nx = dx / (dist || 1), nz = dz / (dist || 1);
        const want = e.backup ? (dist > 3.2 ? 1.5 : 0) : dist > 16 ? 1 : dist < 9 ? -1 : 0;   // backup comes straight at him
        if (nav) {
          if (los && dist < 11) { vx = -nz * e.strafe * 1.6; vz = nx * e.strafe * 1.6; }
          else { const d = navDir(e, f4 && !los ? e.lastX : P.x, f4 && !los ? e.lastZ : P.z, dt); vx = d.x * 3.4; vz = d.z * 3.4; }
        } else if (e.backup) { vx = nx * want * 3.1 + -nz * e.strafe * 0.7; vz = nz * want * 3.1 + nx * e.strafe * 0.7; }
        else { vx = nx * want * 3.2 + -nz * e.strafe * 2.4; vz = nz * want * 3.2 + nx * e.strafe * 2.4; }
        e.lens.material.color.setRGB(3, 0.12, 0.2);
        e.shootT -= dt;
        if (los && e.shootT <= 0 && P.alive) {
          e.shootT = rnd(1.1, 2.1);
          const o = e.parts.gunTip.getWorldPosition(new THREE.Vector3()); e.kick = 1; e.flash = 0.06;
          const aim = new THREE.Vector3(P.x + P.vx * 0.25, CFG.eye + P.y + domeOff - 0.3, P.z + P.vz * 0.25).sub(o).normalize();
          aim.x += rnd(-0.03, 0.03); aim.y += rnd(-0.02, 0.02); aim.z += rnd(-0.03, 0.03); aim.normalize();
          const m = tracers.bullet();
          m.position.copy(o); scene.add(m); tracers.aim(m, aim, 0, 0);
          eBullets.push({ m, v: aim.multiplyScalar(CFG.enemyBullet), life: 4 });
          audio.play("eshot", { pos: o, vol: 0.9, jitter: 0.04 });
        }
      } else if (e.mode === "search") {   // he lost you: check where you were, look around, try a few places nearby, then go back to his rounds
        e.searchT -= dt; e.lens.material.color.setRGB(3, 1.5, 0.1);
        if (e.sgoal) {
          if (Math.hypot(e.sgoal.x - e.x, e.sgoal.z - e.z) < 1.1) { e.sgoal = null; e.scanT = 2.4; }
          else { const d = navDir(e, e.sgoal.x, e.sgoal.z, dt); vx = d.x * 2.6; vz = d.z * 2.6; const f = Math.atan2(vx, vz); e.yaw += Math.atan2(Math.sin(f - e.yaw), Math.cos(f - e.yaw)) * Math.min(1, 6 * dt); }
        } else {
          e.scanT -= dt; e.yaw += Math.sin(performance.now() / 1000 * 1.8 + e.phase) * 2.2 * dt;
          if (e.scanT <= 0) { e.sgoal = nav.randomNear(e.x, e.z, 10); e.path = null; }
        }
        if (e.searchT <= 0) { e.mode = "patrol"; e.goal = null; e.seen = 0; e.alerted = false; e.sgoal = null; }
      } else {
        if (!e.goal || Math.hypot(e.goal.x - e.x, e.goal.z - e.z) < (e.route ? 0.7 : 1)) e.goal = e.route ? e.route[(e.ri = (e.ri + 1) % e.route.length)] : nav ? nav.randomTile() : { x: rnd(-H + 4, H - 4), z: rnd(-H + 4, H - 4) };
        let gx = e.goal.x - e.x, gz = e.goal.z - e.z, gl = Math.hypot(gx, gz) || 1;
        if (nav) { const d = navDir(e, e.goal.x, e.goal.z, dt); gx = d.x; gz = d.z; gl = Math.hypot(gx, gz) || 1; }
        vx = gx / gl * 2; vz = gz / gl * 2;
        const face = Math.atan2(gx, gz);
        e.yaw += Math.atan2(Math.sin(face - e.yaw), Math.cos(face - e.yaw)) * Math.min(1, 4 * dt);
        e.lens.material.color.setRGB(1.6, 1.6, 1.6);
        if (e.hold) { vx = vz = 0; e.yaw = e.holdYaw; }   // a guard on his post
      }
      if (nav && e.mode === "engage" && !los && Math.hypot(vx, vz) > 0.1) {
        const f = Math.atan2(vx, vz); e.yaw += Math.atan2(Math.sin(f - e.yaw), Math.cos(f - e.yaw)) * Math.min(1, 8 * dt);
      }
      const ox = e.x, oz = e.z;
      e.x += vx * dt; e.z += vz * dt; resolve(e, 0.45);
      if (f4 && e.z < f4.limZ) e.z = f4.limZ;   // the office door is shut to them
      if (Math.hypot(e.x - ox - vx * dt, e.z - oz - vz * dt) > 0.01 && e.mode === "patrol") e.goal = null;
      e.vx = vx; e.vz = vz;
      animateAgent(e, dt);
      e.grp.position.set(e.x, groundY, e.z); e.grp.rotation.y = e.yaw;
    }
  }

  function updateBullets(dt) {
    for (let i = eBullets.length - 1; i >= 0; i--) {
      const b = eBullets[i];
      b.m.position.addScaledVector(b.v, dt); b.life -= dt; tracers.aim(b.m, _sd.copy(b.v).normalize(), b.v.length() * dt, slowness());
      const p = b.m.position;
      const HH = f4 ? f4.half : H; let dead = b.life <= 0 || Math.abs(p.x) > HH || Math.abs(p.z) > HH || p.y < groundY;
      if (!dead) for (const bx of boxes) if (Math.abs(p.x - bx.x) < bx.hx && Math.abs(p.z - bx.z) < bx.hz) { dead = true; if (!settings.calmFx) burst(p, 0xff3b4a, 3, 2); break; }
      if (!dead && P.alive && Math.hypot(p.x - P.x, p.z - P.z) < 0.5 && p.y > P.y + groundY && p.y < P.y + groundY + 1.9) {
        damagePlayer(CFG.enemyDmg); dead = true; if (!settings.calmFx) burst(p, 0xd1202f, 6, 3);
      }
      if (dead) { scene.remove(b.m); eBullets.splice(i, 1); }
    }
  }

  function updateFx(realDt, dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]; f.life -= dt; f.v.y -= (f.g === undefined ? 9 : f.g) * dt;
      if (f.drag) f.v.multiplyScalar(Math.exp(-f.drag * dt));
      f.m.position.addScaledVector(f.v, dt);
      if (f.max) { const k = Math.max(0, f.life / f.max);   // 1 when born, 0 when gone
        if (f.smoke) { f.m.scale.setScalar(0.15 + f.smoke * (1 - k * k)); f.m.material.opacity = 0.34 * k * Math.min(1, (1 - k) * 8); }
        else { if (f.m.position.y < groundY + 0.02 && f.v.y < 0) { f.m.position.y = groundY + 0.02; f.v.y *= -0.35; f.v.x *= 0.7; f.v.z *= 0.7; }
          if (f.spark) { const sp = f.v.length(); if (sp > 1e-3) f.m.quaternion.setFromUnitVectors(_sz, _sd.copy(f.v).divideScalar(sp)); f.m.scale.set(f.spark.w * k + 0.003, f.spark.w * k + 0.003, 0.02 + sp * 0.045);
            f.m.material.color.copy(f.spark.c).lerp(HOT, Math.pow(k, 3)); f.m.material.opacity = Math.min(1, k * 2.2); }
          else { f.m.rotation.x += f.spin.x * dt; f.m.rotation.y += f.spin.y * dt; f.m.rotation.z += f.spin.z * dt; f.m.material.opacity = Math.min(1, k * 3); } } }
      if (f.life <= 0) { scene.remove(f.m); f.m.material.dispose(); fx.splice(i, 1); }
    }
  }

  // ---------- loop ----------
  let last = performance.now(); const last0 = last; const lw = new THREE.Vector3();
  // The run timer. It starts the first time the controls are yours, and stands still in menus, in the story intro, in scenes you cannot skip, and through the credits.
  let runT = 0, runOn = false, runShown = "";
  function tickRunTimer(sec) {
    const card = el.card.classList.contains("show"), finale = !!(fin && fin.on);
    if (!runOn && !cut.on && !card && (locked || gp.on || tc.on)) runOn = true;
    const skippable = !!(obsS && obsS.init && !obsS.play);   // the headset scene can be skipped, so it stays on the clock
    const scene = cut.on || cs.on || finale || !!death || (!skippable && (dying || lookLock)) || vid.on || !!(lift && lift.riding) || (desk.on && (desk.mode === "throw" || desk.mode === "hide"));
    if (runOn && !scene && !card && !P.won) runT += sec;
    const n = Math.floor(runT), h = Math.floor(n / 3600), mm = Math.floor(n / 60) % 60, ss = String(n % 60).padStart(2, "0");
    const txt = !runOn || finale || P.won ? "" : h ? `${h}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
    if (txt !== runShown) $("runtime").textContent = runShown = txt;
  }
  // Skipping takes a held press: E, the top face button on a controller, or a finger on a touch screen. Let go to skip again.
  const skipHold = { t: 0, armed: true, touch: false, peek: -1e9 }, SKIP_SEC = 1;
  for (const n of ["touchend", "touchcancel"]) addEventListener(n, e => { if (!e.touches.length) skipHold.touch = false; });
  function skipTick(sec) {
    const obs = !!(obsS && obsS.init && !obsS.play), active = cut.on ? cut.t < CUT_CARD || cut.t > CUT_CARD + 0.8 : obs && obsS.t > 1.2 && obsS.t < OBS.end - 1;
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : [];
    const padHeld = pads.some(p => p.buttons[3] && p.buttons[3].pressed), held = !!keys.KeyE || padHeld || skipHold.touch;
    if (!held) skipHold.armed = true;
    if (padHeld || pads.some(p => p.buttons.some(b => b.pressed))) skipHold.peek = performance.now();
    skipHold.t = active && held && skipHold.armed ? skipHold.t + sec : 0;
    if (skipHold.t >= SKIP_SEC) { skipHold.t = 0; skipHold.armed = false; if (cut.on) skipCutscene(); else obsS.keyHit = true; }
    const txt = tc.on ? "Hold to skip" : gp.on ? "Hold \u25B3 to skip" : "Hold E to skip", pc = Math.round(skipHold.t / SKIP_SEC * 100) + "%";
    let o = $("obsSkip"); if (!o) { o = document.createElement("div"); o.id = "obsSkip"; document.body.appendChild(o); }
    // the headset scene has no standing hint: it appears when you press something, and goes away again
    o.classList.toggle("on", active && obs && (skipHold.t > 0 || performance.now() - skipHold.peek < 2500));
    for (const n of [o, $("cineSkip")]) if (n) { if (n.textContent !== txt) n.textContent = txt; n.style.setProperty("--p", pc); }
  }
  function loop(now) {
    if (settingsOpen()) { last = now; if (!window.__manual) requestAnimationFrame(loop); return; }   // the settings panel freezes the game behind it
    const real = clamp((now - last) / 1000, 0, 0.05); skipTick(clamp((now - last) / 1000, 0, 0.25)); tickRunTimer(clamp((now - last) / 1000, 0, 0.25)); last = now;   // the timer keeps true time even when frames are slow
    const target = P.bulletTime ? CFG.slow : 1;
    ts += (target - ts) * (1 - Math.exp(-10 * real));
    const dt = real * ts; t += dt;
    audio.setTimeScale(ts);
    camera.getWorldDirection(lw); audio.setListener(camera.position, lw);
    let engaged = 0; for (const e of enemies) if (e.alive && e.mode === "engage") engaged++;
    combatV += (clamp(engaged / 3, 0, 1) - combatV) * (1 - Math.exp(-1.5 * real));
    audio.setCombat(cut.on ? 0 : combatV);
    pollGamepad(real); tcTick();
    if (P.bulletTime && P.alive) { hbT += real; if (hbT > 0.9) { hbT = 0; audio.play("heart", { bypass: true, vol: 0.45 }); } } else hbT = 0;
    if (cut.on) stepCutscene(real);
    else if (cs.on) stepCs2(real);
    else {
      if (plats.length) updatePlatforms(dt);
      if (P.alive || P.won) updatePlayer(real);
      if (desk.on || tws.length) deskTick(real);
      if (vid.on) videoTick(real);
      if (fin && fin.on) finTick(real);
      if (P.alive && !dbgPaused) { updateEnemies(dt); updateBullets(dt); }
      stepRags(dt);
    }
    if (death && !cut.on && !cs.on) updateDeath(real);
    if (lavaSink) updateLavaSink(real);
    if (voidSink) updateVoidSink(real);
    if (glitchForce) glitchV = Math.max(glitchV, glitchForce);
    if (vhsV > 0) { vhsTick += real; if (vhsTick > 0.25) { vhsTick = 0; const s = Math.floor(performance.now() / 1000); document.getElementById("vhsT").textContent = `${String(Math.floor(s / 3600) % 100).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; } }
    tracers.tick(real, dt, slowness());
    updateLaser();
    updateFx(real, dt); updateBlasts(real); updateBlackout(real);
    nodes.forEach(n => { if (n.alive) n.mesh.rotation.y += dt * 0.6; });
    if (lift) updateLift(real);
    updateInteract();
    if (!blackout) rackMats.forEach((m, i) => (m.emissiveIntensity = 1.8 + 0.5 * Math.sin(now / 1000 * 2.7 + i * 1.9)));
    { const F = FLOORS[floorIdx]; if (F.tick && !cut.on && P.alive) F.tick(real); }
    setObj();
    xhairEl.style.opacity = 1 - 0.6 * P.ads; xhairEl.style.visibility = inScene() ? "hidden" : "";
    if (inScene()) { mouseDown = false; adsHeld = false; }   // a button held into a scene does not fire when it ends
    el.hp.style.transform = `scaleX(${P.hp / 100})`;
    el.bt.style.transform = `scaleX(${P.bt / CFG.btMax})`;
    el.vig.classList.toggle("on", P.bulletTime);
    if (rainTex) rainTex.offset.y -= real * 0.05;
    btVis += ((P.bulletTime ? 1 : 0) - btVis) * (1 - Math.exp(-8 * real));
    hurtV = Math.max(0, hurtV - real * 3);
    grade.uniforms.uHeat.value = settings.reduceGlitch ? heatV * 0.4 : heatV; grade.uniforms.uHeatPos.value.copy(heatPos); grade.uniforms.uBright.value = settings.brightness; grade.uniforms.uAb.value = settings.aberration ? 1 : 0; grade.uniforms.uGrain.value = settings.grain ? 1 : 0; grade.uniforms.uTime.value = (now / 1000) % 100; grade.uniforms.uBT.value = btVis; grade.uniforms.uHurt.value = hurtV; grade.uniforms.uGlitch.value = glitchV * (settings.reduceGlitch ? 0.2 : settings.reduceFlash ? 0.5 : 1); grade.uniforms.uVHS.value = vhsV; grade.uniforms.uRes.value.set(innerWidth, innerHeight);
    if (bossCloth.length) { camera.updateMatrixWorld(); _cpm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _cfr.setFromProjectionMatrix(_cpm); }
    for (let i = bossCloth.length - 1; i >= 0; i--) { const bc = bossCloth[i]; if (!bc.g.parent) { if (!bc.g.userData.keep) { if (bc.gone === undefined) bc.gone = now; if (now - bc.gone > 4000) bossCloth.splice(i, 1); } continue; } bc.gone = undefined; if (!clothShown(bc)) continue; bc.g.updateMatrixWorld(true); for (const c of bc.P_.cloth || []) stepCloth(bc.F, c, now / 1000); }
    if ((shadowTick++ & 1) === 0) renderer.shadowMap.needsUpdate = true;   // shadows refresh every other frame
    composer.render();
    // Dynamic resolution: when the last second averaged slower than a 60 Hz frame, draw fewer pixels (down to 1.0). It only ever steps down, so it settles instead of hunting.
    if (settings.quality === "auto" && !window.__manual && !document.hidden) {
      dynAcc += Math.min(real, 0.05);
      if (++dynN >= 60) { const avg = dynAcc / dynN; dynAcc = 0; dynN = 0; const cur = renderer.getPixelRatio();
        if (avg > 0.0175 && cur > 1.05 && now - dynT > 1500 && now - last0 > 2000) { dynPR = Math.max(1, cur - 0.1); dynT = now; applyTier(tier, false); } }
    }
    // Step quality down if the device can't hold ~35 fps, up to three checks.
    if (settings.quality === "auto" && ++frameN > 60 && windows < 3 && now - last0 > 2000) {   // adaptive quality: any device that cannot hold about 35 fps steps down one tier; a fast machine stays on high
      frameAcc += real;
      if (frameN === 180) {
        if (frameAcc / 120 > 0.029 && tier < TIERS.length - 1) applyTier(tier + 1, true);
        frameAcc = 0; frameN = 60; windows++;
      }
    }
    if (!window.__manual) requestAnimationFrame(loop);
  }
  const QMAP = { high: 0, medium: 1, low: 2 };
  function applyQuality() { if (settings.quality === "auto") { windows = 0; frameN = 0; frameAcc = 0; } else applyTier(QMAP[settings.quality], false); }
  onSettingsChange(k => { if (k === "quality") applyQuality(); });
  applyTier(0, false); if (settings.quality !== "auto") applyQuality();
  // ---------- the player's arms in the first-person view ----------
  // Built from the player's own model: the same coat sleeves (cuff, folds, weave) and the same stylized hands, copied off the hero rig. Each arm runs from the wrist (its origin) back along
  // +y to the elbow and off the bottom of the screen. The hand is posed by where its palm sits (G), which way the fingers run (F), which way they curl (C), and where the elbow is (E).
  // Poses live in VM.tune / SG.tune so they can be adjusted in place.
  const VMK = 1.3;   // first-person hands are drawn a little large so a grip reads at arm's length
  function vmCopy(o) { const c = o.isMesh ? new THREE.Mesh(o.geometry, o.material) : new THREE.Group(); c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale); c.frustumCulled = false; o.children.forEach(k => c.add(vmCopy(k))); return c; }
  const vmHero = makePerson({ hero: true, suit: 0x16181d }), vmP = vmHero.parts; vmHero.r.updateMatrixWorld(true);
  function vmArm(parent, side) {
    const sh = side < 0 ? vmP.shL : vmP.shR, el = side < 0 ? vmP.elL : vmP.elR, hd = side < 0 ? vmP.handL : vmP.handR, mx = side < 0 ? -1 : 1;
    const root = new THREE.Group(), foreR = new THREE.Group(), fore = new THREE.Group(), hand = new THREE.Group(); parent.add(root); root.add(foreR, hand); foreR.add(fore);
    sh.children.forEach(k => { if (k !== el) fore.add(vmCopy(k)); });   // the upper sleeve
    const elC = new THREE.Group(); elC.position.copy(el.position); el.children.forEach(k => { if (k !== hd) elC.add(vmCopy(k)); }); fore.add(elC);   // the forearm sleeve with its cuff
    fore.position.copy(el.position).add(hd.position).negate();   // the wrist at the root, the elbow behind it
    const hmO = hd.children.find(c => c.userData && c.userData.fingers), hm = vmCopy(hmO); hand.add(hm); hand.scale.setScalar(VMK);
    return { root, fore: foreR, hand, fingers: hm.children.slice(1, 5).map(f => [f, f.children.find(c => c.isGroup)]), thumb: hm.children[5], mx };
  }
  const _vb = new THREE.Matrix4(), _vx = new THREE.Vector3(), _vy = new THREE.Vector3(), _vz = new THREE.Vector3();
  function vmPoseArm(A, p) {   // p: { G palm centre, F finger direction, C curl direction, E elbow direction, curl, thumb }
    const G = new THREE.Vector3(...p.G), F = new THREE.Vector3(...p.F).normalize(), C = new THREE.Vector3(...p.C), E = new THREE.Vector3(...p.E).normalize();
    C.addScaledVector(F, -C.dot(F)).normalize();   // the curl direction is across the fingers
    A.root.position.copy(G).addScaledVector(F, -0.04 * VMK).addScaledVector(C, -0.03 * VMK);
    _vy.copy(F).negate(); _vx.copy(C).multiplyScalar(A.mx); _vz.crossVectors(_vx, _vy); _vb.makeBasis(_vx, _vy, _vz); A.hand.quaternion.setFromRotationMatrix(_vb);
    _vy.copy(E); _vx.set(1, 0, 0).addScaledVector(_vy, -_vy.x).normalize(); _vz.crossVectors(_vx, _vy); _vb.makeBasis(_vx, _vy, _vz); A.fore.quaternion.setFromRotationMatrix(_vb);
    const cu = p.curl === undefined ? 1 : p.curl; A.fingers.forEach(([f, f2], i) => { f.rotation.x = -0.28 - 0.95 * cu; if (f2) f2.rotation.x = -0.45 - 0.75 * cu; if (i === 0 && p.index) { f.rotation.x = p.index[0]; if (f2) f2.rotation.x = p.index[1]; } });   // p.index: the trigger finger, held straighter
    A.thumb.rotation.set(0.1 - 0.25 * (p.thumb || 0), 0, -0.7 * A.mx + 0.5 * A.mx * (p.thumb || 0));
  }
  // The carbine: the right hand round the pistol grip with the wrist straight behind it, the left cupped under the handguard from the side.
  VM.tune = { R: { G: [0.03, -0.088, 0.108], F: [0, -0.2, -1], C: [-1, 0, 0.05], E: [0.15, -0.25, 1], curl: 1, thumb: 0.4 }, L: { G: [0, -0.04, -0.3], F: [0.85, 0.1, -0.45], C: [0, 1, 0], E: [-0.85, -0.25, 0.45], curl: 0.9, thumb: 0.4 } };
  VM.arms = { R: vmArm(VM.g, 1), L: vmArm(VM.g, -1) }; VM.pose = () => { vmPoseArm(VM.arms.R, VM.tune.R); vmPoseArm(VM.arms.L, VM.tune.L); }; VM.pose();
  // The stun gun: held in both hands, like a pistol, centred on the dot. Both palms sit on the back and sides of the grip and the fingers wrap round its front, the left over the right.
  SG.tune = { R: { G: [0.004, -0.082, 0.112], F: [-0.3, -0.12, -1], C: [-1, 0, 0.3], E: [0.8, -0.7, 0.5], curl: 1.25, thumb: 1, index: [-0.3, -0.4] }, L: { G: [-0.004, -0.1, 0.098], F: [0.3, -0.12, -1], C: [1, 0, 0.3], E: [-0.8, -0.7, 0.5], curl: 1.05, thumb: 1, index: [-0.4, -0.5] } };
  SG.arms = { R: vmArm(SG.g, 1), L: vmArm(SG.g, -1) }; SG.pose = () => { vmPoseArm(SG.arms.R, SG.tune.R); vmPoseArm(SG.arms.L, SG.tune.L); }; SG.pose();

  // Review hook: ?debug skips the intro, hides the capture card, and lets stills be saved as PNGs.
  if (location.search.includes("debug")) {
    el.card.classList.remove("show");
    // frame-by-frame stepping for the settings preview clips: __manual stops the free-running loop, __stepFrame(dt) runs one frame of dt seconds (0 just re-renders)
    window.__stepFrame = dt => loop(last + dt * 1000);
    window.__dbg = { run, render: () => composer.render(), bossCloth, bloom, composer, applyTier, TIERS, grade, scene, cnBuild, cnShow, driveGlide, SG, OPHEADS, pshot: (n, y, z, ry, fov, sz = 192) => { const pRT = new THREE.WebGLRenderTarget(sz, sz, { samples: 4 }); pRT.texture.colorSpace = THREE.SRGBColorSpace; const pm = portraitModel(n); pm.r.rotation.set(0, ry, 0); pScene.add(pm.r); pCam.fov = fov; pCam.updateProjectionMatrix(); pCam.position.set(0, y, z); pCam.lookAt(0, y, 0); const pv = renderer.getRenderTarget(); renderer.setRenderTarget(pRT); renderer.clear(); renderer.render(pScene, pCam); const buf = new Uint8Array(sz * sz * 4); renderer.readRenderTargetPixels(pRT, 0, 0, sz, sz, buf); renderer.setRenderTarget(pv); pScene.remove(pm.r); pCam.fov = 28; pCam.updateProjectionMatrix(); const cv = document.createElement("canvas"); cv.width = cv.height = sz; const cx = cv.getContext("2d"), id = cx.createImageData(sz, sz); for (let yy = 0; yy < sz; yy++) id.data.set(buf.subarray((sz - 1 - yy) * sz * 4, (sz - yy) * sz * 4), yy * sz * 4); cx.putImageData(id, 0, 0); return cv.toDataURL("image/png"); }, nullSeenSet: v => (nullSeen = v), gtao, renderer, CN, f5: () => f5, f6: () => f6, fin: () => fin, finaleStart, startEnding, finT: v => (fin.t = v), bossThrow, reloadRifle, goNextFloor, mansionAlert, elevatorGo, THREE, desk, vid, enemies, openDesktop, deskKey, intruderStart, hideStart, driveCollect, sitStart, seatClick, seatHover, setHov, tryStand, deskTick, tws, dcam, noteClose, deskOpenIcon, closeDesktop, videoStart, videoTick, mansionStun, f4: () => f4, setGlitch: v => (glitchV = v), keys, flash, playerFire, setSub, spawnEnemy, resolve, burst, P, ragStep, techKilled, ragdollAgent, rags, domeTick, simToggle, bkLeft, enemies, obsS: () => obsS, backS: () => backS, interactables, hallS: () => hallS, voidSink: () => voidSink, glitchOut, playerFire, killNode, setAds: v => (adsHeld = v), blockersN: () => blockers.length, shootN: () => shootables.length, renderInfo: () => ({ geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures, prog: renderer.info.programs ? renderer.info.programs.length : 0, lost: !!window.__contextLost, pr: renderer.getPixelRatio() }), damagePlayer, startCs2, lavaDeath, groundAt, plats, explodeTarget: i => explodeTarget(sim.targets[i]), simState: () => sim && ({ cp: sim.cp.name, count: sim.count, alive: sim.targets.filter(t => t.alive).length, t: +sim.t.toFixed(1) }), cs, P, keys, enemies, nodes, camera, VM, pause: v => (dbgPaused = v), loadFloor, padKey, openPad, useNearest, interactables,
      state: () => ({ floor: floorIdx, liftOpen: !!(lift && lift.open), found: f1 && f1.found, digits: f1 && f1.digits, t: f1 && +f1.t.toFixed(1), arrK: f1 && f1.arr && +f1.arr.k.toFixed(2), boxes: boxes.length, enemies: enemies.length, near: nearest && nearest.prompt }),
      shot(name) { composer.render(); const a = document.createElement("a"); a.href = canvas.toDataURL("image/png"); a.download = name + ".png"; a.click(); } };
  }
  requestAnimationFrame(loop);
}
