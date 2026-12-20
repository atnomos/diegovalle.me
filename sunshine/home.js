// Home scene: the tower at night in a storm, a dark figure waiting out front.
// createHome(canvas, opts) -> { walk(onArrive), dispose(), ready }
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { makeHero, stepCloth } from "./person.js";
import { Reflector } from "three/addons/objects/Reflector.js";

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

export function createHome(canvas, { audio: audio0 = null, reduce = false } = {}) {
  let audio = audio0;
  const dpr = Math.min(devicePixelRatio || 1, 1.5);   // the game caps at 1.5 too; 2x on a Retina screen is four times the pixels for no visible gain
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;

  const scene = new THREE.Scene();
  const FOG = new THREE.Color(0x0a1424);
  scene.fog = new THREE.FogExp2(FOG.clone(), 0.0085);
  scene.background = FOG.clone();

  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600);

  // ---------- lights (lightning drives these) ----------
  const hemi = new THREE.HemisphereLight(0x4a6a98, 0x0c1220, 0.95);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x6a88b8, 0.9);
  moon.position.set(-30, 50, 40); scene.add(moon);
  const bolt = new THREE.DirectionalLight(0xcfe0ff, 0);
  bolt.position.set(-25, 45, -40); scene.add(bolt);
  const doorLight = new THREE.PointLight(0x9fd0ff, 9, 30, 1.8);
  doorLight.position.set(0, 3.2, 11); scene.add(doorLight);

  // ---------- sky dome ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uT: { value: 0 }, uFlash: { value: 0 }, uDir: { value: new THREE.Vector3(0, 0.4, -1).normalize() } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `
      varying vec3 vD; uniform float uT, uFlash; uniform vec3 uDir;
      float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vD);
        float up = clamp(d.y, 0., 1.);
        vec3 base = mix(vec3(.06,.085,.14), vec3(.02,.03,.06), pow(up, .6));
        vec2 uv = d.xz / (d.y + .35) * 1.1 + vec2(uT*.012, uT*.004);
        float c = smoothstep(.35, .85, fbm(uv*1.6));
        float c2 = smoothstep(.3, .9, fbm(uv*3.2 + 4.));
        float cloud = clamp(c*.8 + c2*.35, 0., 1.);
        float near = pow(max(dot(d, normalize(uDir)), 0.), 3.);
        vec3 col = base + cloud * vec3(.03,.04,.06);
        col += uFlash * (vec3(.45,.55,.8) * (.25 + cloud*.9) * (.4 + near*1.6) + vec3(.9,.95,1.) * near * near * .5);
        col *= smoothstep(-.1, .06, d.y + .05) * .85 + .15;
        gl_FragColor = vec4(col, 1.);
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
  sky.renderOrder = -10; scene.add(sky);

  // ---------- textures ----------
  const makeFacade = lit0 => {
    const W = 512, H = 1024, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d");
    x.fillStyle = "#0b121c"; x.fillRect(0, 0, W, H);
    const cols = 16, rows = 48, cw = W / cols, rh = H / rows;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const lit = Math.random() < lit0;
      x.fillStyle = lit ? (Math.random() < 0.75 ? "#5fb4ff" : "#9fe8ff") : `rgb(${10 + (Math.random() * 10) | 0},${18 + (Math.random() * 12) | 0},${30 + (Math.random() * 16) | 0})`;
      x.fillRect(q * cw + 2, r * rh + 2, cw - 4, rh - 4);
    }
    x.strokeStyle = "#1f5f8f"; x.lineWidth = 3;   // gold mullions every 4 bays
    for (let q = 0; q <= cols; q += 4) { x.beginPath(); x.moveTo(q * cw, 0); x.lineTo(q * cw, H); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  };
  const makeLit = facadeTex => {   // emissive map: only the lit windows glow
    const src = facadeTex.image, c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
    const x = c.getContext("2d"); x.drawImage(src, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const lum = a[i] + a[i + 1]; if (lum < 260) { a[i] = a[i + 1] = a[i + 2] = 0; } }
    x.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  };

  const glow = (inner, outer) => {   // a soft round glow, written straight into a float texture (a canvas copy of it shows speckles in Safari)
    const rgba = str => str.match(/[\d.]+/g).map(Number), A = rgba(inner), N = 256, data = new Uint16Array(N * N * 4), H = THREE.DataUtils.toHalfFloat;
    const c = new THREE.Color().setRGB(A[0] / 255, A[1] / 255, A[2] / 255, THREE.SRGBColorSpace), a0 = A[3], a1 = rgba(outer)[3];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const r = Math.min(1, Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2)), k = (y * N + x) * 4;
      data[k] = H(c.r); data[k + 1] = H(c.g); data[k + 2] = H(c.b); data[k + 3] = H(a0 + (a1 - a0) * r);
    }
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  };

  // ---------- the building ----------
  const bld = new THREE.Group(); scene.add(bld);
  const glassMat = (repX, repY, lit0) => {
    const m = makeFacade(lit0); m.repeat.set(repX, repY);
    const e = makeLit(m); e.repeat.set(repX, repY);
    return new THREE.MeshStandardMaterial({ color: 0xffffff, map: m, emissive: 0xffffff, emissiveMap: e, emissiveIntensity: 0.4, roughness: 0.3, metalness: 0.5 });
  };
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.5, metalness: 0.6 });
  const goldMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3aa0ff).multiplyScalar(1.3) });
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); bld.add(m); return m; };

  const TOWER_H = 58, POD_H = 9;
  // tower rises behind the podium, in stepped crowns
  box(26, TOWER_H, 18, glassMat(2.6, 5.4, 0.045), 0, POD_H + TOWER_H / 2, -6);
  box(20, 10, 14, glassMat(2, 1, 0.05), 0, POD_H + TOWER_H + 5, -6);
  box(12, 8, 9, darkMat, 0, POD_H + TOWER_H + 14, -6);
  box(0.5, 16, 0.5, darkMat, 0, POD_H + TOWER_H + 26, -6);        // mast
  // corner gold edge lines on the tower
  for (const sx of [-13.05, 13.05]) box(0.25, TOWER_H + 10, 0.25, goldMat, sx, POD_H + (TOWER_H + 10) / 2, 3.05);
  // podium: two wings and a lintel, leaving a 7 m entrance gap
  const wingMat = glassMat(1.1, 0.5, 0.025);
  box(10, POD_H, 20, wingMat, -9, POD_H / 2, -2);
  box(10, POD_H, 20, wingMat, 9, POD_H / 2, -2);
  box(8, POD_H - 5, 20, darkMat, 0, 5 + (POD_H - 5) / 2, -2);
  box(8.2, 0.25, 20.2, goldMat, 0, 5.05, -2);
  box(10.4, 0.2, 20.4, goldMat, -9, POD_H, -2); box(10.4, 0.2, 20.4, goldMat, 9, POD_H, -2);
  // lobby: a bright warm back wall, floor strip and side walls
  const lobbyTex = (() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 128; const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, "#e6f6ff"); g.addColorStop(1, "#4f9ad0");
    x.fillStyle = g; x.fillRect(0, 0, 64, 128);
    x.fillStyle = "rgba(10,30,60,.55)"; for (let i = 8; i < 64; i += 16) x.fillRect(i, 0, 3, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const lobbyMat = new THREE.MeshBasicMaterial({ map: lobbyTex, color: new THREE.Color(0.8, 1.0, 1.25) });
  const lobbyBack = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), lobbyMat); lobbyBack.position.set(0, 2.5, 1.5); bld.add(lobbyBack);
  for (const sx of [-4, 4]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 5), lobbyMat); w.rotation.y = -Math.sign(sx) * Math.PI / 2; w.position.set(sx * 0.985, 2.5, 5.7); bld.add(w); }
  // canopy and its gold edge
  box(10, 0.3, 4.5, darkMat, 0, 5.15, 9.3); box(10.2, 0.12, 0.12, goldMat, 0, 4.95, 11.6);
  // glass doors that slide open
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x0b1a22, roughness: 0.05, metalness: 0.9, transparent: true, opacity: 0.5 });
  const doors = [-1, 1].map(s => {
    const g = new THREE.Group(); g.position.set(s * 1.75, 2.2, 8.2);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.4, 0.08), doorMat));
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 4.4, 0.12), goldMat); f.position.x = -s * 1.65; g.add(f);
    bld.add(g); return g;
  });
  // beacon on the mast
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a2a).multiplyScalar(4) }));
  beacon.position.set(0, POD_H + TOWER_H + 34.5, -6); bld.add(beacon);
  const beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow("rgba(255,60,60,1)", "rgba(255,60,60,0)"), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  beaconGlow.scale.set(9, 9, 1); beaconGlow.position.copy(beacon.position); bld.add(beaconGlow);

  // ---------- the billboard: the title, lit and flickering on the tower face ----------
  const BB_W = 17.6, BB_H = 6.4, BB_Y = 15.1;
  const signCv = document.createElement("canvas"); signCv.width = 2048; signCv.height = 744;
  const signTex = new THREE.CanvasTexture(signCv); signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 8;
  function drawSign() {
    const x = signCv.getContext("2d"), W = signCv.width, H = signCv.height;
    // A sunrise in a cold storm: the one warm thing in the scene. Pale gold at the top, burning down to a red horizon, a white-hot glow at the bottom edge.
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#ffd26e"); g.addColorStop(0.55, "#f58a2c"); g.addColorStop(1, "#c8341a");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const sun = x.createRadialGradient(W * 0.72, H * 1.05, 10, W * 0.72, H * 1.05, W * 0.55); sun.addColorStop(0, "rgba(255,244,200,.85)"); sun.addColorStop(1, "rgba(255,200,110,0)"); x.fillStyle = sun; x.fillRect(0, 0, W, H);
    const v = x.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.62); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(40,6,0,.55)"); x.fillStyle = v; x.fillRect(0, 0, W, H);
    // Stacked, left-aligned, heavy and wide: the title is the poster. Small furniture on the right, no words.
    x.fillStyle = "#1b0c0a"; x.textAlign = "left"; x.textBaseline = "alphabetic";
    x.font = '400 330px "Archivo Black", Impact, sans-serif';
    if ("letterSpacing" in x) x.letterSpacing = "-4px";
    const lines = ["DAWN IS", "GUARANTEED."], widest = Math.max(...lines.map(l => x.measureText(l).width));
    const fit = Math.min(300, Math.floor(330 * 1400 / widest));   // the longest line sets the size
    x.font = `400 ${fit}px "Archivo Black", Impact, sans-serif`;
    if ("letterSpacing" in x) x.letterSpacing = "-3px";
    const cap = fit * 0.72, gap = fit * 0.3, top = (H - (lines.length * cap + (lines.length - 1) * gap)) / 2;
    lines.forEach((l, i) => x.fillText(l, 150, top + cap + i * (cap + gap)));
    if ("letterSpacing" in x) x.letterSpacing = "0px";
    x.fillStyle = "rgba(27,12,10,.8)";
    x.fillRect(1640, 120, 6, 520);                                                              // a vertical rule
    x.save(); x.translate(1840, 260); x.beginPath(); x.arc(0, 0, 54, 0, Math.PI * 2); x.fill();   // a small sun
    for (let i = 0; i < 16; i++) { x.rotate(Math.PI / 8); x.fillRect(74, -5, i % 2 ? 26 : 40, 10); }
    x.restore();
    for (let i = 0; i < 4; i++) x.fillRect(1700, 450 + i * 34, i % 3 === 2 ? 190 : 290, 8);   // lines of small copy, as bars
    x.fillRect(1700, 640, 290, 6);
    signTex.needsUpdate = true;
  }
  drawSign();
  if (document.fonts && document.fonts.load) document.fonts.load('400 100px "Archivo Black"').then(drawSign).catch(() => {});
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, color: new THREE.Color(0.05, 0.05, 0.05), toneMapped: false });
  // A real structure: a thick steel frame around a recessed screen, a back box, legs braced to the podium roof,
  // a catwalk with a railing along the bottom, and lamp arms that reach over the top.
  const steel = new THREE.MeshStandardMaterial({ color: 0x232d3a, metalness: 0.85, roughness: 0.4 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x10161e, metalness: 0.8, roughness: 0.5 });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.2, 0.2) });
  const Zs = 6.4, FT = 0.8, FD = 1.3;                         // frame thickness and depth
  const bbBottom = BB_Y - BB_H / 2 - FT;
  const bb = (w, h, d, mat, x, y, z) => box(w, h, d, mat, x, y, z);
  const signPanel = new THREE.Mesh(new THREE.PlaneGeometry(BB_W, BB_H), signMat); signPanel.position.set(0, BB_Y, Zs + 0.35); bld.add(signPanel);
  bb(BB_W + 0.4, BB_H + 0.4, 0.5, steelDark, 0, BB_Y, Zs - 0.1);                                     // back box behind the screen
  bb(BB_W + 2 * FT, FT, FD, steel, 0, BB_Y + BB_H / 2 + FT / 2, Zs); bb(BB_W + 2 * FT, FT, FD, steel, 0, BB_Y - BB_H / 2 - FT / 2, Zs);   // top, bottom
  bb(FT, BB_H, FD, steel, -(BB_W / 2 + FT / 2), BB_Y, Zs); bb(FT, BB_H, FD, steel, BB_W / 2 + FT / 2, BB_Y, Zs);                             // sides
  const lip = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.7, 1.4) });                                   // thin cold edge light along the frame front
  bb(BB_W + 2 * FT, 0.08, 0.08, lip, 0, BB_Y - BB_H / 2 - FT + 0.04, Zs + FD / 2 + 0.01);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) bb(0.9, 0.9, FD + 0.3, steelDark, sx * (BB_W / 2 + FT * 0.5), BB_Y + sy * (BB_H / 2 + FT * 0.5), Zs);   // corner blocks
  // legs from the podium roof, with X bracing between them and a cross beam under the frame
  const legTop = bbBottom, legH = legTop - POD_H;
  for (const lx of [-7, 0, 7]) { bb(0.55, legH, 0.55, steel, lx, POD_H + legH / 2, Zs - 0.2); bb(1.2, 0.2, 1.2, steelDark, lx, POD_H + 0.1, Zs - 0.2); }
  for (const [x0, x1] of [[-7, 0], [0, 7]]) {
    const len = Math.hypot(x1 - x0, legH - 0.5), ang = Math.atan2(legH - 0.5, x1 - x0);
    for (const s of [1, -1]) { const d = bb(len, 0.14, 0.14, steel, (x0 + x1) / 2, POD_H + legH / 2, Zs - 0.2); d.rotation.z = s * ang; }
  }
  bb(BB_W + 2 * FT, 0.3, 0.6, steelDark, 0, legTop - 0.15, Zs - 0.2);
  // catwalk and railing across the bottom, in front of the legs
  const cwY = bbBottom - 0.15;
  bb(BB_W + 2 * FT + 1, 0.12, 1.6, steelDark, 0, cwY, Zs + 1.0);
  bb(BB_W + 2 * FT + 1, 0.07, 0.07, steel, 0, cwY + 1.0, Zs + 1.75); bb(BB_W + 2 * FT + 1, 0.05, 0.05, steel, 0, cwY + 0.5, Zs + 1.75);
  for (let i = -4; i <= 4; i++) bb(0.07, 1.0, 0.07, steel, i * 2.2, cwY + 0.5, Zs + 1.75);
  // lamp arms over the top, each throwing light down the screen
  const lamps = [];
  for (const lx of [-7.2, -2.4, 2.4, 7.2]) {
    bb(0.14, 0.14, 2.2, steel, lx, BB_Y + BB_H / 2 + FT + 0.1, Zs + 0.9);
    bb(0.14, 0.9, 0.14, steel, lx, BB_Y + BB_H / 2 + FT + 0.45, Zs + 0.1);
    const head = bb(0.9, 0.18, 0.5, steelDark, lx, BB_Y + BB_H / 2 + FT + 0.05, Zs + 1.95);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.34), lampMat); bulb.position.set(lx, BB_Y + BB_H / 2 + FT - 0.06, Zs + 1.95); bld.add(bulb); lamps.push(head);
  }
  const signLight = new THREE.PointLight(0xffa850, 0, 44, 1.5); signLight.position.set(0, BB_Y - 1, 14); scene.add(signLight);
  const signGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow("rgba(255,170,80,.55)", "rgba(255,170,80,0)"), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0 }));
  signGlow.scale.set(40, 22, 1); signGlow.position.set(0, BB_Y, Zs + 1); scene.add(signGlow);

  // ---------- ground: wet stone plaza ----------
  const rw = Math.max(256, Math.floor(innerWidth * dpr * 0.5)), rh = Math.max(256, Math.floor(innerHeight * dpr * 0.5));
  const mirror = new Reflector(new THREE.PlaneGeometry(240, 240), { color: 0x3e4a5c, textureWidth: rw, textureHeight: rh, clipBias: 0.003 });
  mirror.rotation.x = -Math.PI / 2; scene.add(mirror);
  const puddleAlpha = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d");
    x.fillStyle = "#777"; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const px = rnd(0, 512), py = rnd(0, 512), r = rnd(30, 120), g = x.createRadialGradient(px, py, 0, px, py, r);
      const v = (Math.random() * 120) | 0; g.addColorStop(0, `rgba(${v},${v},${v},.8)`); g.addColorStop(1, "rgba(119,119,119,0)");
      x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5); return t;
  })();
  const wet = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, alphaMap: puddleAlpha, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  wet.rotation.x = -Math.PI / 2; wet.position.y = 0.02; scene.add(wet);
  // slab joints
  const slabs = new THREE.GridHelper(120, 30, 0x1a2230, 0x141a26); slabs.position.y = 0.035; slabs.material.transparent = true; slabs.material.opacity = 0.45; scene.add(slabs);
  // warm spill on the stone in front of the doors
  const spillTex = glow("rgba(140,200,255,.85)", "rgba(140,200,255,0)");
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(26, 30), new THREE.MeshBasicMaterial({ map: spillTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.22, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(0, 0.06, 20); scene.add(spill);

  // street lamps
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xbfe0ff).multiplyScalar(1.6) });
  const lampGlowMat = new THREE.SpriteMaterial({ map: glow("rgba(150,205,255,.9)", "rgba(150,205,255,0)"), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 });
  const lampPoolMat = new THREE.MeshBasicMaterial({ map: spillTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.22, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  for (const [lx, lz] of [[-9, 14], [9, 14], [-9, 26], [9, 26], [-9, 40], [9, 40]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.4, 8), darkMat); pole.position.set(lx, 2.7, lz); scene.add(pole);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), lampHeadMat); head.position.set(lx, 5.5, lz); scene.add(head);
    const g = new THREE.Sprite(lampGlowMat); g.scale.set(4.4, 4.4, 1); g.position.copy(head.position); scene.add(g);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), lampPoolMat); pool.rotation.x = -Math.PI / 2; pool.position.set(lx, 0.06, lz); scene.add(pool);
  }

  // distant city: dark slabs with a few lit windows, in the haze behind and to the sides
  const city = new THREE.Group(); scene.add(city);
  {
    const cm = new THREE.MeshStandardMaterial({ color: 0x080c14, roughness: 0.7, metalness: 0.3, emissive: 0x0, fog: true });
    const winMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6fb8ff).multiplyScalar(0.8), fog: true });
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1, w = rnd(7, 16), h = rnd(14, 46), d = rnd(7, 14);
      const x = side * rnd(42, 150), z = rnd(-130, -20);
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cm); b.position.set(x, h / 2, z); city.add(b);
      const n = (Math.random() * 14) | 0;
      for (let k = 0; k < n; k++) { const wnd = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.4), winMat); wnd.position.set(x + rnd(-w / 2 + 1, w / 2 - 1), rnd(2, h - 1), z + d / 2 + 0.02); city.add(wnd); }
    }
  }

  // ---------- rain ----------
  const RAIN = 2400, rainPos = new Float32Array(RAIN * 6), rainSpd = new Float32Array(RAIN);
  const rx = () => rnd(-45, 45), rz = () => rnd(-12, 52);
  for (let i = 0; i < RAIN; i++) {
    const x = rx(), y = rnd(0, 50), z = rz();
    rainPos.set([x, y, z, x - 0.05, y + 0.9, z + 0.04], i * 6); rainSpd[i] = rnd(28, 40);
  }
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0x9fb8d8, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending });
  const rain = new THREE.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; scene.add(rain);

  // ---------- the figure ----------
  const figure = new THREE.Group(); scene.add(figure);
  // the player: the very same model the game uses (person.js), with the case in his right hand
  const hero = makeHero(), P_ = hero.P_; figure.add(hero.root);
  const body = hero.root, legs = [P_.thR, P_.thL], arms = [P_.shR, P_.shL], coat = P_.cloth[0].mesh;
  { const hand = P_.elL.children.find(c => c.isGroup), cm = new THREE.MeshStandardMaterial({ color: 0x17140f, roughness: 0.6 }); const c = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.42), cm); c.position.set(0, -0.26, 0); hand.add(c); }
  figure.scale.setScalar(1.15);
  const START_Z = 21, END_Z = 8.6;
  figure.position.set(0, 0, START_Z); figure.rotation.y = Math.PI;   // facing the building (-z)
  // a faint cold rim so the silhouette reads when lightning strikes
  const rim = new THREE.DirectionalLight(0x6f8fc0, 0.6); const fill = new THREE.DirectionalLight(0x7d93b8, 0.7); fill.position.set(2, 5, 30); fill.target = figure; scene.add(fill, fill.target); rim.position.set(-6, 8, -20); rim.target = figure; scene.add(rim, rim.target);

  // ---------- lightning ----------
  const boltGroup = new THREE.Group(); scene.add(boltGroup);
  const boltMat = new THREE.LineBasicMaterial({ color: 0xdfeaff, transparent: true, opacity: 1, fog: false, blending: THREE.AdditiveBlending, depthWrite: false });
  const boltGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow("rgba(190,210,255,.8)", "rgba(190,210,255,0)"), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
  boltGlow.scale.set(130, 130, 1); boltGroup.add(boltGlow);
  let boltLine = null;
  function newBolt() {
    if (boltLine) { boltGroup.remove(boltLine); boltLine.geometry.dispose(); }
    const side = Math.random() < 0.5 ? -1 : 1, x0 = side * rnd(30, 75), z0 = rnd(-150, -110);
    const pts = []; let x = x0, y = 135;
    while (y > 28) { pts.push(new THREE.Vector3(x, y, z0)); y -= rnd(5, 11); x += rnd(-8, 8);
      if (Math.random() < 0.18) { const bx = x, by = y; let ex = bx, ey = by; for (let k = 0; k < 3; k++) { pts.push(new THREE.Vector3(ex, ey, z0)); ex += side * rnd(3, 9); ey -= rnd(4, 9); } pts.push(new THREE.Vector3(bx, by, z0)); } }
    pts.push(new THREE.Vector3(x, 22, z0));
    boltLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), boltMat); boltLine.frustumCulled = false; boltGroup.add(boltLine);
    boltGlow.position.set(x0, 70, z0 - 5);
    skyMat.uniforms.uDir.value.set(x0, 70, z0).normalize();
    bolt.position.set(x0 * 0.6, 50, z0 * 0.5);
    return { x: x0, z: z0 };
  }
  let flash = 0, strikes = [], nextStrike = reduce ? Infinity : 3.2, thunderAt = -1, thunderVol = 0.5;
  function strike() {
    newBolt();
    const t = clock;
    strikes = [[0, 1], [0.08, 0.2], [0.15, 0.95], [0.27, 0.35], [0.36, 0.7], [0.55, 0]].map(([d, v]) => ({ at: t + d, v }));
    if (Math.random() < 0.4) strikes.push({ at: t + 0.7, v: 0.45 }, { at: t + 0.82, v: 0 });
    const delay = rnd(0.5, 2.4); thunderAt = t + delay; thunderVol = clamp(0.75 - delay * 0.17, 0.25, 0.7);
    nextStrike = t + rnd(6, 12);
  }
  function stepLightning() {
    let target = 0;
    let latest = -1; for (const s of strikes) if (clock >= s.at && s.at > latest) { latest = s.at; target = s.v; }
    flash += (target - flash) * 0.55;
    if (target === 0 && flash < 0.01) flash = 0;
    if (thunderAt > 0 && clock >= thunderAt) { thunderAt = -1; if (audio) audio.play("thunder", { bypass: true, vol: thunderVol }); }
    if (clock >= nextStrike) strike();
    const f = flash;
    skyMat.uniforms.uFlash.value = f;
    bolt.intensity = f * 5.5; rim.intensity = 0.6 + f * 3.2; hemi.intensity = 0.95 + f * 1.6;
    boltGroup.visible = f > 0.05; boltMat.opacity = clamp(f * 1.4, 0, 1); boltGlow.material.opacity = f;
    rainMat.opacity = 0.26 + f * 0.4;
    scene.fog.color.copy(FOG).lerp(new THREE.Color(0x4a5d80), f * 0.55); scene.background.copy(scene.fog.color);
    renderer.toneMappingExposure = 1.25 + f * 0.25;
  }

  // ---------- post ----------
  const rt = new THREE.WebGLRenderTarget(innerWidth * dpr, innerHeight * dpr, { type: THREE.HalfFloatType, samples: /^((?!chrome|android).)*safari/i.test(navigator.userAgent) ? 0 : 2 });   // Safari speckles on a multisampled half-float target
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr); composer.setSize(innerWidth, innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.5, 0.92);
  composer.addPass(bloom); composer.addPass(new OutputPass());

  let baseFov = 56;
  function onResize() {
    camera.aspect = innerWidth / innerHeight; baseFov = camera.aspect < 1 ? 78 : 56; camera.fov = baseFov;
    if (camera.aspect >= 1) camera.setViewOffset(innerWidth, innerHeight, -innerWidth / 6, 0, innerWidth, innerHeight); else camera.clearViewOffset();   // the left third belongs to the menu panel: push the view right so the tower sits in the other two thirds
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false); composer.setSize(innerWidth, innerHeight);
  }
  addEventListener("resize", onResize); onResize();

  // ---------- loop ----------
  let clock = 0, last = performance.now(), raf = 0, disposed = false;
  let walkT = -1, walkDone = null, walkNear = null, stepAcc = 0;
  // Sign power: dark until signOn(), then a stuttering start, then steady with a random flicker now and then.
  const SIGN_ON = 1.7, SIGN_OFF = 0.04;
  const POWER_UP = [[0, 0.04], [0.12, 1.8], [0.2, 0.04], [0.45, 1.6], [0.55, 0.04], [0.9, 1.9], [1.0, 0.3], [1.14, 1.9], [1.9, 0.04], [2.0, 1.7], [2.22, 0.06], [2.32, 1.8], [2.6, SIGN_ON]];
  let signT0 = -1, signSteady = false, signNext = 0, signBurst = null, signK = SIGN_OFF;
  function signSeq(seq, t) { let v = seq[0][1]; for (const [at, val] of seq) if (t >= at) v = val; return v; }
  function stepSign() {
    if (signT0 < 0) { signK = SIGN_OFF; }
    else if (!signSteady) {
      const t = clock - signT0; signK = signSeq(POWER_UP, t);
      if (!stepSign.heard && t >= 0.12) { stepSign.heard = true; if (audio) audio.play("signZap", { bypass: true, vol: 0.4 }); }
      if (t >= 2.6) { signSteady = true; signNext = clock + rnd(3, 6); }
    } else {
      signK = SIGN_ON * (1 + 0.035 * Math.sin(clock * 53) + 0.02 * Math.sin(clock * 17));
      if (!reduce) {
        if (!signBurst && clock >= signNext) {
          const n = 3 + ((Math.random() * 4) | 0); let tt = 0; signBurst = { t0: clock, seq: [[0, SIGN_OFF]] };
          for (let i = 0; i < n; i++) { tt += rnd(0.04, 0.16); signBurst.seq.push([tt, i % 2 ? SIGN_OFF : rnd(0.6, 1.9)]); }
          signBurst.seq.push([tt + rnd(0.05, 0.2), SIGN_ON]); signBurst.end = tt + 0.4;
          if (audio) audio.play("signZap", { bypass: true, vol: 0.25 });
        }
        if (signBurst) { const t = clock - signBurst.t0; signK = signSeq(signBurst.seq, t); if (t > signBurst.end) { signBurst = null; signNext = clock + rnd(3.5, 8); } }
      }
    }
    signMat.color.setScalar(signK * 0.5);
    const lit = clamp(signK / SIGN_ON, 0, 1.2);
    signLight.intensity = lit * 3.5; signGlow.material.opacity = lit * 0.14;
    lampMat.color.setScalar(0.12 + lit * 0.7);
  }
  const WALK = 9.0;
  const lookAt = new THREE.Vector3();

  function frame(now) {
    if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;
    skyMat.uniforms.uT.value = clock;
    stepLightning(); stepSign();

    // rain
    const a = rainGeo.attributes.position.array;
    for (let i = 0; i < RAIN; i++) {
      const o = i * 6, d = rainSpd[i] * dt;
      a[o + 1] -= d; a[o + 4] -= d;
      if (a[o + 1] < 0) { const x = rx(), y = rnd(36, 50), z = rz(); a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = x - 0.05; a[o + 4] = y + 0.9; a[o + 5] = z + 0.04; }
    }
    rainGeo.attributes.position.needsUpdate = true;
    beaconGlow.material.opacity = beacon.visible ? 0.4 + 0.6 * (Math.sin(clock * 2.4) > 0.55 ? 1 : 0.1) : 0;
    beacon.scale.setScalar(0.6 + 0.4 * (Math.sin(clock * 2.4) > 0.55 ? 1 : 0.1));
    doorLight.intensity = 9 + 1 * Math.sin(clock * 9.7) * Math.sin(clock * 3.1);

    // figure + camera
    let idle = 1;
    if (walkT >= 0) { walkT += dt; idle = 0; }
    // figure z by distance travelled, with a soft start
    const kk = walkT < 0 ? 0 : clamp(walkT / WALK, 0, 1);
    const dist = (kk < 0.1 ? 0.5 * kk * kk / 0.1 : kk - 0.05) / 0.95;   // eased start, constant after
    figure.position.z = START_Z + (END_Z - START_Z) * dist;
    const walking = walkT >= 0 && kk < 1 ? sstep(kk / 0.1) : 0;
    const ph = clock * 5.6;
    legs[0].rotation.x = Math.sin(ph) * 0.5 * walking; legs[1].rotation.x = -Math.sin(ph) * 0.5 * walking;
    arms[0].rotation.x = -Math.sin(ph) * 0.35 * walking; arms[1].rotation.x = Math.sin(ph) * 0.12 * walking;
    body.position.y = Math.abs(Math.sin(ph)) * 0.035 * walking;
    // the coat is a cloth sim: it hangs, swings with his stride, and the storm pushes the tails about
    hero.windK = 2.2 + 1.6 * Math.max(0, Math.sin(clock * 0.7)) + 3 * flash; hero.windSide = 2.4 * Math.sin(clock * 0.43) + 1.5 * Math.sin(clock * 1.9);
    figure.updateMatrixWorld(true); for (const c of P_.cloth) stepCloth(hero, c, clock);
    body.rotation.z = Math.sin(clock * 0.8) * 0.004;
    // idle: slow breathing and a coat tremble in the wind
    P_.head.position.y = 0.82 + Math.sin(clock * 1.3) * 0.006 * (1 - walking);
    if (walking > 0.5) { stepAcc += dt; if (stepAcc > 0.56) { stepAcc = 0; if (audio) audio.play("step", { bypass: true, vol: 0.45 }); } }
    // doors open as he nears
    const open = sstep((kk - 0.45) / 0.3);
    doors[0].position.x = -1.75 - open * 1.6; doors[1].position.x = 1.75 + open * 1.6;
    if (walkNear && walkT >= WALK - 1.4) { const f = walkNear; walkNear = null; f(); }
    if (walkT >= 0 && walkT >= WALK && walkDone) { const f = walkDone; walkDone = null; f(); }

    // camera: a slow drift while he waits, then a dolly that follows him in
    const drift = reduce ? 0 : 1;
    const cx = -4.6 + Math.sin(clock * 0.11) * 0.9 * drift + sstep(kk) * 3.2;
    const cy = 1.55 + Math.sin(clock * 0.15) * 0.12 * drift + sstep(kk) * 0.4;
    const cz = 31 - sstep(kk) * 12.5 - clock * 0.012 * idle;
    // while he waits the tower sits lower and smaller in the frame, leaving the sky above it for the big stacked title; the dolly eases that out
    const idleK = 1 - sstep(kk), room = camera.aspect < 1 ? 3 : 8;
    camera.fov = baseFov + room * idleK; camera.updateProjectionMatrix();
    camera.position.set(cx, cy, cz);
    lookAt.set(0.6 * (1 - kk), 7.6 + 4.6 * idleK - kk * 4.0 + Math.sin(clock * 0.1) * 0.3 * drift, 4 - kk * 2);
    camera.lookAt(lookAt);

    composer.render();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    signOn() { if (signT0 < 0) { signT0 = clock; if (reduce) signSteady = true; } },
    walk(onArrive, onNear) { if (walkT < 0) { walkT = 0; walkDone = onArrive; walkNear = onNear; } },
    walkLength: WALK,
    setAudio(a) { audio = a; },
    strikeNow() { strike(); },
    state: () => ({ clock, walkT, z: figure.position.z, flash }),
    // test hook: jump the clock (e.g. to see a strike) without waiting
    seek(t) { clock = t; },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); removeEventListener("resize", onResize);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { for (const key in x) if (x[key] && x[key].isTexture) x[key].dispose(); x.dispose(); }); });
      mirror.getRenderTarget().dispose(); rt.dispose(); composer.dispose(); renderer.dispose();
      setTimeout(() => { try { renderer.forceContextLoss(); } catch (e) {} }, 600);
    }
  };
}
