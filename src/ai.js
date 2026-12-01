// AI driver: follows the circuit with a racing line, plans braking for
// corners, avoids hazards/cars, overtakes, uses shortcuts and items, and
// recovers when stuck.
import { clamp, wrapAngle, sign, damp } from './utils.js';

export class AIDriver {
  constructor(car, track, persona, rng) {
    this.car = car;
    this.track = track;
    this.p = persona;
    this.rng = rng;
    this.offset = persona.line;
    this.offsetTarget = persona.line;
    this.noise = 0;
    this.mistakeT = 0;
    this.mistakeKind = null;
    this.stuckT = 0;
    this.reverseT = 0;
    this.noProgressT = 0;
    this.lastProgressT = 0;
    this.bestT = 0;
    this.shortcut = null; // shortcut being followed
    this.shortcutDecided = new Set();
    this.itemHold = 0;
    this.driftT = 0;
    this.phase = rng() * 100;
  }

  /** Signed main-track distance from the car to a shortcut's entry. */
  _scDist(sc) {
    const L = this.track.L;
    let d = sc.entryT - this.car.trackT;
    if (d < -L / 2) d += L;
    if (d > L / 2) d -= L;
    return d;
  }

  _mainTarget(t) {
    const p = this.track.pointAt(t, 0);
    return { x: p.x, z: p.z, hw: p.s.hw, rx: p.s.rx, rz: p.s.rz, line: p.s.line, sample: p.s, onSc: false };
  }

  /** Point on the current path `ahead` units in front of the car. */
  _pathTarget(ahead) {
    const car = this.car;
    const sc = this.shortcut;
    if (!sc) return this._mainTarget(car.trackT + ahead);
    let s0;
    if (this.scOn) {
      const ps = this.track.projectShortcut(sc, car.x, car.z);
      s0 = ps ? ps.s.s : sc.length;
    } else {
      s0 = -Math.max(0, this._scDist(sc));
    }
    const s = s0 + ahead;
    if (s < 0) return this._mainTarget(car.trackT + ahead);
    if (s >= sc.length) return this._mainTarget(sc.exitT + (s - sc.length));
    const ss = sc.samples;
    let i = 0;
    while (i < ss.length - 1 && ss[i].s < s) i++;
    const sm = ss[i];
    return { x: sm.x, z: sm.z, hw: sm.hw, rx: sm.rx, rz: sm.rz, line: 0, sample: sm, onSc: true };
  }

  /** Max curvature over [from, to] units ahead on the main track. */
  _curvAhead(from, to) {
    const tr = this.track;
    let m = 0;
    const base = this.car.trackT;
    for (let d = from; d <= to; d += 2) {
      const s = tr.pointAt(base + d, 0).s;
      // weight by distance: farther corners matter less (we can still brake)
      const c = Math.abs(s.curvS);
      if (c > m) m = c;
    }
    return m;
  }

  update(dt, world) {
    const car = this.car;
    const tr = this.track;
    const p = this.p;
    const ctl = car.ctl;
    const speed = car.speed;

    // ---------- shortcut decisions ----------
    if (!this.shortcut) {
      for (const sc of tr.shortcuts) {
        const d = this._scDist(sc);
        if (d > 4 && d < 26 && !this.shortcutDecided.has(sc)) {
          this.shortcutDecided.add(sc);
          const want = this.rng() < p.shortcut * (car.stats.offroad > 0.8 ? 1.2 : 1);
          if (want) { this.shortcut = sc; this.scOn = false; }
        }
        if (d < -30 || d > 60) this.shortcutDecided.delete(sc);
      }
    } else {
      const sc = this.shortcut;
      const ps = tr.projectShortcut(sc, car.x, car.z);
      if (!this.scOn) {
        if (ps && ps.idx > 1 && Math.abs(ps.lat) < sc.halfWidth + 1.5) { this.scOn = true; this.scCount = (this.scCount || 0) + 1; }
        else if (this._scDist(sc) < -10) this.shortcut = null; // missed the entry
      } else if (!ps || ps.idx >= sc.samples.length - 2 || (!car.inShortcut && Math.abs(ps.lat) > sc.halfWidth + 3)) {
        this.shortcut = null;
        this.scOn = false;
      }
    }
    const nearSc = this.shortcut && (this.scOn || this._scDist(this.shortcut) < 30);

    // ---------- mistakes ----------
    if (this.mistakeT > 0) this.mistakeT -= dt;
    else if (this.rng() < p.mistakes * dt) {
      this.mistakeT = 0.5 + this.rng() * 0.8;
      this.mistakeKind = this.rng() < 0.5 ? 'wobble' : 'late';
    }

    // ---------- lateral planning ----------
    const lookAhead = 5.5 + speed * 0.42;
    let tgt = this._pathTarget(lookAhead);
    let U = Math.max(0.5, tgt.hw - 1.1); // usable half width
    let desired = tgt.onSc ? 0 : clamp(tgt.line * p.corner + p.line * 0.4, -0.7, 0.7);
    desired += Math.sin(world.time * 0.3 + this.phase) * 0.12;

    // avoid hazards (static obstacles + oil slicks): pick a side early and
    // aim just past the hazard so the straight line to the target is clear.
    const fx = Math.sin(car.h);
    const fz = Math.cos(car.h);
    let hazardAhead = Infinity;
    const L = tr.L;
    const avoid = (ox, oz, r) => {
      if ((ox - car.x) ** 2 + (oz - car.z) ** 2 > 1600) return;
      const pm = tr.projectMain(ox, oz, car.trackIdx);
      let dA = pm.t - car.trackT;
      if (dA < -L / 2) dA += L;
      if (dA > L / 2) dA -= L;
      if (dA < -1.5 || dA > 12 + speed * 0.6) return;
      const hw = pm.hw - 1.1;
      const need = r + 2.0;
      const myLat = desired * hw;
      const gap = myLat - pm.lat;
      if (Math.abs(gap) >= need) return;
      let dir = Math.abs(gap) < 0.05 ? (pm.lat > 0 ? -1 : 1) : sign(gap);
      let tLat = pm.lat + dir * need;
      if (Math.abs(tLat) > hw + 1.5) tLat = pm.lat - dir * need;
      desired = clamp(tLat / hw, -1.25, 1.25);
      hazardAhead = Math.min(hazardAhead, dA);
    };
    if (!tgt.onSc && !car.inShortcut) {
      for (const o of tr.obstacles) avoid(o.x, o.z, o.r);
      for (const oil of world.items.oils) avoid(oil.x, oil.z, oil.r);
    }
    const avoiding = hazardAhead < Infinity;
    if (avoiding) {
      tgt = this._pathTarget(clamp(hazardAhead + 3.5, 4, lookAhead));
      U = Math.max(0.5, tgt.hw - 1.1);
    }
    let blocked = false;
    for (const other of world.cars) {
      if (other === car || avoiding) continue;
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < 8 + speed * 0.25) {
        const lat = dx * -fz + dz * fx;
        if (Math.abs(lat) < 2.4) {
          blocked = ahead < 5;
          // overtake: aggressive drivers squeeze past, cautious ones go wide
          const otherLat = desired * U + lat;
          const side = otherLat > 0 ? -1 : 1;
          desired = clamp(desired + side * (0.5 + 0.2 * (1 - p.aggro)), -0.8, 0.8);
        }
      }
    }
    if (this.mistakeT > 0 && this.mistakeKind === 'wobble') desired += Math.sin(world.time * 7) * 0.5;
    if (!avoiding) desired = clamp(desired, -0.82, 0.82);
    this.offset += (desired - this.offset) * damp(avoiding ? 9 : 2.5, dt);

    const lat = this.offset * U;
    const tx = tgt.x + tgt.rx * lat;
    const tz = tgt.z + tgt.rz * lat;

    // ---------- steering ----------
    const want = Math.atan2(tx - car.x, tz - car.z);
    const diff = wrapAngle(want - car.h);
    let steer = clamp(diff * 2.8, -1, 1);

    // ---------- speed planning ----------
    const curv = this._curvAhead(2, 8 + speed * 1.15);
    const latA = (24 + car.stats.grip * 2.0) * p.corner;
    let vTarget = curv > 0.0005 ? Math.sqrt(latA / curv) : 999;
    const topFrac = p.skill * world.aiSpeedMul;
    vTarget = Math.min(vTarget, car.stats.maxSpeed * topFrac * 1.4);
    if (nearSc || car.inShortcut) vTarget = Math.min(vTarget, 27);
    if (this.mistakeT > 0 && this.mistakeKind === 'late') vTarget += 8;
    let throttle = 1;
    let brake = 0;
    if (speed > vTarget + 2.5) { throttle = 0; brake = speed > vTarget + 6 ? 1 : 0.5; }
    else if (speed > vTarget) throttle = 0.3;
    if (Math.abs(diff) > 1.2 && speed > 14) { throttle = 0; brake = 1; }
    if (blocked && p.aggro < 0.5 && speed > 18) throttle = Math.min(throttle, 0.5);
    car.rubber = world.rubberFor(car) * topFrac;

    // ---------- drifting ----------
    let hand = false;
    if (p.drifter && !car.inShortcut && !nearSc) {
      if (this.driftT > 0) {
        this.driftT -= dt;
        hand = this.driftT > 0 && Math.abs(diff) > 0.05 && sign(diff) === car.driftDir;
        if (hand) steer = car.driftDir * clamp(Math.abs(diff) * 3, -0.2, 1);
        if (!hand) this.driftT = 0;
      } else if (curv > 0.045 && speed > 22 && Math.abs(diff) > 0.22 && !car.drifting) {
        this.driftT = 1.6;
        hand = true;
      }
    }

    // ---------- stuck recovery ----------
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      throttle = 0;
      brake = 1;
      steer = -sign(diff);
      hand = false;
    } else if (speed < 2.2 && !car.frozen && car.spinT <= 0 && car.grounded) {
      this.stuckT += dt;
      if (this.stuckT > 0.9) {
        this.reverseT = 0.9;
        this.stuckT = 0;
      }
    } else this.stuckT = Math.max(0, this.stuckT - dt);
    // long-term no progress -> respawn on the track
    let dT = car.trackT - (this.lastT ?? car.trackT);
    if (dT < -tr.L / 2) dT += tr.L;
    if (dT > tr.L / 2) dT -= tr.L;
    this.lastT = car.trackT;
    this.dist = (this.dist || 0) + dT;
    if (this.dist > this.bestT + 2) {
      this.bestT = this.dist;
      this.noProgressT = 0;
    } else if (!car.frozen) {
      this.noProgressT += dt;
      if (this.noProgressT > 6) {
        this.noProgressT = 0;
        world.respawn(car);
        this.lastT = car.trackT;
        this.shortcut = null;
      }
    }

    ctl.throttle = throttle;
    ctl.brake = brake;
    ctl.steer = steer;
    ctl.handbrake = hand;

    // ---------- items ----------
    this._items(dt, world, curv);
  }

  _items(dt, world, curv) {
    const car = this.car;
    if (!car.item) {
      this.itemHold = 0;
      return;
    }
    this.itemHold += dt;
    const eager = this.p.items;
    const minHold = 0.6 + (1 - eager) * 1.5;
    if (this.itemHold < minHold) return;
    const race = world.race;
    const myProg = race ? race.progressOf(car) : 0;
    let use = false;
    switch (car.item) {
      case 'rocket': {
        for (const o of world.cars) {
          if (o === car) continue;
          const d = Math.hypot(o.x - car.x, o.z - car.z);
          const ahead = race ? race.progressOf(o) - myProg : 1;
          if (ahead > 0 && ahead < 70 && d < 60) use = true;
        }
        if (this.itemHold > 12) use = true;
        break;
      }
      case 'oil': {
        for (const o of world.cars) {
          if (o === car) continue;
          const behind = race ? myProg - race.progressOf(o) : 0;
          if (behind > 2 && behind < 22) use = true;
        }
        if (this.itemHold > 10) use = true;
        break;
      }
      case 'turbo':
        use = curv < 0.02 && car.speed > 14 && car.grounded;
        break;
      case 'spring':
        use = this.itemHold > 3 + this.rng() * 4 && car.grounded;
        break;
      case 'emp': {
        let n = 0;
        for (const o of world.cars) if (o !== car && Math.hypot(o.x - car.x, o.z - car.z) < 16) n++;
        use = n >= (this.p.aggro > 0.6 ? 1 : 2) || this.itemHold > 14;
        break;
      }
      case 'shield':
        use = world.items.isTargeted(car) || this.itemHold > 5;
        break;
      default:
        break;
    }
    if (use && this.rng() < 0.5 + eager * 0.5) world.items.useItem(car);
  }
}
