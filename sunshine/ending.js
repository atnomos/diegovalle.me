// The end of act one. Picks up on the rooftop after the fight: a second transport lands, flown by a friendly robot. You both board.
// In the air the robot turns a blaster on you, Thorne explains herself, shoots you out of the door and keeps the drive.
// Then: to be continued, the title, the credits. Everything is timed in seconds from the moment this takes over (u).
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const CREDITS = [
  ["CAST", ["The Soldier", "General Thorne", "General Null", "The Pilot"]],
  ["MUSIC AND SOUND", ["Synthesized in the game"]],
  ["MADE WITH", ["three.js"]],
  ["3D MODELS", [
    "Ammo Box by DanKit (Poly Haven, CC0)",
    "Wooden Military Crate by Prabhjinder Singh (Poly Haven, CC0)",
    "Vintage Cabinet 01 by Rico Cilliers (Poly Haven, CC0)",
    "Wooden Bookshelf Worn by Ulan Cabanilla (Poly Haven, CC0)",
    "Desk Lamp Arm 01 by Kuutti Siitonen and Yann Kervran (Poly Haven, CC0)",
    "Modern Arm Chair 01 by Vibrant Nordic (Poly Haven, CC0)",
    "Metal Office Desk by Ulan Cabanilla (Poly Haven, CC0)",
    "Office Desk - 18MB by Mehdi Shahsavan (CC BY 4.0)",
    "Computer Desk by draakon_4d (CC BY 4.0)",
    "Office Chair by Puneet Sharma (CC BY 4.0), simplified",
    "Executive Chair by vfx.raizyel (Sketchfab Standard)",
    "Closet by Amine (CC BY 4.0), doors animated",
    "Kh-23M air-to-groun missile by Jeyhun1985 (CC BY 4.0), textures reduced",
    "Apple iMac by abakaradoum (CC BY 4.0), screen redrawn",
    "Sketchfab models: sketchfab.com",
    "License: creativecommons.org/licenses/by/4.0",
  ]],
];

const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sm = (a, b, t) => { const k = cl((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// D: everything after her last line (the walk to the door, the shot, the fall) is timed as `e = t - D`, so the talk can grow without retiming it.
const D = 34.3, BLAST = 84.5 + D, DROP = 85.3 + D, BLACK = 98.5 + D, END = 146 + D;
const kf = (list, t) => { if (t <= list[0][0]) return list[0].slice(1); for (let i = 0; i < list.length - 1; i++) { const a = list[i], b = list[i + 1]; if (t < b[0]) { const k = sm(a[0], b[0], t); return a.slice(1).map((v, j) => lerp(v, b[j + 1], k)); } } return list[list.length - 1].slice(1); };

// Where she stands while she talks: [time, x, z, yaw]. She comes forward, paces to the open door, comes back, closes in on you.
const WALK = [[0, 0.55, -1.35, -0.5], [52.6, 0.55, -1.35, -0.5], [55, 0.2, -1.0, -0.85], [61, 0.2, -1.0, -0.85], [66, 0.82, -0.75, 1.25], [70, 0.82, -0.75, -1.05], [76, 0.3, -0.85, -1.05], [84, 0.3, -0.85, -1.05], [88, 0.05, -0.5, -1.2], [91, -0.08, -0.2, -1.57]];
// The walk to the door is choreographed in m = e + LEAD: it starts just after she takes the file, so the last words are said on the threshold.
const LEAD = 16.6;
// Faces: [time, brow (1 = fury, -1 = fear), brow lift, eyes (1 = normal), smile (1 = grin, -1 = snarl), jaw dropped]. Hers stays quiet: she is not enjoying this.
const FACE_HER = [[0, 0, 0, 1, 0.35, 0], [24, 0, 0, 1, 0.3, 0], [29, 0.2, 0, 0.82, 0, 0], [57, 0.1, 0, 0.9, 0, 0], [58, -0.1, 0.5, 0.95, 0.25, 0], [69, 0.1, 0.4, 0.85, 0.3, 0], [77, -0.1, 0.1, 0.75, -0.2, 0], [84, 0.25, 0, 0.8, 0.1, 0], [87, 0.2, 0.2, 0.8, 0.1, 0], [87.8, 0.25, 0.2, 0.75, 0.55, 0], [89.6, 0.25, 0.2, 0.75, 0.55, 0], [90.4, 0.4, 0, 0.9, -0.3, 0], [92.8, 1.1, 0, 1.15, -0.7, 0], [95, 0.45, 0, 0.8, -0.2, 0], [110, 0.2, 0, 0.8, -0.1, 0], [115, 0.35, 0, 0.75, 0.2, 0], [121, 0.4, 0, 0.7, 0, 0], [123, 0.1, 0.2, 0.75, 0.3, 0]];
const FACE_YOU = [[0, 0, 0, 1, 0, 0], [20.6, 0, 0, 1, 0, 0], [21.4, -0.8, 1, 1.6, -0.3, 0.55], [26, -0.9, 0.8, 1.35, -0.4, 0.15], [28.8, -0.9, 0.8, 1.35, -0.4, 0.1], [29.4, -0.6, 1.2, 1.7, -0.2, 0.45], [39, -0.7, 0.5, 1.1, -0.4, 0], [46, 0.25, 0.1, 0.85, -0.25, 0], [61, -0.2, 0.5, 1, -0.2, 0], [65, -0.6, 0.8, 1.2, -0.3, 0], [69.6, -0.8, 1.1, 1.6, -0.45, 0.35], [77, -0.5, 0.3, 1, -0.5, 0], [84, -0.8, 0.8, 1.3, -0.45, 0.1], [88.4, -0.9, 1, 1.6, -0.5, 0.3], [90.6, 0.8, 0, 0.85, -0.6, 0], [92.8, -0.4, 0.9, 1.5, -0.6, 0.35], [102, -0.7, 0.4, 1.1, -0.6, 0], [110, -0.9, 0.8, 1.2, -0.6, 0], [116, -0.6, 0.7, 1.4, -0.5, 0.2], [118.7, -0.8, 1, 1.6, -0.4, 0.4], [119, 0.6, 0, 0.12, -0.6, 1], [121, -1, 1.1, 1.65, -0.4, 0.75]];

export function createEnding({ S, camera, audio, setSub, makePerson, flash, makeSunshineDrive, onDone }) {
  const g = S.g, hl = S.hl;
  const mesh = (p, geo, m, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); p.add(q); return q; };
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
  const glow = (r, gr, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, gr, b), toneMapped: false });

  // ---------- the second transport: the same airframe, unarmed ----------
  const cannonAt = hl.children.indexOf(S.cn), mrAt = hl.children.indexOf(S.mr), trAt = hl.children.indexOf(S.tr);
  const ship = hl.clone(true); const mr = ship.children[mrAt], tr = ship.children[trAt];
  const drop = [ship.children[cannonAt]]; ship.traverse(o => { if (o.isLight) drop.push(o); });
  drop.forEach(o => o && o.removeFromParent());
  const strobes = []; ship.traverse(o => { if (o.isSprite) { o.scale.setScalar(0.28); strobes.push(o); } });
  ship.visible = true; ship.rotation.set(0, 0, 0); g.add(ship);
  const cab = new THREE.Group(); cab.scale.setScalar(1 / ship.scale.x); ship.add(cab);   // inside, everything is in metres
  const FLOOR = -0.99;
  const lampA = new THREE.PointLight(0xffd9a8, 2.6, 7, 1.6); lampA.position.set(0.3, 0.6, 0.2); cab.add(lampA);
  const lampB = new THREE.PointLight(0x7fa8ff, 4, 9, 1.6); lampB.position.set(2.2, 0.7, -0.6); cab.add(lampB);
  mesh(cab, new THREE.BoxGeometry(0.5, 0.12, 2.4), std(0x3a3d31), -1.02, FLOOR + 0.45, -0.2);   // the bench

  // ---------- the pilot: a service-issue military frame. Olive plate, gunmetal joints, one optic slit. Just another soldier, until it isn't ----------
  const shell = std(0x4b5138, { metalness: 0.35, roughness: 0.68 }), joint = std(0x24272a, { metalness: 0.75, roughness: 0.45 }), face = std(0x08090a, { metalness: 0.6, roughness: 0.2 }), trim = std(0x6b6e68, { metalness: 0.85, roughness: 0.4 }), web = std(0x2f3326, { roughness: 0.95 }), lens = glow(2.6, 1.3, 0.25);
  const rbox = (p, w, h, d, m, x = 0, y = 0, z = 0, r = 0.035) => mesh(p, new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), m, x, y, z);
  const ball = (p, r, m, x = 0, y = 0, z = 0) => mesh(p, new THREE.SphereGeometry(r, 24, 18), m, x, y, z);
  const rod = (p, a, b, h, m, x = 0, y = 0, z = 0) => mesh(p, new THREE.CylinderGeometry(a, b, h, 24), m, x, y, z);
  const axle = (p, r, len, m, x = 0, y = 0, z = 0) => { const q = rod(p, r, r, len, m, x, y, z); q.rotation.z = Math.PI / 2; return q; };
  const bot = new THREE.Group(); cab.add(bot);
  // the pilot's stool: while he flies he sits on something, not on air
  const stool = new THREE.Group(); stool.position.set(0, FLOOR, 1.95); cab.add(stool);
  rbox(stool, 0.4, 0.05, 0.42, joint, 0, 0.315, 0.02, 0.02); rod(stool, 0.035, 0.035, 0.29, trim, 0, 0.145, -0.15);
  const body = new THREE.Group(); bot.add(body);
  // hips, abdomen, chest: hard plates over a dark frame, with a load rig across the front
  rbox(body, 0.33, 0.13, 0.22, joint, 0, 0.75, 0, 0.02); rbox(body, 0.12, 0.13, 0.05, shell, 0, 0.73, 0.12, 0.008);
  for (const sx of [-1, 1]) rbox(body, 0.07, 0.16, 0.2, shell, sx * 0.18, 0.74, 0, 0.012);
  for (let i = 0; i < 3; i++) rbox(body, 0.21 + i * 0.015, 0.045, 0.16, i % 2 ? trim : joint, 0, 0.85 + i * 0.05, 0, 0.008);
  rbox(body, 0.44, 0.31, 0.26, shell, 0, 1.13, 0, 0.035);
  rbox(body, 0.36, 0.15, 0.05, shell, 0, 1.19, 0.135, 0.012).rotation.x = -0.12;
  rbox(body, 0.36, 0.022, 0.02, web, 0, 1.085, 0.14, 0.004);
  for (const x of [-0.115, 0, 0.115]) { rbox(body, 0.095, 0.11, 0.055, web, x, 1.02, 0.145, 0.012); rbox(body, 0.097, 0.03, 0.06, web, x, 1.07, 0.147, 0.008); }
  for (const sx of [-1, 1]) rbox(body, 0.055, 0.2, 0.02, web, sx * 0.14, 1.23, 0.155, 0.006);
  rbox(body, 0.07, 0.022, 0.006, lens, -0.08, 1.22, 0.172, 0.002);   // a unit tab
  rbox(body, 0.3, 0.28, 0.13, web, 0, 1.13, -0.18, 0.025); for (const sx of [-1, 1]) rod(body, 0.035, 0.035, 0.24, joint, sx * 0.09, 1.13, -0.26);
  rod(body, 0.006, 0.008, 0.34, joint, 0.13, 1.44, -0.2);   // whip antenna
  rod(body, 0.065, 0.085, 0.09, joint, 0, 1.31, 0);
  // head: a flat-topped helmet, a recessed face, one slit that does not blink
  const bh = new THREE.Group(); bh.position.set(0, 1.45, 0); body.add(bh);
  rbox(bh, 0.22, 0.17, 0.2, joint, 0, -0.01, 0, 0.02);
  rbox(bh, 0.28, 0.1, 0.27, shell, 0, 0.085, -0.008, 0.038); rbox(bh, 0.29, 0.028, 0.09, shell, 0, 0.055, 0.105, 0.006).rotation.x = 0.18;
  rbox(bh, 0.2, 0.07, 0.03, face, 0, 0.005, 0.1, 0.006);
  rbox(bh, 0.15, 0.016, 0.01, lens, 0, 0.008, 0.118, 0.003);
  rbox(bh, 0.13, 0.065, 0.06, shell, 0, -0.07, 0.085, 0.012); for (const x of [-0.03, 0, 0.03]) rbox(bh, 0.012, 0.04, 0.01, face, x, -0.072, 0.117, 0.002);
  for (const sx of [-1, 1]) { rbox(bh, 0.045, 0.11, 0.1, shell, sx * 0.135, -0.005, -0.01, 0.012); axle(bh, 0.026, 0.02, trim, sx * 0.165, -0.005, -0.01); }
  rbox(bh, 0.05, 0.035, 0.08, joint, -0.09, 0.148, 0.02, 0.008); axle(bh, 0.012, 0.012, lens, -0.09, 0.148, 0.065);
  // legs: armoured thighs, knee guards, shins, boots
  const legs = [-0.11, 0.11].map(x => { const th = new THREE.Group(); th.position.set(x, 0.74, 0); bot.add(th); axle(th, 0.058, 0.11, joint);
    rbox(th, 0.13, 0.25, 0.14, shell, 0, -0.175, 0.008, 0.022); rbox(th, 0.135, 0.03, 0.145, web, 0, -0.2, 0.008, 0.006);
    const kn = new THREE.Group(); kn.position.y = -0.35; th.add(kn); axle(kn, 0.048, 0.14, joint); rbox(kn, 0.1, 0.11, 0.05, shell, 0, -0.005, 0.066, 0.016);
    rbox(kn, 0.085, 0.24, 0.09, joint, 0, -0.17, -0.01, 0.012); rbox(kn, 0.12, 0.21, 0.07, shell, 0, -0.18, 0.042, 0.018);
    rbox(kn, 0.145, 0.09, 0.25, joint, 0, -0.345, 0.04, 0.018); rbox(kn, 0.15, 0.022, 0.26, face, 0, -0.38, 0.042, 0.006); rbox(kn, 0.13, 0.04, 0.09, shell, 0, -0.302, 0.11, 0.012);
    return { th, kn }; });
  // arms point along +z from the shoulder, so lookAt() aims them
  const arm = sx => { const a = new THREE.Group(); a.position.set(sx * 0.29, 1.21, 0); body.add(a); axle(a, 0.06, 0.1, joint);
    const pad = rbox(a, 0.13, 0.1, 0.17, shell, sx * 0.025, 0.045, 0.01, 0.025); pad.rotation.z = -sx * 0.22;
    rbox(a, 0.085, 0.085, 0.2, shell, 0, 0, 0.155, 0.014); axle(a, 0.045, 0.105, joint, 0, 0, 0.28); rbox(a, 0.105, 0.1, 0.2, shell, 0, 0, 0.4, 0.018); rbox(a, 0.06, 0.02, 0.1, web, 0, 0.058, 0.39, 0.005); rbox(a, 0.08, 0.08, 0.025, joint, 0, 0, 0.51, 0.006);
    rbox(a, 0.085, 0.06, 0.075, joint, 0, 0, 0.55, 0.012);
    for (const fx of [-0.026, 0, 0.026]) rbox(a, 0.022, 0.028, 0.065, face, fx, 0.014, 0.607, 0.005);
    rbox(a, 0.022, 0.024, 0.055, face, -sx * 0.04, -0.028, 0.585, 0.005); return a; };
  const armR = arm(-1), armL = arm(1);
  const blaster = color => { const b = new THREE.Group(); rbox(b, 0.075, 0.1, 0.26, joint, 0, 0, 0.06, 0.018); rod(b, 0.032, 0.032, 0.2, face, 0, 0.012, 0.27).rotation.x = Math.PI / 2; mesh(b, new THREE.TorusGeometry(0.036, 0.009, 8, 20), color, 0, 0.012, 0.37); rbox(b, 0.05, 0.13, 0.07, face, 0, -0.1, -0.02, 0.012); return b; };
  const botGun = blaster(glow(2.6, 1.3, 0.25)); botGun.position.set(0, 0.035, 0.56); botGun.scale.setScalar(0.82); botGun.visible = false; armR.add(botGun);

  // ---------- the two of you ----------
  const dress = (o, lk) => { const p = makePerson({ ...o, lk: { ...lk, nobake: true } }); p.r.scale.setScalar(0.94); cab.add(p.r); return p; };
  const hero = dress({ hero: true }, { hero: true, suit: 0x16181d, skin: 0xc9a58f, hair: 0x1b1511 }), th = dress({ cap: true }, { cap: true, skin: 0xd8b49c, hair: 0x3d2a1f });
  // a face you can act with: the drawn eyes and brows move, and the fixed lips are swapped for a mouth that bends and opens
  const faceOf = p => { const head = p.parts.head, eyes = [], brows = [], lips = []; let z = 0.09;
    for (const m of [...head.children]) { if (!m.isMesh) continue; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox, c = b.getCenter(V(0, 0, 0)).multiply(m.scale).add(m.position), w = (b.max.x - b.min.x) * m.scale.x;
      if (w > 0.075) continue;
      if (Math.abs(c.y - 0.034) < 0.006 && Math.abs(Math.abs(c.x) - 0.0305) < 0.008 && w < 0.022) eyes.push({ m, s: m.scale.clone() });
      else if (c.y > 0.047 && c.y < 0.07 && Math.abs(c.x) > 0.018 && c.z > 0.05) { const at = b.getCenter(V(0, 0, 0)); m.geometry = m.geometry.clone().translate(-at.x, -at.y, -at.z); m.position.add(at); brows.push({ m, y: m.position.y, side: Math.sign(at.x) }); }
      else if (c.y > -0.05 && c.y < -0.025 && Math.abs(c.x) < 0.012 && c.z > 0.05 && w < 0.05) { lips.push(m); z = Math.max(z, c.z); } }
    lips.forEach(m => (m.visible = false));
    const ud = head.userData.mouth; if (ud) { ud.line.visible = false; ud.mo.visible = false; }
    const ink = std(0x4a1c18, { roughness: 0.6 }), lip = [-1, -0.5, 0, 0.5, 1].map(k => mesh(head, new THREE.CylinderGeometry(0.0026, 0.0026, 0.0095, 8), ink, k * 0.0165, -0.036, z + 0.001 - Math.abs(k) * 0.003));
    const hole = mesh(head, new THREE.SphereGeometry(1, 16, 12), glow(0.04, 0.005, 0.005), 0, -0.04, z - 0.002);
    return (brow, lift, open, smile, jaw, talk) => {
      eyes.forEach(e => e.m.scale.set(e.s.x * (open > 1 ? 1 + 0.25 * (open - 1) : 1), e.s.y * open, e.s.z));
      brows.forEach(b => { b.m.rotation.z = b.side * brow * 0.42; b.m.position.y = b.y + 0.009 * lift - 0.004 * Math.max(0, brow); });
      const o = Math.max(jaw, talk);
      lip.forEach((m, i) => { const k = (i - 2) / 2; m.position.y = -0.036 + smile * 0.0085 * (k * k - 0.35) + o * 0.0035 * (1 - k * k); m.rotation.z = Math.PI / 2 + Math.atan(smile * 0.0085 * 2 * k / 0.0165); });
      hole.visible = o > 0.05; hole.scale.set(0.013 + 0.004 * o, 0.0015 + 0.012 * o, 0.004); hole.position.y = -0.037 - 0.008 * o + smile * -0.002; }; };
  const faceHer = faceOf(th), faceYou = faceOf(hero);
  hero.parts.handR.children.forEach(c => { if (c.isGroup && !c.userData.fingers) c.visible = false; });   // he hands the carbine over at the door
  for (const h of [hero.parts.handL, th.parts.handL]) h.traverse(m => { if (m.isMesh && m.material.color && m.material.color.getHex() === 0xe4b53a) m.visible = false; });
  const folder = new THREE.Group(); mesh(folder, new THREE.BoxGeometry(0.26, 0.34, 0.025), std(0xe4b53a, { roughness: 0.85, emissive: 0x2a1c00 })); const dr = makeSunshineDrive(); dr.position.set(0, 0.04, 0.022); dr.rotation.x = Math.PI / 2; folder.add(dr); cab.add(folder);
  const herGun = blaster(glow(3, 0.5, 0.4)); herGun.visible = false; cab.add(herGun);
  const bolt = mesh(cab, new THREE.CylinderGeometry(0.035, 0.035, 1, 12), glow(6, 1.6, 1.2)); bolt.visible = false;
  const boltL = new THREE.PointLight(0xff6a50, 0, 9, 1.4); cab.add(boltL);
  const rim = new THREE.PointLight(0x9fc0ff, 0, 8, 1.4); g.add(rim);   // moonlight that follows you down, so you read against the sky

  // Poses. `sit` folds hips and knees; arms swing forward with negative x.
  const pose = (p, o) => { const P = p.parts, s = o.sit || 0;
    P.thL.rotation.x = P.thR.rotation.x = -1.5 * s; P.knL.rotation.x = P.knR.rotation.x = 1.5 * s;
    p.aL.rotation.set(o.aLx || 0, 0, o.aLz === undefined ? 0.07 : o.aLz); p.aR.rotation.set(o.aRx || 0, 0, o.aRz === undefined ? -0.07 : o.aRz);
    P.elL.rotation.x = o.eL === undefined ? -0.15 : o.eL; P.elR.rotation.x = o.eR === undefined ? -0.15 : o.eR;
    P.head.rotation.set(o.hx || 0, o.hy || 0, o.hz || 0); };
  const put = (p, x, y, z, ry) => { p.r.position.set(x, y, z); p.r.rotation.set(0, ry, 0); };

  // Feet: the stride is driven by the ground actually covered (and by turning), so nobody glides. Returns [phase, how much to swing].
  const step = () => ({ x: null, z: 0, y: 0, ph: 0, amp: 0 });
  const track = (s, x, z, yaw, dt) => { const d = s.x === null ? 0 : Math.hypot(x - s.x, z - s.z), turn = s.x === null ? 0 : Math.abs(Math.atan2(Math.sin(yaw - s.y), Math.cos(yaw - s.y))), m = d > 0.4 || turn > 1 ? 0 : d + turn * 0.16;
    s.x = x; s.z = z; s.y = yaw; if (dt > 0) { s.ph += m / 0.68 * Math.PI; s.amp += (cl(m / dt / 0.45) - s.amp) * Math.min(1, dt * 10); } return s; };
  const stride = (p, s) => { if (s.amp < 0.02) return; const P = p.parts, a = s.amp, si = Math.sin(s.ph), co = Math.cos(s.ph);
    P.thL.rotation.x += -si * 0.42 * a; P.thR.rotation.x += si * 0.42 * a; P.knL.rotation.x += Math.max(0, co) * 0.8 * a; P.knR.rotation.x += Math.max(0, -co) * 0.8 * a; p.r.position.y -= si * si * 0.07 * a; };
  const gHero = step(), gHer = step(), gBot = step();
  const ROOF = -1.82;   // the roof, seen from inside the landed cabin: getting aboard is a climb
  const sill = x => 0.2 * sm(0.94, 1.1, x);   // the sponson stands 20 cm proud of the deck: step up onto it, not into it
  const aboard = x => lerp(FLOOR + sill(x), ROOF, sm(1.3, 1.85, x));

  // ---------- the screen: letterbox, black, title, credits ----------
  const ui = document.createElement("div"); ui.id = "endui";
  ui.innerHTML = '<i class="bar t"></i><i class="bar b"></i><div class="black"></div><div class="tbc">TO BE CONTINUED</div><div class="title">SUNSHINE<br>PROTOCOL<small>act one</small></div><div class="roll"><div class="list">' +
    CREDITS.map(([h, l]) => `<h3>${h}</h3>` + l.map(x => `<p>${x}</p>`).join("")).join("") + '<p class="c">&copy; 2026 Diego Valle</p></div></div><div class="again">Press R to start over</div>';
  document.body.appendChild(ui); document.body.classList.add("ending");
  const q = s => ui.querySelector(s), black = q(".black"), tbc = q(".tbc"), title = q(".title"), list = q(".list"), again = q(".again");

  // ---------- the script ----------
  const BOSS = "GENERAL THORNE", ev = [];
  const at = (t, fn) => ev.push([t, fn]), speaking = {}, say = (t, who, txt) => at(t, () => { setSub(who, txt); speaking[who] = t + Math.min(3.6, 0.3 + txt.length * 0.055); }), hush = t => at(t, () => setSub(null));
  at(0.2, () => audio.music("epic", { fade: 2 }));
  say(6.0, BOSS, "Move, soldier. Before they regroup."); hush(9.0);
  at(9.4, () => audio.stopMusic(5));
  say(13.0, "YOU", "Package is secure, General."); say(16.0, BOSS, "Good."); hush(18.4);
  at(20.6, () => audio.play("laserCharge", { bypass: true, vol: 0.9 }));
  say(22.4, "YOU", "General! Shoot it!"); hush(26.0);
  say(28.8, BOSS, "...No."); at(28.8, () => audio.music("evil", { fade: 0.05 }));
  say(32.0, "YOU", "What is this?");
  say(35.0, BOSS, "The end of your assignment.");
  say(39.0, "YOU", "I did everything you asked.");
  say(42.2, BOSS, "You did. That's the problem.");
  say(46.4, "YOU", "He kept saying it couldn't leave the building. Why?");
  say(50.8, BOSS, "He was afraid of it.");
  say(54.4, "YOU", "Of his own work?");
  say(57.6, BOSS, "Who said it was his?"); hush(61.0);
  say(64.5, "YOU", "...Who made it, General?");
  say(69.0, BOSS, "Who do you think sent you to get it?");
  say(73.6, "YOU", "Were you ever going to destroy it?");
  say(77.0, BOSS, "I spent years on it.");
  say(80.2, "YOU", "Command doesn't know about any of this, do they?");
  say(83.8, BOSS, "One person does.");
  say(85.6, "YOU", "What happens when you use it?"); hush(87.6);
  say(88.4, "YOU", "...Nobody would see it coming.");
  say(90.6, "YOU", "This goes to Command.");
  at(91.8, () => audio.play("paper", { bypass: true, vol: 0.8 }));
  say(92.8, BOSS, "It is MINE."); hush(95.4);
  at(92.8, () => audio.play("impact", { bypass: true, vol: 0.7 }));
  say(102.6, BOSS, "I can handle one soldier...");
  say(106.0, BOSS, "...but imagine the mayhem if everyone found out.");
  say(110.0, BOSS, "You'd tell them. You're that sort. I can't afford to keep you alive.");
  say(114.6, BOSS, "No witnesses on a stealth mission. Remember?"); hush(117.8);
  at(117.4, () => audio.play("laserCharge", { bypass: true, vol: 0.7 }));
  at(BLAST, () => { flash("#ffb0a0", 0.85, 500); audio.play("laserFire", { bypass: true, vol: 1 }); audio.play("impact", { bypass: true, vol: 0.9 }); });
  at(BLACK, () => { black.style.transition = "none"; black.style.opacity = 1; wind.stop(0.4); rotor.stop(0.4); audio.play("blackBoom", { bypass: true, vol: 1.5 }); });
  at(BLACK + 2.0, () => (tbc.style.opacity = 1));
  at(BLACK + 6.0, () => (tbc.style.opacity = 0));
  at(BLACK + 7.5, () => (title.style.opacity = 1));
  at(BLACK + 13.5, () => (title.style.opacity = 0));
  at(END, () => { again.style.opacity = 1; onDone(); });

  const wind = audio.loop("rainLoop", { vol: 0.05, fade: 1 }), rotor = audio.loop("heliLoop", { vol: 0.2, fade: 1 });
  let u = 0, shake = 0;

  // The ship: down onto the roof, then up and away over the city.
  const LAND = V(7, 1.82, 7);
  function fly(t) {
    const down = sm(0, 4.6, t), up = sm(9.5, 17, t), away = Math.max(0, t - 12);
    ship.position.set(LAND.x + 12 * (1 - down) + away * 0.22, LAND.y + 16 * Math.pow(1 - down, 1.6) + 22 * up + Math.sin(t * 1.3) * 0.12 * up, LAND.z + 10 * (1 - down) + away * 0.9);
    ship.rotation.set(0.05 * up + 0.012 * Math.sin(t * 0.9) * up, 0, 0.02 * Math.sin(t * 0.7) * up);
    mr.rotation.y += 0.5; tr.rotation.y -= 0.45;
  }

  const hw = V(0, 0, 0), tmp = V(0, 0, 0), fall = { p: V(0, 0, 0), v: V(0, 0, 0), on: false };
  function actors(t, dt) {
    const bob = Math.sin(t * 2.2) * 0.006, e = t - D;
    // robot: helps you up into the ship, flies, then stands up and turns round
    const turn = sm(19.0, 20.8, t);
    const up_ = sm(19.0, 19.7, t), go = sm(19.5, 21.2, t), bsit = t < 9.4 ? 0 : 1 - up_;
    const hb = sm(5.2, 8.8, t), hbx = lerp(3.8, 0.9, hb), hbz = lerp(1.2, 0.35, hb);   // where you are on the way up
    if (t < 9.4) { bot.position.set(1.0, FLOOR, -0.4); bot.rotation.y = Math.atan2(hbx - 1.0, hbz + 0.4); }
    else { bot.position.set(lerp(0, -0.44, go), FLOOR - 0.33 * bsit, lerp(1.95, 0.92, go)); bot.rotation.y = lerp(0, Math.PI + 0.42, turn); }
    const gb = track(gBot, bot.position.x, bot.position.z, bot.rotation.y, dt), bs = Math.sin(gb.ph) * gb.amp, bc = Math.cos(gb.ph);
    legs.forEach((l, i) => { const k = i ? 1 : -1; l.th.rotation.x = -1.5 * bsit + k * bs * 0.4; l.kn.rotation.x = 1.5 * bsit + Math.max(0, -k * bc) * 0.75 * gb.amp; });
    bot.position.y -= bs * bs * 0.05; body.position.y = bob;
    armL.rotation.set(1.35, 0, 0); armL.scale.z = 1;
    armR.rotation.set(1.35, 0, 0); botGun.visible = t > 20.0 && e < 78;
    bh.rotation.set(0, 0, 0);

    // you
    const m = e + LEAD, stand = sm(77.8, 79.0, m), walk = sm(79.0, 81.8, m), about = sm(81.6, 82.6, m);
    if (t < DROP) {
      const board = sm(5.2, 8.8, t);
      if (t < 9.4) { const x = lerp(3.8, 0.9, board), z = lerp(1.2, 0.35, board); put(hero, x, aboard(x), z, -Math.PI / 2); pose(hero, {}); const g_ = track(gHero, x, z, -Math.PI / 2, dt), si = Math.sin(g_.ph) * g_.amp;
        hero.aL.rotation.x = si * 0.4; hero.aR.rotation.x = -si * 0.4; stride(hero, g_); const climb = Math.sin(Math.PI * sm(1.3, 1.85, x)); hero.parts.thL.rotation.x -= 0.8 * climb; hero.parts.knL.rotation.x += 1.0 * climb; }
      else {
        const sit = 1 - stand, hands = sm(21.6, 22.3, t) * (1 - sm(46, 48.5, t)), tug = sm(90.8, 91.6, t) * (1 - sm(92.8, 93.4, t));
        const x = lerp(lerp(-0.92, -0.62, stand), 1.3, walk), z = lerp(-0.1, -0.3, walk), yaw = Math.PI / 2 + Math.PI * about;
        put(hero, x, FLOOR + sill(x) - 0.42 * sit + bob, z, yaw);
        const kick = sm(BLAST, BLAST + 0.12, t), grab = Math.max(sm(82.3, 82.9, m), tug);
        pose(hero, { sit, aLx: -0.55 * sit - 1.1 * hands - 0.9 * grab - 0.7 * kick, aRx: -0.55 * sit - 1.1 * hands - 0.9 * grab - 0.7 * kick, aLz: 0.07 + 0.35 * hands + 0.6 * kick, aRz: -0.07 - 0.35 * hands - 0.6 * kick, eL: -0.9 * sit - 0.9 * grab + 0.5 * kick, eR: -0.9 * sit - 0.9 * grab + 0.5 * kick,
          hx: 0.08 - 0.3 * kick, hy: 0.35 * sm(24.4, 25.0, t) * (1 - sm(31, 32, t)) - 0.25 * sm(20.8, 21.4, t) * (1 - sm(24.4, 25.0, t)) + 0.3 * sm(32, 33, t) * (1 - sm(75, 76, m)) });
        stride(hero, track(gHero, x, z, yaw, dt));
        const up_ = Math.sin(Math.PI * cl((x - 0.78) / 0.36)); hero.parts.thL.rotation.x -= 0.6 * up_; hero.parts.knL.rotation.x += 0.8 * up_;   // the step up
        // leaning out over nothing, heels on the edge, held by the collar, then knocked back
        hero.r.rotation.order = "YXZ"; hero.r.rotation.x = -(0.2 * sm(82.6, 83.6, m) + 0.14 * kick);
      }
    } else {
      // gone: he drops away, turned to the sky, arms up
      if (!fall.on) { fall.on = true; hero.r.updateWorldMatrix(true, false); g.attach(hero.r); fall.p.copy(hero.r.position); fall.v.set(4.6, -0.4, -0.5).applyQuaternion(ship.quaternion); }
      const age = t - DROP, slow = age < 4 ? 0.45 : 1;
      fall.v.y -= 7 * dt * slow; fall.v.y = Math.max(fall.v.y, -7); fall.p.addScaledVector(fall.v, dt * slow); fall.p.y = Math.max(fall.p.y, -50);
      hero.r.position.copy(fall.p); hero.r.rotation.x -= dt * 0.5 * slow * (1 - sm(0, 3.5, age)); hero.r.rotation.z = Math.sin(age * 1.4) * 0.12;
      pose(hero, { aLx: -2.2 + Math.sin(age * 5) * 0.2, aRx: -1.9 + Math.cos(age * 4) * 0.2, aLz: 0.6, aRz: -0.6, eL: -0.4, eR: -0.5, hx: -0.1 });
      hero.parts.thL.rotation.x = -0.6; hero.parts.thR.rotation.x = -0.25; hero.parts.knL.rotation.x = 0.8; hero.parts.knR.rotation.x = 0.4;
    }

    rim.intensity = fall.on ? 4 : 0; if (fall.on) rim.position.copy(fall.p).add(V(1.2, 1.6, 0.8));
    strobes.forEach((s, i) => (s.visible = i === 2 || Math.sin(t * (i ? 4.1 : 6.3) + i) > 0.6));
    strobes.forEach(s => s.scale.setScalar(e > 93.6 ? 0.9 : 0.28)); lampA.intensity = e > 93.6 ? 9 : lerp(2.6, 1.0, sm(95, 101, t));   // far below, the lit door is what you watch

    hero.r.visible = t >= 5.2; th.r.visible = t >= 4.7; folder.visible = t >= 5.2 && !(e + LEAD > 81.8 && e < 88.6);   // tucked into her jacket while her hands are busy

    // Thorne
    const aside = sm(77.2, 78.8, m), follow = sm(79.8, 82.0, m), aim = sm(77.4, 78.4, m) * (1 - sm(86.4, 87.4, e)), waveT = sm(88.6, 89.6, e), kneel = sm(87.6, 88.8, e), took = sm(91.8, 92.6, t);
    if (t < 9.4) { const k = sm(4.7, 8.4, t), x = lerp(6.2, -0.2, k), z = lerp(-1.35, -1.2, k); put(th, x, aboard(x), z, -Math.PI / 2); pose(th, {}); stride(th, track(gHer, x, z, -Math.PI / 2, dt)); const climb = Math.sin(Math.PI * sm(1.3, 1.85, x)); th.parts.thL.rotation.x -= 0.8 * climb; th.parts.knL.rotation.x += 1.0 * climb; }
    else {
      const [wx, wz, wy] = kf(WALK, t);
      const x = lerp(lerp(lerp(wx, -0.3, aside), 0.68, follow), 0.55, kneel), z = lerp(lerp(wz, -0.85, aside), -0.3, follow);
      const to = Math.atan2(hero.r.position.x - x, hero.r.position.z - z), yaw = t < DROP ? wy + Math.atan2(Math.sin(to - wy), Math.cos(to - wy)) * aside : Math.PI / 2;
      put(th, x, FLOOR + bob - 0.33 * kneel, z, yaw);   // kneeling on one knee at the door, looking down after you
      const reach = sm(90.8, 91.5, t) * (1 - sm(92.6, 93.4, t)), hold = sm(82.1, 82.7, m) * (1 - sm(DROP, DROP + 0.25, t));
      const show = took * (1 - aside);
      const chest = sm(92.7, 93.2, t) * (1 - sm(94.4, 95.0, t));   // "MINE": the file, to her chest
      pose(th, { sit: kneel, aLx: -1.35 * reach - 0.3 * show * (1 - reach) - 1.45 * hold - 0.35 * (1 - hold) * follow * (1 - waveT) - 0.4 * chest, eL: -0.3 - 0.55 * show * (1 - reach) - 1.5 * chest,
        aRx: -1.35 * aim - 0.2 * (1 - aim) - 0.4 * waveT, aRz: -0.07 - 2.35 * waveT + waveT * 0.28 * Math.sin(t * 5.2), eR: -0.2 - 0.55 * waveT,
        hx: 0.28 * sm(85.6, 87, e) + 0.12 * kneel + 0.08, hz: 0.16 * waveT + 0.07 * sm(87.4, 88.2, t) * (1 - sm(89.6, 90.2, t)) });
      th.parts.thR.rotation.x = -1.5 * kneel * (1 - sm(0, 1, kneel));
      const lean = 0.45 * kneel; th.parts.hips.rotation.x = lean; th.parts.thL.rotation.x -= lean; th.parts.thR.rotation.x -= lean;   // leaning out over the door after you, legs keep their kneel   // the back knee goes to the floor
      const gh = track(gHer, x, z, yaw, dt); if (kneel < 0.02) stride(th, gh);
    }
    const cold = sm(92.6, 93.6, t) * (1 - sm(97, 98, t));
    lampA.color.setRGB(lerp(1, 0.8, cold), 0.85, lerp(0.66, 0.9, cold));

    // faces
    const talking = who => (t < (speaking[who] || 0) ? 0.12 + 0.38 * Math.abs(Math.sin(t * 11) * Math.sin(t * 4.3 + 1)) : 0);
    const act = (face, keys, who) => { const [brow, lift, open, smile, jaw] = kf(keys, t); face(brow, lift, open * ((t + (who === "YOU" ? 1.6 : 0.4)) % 4.1 < 0.11 && open < 1.5 ? 0.1 : 1), smile, jaw, talking(who)); };
    act(faceHer, FACE_HER, BOSS); act(faceYou, FACE_YOU, "YOU");

    // the blaster and the folder ride in her hands
    cab.updateWorldMatrix(true, true);
    const inCab = (obj, x, y, z) => cab.worldToLocal(obj.localToWorld(tmp.set(x, y, z)));
    const hasIt = t >= 92.1;
    if (!hasIt) { if (t < 9.4) folder.position.copy(inCab(hero.parts.handL, 0, -0.1, 0.04)); else folder.position.set(-0.92 + 0.34, FLOOR + 0.66 + bob, -0.1); folder.rotation.set(t < 9.4 ? 0 : -1.25, Math.PI / 2, 0);
      const tug = sm(91.3, 91.9, t); if (tug > 0) { folder.position.lerp(tmp.set(-0.45 + 0.07 * Math.sin(t * 17), FLOOR + 0.95, -0.14), tug); folder.rotation.x = lerp(-1.25, -0.2, tug); } }
    else { const h = e > 88.6 ? th.parts.handR : th.parts.handL; folder.position.copy(inCab(h, 0, -0.14, 0.03)); folder.rotation.set(0, th.r.rotation.y, e > 88.6 ? 0.18 * Math.sin(t * 5.2) : 0.1); }
    herGun.visible = aim > 0.05 && e < 87;
    if (herGun.visible) { herGun.position.copy(inCab(th.parts.handR, 0, -0.06, 0)); hero.parts.head.getWorldPosition(hw); hw.y -= 0.42; herGun.lookAt(hw); }

    // the robot keeps its muzzle on your head
    hero.parts.head.getWorldPosition(hw); hw.y -= 0.03;
    const up = sm(20.2, 21.4, t) * (1 - sm(75.6, 77.0, e + LEAD));
    if (up > 0) { cab.updateWorldMatrix(true, true); const rest = armR.quaternion.clone(); armR.lookAt(hw); armR.quaternion.copy(rest.slerp(armR.quaternion, up)); }

    // boarding: his open hand finds yours as you climb, and pulls you up
    const help = sm(6.4, 7.0, t) * (1 - sm(8.4, 9.0, t)), clasp = sm(7.0, 7.4, t) * (1 - sm(8.3, 8.8, t));
    if (t < 9.4 && help > 0.001) {
      cab.updateWorldMatrix(true, true);
      const sb = cab.worldToLocal(armL.getWorldPosition(V(0, 0, 0))), hc = cab.worldToLocal(hero.parts.hips.getWorldPosition(V(0, 0, 0))); hc.y += 0.25;
      const C = hc.sub(sb); C.setLength(Math.min(0.6, C.length())).add(sb);   // an arm's length towards your chest
      const Cw = cab.localToWorld(C.clone());
      const mine = [hero.aL, hero.aR].map(a => [a, a.getWorldPosition(V(0, 0, 0)).distanceTo(Cw)]).sort((a, b) => a[1] - b[1])[0][0];
      const dir = Cw.clone().sub(mine.getWorldPosition(V(0, 0, 0))).applyQuaternion(mine.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
      mine.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), dir), clasp);
      hero.r.updateWorldMatrix(true, true);
      const Hw = (mine === hero.aL ? hero.parts.handL : hero.parts.handR).getWorldPosition(V(0, 0, 0)), aim = Cw.clone().lerp(Hw, clasp);   // his hand goes to where yours is
      const rest = armL.quaternion.clone(); armL.lookAt(aim); armL.quaternion.copy(rest.slerp(armL.quaternion, help));
      const reachLen = armL.getWorldPosition(V(0, 0, 0)).distanceTo(aim) / (0.62 * ship.scale.x * cab.scale.x);
      armL.scale.z = lerp(1, cl(reachLen, 0.8, 1.3), clasp);
    }

    const b = t >= BLAST && t < BLAST + 0.22; bolt.visible = b; boltL.intensity = b ? 30 : 0;
    if (b) { cab.updateWorldMatrix(true, true); const a = cab.worldToLocal(herGun.localToWorld(V(0, 0.012, 0.4))), z = inCab(hero.parts.hips, 0, 0.25, 0).clone(); bolt.position.copy(a).add(z).multiplyScalar(0.5); bolt.scale.set(1, a.distanceTo(z), 1); bolt.quaternion.setFromUnitVectors(V(0, 1, 0), z.clone().sub(a).normalize()); boltL.position.copy(a); shake = 1; }
  }

  // ---------- the camera ----------
  const inShip = (x, y, z) => cab.localToWorld(V(x, y, z));
  const onRoof = (x, y, z) => g.localToWorld(V(x, y, z));
  const headOf = p => p.parts.head.getWorldPosition(V(0, 0, 0));
  function shoot(t) {
    let p, l, fov = 45, hand = 0.004, k, roll = 0;
    const span = (a, b) => cl((t - a) / (b - a)), e = t - D;
    // in front of somebody's face: how far, how far round to one side, how far above or below
    const face = (who, dist, side, up, f) => { const h = headOf(who); h.y += 0.02; const d = V(0, 0, 1).applyQuaternion(who.r.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize().applyAxisAngle(V(0, 1, 0), side); p = h.clone().addScaledVector(d, dist); p.y += up; l = h; fov = f; };
    ship.updateWorldMatrix(true, true);
    if (t < 5.0) { k = span(0, 5); p = onRoof(21 - k, 0.7, 11 - k); l = ship.getWorldPosition(V(0, 0, 0)); fov = 46 - 6 * k; }   // low on the roof: she comes down
    else if (t < 9.4) { k = span(5, 9.4); p = inShip(4.6 - 0.8 * k, -0.1, -2.4); l = inShip(0.6, 0.05, 0); fov = 44 - 4 * k; }   // the door: a friendly wave
    else if (t < 14.6) { k = span(9.4, 14.6); p = onRoof(21, 2 + 3 * k, 16); l = ship.getWorldPosition(V(0, 0, 0)); fov = 42; }   // lift off
    else if (t < 17.4) { k = span(14.6, 17.4); p = inShip(11 - 2 * k, 2.6, 9 - 3 * k); l = inShip(0, 0, 0); fov = 40; }   // over the city
    else if (t < 20.0) { k = span(17.4, 20); p = inShip(1.36, 0.4, -0.75); l = inShip(-0.55, -0.3, 0.6 + 0.3 * k); fov = 62; }   // inside, quiet
    else if (t < 22.2) { k = span(20, 22.2); p = inShip(1.3 - 0.2 * k, 0.15, -1.35); l = inShip(-0.6, -0.05, 0.35); fov = 52 - 8 * k; }   // it turns round
    else if (t < 26.8) { k = span(22.2, 26.8); p = inShip(0.55 - 0.15 * k, 0.12, 0.3); l = headOf(hero); fov = 40 - 5 * k; }   // your face, the muzzle
    else if (t < 35.0) { k = span(26.8, 35); if (t < 31.8) face(th, 1.0 - 0.45 * sm(27.2, 31.5, t), 0.25, -0.02, 34); else face(hero, 0.8, -0.45, 0.02, 38); }   // the long look, and no
    else if (t < 39.0) { face(th, 0.72 - 0.1 * span(35, 39), -0.35, -0.06, 34); roll = -0.09; }
    else if (t < 42.2) { face(hero, 0.8, -0.5, 0.02, 34); roll = 0.08; }
    else if (t < 46.4) { face(th, 0.7 - 0.15 * span(42.2, 46.4), 0.3, -0.04, 32); roll = -0.11; }
    else if (t < 50.8) { face(hero, 0.95 - 0.15 * span(46.4, 50.8), 0.55, 0.06, 36); roll = 0.06; }
    else if (t < 54.4) { face(th, 0.8, -0.2, 0, 34); roll = -0.05; }
    else if (t < 57.6) { face(hero, 0.7, -0.3, 0.02, 32); roll = 0.1; }
    else if (t < 61.0) { face(th, 0.6 - 0.16 * span(57.6, 61), 0.1, -0.1, 32); roll = 0.15; }   // who said it was his
    else if (t < 64.5) { face(hero, 0.55 - 0.08 * span(61, 64.5), 0.15, 0.03, 26); hand = 0.0015; }   // the long look
    else if (t < 69.0) { face(hero, 0.9 - 0.25 * span(64.5, 69), 0.5, 0.04, 34); roll = -0.08; }
    else if (t < 73.6) { k = span(69, 73.6); p = inShip(-0.35, 0.3, 0.3 - 0.25 * k); l = headOf(th).lerp(inShip(1.3, 0.1, -0.6), 0.2); fov = 42 - 8 * k; roll = 0.1; }   // framed in the open door
    else if (t < 77.0) { face(hero, 0.65, -0.4, 0.02, 30); roll = -0.1; }
    else if (t < 80.2) { face(th, 0.6 - 0.1 * span(77, 80.2), -0.25, -0.03, 30); roll = 0.08; }
    else if (t < 83.8) { face(hero, 0.75 - 0.2 * span(80.2, 83.8), 0.35, -0.03, 32); roll = -0.15; }
    else if (t < 85.6) { face(th, 0.52, 0.1, -0.02, 28); roll = 0.12; }
    else if (t < 87.2) { face(hero, 0.6, -0.2, 0.02, 30); roll = -0.06; }
    else if (t < 89.0) { face(th, 0.55, 0.05, -0.1, 30 - 6 * span(87.2, 89)); hand = 0.0015; }   // the smile
    else if (t < 90.6) { face(hero, 0.55, 0.3, 0.02, 30); roll = -0.1; }
    else if (t < 92.8) { k = span(90.6, 92.8); p = inShip(-0.3 - 0.08 * k, 0.3, -1.25 + 0.12 * k); l = folder.getWorldPosition(V(0, 0, 0)).lerp(headOf(th), 0.3); fov = 48 - 6 * k; roll = -0.2; shake = Math.max(shake, 0.3 * sm(91.5, 92, t)); }   // the tug of war
    else if (t < 95.0) { k = span(92.8, 95); face(th, lerp(0.85, 0.65, k), -0.15, -0.24, lerp(52, 42, k)); roll = -0.22; shake = Math.max(shake, 0.3 * (1 - k)); }   // MINE
    else if (t < 100.8) { k = span(95, 100.8); p = inShip(4.6 - 1.4 * k, -0.15, 1.9 - 0.8 * k); l = inShip(0.5 + 0.5 * k, -0.1, -0.3); fov = 46 - 4 * k; roll = 0.12 - 0.2 * k; hand = 0.012; }   // from outside, hanging beside the door
    else if (t < 102.6) { k = span(100.8, 102.6); p = inShip(1.0 + 0.1 * k, 0.35, 0.55); l = inShip(1.7, -1.3, -0.45); fov = 58; roll = 0.18; hand = 0.012; }   // heels, the sill, and nothing
    else if (t < 106.0) { face(th, 0.75 - 0.1 * span(102.6, 106), 0.75, 0, 34); roll = -0.12; hand = 0.009; }
    else if (t < 110.0) { k = span(106, 110); p = inShip(3.6 - 0.4 * k, 0.5 - 0.3 * k, 1.7 - 2.6 * k); l = inShip(1.0, 0.15, -0.3); fov = 44; roll = 0.1 - 0.2 * k; hand = 0.012; }   // the camera swings across the open door
    else if (t < 114.6) { face(hero, 0.8 - 0.2 * span(110, 114.6), 0.8, 0.02, 34); roll = 0.14; hand = 0.01; }
    else if (t < 116.8) { face(th, 0.62 - 0.14 * span(114.6, 116.8), 0.65, -0.04, 30); roll = -0.16; hand = 0.006; }   // remember?
    else if (t < BLAST) { k = span(82.6 + D, BLAST); p = inShip(1.25, 0.25, 1.35 - 0.25 * k); l = inShip(1.0, 0.3, -0.35); fov = 52 - 8 * k; }   // close, the gun comes up
    else if (t < DROP) { p = inShip(3.6, 0.0, 1.9); l = inShip(1.1, -0.15, -0.35); fov = 48; shake = Math.max(shake, 0.5); }
    else if (t > DROP + 1.9 && e < 89.0) { const h = hero.parts.hips.getWorldPosition(V(0, 0, 0)), a = (t - DROP) * 0.9; p = h.clone().add(V(Math.sin(a) * 0.9, 2.3, Math.cos(a) * 0.9)); l = h; fov = 58; roll = (t - DROP) * 0.35; hand = 0.02; }   // falling with you, the city turning underneath
    else if (e < 89.0) { p = inShip(0.75, 0.75, -0.75); l = hero.parts.hips.getWorldPosition(V(0, 0, 0)); fov = 56 - 14 * sm(DROP, 89 + D, t); hand = 0.008; }   // over her shoulder, watching you go
    else if (e < 93.6) { k = span(89 + D, 93.6 + D); p = inShip(3.6 - 0.8 * k, 0.3, 0.7); l = inShip(0.6, -0.04 + 0.05 * k, -0.3); fov = 42 - 5 * k; }   // she kneels at the door, looking down, the file raised in a wave
    else { const h = hero.parts.head.getWorldPosition(V(0, 0, 0)), s = inShip(1.2, 0, -0.35), dir = s.clone().sub(h).normalize(); p = h.clone().addScaledVector(dir, -2.6).add(V(0.55, 0.25, 0.35)); l = s.lerp(h, 0.1); fov = 30 - 6 * span(93.6 + D, BLACK); hand = 0.012; }   // past your shoulder: the ship getting small
    const j = () => (Math.random() - 0.5) * shake * 0.09;
    camera.position.copy(p); camera.position.x += Math.sin(t * 1.7) * hand + j(); camera.position.y += Math.cos(t * 2.3) * hand + j();
    camera.lookAt(l); camera.rotateZ(roll); camera.fov = fov; camera.updateProjectionMatrix();
  }

  function frame(dt) {
    fly(u); ship.updateWorldMatrix(true, true); actors(u, dt); shoot(u); shake *= Math.exp(-dt * 3);
    const dip = Math.max(1 - sm(0, 0.6, u), sm(8.9, 9.35, u) * (1 - sm(9.45, 10.1, u)));
    if (u < BLACK) { black.style.transition = "opacity 0s"; black.style.opacity = dip; }
    const breath = 1 - 0.85 * sm(117.4, 118.2, u) * (1 - sm(BLAST, BLAST + 0.1, u)); const rv = (u < 9.4 ? 0.55 : u < 17.4 ? 0.6 : u < 85 + D ? 0.28 : 0.45) * breath; rotor.set(u < BLACK ? rv * (1 - 0.6 * sm(93 + D, BLACK, u)) : 0, 0.2);
    wind.set(u < BLACK ? (0.05 + 0.35 * sm(97, 101, u)) * breath : 0, 0.2);
    const roll = cl((u - BLACK - 14.5) / (END - BLACK - 14.5));
    list.style.transform = `translateY(${-roll * (list.offsetHeight + innerHeight)}px)`;
    while (ev.length && u >= ev[0][0]) ev.shift()[1]();
  }

  return {
    get t() { return u; },
    tick(dt) { u += dt; frame(dt); },
    stop() { wind.stop(0.2); rotor.stop(0.2); ui.remove(); document.body.classList.remove("ending"); ship.removeFromParent(); hero.r.removeFromParent(); },
  };
}
