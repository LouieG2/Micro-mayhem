// Arcade car physics + visual state for one vehicle.
import * as THREE from 'three';
import { GRAVITY, CAR_RADIUS } from './config.js';
import { clamp, damp, lerp, sign, wrapAngle } from './utils.js';
import { buildCar } from './carModel.js';

// Surface modifiers: speed = top speed multiplier, grip = lateral grip mult,
// drag = extra rolling drag, bump = suspension jitter amount.
const SURFACES = {
  road: { speed: 1, grip: 1, drag: 0, bump: 0 },
  off: { speed: 0.6, grip: 0.8, drag: 1.4, bump: 0.5 },
  milk: { speed: 0.96, grip: 0.22, drag: 0, bump: 0 },
  napkin: { speed: 0.9, grip: 0.92, drag: 0.2, bump: 0.35 },
  crumbs: { speed: 0.74, grip: 0.85, drag: 0.8, bump: 1 },
};

const DRIFT_LEVELS = [0.75, 1.7, 2.8];
const DRIFT_COLORS = [0x4fc3ff, 0xff9a1a, 0xd34bff];

let shadowTex = null;
function blobShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.6, 'rgba(0,0,0,0.3)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

export class Car {
  constructor(def, scene, opts = {}) {
    this.def = def;
    this.name = opts.name || def.name;
    this.isPlayer = !!opts.isPlayer;
    this.index = opts.index || 0;
    this.mass = def.mass;
    this.radius = CAR_RADIUS;
    const model = buildCar(def);
    this.model = model;
    this.root = model.root;
    this.root.rotation.order = 'YXZ';
    scene.add(this.root);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 3.0).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false }),
    );
    this.shadow.renderOrder = 1;
    scene.add(this.shadow);
    this.ctl = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.reset(0, 0, 0);
  }

  dispose(scene) {
    scene.remove(this.root);
    scene.remove(this.shadow);
  }

  reset(x, z, heading) {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.y = this.py = 0;
    this.vy = 0;
    this.h = this.ph = heading;
    this.vx = 0;
    this.vz = 0;
    this.steer = 0;
    this.speed = 0;
    this.vf = 0;
    this.vl = 0;
    this.grounded = true;
    this.airTime = 0;
    this.drifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftLevel = 0;
    this.boostT = 0;
    this.boostPower = 1;
    this.slowT = 0;
    this.spinT = 0;
    this.spinDir = 1;
    this.shieldT = 0;
    this.springT = 0;
    this.hitCooldown = 0;
    this.item = null;
    this.rouletteT = 0;
    this.pendingItem = null;
    this.surface = 'road';
    this.trackIdx = -1;
    this.trackT = 0;
    this.inShortcut = null;
    this.offRoadLat = 0;
    this.lat = 0;
    // visual
    this.susY = 0;
    this.susV = 0;
    this.pitch = 0;
    this.roll = 0;
    this.wheelRot = 0;
    this.wobble = 0;
    this.lastAccel = 0;
    this.latAccel = 0;
    this.skid = 0;
    this.fx = { dust: 0, smoke: 0 };
    this.frozen = false;
    this.rubber = 1;
    this.stats = this.def;
    this.events = [];
  }

  get forwardX() { return Math.sin(this.h); }
  get forwardZ() { return Math.cos(this.h); }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  /** One fixed physics step. world: { track, dt } */
  step(dt, track) {
    this.px = this.x; this.pz = this.z; this.py = this.y; this.ph = this.h;
    const st = this.stats;
    const ctl = this.ctl;

    // timers
    if (this.boostT > 0) this.boostT -= dt;
    if (this.slowT > 0) this.slowT -= dt;
    if (this.shieldT > 0) this.shieldT -= dt;
    if (this.springT > 0) this.springT -= dt;
    if (this.hitCooldown > 0) this.hitCooldown -= dt;
    if (this.rouletteT > 0) {
      this.rouletteT -= dt;
      if (this.rouletteT <= 0 && this.pendingItem) {
        this.item = this.pendingItem;
        this.pendingItem = null;
        this.emit('itemReady');
      }
    }

    if (this.frozen) {
      this.vx = this.vz = 0;
      this.vf = this.vl = 0;
      this.speed = 0;
      return;
    }

    const surfName = this.surface;
    const surf = SURFACES[surfName] || SURFACES.road;
    // off-road capable cars suffer less
    const off = st.offroad;
    const sSpeed = surfName === 'road' ? 1 : lerp(surf.speed, 1, off * (surfName === 'milk' ? 0.2 : 0.75));
    const sGrip = surfName === 'milk' ? lerp(surf.grip, 0.7, off * off * 0.6) : lerp(surf.grip, 1, off * 0.5);
    const sDrag = surf.drag * (1 - off * 0.8);

    let maxV = st.maxSpeed * sSpeed * this.rubber;
    let accel = st.accel * this.rubber;
    if (this.boostT > 0) {
      maxV *= 1.32 * this.boostPower;
      accel *= 2.2;
    }
    if (this.slowT > 0) {
      maxV *= 0.5;
      accel *= 0.5;
    }

    let fx = Math.sin(this.h);
    let fz = Math.cos(this.h);
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * -fz + this.vz * fx;
    const prevVf = vf;

    const spinning = this.spinT > 0;
    let throttle = ctl.throttle;
    let brake = ctl.brake;
    let steerIn = clamp(ctl.steer, -1, 1);
    let hand = ctl.handbrake;
    if (spinning) {
      this.spinT -= dt;
      throttle = 0; brake = 0; steerIn = 0; hand = false;
      if (this.drifting) this._endDrift(false);
    }
    if (this.boostT > 0) throttle = Math.max(throttle, 1);

    // smooth steering (returns to centre faster)
    const sRate = Math.abs(steerIn) > Math.abs(this.steer) || sign(steerIn) !== sign(this.steer) ? 7 : 11;
    this.steer += (steerIn - this.steer) * damp(sRate, dt);

    if (this.grounded) {
      // ---- drift state machine ----
      if (!this.drifting && hand && Math.abs(steerIn) > 0.25 && vf > 11 && !spinning) {
        this.drifting = true;
        this.driftDir = sign(steerIn);
        this.driftCharge = 0;
        this.driftLevel = 0;
        this.emit('driftStart');
      }
      if (this.drifting) {
        if (!hand) this._endDrift(true);
        else if (vf < 7) this._endDrift(false);
      }

      // ---- yaw ----
      const absV = Math.abs(vf);
      const lowSpeed = clamp(absV / 5, 0, 1);
      const highSpeedDamp = 1 - 0.32 * clamp(absV / st.maxSpeed, 0, 1.2);
      let yawRate;
      if (spinning) {
        yawRate = this.spinDir * 11;
      } else if (this.drifting) {
        const s = this.steer * this.driftDir; // +1 tighter, -1 wider
        yawRate = this.driftDir * st.steer * (0.62 + 0.42 * s);
        this.driftCharge += dt * (0.75 + 0.6 * Math.max(0, s)) * clamp(absV / 18, 0.3, 1);
        const lvl = this.driftCharge > DRIFT_LEVELS[2] ? 3 : this.driftCharge > DRIFT_LEVELS[1] ? 2 : this.driftCharge > DRIFT_LEVELS[0] ? 1 : 0;
        if (lvl > this.driftLevel) {
          this.driftLevel = lvl;
          this.emit('driftLevel', { level: lvl });
        }
        vf -= vf * 0.12 * dt;
      } else {
        yawRate = this.steer * st.steer * lowSpeed * highSpeedDamp * sign(vf);
        if (hand && absV > 4) yawRate *= 1.25; // handbrake turn
      }
      this.h = wrapAngle(this.h + yawRate * dt);

      // ---- longitudinal ----
      if (throttle > 0) {
        if (vf < -0.5) vf += 60 * dt; // braking out of reverse
        else {
          const ratio = clamp(vf / maxV, 0, 1.5);
          const a = accel * Math.max(0, 1 - ratio * ratio) * throttle;
          vf += a * dt;
        }
      }
      if (brake > 0) {
        if (vf > 0.6) vf -= 55 * brake * dt;
        else vf = Math.max(vf - 22 * dt, -st.maxSpeed * 0.42);
      }
      if (hand && !this.drifting) vf -= sign(vf) * Math.min(Math.abs(vf), 20 * dt);
      // drag
      const drag = 0.35 + sDrag + (throttle === 0 && brake === 0 ? 0.9 : 0);
      vf -= vf * drag * dt;
      // above surface top speed: bleed off smoothly (e.g. entering off-road)
      if (vf > maxV) vf -= (vf - maxV) * damp(2.2, dt);
      if (spinning) vf -= vf * 2.2 * dt;

      // ---- rebuild velocity in the new heading frame and apply grip ----
      const ovx = fx * vf + -fz * vl;
      const ovz = fz * vf + fx * vl;
      fx = Math.sin(this.h);
      fz = Math.cos(this.h);
      vf = ovx * fx + ovz * fz;
      vl = ovx * -fz + ovz * fx;
      if (this.drifting) {
        // Hold the slide at a controllable angle so a drift never becomes a spin.
        const sp = Math.hypot(vf, vl);
        const maxSlip = 0.62;
        if (Math.atan2(Math.abs(vl), Math.max(0.1, vf)) > maxSlip) {
          vf = Math.cos(maxSlip) * sp;
          vl = Math.sin(maxSlip) * sp * sign(vl);
        }
      }
      let grip = st.grip * sGrip;
      if (this.drifting) grip = st.driftGrip * sGrip;
      else if (hand) grip *= 0.35;
      if (spinning) grip = 1.2;
      // Lateral grip redirects velocity toward the heading. Part of the
      // redirected speed is kept (arcade feel) - never more than we had.
      const spd = Math.hypot(vf, vl);
      vl -= vl * damp(grip, dt);
      if (Math.abs(vf) > 0.5) {
        const full = Math.sqrt(Math.max(0, spd * spd - vl * vl)) * sign(vf);
        const transfer = this.drifting ? 0.9 : 0.75;
        vf += (full - vf) * transfer;
      }

      this.vx = fx * vf - fz * vl;
      this.vz = fz * vf + fx * vl;
      this.skid = Math.abs(vl);
    } else {
      // airborne: keep momentum, a little air control
      this.airTime += dt;
      this.h = wrapAngle(this.h + this.steer * 1.2 * dt + (spinning ? this.spinDir * 11 * dt : 0));
      this.vx *= 1 - 0.1 * dt;
      this.vz *= 1 - 0.1 * dt;
      this.skid = 0;
    }

    this.lastAccel = (vf - prevVf) / dt;
    this.latAccel = vl;
    this.vf = vf;
    this.vl = vl;

    // integrate position
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // vertical
    const ground = track.heightAt(this.x, this.z);
    this.groundY = ground;
    if (this.grounded) {
      if (ground >= this.y - 0.2) {
        const nvy = (ground - this.y) / dt;
        this.vy = Math.min(nvy, 14);
        this.y = ground;
      } else {
        // ground fell away -> launch with current vertical velocity
        this.grounded = false;
        this.airTime = 0;
      }
    }
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= ground) {
        const impact = -this.vy;
        this.y = ground;
        this.vy = 0;
        this.grounded = true;
        if (this.airTime > 0.15) {
          this.susV -= impact * 0.25;
          this.emit('land', { impact });
        }
      }
    }
    this.speed = Math.hypot(this.vx, this.vz);
  }

  _endDrift(release) {
    if (release && this.driftLevel > 0) {
      const t = [0, 0.55, 0.95, 1.45][this.driftLevel];
      this.boostT = Math.max(this.boostT, t);
      this.boostPower = 1;
      this.emit('driftBoost', { level: this.driftLevel });
    }
    this.drifting = false;
    this.driftCharge = 0;
    this.driftLevel = 0;
  }

  /** Called when the car jumps via the spring item. */
  launch(vy) {
    if (!this.grounded && this.y > 0.5) return;
    this.grounded = false;
    this.airTime = 0;
    this.vy = vy;
    this.springT = 0.6;
  }

  /** Get hit by a weapon. Returns false if blocked by the shield. */
  hit(kind) {
    if (this.shieldT > 0) {
      this.shieldT = 0;
      this.emit('shieldPop');
      return false;
    }
    if (this.hitCooldown > 0) return true;
    this.hitCooldown = 0.8;
    if (this.drifting) this._endDrift(false);
    this.spinDir = Math.random() < 0.5 ? -1 : 1;
    if (kind === 'rocket') {
      this.spinT = 1.1;
      this.vx *= 0.25;
      this.vz *= 0.25;
      this.grounded = false;
      this.airTime = 0;
      this.vy = 9;
    } else if (kind === 'oil') {
      this.spinT = 0.95;
      this.vx *= 0.75;
      this.vz *= 0.75;
    } else if (kind === 'emp') {
      this.slowT = 2.6;
    }
    this.emit('hit', { kind });
    return true;
  }

  /** Visual update with interpolation alpha. */
  updateVisual(alpha, dt, particles, time) {
    const x = lerp(this.px, this.x, alpha);
    const z = lerp(this.pz, this.z, alpha);
    const y = lerp(this.py, this.y, alpha);
    const h = this.ph + wrapAngle(this.h - this.ph) * alpha;
    const root = this.root;
    root.position.set(x, y, z);
    root.rotation.set(0, h, 0);

    // suspension spring
    const bumpAmt = (SURFACES[this.surface]?.bump || 0) * (1 - this.stats.offroad * 0.6) * clamp(this.speed / 20, 0, 1);
    if (this.grounded && bumpAmt > 0) this.susV += (Math.random() - 0.5) * bumpAmt * 30 * dt * 10;
    this.susV += (-this.susY * 220 - this.susV * 14) * dt;
    this.susY += this.susV * dt;
    this.susY = clamp(this.susY, -0.35, 0.35);
    const targetPitch = clamp(-this.lastAccel * 0.0035, -0.08, 0.08) + (this.grounded ? 0 : clamp(this.vy * 0.025, -0.3, 0.3));
    const targetRoll = clamp(this.latAccel * 0.012 + (this.drifting ? this.driftDir * 0.06 : 0), -0.12, 0.12);
    this.pitch += (targetPitch - this.pitch) * damp(8, dt);
    this.roll += (targetRoll - this.roll) * damp(8, dt);
    this.wobble *= Math.exp(-5 * dt);
    const body = this.model.body;
    body.position.y = this.susY + (this.model.rideH ? 0 : 0);
    body.rotation.set(this.pitch + Math.sin(time * 40) * this.wobble * 0.08, Math.sin(time * 30) * this.wobble * 0.1, this.roll);
    // whole-car airborne pitch
    if (!this.grounded) root.rotation.x = -clamp(this.vy * 0.02, -0.35, 0.35);

    // wheels
    this.wheelRot += (this.vf * dt) / 0.32;
    for (const w of this.model.wheels) {
      w.spin.rotation.x = this.wheelRot;
      if (w.front) w.pivot.rotation.y = this.steer * 0.45 + (this.drifting ? -this.driftDir * 0.2 : 0);
      w.pivot.position.y = (w.front ? 1 : 1) * w.r + (this.grounded ? Math.min(0, this.susY) * 0.3 : -0.08);
    }

    // shield / flames / spring
    const sh = this.model.shield;
    sh.visible = this.shieldT > 0;
    if (sh.visible) {
      const s = 1 + Math.sin(time * 6) * 0.04;
      sh.scale.setScalar(s);
      sh.material.opacity = this.shieldT < 2 ? 0.15 + 0.15 * (Math.sin(time * 20) > 0 ? 1 : 0) : 0.28;
    }
    const boosting = this.boostT > 0;
    for (const f of this.model.flames) {
      f.visible = boosting;
      if (boosting) f.scale.set(1, 1, 0.7 + Math.random() * 0.7);
    }
    const sp = this.model.spring;
    sp.visible = this.springT > 0;
    if (sp.visible) {
      sp.scale.y = Math.max(0.1, y * 0.9);
      sp.position.y = -y + 0.02;
    }

    // blob shadow on the ground
    const gy = this.groundY ?? 0;
    this.shadow.position.set(x, gy + 0.07, z);
    this.shadow.rotation.y = h;
    const hs = clamp(1 - (y - gy) * 0.12, 0.45, 1);
    this.shadow.scale.set(hs, 1, hs);
    this.shadow.material.opacity = hs;

    // particles
    if (particles) this._particles(dt, particles, x, y, z, h);
  }

  _particles(dt, P, x, y, z, h) {
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const rx = -fz;
    const rz = fx;
    const rearX = x - fx * 0.9;
    const rearZ = z - fz * 0.9;
    const sp = this.speed;
    if (!this.grounded) return;
    // drift / skid smoke + marks
    const sliding = this.drifting || (this.skid > 3.5 && sp > 6) || this.spinT > 0;
    if (sliding) {
      this.fx.smoke += dt * (this.drifting ? 26 : 18);
      while (this.fx.smoke > 1) {
        this.fx.smoke -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        P.smoke(rearX + rx * side * 0.6, y + 0.25, rearZ + rz * side * 0.6, -this.vx * 0.1, -this.vz * 0.1, 0.8);
      }
      for (const side of [-1, 1]) {
        P.skids.add(rearX + rx * side * 0.62, this.groundY ?? 0, rearZ + rz * side * 0.62, h);
      }
    }
    if (this.drifting && this.driftLevel > 0) {
      const col = DRIFT_COLORS[this.driftLevel - 1];
      for (const side of [-1, 1]) {
        if (Math.random() < 0.7) P.driftSpark(rearX + rx * side * 0.65, y + 0.15, rearZ + rz * side * 0.65, col);
      }
    }
    // surface dust
    if (sp > 6 && (this.surface === 'off' || this.surface === 'crumbs' || this.surface === 'napkin')) {
      this.fx.dust += dt * sp * 0.6;
      while (this.fx.dust > 1) {
        this.fx.dust -= 1;
        P.dust(rearX + (Math.random() - 0.5), y + 0.2, rearZ + (Math.random() - 0.5), this.vx, this.vz,
          this.surface === 'napkin' ? 0xf3efe6 : 0xc9a26b);
      }
    }
    if (sp > 8 && this.surface === 'milk' && Math.random() < dt * 25) {
      P.splash(rearX, y, rearZ);
    }
    // boost flames
    if (this.boostT > 0) {
      for (const side of [-0.3, 0.3]) {
        P.flame(x - fx * 1.4 + rx * side, y + 0.45 + this.model.rideH * 0.6, z - fz * 1.4 + rz * side, -fx * 6, -fz * 6);
      }
    }
    if (this.slowT > 0 && Math.random() < 0.6) P.electric(x, y + 0.4, z);
  }
}
