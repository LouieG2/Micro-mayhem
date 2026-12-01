// High-angle "diorama" follow camera with look-ahead, plus an optional
// rotating chase mode and a showroom orbit for menus.
import * as THREE from 'three';
import { clamp, damp, wrapAngle } from './utils.js';

export const ISO_YAW = -Math.PI / 4; // camera sits to the south-west

export class GameCamera {
  constructor(aspect) {
    this.fov = 38;
    this.cam = new THREE.PerspectiveCamera(this.fov, aspect, 1, 1200);
    this.mode = 'iso'; // 'iso' | 'chase'
    this.target = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.yaw = ISO_YAW;
    this.pitch = THREE.MathUtils.degToRad(47);
    this.dist = 44;
    this.shake = 0;
    this.initialized = false;
  }

  toggleMode() {
    this.mode = this.mode === 'iso' ? 'chase' : 'iso';
    return this.mode;
  }

  snapTo(car) {
    this.initialized = false;
    this.follow(car, 1 / 60, [], true);
  }

  /** Follow a car. `others` are opponents to try to keep in frame. */
  follow(car, dt, others = [], snap = false) {
    const vx = car.vx;
    const vz = car.vz;
    const sp = Math.hypot(vx, vz);
    // anticipate: look ahead along velocity (and a bit along heading)
    const lead = clamp(sp * 0.36, 0, 13);
    const hx = Math.sin(car.h);
    const hz = Math.cos(car.h);
    let lx = sp > 0.5 ? (vx / sp) * 0.65 + hx * 0.35 : hx;
    let lz = sp > 0.5 ? (vz / sp) * 0.65 + hz * 0.35 : hz;
    const tx = car.x + lx * lead;
    const tz = car.z + lz * lead;
    // nudge toward nearby opponents so they stay visible
    let ox = 0;
    let oz = 0;
    let n = 0;
    for (const o of others) {
      const d = Math.hypot(o.x - car.x, o.z - car.z);
      if (d < 18 && d > 1) {
        ox += (o.x - car.x) * 0.12;
        oz += (o.z - car.z) * 0.12;
        n++;
      }
    }
    const goal = new THREE.Vector3(tx + (n ? ox / n : 0), car.y * 0.5, tz + (n ? oz / n : 0));
    if (snap || !this.initialized) {
      this.target.copy(goal);
      this.initialized = true;
      if (this.mode === 'chase') this.yaw = car.h + Math.PI;
    } else {
      this.target.lerp(goal, damp(3.2, dt));
    }
    const goalDist = 42 + clamp(sp, 0, 45) * 0.16;
    this.dist += (goalDist - this.dist) * damp(1.5, dt);

    if (this.mode === 'chase') {
      const want = car.h + Math.PI;
      this.yaw += wrapAngle(want - this.yaw) * damp(1.6, dt);
      this.pitch += (THREE.MathUtils.degToRad(42) - this.pitch) * damp(3, dt);
    } else {
      this.yaw += wrapAngle(ISO_YAW - this.yaw) * damp(3, dt);
      this.pitch += (THREE.MathUtils.degToRad(47) - this.pitch) * damp(3, dt);
    }
    this._apply(dt);
  }

  _apply(dt) {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const c = this.cam;
    c.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + sp * this.dist,
      this.target.z + Math.cos(this.yaw) * cp * this.dist,
    );
    if (this.shake > 0.001) {
      c.position.x += (Math.random() - 0.5) * this.shake;
      c.position.y += (Math.random() - 0.5) * this.shake;
      c.position.z += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 7);
    }
    c.lookAt(this.target);
  }

  /** Slow orbit for the attract mode / menus. */
  orbit(cx, cz, radius, height, angle, lookY = 0) {
    const c = this.cam;
    c.position.set(cx + Math.sin(angle) * radius, height, cz + Math.cos(angle) * radius);
    this.target.set(cx, lookY, cz);
    c.lookAt(this.target);
    this.initialized = false;
  }

  /** Drift between orbit and other states smoothly. */
  showroom(x, z, y, angle) {
    const c = this.cam;
    // frame the car in the upper half of the screen (UI panel sits below)
    c.position.set(x + Math.sin(angle) * 11, y + 5.2, z + Math.cos(angle) * 11);
    this.target.set(x, y - 1.6, z);
    c.lookAt(this.target);
    this.initialized = false;
  }
}
