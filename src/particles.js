// Pooled GPU point particles (smoke, dust, sparks, flames) and skid marks.
import * as THREE from 'three';

const VERT = `
attribute float psize;
attribute float palpha;
attribute vec3 pcolor;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = pcolor;
  vAlpha = palpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = psize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
varying vec3 vColor;
varying float vAlpha;
uniform float uSoft;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, uSoft, d) * vAlpha;
  gl_FragColor = vec4(vColor, a);
}`;

class PointPool {
  constructor(scene, size, additive) {
    this.size = size;
    this.pos = new Float32Array(size * 3);
    this.vel = new Float32Array(size * 3);
    this.col = new Float32Array(size * 3);
    this.psize = new Float32Array(size);
    this.alpha = new Float32Array(size);
    this.life = new Float32Array(size);
    this.maxLife = new Float32Array(size);
    this.s0 = new Float32Array(size);
    this.s1 = new Float32Array(size);
    this.a0 = new Float32Array(size);
    this.grav = new Float32Array(size);
    this.drag = new Float32Array(size);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.psize, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('palpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 500 }, uSoft: { value: additive ? 0.0 : 0.15 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 11 : 10;
    scene.add(this.points);
    this.active = 0;
  }

  emit(p) {
    const i = this.next;
    this.next = (this.next + 1) % this.size;
    const i3 = i * 3;
    this.pos[i3] = p.x; this.pos[i3 + 1] = p.y; this.pos[i3 + 2] = p.z;
    this.vel[i3] = p.vx || 0; this.vel[i3 + 1] = p.vy || 0; this.vel[i3 + 2] = p.vz || 0;
    const c = p.color;
    this.col[i3] = c.r; this.col[i3 + 1] = c.g; this.col[i3 + 2] = c.b;
    this.life[i] = this.maxLife[i] = p.life || 1;
    this.s0[i] = p.size || 1;
    this.s1[i] = p.sizeEnd !== undefined ? p.sizeEnd : this.s0[i];
    this.a0[i] = p.alpha !== undefined ? p.alpha : 1;
    this.grav[i] = p.gravity || 0;
    this.drag[i] = p.drag || 0;
  }

  update(dt) {
    let any = 0;
    for (let i = 0; i < this.size; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.psize[i] = 0; }
        continue;
      }
      any++;
      this.life[i] -= dt;
      const i3 = i * 3;
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= dr;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt;
      this.vel[i3 + 2] *= dr;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.05) { this.pos[i3 + 1] = 0.05; this.vel[i3 + 1] *= -0.3; }
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.psize[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      this.alpha[i] = this.a0[i] * (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9);
    }
    this.active = any;
    const a = this.geo.attributes;
    a.position.needsUpdate = true;
    a.psize.needsUpdate = true;
    a.palpha.needsUpdate = true;
    a.pcolor.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
  }
}

const tmpColor = new THREE.Color();

export class Particles {
  constructor(scene) {
    this.normal = new PointPool(scene, 2200, false);
    this.add = new PointPool(scene, 1600, true);
    this.skids = new SkidMarks(scene);
  }

  setScale(viewportHeightPx, fovDeg) {
    const s = viewportHeightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.normal.mat.uniforms.uScale.value = s;
    this.add.mat.uniforms.uScale.value = s;
  }

  update(dt) {
    this.normal.update(dt);
    this.add.update(dt);
  }

  clear() {
    this.normal.clear();
    this.add.clear();
    this.skids.clear();
  }

  _c(hex) {
    return tmpColor.set(hex);
  }

  smoke(x, y, z, vx = 0, vz = 0, amount = 1, color = 0xdddddd) {
    this.normal.emit({
      x: x + (Math.random() - 0.5) * 0.4, y, z: z + (Math.random() - 0.5) * 0.4,
      vx: vx + (Math.random() - 0.5) * 2, vy: 1.5 + Math.random() * 1.5, vz: vz + (Math.random() - 0.5) * 2,
      life: 0.7 + Math.random() * 0.6, size: 0.6 * amount, sizeEnd: 2.6 * amount,
      alpha: 0.55, color: this._c(color), drag: 2.5,
    });
  }

  dust(x, y, z, vx, vz, color = 0xc9a26b) {
    this.normal.emit({
      x, y, z, vx: vx * 0.3 + (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 2, vz: vz * 0.3 + (Math.random() - 0.5) * 3,
      life: 0.6 + Math.random() * 0.4, size: 0.5, sizeEnd: 1.8, alpha: 0.5, color: this._c(color), drag: 3,
    });
  }

  splash(x, y, z, color = 0xffffff) {
    for (let i = 0; i < 3; i++) {
      this.normal.emit({
        x, y: y + 0.2, z, vx: (Math.random() - 0.5) * 6, vy: 3 + Math.random() * 4, vz: (Math.random() - 0.5) * 6,
        life: 0.5, size: 0.35, sizeEnd: 0.2, alpha: 0.95, color: this._c(color), gravity: 22,
      });
    }
  }

  sparks(x, y, z, n = 8, color = 0xffd060, speed = 8) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.add.emit({
        x, y, z, vx: Math.cos(a) * s, vy: 2 + Math.random() * 5, vz: Math.sin(a) * s,
        life: 0.3 + Math.random() * 0.3, size: 0.35, sizeEnd: 0.1, alpha: 1, color: this._c(color), gravity: 20, drag: 1.5,
      });
    }
  }

  driftSpark(x, y, z, color) {
    this.add.emit({
      x, y, z, vx: (Math.random() - 0.5) * 4, vy: 1 + Math.random() * 3, vz: (Math.random() - 0.5) * 4,
      life: 0.25 + Math.random() * 0.15, size: 0.55, sizeEnd: 0.15, alpha: 1, color: this._c(color), gravity: 10,
    });
  }

  flame(x, y, z, vx, vz) {
    this.add.emit({
      x, y, z, vx: vx + (Math.random() - 0.5), vy: 0.5 + Math.random(), vz: vz + (Math.random() - 0.5),
      life: 0.18 + Math.random() * 0.1, size: 0.9, sizeEnd: 0.2, alpha: 1,
      color: this._c(Math.random() < 0.5 ? 0xff8a1a : 0xffe04a), drag: 3,
    });
  }

  explosion(x, y, z) {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 4 + Math.random() * 10;
      this.add.emit({
        x, y: y + 0.5, z, vx: Math.cos(a) * s, vy: 3 + Math.random() * 9, vz: Math.sin(a) * s,
        life: 0.4 + Math.random() * 0.4, size: 1.6, sizeEnd: 0.3, alpha: 1,
        color: this._c(Math.random() < 0.5 ? 0xff6a00 : 0xffd43a), gravity: 12, drag: 2,
      });
    }
    for (let i = 0; i < 14; i++) {
      this.normal.emit({
        x: x + (Math.random() - 0.5) * 2, y: y + 0.5, z: z + (Math.random() - 0.5) * 2,
        vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 4, vz: (Math.random() - 0.5) * 6,
        life: 1 + Math.random() * 0.8, size: 1.5, sizeEnd: 4.5, alpha: 0.6, color: this._c(0x555555), drag: 2.5,
      });
    }
  }

  burst(x, y, z, color, n = 16) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.add.emit({
        x, y, z, vx: Math.cos(a) * 7, vy: 2 + Math.random() * 4, vz: Math.sin(a) * 7,
        life: 0.5, size: 0.6, sizeEnd: 0.1, alpha: 1, color: this._c(color), gravity: 8, drag: 2,
      });
    }
  }

  electric(x, y, z) {
    this.add.emit({
      x: x + (Math.random() - 0.5) * 2, y: y + Math.random() * 1.2, z: z + (Math.random() - 0.5) * 2,
      vx: 0, vy: 0.5, vz: 0, life: 0.15, size: 0.6, sizeEnd: 0.1, alpha: 1,
      color: this._c(Math.random() < 0.5 ? 0x66e0ff : 0xffffff),
    });
  }
}

/** Ring buffer of flat quads laid on the ground behind sliding tyres. */
class SkidMarks {
  constructor(scene) {
    this.max = 900;
    const geo = new THREE.PlaneGeometry(0.34, 0.7);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1a1410, transparent: true, opacity: 0.32, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.idx = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.p = new THREE.Vector3();
    this.s = new THREE.Vector3(1, 1, 1);
    this.up = new THREE.Vector3(0, 1, 0);
  }

  add(x, y, z, heading) {
    this.q.setFromAxisAngle(this.up, heading);
    this.p.set(x, y + 0.075, z);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.idx, this.m);
    this.idx = (this.idx + 1) % this.max;
    this.mesh.count = Math.min(this.mesh.count + 1, this.max);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.mesh.count = 0;
    this.idx = 0;
  }
}
