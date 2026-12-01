// The kitchen table diorama: table, floor and giant breakfast props built
// from primitive / lathe geometry and canvas textures. Props that touch the
// drivable area register colliders with the track.
import * as THREE from 'three';
import { canvasTexture, mulberry32, randRange } from './utils.js';

const TABLE_W = 360;
const TABLE_D = 260;

function lathe(profile, segs = 40) {
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), segs);
}

function at(obj, x, y, z) {
  obj.position.set(x, y, z);
  return obj;
}

function shadowAll(obj, cast = true, receive = true) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

export class Kitchen {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.rng = mulberry32(1234);
    this.skipped = [];
    this.animated = [];
    this._materials();
    this._table();
    this._props();
    this._trackHazards();
    this._scatter();
  }

  _materials() {
    this.mat = {
      ceramic: new THREE.MeshStandardMaterial({ color: 0xfbfaf4, roughness: 0.25 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.22, metalness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: 0xcfefff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }),
      milk: new THREE.MeshStandardMaterial({ color: 0xfdfcf6, roughness: 0.15 }),
      juice: new THREE.MeshStandardMaterial({ color: 0xffa21f, roughness: 0.2, transparent: true, opacity: 0.85 }),
      coffee: new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.1 }),
      toast: new THREE.MeshStandardMaterial({ color: 0xd99a4e, roughness: 0.9 }),
      crust: new THREE.MeshStandardMaterial({ color: 0x8f5221, roughness: 0.9 }),
    };
  }

  _table() {
    const wood = canvasTexture(THREE, 1024, 1024, (g, w, h) => {
      const planks = 8;
      const ph = h / planks;
      for (let i = 0; i < planks; i++) {
        const base = [ [196, 140, 88], [205, 150, 96], [186, 132, 80], [210, 158, 102] ][i % 4];
        g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
        g.fillRect(0, i * ph, w, ph);
        // grain lines
        for (let k = 0; k < 26; k++) {
          const y0 = i * ph + Math.random() * ph;
          g.strokeStyle = `rgba(110,64,30,${0.08 + Math.random() * 0.14})`;
          g.lineWidth = 1 + Math.random() * 2.5;
          g.beginPath();
          g.moveTo(0, y0);
          for (let x = 0; x <= w; x += 32) {
            g.lineTo(x, y0 + Math.sin(x * 0.01 + k) * 4 + Math.sin(x * 0.043 + i) * 2);
          }
          g.stroke();
        }
        // knots
        for (let k = 0; k < 2; k++) {
          const kx = Math.random() * w;
          const ky = i * ph + ph * (0.3 + Math.random() * 0.4);
          const grd = g.createRadialGradient(kx, ky, 1, kx, ky, 14);
          grd.addColorStop(0, 'rgba(90,50,20,0.6)');
          grd.addColorStop(1, 'rgba(90,50,20,0)');
          g.fillStyle = grd;
          g.beginPath();
          g.ellipse(kx, ky, 26, 9, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = 'rgba(70,40,15,0.75)';
        g.fillRect(0, i * ph, w, 3);
        // plank end joints
        const jx = Math.random() * w;
        g.fillRect(jx, i * ph, 3, ph);
      }
    }, { repeat: [3, 3], anisotropy: 8 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(TABLE_W, 6, TABLE_D), [
      new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ map: wood, roughness: 0.55 }),
      new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.7 }),
    ]);
    top.position.y = -3;
    top.receiveShadow = true;
    this.group.add(top);
    // legs
    const legMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.7 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(12, 140, 12), legMat);
        leg.position.set(sx * (TABLE_W / 2 - 14), -76, sz * (TABLE_D / 2 - 14));
        this.group.add(leg);
      }
    }
    // tiled floor far below
    const tiles = canvasTexture(THREE, 256, 256, (g, w, h) => {
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          g.fillStyle = (i + j) % 2 ? '#e9e2d0' : '#4f8f8a';
          g.fillRect(i * 64, j * 64, 64, 64);
        }
      }
    }, { repeat: [30, 30] });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -146;
    this.group.add(floor);
  }

  /** Place a prop if its footprint is clear of the track. */
  place(name, obj, x, z, r, opts = {}) {
    if (!opts.force && !this.track.isClear(x, z, r, opts.extra ?? 1.2)) {
      this.skipped.push(name);
      return null;
    }
    obj.position.x = x;
    obj.position.z = z;
    if (opts.rot !== undefined) obj.rotation.y = opts.rot;
    shadowAll(obj, opts.cast !== false, true);
    this.group.add(obj);
    if (opts.collide) this.track.obstacles.push({ x, z, r: opts.collideR || r, kind: name });
    return obj;
  }

  // ---------------------------------------------------------------- props
  plate(r, rimColor = 0x2a7bff) {
    const g = new THREE.Group();
    const prof = [[0, 0], [r * 0.6, 0], [r * 0.66, 0.35], [r * 0.95, 1.2], [r, 1.35], [r * 0.98, 1.45], [r * 0.9, 1.3], [r * 0.64, 0.55], [0, 0.5]];
    g.add(new THREE.Mesh(lathe(prof, 48), this.mat.ceramic));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.88, 0.22, 6, 48), new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.3 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 1.2;
    g.add(rim);
    return g;
  }

  bowl(r, h, color = 0xe94f37) {
    const g = new THREE.Group();
    const prof = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * (Math.PI / 2);
      prof.push([Math.sin(a) * r, h - Math.cos(a) * h]);
    }
    const outer = new THREE.Mesh(lathe([[0, 0], [r * 0.4, 0], ...prof.slice(3)], 40), new THREE.MeshStandardMaterial({ color, roughness: 0.3, side: THREE.DoubleSide }));
    g.add(outer);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 8, 40), this.mat.ceramic);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = h;
    g.add(lip);
    const milk = new THREE.Mesh(new THREE.CircleGeometry(r * 0.93, 32), this.mat.milk);
    milk.rotation.x = -Math.PI / 2;
    milk.position.y = h * 0.75;
    g.add(milk);
    // cereal O's floating in the milk
    const oGeo = new THREE.TorusGeometry(0.75, 0.32, 6, 12);
    const oMat = new THREE.MeshStandardMaterial({ color: 0xe0a640, roughness: 0.8 });
    const count = 46;
    const inst = new THREE.InstancedMesh(oGeo, oMat, count);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2;
      const d = Math.sqrt(this.rng()) * r * 0.82;
      q.setFromEuler(new THREE.Euler(Math.PI / 2 + randRange(this.rng, -0.5, 0.5), 0, randRange(this.rng, -0.5, 0.5)));
      m4.compose(new THREE.Vector3(Math.cos(a) * d, h * 0.78 + this.rng() * 0.4, Math.sin(a) * d), q, new THREE.Vector3(1, 1, 1));
      inst.setMatrixAt(i, m4);
    }
    g.add(inst);
    return g;
  }

  mug(r, h, color) {
    const g = new THREE.Group();
    const prof = [[0, 0], [r, 0], [r, h], [r * 0.85, h], [r * 0.85, 0.6], [0, 0.6]];
    g.add(new THREE.Mesh(lathe(prof, 32), new THREE.MeshStandardMaterial({ color, roughness: 0.3 })));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(h * 0.28, r * 0.16, 8, 20), new THREE.MeshStandardMaterial({ color, roughness: 0.3 }));
    handle.position.set(r + h * 0.15, h * 0.5, 0);
    g.add(handle);
    const cof = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 24), this.mat.coffee);
    cof.rotation.x = -Math.PI / 2;
    cof.position.y = h * 0.82;
    g.add(cof);
    return g;
  }

  glassCup(r, h, fill = 0.6) {
    const g = new THREE.Group();
    const juice = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.82, h * fill, 24), this.mat.juice);
    juice.position.y = (h * fill) / 2 + 0.3;
    g.add(juice);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.88, h, 24, 1, true), this.mat.glass);
    glass.position.y = h / 2;
    g.add(glass);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r * 0.88, 0.4, 24), this.mat.glass);
    base.position.y = 0.2;
    g.add(base);
    return g;
  }

  fork(len) {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, len * 0.6), this.mat.metal);
    handle.position.set(0, 0.3, -len * 0.2);
    g.add(handle);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, len * 0.14), this.mat.metal);
    neck.position.set(0, 0.3, len * 0.16);
    g.add(neck);
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.4, len * 0.26), this.mat.metal);
      t.position.set(-1.05 + i * 0.7, 0.32, len * 0.36);
      g.add(t);
    }
    return g;
  }

  knife(len) {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, len * 0.4), new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.5 }));
    handle.position.set(0, 0.4, -len * 0.3);
    g.add(handle);
    const shape = new THREE.Shape();
    shape.moveTo(-1.0, 0);
    shape.lineTo(1.1, 0);
    shape.lineTo(1.1, len * 0.45);
    shape.quadraticCurveTo(0.2, len * 0.62, -1.0, len * 0.58);
    shape.lineTo(-1.0, 0);
    const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false }), this.mat.metal);
    blade.rotation.x = Math.PI / 2;
    blade.position.set(0, 0.3, -len * 0.1);
    g.add(blade);
    return g;
  }

  spoon(len) {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, len * 0.65), this.mat.metal);
    handle.position.set(0, 0.3, -len * 0.15);
    g.add(handle);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.mat.metal);
    bowl.scale.set(2.2, 0.9, 3.2);
    bowl.position.set(0, 0.95, len * 0.3);
    g.add(bowl);
    return g;
  }

  apple(r, color = 0xd7262b) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshStandardMaterial({ color, roughness: 0.35 }));
    body.scale.y = 0.9;
    body.position.y = r * 0.88;
    g.add(body);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, r * 0.5, 6), new THREE.MeshStandardMaterial({ color: 0x5b3a1e }));
    stem.position.y = r * 1.8;
    stem.rotation.z = 0.25;
    g.add(stem);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(r * 0.28, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3fa535, roughness: 0.6 }));
    leaf.scale.set(1, 0.2, 0.5);
    leaf.position.set(r * 0.25, r * 1.75, 0);
    g.add(leaf);
    return g;
  }

  orange(r) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 3), new THREE.MeshStandardMaterial({ color: 0xff8c1a, roughness: 0.75, flatShading: false }));
    body.position.y = r * 0.95;
    g.add(body);
    const nub = new THREE.Mesh(new THREE.SphereGeometry(r * 0.12, 6, 4), new THREE.MeshStandardMaterial({ color: 0x4f7a26 }));
    nub.position.y = r * 1.93;
    g.add(nub);
    return g;
  }

  banana(len) {
    const g = new THREE.Group();
    const R = len * 0.6;
    const geo = new THREE.TorusGeometry(R, len * 0.09, 10, 24, Math.PI * 0.55);
    const b = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffd93a, roughness: 0.5 }));
    b.rotation.x = -Math.PI / 2;
    b.position.set(-R * 0.9, len * 0.09, 0);
    b.rotation.z = -Math.PI * 0.28;
    g.add(b);
    return g;
  }

  grapes(n, r) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x7a2fa0, roughness: 0.25 });
    const geo = new THREE.SphereGeometry(r, 12, 10);
    for (let i = 0; i < n; i++) {
      const a = this.rng() * Math.PI * 2;
      const d = this.rng() * r * 2.2;
      const m = new THREE.Mesh(geo, mat);
      m.position.set(Math.cos(a) * d, r + this.rng() * r * 1.5 * (1 - d / (r * 2.4)), Math.sin(a) * d * 1.6);
      g.add(m);
    }
    return g;
  }

  napkin(w, d, color = 'rgba(232,38,43,0.4)') {
    const tex = canvasTexture(THREE, 128, 128, (g, cw, ch) => {
      g.fillStyle = '#fbfbf5';
      g.fillRect(0, 0, cw, ch);
      g.fillStyle = color;
      for (let i = 0; i < 4; i++) {
        g.fillRect(i * 32, 0, 16, ch);
        g.fillRect(0, i * 32, cw, 16);
      }
    }, { repeat: [2, 2] });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    m.position.y = 0.13;
    const g = new THREE.Group();
    g.add(m);
    return g;
  }

  cerealBox() {
    const front = canvasTexture(THREE, 256, 384, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#ff3d6e');
      grd.addColorStop(1, '#ffb800');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.font = 'bold 54px Impact, Arial Black, sans-serif';
      g.textAlign = 'center';
      g.lineWidth = 8;
      g.strokeStyle = '#3a1b5c';
      g.strokeText('CRUNCH', w / 2, 80);
      g.fillText('CRUNCH', w / 2, 80);
      g.strokeText("O's", w / 2, 140);
      g.fillText("O's", w / 2, 140);
      // bowl illustration
      g.fillStyle = '#2a7bff';
      g.beginPath();
      g.ellipse(w / 2, 270, 90, 60, 0, 0, Math.PI);
      g.fill();
      g.fillStyle = '#fff';
      g.beginPath();
      g.ellipse(w / 2, 270, 90, 18, 0, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 14; i++) {
        g.strokeStyle = '#d7962f';
        g.lineWidth = 9;
        g.beginPath();
        g.arc(w / 2 - 70 + Math.random() * 140, 262 + Math.random() * 14 - 10 * Math.random(), 10, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = '#3a1b5c';
      g.font = 'bold 22px Arial';
      g.fillText('NOW 20% CRUNCHIER', w / 2, 370);
    });
    const side = new THREE.MeshStandardMaterial({ color: 0xff5a5a, roughness: 0.7 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(22, 32, 8), [
      side, side, new THREE.MeshStandardMaterial({ color: 0xffd23f }), side,
      new THREE.MeshStandardMaterial({ map: front, roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ map: front, roughness: 0.6 }),
    ]);
    box.position.y = 16;
    const g = new THREE.Group();
    g.add(box);
    return g;
  }

  toaster() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 13), new THREE.MeshStandardMaterial({ color: 0xe6e9ee, roughness: 0.2, metalness: 0.85 }));
    body.position.y = 8;
    g.add(body);
    const base = new THREE.Mesh(new THREE.BoxGeometry(25, 1.5, 14), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    base.position.y = 0.75;
    g.add(base);
    for (const sx of [-5, 5]) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 2), new THREE.MeshStandardMaterial({ color: 0x111111 }));
      slot.position.set(sx, 16.05, 0);
      g.add(slot);
      const bread = new THREE.Mesh(new THREE.BoxGeometry(8.4, 9, 1.4), this.mat.toast);
      bread.position.set(sx, 18.5, 0);
      g.add(bread);
      this.animated.push({ type: 'toast', mesh: bread, base: 18.5, phase: sx });
    }
    const lever = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 2.5), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    lever.position.set(12.8, 10, 0);
    g.add(lever);
    return g;
  }

  toastSlice(w) {
    const g = new THREE.Group();
    const s = new THREE.Mesh(new THREE.BoxGeometry(w, 1.2, w * 1.05), [this.mat.crust, this.mat.crust, this.mat.toast, this.mat.crust, this.mat.crust, this.mat.crust]);
    s.position.y = 0.6;
    g.add(s);
    const butter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 0.6, w * 0.25), new THREE.MeshStandardMaterial({ color: 0xfff08a, roughness: 0.4 }));
    butter.position.set(w * 0.1, 1.45, 0);
    butter.rotation.y = 0.4;
    g.add(butter);
    return g;
  }

  egg(r) {
    const g = new THREE.Group();
    const white = new THREE.Mesh(new THREE.CircleGeometry(r, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
    white.rotation.x = -Math.PI / 2;
    white.scale.set(1, 0.8, 1);
    white.position.y = 0.15;
    g.add(white);
    const yolk = new THREE.Mesh(new THREE.SphereGeometry(r * 0.38, 16, 10), new THREE.MeshStandardMaterial({ color: 0xffb000, roughness: 0.2 }));
    yolk.scale.y = 0.55;
    yolk.position.y = 0.4;
    g.add(yolk);
    return g;
  }

  jar(r, h, color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), new THREE.MeshStandardMaterial({ color, roughness: 0.15, transparent: true, opacity: 0.92 }));
    body.position.y = h / 2;
    g.add(body);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, 1.6, 24), new THREE.MeshStandardMaterial({ color: 0xf6f1e1, roughness: 0.7 }));
    lid.position.y = h + 0.8;
    g.add(lid);
    const label = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, h * 0.4, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
    label.position.y = h * 0.45;
    g.add(label);
    return g;
  }

  shaker(color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 8, 16), this.mat.glass);
    body.position.y = 4;
    g.add(body);
    const fill = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.4, 5, 16), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    fill.position.y = 2.7;
    g.add(fill);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(2.25, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.mat.metal);
    cap.position.y = 8;
    g.add(cap);
    return g;
  }

  milkCarton() {
    const g = new THREE.Group();
    const tex = canvasTexture(THREE, 256, 256, (c, w, h) => {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#2a7bff';
      c.fillRect(0, h * 0.55, w, h * 0.45);
      c.fillStyle = '#2a7bff';
      c.font = 'bold 64px Impact, Arial Black, sans-serif';
      c.textAlign = 'center';
      c.fillText('MILK', w / 2, h * 0.42);
      c.fillStyle = '#fff';
      for (let i = 0; i < 5; i++) {
        c.beginPath();
        c.arc(30 + i * 50, h * 0.55, 22, 0, Math.PI);
        c.fill();
      }
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
    // lying on its side: long axis along local +x, spout toward +x
    const plain = new THREE.MeshStandardMaterial({ color: 0xf6f8fc, roughness: 0.7 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(16, 7, 7), [plain, plain, plain, plain, mat, mat]);
    body.position.y = 3.5;
    g.add(body);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 5, 4, 4, 1), new THREE.MeshStandardMaterial({ color: 0xf4f4f4 }));
    roof.rotation.z = -Math.PI / 2;
    roof.rotation.x = Math.PI / 4;
    roof.position.set(10, 3.5, 0);
    g.add(roof);
    return g;
  }

  sugarCube(s = 1.8) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }));
    m.position.y = s / 2;
    m.rotation.y = this.rng() * Math.PI;
    const g = new THREE.Group();
    g.add(m);
    return g;
  }

  // ------------------------------------------------------------ layout
  _props() {
    const P = (n, o, x, z, r, opt) => this.place(n, o, x, z, r, opt);
    // --- infield south ---
    const dinner = this.plate(19, 0xe8262b);
    dinner.add(at(this.toastSlice(11), -4, 0.5, -3));
    dinner.add(at(this.egg(5), 6, 0.55, 5));
    P('dinner plate', dinner, -55, 28, 19);
    P('cereal bowl', this.bowl(11, 7, 0x2a7bff), -5, 33, 11);
    P('apple', this.apple(4.2), 22, 40, 4.4);
    P('orange', this.orange(4.2), 42, 30, 4.4);
    P('banana', this.banana(18), 22, 22, 8, { rot: 0.4 });
    P('red mug', this.mug(4.5, 9.5, 0xe8262b), 62, 36, 6.5, { rot: 2.4 });
    P('toaster', this.toaster(), 72, 10, 14, { rot: Math.PI / 2 });
    // hairpin interior, flanking the napkin dash
    P('mug2', this.mug(4.5, 9.5, 0x22b573), 75, -26, 6.5, { rot: -0.8 });
    P('juice glass', this.glassCup(3.4, 13), 77, -52, 3.6, { extra: 0.6 });
    // --- milk corner ---
    const carton = this.milkCarton();
    P('milk carton', carton, -80, -22, 9, { rot: Math.atan2(13, -15) });
    // --- north-middle / outfield north ---
    P('cereal box', this.cerealBox(), 5, -58, 12, { rot: -0.3 });
    P('salt', this.shaker(0xffffff), -8, -42, 3);
    P('pepper', this.shaker(0x333333), -2, -36, 3);
    P('sugar bowl', this.bowl(6, 5, 0xffd21f), 22, -32, 6.5);
    P('grapes', this.grapes(22, 1.7), -20, -96, 6);
    P('banana2', this.banana(20), 20, -100, 9, { rot: 2.2 });
    P('egg cup', this.jar(3, 5, 0xffd21f), 60, -98, 3.5);
    P('north napkin', this.napkin(28, 24, 'rgba(34,181,115,0.45)'), 100, -96, 18, { rot: 0.3, cast: false });
    // --- outfield south ---
    const plate2 = this.plate(17, 0x22b573);
    plate2.add(at(this.toastSlice(12), 0, 0.5, 0));
    P('south plate', plate2, 40, 100, 17);
    P('fork', this.fork(24), 14, 100, 3, { rot: 0.05 });
    P('knife', this.knife(24), 66, 100, 3, { rot: -0.05 });
    P('spoon', this.spoon(20), 75, 100, 3, { rot: 0.1 });
    P('south napkin', this.napkin(30, 26), -30, 102, 18, { rot: -0.15, cast: false });
    P('showroom', this.plate(14, 0xffd21f), -120, 100, 14);
    P('jam jar', this.jar(5, 9, 0xb3122e), 130, 70, 5.5);
    P('honey jar', this.jar(4.5, 8, 0xf2a900), 140, 40, 5);
    P('mug3', this.mug(5, 10, 0x2a7bff), 135, -20, 7);
    P('east plate', this.plate(16, 0xff7a1a), 140, -75, 16);
    P('orange2', this.orange(4), 120, -105, 4.2);
    P('apple2', this.apple(4, 0x8bd12f), -60, -100, 4.2);
    P('west mug', this.mug(5, 10, 0xffd21f), -145, -30, 7);
    P('west spoon', this.spoon(22), -140, 20, 3, { rot: 0.2 });
    P('west napkin', this.napkin(26, 30, 'rgba(255,210,31,0.5)'), -145, -95, 18, { rot: 0.2, cast: false });
    P('sw orange', this.orange(4.5), -155, 60, 4.8);
    // butter knife lying across the start straight after the ramp (just a bump)
    const r = this.track.ramp;
    const kx = r.x + r.fx * 15;
    const kz = r.z + r.fz * 15;
    const knife = this.knife(30);
    knife.scale.y = 0.35;
    this.place('track knife', knife, kx, kz, 2, { force: true, rot: Math.atan2(r.rx, r.rz) });
    this.track.bumps.push({ x: kx, z: kz, ax: r.fx, az: r.fz, halfLen: 9, width: 1.0 });
    this.showroom = { x: -120, z: 100, y: 0.55 };
    if (this.skipped.length) console.warn('[kitchen] props skipped (overlap track):', this.skipped.join(', '));
  }

  /** Obstacles and rough patches placed on the racing surface itself. */
  _trackHazards() {
    const t = this.track;
    const hazards = [
      { f: 0.3, lat: 2.6, kind: 'sugar' },
      { f: 0.3 + 0.012, lat: -3.0, kind: 'sugar' },
      { f: 0.885, lat: -2.3, kind: 'grape' },
      { f: 0.745, lat: 2.2, kind: 'sugar' },
      { f: 0.935, lat: -2.6, kind: 'blueberry' },
    ];
    for (const h of hazards) {
      const p = t.pointAt(h.f * t.L, h.lat);
      let obj;
      let r;
      if (h.kind === 'sugar') { obj = this.sugarCube(2.0); r = 1.25; }
      else if (h.kind === 'grape') { obj = this.grapes(1, 1.3); r = 1.3; }
      else {
        obj = new THREE.Group();
        const b = new THREE.Mesh(new THREE.SphereGeometry(1.2, 14, 10), new THREE.MeshStandardMaterial({ color: 0x3b4cc0, roughness: 0.3 }));
        b.position.y = 1.1;
        obj.add(b);
        r = 1.2;
      }
      this.place(h.kind, obj, p.x, p.z, r, { force: true, collide: true, collideR: r });
    }
    // crumb patches on the road (bumpy + slow)
    for (const f of [0.355, 0.695]) {
      const p = t.pointAt(f * t.L, 0);
      t.zones.push({ x: p.x, z: p.z, r: 4.6, surface: 'crumbs' });
    }
  }

  /** Instanced crumbs and cereal pieces scattered across the table. */
  _scatter() {
    const t = this.track;
    const crumbGeo = new THREE.DodecahedronGeometry(0.35, 0);
    const crumbMat = new THREE.MeshStandardMaterial({ color: 0xc8863f, roughness: 1 });
    const crumbs = [];
    // dense patches in crumb zones
    for (const zn of t.zones) {
      if (zn.surface !== 'crumbs') continue;
      for (let i = 0; i < 90; i++) {
        const a = this.rng() * Math.PI * 2;
        const d = Math.sqrt(this.rng()) * zn.r;
        crumbs.push([zn.x + Math.cos(a) * d, zn.z + Math.sin(a) * d, 0.6 + this.rng() * 0.9]);
      }
    }
    // napkin dash gets crumbs too
    const nap = t.shortcuts[0];
    for (let i = 0; i < 60; i++) {
      const s = nap.samples[Math.floor(this.rng() * nap.samples.length)];
      const l = (this.rng() - 0.5) * 2 * s.hw;
      crumbs.push([s.x + s.rx * l, s.z + s.rz * l, 0.5 + this.rng() * 0.7]);
    }
    for (let i = 0; i < 500; i++) {
      const x = randRange(this.rng, -170, 170);
      const z = randRange(this.rng, -125, 125);
      crumbs.push([x, z, 0.4 + this.rng() * 1.2]);
    }
    const ci = new THREE.InstancedMesh(crumbGeo, crumbMat, crumbs.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    crumbs.forEach(([x, z, s], i) => {
      e.set(this.rng() * 3, this.rng() * 3, this.rng() * 3);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, 0.15 * s, z), q, new THREE.Vector3(s, s * 0.7, s));
      ci.setMatrixAt(i, m4);
    });
    ci.receiveShadow = true;
    this.group.add(ci);

    // cereal O's lying around (off the drivable area)
    const oGeo = new THREE.TorusGeometry(0.85, 0.38, 6, 14);
    const oMat = new THREE.MeshStandardMaterial({ color: 0xe0a640, roughness: 0.8 });
    const os = [];
    let guard = 0;
    while (os.length < 160 && guard++ < 3000) {
      const x = randRange(this.rng, -170, 170);
      const z = randRange(this.rng, -125, 125);
      if (t.insideDrivable(x, z, null)) continue;
      const pm = t.projectMain(x, z, -1);
      if (Math.abs(pm.lat) < pm.hw + 4.5) continue;
      os.push([x, z]);
    }
    const oi = new THREE.InstancedMesh(oGeo, oMat, os.length);
    os.forEach(([x, z], i) => {
      e.set(Math.PI / 2 + (this.rng() - 0.5) * 0.3, 0, this.rng() * 3);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, 0.38, z), q, new THREE.Vector3(1, 1, 1));
      oi.setMatrixAt(i, m4);
    });
    oi.castShadow = true;
    oi.receiveShadow = true;
    this.group.add(oi);
  }

  update(time) {
    for (const a of this.animated) {
      if (a.type === 'toast') {
        // toast pops up every so often
        const cyc = (time * 0.25 + a.phase * 0.05) % 6;
        const pop = cyc < 0.6 ? Math.sin((cyc / 0.6) * Math.PI) * 6 : 0;
        a.mesh.position.y = a.base + pop;
      }
    }
  }
}
