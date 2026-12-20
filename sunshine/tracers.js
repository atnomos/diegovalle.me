// Bullets you can see. At full speed each one is a golden streak; as the world slows the streak draws in and the bullet itself shows,
// with the air parting round its nose and rings left behind it. One builder for yours and theirs.
import * as THREE from "three";

const V = (x, y, z) => new THREE.Vector3(x, y, z), FWD = V(0, 0, 1);

// a tapered tail along -z, full colour at the head and black (nothing, when added) at the end
const tail = (radius, color) => { const g = new THREE.CylinderGeometry(radius, 0, 1, 10, 8, true); g.rotateX(Math.PI / 2); g.translate(0, 0, -0.5);
  const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = Math.pow(1 + p.getZ(i), 2.2); c.set([color[0] * k, color[1] * k, color[2] * k], i * 3); }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); return g; };
const add = o => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, ...o });
const coreG = tail(0.012, [6, 3.9, 1.3]), haloG = tail(0.045, [1.5, 0.7, 0.08]), coreM = add(), haloM = add({ opacity: 0.55 });

// the slug: a copper jacket, ogive nose, boat tail
const slugG = new THREE.LatheGeometry([[0, -0.055], [0.014, -0.055], [0.019, -0.04], [0.019, 0.012], [0.017, 0.028], [0.012, 0.043], [0.006, 0.053], [0, 0.057]].map(([r, y]) => new THREE.Vector2(r, y)), 20); slugG.rotateX(Math.PI / 2);
const slugM = new THREE.MeshStandardMaterial({ color: 0xe8a24c, metalness: 0.9, roughness: 0.22, emissive: 0x8a4a0c });
const bandG = new THREE.TorusGeometry(0.0192, 0.0018, 6, 24), bandM = new THREE.MeshStandardMaterial({ color: 0x6b4420, metalness: 0.9, roughness: 0.4 });
const headG = new THREE.SphereGeometry(0.022, 10, 8), headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3, 0.9), toneMapped: false });

// air being cut: a thin shell that shows only where you look along its surface
const coneG = (radius, len, nose) => { const g = new THREE.ConeGeometry(radius, len, 40, 12, true); g.rotateX(Math.PI / 2); g.translate(0, 0, nose - len / 2); return g; };
const air = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 }, len: { value: 1 }, nose: { value: 0 } },
  vertexShader: "uniform float len, nose; varying float vA, vRim; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = clamp((nose - position.z) / len, 0.0, 1.0); vec3 n = normalize(normalMatrix * normal); vRim = 1.0 - abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }",
  fragmentShader: "uniform float k; varying float vA, vRim; void main(){ float a = pow(clamp(vRim, 0.001, 1.0), 2.2) * pow(clamp(1.0 - vA, 0.001, 1.0), 1.4) * k; gl_FragColor = vec4(vec3(0.75, 0.86, 1.0) * a, 1.0); }" });
const CONES = [[0.11, 0.34, 0.085], [0.2, 0.75, 0.05]].map(([r, l, n]) => { const m = air(); m.uniforms.len.value = l; m.uniforms.nose.value = n; return { g: coneG(r, l, n), m }; });
const ringG = new THREE.TorusGeometry(1, 0.035, 6, 40);

export function createTracers(scene) {
  const rings = [], shots = [];
  const bullet = () => { const g = new THREE.Group(), core = new THREE.Mesh(coreG, coreM), halo = new THREE.Mesh(haloG, haloM), slug = new THREE.Group(), head = new THREE.Mesh(headG, headM), cones = CONES.map(c => new THREE.Mesh(c.g, c.m));
    slug.add(new THREE.Mesh(slugG, slugM)); { const b = new THREE.Mesh(bandG, bandM); b.position.z = -0.022; slug.add(b); }
    g.add(core, halo, slug, head, ...cones); core.frustumCulled = halo.frustumCulled = false; head.position.z = 0; g.userData = { core, halo, slug, head, cones, odo: 0, gap: 0 }; return g; };
  // dress a bullet for this instant: `s` is how slowed time is (0 to 1), `moved` how far it came this frame
  const aim = (g, dir, moved, s) => { const u = g.userData; u.odo += moved; u.gap += moved;
    g.quaternion.setFromUnitVectors(FWD, dir);
    const len = Math.max(0.02, Math.min(u.odo, 3.2 - 2.3 * s)); u.core.scale.set(1 - 0.45 * s, 1 - 0.45 * s, len); u.halo.scale.set(1 - 0.6 * s, 1 - 0.6 * s, len * 0.8);
    u.core.position.z = u.halo.position.z = -0.05 * s;
    u.slug.visible = u.cones[0].visible = u.cones[1].visible = s > 0.12; u.head.visible = s < 0.6; u.head.scale.setScalar(1 - s);
    u.slug.scale.setScalar(1.25 + 1.15 * s); coreM.opacity = 1 - 0.82 * s; haloM.opacity = 0.55 * (1 - 0.85 * s);   // slowed, the glow steps back so the metal shows u.slug.rotation.z = u.odo * 9;   // rifling: it spins as it goes
    CONES.forEach(c => (c.m.uniforms.k.value = 0.55 * s));
    if (s > 0.35 && u.gap > 0.42) { u.gap = 0; const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xbcd4ff, transparent: true, opacity: 0.22 * s, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.copy(g.position).addScaledVector(dir, -0.08); m.quaternion.copy(g.quaternion); m.scale.setScalar(0.035); scene.add(m); rings.push({ m, age: 0, o: 0.22 * s }); } };

  return {
    bullet, aim,
    // yours: flies from the muzzle to where the shot was going, and only then does anything happen there
    fire(from, to, onHit) { const g = bullet(), dir = to.clone().sub(from), dist = dir.length(); dir.normalize(); g.position.copy(from); scene.add(g); const q = { g, dir, left: dist, onHit }; shots.push(q); aim(g, dir, 0, 0); },
    // `real` is your time, `dt` the world's
    tick(real, dt, s) {
      for (let i = shots.length - 1; i >= 0; i--) { const q = shots[i]; if (!q) continue; const speed = 240 * Math.pow(11 / 240, s), step = Math.min(q.left, speed * real); q.g.position.addScaledVector(q.dir, step); q.left -= step; aim(q.g, q.dir, step, s);
        if (q.left <= 1e-4) { scene.remove(q.g); shots.splice(i, 1); if (q.onHit) q.onHit(); } }
      for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.age += dt; const k = r.age / 0.14; r.m.scale.setScalar(0.035 + 0.17 * Math.sqrt(Math.min(1, k))); r.m.material.opacity = r.o * Math.max(0, 1 - k);
        if (k >= 1) { scene.remove(r.m); r.m.material.dispose(); rings.splice(i, 1); } }
    },
    clear() { shots.forEach(q => scene.remove(q.g)); shots.length = 0; rings.forEach(r => { scene.remove(r.m); r.m.material.dispose(); }); rings.length = 0; },
  };
}
