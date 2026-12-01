// Procedural toy car models. All cars face +Z, sit on y=0, ~2.4 long.
import * as THREE from 'three';

const geoCache = new Map();
function cached(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

const matCache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.05, ...opts }));
  }
  return matCache.get(key);
}

const TIRE = () => mat(0x1d1d1f, { roughness: 0.85 });
const GLASS = () => mat(0x1b2a44, { roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.72 });
const CHROME = () => mat(0xe8ecf2, { roughness: 0.2, metalness: 0.85 });
const DARK = () => mat(0x26262a, { roughness: 0.7 });

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), m);
  mesh.position.set(x, y, z);
  return mesh;
}

function sphere(r, m, x, y, z, sx = 1, sy = 1, sz = 1, half = false) {
  const g = cached(`s${r}${half}`, () => (half
    ? new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)
    : new THREE.SphereGeometry(r, 18, 12)));
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  return mesh;
}

function cyl(rt, rb, h, m, x, y, z, seg = 12) {
  const mesh = new THREE.Mesh(cached(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), m);
  mesh.position.set(x, y, z);
  return mesh;
}

/** Cylinder stretched between two points. */
function tube(a, b, r, m) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(cached(`t${r},${len.toFixed(2)}`, () => new THREE.CylinderGeometry(r, r, len, 6)), m);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function wheel(r, w, hubColor, knobbly = false) {
  const pivot = new THREE.Group(); // steering pivot
  const spin = new THREE.Group(); // rolls about X
  pivot.add(spin);
  const tire = new THREE.Mesh(cached(`w${r},${w},${knobbly}`, () => {
    const g = new THREE.CylinderGeometry(r, r, w, knobbly ? 10 : 16);
    g.rotateZ(Math.PI / 2);
    return g;
  }), TIRE());
  spin.add(tire);
  const hub = new THREE.Mesh(cached(`h${r},${w}`, () => {
    const g = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 10);
    g.rotateZ(Math.PI / 2);
    return g;
  }), mat(hubColor, { roughness: 0.3, metalness: 0.4 }));
  spin.add(hub);
  // spoke bar makes the rotation visible
  const spoke = box(w + 0.04, r * 1.5, r * 0.22, mat(0x222222));
  spin.add(spoke);
  if (knobbly) {
    for (let i = 0; i < 8; i++) {
      const k = box(w * 1.02, r * 0.18, r * 0.25, TIRE());
      const a = (i / 8) * Math.PI * 2;
      k.position.set(0, Math.cos(a) * r, Math.sin(a) * r);
      k.rotation.x = a;
      spin.add(k);
    }
  }
  return { pivot, spin, r };
}

function driver(helmetColor, x = 0, y = 0.8, z = 0) {
  const g = new THREE.Group();
  g.add(sphere(0.24, mat(helmetColor, { roughness: 0.25 }), 0, 0, 0));
  g.add(box(0.36, 0.12, 0.12, mat(0x111111, { roughness: 0.1, metalness: 0.5 }), 0, 0.02, 0.18));
  g.add(cyl(0.16, 0.22, 0.25, mat(0xffffff), 0, -0.25, 0));
  g.position.set(x, y, z);
  return g;
}

function lights(group, z, y, x, color = 0xfff6c8) {
  const m = mat(color, { emissive: color, emissiveIntensity: 0.6 });
  group.add(sphere(0.1, m, -x, y, z));
  group.add(sphere(0.1, m, x, y, z));
}

function tailLights(group, z, y, x) {
  const m = mat(0xff2020, { emissive: 0xff0000, emissiveIntensity: 0.5 });
  group.add(box(0.22, 0.1, 0.05, m, -x, y, z));
  group.add(box(0.22, 0.1, 0.05, m, x, y, z));
}

// ---------------------------------------------------------------------------
const BUILDERS = {
  bug(def, body) {
    const c = mat(def.color);
    body.add(box(1.24, 0.32, 2.0, c, 0, 0.42, 0));
    body.add(sphere(1, c, 0, 0.5, 0, 0.66, 0.42, 1.12, true));
    body.add(sphere(1, GLASS(), 0, 0.72, -0.05, 0.5, 0.48, 0.62, true));
    body.add(sphere(1, c, 0, 0.86, -0.12, 0.46, 0.38, 0.44, true));
    // fenders
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) body.add(sphere(0.38, c, sx * 0.6, 0.42, sz * 0.72, 0.6, 0.8, 1.1, true));
    }
    lights(body, 1.02, 0.52, 0.38);
    tailLights(body, -1.0, 0.5, 0.36);
    body.add(box(1.32, 0.12, 0.12, CHROME(), 0, 0.3, 1.03));
    body.add(box(1.32, 0.12, 0.12, CHROME(), 0, 0.3, -1.03));
    body.add(driver(0xe8262b, 0, 0.88, 0.05));
    // racing roundel
    for (const sx of [-1, 1]) {
      const r = cyl(0.22, 0.22, 0.02, mat(0xffffff), sx * 0.63, 0.5, 0, 16);
      r.rotation.z = Math.PI / 2;
      body.add(r);
    }
    return { wheelR: 0.3, wheelW: 0.26, track: 0.6, base: 0.72, hub: 0xffffff };
  },

  muscle(def, body) {
    const c = mat(def.color);
    const w = mat(def.accent);
    body.add(box(1.38, 0.42, 2.55, c, 0, 0.45, 0));
    body.add(box(1.18, 0.36, 1.05, c, 0, 0.84, -0.32));
    body.add(box(1.2, 0.24, 0.92, GLASS(), 0, 0.84, -0.32));
    body.add(box(0.5, 0.14, 0.7, DARK(), 0, 0.72, 0.75)); // hood scoop
    body.add(box(0.18, 0.02, 2.56, w, -0.18, 0.665, 0));
    body.add(box(0.18, 0.02, 2.56, w, 0.18, 0.665, 0));
    body.add(box(0.18, 0.02, 1.06, w, -0.18, 1.025, -0.32));
    body.add(box(0.18, 0.02, 1.06, w, 0.18, 1.025, -0.32));
    // spoiler
    body.add(box(0.08, 0.3, 0.12, DARK(), -0.5, 0.8, -1.12));
    body.add(box(0.08, 0.3, 0.12, DARK(), 0.5, 0.8, -1.12));
    body.add(box(1.4, 0.06, 0.38, c, 0, 0.97, -1.16));
    lights(body, 1.28, 0.5, 0.45);
    tailLights(body, -1.28, 0.52, 0.45);
    body.add(box(1.42, 0.14, 0.12, CHROME(), 0, 0.28, 1.3));
    // exhausts
    body.add(cyl(0.07, 0.07, 0.3, CHROME(), -0.35, 0.28, -1.36).rotateX(Math.PI / 2));
    body.add(cyl(0.07, 0.07, 0.3, CHROME(), 0.35, 0.28, -1.36).rotateX(Math.PI / 2));
    body.add(driver(0xffffff, 0, 0.88, -0.2));
    return { wheelR: 0.33, wheelW: 0.32, track: 0.64, base: 0.82, hub: 0xcccccc, rearScale: 1.15 };
  },

  roadster(def, body) {
    const c = mat(def.color);
    const w = mat(def.accent);
    body.add(box(1.3, 0.36, 2.5, c, 0, 0.42, 0));
    const nose = cyl(0.65, 0.65, 0.36, c, 0, 0.42, 1.25, 20);
    nose.scale.z = 0.5;
    body.add(nose);
    body.add(box(0.9, 0.12, 0.9, DARK(), 0, 0.61, -0.2)); // cockpit tub
    body.add(box(0.2, 0.02, 2.5, w, 0, 0.605, 0));
    // windscreen
    const ws = box(0.95, 0.32, 0.04, GLASS(), 0, 0.78, 0.35);
    ws.rotation.x = -0.45;
    body.add(ws);
    // roll hoops
    body.add(box(0.36, 0.3, 0.1, w, -0.25, 0.75, -0.62));
    body.add(box(0.36, 0.3, 0.1, w, 0.25, 0.75, -0.62));
    // mirrors
    body.add(box(0.14, 0.1, 0.08, c, -0.66, 0.72, 0.3));
    body.add(box(0.14, 0.1, 0.08, c, 0.66, 0.72, 0.3));
    lights(body, 1.36, 0.5, 0.36);
    tailLights(body, -1.26, 0.5, 0.42);
    body.add(driver(0xffd21f, -0.02, 0.85, -0.2));
    return { wheelR: 0.31, wheelW: 0.28, track: 0.62, base: 0.82, hub: 0xffffff };
  },

  monster(def, body) {
    const c = mat(def.color);
    const a = mat(def.accent);
    body.add(box(0.9, 0.2, 2.0, DARK(), 0, 0.72, 0)); // chassis
    body.add(box(1.36, 0.46, 2.3, c, 0, 1.05, 0));
    body.add(box(1.16, 0.42, 1.0, c, 0, 1.48, -0.2));
    body.add(box(1.18, 0.28, 0.9, GLASS(), 0, 1.5, -0.2));
    body.add(box(1.38, 0.08, 2.32, a, 0, 1.2, 0));
    // roll bar + lights
    body.add(box(1.2, 0.08, 0.08, DARK(), 0, 1.78, -0.05));
    for (let i = 0; i < 3; i++) body.add(sphere(0.08, mat(0xfff6c8, { emissive: 0xfff6c8, emissiveIntensity: 0.6 }), -0.3 + i * 0.3, 1.86, -0.05));
    // suspension springs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        body.add(cyl(0.06, 0.06, 0.55, mat(0xffd21f, { metalness: 0.5 }), sx * 0.5, 0.65, sz * 0.75));
      }
    }
    lights(body, 1.16, 1.1, 0.4);
    tailLights(body, -1.16, 1.1, 0.45);
    body.add(box(1.0, 0.14, 0.14, CHROME(), 0, 0.82, 1.15));
    body.add(driver(0x7cff3a, 0, 1.55, -0.1));
    return { wheelR: 0.52, wheelW: 0.44, track: 0.76, base: 0.78, hub: 0x7cff3a, knobbly: true, rideH: 0.52 };
  },

  formula(def, body) {
    const c = mat(def.color);
    const w = mat(def.accent);
    // tapered nose
    const nose = cyl(0.18, 0.36, 1.5, c, 0, 0.38, 0.75, 4);
    nose.rotation.x = Math.PI / 2;
    nose.rotation.y = Math.PI / 4;
    body.add(nose);
    body.add(box(0.72, 0.36, 1.2, c, 0, 0.4, -0.45));
    body.add(box(0.36, 0.2, 0.9, c, -0.48, 0.32, -0.35)); // sidepods
    body.add(box(0.36, 0.2, 0.9, c, 0.48, 0.32, -0.35));
    body.add(box(0.5, 0.3, 0.55, w, 0, 0.7, -0.62)); // airbox
    body.add(box(1.5, 0.05, 0.34, w, 0, 0.2, 1.4)); // front wing
    body.add(box(0.06, 0.18, 0.4, c, -0.74, 0.27, 1.4));
    body.add(box(0.06, 0.18, 0.4, c, 0.74, 0.27, 1.4));
    body.add(box(0.06, 0.45, 0.1, DARK(), -0.3, 0.75, -1.12));
    body.add(box(0.06, 0.45, 0.1, DARK(), 0.3, 0.75, -1.12));
    body.add(box(1.3, 0.06, 0.42, c, 0, 1.0, -1.15)); // rear wing
    body.add(box(0.05, 0.3, 0.42, w, -0.65, 0.95, -1.15));
    body.add(box(0.05, 0.3, 0.42, w, 0.65, 0.95, -1.15));
    body.add(driver(0x2a7bff, 0, 0.7, -0.05));
    body.add(box(0.2, 0.02, 1.5, w, 0, 0.58, 0.7));
    tailLights(body, -1.05, 0.4, 0.15);
    return { wheelR: 0.3, wheelW: 0.32, track: 0.7, base: 0.86, hub: 0xffffff, rearScale: 1.15, frontZ: 0.95 };
  },

  rally(def, body) {
    const c = mat(def.color);
    const a = mat(def.accent);
    body.add(box(1.1, 0.16, 2.2, DARK(), 0, 0.42, 0)); // floor pan
    body.add(box(1.2, 0.3, 0.7, c, 0, 0.6, 0.85)); // nose
    body.add(box(1.2, 0.36, 0.6, c, 0, 0.62, -0.85)); // engine cover
    body.add(box(0.45, 0.4, 0.4, DARK(), 0, 0.68, -0.25)); // seat
    // tube frame
    const f = mat(def.accent, { metalness: 0.3, roughness: 0.4 });
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const pts = [
      [V(-0.5, 0.5, 0.5), V(-0.42, 1.25, 0.1)], [V(0.5, 0.5, 0.5), V(0.42, 1.25, 0.1)],
      [V(-0.5, 0.5, -0.6), V(-0.42, 1.25, -0.5)], [V(0.5, 0.5, -0.6), V(0.42, 1.25, -0.5)],
      [V(-0.42, 1.25, 0.1), V(0.42, 1.25, 0.1)], [V(-0.42, 1.25, -0.5), V(0.42, 1.25, -0.5)],
      [V(-0.42, 1.25, 0.1), V(-0.42, 1.25, -0.5)], [V(0.42, 1.25, 0.1), V(0.42, 1.25, -0.5)],
      [V(-0.5, 0.5, 0.5), V(-0.5, 0.55, 1.15)], [V(0.5, 0.5, 0.5), V(0.5, 0.55, 1.15)],
    ];
    for (const [p, q] of pts) body.add(tube(p, q, 0.045, f));
    body.add(box(0.95, 0.04, 0.7, c, 0, 1.28, -0.2)); // roof panel
    // roof light bar
    for (let i = 0; i < 4; i++) {
      const l = cyl(0.09, 0.09, 0.06, mat(0xffe680, { emissive: 0xffd000, emissiveIntensity: 0.7 }), -0.3 + i * 0.2, 1.36, 0.1, 10);
      l.rotation.x = Math.PI / 2;
      body.add(l);
    }
    // spare tyre
    const spare = cyl(0.26, 0.26, 0.18, TIRE(), 0, 0.92, -1.12, 12);
    spare.rotation.x = Math.PI / 2 - 0.4;
    body.add(spare);
    body.add(box(1.22, 0.06, 0.12, a, 0, 0.78, 1.0));
    lights(body, 1.22, 0.62, 0.38);
    body.add(driver(0xff7a1a, 0, 0.92, -0.25));
    return { wheelR: 0.36, wheelW: 0.32, track: 0.66, base: 0.8, hub: 0xffa400, knobbly: true, rideH: 0.38 };
  },
};

/**
 * Build a car. Returns { root, body, wheels[], shield, flames[], spring }.
 * root is positioned/rotated by physics; body carries suspension motion.
 */
export function buildCar(def) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const spec = BUILDERS[def.id](def, body);
  const wheels = [];
  const r = spec.wheelR;
  const fz = spec.frontZ ?? spec.base;
  const rz = -spec.base;
  for (const [sx, sz, front] of [[-1, fz, true], [1, fz, true], [-1, rz, false], [1, rz, false]]) {
    const wr = front ? r : r * (spec.rearScale || 1);
    const wh = wheel(wr, spec.wheelW, spec.hub, spec.knobbly);
    wh.pivot.position.set(sx * spec.track, wr, sz);
    if (sx > 0) wh.spin.rotation.y = Math.PI; // hub faces outward
    wh.front = front;
    wh.side = sx;
    root.add(wh.pivot);
    wheels.push(wh);
  }
  body.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });
  wheels.forEach((w) => w.pivot.traverse((o) => { if (o.isMesh) o.castShadow = true; }));

  // Shield bubble.
  const shield = new THREE.Mesh(
    cached('shield', () => new THREE.SphereGeometry(1.75, 24, 16)),
    new THREE.MeshStandardMaterial({
      color: 0x66e0ff, emissive: 0x2299ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.28,
      roughness: 0.1, depthWrite: false,
    }),
  );
  shield.position.y = 0.7;
  shield.visible = false;
  root.add(shield);

  // Boost flames.
  const flames = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.9 });
  for (const sx of [-0.3, 0.3]) {
    const f = new THREE.Mesh(cached('flame', () => new THREE.ConeGeometry(0.16, 0.9, 8).rotateX(-Math.PI / 2)), flameMat);
    f.position.set(sx, 0.45 + (spec.rideH || 0) * 0.6, -1.35);
    f.visible = false;
    root.add(f);
    flames.push(f);
  }

  // Spring coil shown when the spring power-up fires.
  const pts = [];
  for (let i = 0; i <= 80; i++) {
    const a = (i / 80) * Math.PI * 10;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.4, (i / 80) * 1.0, Math.sin(a) * 0.4));
  }
  const spring = new THREE.Mesh(
    cached('spring', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.06, 6, false)),
    mat(0xc0c6d0, { metalness: 0.8, roughness: 0.25 }),
  );
  spring.visible = false;
  root.add(spring);

  return { root, body, wheels, shield, flames, spring, rideH: spec.rideH || 0 };
}
