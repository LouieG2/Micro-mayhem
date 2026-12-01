// MICRO MAYHEM - game bootstrap, state machine and fixed-timestep loop.
import * as THREE from 'three';
import { PHYSICS_STEP, CARS, AI_DRIVERS, DEFAULT_LAPS } from './config.js';
import { clamp, mulberry32 } from './utils.js';
import { Input } from './input.js';
import { AudioFX } from './audio.js';
import { Track } from './track.js';
import { Kitchen } from './kitchen.js';
import { Particles } from './particles.js';
import { Car } from './vehicle.js';
import { AIDriver } from './ai.js';
import { Items } from './powerups.js';
import { Race } from './race.js';
import { GameCamera } from './camera.js';
import { UI } from './ui.js';
import { buildCar } from './carModel.js';

const params = new URLSearchParams(location.search);

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9fd3e8);
    this.scene.fog = new THREE.Fog(0x9fd3e8, 420, 900);
    this.camera = new GameCamera(window.innerWidth / window.innerHeight);

    this._lights();
    this._environment();

    this.input = new Input();
    this.input.setupTouch(document.getElementById('touch'));
    const enableTouch = () => document.body.classList.add('touch');
    if ('ontouchstart' in window || (window.matchMedia && matchMedia('(pointer: coarse)').matches) || params.has('touch')) enableTouch();
    window.addEventListener('touchstart', enableTouch, { passive: true });
    document.getElementById('hud-item').addEventListener('pointerdown', () => this.input.pressed.add('ShiftLeft'));
    this.audio = new AudioFX();
    this.ui = new UI();
    this.track = new Track();
    this.track.build(this.scene);
    this.kitchen = new Kitchen(this.scene, this.track);
    this.particles = new Particles(this.scene);
    this.items = new Items(this.scene, this.track, this.particles, this);

    this.cars = [];
    this.ais = new Map();
    this.player = null;
    this.race = null;
    this.state = 'menu';
    this.time = 0;
    this.acc = 0;
    this.carIndex = Number(params.get('car') || 0) % CARS.length;
    this.laps = Number(params.get('laps') || DEFAULT_LAPS);
    this.timeScale = Number(params.get('ts') || 1);
    this.autopilot = params.has('autoplay');
    this.aiSpeedMul = 1;
    this.rng = mulberry32(Date.now() & 0xffffff);
    this.stateT = 0;

    this.ui.onAction = (a, el) => this.action(a, el);
    this.input.onPress((code) => this.onKey(code));
    const unlock = () => this.audio.init();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.state === 'race' || this.state === 'countdown')) this.pause();
    });
    this.resize();
    this.ui.setSoundLabel(this.audio.muted);
    this.ui.setLaps(this.laps);
    this.ui.drawTrackPreview(this.track);
    this.ui.showCar(this.carIndex);

    this.preview = null;
    this.startDemo();
    this.ui.hideLoading();
    if (this.autopilot) this.startRace();
    else this.ui.show('screen-main');

    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
    window.__game = this;
  }

  _lights() {
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x8a6040, 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    this.sunOffset = new THREE.Vector3(-50, 110, 35);
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.setShadowArea(60);
  }

  setShadowArea(half) {
    if (this.shadowHalf === half) return;
    this.shadowHalf = half;
    const c = this.sun.shadow.camera;
    c.left = -half; c.right = half; c.top = half; c.bottom = -half;
    c.near = 10; c.far = 400;
    c.updateProjectionMatrix();
  }

  _environment() {
    // Small procedural "kitchen" environment for reflections.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.85,0.93,1.0); vec3 mid = vec3(1.0,0.95,0.85); vec3 bot = vec3(0.45,0.3,0.2); vec3 c = h > 0.0 ? mix(mid, top, h) : mix(mid, bot, -h*2.0); gl_FragColor = vec4(c,1.); }',
    }));
    env.add(sky);
    const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 4.6), side: THREE.DoubleSide });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(40, 25), lightMat);
    win.position.set(-30, 25, 20);
    win.lookAt(0, 0, 0);
    env.add(win);
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), lightMat);
    lamp.position.set(0, 45, 0);
    lamp.lookAt(0, 0, 0);
    env.add(lamp);
    this.scene.environment = pmrem.fromScene(env, 0.03).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.cam.aspect = w / h;
    // portrait screens: widen the view so the track is still readable
    this.camera.cam.fov = w < h ? Math.min(62, 38 + (h / w - 1) * 30) : 38;
    this.camera.cam.updateProjectionMatrix();
    this.particles.setScale(h * this.renderer.getPixelRatio(), this.camera.cam.fov);
  }

  // ------------------------------------------------------------ cars/races
  clearCars() {
    for (const c of this.cars) c.dispose(this.scene);
    this.cars = [];
    this.ais.clear();
    this.player = null;
    this.items.reset();
    this.particles.clear();
  }

  spawnField(withPlayer) {
    this.clearCars();
    const others = CARS.map((_, i) => i).filter((i) => !withPlayer || i !== this.carIndex);
    const playerSlot = 3;
    let aiIdx = 0;
    for (let slot = 0; slot < 6; slot++) {
      const g = this.track.gridSlot(slot);
      let car;
      if (withPlayer && slot === playerSlot) {
        car = new Car(CARS[this.carIndex], this.scene, { isPlayer: true, name: 'YOU', index: slot });
        this.player = car;
      } else {
        const def = CARS[others[aiIdx % others.length]];
        const persona = AI_DRIVERS[aiIdx % AI_DRIVERS.length];
        car = new Car(def, this.scene, { name: persona.name, index: slot });
        this.ais.set(car, new AIDriver(car, this.track, persona, mulberry32(Math.floor(this.rng() * 1e9))));
        aiIdx++;
      }
      car.reset(g.x, g.z, g.heading);
      this.track.constrain(car, car.radius);
      this.cars.push(car);
    }
    if (withPlayer && this.autopilot) {
      this.ais.set(this.player, new AIDriver(this.player, this.track, { ...AI_DRIVERS[0], name: 'AUTO', mistakes: 0 }, mulberry32(7)));
    }
  }

  startDemo() {
    this.spawnField(false);
    this.race = new Race(this.track, this.cars, 99);
    this.race.running = true;
    this.demo = true;
  }

  startRace() {
    this.audio.init();
    this.demo = false;
    this.spawnField(true);
    this.race = new Race(this.track, this.cars, this.laps);
    for (const c of this.cars) c.frozen = true;
    this.state = 'countdown';
    this.stateT = 0;
    this.countStep = -1;
    this.resultsShown = false;
    this.ui.hideScreens();
    this.ui.setHUD(true);
    this.ui.clearMessages();
    this.camera.mode = this.camera.mode || 'iso';
    this.camera.snapTo(this.player);
    this.input.flush();
    if (this.preview) this.preview.visible = false;
  }

  respawn(car) {
    const tr = this.track;
    const idx = car.trackIdx >= 0 ? car.trackIdx : tr.nearestIdx(car.x, car.z);
    const t = tr.samples[idx].s - 2;
    let best = 0;
    for (const lat of [0, -2.6, 2.6, -1.3, 1.3]) {
      const p = tr.pointAt(t, lat);
      if (this.cars.every((o) => o === car || Math.hypot(o.x - p.x, o.z - p.z) > 2.6)) { best = lat; break; }
    }
    const p = tr.pointAt(t, best);
    car.x = car.px = p.x;
    car.z = car.pz = p.z;
    car.y = car.py = 0;
    car.vy = 0;
    car.vx = car.vz = 0;
    car.h = car.ph = p.heading;
    car.grounded = true;
    car.spinT = 0;
    car.drifting = false;
    car.driftCharge = 0;
    car.trackIdx = tr.idxFromT(t);
    car.trackT = ((t % tr.L) + tr.L) % tr.L;
    car.inShortcut = null;
    car.prevT = car.trackT;
    this.particles.burst(p.x, 1, p.z, 0xffffff, 18);
    this.respawns = (this.respawns || 0) + 1;
    (this.respawnLog = this.respawnLog || []).push([car.name, Math.round(car.trackT), Math.round(this.race ? this.race.time : 0)]);
  }

  rubberFor(car) {
    if (!this.player || this.demo || !this.race) return 1;
    if (this.player.finished) return 1;
    const diff = this.race.progressOf(this.player) - this.race.progressOf(car);
    return 1 + clamp(diff / 260, -0.07, 0.085);
  }

  // ------------------------------------------------------------ sound/fx
  volumeAt(x, z) {
    const ref = this.player || { x: this.camera.target.x, z: this.camera.target.z };
    const d = Math.hypot(x - ref.x, z - ref.z);
    return clamp(1 - d / 90, 0, 1);
  }

  sound(name, x, z) {
    if (this.demo || this.state === 'menu') return;
    const v = x === undefined ? 1 : this.volumeAt(x, z);
    if (v <= 0.02) return;
    const a = this.audio;
    if (typeof a[name] === 'function') a[name](v);
  }

  shakeAt(x, z, amt) {
    if (!this.player) return;
    const d = Math.hypot(x - this.player.x, z - this.player.z);
    if (d < 25) this.camera.shake = Math.max(this.camera.shake, amt * (1 - d / 25));
  }

  // ------------------------------------------------------------ input/menu
  onKey(code) {
    if (code === 'KeyM') {
      this.audio.init();
      this.audio.setMuted(!this.audio.muted);
      this.ui.setSoundLabel(this.audio.muted);
      return;
    }
    const inRace = this.state === 'race' || this.state === 'countdown' || this.state === 'post';
    if (code === 'Escape' || code === 'KeyP') {
      if (inRace) { this.pause(); return; }
      if (this.state === 'paused') { this.resume(); return; }
      if (this.ui.current && this.ui.current !== 'screen-main' && this.state !== 'results') { this.action('back'); return; }
    }
    if (inRace) {
      if (code === 'KeyC') this.camera.toggleMode();
      if (code === 'KeyR' && this.state === 'race' && this.player && !this.player.finished) this.respawn(this.player);
      return;
    }
    if (this.ui.navKey(code)) this.audio.click();
  }

  action(a, el) {
    this.audio.init();
    this.audio.click();
    switch (a) {
      case 'play':
        this.state = 'carselect';
        this.ui.show('screen-car');
        this.ui.showCar(this.carIndex);
        this.showPreview();
        break;
      case 'controls':
        this.ui.show('screen-controls');
        break;
      case 'sound':
        this.audio.setMuted(!this.audio.muted);
        this.ui.setSoundLabel(this.audio.muted);
        break;
      case 'back':
        if (this.ui.current === 'screen-track') {
          this.state = 'carselect';
          this.ui.show('screen-car');
          this.showPreview();
        } else {
          this.state = 'menu';
          this.ui.show('screen-main');
          if (this.preview) this.preview.visible = false;
        }
        break;
      case 'prevcar':
      case 'nextcar':
        this.carIndex = (this.carIndex + (a === 'nextcar' ? 1 : CARS.length - 1)) % CARS.length;
        this.ui.showCar(this.carIndex);
        this.showPreview();
        break;
      case 'choosecar':
        this.state = 'trackselect';
        this.ui.show('screen-track');
        break;
      case 'carselect':
        if (!this.demo) this.startDemo();
        this.ui.setHUD(false);
        this.state = 'carselect';
        this.ui.show('screen-car');
        this.showPreview();
        break;
      case 'laps':
        this.laps = Number(el.dataset.laps);
        this.ui.setLaps(this.laps);
        break;
      case 'go':
      case 'restart':
        this.startRace();
        break;
      case 'resume':
        this.resume();
        break;
      case 'quit':
        this.toMenu();
        break;
      default:
        break;
    }
  }

  toMenu() {
    this.audio.silenceCar();
    this.ui.setHUD(false);
    this.ui.clearMessages();
    this.startDemo();
    this.state = 'menu';
    this.ui.show('screen-main');
  }

  pause() {
    if (this.state === 'paused') return;
    this.prevState = this.state;
    this.state = 'paused';
    this.audio.silenceCar();
    this.ui.show('screen-pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this.prevState;
    this.ui.hideScreens();
    this.input.flush();
    this.last = performance.now();
  }

  showPreview() {
    const def = CARS[this.carIndex];
    if (this.preview) this.scene.remove(this.preview);
    const m = buildCar(def);
    m.root.scale.setScalar(1.6);
    const s = this.kitchen.showroom;
    m.root.position.set(s.x, s.y, s.z);
    this.preview = m.root;
    this.previewModel = m;
    this.scene.add(m.root);
  }

  // ------------------------------------------------------------ simulation
  fixedStep(dt) {
    this.time += dt;
    const racingState = this.state === 'race' || this.state === 'post' || this.state === 'results' || this.demo;
    const tr = this.track;

    // countdown handling
    if (this.state === 'countdown') {
      this.stateT += dt;
      const step = Math.floor(this.stateT);
      if (step !== this.countStep) {
        this.countStep = step;
        if (step < 3) {
          this.ui.message(String(3 - step), '', 0.95);
          this.audio.countdown(false);
        } else {
          this.ui.message('GO!', 'go', 1.0);
          this.audio.countdown(true);
          for (const c of this.cars) c.frozen = false;
          this.race.running = true;
          this.state = 'race';
        }
      }
    }

    // controls
    for (const car of this.cars) {
      const ai = this.ais.get(car);
      if (car.isPlayer && !(car.finished || this.autopilot)) {
        if (this.state === 'race') {
          car.ctl = this.input.carControls();
          if (this.input.consume('ShiftLeft', 'ShiftRight', 'KeyE')) {
            if (car.item) this.items.useItem(car);
          }
        } else if (this.state === 'countdown') {
          car.ctl = this.input.carControls();
        }
      } else if (ai && (racingState || this.state === 'countdown')) {
        ai.update(dt, this);
      }
    }

    for (const car of this.cars) {
      car.surface = tr.surfaceAt(car.x, car.z, car);
      car.step(dt, tr);
    }

    // collisions
    for (const car of this.cars) this._collideWorld(car);
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) this._collideCars(this.cars[i], this.cars[j]);
    }

    // race logic
    const events = this.race ? this.race.update(dt) : [];
    if (!this.demo) for (const e of events) this._raceEvent(e);
    if (this.state !== 'countdown') this.items.update(dt, this.cars, this.time);
    for (const car of this.cars) this._carEvents(car);

    // post-race: show results when everyone's done or after a timeout
    if (this.state === 'post') {
      this.stateT += dt;
      const all = this.cars.every((c) => c.finished);
      if ((all && this.stateT > 3) || this.stateT > 12) this._showResults();
    }
  }

  _collideWorld(car) {
    const c = this.track.constrain(car, car.radius);
    if (c) {
      const vn = car.vx * c.nx + car.vz * c.nz;
      if (vn > 0) {
        car.vx -= c.nx * vn * 1.35;
        car.vz -= c.nz * vn * 1.35;
        const scrape = 1 - clamp(vn * 0.025, 0.02, 0.35);
        car.vx *= scrape;
        car.vz *= scrape;
        if (vn > 5) {
          car.wobble = Math.min(1, vn * 0.06);
          if (car.drifting && vn > 12) car._endDrift(false);
          this.particles.sparks(car.x + c.nx * 1.0, 0.5, car.z + c.nz * 1.0, Math.min(14, Math.floor(vn * 0.6)));
          if (car.isPlayer) {
            this.sound('crash', car.x, car.z);
            this.audio.crash(vn / 25, 1);
            this.camera.shake = Math.max(this.camera.shake, Math.min(0.6, vn * 0.025));
          } else if (vn > 9) this.sound('bump', car.x, car.z);
        }
      }
    }
    // static obstacles
    for (const o of this.track.obstacles) {
      if (car.y > 2.2) continue;
      const dx = car.x - o.x;
      const dz = car.z - o.z;
      const minD = o.r + car.radius * 0.85;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD) {
        const d = Math.sqrt(d2) || 0.001;
        const nx = dx / d;
        const nz = dz / d;
        car.x = o.x + nx * minD;
        car.z = o.z + nz * minD;
        const vn = car.vx * nx + car.vz * nz;
        if (vn < 0) {
          car.vx -= nx * vn * 1.45;
          car.vz -= nz * vn * 1.45;
          car.vx *= 0.85;
          car.vz *= 0.85;
          const imp = -vn;
          car.wobble = Math.min(1, imp * 0.08);
          car.h += (Math.random() - 0.5) * imp * 0.02;
          if (imp > 4) {
            this.particles.sparks(o.x + nx * o.r, 0.6, o.z + nz * o.r, 8, 0xffffff, 6);
            if (car.isPlayer) {
              this.audio.crash(imp / 20, 1);
              this.camera.shake = Math.max(this.camera.shake, Math.min(0.5, imp * 0.03));
            } else this.sound('bump', car.x, car.z);
          }
        }
      }
    }
    // knife bump on the start straight
    if (car.grounded) {
      for (const b of this.track.bumps) {
        const dx = car.x - b.x;
        const dz = car.z - b.z;
        const along = dx * b.ax + dz * b.az;
        const lat = Math.abs(dx * -b.az + dz * b.ax);
        if (Math.abs(along) < b.width && lat < b.halfLen && car.speed > 3) {
          if (!car.onBump) {
            car.onBump = true;
            car.susV += 3 + car.speed * 0.06;
            if (car.isPlayer) this.audio.bump(0.8);
          }
        } else if (Math.abs(along) > b.width + 0.5) car.onBump = false;
      }
    }
  }

  _collideCars(a, b) {
    if (Math.abs(a.y - b.y) > 1.3) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const r = a.radius + b.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r || d2 < 1e-6) return;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    const overlap = r - d;
    const ima = 1 / a.mass;
    const imb = 1 / b.mass;
    const tot = ima + imb;
    a.x -= nx * overlap * (ima / tot);
    a.z -= nz * overlap * (ima / tot);
    b.x += nx * overlap * (imb / tot);
    b.z += nz * overlap * (imb / tot);
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (rv < 0) {
      const e = 0.45;
      const j = (-(1 + e) * rv) / tot;
      a.vx -= nx * j * ima;
      a.vz -= nz * j * ima;
      b.vx += nx * j * imb;
      b.vz += nz * j * imb;
      const imp = -rv;
      if (imp > 3) {
        a.wobble = Math.min(1, imp * 0.07 * ima);
        b.wobble = Math.min(1, imp * 0.07 * imb);
        // slight yaw kick so bumps feel physical
        a.h -= (Math.random() - 0.5) * imp * 0.012 * ima;
        b.h += (Math.random() - 0.5) * imp * 0.012 * imb;
        if (imp > 6) {
          this.particles.sparks(a.x + nx * a.radius, 0.6, a.z + nz * a.radius, 6, 0xffe080, 5);
          if (a.isPlayer || b.isPlayer) {
            this.audio.crash(imp / 22, 0.9);
            this.camera.shake = Math.max(this.camera.shake, Math.min(0.45, imp * 0.03));
          } else this.sound('bump', a.x, a.z);
        }
      }
    }
  }

  _raceEvent(e) {
    const car = e.car;
    if (!car.isPlayer) return;
    if (e.type === 'lap') {
      if (car.lap === this.race.laps - 1) {
        this.ui.message('FINAL LAP!', 'small', 1.6);
        this.audio.finalLap();
      } else {
        this.ui.message(`LAP ${car.lap + 1}`, 'small', 1.3);
        this.audio.lap();
      }
    } else if (e.type === 'finish') {
      const place = this.race.positionOf(car);
      this.ui.message('FINISH!', 'go', 2.5);
      this.ui.sub(`YOU FINISHED ${place}${['ST', 'ND', 'RD'][place - 1] || 'TH'}!`, 3);
      this.audio.finish(place <= 3);
      this.state = 'post';
      this.stateT = 0;
      // the AI takes the wheel for a victory lap
      this.ais.set(car, new AIDriver(car, this.track, { ...AI_DRIVERS[1], name: 'YOU', mistakes: 0, items: 0 }, mulberry32(3)));
    }
  }

  _carEvents(car) {
    if (!car.events.length) return;
    const P = this.particles;
    for (const e of car.events) {
      switch (e.type) {
        case 'driftLevel':
          if (car.isPlayer) this.audio.driftLevel(e.level);
          break;
        case 'driftBoost':
          this.sound('boost', car.x, car.z);
          if (car.isPlayer) this.ui.sub(['', 'BOOST!', 'SUPER BOOST!', 'ULTRA BOOST!'][e.level], 0.9);
          break;
        case 'land':
          for (let i = 0; i < 6; i++) P.dust(car.x, car.y + 0.2, car.z, car.vx, car.vz);
          if (car.isPlayer && e.impact > 6) this.audio.bump(Math.min(1, e.impact / 12));
          break;
        case 'hit':
          if (e.kind === 'rocket' || e.kind === 'oil') this.sound('spinOut', car.x, car.z);
          if (e.kind === 'emp') this.sound('emp', car.x, car.z);
          if (car.isPlayer) {
            this.camera.shake = Math.max(this.camera.shake, 0.6);
            this.ui.sub(e.kind === 'emp' ? 'ZAPPED!' : e.kind === 'oil' ? 'SLIPPED!' : 'KABOOM!', 1.2);
          }
          break;
        case 'shieldPop':
          this.sound('shieldPop', car.x, car.z);
          P.burst(car.x, car.y + 0.8, car.z, 0x66e0ff, 20);
          if (car.isPlayer) this.ui.sub('BLOCKED!', 1);
          break;
        case 'itemReady':
          if (car.isPlayer) this.audio.itemReady();
          break;
        case 'usedItem':
          if (car.isPlayer && e.item === 'turbo') this.ui.sub('TURBO!', 0.8);
          break;
        default:
          break;
      }
    }
    car.events.length = 0;
  }

  _showResults() {
    if (this.resultsShown) return;
    this.resultsShown = true;
    this.state = 'results';
    this.audio.silenceCar();
    this.ui.setHUD(false);
    this.ui.clearMessages();
    const rows = this.race.results();
    this.lastResults = rows.map((r) => ({ name: r.car.isPlayer ? 'YOU' : r.car.name, time: r.time, estimated: r.estimated }));
    this.ui.showResults(rows, this.player, this.race.laps);
  }

  // ------------------------------------------------------------ frame
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    dt = Math.min(dt, 0.1);
    const paused = this.state === 'paused';
    if (!paused) {
      this.acc += dt * this.timeScale;
      let steps = 0;
      while (this.acc >= PHYSICS_STEP && steps < 40) {
        this.fixedStep(PHYSICS_STEP);
        this.acc -= PHYSICS_STEP;
        steps++;
      }
      if (steps >= 40) this.acc = 0;
    }
    const alpha = paused ? 1 : this.acc / PHYSICS_STEP;
    const vdt = paused ? 0 : dt * this.timeScale;
    const t = this.time;

    for (const c of this.cars) c.updateVisual(alpha, vdt, paused ? null : this.particles, t);
    if (!paused) {
      this.particles.update(vdt);
      this.items.animate(t);
      this.kitchen.update(t);
    }

    // camera per state
    const cam = this.camera;
    const menuOrbit = this.state === 'menu' || (this.state === 'trackselect');
    if (this.debugCam) {
      const d = this.debugCam;
      cam.cam.position.set(d.x, d.y, d.z + 0.01);
      cam.cam.lookAt(d.x, 0, d.z);
    } else if (menuOrbit) {
      const a = performance.now() * 0.00005 - 0.7;
      cam.orbit(-10, 0, 215, 190, a, 0);
      this.setShadowArea(190);
      this.sun.position.set(-10, 0, 0).add(this.sunOffset.clone().multiplyScalar(2));
      this.sun.target.position.set(-10, 0, 0);
    } else if (this.state === 'carselect') {
      const s = this.kitchen.showroom;
      const a = performance.now() * 0.0004;
      if (this.preview) {
        this.preview.visible = true;
        this.preview.rotation.y = a * 1.5;
        for (const w of this.previewModel.wheels) w.spin.rotation.x = a * 6;
      }
      cam.showroom(s.x, s.z, s.y, 0.6 + Math.sin(a * 0.7) * 0.25);
      this.setShadowArea(20);
      this.sun.position.set(s.x, 0, s.z).add(this.sunOffset);
      this.sun.target.position.set(s.x, 0, s.z);
    } else if (this.player) {
      if (this.preview) this.preview.visible = false;
      cam.follow(this.player, vdt || 1 / 60, this.cars.filter((c) => c !== this.player));
      this.setShadowArea(62);
      const tg = cam.target;
      this.sun.position.set(tg.x, 0, tg.z).add(this.sunOffset);
      this.sun.target.position.set(tg.x, 0, tg.z);
    }

    this.renderer.render(this.scene, cam.cam);

    // HUD + audio
    if (this.player && (this.state === 'race' || this.state === 'countdown' || this.state === 'post')) {
      this.ui.updateHUD(this);
      const p = this.player;
      const surfRough = p.surface === 'off' || p.surface === 'crumbs' || p.surface === 'napkin';
      const squeal = p.drifting ? 0.8 + p.driftLevel * 0.1 : p.skid > 3.5 && p.grounded ? Math.min(1, (p.skid - 3.5) / 6) : 0;
      this.audio.updateCar(p.speed / p.stats.maxSpeed, this.state === 'countdown' ? (p.ctl.throttle ? 1 : 0.2) : p.ctl.throttle,
        squeal, surfRough ? p.speed / p.stats.maxSpeed : 0, true);
    } else if (this.state !== 'paused') {
      this.audio.silenceCar();
    }
  }
}

function boot() {
  try {
    new Game();
  } catch (err) {
    console.error(err);
    const l = document.getElementById('loading');
    l.textContent = `Failed to start: ${err.message}`;
  }
}
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();
