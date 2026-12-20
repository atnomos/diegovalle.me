// The nine rank badges, 2D. Hard facets carry the metal; soft gradients and glow are kept for what would really do that.
// badge(i) returns an <svg> string on a 200 x 220 board.
export const RANKS = [
  { name: "Private", material: "Stone", need: "Finish the game" },
  { name: "Corporal", material: "Bronze", need: "2 tiers" },
  { name: "Sergeant", material: "Copper", need: "3 tiers" },
  { name: "Lieutenant", material: "Silver", need: "5 tiers" },
  { name: "Captain", material: "Gold", need: "6 tiers" },
  { name: "Colonel", material: "Platinum", need: "8 tiers" },
  { name: "General", material: "Crystal", need: "9 tiers" },
  { name: "Master", material: "Steel", need: "10 tiers" },
  { name: "Zenith", material: "Black hole", need: "All 12" },
];

const f = n => +n.toFixed(1), rad = a => a * Math.PI / 180;
const at = (a, r, cx = 100, cy = 110) => [f(cx + Math.cos(rad(a)) * r), f(cy + Math.sin(rad(a)) * r)];
const D = l => "M" + l.map(p => p.join(" ")).join("L") + "Z";
const P = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const poly = (l, fill, more = "") => P(D(l), fill, more);
const line = (d, color, w, more = "") => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" ${more}/>`;
const C = (x, y, r, fill, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const stops = s => s.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("");
const lin = (id, s, x2 = 0, y2 = 1, x1 = 0, y1 = 0) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(s)}</linearGradient>`;
const radial = (id, s, cx = 0.5, cy = 0.5, r = 0.5) => `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops(s)}</radialGradient>`;
const blur = (id, n) => `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${n}"/></filter>`;
const grain = (id, freq, k) => `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="3" seed="7" result="n"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${k} ${-k * 0.45}" result="d"/><feComposite in="d" in2="SourceAlpha" operator="in" result="dd"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="dd"/></feMerge></filter>`;
const mix = (a, b, k) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
const inset = (l, k, cx = 100, cy = 110) => l.map(([x, y]) => [f(cx + (x - cx) * k), f(cy + (y - cy) * k)]);
// a hard bevel: one facet per edge, lit from the top left by the way it faces
const bevel = (outer, inner, dark, mid, light) => outer.map((a, i) => { const j = (i + 1) % outer.length, b = outer[j];
  let nx = b[1] - a[1], ny = a[0] - b[0]; const n = Math.hypot(nx, ny) || 1, mx = (a[0] + b[0]) / 2 - 100, my = (a[1] + b[1]) / 2 - 110; if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
  const k = (-nx * 0.55 - ny * 0.83) / n; return poly([a, b, inner[j], inner[i]], k > 0 ? mix(mid, light, Math.min(1, k)) : mix(mid, dark, Math.min(1, -k))); }).join("");
// a chevron with a lit top face and a shadow under it
const chev = (y, w, t, face, edge, shade) => { const l = [[100 - w, y + w * 0.5], [100, y], [100 + w, y + w * 0.5], [100 + w, y + w * 0.5 + t], [100, y + t], [100 - w, y + w * 0.5 + t]];
  return `<g transform="translate(0 4)">${poly(l, shade, 'opacity=".55"')}</g>` + poly(l, face) + line(`M${100 - w} ${y + w * 0.5}L100 ${y}L${100 + w} ${y + w * 0.5}`, edge, 2); };
const star = (n, R, r, turn = -90, cx = 100, cy = 110) => Array.from({ length: n * 2 }, (_, i) => at(turn + i * 180 / n, i % 2 ? r : R, cx, cy));
// a star cut like a gem: every point split down its spine into a lit face and a shaded one
const cut = (n, R, r, lit, shade, turn = -90, cx = 100, cy = 110) => { const s = star(n, R, r, turn, cx, cy); let out = "";
  for (let i = 0; i < n * 2; i += 2) out += poly([[cx, cy], s[(i + n * 2 - 1) % (n * 2)], s[i]], lit) + poly([[cx, cy], s[i], s[i + 1]], shade);
  return out; };
const glint = (x, y, r, color = "#ffffff") => poly(star(4, r, r * 0.14, -90, x, y), color);

const ART = [
  // stone: a knapped slab, chipped round the edges, the stripe chiselled into it
  () => { const o = [[52, 32], [96, 26], [148, 34], [168, 58], [163, 104], [170, 134], [138, 168], [104, 198], [70, 172], [34, 138], [39, 96], [31, 60]], m = inset(o, 0.8);
    const groove = [[62, 118], [100, 80], [138, 118], [138, 142], [100, 104], [62, 142]];
    return `<defs>${lin("st1", [[0, "#a8aaa6"], [0.5, "#83857f"], [1, "#5b5d59"]], 0.7, 1)}${grain("stg", 0.45, 2)}</defs>` +
      `<g filter="url(#stg)">${bevel(o, m, "#343633", "#73756f", "#dcded8")}${poly(m, "url(#st1)")}</g>` +
      poly(groove, "#3a3c38") + line("M62 142L100 104L138 142V118", "#d6d8d1", 2.4, 'stroke-linejoin="round"') + line("M62 142V118L100 80L138 118", "#1e1f1c", 3, 'stroke-linejoin="round"') +
      // old cracks, and a chip knocked out of one corner
      [["M148 34L134 58L141 70L131 82"], ["M39 96L58 101L66 96"], ["M104 198L108 172L100 160L106 148"]].map(([d]) => line(d, "#2b2c29", 1.8, 'stroke-linejoin="round"') + `<g transform="translate(1.4 1)">${line(d, "#e4e6df", 0.8, 'opacity=".55"')}</g>`).join("") +
      poly([[52, 32], [70, 30], [58, 46]], "#4a4c48"); },
  // bronze: a cast roundel with a hard rim
  () => { const o = Array.from({ length: 12 }, (_, i) => at(i * 30 - 75, 82)), m = inset(o, 0.84);
    return `<defs>${lin("b1", [[0, "#8a5124"], [0.45, "#c98c4e"], [1, "#5e3416"]], 1, 1)}${grain("bg", 0.8, 1)}</defs>` +
      bevel(o, m, "#4a2710", "#a9692f", "#ffd9a6") + `<g filter="url(#bg)">${poly(m, "url(#b1)")}</g>` + line(D(inset(o, 0.72)), "#3f210d", 3) + line(D(inset(o, 0.69)), "#f0bd83", 1.2) +
      chev(70, 34, 17, "#f3c58c", "#fff0d8", "#3a1d08") + chev(102, 34, 17, "#e0a466", "#ffe4bd", "#3a1d08"); },
  // copper: a hammered hexagon, turning green where the weather gets at it
  () => { const o = Array.from({ length: 6 }, (_, i) => at(i * 60 - 90, 92)), m = inset(o, 0.83);
    return `<defs>${lin("c1", [[0, "#7a2b17"], [0.5, "#b4502e"], [1, "#4c170b"]], 1, 1)}${radial("c2", [[0, "#6fd0b4", 0.75], [1, "#6fd0b4", 0]])}</defs>` +
      bevel(o, m, "#4a160a", "#b5552f", "#ffc2a0") + poly(m, "url(#c1)") + `<ellipse cx="62" cy="152" rx="34" ry="22" fill="url(#c2)"/><ellipse cx="146" cy="72" rx="24" ry="30" fill="url(#c2)" opacity=".6"/>` +
      line(D(inset(o, 0.73)), "#ff9e74", 1.4) + [62, 90, 118].map((y, i) => chev(y, 38, 15, ["#ffb590", "#f49169", "#e0724a"][i], "#ffe0cf", "#2e0c04")).join(""); },
  // silver: a kite shield, brushed, with a blade through a half sun
  () => { const o = [[100, 16], [170, 44], [158, 138], [100, 208], [42, 138], [30, 44]], m = inset(o, 0.86);
    let rays = ""; for (let i = 0; i < 9; i++) { const a = 180 + i * 22.5; rays += poly([at(a - 6, 24, 100, 116), at(a, i % 2 ? 46 : 56, 100, 116), at(a + 6, 24, 100, 116)], "#5d6a7c"); }
    return `<defs>${lin("s1", [[0, "#ffffff"], [0.36, "#c3ccd8"], [0.37, "#8d98a8"], [0.62, "#dde4ee"], [1, "#77808f"]], 0.55, 1)}</defs>` +
      bevel(o, m, "#454e5c", "#a3adbb", "#ffffff") + poly(m, "url(#s1)") + Array.from({ length: 22 }, (_, i) => line(`M${62} ${50 + i * 5}H${138}`, "#ffffff", 0.6, 'opacity=".35"')).join("") + rays +
      poly([[100, 40], [111, 62], [107, 150], [100, 160]], "#3f4857") + poly([[100, 40], [89, 62], [93, 150], [100, 160]], "#f4f7fb") + poly([[66, 150], [134, 150], [124, 161], [76, 161]], "#39414f") + line("M66 150H134", "#ffffff", 2) +
      poly([[94, 161], [106, 161], [104, 184], [96, 184]], "#525c6c") + poly(star(2, 10, 10, -90, 100, 190), "#e9eef5") + glint(68, 56, 13); },
  // gold: a cut star in a laurel, warm
  () => { let leaves = ""; for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const a = 90 + s * (22 + i * 21), [x, y] = at(a, 74), turn = a + 90 - s * 34 + (s < 0 ? 180 : 0), l = 24 - i * 1.4;
      leaves += `<g transform="translate(${x} ${y}) rotate(${turn})">${P(`M${-l / 2} 0Q0 -10 ${l / 2 + 6} 0Z`, "#ffe08a")}${P(`M${-l / 2} 0Q0 10 ${l / 2 + 6} 0Z`, "#a86a0c")}</g>`; }
    return `<defs>${radial("g1", [[0, "#ffcf4a", 0.5], [1, "#ffcf4a", 0]])}${lin("g2", [[0, "#fff3bd"], [1, "#f0ae1f"]], 1, 1)}${lin("g3", [[0, "#d68f10"], [1, "#7d4a05"]], 1, 1)}</defs>` +
      C(100, 110, 100, "url(#g1)") + [-1, 1].map(k => line(`M${at(90 + k * 6, 74).join(" ")}A74 74 0 0 ${k > 0 ? 1 : 0} ${at(90 + k * 148, 74).join(" ")}`, "#b9790f", 3)).join("") + leaves + cut(5, 68, 28, "url(#g2)", "url(#g3)") + line(D(star(5, 68, 28)), "#fff0b0", 1.2) + C(100, 110, 11, "url(#g3)", 'stroke="#ffe79a" stroke-width="2.5"') + glint(124, 66, 14) + glint(74, 132, 7); },
  // platinum: spread wings around a sapphire
  () => { let wings = ""; for (const s of [-1, 1]) for (let i = 4; i >= 0; i--) { const y = 92 + i * 15, len = 97 - i * 11, x = v => f(100 + s * v);
      wings += P(`M${x(22)} ${y}Q${x(len * 0.6)} ${y - 8} ${x(len)} ${y - 40 + i * 9}Q${x(len * 0.8)} ${y + 4} ${x(22)} ${y + 16}Z`, `url(#p${s < 0 ? 2 : 1})`) + line(`M${x(22)} ${y}Q${x(len * 0.6)} ${y - 8} ${x(len)} ${y - 40 + i * 9}`, "#ffffff", 1.4); }
    const o = [[100, 58], [136, 82], [136, 134], [100, 170], [64, 134], [64, 82]], m = inset(o, 0.78);
    return `<defs>${lin("p1", [[0, "#f6fbff"], [0.55, "#a9bbcd"], [1, "#55677c"]], 0.4, 1)}${lin("p2", [[0, "#ffffff"], [0.55, "#bdccda"], [1, "#66788c"]], 0.4, 1)}${radial("p3", [[0, "#d6f3ff"], [0.35, "#3aa7ff"], [1, "#0b2a6b"]], 0.4, 0.35, 0.7)}</defs>` +
      wings + bevel(o, m, "#4d5d70", "#b4c3d3", "#ffffff") + poly(m, "#1d2939") + cut(4, 44, 11, "#f4f9ff", "#7f93a9") + poly([[100, 90], [116, 110], [100, 130], [84, 110]], "url(#p3)", 'stroke="#eaf6ff" stroke-width="2"') + glint(93, 101, 9) + glint(100, 46, 12); },
  // crystal: the badge is the prism. Thick cut glass, a general's star cut into it, and the light splitting wherever it crosses an edge
  () => { const o = [[52, 22], [148, 22], [188, 64], [100, 208], [12, 64]], m = inset(o, 0.72, 100, 96), T = [100, 208];
    const bow = ["#ff2a1f", "#ff9500", "#ffee32", "#3fe06a", "#1fd0ff", "#3b55ff", "#8a2be2"];
    const spec = (id, x1, y1, x2, y2, from, to, a = 0.95) => lin(id, [[0, "#ffffff", 0], [from - 0.06, "#ffffff", 0], ...bow.map((c, i) => [f(from + (to - from) * i / 6), c, a]), [to + 0.06, "#ffffff", 0]], x2, y2, x1, y1);
    const edge = (i, fill, more = "") => poly([o[i], o[(i + 1) % 5], m[(i + 1) % 5], m[i]], fill, more);
    const S = star(5, 46, 18, -90, 100, 92);
    let gem = ""; for (let k = 0; k < 10; k++) { const a = S[k], b = S[(k + 1) % 10]; gem += poly([[100, 92], a, b], ["#ffffff", "#8aa3c2", "#e8f4ff", "#3b4f70", "#cfe4fa"][k % 5], `opacity="${k % 2 ? 0.72 : 0.92}"`); }
    const rayDefs = lin("cr7", [[0, "#ffffff", 0], [1, "#ffffff", 0.75]], 1, 0);
    // a mantle of grown crystal behind the gem: each blade split down its spine, one face in the light and one in the shade
    const blade = (a, r0, r1, w) => { const c = [100, 100], t = at(a, r1, ...c), b = at(a, r0, ...c), n = [Math.cos(rad(a + 90)), Math.sin(rad(a + 90))], mid = at(a, r1 - w * 1.9, ...c);
      const side = (p, k) => [f(p[0] + n[0] * w * k), f(p[1] + n[1] * w * k)], L = [side(b, -0.55), side(mid, -1), t], R = [t, side(mid, 1), side(b, 0.55)];
      return poly([b, ...L], a < -90 || a > 90 ? "url(#cw0)" : "url(#cw1)") + poly([b, ...R], a < -90 || a > 90 ? "url(#cw1)" : "url(#cw2)") + line(`M${b.join(" ")}L${t.join(" ")}`, "#ffffff", 1) + line(D([b, ...L, ...R.slice(1)]), "#dff1ff", 1.3, 'stroke-linejoin="round"'); };
    const half = [[-134, 108, 13], [-167, 114, 12], [160, 90, 10]];
    const mantle = `<defs>${lin("cw0", [[0, "#ffffff"], [0.45, "#b4dcfb"], [1, "#5b86bd"]], 0.3, 1)}${lin("cw1", [[0, "#cfeaff"], [0.5, "#6c9bd0"], [1, "#2a4673"]], 0.3, 1)}${lin("cw2", [[0, "#7fa9d6"], [0.5, "#31507f"], [1, "#122343"]], 0.3, 1)}${radial("cw3", [[0, "#bfe3ff", 0.5], [0.55, "#6fb6ff", 0.16], [1, "#6fb6ff", 0]])}</defs>` +
      C(100, 100, 118, "url(#cw3)") +
      half.flatMap(([a, len, w]) => [[a, len, w], [-180 - a, len, w]]).map(([a, len, w]) => blade(((a + 540) % 360) - 180, 30, len, w)).join("");
    // three stars over it
    const stars = [[66, 13, 9], [100, 3, 13], [134, 13, 9]].map(([x, y, r]) => cut(5, r, r * 0.42, "#ffffff", "#7ea6d4", -90, x, y) + line(D(star(5, r, r * 0.42, -90, x, y)), "#ffffff", 1.1)).join("");
    // each star is held on a fine circlet of cut light
    const circlet = line("M30 40Q100 -16 170 40", "#dff1ff", 2.2) + line("M38 44Q100 -6 162 44", "#9fcdf5", 1, 'opacity=".8"') + [[30, 40], [170, 40]].map(([x, y]) => poly([[x, y - 7], [x + 4.5, y], [x, y + 7], [x - 4.5, y]], "#eaf7ff", 'stroke="#ffffff"')).join("");
    return `<defs>${rayDefs}</defs>` + mantle + circlet + poly([[0, 66], [62, 88], [61, 92], [0, 74]], "url(#cr7)") + `<g transform="translate(100 104) scale(.8) translate(-100 -110)">` + `<defs>${lin("cg0", [[0, "#ffffff", 0.95], [1, "#b9cfe6", 0.55]])}${lin("cg1", [[0, "#e6f2ff", 0.6], [1, "#4a6388", 0.35]], 1, 1)}${lin("cg2", [[0, "#ffffff", 0.14], [1, "#ffffff", 0.55]], 1, 1)}
      ${lin("cg3", [[0, "#ffffff", 0.6], [1, "#ffffff", 0.1]], 1, 0)}${lin("cg4", [[0, "#2c4064", 0.55], [1, "#f4faff", 0.85]], 0, 0, 0, 1)}${lin("cg5", [[0, "#3a4c6e"], [0.5, "#121a2c"], [1, "#2b3854"]], 1, 1)}
      ${spec("r1", 0, 0, 1, 1, 0.36, 0.74)}${spec("r2", 12, 64, 100, 208, 0.2, 0.62).replace("<linearGradient", '<linearGradient gradientUnits="userSpaceOnUse"')}${spec("r3", 188, 64, 100, 208, 0.34, 0.76, 0.85).replace("<linearGradient", '<linearGradient gradientUnits="userSpaceOnUse"')}${radial("cg6", [[0, "#cfe8ff", 0.5], [1, "#cfe8ff", 0]])}
      <clipPath id="cgc"><path d="${D(o)}"/></clipPath>${blur("cgb", 1.6)}</defs>` +
      poly(o, "url(#cg5)") +
      edge(0, "url(#cg0)") + edge(1, "url(#cg1)") + edge(2, "url(#cg2)") + edge(3, "url(#cg3)") + edge(4, "url(#cg4)") +
      // dispersion along three of the cuts
      edge(1, "url(#r1)", 'opacity=".55"') + edge(3, "url(#r2)", 'opacity=".35"') +
      // inside the glass: the far edges seen through it, a hard white wedge and the dark one under the point
      poly([m[0], [96, m[0][1]], [62, 112], m[4]], "#ffffff", 'opacity=".2"') + poly([m[3], [72, 128], [128, 128]], "#04060c", 'opacity=".75"') + poly([m[1], m[2], [100, 156]], "#ffffff", 'opacity=".08"') +
      line(`M${m[0].join(" ")}L${m[3].join(" ")}L${m[1].join(" ")}M${m[4].join(" ")}H${m[2][0]}`, "#ffffff", 0.8, 'opacity=".45"') +
      `<g clip-path="url(#cgc)"><g filter="url(#cgb)">${bow.map((c, i) => line(`M${46 + i * 1.6} ${142 - i * 0.7}L${156 + i * 1.8} ${48 + i * 1.4}`, c, 1.7, 'opacity=".32"')).join("")}</g></g>` +
      gem + line(D(S), "#ffffff", 1.6, 'stroke-linejoin="round"') +
      o.map((p, i) => line(`M${p.join(" ")}L${m[i].join(" ")}`, "#ffffff", 1.2)).join("") + line(D(m), "#eaf5ff", 1.4) + line(D(o), "#ffffff", 2.4, 'stroke-linejoin="round"') +
      glint(52, 22, 14) + glint(100, 92, 17) + glint(T[0], 196, 11) + glint(168, 46, 8) + `</g>` + stars + glint(100, 3, 16) + glint(17, 72, 8) + glint(183, 72, 8); },
  // steel: one dark plate. The loading screen's sun is part of the metal; the light escaping the vents round it is the only way to see it
  () => { const G = "#2bff80", cx = 100, cy = 110, K = 0.95;
    const body = Array.from({ length: 8 }, (_, i) => at(i * 45 - 67.5, 100, cx, cy)), face = inset(body, 0.9);
    // the same sixteen rays as the loader: long, short, long
    const rays = Array.from({ length: 16 }, (_, i) => { const a = i * 22.5, r1 = (i % 2 ? 66 : 82) * K, o = at(a, 0, cx, cy), n = [Math.cos(rad(a + 90)), Math.sin(rad(a + 90))], p = at(a, 39 * K, cx, cy), q = at(a, r1, cx, cy);
      const side = (b, w) => [f(b[0] + n[0] * w), f(b[1] + n[1] * w)]; return D([side(p, -3.2), side(q, -5.2), side(q, 5.2), side(p, 3.2)]); });
    const core = `M${cx - 22} ${cy}a22 22 0 1 0 44 0a22 22 0 1 0 -44 0Z`, sun = rays.join("") + core;
    // neon: a dark channel, a solid tube in it with a white-hot heart, and two blooms spilling over the metal
    const vent = (d, w) => { const t = (c, k, more = "") => line(d, c, f(w * k), `stroke-linejoin="round" stroke-linecap="round" ${more}`);
      return t(G, 4.6, 'filter="url(#mv2)" opacity=".75"') + t("#000302", 2.3) + t(G, 2.2, 'filter="url(#mv)"') + t(G, 1.15) + t("#effff5", 0.42); };
    return `<defs>${lin("ms2", [[0, "#3a444d"], [0.45, "#1b2127"], [1, "#0a0d10"]], 0.55, 1).replace("<linearGradient", '<linearGradient gradientUnits="userSpaceOnUse"').replace('x1="0" y1="0" x2="0.55" y2="1"', 'x1="40" y1="14" x2="150" y2="206"')}${radial("ms4", [[0, G, 0.16], [1, G, 0]])}${["mv", "mv2"].map((id, i) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-40" y="-40" width="280" height="300"><feGaussianBlur stdDeviation="${i ? 6 : 2.2}"/></filter>`).join("")}${grain("mgr", 0.9, 0.9)}</defs>` +
      C(cx, cy, 116, "url(#ms4)") +
      poly(body, "#05070a", 'stroke="#05070a" stroke-width="7" stroke-linejoin="round"') + bevel(body, face, "#07090b", "#242c33", "#8d9aa6") + `<g filter="url(#mgr)">${poly(face, "url(#ms2)")}</g>` + line(D(face), "#8d9aa6", 0.9, 'opacity=".55"') +
      vent(sun, 3) +
      // the sun itself is the same metal as the plate, so it all but disappears into it
      `<path d="${sun}" fill="url(#ms2)"/>` + line(sun, "#000000", 1.6, 'opacity=".7" stroke-linejoin="round"') +
      // louvres cut into the four shoulders
      [45, 135, 225, 315].map(a => vent(`M${at(a - 7, 83, cx, cy).join(" ")}L${at(a + 7, 83, cx, cy).join(" ")}`, 2)).join("") +
      body.map((_, i) => { const [x, y] = at(i * 45 - 67.5, 85, cx, cy); return C(x, y, 2.4, "#5d6974", 'stroke="#030405" stroke-width="1.4"'); }).join(""); },
  // black hole: the badge is cut from the thing itself. Nothing comes back off its face; only the edge burns, and it will not hold still
  () => { const o = [[100, 2], [115, 66], [138, 74], [192, 26], [166, 108], [138, 118], [152, 154], [116, 142], [100, 218], [84, 142], [48, 154], [62, 118], [34, 108], [8, 26], [62, 74], [85, 66]];
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    // a ragged path between two points: the crackle
    const jag = (a, b, n, k) => Array.from({ length: n + 1 }, (_, q) => { const u = q / n, nx = b[1] - a[1], ny = a[0] - b[0], d = Math.hypot(nx, ny) || 1, j = q && q < n ? rnd() * k : 0; return [f(a[0] + (b[0] - a[0]) * u + nx / d * j), f(a[1] + (b[1] - a[1]) * u + ny / d * j)]; });
    const rough = k => D(o.flatMap((a, i) => jag(a, o[(i + 1) % o.length], 9, k).slice(0, -1)));
    const arcs = [[0, -90], [3, -40], [6, 30], [8, 90], [10, 150], [13, 220], [3, 5], [13, 175]].map(([i, a]) => { const p = o[i], l = jag(p, at(a, 15 + (rnd() + 0.5) * 14, p[0], p[1]), 6, 9); return "M" + l.map(q => q.join(" ")).join("L"); }).join("");
    // matter drawn in, spiralling to the centre
    const swirl = Array.from({ length: 7 }, (_, i) => "M" + Array.from({ length: 26 }, (_, q) => at(i * 51.4 + q * 8.5, 80 * Math.pow(0.93, q), 100, 104).join(" ")).join("L")).join("");
    return `<g transform="translate(100 110) scale(.8) translate(-100 -110)"><defs><clipPath id="vc"><path d="${D(o)}"/></clipPath>${blur("v1", 6)}${blur("v2", 2.6)}${blur("v3", 0.8)}${radial("v4", [[0, "#000000"], [0.45, "#000000"], [1, "#1a1c24"]])}</defs>` +
      line(rough(3), "#ffffff", 9, 'filter="url(#v1)" opacity=".85"') + line(arcs, "#ffffff", 3.4, 'filter="url(#v2)"') + line(arcs, "#ffffff", 0.9, 'stroke-linejoin="round"') +
      poly(o, "url(#v4)") + `<g clip-path="url(#vc)">` + line(swirl, "#aeb6cc", 0.7, 'opacity=".28"') + line(D(o), "#ffffff", 13, 'filter="url(#v1)" opacity=".5"') + `</g>` +
      line(rough(10), "#ffffff", 3.4, 'filter="url(#v2)" stroke-linejoin="round" opacity=".9"') + line(rough(9), "#ffffff", 0.8, 'stroke-linejoin="bevel"') + line(rough(5), "#ffffff", 0.7, 'opacity=".8"') + line(rough(1.8), "#ffffff", 2.2, 'filter="url(#v3)"') +
      // the horizon at its heart
      C(100, 104, 26, "none", 'stroke="#ffffff" stroke-width="6" filter="url(#v1)" opacity=".6"') + C(100, 104, 24, "#000000", 'stroke="#ffffff" stroke-width="1.2"') + line("M76 104a24 24 0 0 1 48 0", "#ffffff", 2.6, 'filter="url(#v3)"') +
      line(`M40 104C70 ${101} 130 ${101} 160 104C130 107 70 107 40 104Z`, "#ffffff", 1.4, 'filter="url(#v3)"') + `</g>`; },
];

export const badge = i => `<svg viewBox="0 0 200 220" overflow="visible" role="img" aria-label="${RANKS[i].material} badge">${i === 6 || i === 7 ? `<g transform="translate(100 110) scale(.89) translate(-100 -106)">${ART[i]()}</g>` : ART[i]()}</svg>`;

// Achievement badges. The object is the badge: one silhouette each, struck in bronze, silver or gold (tier 0, 1, 2), with a rivet per tier.
export const TIERS = ["Bronze", "Silver", "Gold"];
const METAL = [["#3f1f0a", "#a9622a", "#ffd2a0", "#e5a566", "#8a4c1f", "#2a1204"], ["#3f4857", "#9aa5b5", "#ffffff", "#eef3fa", "#8390a2", "#222a36"], ["#6a3f04", "#d6970f", "#fff3bd", "#ffe08a", "#c08309", "#3f2400"]];
// a struck piece of metal: hard bevel round the edge, a lit face inside it
const strike = (o, k, [dark, mid, light], face, cx = 100, cy = 110) => { const m = inset(o, k, cx, cy);
  return poly(o, dark, `stroke="${dark}" stroke-width="7" stroke-linejoin="round"`) + bevel(o, m, dark, mid, light) + poly(m, face) + line(D(m), light, 1.2, 'opacity=".8"'); };
const ring = (r, w, [dark, mid, light], face, cx = 100, cy = 110) => C(cx, cy, r, "none", `stroke="${dark}" stroke-width="${w + 7}"`) + C(cx, cy, r, "none", `stroke="${face}" stroke-width="${w}"`) +
  C(cx, cy, r + w / 2 - 1, "none", `stroke="${light}" stroke-width="1.6" opacity=".85"`) + C(cx, cy, r - w / 2 + 1, "none", `stroke="${mid}" stroke-width="2"`);

const DEEDS = {
  // Stealth Master: a hood, and two eyes in the dark of it
  stealth: (c, face) => strike([[100, 18], [146, 40], [170, 94], [180, 174], [138, 160], [100, 196], [62, 160], [20, 174], [30, 94], [54, 40]], 0.86, c, face) +
    poly([[100, 52], [132, 74], [138, 118], [100, 160], [62, 118], [68, 74]], c[5], `stroke="${c[2]}" stroke-width="2"`) +
    [-1, 1].map(s => poly([[100 + s * 9, 112], [100 + s * 31, 99], [100 + s * 27, 112], [100 + s * 12, 118]], "#eafff2")).join("") + line("M100 22V50", c[0], 3),
  // Survivor: a faceted heart with its pulse still running across it
  survivor: (c, face) => strike([[100, 62], [126, 36], [160, 34], [184, 60], [184, 98], [100, 196], [16, 98], [16, 60], [40, 34], [74, 36]], 0.84, c, face, 100, 98) +
    line("M24 104H66L80 80L98 142L114 92L124 104H176", c[5], 13, 'stroke-linejoin="round"') + line("M24 104H66L80 80L98 142L114 92L124 104H176", "#ffffff", 4.5, 'stroke-linejoin="round" stroke-linecap="round"'),
  // Marksman: the reticle itself, and a hole dead centre
  marksman: (c, face) => [0, 90, 180, 270].map(a => { const o = [at(a - 9, 62), at(a - 4, 96), at(a + 4, 96), at(a + 9, 62)];
      return poly(o, face, `stroke="${c[0]}" stroke-width="5" stroke-linejoin="round"`) + line(`M${at(a, 66).join(" ")}L${at(a, 94).join(" ")}`, c[2], 2); }).join("") +
    ring(66, 17, c, face) + ring(34, 9, c, face) + [0, 90, 180, 270].map(a => line(`M${at(a, 13).join(" ")}L${at(a, 29).join(" ")}`, c[2], 4)).join("") +
    poly(star(7, 13, 8), c[5], `stroke="${c[2]}" stroke-width="1.6"`),
  // Blitz: a stopwatch struck through by lightning
  blitz: (c, face) => poly([[88, 20], [112, 20], [112, 34], [106, 34], [106, 48], [94, 48], [94, 34], [88, 34]], face, `stroke="${c[0]}" stroke-width="5" stroke-linejoin="round"`) +
    ring(68, 15, c, face, 100, 118) + C(100, 118, 57, c[5]) + Array.from({ length: 12 }, (_, i) => line(`M${at(i * 30, 46, 100, 118).join(" ")}L${at(i * 30, 54, 100, 118).join(" ")}`, c[1], i % 3 ? 2 : 4)).join("") +
    strike([[132, 36], [64, 122], [96, 122], [62, 206], [146, 98], [110, 98]], 0.72, c, face, 102, 114),
};
export const achievement = (key, tier) => { const c = METAL[tier], id = `ach-${key}-${tier}`;
  return `<svg viewBox="0 0 200 220" overflow="visible" role="img" aria-label="${TIERS[tier]} ${key} badge"><defs>${lin(id, [[0, c[2]], [0.3, c[3]], [0.62, c[1]], [1, c[4]]], 0.6, 1)}</defs>${DEEDS[key](c, `url(#${id})`)}` +
    Array.from({ length: tier + 1 }, (_, i) => C(100 + (i - tier / 2) * 16, 213, 5, c[3], `stroke="${c[0]}" stroke-width="2"`)).join("") + `</svg>`; };

// ZENITH, drawn for the game: machined letters on one stroke weight, cut at 45 degrees, lit at the edge like the badge.
const GLYPHS = [ // [advance, outlines] per letter, on a 100 tall line
  [110, [[[0, 0], [74, 0], [88, 14], [88, 20], [30, 83], [88, 83], [88, 100], [0, 100], [0, 80], [58, 17], [0, 17]]]],   // Z
  [102, [[[14, 0], [80, 0], [80, 17], [0, 17], [0, 14]], [[0, 41.5], [68, 41.5], [68, 58.5], [0, 58.5]], [[0, 83], [80, 83], [80, 100], [14, 100], [0, 86]]]],   // E, three bars and no spine
  [104, [[[0, 100], [0, 0], [20, 0], [65, 70], [65, 0], [82, 0], [82, 100], [62, 100], [17, 30], [17, 100]]]],   // N
  [39, [[[0, 0], [17, 0], [17, 100], [0, 100]]]],   // I
  [102, [[[0, 0], [68, 0], [82, 14], [82, 17], [49.5, 17], [49.5, 100], [32.5, 100], [32.5, 17], [0, 17]]]],   // T
  [82, [[[0, 0], [17, 0], [17, 41.5], [65, 41.5], [65, 0], [82, 0], [82, 100], [65, 100], [65, 58.5], [17, 58.5], [17, 100], [0, 100]]]],   // H
];
export function zenithWord() {
  let x = 0; const d = GLYPHS.map(([w, parts]) => { const p = parts.map(o => D(o.map(([px, py]) => [px + x, py]))).join(""); x += w; return p; }).join("");
  // the same crackle as the badge's edge: ragged straight segments riding each outline, and a few arcs jumping off the corners
  let seed = 23; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const loops = []; { let dx = 0; for (const [w, parts] of GLYPHS) { parts.forEach(o => loops.push(o.map(([px, py]) => [px + dx, py]))); dx += w; } }
  const jag = (a, b, k) => { const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = Math.max(1, Math.round(len / 9)); return Array.from({ length: n }, (_, q) => { const u = q / n, j = q ? rnd() * k : 0;
    return [f(a[0] + (b[0] - a[0]) * u + (b[1] - a[1]) / len * j), f(a[1] + (b[1] - a[1]) * u - (b[0] - a[0]) / len * j)]; }); };
  const rough = k => loops.map(o => D(o.flatMap((a, i) => jag(a, o[(i + 1) % o.length], k)))).join("");
  const arcs = () => [[0, 0, -18, -16], [88, 100, 18, 14], [212, 0, 6, -22], [337, 100, -8, 22], [449, 0, 14, -18], [541, 100, 20, 12]].map(([x0, y0, dx, dy]) => {
    const p = jag([x0, y0], [x0 + dx, y0 + dy], 9).concat([[x0 + dx, y0 + dy]]), dd = "M" + p.map(q => q.join(" ")).join("L");
    return `<path d="${dd}" fill="none" stroke="#fff" stroke-width="3" opacity=".7" filter="url(#zg)"/><path d="${dd}" fill="none" stroke="#fff" stroke-width=".9"/>`; }).join("");
  const word = `<path d="${d}" fill="none" stroke="#fff" stroke-width="9" filter="url(#zg)" opacity=".8"/><path d="${d}" fill="#000" stroke="#fff" stroke-width="1.6"/><path d="${rough(3.6)}" fill="none" stroke="#fff" stroke-width="1.2" stroke-linejoin="bevel"/><path d="${rough(7)}" fill="none" stroke="#fff" stroke-width=".7" opacity=".8"/>${arcs()}`;
  return `<svg viewBox="-36 -34 ${x + 68} 170" overflow="visible" role="img" aria-label="Zenith"><defs><filter id="zg" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="7"/></filter></defs>${word}</svg>`;
}
