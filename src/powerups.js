// Item boxes and power-ups: rocket, oil slick, turbo, spring, EMP, shield.
import * as THREE from 'three';
import { ITEMS, ITEM_WEIGHTS } from './config.js';
import { canvasTexture, wrapAngle, clamp } from './utils.js';

function boxTexture() {
  return canvasTexture(THREE, 128, 128, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#ff3d6e');
    grd.addColorStop(0.35, '#ffb800');
    grd.addColorStop(0.65, '#3dd6ff');
    grd.addColorStop(1, '#b14dff');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff';
    g.lineWidth = 10;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.font = 'bold 92px Impact, Arial Black, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 8;
    g.strokeStyle = '#2b1150';
    g.strokeText('?', w / 2, h / 2 + 4);
    g.fillStyle = '#fff';
    g.fillText('?', w / 2, h / 2 + 4);
  });
}

export class Items {
  constructor(scene, track, particles, game) {
    this.scene = scene;
    this.track = track;
    this.P = particles;
    this.game = game;
    this.boxes = [];
    this.rockets = [];
    this.oils = [];
    this.rings = [];
    this.rng = Math.random;

    const tex = boxTexture();
    this.boxGeo = new THREE.BoxGeometry(1.7, 1.7, 1.7);
    this.boxMat = new THREE.MeshStandardMaterial({
      map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35,
      transparent: true, opacity: 0.9, roughness: 0.3,
    });
    for (const idx of track.itemRows) {
      const s = track.samples[idx];
      const n = 4;
      for (let k = 0; k < n; k++) {
        const lat = ((k + 0.5) / n - 0.5) * 2 * (s.hw - 1.3);
        const mesh = new THREE.Mesh(this.boxGeo, this.boxMat);
        mesh.castShadow = true;
        const x = s.x + s.rx * lat;
        const z = s.z + s.rz * lat;
        mesh.position.set(x, 1.3, z);
        scene.add(mesh);
        this.boxes.push({ x, z, mesh, respawn: 0, phase: k * 0.7 + idx });
      }
    }

    // shared rocket parts
    this.rocketGeo = {
      body: new THREE.CylinderGeometry(0.22, 0.22, 1.1, 10).rotateX(Math.PI / 2),
      nose: new THREE.ConeGeometry(0.22, 0.5, 10).rotateX(Math.PI / 2),
      fin: new THREE.BoxGeometry(0.7, 0.05, 0.3),
    };
    this.rocketMat = {
      body: new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.3 }),
      nose: new THREE.MeshStandardMaterial({ color: 0xe8262b, roughness: 0.3 }),
    };
    this.oilGeo = (() => {
      const shape = new THREE.Shape();
      const n = 18;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const r = 1 + 0.18 * Math.sin(a * 3) + 0.08 * Math.sin(a * 5 + 1);
        if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    })();
    this.oilMat = new THREE.MeshStandardMaterial({ color: 0x120c1c, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.92 });
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  }

  reset() {
    for (const b of this.boxes) {
      b.respawn = 0;
      b.mesh.visible = true;
      b.mesh.scale.setScalar(1);
    }
    for (const r of this.rockets) this.scene.remove(r.mesh);
    for (const o of this.oils) this.scene.remove(o.mesh);
    for (const r of this.rings) this.scene.remove(r.mesh);
    this.rockets = [];
    this.oils = [];
    this.rings = [];
  }

  // ------------------------------------------------------------------
  pickItem(car) {
    const race = this.game.race;
    let bucket = 'middle';
    if (race) {
      const pos = race.positionOf(car);
      bucket = pos <= 2 ? 'front' : pos >= 5 ? 'back' : 'middle';
    }
    const w = ITEM_WEIGHTS[bucket];
    let total = 0;
    for (const k of ITEMS) total += w[k];
    let r = Math.random() * total;
    for (const k of ITEMS) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return 'turbo';
  }

  isTargeted(car) {
    return this.rockets.some((r) => r.target === car);
  }

  useItem(car) {
    const item = car.item;
    if (!item) return;
    car.item = null;
    const g = this.game;
    const fx = Math.sin(car.h);
    const fz = Math.cos(car.h);
    switch (item) {
      case 'rocket': {
        const mesh = new THREE.Group();
        mesh.add(new THREE.Mesh(this.rocketGeo.body, this.rocketMat.body));
        const nose = new THREE.Mesh(this.rocketGeo.nose, this.rocketMat.nose);
        nose.position.z = 0.8;
        mesh.add(nose);
        for (let i = 0; i < 2; i++) {
          const fin = new THREE.Mesh(this.rocketGeo.fin, this.rocketMat.nose);
          fin.position.z = -0.45;
          fin.rotation.z = (i * Math.PI) / 2;
          mesh.add(fin);
        }
        mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        const x = car.x + fx * 1.8;
        const z = car.z + fz * 1.8;
        mesh.position.set(x, car.y + 0.9, z);
        this.scene.add(mesh);
        const target = this._findTarget(car);
        this.rockets.push({ x, z, y: car.y + 0.9, h: car.h, speed: Math.max(52, car.speed + 22), owner: car, target, life: 4.5, age: 0, mesh });
        g.sound('rocket', car.x, car.z);
        break;
      }
      case 'oil': {
        const x = car.x - fx * 2.4;
        const z = car.z - fz * 2.4;
        const mesh = new THREE.Mesh(this.oilGeo, this.oilMat);
        mesh.position.set(x, 0.065 + g.track.heightAt(x, z), z);
        mesh.scale.setScalar(0.1);
        mesh.rotation.y = Math.random() * 6;
        mesh.renderOrder = 3;
        this.scene.add(mesh);
        this.oils.push({ x, z, r: 2.0, mesh, life: 24, owner: car, age: 0 });
        g.sound('oil', car.x, car.z);
        break;
      }
      case 'turbo':
        car.boostT = Math.max(car.boostT, 2.3);
        car.boostPower = 1.06;
        g.sound('boost', car.x, car.z);
        break;
      case 'spring':
        car.launch(14);
        car.vx *= 1.08;
        car.vz *= 1.08;
        g.sound('spring', car.x, car.z);
        break;
      case 'emp': {
        const mesh = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({
          color: 0x66e0ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
        }));
        mesh.position.set(car.x, car.y + 0.5, car.z);
        this.scene.add(mesh);
        this.rings.push({ mesh, t: 0, car });
        g.sound('emp', car.x, car.z);
        for (const o of g.cars) {
          if (o === car) continue;
          const d = Math.hypot(o.x - car.x, o.z - car.z);
          if (d < 18) {
            if (o.hit('emp')) this.P.sparks(o.x, o.y + 0.6, o.z, 10, 0x66e0ff, 6);
          }
        }
        break;
      }
      case 'shield':
        car.shieldT = 10;
        g.sound('shieldUp', car.x, car.z);
        break;
      default:
        break;
    }
    car.emit('usedItem', { item });
  }

  _findTarget(car) {
    // Nearest opponent, preferring cars in front of us.
    const fx = Math.sin(car.h);
    const fz = Math.cos(car.h);
    let best = null;
    let bestScore = Infinity;
    for (const o of this.game.cars) {
      if (o === car || o.finished) continue;
      const dx = o.x - car.x;
      const dz = o.z - car.z;
      const d = Math.hypot(dx, dz);
      if (d > 120) continue;
      const front = (dx * fx + dz * fz) / (d || 1);
      const score = d * (front > 0.2 ? 1 : 2.5);
      if (score < bestScore) { bestScore = score; best = o; }
    }
    return best;
  }

  // ------------------------------------------------------------------
  update(dt, cars, time) {
    const g = this.game;
    // boxes
    for (const b of this.boxes) {
      if (b.respawn > 0) {
        b.respawn -= dt;
        if (b.respawn <= 0) {
          b.mesh.visible = true;
          b.mesh.scale.setScalar(0.01);
        }
        continue;
      }
      if (b.mesh.scale.x < 1) b.mesh.scale.setScalar(Math.min(1, b.mesh.scale.x + dt * 3));
      for (const car of cars) {
        if (car.y > 3.5) continue;
        if ((car.x - b.x) ** 2 + (car.z - b.z) ** 2 < 2.1 * 2.1) {
          b.respawn = 2.5;
          b.mesh.visible = false;
          this.P.burst(b.x, 1.3, b.z, 0xffd21f, 14);
          if (!car.item && !car.pendingItem) {
            car.pendingItem = this.pickItem(car);
            car.rouletteT = car.isPlayer ? 1.1 : 0.5;
            car.emit('pickup');
          }
          g.sound('pickup', b.x, b.z);
          break;
        }
      }
    }

    // rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      r.life -= dt;
      if (r.target && !r.target.finished) {
        const want = Math.atan2(r.target.x - r.x, r.target.z - r.z);
        const diff = wrapAngle(want - r.h);
        const turn = (r.age < 0.15 ? 1.5 : 4.2) * dt;
        r.h += clamp(diff, -turn, turn);
      }
      r.x += Math.sin(r.h) * r.speed * dt;
      r.z += Math.cos(r.h) * r.speed * dt;
      const ground = g.track.heightAt(r.x, r.z);
      r.y += ((ground + 0.9) - r.y) * Math.min(1, dt * 6);
      r.mesh.position.set(r.x, r.y, r.z);
      r.mesh.rotation.y = r.h;
      this.P.smoke(r.x - Math.sin(r.h), r.y, r.z - Math.cos(r.h), 0, 0, 0.5, 0xeeeeee);
      this.P.flame(r.x - Math.sin(r.h) * 0.8, r.y, r.z - Math.cos(r.h) * 0.8, -Math.sin(r.h) * 5, -Math.cos(r.h) * 5);
      let boom = r.life <= 0;
      if (!boom) {
        for (const car of cars) {
          if (car === r.owner && r.age < 0.6) continue;
          if (Math.abs(car.y + 0.6 - r.y) > 2.2) continue;
          if ((car.x - r.x) ** 2 + (car.z - r.z) ** 2 < 1.7 * 1.7) {
            const hit = car.hit('rocket');
            if (!hit) this.P.burst(car.x, car.y + 0.8, car.z, 0x66e0ff, 20);
            boom = true;
            break;
          }
        }
      }
      if (!boom) {
        for (const o of g.track.obstacles) {
          if ((o.x - r.x) ** 2 + (o.z - r.z) ** 2 < (o.r + 0.3) ** 2) { boom = true; break; }
        }
      }
      if (boom) {
        this.P.explosion(r.x, r.y - 0.5, r.z);
        g.sound('explosion', r.x, r.z);
        g.shakeAt(r.x, r.z, 0.9);
        this.scene.remove(r.mesh);
        this.rockets.splice(i, 1);
      }
    }

    // oil slicks
    for (let i = this.oils.length - 1; i >= 0; i--) {
      const o = this.oils[i];
      o.age += dt;
      o.life -= dt;
      const s = Math.min(1, o.age * 4) * (o.life < 1 ? Math.max(0.01, o.life) : 1) * o.r;
      o.mesh.scale.setScalar(Math.max(0.01, s));
      if (o.life <= 0) {
        this.scene.remove(o.mesh);
        this.oils.splice(i, 1);
        continue;
      }
      for (const car of cars) {
        if (!car.grounded || car.spinT > 0) continue;
        if (car === o.owner && o.age < 1.2) continue;
        if ((car.x - o.x) ** 2 + (car.z - o.z) ** 2 < (o.r + 0.5) ** 2) {
          const hit = car.hit('oil');
          g.sound(hit ? 'spinOut' : 'shieldPop', car.x, car.z);
          // the slick is consumed after catching someone
          o.life = Math.min(o.life, 0.6);
        }
      }
    }

    // EMP rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = r.t / 0.5;
      r.mesh.scale.setScalar(1 + k * 18);
      r.mesh.position.set(r.car.x, r.car.y + 0.5, r.car.z);
      r.mesh.material.opacity = Math.max(0, 0.9 * (1 - k));
      if (k >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      }
    }
  }

  /** Visual-only animation each render frame. */
  animate(time) {
    for (const b of this.boxes) {
      if (!b.mesh.visible) continue;
      b.mesh.rotation.y = time * 1.6 + b.phase;
      b.mesh.rotation.x = Math.sin(time * 1.1 + b.phase) * 0.35;
      b.mesh.position.y = 1.35 + Math.sin(time * 2.4 + b.phase) * 0.22;
    }
  }
}
