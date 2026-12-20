// The player, as the game builds him: the same lofted body, long coat, stylized face, fedora and hands. Shared by the home screen.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
const skin = new THREE.MeshStandardMaterial({ color: 0xc9a58f, roughness: 0.8 }), shirt = new THREE.MeshStandardMaterial({ color: 0xdfe6e1 });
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
  const latheG = (prof, x, y, z, seg = 24) => { const g = new THREE.LatheGeometry(prof.map(([r, t]) => new THREE.Vector2(r, t)), seg); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };   // [radius, z] along the barrel axis
  const latheXG = (prof, x, y, z, seg = 16) => { const g = new THREE.LatheGeometry(prof.map(([r, t]) => new THREE.Vector2(r, t)), seg); g.rotateZ(-Math.PI / 2); g.translate(x, y, z); return g; };   // [radius, x] across the gun
  const tubeG = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 20, r, 8);
  const discG = (r, x, y, z, front = true) => { const g = new THREE.CircleGeometry(r, 14); if (front) g.rotateY(Math.PI); g.translate(x, y, z); return g; };
  const meshOf = (list, mat, par) => { const m = new THREE.Mesh(gMerge(list), mat); m.frustumCulled = false; par.add(m); return m; };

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
  function loftG(secs, o = {}) {
    const seg = o.seg || 44, rings = o.rings || 40, a0 = o.arc ? o.arc[0] : 0, a1 = o.arc ? o.arc[1] : Math.PI * 2, pos = [], uvs = [], idx = [], y0 = secs[0][0], y1 = secs[secs.length - 1][0];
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
  function faceGeo(fem, stub) {
    const g = new THREE.SphereGeometry(1, 110, 84), pos = g.attributes.position, n = pos.count, col = new Float32Array(n * 3), rx = fem ? 0.071 : 0.078, ry = fem ? 0.115 : 0.12, rz = fem ? 0.098 : 0.105, cy = 0.015, fk = fem ? 1 : 0;
    const gs = (x, y, z, a, b, c, sx, sy, sz) => Math.exp(-(((x - a) / sx) ** 2 + ((y - b) / sy) ** 2 + ((z - c) / sz) ** 2) / 2), sm = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
    for (let i = 0; i < n; i++) {
      const dx = pos.getX(i), dy = pos.getY(i), dz = pos.getZ(i); let x = dx * rx, y = dy * ry + cy, z = dz * rz;
      const low = 1 - sm(-0.105, 0.0, y); x *= 1 - (0.27 + 0.05 * fk) * low; z += 0.004 * low * (dz > 0 ? 1 : 0);
      const ax = Math.abs(x), G = (a, b, c, sx, sy, sz, amp) => amp * gs(ax, y, z, a, b, c, sx, sy, sz);
      const a = G(0, 0.02, 0.105, 0.0075, 0.03, 0.02, 0.006) + G(0, -0.007, 0.103, 0.011, 0.009, 0.02, 0.017 - 0.003 * fk) + G(0.0098, -0.009, 0.1, 0.006, 0.008, 0.02, 0.008) + G(0, -0.019, 0.1, 0.007, 0.006, 0.02, -0.003)
        + G(0.032, 0.034, 0.1, 0.014, 0.012, 0.03, -0.006) + G(0.029, 0.057, 0.098, 0.02, 0.008, 0.03, 0.005 - 0.002 * fk) + G(0, 0.047, 0.102, 0.012, 0.01, 0.03, 0.003) + G(0.047, 0.003, 0.082, 0.017, 0.015, 0.04, 0.006) + G(0.042, -0.034, 0.085, 0.015, 0.016, 0.04, -0.004)
        + G(0, -0.0285, 0.1, 0.021, 0.0045, 0.03, 0.0055 + 0.0015 * fk) + G(0, -0.0385, 0.099, 0.02, 0.0055, 0.03, 0.0065 + 0.0018 * fk) + G(0, -0.0332, 0.1, 0.026, 0.0013, 0.03, -0.004) + G(0, -0.048, 0.1, 0.012, 0.003, 0.03, -0.003)
        + G(0, -0.07, 0.094, 0.016, 0.014, 0.03, 0.008 - 0.003 * fk) + G(0.024, -0.02, 0.1, 0.005, 0.018, 0.03, -0.003) + G(0, 0.09, 0.095, 0.04, 0.02, 0.03, 0.003);
      const nx = x / (rx * rx), ny = (y - cy) / (ry * ry), nz = z / (rz * rz), nl = Math.hypot(nx, ny, nz) || 1;
      pos.setXYZ(i, (x >= 0 ? 1 : -1) * 0 + x + nx / nl * a * (x >= 0 ? 1 : 1), y + ny / nl * a, z + nz / nl * a);
      const lipW = Math.min(1, 1.2 * gs(ax, y, z, 0, -0.0335, 0.1, 0.024, 0.0085, 0.03)), bl = 0.22 * gs(ax, y, z, 0.046, -0.01, 0.085, 0.026, 0.025, 0.04), so = 0.5 * gs(ax, y, z, 0.032, 0.037, 0.1, 0.015, 0.014, 0.03), nt = 0.18 * gs(ax, y, z, 0, -0.007, 0.103, 0.012, 0.01, 0.03), sb = stub ? Math.min(1, sm(-0.01, -0.045, y) * 1.1 + 0.8 * sm(0.0, -0.01, y) * (ax > 0.03 ? 1 : 0)) * (1 - lipW) * (z > -0.02 ? 1 : 0) * (1 - 0.8 * gs(ax, y, z, 0, -0.01, 0.1, 0.02, 0.012, 0.03)) : 0;
      col[i * 3] = (1 - 0.04 * so - 0.02 * lipW) * (1 - 0.42 * sb); col[i * 3 + 1] = (1 - 0.34 * lipW) * (1 - bl * 0.4) * (1 - 0.28 * so) * (1 - nt * 0.3) * (1 - 0.4 * sb); col[i * 3 + 2] = (1 - 0.34 * lipW) * (1 - bl * 0.45) * (1 - 0.24 * so) * (1 - nt * 0.3) * (1 - 0.34 * sb);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
  }
  const faceMat = base => { const m = new THREE.MeshPhysicalMaterial({ color: base.color.clone(), roughness: 0.52, metalness: 0, vertexColors: true, sheen: 0.6, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffc2a8) }); m.userData.face = true; m.userData.surfU = new THREE.Vector4(0, 0, 1, 0); return m; };

// ======== the stylized look ========
// Bodies and clothes are the same lofted models as the game build. What changes is the head: a simple sculpt with no glossy eyeballs, flat graphic eyes, thick brows, a drawn mouth,
// matte skin, and a thin dark outline round every figure so they read as a drawn, deliberate style.
function styHead(o) {
  const fem = !!o.fem, rx = fem ? 0.072 : 0.079, ry = 0.108, rz = fem ? 0.096 : 0.102, cy = 0.02, g = new THREE.SphereGeometry(1, 84, 64), pos = g.attributes.position;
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
function makeFigure(o) {
  const root = new THREE.Group(), P_ = {}, grp = (par, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); par.add(g); return g; };
  const hips = P_.hips = grp(root, 0, 0.95, 0); P_.head = grp(hips, 0, 0.8, 0);
  const arm = sd => { const shd = grp(hips, sd * 0.29, 0.6, 0), el = grp(shd, 0, -0.33, 0), hand = grp(el, 0, -0.33, 0); return { shd, el, hand }; }, R = arm(-1), L = arm(1);
  P_.haR = R.hand; P_.haL = L.hand;
  P_.shR = R.shd; P_.elR = R.el; P_.shL = L.shd; P_.elL = L.el;
  const leg = sd => { const hp = grp(hips, sd * 0.1, 0, 0), kn = grp(hp, 0, -0.45, 0); return { hp, kn }; }, LL = leg(1), LR = leg(-1);
  P_.thL = LL.hp; P_.knL = LL.kn; P_.thR = LR.hp; P_.knR = LR.kn;
  const skinM = new THREE.MeshStandardMaterial({ color: o.skin !== undefined ? o.skin : 0xc9a58f, roughness: 0.82 });
  for (const [h, mx] of [[R.hand, 1], [L.hand, -1]]) { const palm = new THREE.Mesh(rboxG(0.07, 0.078, 0.028, 0.014, 0, -0.04, 0), skinM); h.add(palm);
    const lens = [0.8, 1, 0.95, 0.75];
    for (let i = 0; i < 4; i++) { const f = grp(h, (i - 1.5) * 0.0175, -0.076, 0); f.rotation.set(-0.28, 0, (i - 1.5) * -0.035); const L1 = 0.03 * lens[i], a = new THREE.Mesh(new THREE.CapsuleGeometry(0.0074, L1, 4, 8), skinM); a.position.y = -L1 / 2 - 0.004; f.add(a);
      const f2 = grp(f, 0, -L1 - 0.008, 0); f2.rotation.x = -0.45; const L2 = 0.024 * lens[i], b = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, L2, 4, 8), skinM); b.position.y = -L2 / 2 - 0.002; f2.add(b); }
    const th = grp(h, -0.037 * mx, -0.032, 0.004); th.rotation.set(0.1, 0, -0.7 * mx); const t1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.026, 4, 8), skinM); t1.position.y = -0.016; th.add(t1); h.rotation.y = mx * Math.PI / 2; }   // palm faces the thigh, thumb forward, fingers curl in
  P_.shR.rotation.z = -0.06; P_.shL.rotation.z = 0.06; P_.elR.rotation.x = P_.elL.rotation.x = -0.12;
  dressPerson(P_, o, skinM);
  addStyFace(P_.head, o, skinM); P_.head.scale.setScalar(1.12); P_.head.position.y += 0.01;
  return { root, P_, skinM };
}
const steel = new THREE.MeshStandardMaterial({ color: 0xd0d8e0, roughness: 0.28, metalness: 0.9, emissive: 0x1c242c }), steelD = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.4, metalness: 0.9 });
function addHat(F) {
  const hatM = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.9 }), band = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7 }), hat = new THREE.Group(); hat.position.set(0, 0.1, 0.01); hat.rotation.x = 0.12; F.P_.head.add(hat);
  const brim = latheG([[0.0, 0.0], [0.215, 0.0], [0.27, -0.012], [0.272, -0.004], [0.22, 0.01], [0.15, 0.014], [0.0, 0.014]].map(([r, y]) => [r, y]), 0, 0, 0, 48); brim.rotateX(-Math.PI / 2);
  const br = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.008, 44), hatM); br.scale.set(1, 1, 1.12); hat.add(br);
  const crown = new THREE.Mesh(new THREE.LatheGeometry([[0.0, 0.0], [0.106, 0.0], [0.104, 0.03], [0.098, 0.07], [0.088, 0.104], [0.07, 0.116], [0.03, 0.12], [0.0, 0.118]].map(([r, y]) => new THREE.Vector2(r, y)), 36), hatM); crown.position.y = 0.004; crown.scale.set(1, 1, 1.12); hat.add(crown);
  const bd = new THREE.Mesh(new THREE.CylinderGeometry(0.1055, 0.1055, 0.026, 32), band); bd.position.y = 0.022; bd.scale.set(1, 1, 1.1); hat.add(bd);
}
export function makeHero() {
  const F = makeFigure({ hero: true, suit: 0x16181d, skin: 0xc9a58f, hair: 0x1b1511 }); F.root.scale.setScalar(0.94); addHat(F);
  F.root.traverse(m => { if (m.isMesh) m.castShadow = true; }); return F;
}
const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
function resetCloth(F) { (F.P_.cloth || []).forEach(c => { if (c.rest) { c.mesh.geometry.attributes.position.array.set(c.rest); c.mesh.geometry.attributes.position.needsUpdate = true; c.mesh.geometry.computeVertexNormals(); } c.p = null; }); }
function stepCloth(F, c, now) {
  const geo = c.mesh.geometry, pa = geo.attributes.position, N = pa.count, W = c.seg + 1, R = c.rings, mw = c.mesh.matrixWorld, dt = Math.min(0.033, Math.max(0.008, c.last ? now - c.last : 0.016)); c.last = now; c.mesh.frustumCulled = false;
  if (!c.p) { c.rest = Float32Array.from(pa.array); c.p = new Float32Array(N * 3); c.q = new Float32Array(N * 3); c.tg = new Float32Array(N * 3); c.cons = [];
    for (let i = 0; i < N; i++) { _a.fromArray(c.rest, i * 3).applyMatrix4(mw); _a.toArray(c.p, i * 3); _a.toArray(c.q, i * 3); }
    const len = (i, j) => Math.hypot(c.p[i * 3] - c.p[j * 3], c.p[i * 3 + 1] - c.p[j * 3 + 1], c.p[i * 3 + 2] - c.p[j * 3 + 2]);
    for (let r = 0; r <= R; r++) for (let j = 0; j <= c.seg; j++) { const i = r * W + j; if (j < c.seg) c.cons.push([i, i + 1, len(i, i + 1)]); if (r < R) c.cons.push([i, i + W, len(i, i + W)]); if (r < R && j < c.seg) c.cons.push([i, i + W + 1, len(i, i + W + 1)]); } }
  const P = c.p, Q = c.q, TG = c.tg; for (let i = 0; i < N; i++) { _a.fromArray(c.rest, i * 3).applyMatrix4(mw); _a.toArray(TG, i * 3); }
  const back = _b.set(0, 0, -1).transformDirection(F.root.matrixWorld), sc = F.root.scale.y;
  for (let i = 0; i < N; i++) { const r = Math.floor(i / W), col = i % W, f = r / R; if (r < 3) { for (let k = 0; k < 3; k++) { Q[i * 3 + k] = P[i * 3 + k]; P[i * 3 + k] = TG[i * 3 + k]; } continue; }
    const fl = 0.55 + 0.45 * Math.sin(now * 5.2 + col * 0.5 + r * 0.25), ax = (back.x * (F.windK || 1.4) + (F.windSide || 0) * f) * fl, ay = -9.8 + 0.8 * f * Math.sin(now * 6.1 + col * 0.4), az = back.z * (F.windK || 1.4) * f * fl;   // only a faint backdraft: the coat hangs and swings with the body, it doesn't stream out like a cape
    for (let k = 0; k < 3; k++) { const v = (P[i * 3 + k] - Q[i * 3 + k]) * 0.965, acc = k === 0 ? ax : k === 1 ? ay : az; Q[i * 3 + k] = P[i * 3 + k]; P[i * 3 + k] += v + acc * dt * dt; } }
  const caps = [], ps = F.P_; for (const [t, k] of [[ps.thR, ps.knR], [ps.thL, ps.knL]]) { const h = t.getWorldPosition(new THREE.Vector3()), kn = k.getWorldPosition(new THREE.Vector3()), ft = k.localToWorld(new THREE.Vector3(0, -0.45, 0)); caps.push([h, kn, 0.125 * sc, 0.1 * sc], [kn, ft, 0.1 * sc, 0.075 * sc]); }   // thigh and shin, tapered, with a margin
  const gy = F.root.matrixWorld.elements[13] + 0.012, _D = new THREE.Vector3(), _E = new THREE.Vector3(), capB = caps.map(([a0, b0, r0, r1]) => ({ c: a0.clone().add(b0).multiplyScalar(0.5), r2: (a0.distanceTo(b0) / 2 + Math.max(r0, r1) + 0.012) ** 2 }));   // a bounding sphere per leg segment, so most points skip the exact test
  const capHit = (p, ti) => {   // pushes p out of any leg it is inside. Deep inside, it leaves on the side the cloth belongs on (not just the nearest surface), so a leg swinging through a hem cannot carry it to the wrong side
    let hit = false;
    for (let q = 0; q < caps.length; q++) { if (p.distanceToSquared(capB[q].c) > capB[q].r2) continue; const [a0, b0, r0, r1] = caps[q]; _c.copy(b0).sub(a0); const L2 = _c.lengthSq(), u = Math.min(1, Math.max(0, _b.copy(p).sub(a0).dot(_c) / L2)); _b.copy(a0).addScaledVector(_c, u); const rad = r0 + (r1 - r0) * u + 0.006, d = p.distanceTo(_b);
      if (d < rad) { if (ti >= 0 && d < rad * 0.6) { _D.fromArray(TG, ti * 3).sub(_b); _D.addScaledVector(_c, -_D.dot(_c) / L2); if (_D.lengthSq() > 1e-8) { p.copy(_b).addScaledVector(_D.normalize(), rad); hit = true; continue; } } p.sub(_b).multiplyScalar(rad / (d || 1e-6)).add(_b); hit = true; } }
    return hit; };
  const collide = full => {   // points every pass; edges and faces only when `full`
    for (let i = 3 * W; i < N; i++) { _a.fromArray(P, i * 3); let moved = capHit(_a, i); if (_a.y < gy) { _a.y = gy; moved = true; } if (moved) { _a.toArray(P, i * 3); for (let k = 0; k < 3; k++) Q[i * 3 + k] = P[i * 3 + k]; } }
    if (full) for (const [i, j] of c.cons) { if (i < 3 * W && j < 3 * W) continue; _E.set((P[i * 3] + P[j * 3]) / 2, (P[i * 3 + 1] + P[j * 3 + 1]) / 2, (P[i * 3 + 2] + P[j * 3 + 2]) / 2); _D.copy(_E); if (!capHit(_D, -1)) continue; _D.sub(_E);   // the middle of an edge was inside a leg: push both ends out by the same amount, so no triangle cuts through
      for (const v of [i, j]) { if (v < 3 * W) continue; for (let k = 0; k < 3; k++) { P[v * 3 + k] += _D.getComponent(k); Q[v * 3 + k] = P[v * 3 + k]; } } }
    const ix = c.mesh.geometry.index.array; if (full) for (let t = 0; t < ix.length; t += 3) { const a1 = ix[t], b1 = ix[t + 1], d1 = ix[t + 2]; if (a1 < 3 * W && b1 < 3 * W && d1 < 3 * W) continue; _E.set((P[a1 * 3] + P[b1 * 3] + P[d1 * 3]) / 3, (P[a1 * 3 + 1] + P[b1 * 3 + 1] + P[d1 * 3 + 1]) / 3, (P[a1 * 3 + 2] + P[b1 * 3 + 2] + P[d1 * 3 + 2]) / 3); _D.copy(_E); if (!capHit(_D, -1)) continue; _D.sub(_E);   // and the middle of a face, for the same reason
      for (const v of [a1, b1, d1]) { if (v < 3 * W) continue; for (let k = 0; k < 3; k++) { P[v * 3 + k] += _D.getComponent(k); Q[v * 3 + k] = P[v * 3 + k]; } } } };
  for (let it = 0; it < 7; it++) { for (const [i, j, L] of c.cons) { const dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-6, e = (d - L) / d, pi = Math.floor(i / W) < 3, pj = Math.floor(j / W) < 3, wi = pi ? 0 : pj ? 1 : 0.5, wj = pj ? 0 : pi ? 1 : 0.5;
      P[i * 3] += dx * e * wi; P[i * 3 + 1] += dy * e * wi; P[i * 3 + 2] += dz * e * wi; P[j * 3] -= dx * e * wj; P[j * 3 + 1] -= dy * e * wj; P[j * 3 + 2] -= dz * e * wj; } collide(it === 3 || it === 6); }
  for (let i = 3 * W; i < N; i++) { const f = Math.floor(i / W) / R; for (let k = 0; k < 3; k++) P[i * 3 + k] += (TG[i * 3 + k] - P[i * 3 + k]) * 0.18 * (1 - f * 0.55); }   // a little shape memory near the waist
  for (let pass = 0; pass < 2; pass++) { const S = Float32Array.from(P); for (let i = 3 * W; i < N; i++) { const col = i % W, nb = [col > 0 ? i - 1 : -1, col < c.seg ? i + 1 : -1, i - W, i + W < N ? i + W : -1].filter(q => q >= 0); for (let k = 0; k < 3; k++) { let m = 0; for (const q of nb) m += S[q * 3 + k]; P[i * 3 + k] = S[i * 3 + k] * 0.55 + (m / nb.length) * 0.45; } } }   // smooth out the stair-steps the leg pushes into the hem
  collide(true);
  _m.copy(mw).invert(); for (let i = 0; i < N; i++) { _a.fromArray(P, i * 3).applyMatrix4(_m); pa.setXYZ(i, _a.x, _a.y, _a.z); } pa.needsUpdate = true; geo.computeVertexNormals(); }

export { stepCloth, resetCloth };
