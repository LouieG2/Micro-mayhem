// Track data (centre line, corridors, shortcuts, surfaces, ramp, checkpoints)
// and geometry for the road surface and barriers. Kitchen decorations live in
// kitchen.js and register obstacles back into this track.
import * as THREE from 'three';
import { clamp, lerp, smooth, canvasTexture } from './utils.js';

const SCALE = 1.6;
export const MARGIN = 3.0; // off-road shoulder between road edge and barrier

// Main circuit control points: [x, z, halfWidth]. Driven in index order.
const MAIN_PTS = [
  [-25, 40, 6.2], // start / finish
  [5, 40, 6.2],
  [35, 40, 6.2],
  [56, 32, 6.6],
  [64, 12, 6.2],
  [64, -14, 5.8],
  [58, -34, 5.6],
  [44, -43, 5.6], // hairpin
  [31, -34, 5.6],
  [29, -18, 5.4],
  [23, -4, 4.8],
  [10, 2, 4.0], // narrow S-bends
  [-6, -2, 3.8],
  [-14, -16, 4.2],
  [-24, -33, 5.0],
  [-40, -42, 5.6],
  [-58, -38, 6.0],
  [-68, -22, 6.0],
  [-69, 0, 6.0],
  [-65, 20, 6.0],
  [-56, 34, 6.0],
  [-43, 40, 6.2],
];

// Shortcuts: chords that leave and rejoin the main circuit.
const SHORTCUTS = [
  {
    name: 'NAPKIN DASH',
    surface: 'napkin',
    halfWidth: 3.3,
    entry: [62, -23],
    mids: [[47, -26.5]],
    exit: [30, -26],
    color: 0xffc400,
  },
  {
    name: 'MILK RUN',
    surface: 'milk',
    halfWidth: 3.8,
    entry: [-49, -41.5],
    mids: [[-58, -27]],
    exit: [-68.5, -10],
    color: 0x34c3ff,
  },
];

function buildSamples(points, closed, spacing, hwFn) {
  const v3 = points.map((p) => new THREE.Vector3(p[0], 0, p[1]));
  const curve = new THREE.CatmullRomCurve3(v3, closed, 'centripetal');
  const L = curve.getLength();
  const N = Math.max(8, Math.round(L / spacing));
  const pts = curve.getSpacedPoints(N);
  if (closed) pts.pop();
  const count = pts.length;
  const ds = closed ? L / N : L / (count - 1);
  const segs = closed ? points.length : points.length - 1;
  const samples = [];
  for (let i = 0; i < count; i++) {
    const p = pts[i];
    const u = closed ? i / N : i / (count - 1);
    const t = curve.getUtoTmapping(u);
    const segF = t * segs;
    const seg = Math.min(Math.floor(segF), segs - 1);
    const frac = segF - seg;
    samples.push({ x: p.x, z: p.z, s: i * ds, hw: hwFn(seg, frac), fx: 0, fz: 1, rx: -1, rz: 0, curv: 0 });
  }
  // tangents and right vectors
  for (let i = 0; i < count; i++) {
    let a, b;
    if (closed) {
      a = samples[(i - 1 + count) % count];
      b = samples[(i + 1) % count];
    } else {
      a = samples[Math.max(0, i - 1)];
      b = samples[Math.min(count - 1, i + 1)];
    }
    let fx = b.x - a.x;
    let fz = b.z - a.z;
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    const sm = samples[i];
    sm.fx = fx;
    sm.fz = fz;
    sm.rx = -fz;
    sm.rz = fx;
    sm.heading = Math.atan2(fx, fz);
  }
  // signed curvature (positive = left turn)
  for (let i = 0; i < count; i++) {
    const a = samples[closed ? (i - 2 + count) % count : Math.max(0, i - 2)];
    const b = samples[closed ? (i + 2) % count : Math.min(count - 1, i + 2)];
    let d = b.heading - a.heading;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    samples[i].curv = d / (4 * ds);
  }
  return { samples, L, ds, curve };
}

export class Track {
  constructor() {
    this.name = 'KITCHEN GRAND PRIX';
    const mainPts = MAIN_PTS.map((p) => [p[0] * SCALE, p[1] * SCALE]);
    const widths = MAIN_PTS.map((p) => p[2]);
    const n = widths.length;
    const main = buildSamples(mainPts, true, 1.0, (seg, f) => lerp(widths[seg % n], widths[(seg + 1) % n], smooth(f)));
    this.samples = main.samples;
    this.N = this.samples.length;
    this.L = main.L;
    this.ds = main.ds;
    this.obstacles = []; // static colliders {x,z,r}
    this.bumps = []; // circles that jolt the suspension
    this.zones = []; // surface zones {x,z,r,surface}

    // Smoothed curvature for AI speed planning and racing line.
    const sm = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) {
      let acc = 0;
      for (let k = -6; k <= 6; k++) acc += this.samples[(i + k + this.N) % this.N].curv;
      sm[i] = acc / 13;
    }
    for (let i = 0; i < this.N; i++) this.samples[i].curvS = sm[i];
    // Racing line: drift to the inside of corners, anticipating them.
    for (let i = 0; i < this.N; i++) {
      let acc = 0;
      let w = 0;
      for (let k = -4; k <= 14; k++) {
        const wt = 1 - Math.abs(k - 5) / 11;
        acc += this.samples[(i + k + this.N) % this.N].curvS * wt;
        w += wt;
      }
      this.samples[i].line = clamp(-(acc / w) * 14, -0.55, 0.55);
    }

    // Shortcuts.
    this.shortcuts = SHORTCUTS.map((def) => this._buildShortcut(def));

    // Ramp on the start straight.
    const rIdx = Math.round(48 / this.ds);
    const rs = this.samples[rIdx];
    this.ramp = {
      idx: rIdx, x: rs.x, z: rs.z, fx: rs.fx, fz: rs.fz, rx: rs.rx, rz: rs.rz,
      len: 9, hw: 3.6, h: 1.7,
    };

    // Milk puddle zones (shortcut + a hazard spill that leaks onto the track).
    const milkSC = this.shortcuts[1];
    for (let i = 4; i < milkSC.samples.length - 3; i += 5) {
      const p = milkSC.samples[i];
      this.zones.push({ x: p.x + (i % 2 ? 1 : -1), z: p.z, r: 6.2 + (i % 3), surface: 'milk' });
    }

    // Checkpoints (fractions of a lap). Lap counts only if all are passed.
    this.checkpoints = [0.2, 0.4, 0.6, 0.8].map((f) => f * this.L);

    // Item box rows.
    this.itemRows = [0.17, 0.42, 0.63, 0.86].map((f) => Math.round((f * this.L) / this.ds) % this.N);
  }

  _buildShortcut(def) {
    const entryIdx = this.nearestIdx(def.entry[0] * SCALE, def.entry[1] * SCALE);
    const exitIdx = this.nearestIdx(def.exit[0] * SCALE, def.exit[1] * SCALE);
    const e = this.samples[entryIdx];
    const x = this.samples[exitIdx];
    // Lead-in / lead-out points so the shortcut leaves the road smoothly.
    const pts = [
      [e.x - e.fx * 6, e.z - e.fz * 6],
      [e.x, e.z],
      ...def.mids.map((m) => [m[0] * SCALE, m[1] * SCALE]),
      [x.x, x.z],
      [x.x + x.fx * 6, x.z + x.fz * 6],
    ];
    const built = buildSamples(pts, false, 1.0, () => def.halfWidth);
    // Trim the lead-in/out so the corridor starts/ends on the main centre line.
    let s = built.samples;
    let i0 = 0;
    let i1 = s.length - 1;
    let best0 = Infinity;
    let best1 = Infinity;
    for (let i = 0; i < s.length; i++) {
      const d0 = Math.hypot(s[i].x - e.x, s[i].z - e.z);
      const d1 = Math.hypot(s[i].x - x.x, s[i].z - x.z);
      if (d0 < best0) { best0 = d0; i0 = i; }
      if (d1 < best1) { best1 = d1; i1 = i; }
    }
    s = s.slice(i0, i1 + 1);
    let entryT = e.s;
    let exitT = x.s;
    if (exitT < entryT) exitT += this.L;
    s.forEach((p, i) => {
      p.mainT = lerp(entryT, exitT, i / (s.length - 1));
      p.i = i;
    });
    // Arc-length along the shortcut.
    let acc = 0;
    for (let i = 0; i < s.length; i++) {
      if (i > 0) acc += Math.hypot(s[i].x - s[i - 1].x, s[i].z - s[i - 1].z);
      s[i].s = acc;
    }
    return { ...def, samples: s, entryIdx, exitIdx, entryT, exitT, length: acc };
  }

  sample(i) {
    return this.samples[((i % this.N) + this.N) % this.N];
  }

  idxFromT(t) {
    return ((Math.round(t / this.ds) % this.N) + this.N) % this.N;
  }

  nearestIdx(x, z) {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.N; i++) {
      const s = this.samples[i];
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /** Project onto main centre line, searching around `hint` (or globally). */
  projectMain(x, z, hint = -1) {
    let best = 0;
    let bd = Infinity;
    if (hint < 0) {
      best = this.nearestIdx(x, z);
    } else {
      for (let o = -30; o <= 30; o++) {
        const i = (hint + o + this.N) % this.N;
        const s = this.samples[i];
        const d = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    const s = this.samples[best];
    const dx = x - s.x;
    const dz = z - s.z;
    const along = dx * s.fx + dz * s.fz;
    const lat = dx * s.rx + dz * s.rz;
    let t = s.s + along;
    if (t < 0) t += this.L;
    if (t >= this.L) t -= this.L;
    return { idx: best, t, lat, hw: s.hw, s };
  }

  /** Project onto a shortcut corridor. Returns null when beyond its ends. */
  projectShortcut(sc, x, z) {
    const ss = sc.samples;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < ss.length; i++) {
      const d = (ss[i].x - x) ** 2 + (ss[i].z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    const s = ss[best];
    const dx = x - s.x;
    const dz = z - s.z;
    const along = dx * s.fx + dz * s.fz;
    if ((best === 0 && along < 0) || (best === ss.length - 1 && along > 0)) return null;
    const lat = dx * s.rx + dz * s.rz;
    const frac = clamp(along, -0.5, 0.5);
    let mainT = s.mainT + frac * ((sc.exitT - sc.entryT) / (ss.length - 1));
    if (mainT >= this.L) mainT -= this.L;
    return { idx: best, lat, hw: sc.halfWidth, s, mainT };
  }

  /**
   * Keep a body (circle of radius r) inside the union of corridors.
   * Updates body.trackIdx / body.trackT and returns the push applied, if any.
   */
  constrain(body, r) {
    const pm = this.projectMain(body.x, body.z, body.trackIdx);
    if (Math.hypot(pm.s.x - body.x, pm.s.z - body.z) > 40) {
      // lost track of where we are (teleport etc.) - global search
      Object.assign(pm, this.projectMain(body.x, body.z, -1));
    }
    const mainEx = Math.abs(pm.lat) - (pm.hw + MARGIN - r);
    body.offRoadLat = Math.abs(pm.lat) - pm.hw;
    if (mainEx <= 0) {
      body.trackIdx = pm.idx;
      body.trackT = pm.t;
      body.inShortcut = null;
      body.lat = pm.lat;
      return null;
    }
    let bestEx = mainEx;
    let bestN = { x: pm.s.rx * Math.sign(pm.lat), z: pm.s.rz * Math.sign(pm.lat) };
    for (const sc of this.shortcuts) {
      const ps = this.projectShortcut(sc, body.x, body.z);
      if (!ps) continue;
      const ex = Math.abs(ps.lat) - (ps.hw + 1.2 - r);
      if (ex <= 0) {
        body.trackT = ps.mainT;
        body.trackIdx = this.idxFromT(ps.mainT);
        body.inShortcut = sc;
        body.offRoadLat = Math.abs(ps.lat) - ps.hw;
        body.lat = 0;
        return null;
      }
      if (ex < bestEx) {
        bestEx = ex;
        bestN = { x: ps.s.rx * Math.sign(ps.lat), z: ps.s.rz * Math.sign(ps.lat) };
      }
    }
    body.trackIdx = pm.idx;
    body.trackT = pm.t;
    body.lat = pm.lat;
    // Push back inside along the outward normal of the closest corridor.
    body.x -= bestN.x * bestEx;
    body.z -= bestN.z * bestEx;
    return { nx: bestN.x, nz: bestN.z, depth: bestEx };
  }

  /** Surface type at a point. */
  surfaceAt(x, z, body) {
    for (const zn of this.zones) {
      if ((x - zn.x) ** 2 + (z - zn.z) ** 2 < zn.r * zn.r) return zn.surface;
    }
    if (body && body.inShortcut) {
      if (body.offRoadLat > 0) return 'off';
      return body.inShortcut.surface;
    }
    if (body && body.offRoadLat !== undefined) return body.offRoadLat > 0 ? 'off' : 'road';
    const pm = this.projectMain(x, z, -1);
    return Math.abs(pm.lat) > pm.hw ? 'off' : 'road';
  }

  /** Ground height (only the ramp is raised). */
  heightAt(x, z) {
    const r = this.ramp;
    const dx = x - r.x;
    const dz = z - r.z;
    const u = dx * r.fx + dz * r.fz + r.len / 2;
    const v = dx * r.rx + dz * r.rz;
    if (u < 0 || u > r.len || Math.abs(v) > r.hw) return 0;
    return (u / r.len) * r.h;
  }

  /** Is a circle clear of every drivable corridor (used to place props)? */
  isClear(x, z, rad, extra = 1.5) {
    for (let i = 0; i < this.N; i += 2) {
      const s = this.samples[i];
      const lim = s.hw + MARGIN + rad + extra;
      if ((s.x - x) ** 2 + (s.z - z) ** 2 < lim * lim) return false;
    }
    for (const sc of this.shortcuts) {
      for (const s of sc.samples) {
        const lim = s.hw + 1.2 + rad + extra;
        if ((s.x - x) ** 2 + (s.z - z) ** 2 < lim * lim) return false;
      }
    }
    return true;
  }

  /** Is a point inside the drivable area (used to gap the barriers)? */
  insideDrivable(x, z, except) {
    if (except !== 'main') {
      const pm = this.projectMain(x, z, -1);
      if (Math.abs(pm.lat) < pm.hw + MARGIN - 0.3) return true;
    }
    for (const sc of this.shortcuts) {
      if (sc === except) continue;
      const ps = this.projectShortcut(sc, x, z);
      if (ps && Math.abs(ps.lat) < ps.hw + 1.2 - 0.3) return true;
    }
    return false;
  }

  /** Point on main track at arc position t with lateral offset. */
  pointAt(t, lat = 0) {
    const tt = ((t % this.L) + this.L) % this.L;
    const i = Math.floor(tt / this.ds);
    const a = this.samples[i % this.N];
    const b = this.samples[(i + 1) % this.N];
    const f = (tt - a.s) / this.ds;
    const x = lerp(a.x, b.x, f) + a.rx * lat;
    const z = lerp(a.z, b.z, f) + a.rz * lat;
    return { x, z, heading: a.heading, s: a };
  }

  // ------------------------------------------------------------------
  // Geometry
  // ------------------------------------------------------------------
  build(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this._buildRoad();
    this._buildKerbs();
    this._buildStartLine();
    this._buildShortcutSurfaces();
    this._buildBarriers();
    this._buildRamp();
    this._buildArrows();
  }

  _ribbon(samples, closed, inner, outer, y, vScale, filter) {
    const pos = [];
    const uv = [];
    const idx = [];
    const n = samples.length;
    const count = closed ? n + 1 : n;
    for (let k = 0; k < count; k++) {
      const s = samples[k % n];
      const sArc = closed && k === n ? s.s + this.L : s.s;
      const i0 = inner(s);
      const i1 = outer(s);
      pos.push(s.x + s.rx * i0, y, s.z + s.rz * i0, s.x + s.rx * i1, y, s.z + s.rz * i1);
      uv.push(0, sArc * vScale, 1, sArc * vScale);
      if (k < count - 1 && (!filter || filter(k))) {
        const a = k * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Make sure normals face up regardless of winding.
    const nrm = g.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    return g;
  }

  _buildRoad() {
    const repeatLen = this.L / Math.round(this.L / 10);
    const tex = canvasTexture(THREE, 256, 256, (g, w, h) => {
      g.fillStyle = '#5d6168';
      g.fillRect(0, 0, w, h);
      // asphalt speckle
      for (let i = 0; i < 2600; i++) {
        const c = 80 + Math.random() * 40;
        g.fillStyle = `rgba(${c},${c},${c + 6},0.5)`;
        g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      }
      // edge lines
      g.fillStyle = '#f4f4ef';
      g.fillRect(6, 0, 9, h);
      g.fillRect(w - 15, 0, 9, h);
      // centre dashes
      g.fillStyle = 'rgba(255, 214, 64, 0.85)';
      g.fillRect(w / 2 - 3, 0, 6, h * 0.45);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    const geo = this._ribbon(this.samples, true, (s) => -s.hw, (s) => s.hw, 0.04, 1 / repeatLen);
    // Flip so u=0 is left edge visually (doesn't matter - symmetric texture).
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 });
    const road = new THREE.Mesh(geo, mat);
    road.receiveShadow = true;
    this.group.add(road);

    // Subtle darker shoulder band so the off-road edge reads clearly.
    const sh = new THREE.MeshStandardMaterial({ color: 0x7b5a3a, roughness: 1, transparent: true, opacity: 0.35 });
    for (const side of [-1, 1]) {
      const g = this._ribbon(this.samples, true,
        (s) => side * s.hw, (s) => side * (s.hw + MARGIN), 0.02, 0.1);
      const m = new THREE.Mesh(g, sh);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  _buildKerbs() {
    const tex = canvasTexture(THREE, 64, 128, (g, w, h) => {
      g.fillStyle = '#e8262b';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h / 2);
    });
    tex.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const flag = this.samples.map((s) => Math.abs(s.curvS) > 0.022);
    // dilate the flags a little
    const fl = flag.map((_, i) => {
      for (let k = -4; k <= 4; k++) if (flag[(i + k + this.N) % this.N]) return true;
      return false;
    });
    for (const side of [-1, 1]) {
      const g = this._ribbon(this.samples, true,
        (s) => side * (s.hw - 0.05), (s) => side * (s.hw + 1.1), 0.05, 1 / 2.4,
        (k) => fl[k % this.N] && fl[(k + 1) % this.N]);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  _buildStartLine() {
    const s = this.samples[0];
    const tex = canvasTexture(THREE, 256, 32, (g, w, h) => {
      const n = 16;
      const cw = w / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < 2; j++) {
          g.fillStyle = (i + j) % 2 ? '#111' : '#fff';
          g.fillRect(i * cw, j * (h / 2), cw, h / 2);
        }
      }
    });
    const geo = new THREE.PlaneGeometry(s.hw * 2, 1.8);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
    m.position.set(s.x, 0.06, s.z);
    m.receiveShadow = true;
    // PlaneGeometry width runs along local X, which maps onto the track's right vector.
    m.rotation.set(0, s.heading, 0);
    this.group.add(m);

    // Grid boxes.
    const gridMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    for (let k = 0; k < 6; k++) {
      const g = this.gridSlot(k);
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.22).rotateX(-Math.PI / 2), gridMat);
      bar.position.set(g.x + Math.sin(g.heading) * 1.6, 0.06, g.z + Math.cos(g.heading) * 1.6);
      bar.rotation.y = g.heading;
      this.group.add(bar);
    }

    // Start gantry: two crayons holding a banner.
    const banner = canvasTexture(THREE, 512, 96, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, w, 0);
      grd.addColorStop(0, '#ff2d55');
      grd.addColorStop(0.5, '#ffb800');
      grd.addColorStop(1, '#ff2d55');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1b1b3a';
      g.fillRect(0, 0, w, 8);
      g.fillRect(0, h - 8, w, 8);
      g.font = 'bold 58px Impact, Arial Black, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 8;
      g.strokeStyle = '#1b1b3a';
      g.strokeText('MICRO MAYHEM', w / 2, h / 2 + 3);
      g.fillStyle = '#fff';
      g.fillText('MICRO MAYHEM', w / 2, h / 2 + 3);
    });
    const span = s.hw + MARGIN + 0.8;
    const gantry = new THREE.Group();
    const crayonCols = [0x2a7bff, 0x22b573];
    for (const side of [-1, 1]) {
      const c = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 9, 8),
        new THREE.MeshStandardMaterial({ color: crayonCols[side > 0 ? 0 : 1], roughness: 0.5 }));
      body.position.y = 4.5;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.6, 8),
        new THREE.MeshStandardMaterial({ color: crayonCols[side > 0 ? 0 : 1], roughness: 0.5 }));
      tip.position.y = 9.8;
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 5, 8),
        new THREE.MeshStandardMaterial({ color: 0xf6f1e1, roughness: 0.8 }));
      wrap.position.y = 3.5;
      [body, tip, wrap].forEach((m) => { m.castShadow = true; c.add(m); });
      c.position.x = side * span;
      gantry.add(c);
      this.obstacles.push({
        x: s.x + s.rx * side * span, z: s.z + s.rz * side * span, r: 0.9, kind: 'crayon',
      });
    }
    const ban = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1.5, 2.2, 0.3), [
      new THREE.MeshStandardMaterial({ color: 0x1b1b3a }),
      new THREE.MeshStandardMaterial({ color: 0x1b1b3a }),
      new THREE.MeshStandardMaterial({ color: 0x1b1b3a }),
      new THREE.MeshStandardMaterial({ color: 0x1b1b3a }),
      new THREE.MeshStandardMaterial({ map: banner }),
      new THREE.MeshStandardMaterial({ map: banner }),
    ]);
    ban.position.y = 8.3;
    ban.castShadow = true;
    gantry.add(ban);
    gantry.position.set(s.x, 0, s.z);
    // gantry local +x should map to the track's right vector
    gantry.rotation.y = Math.atan2(-s.rz, s.rx) ;
    this.group.add(gantry);
  }

  /** Grid slot k (0 = pole). Staggered 2-wide grid behind the line. */
  gridSlot(k) {
    const row = Math.floor(k / 2);
    const col = k % 2;
    const t = this.L - 5 - row * 5.2 - col * 2.2;
    const p = this.pointAt(t, col ? 2.6 : -2.6);
    return { x: p.x, z: p.z, heading: p.heading };
  }

  _buildShortcutSurfaces() {
    // Napkin (gingham) strip for the first shortcut.
    const nap = canvasTexture(THREE, 128, 128, (g, w, h) => {
      g.fillStyle = '#fbfbf5';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(40,110,220,0.35)';
      for (let i = 0; i < 4; i++) {
        g.fillRect(i * 32, 0, 16, h);
        g.fillRect(0, i * 32, w, 16);
      }
    });
    nap.wrapS = nap.wrapT = THREE.RepeatWrapping;
    for (const sc of this.shortcuts) {
      if (sc.surface === 'napkin') {
        const geo = this._ribbon(sc.samples, false, (s) => -s.hw - 1.0, (s) => s.hw + 1.0, 0.03, 1 / 6);
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: nap, roughness: 0.95 }));
        m.receiveShadow = true;
        this.group.add(m);
      }
    }
    // Milk puddles.
    const milkMat = new THREE.MeshStandardMaterial({ color: 0xfdfcf6, roughness: 0.12, metalness: 0, envMapIntensity: 1.2 });
    let yo = 0;
    for (const zn of this.zones) {
      if (zn.surface !== 'milk') continue;
      const shape = new THREE.Shape();
      const n = 22;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = zn.r * (0.92 + 0.12 * Math.sin(a * 3 + zn.x) + 0.06 * Math.sin(a * 7 + zn.z));
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      }
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, milkMat);
      m.position.set(zn.x, 0.055 + yo, zn.z);
      yo += 0.002;
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  _buildBarriers() {
    const blockGeo = new THREE.BoxGeometry(0.5, 0.9, 1.35);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.45 });
    const list = [];
    const spacing = 1.5;
    const add = (x, z, h, color) => list.push({ x, z, h, color });
    const colA = new THREE.Color(0xe8262b);
    const colB = new THREE.Color(0xf4f4f4);
    // main track
    let acc = 0;
    let parity = 0;
    for (let i = 0; i < this.N; i++) {
      acc += this.ds;
      if (acc < spacing) continue;
      acc = 0;
      parity++;
      const s = this.samples[i];
      for (const side of [-1, 1]) {
        const d = s.hw + MARGIN + 0.25;
        const x = s.x + s.rx * side * d;
        const z = s.z + s.rz * side * d;
        if (this.insideDrivable(x, z, 'main')) continue;
        // skip blocks that collide with the track elsewhere (self proximity)
        const pm = this.projectMain(x, z, -1);
        if (Math.abs(pm.lat) < pm.hw + MARGIN - 0.2) continue;
        add(x, z, s.heading, parity % 2 ? colA : colB);
      }
    }
    for (const sc of this.shortcuts) {
      const c1 = new THREE.Color(sc.color);
      const c2 = new THREE.Color(0x222222);
      sc.samples.forEach((s, i) => {
        if (i % 2) return;
        for (const side of [-1, 1]) {
          const d = s.hw + 1.2 + 0.25;
          const x = s.x + s.rx * side * d;
          const z = s.z + s.rz * side * d;
          if (this.insideDrivable(x, z, sc)) continue;
          add(x, z, s.heading, (i / 2) % 2 ? c1 : c2);
        }
      });
    }
    const mesh = new THREE.InstancedMesh(blockGeo, mat, list.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((b, i) => {
      q.setFromAxisAngle(up, b.h);
      m4.compose(new THREE.Vector3(b.x, 0.45, b.z), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, b.color);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildRamp() {
    const r = this.ramp;
    // A wooden ruler wedge.
    const tex = canvasTexture(THREE, 128, 512, (g, w, h) => {
      g.fillStyle = '#ffcc33';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#3a2a00';
      for (let i = 0; i < 40; i++) {
        const y = (i / 40) * h;
        const long = i % 5 === 0;
        g.fillRect(0, y, long ? 40 : 20, 3);
        g.fillRect(w - (long ? 40 : 20), y, long ? 40 : 20, 3);
      }
      g.fillStyle = '#e8262b';
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        const y = 80 + i * 100;
        g.moveTo(w / 2, y - 30);
        g.lineTo(w / 2 + 30, y + 10);
        g.lineTo(w / 2 - 30, y + 10);
        g.fill();
      }
    });
    const hw = r.hw;
    const L = r.len;
    const H = r.h;
    // local: x lateral(-hw..hw) , z along (-L/2..L/2), y height
    const v = [
      // top face (sloped)
      -hw, 0, -L / 2, hw, 0, -L / 2, hw, H, L / 2, -hw, H, L / 2,
      // back face (vertical drop)
      -hw, H, L / 2, hw, H, L / 2, hw, 0, L / 2, -hw, 0, L / 2,
      // sides
      -hw, 0, -L / 2, -hw, H, L / 2, -hw, 0, L / 2,
      hw, 0, -L / 2, hw, 0, L / 2, hw, H, L / 2,
    ];
    const uv = [0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0.1, 0, 0.1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 0, 1, 1];
    const idx = [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6, 8, 10, 9, 11, 13, 12];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide }));
    mesh.position.set(r.x, 0.02, r.z);
    mesh.rotation.y = Math.atan2(r.fx, r.fz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    // matchbox supporting the ruler end
    const box = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.4, H * 0.74, 2.2), new THREE.MeshStandardMaterial({ color: 0x2255bb, roughness: 0.7 }));
    box.position.set(0, H * 0.37, L / 2 - 1.1);
    box.castShadow = true;
    mesh.add(box);
  }

  _buildArrows() {
    // Chevron arrows on the shoulder at tight corners to guide the player.
    const tex = canvasTexture(THREE, 128, 128, (g, w, h) => {
      g.fillStyle = '#1b1b3a';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd21f';
      g.beginPath();
      g.moveTo(30, 20);
      g.lineTo(90, 64);
      g.lineTo(30, 108);
      g.lineTo(52, 64);
      g.fill();
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
    const geo = new THREE.BoxGeometry(1.8, 1.4, 0.15);
    let last = -100;
    for (let i = 0; i < this.N; i++) {
      const s = this.samples[i];
      if (Math.abs(s.curvS) < 0.05 || i - last < 7) continue;
      last = i;
      const side = s.curvS > 0 ? 1 : -1; // outside of the corner
      const d = s.hw + MARGIN + 1.1;
      const x = s.x + s.rx * side * d;
      const z = s.z + s.rz * side * d;
      if (this.insideDrivable(x, z, null)) continue;
      const pm = this.projectMain(x, z, -1);
      if (Math.abs(pm.lat) < pm.hw + MARGIN + 0.6) continue;
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, 1.1, z);
      // face the incoming car; arrow points toward the turn direction
      m.rotation.y = s.heading + Math.PI;
      if (side > 0) m.scale.x = -1;
      m.castShadow = true;
      this.group.add(m);
    }
  }
}
