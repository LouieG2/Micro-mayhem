// DOM menus + HUD (position, lap, timer, item, drift meter, speedo, minimap).
import { ITEM_NAMES, CARS } from './config.js';
import { formatTime, ordinal } from './utils.js';

export const ITEM_ICONS = {
  rocket: `<svg viewBox="0 0 64 64"><g transform="rotate(45 32 32)"><path d="M32 4c8 8 10 20 10 30H22c0-10 2-22 10-30z" fill="#f4f4f4" stroke="#1b1036" stroke-width="3"/><path d="M32 4c4 4 6 9 7 14H25c1-5 3-10 7-14z" fill="#e8262b"/><circle cx="32" cy="26" r="4" fill="#3dd6ff" stroke="#1b1036" stroke-width="2"/><path d="M22 30l-8 12h8zM42 30l8 12h-8z" fill="#e8262b" stroke="#1b1036" stroke-width="3" stroke-linejoin="round"/><path d="M26 44h12l-3 10h-6z" fill="#ffb800"/><path d="M29 46h6l-3 14z" fill="#ff5a00"/></g></svg>`,
  oil: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="48" rx="26" ry="9" fill="#120c1c" stroke="#fff" stroke-width="2"/><ellipse cx="24" cy="46" rx="7" ry="2" fill="#6b5f8a"/><path d="M32 6C24 18 20 25 20 31a12 12 0 0024 0c0-6-4-13-12-25z" fill="#2a1d3d" stroke="#fff" stroke-width="3"/><path d="M26 30a6 6 0 004 6" stroke="#8c7bd6" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`,
  turbo: `<svg viewBox="0 0 64 64"><path d="M32 4c4 10 14 14 14 28a14 14 0 01-28 0c0-6 3-10 6-13 0 6 3 8 5 8-2-9 1-16 3-23z" fill="#ff5a00" stroke="#1b1036" stroke-width="3"/><path d="M32 30c3 5 7 6 7 12a7 7 0 01-14 0c0-4 3-6 4-9 1 3 2 3 3 3z" fill="#ffd21f"/><path d="M6 40h8M4 48h10M8 32h6" stroke="#3dd6ff" stroke-width="4" stroke-linecap="round"/></svg>`,
  spring: `<svg viewBox="0 0 64 64"><rect x="12" y="52" width="40" height="7" rx="3" fill="#e8262b" stroke="#1b1036" stroke-width="2"/><rect x="12" y="5" width="40" height="7" rx="3" fill="#e8262b" stroke="#1b1036" stroke-width="2"/><path d="M18 12l28 7-28 7 28 7-28 7 28 6-28 6" fill="none" stroke="#1b1036" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 12l28 7-28 7 28 7-28 7 28 6-28 6" fill="none" stroke="#d9dde3" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  emp: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" fill="none" stroke="#3dd6ff" stroke-width="4" stroke-dasharray="6 5"/><circle cx="32" cy="32" r="18" fill="#1b4a8a" stroke="#fff" stroke-width="3"/><path d="M36 12L22 36h10l-4 16 14-24H32z" fill="#ffd21f" stroke="#1b1036" stroke-width="3" stroke-linejoin="round"/></svg>`,
  shield: `<svg viewBox="0 0 64 64"><path d="M32 4l24 8v16c0 16-10 26-24 32C18 54 8 44 8 28V12z" fill="#3dd6ff" stroke="#fff" stroke-width="3"/><path d="M32 10l18 6v12c0 12-7 20-18 25z" fill="#1d8fd1"/><path d="M22 30l7 7 13-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

const DRIFT_COL = ['#4fc3ff', '#4fc3ff', '#ff9a1a', '#d34bff'];

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.onAction = () => {};
    this.screens = ['screen-main', 'screen-controls', 'screen-car', 'screen-track', 'screen-pause', 'screen-results'];
    this.current = null;
    this.focusIdx = 0;
    this.cache = {};
    this.msgTimer = null;
    this.subTimer = null;
    this.minimap = $('minimap').getContext('2d');
    this.speedo = $('speedo').getContext('2d');
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      this.onAction(b.dataset.action, b);
    });
    document.addEventListener('mousemove', (e) => {
      const b = e.target.closest && e.target.closest('button[data-action]');
      if (b) this._setFocus(b);
    });
  }

  hideLoading() {
    $('loading').classList.add('hidden');
  }

  show(id) {
    for (const s of this.screens) $(s).classList.toggle('hidden', s !== id);
    this.current = id;
    this.focusIdx = 0;
    const btns = this._buttons();
    const pref = btns.findIndex((b) => b.classList.contains('big'));
    this.focusIdx = pref >= 0 ? pref : 0;
    this._applyFocus();
  }

  hideScreens() {
    for (const s of this.screens) $(s).classList.add('hidden');
    this.current = null;
  }

  _buttons() {
    if (!this.current) return [];
    return [...$(this.current).querySelectorAll('button[data-action]')].filter((b) => !b.classList.contains('arrow') && b.dataset.action !== 'laps');
  }

  _setFocus(btn) {
    const btns = this._buttons();
    const i = btns.indexOf(btn);
    if (i >= 0) {
      this.focusIdx = i;
      this._applyFocus();
    }
  }

  _applyFocus() {
    document.querySelectorAll('button.focus').forEach((b) => b.classList.remove('focus'));
    const btns = this._buttons();
    if (btns[this.focusIdx]) btns[this.focusIdx].classList.add('focus');
  }

  /** Keyboard navigation for menus. Returns true if handled. */
  navKey(code) {
    if (!this.current) return false;
    const btns = this._buttons();
    if (!btns.length) return false;
    const row = $(this.current).querySelector('.menu.row');
    const prevKeys = row ? ['ArrowUp', 'ArrowLeft', 'KeyW'] : ['ArrowUp', 'KeyW'];
    const nextKeys = row ? ['ArrowDown', 'ArrowRight', 'KeyS'] : ['ArrowDown', 'KeyS'];
    if (this.current === 'screen-car') {
      if (code === 'ArrowLeft' || code === 'KeyA') { this.onAction('prevcar'); return true; }
      if (code === 'ArrowRight' || code === 'KeyD') { this.onAction('nextcar'); return true; }
    }
    if (prevKeys.includes(code)) {
      this.focusIdx = (this.focusIdx - 1 + btns.length) % btns.length;
      this._applyFocus();
      return true;
    }
    if (nextKeys.includes(code)) {
      this.focusIdx = (this.focusIdx + 1) % btns.length;
      this._applyFocus();
      return true;
    }
    if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') {
      const b = btns[this.focusIdx];
      if (b) this.onAction(b.dataset.action, b);
      return true;
    }
    return false;
  }

  setSoundLabel(muted) {
    document.querySelectorAll('[data-action="sound"]').forEach((b) => { b.textContent = `SOUND: ${muted ? 'OFF' : 'ON'}`; });
  }

  setLaps(n) {
    document.querySelectorAll('[data-action="laps"]').forEach((b) => b.classList.toggle('on', Number(b.dataset.laps) === n));
  }

  // ------------------------------------------------------------ car select
  showCar(i) {
    const def = CARS[i];
    $('car-name').textContent = def.name;
    $('car-blurb').textContent = def.blurb;
    const names = { speed: 'SPEED', accel: 'ACCEL', handling: 'HANDLING', weight: 'WEIGHT', offroad: 'OFF-ROAD' };
    $('car-stats').innerHTML = Object.entries(def.bars)
      .map(([k, v]) => `<div class="stat"><span class="name">${names[k]}</span><span class="bar"><i style="width:${v * 10}%"></i></span></div>`)
      .join('');
    $('car-dots').innerHTML = CARS.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
  }

  drawTrackPreview(track) {
    const c = $('track-preview');
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#c48c58';
    g.fillRect(0, 0, c.width, c.height);
    const sx = c.width / 250;
    const sz = c.height / 160;
    const s = Math.min(sx, sz);
    const tx = (x) => c.width / 2 + x * s;
    const tz = (z) => c.height / 2 + z * s;
    const path = (pts, close) => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(tx(p.x), tz(p.z)) : g.moveTo(tx(p.x), tz(p.z))));
      if (close) g.closePath();
    };
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const sc of track.shortcuts) {
      path(sc.samples);
      g.strokeStyle = sc.surface === 'milk' ? '#fff' : '#ffe9a8';
      g.lineWidth = 6;
      g.setLineDash([4, 4]);
      g.stroke();
      g.setLineDash([]);
    }
    path(track.samples, true);
    g.strokeStyle = '#1b1036';
    g.lineWidth = 14;
    g.stroke();
    g.strokeStyle = '#6a6e76';
    g.lineWidth = 9;
    g.stroke();
    const s0 = track.samples[0];
    g.fillStyle = '#fff';
    g.fillRect(tx(s0.x) - 2, tz(s0.z) - 7, 4, 14);
  }

  // ------------------------------------------------------------ HUD
  setHUD(visible) {
    $('hud').classList.toggle('hidden', !visible);
  }

  _set(id, val, prop = 'textContent') {
    if (this.cache[id] === val) return;
    this.cache[id] = val;
    $(id)[prop] = val;
  }

  updateHUD(game) {
    const car = game.player;
    const race = game.race;
    if (!car || !race) return;
    const place = car.place || 1;
    const suf = ordinal(place).replace(String(place), '');
    this._set('pos-num', String(place));
    this._set('pos-suf', suf);
    this._set('lap-num', String(Math.min(race.laps, car.lap + 1)));
    this._set('lap-total', String(race.laps));
    this._set('time', formatTime(car.finished ? car.finishTime : race.time));
    const lt = car.lapTimes.map((t, i) => `L${i + 1} ${formatTime(t)}`).join(' &middot; ');
    this._set('laptimes', lt, 'innerHTML');

    // item
    let icon = '';
    let name = 'NO ITEM';
    let cls = '';
    if (car.rouletteT > 0) {
      const keys = Object.keys(ITEM_ICONS);
      icon = keys[Math.floor(performance.now() / 70) % keys.length];
      name = '???';
      cls = 'rolling';
    } else if (car.item) {
      icon = car.item;
      name = ITEM_NAMES[car.item];
      cls = 'ready';
    }
    if (this.cache.icon !== icon) {
      this.cache.icon = icon;
      const el = $('item-icon');
      el.innerHTML = icon ? ITEM_ICONS[icon] : '';
      el.className = '';
      void el.offsetWidth;
      el.className = cls;
    }
    this._set('item-name', name);

    // drift meter
    const charge = car.drifting ? Math.min(1, car.driftCharge / 2.8) : 0;
    const fill = `${(charge * 100).toFixed(1)}%`;
    if (this.cache.drift !== fill) {
      this.cache.drift = fill;
      const el = $('drift-fill');
      el.style.width = fill;
      el.style.background = DRIFT_COL[car.driftLevel] || DRIFT_COL[0];
    }
    $('hud-drift').classList.toggle('boost', car.boostT > 0);
    $('wrongway').classList.toggle('hidden', !car.wrongWay || car.finished);

    // standings
    const st = race.order.map((c) => `<li class="${c === car ? 'me' : ''}"><b>${c.place}</b><i style="background:#${c.def.color.toString(16).padStart(6, '0')}"></i>${c.isPlayer ? 'YOU' : c.name}</li>`).join('');
    this._set('standings', st, 'innerHTML');

    this._speedo(car);
    this._minimap(game);
  }

  _speedo(car) {
    const g = this.speedo;
    const W = 200;
    g.clearRect(0, 0, W, W);
    const cx = 100;
    const cy = 108;
    const R = 80;
    const a0 = Math.PI * 0.75;
    const a1 = Math.PI * 2.25;
    const max = 48;
    const v = Math.min(car.speed, max);
    const av = a0 + (a1 - a0) * (v / max);
    g.beginPath();
    g.arc(cx, cy, R + 8, 0, Math.PI * 2);
    g.fillStyle = 'rgba(27,16,54,0.85)';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#fff';
    g.stroke();
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, cy, R - 6, a0, a1);
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(255,255,255,0.15)';
    g.stroke();
    const grd = g.createLinearGradient(20, 0, 180, 0);
    grd.addColorStop(0, '#3dd6ff');
    grd.addColorStop(0.6, '#ffd21f');
    grd.addColorStop(1, '#ff2d6f');
    g.beginPath();
    g.arc(cx, cy, R - 6, a0, av);
    g.strokeStyle = car.boostT > 0 ? '#ff8a00' : grd;
    g.stroke();
    // ticks
    for (let i = 0; i <= 8; i++) {
      const a = a0 + ((a1 - a0) * i) / 8;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (R - 20), cy + Math.sin(a) * (R - 20));
      g.lineTo(cx + Math.cos(a) * (R - 28), cy + Math.sin(a) * (R - 28));
      g.lineWidth = 3;
      g.strokeStyle = '#fff';
      g.stroke();
    }
    // needle
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(av) * (R - 14), cy + Math.sin(av) * (R - 14));
    g.lineWidth = 5;
    g.strokeStyle = '#ff2d6f';
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 8, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = '30px Bungee, Impact, sans-serif';
    g.fillText(String(Math.round(car.speed * 3.2)), cx, cy + 46);
    g.font = '11px Bungee, Impact, sans-serif';
    g.fillStyle = '#3dd6ff';
    g.fillText('MPH', cx, cy + 62);
  }

  _minimap(game) {
    const g = this.minimap;
    const track = game.track;
    const W = 220;
    g.clearRect(0, 0, W, W);
    const yaw = game.camera.yaw;
    // screen up = camera view direction
    const dx = -Math.sin(yaw);
    const dz = -Math.cos(yaw);
    const rx = -dz;
    const rz = dx;
    const s = 0.78;
    const map = (x, z) => [W / 2 + (x * rx + z * rz) * s, W / 2 - (x * dx + z * dz) * s];
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2);
    g.fillStyle = 'rgba(27,16,54,0.7)';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#fff';
    g.stroke();
    g.lineJoin = 'round';
    for (const sc of track.shortcuts) {
      g.beginPath();
      sc.samples.forEach((p, i) => {
        const [x, y] = map(p.x, p.z);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.setLineDash([3, 3]);
      g.strokeStyle = 'rgba(255,233,168,0.8)';
      g.lineWidth = 4;
      g.stroke();
      g.setLineDash([]);
    }
    g.beginPath();
    for (let i = 0; i <= track.N; i += 3) {
      const p = track.samples[i % track.N];
      const [x, y] = map(p.x, p.z);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.strokeStyle = '#9aa0ab';
    g.lineWidth = 7;
    g.stroke();
    const s0 = track.samples[0];
    const [sx, sy] = map(s0.x, s0.z);
    g.fillStyle = '#fff';
    g.fillRect(sx - 3, sy - 3, 6, 6);
    for (const c of game.cars) {
      if (c === game.player) continue;
      const [x, y] = map(c.x, c.z);
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.fillStyle = `#${c.def.color.toString(16).padStart(6, '0')}`;
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#1b1036';
      g.stroke();
    }
    const p = game.player;
    const [px, py] = map(p.x, p.z);
    g.beginPath();
    g.arc(px, py, 7.5, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.beginPath();
    g.arc(px, py, 5, 0, Math.PI * 2);
    g.fillStyle = `#${p.def.color.toString(16).padStart(6, '0')}`;
    g.fill();
  }

  message(text, cls = '', dur = 1.2) {
    const el = $('center-msg');
    el.textContent = text;
    el.className = '';
    void el.offsetWidth;
    el.className = `anim ${cls}`;
    clearTimeout(this.msgTimer);
    if (dur > 0) this.msgTimer = setTimeout(() => { el.textContent = ''; }, dur * 1000);
  }

  sub(text, dur = 1.6) {
    const el = $('sub-msg');
    el.textContent = text;
    clearTimeout(this.subTimer);
    if (dur > 0) this.subTimer = setTimeout(() => { el.textContent = ''; }, dur * 1000);
  }

  clearMessages() {
    $('center-msg').textContent = '';
    $('sub-msg').textContent = '';
    clearTimeout(this.msgTimer);
    clearTimeout(this.subTimer);
  }

  showResults(rows, player, laps) {
    const place = rows.findIndex((r) => r.car === player) + 1;
    $('result-place').textContent = `${ordinal(place)} PLACE`;
    $('result-title').textContent = place === 1 ? 'CHAMPION!' : place <= 3 ? 'PODIUM FINISH!' : 'RACE RESULTS';
    const head = '<tr><th>POS</th><th>DRIVER</th><th>CAR</th><th>TIME</th><th>BEST LAP</th></tr>';
    const body = rows.map((r, i) => {
      const c = r.car;
      const col = `#${c.def.color.toString(16).padStart(6, '0')}`;
      const time = r.estimated ? `${formatTime(r.time)}*` : formatTime(r.time);
      return `<tr class="${c === player ? 'me' : ''}"><td class="p">${i + 1}</td><td><span class="sw" style="background:${col}"></span>${c.isPlayer ? 'YOU' : c.name}</td><td>${c.def.name}</td><td>${time}</td><td>${formatTime(r.best)}</td></tr>`;
    }).join('');
    const note = rows.some((r) => r.estimated) ? '<tr><td colspan="5" style="font-size:12px;opacity:.7">* still racing &mdash; estimated time</td></tr>' : '';
    $('results-table').innerHTML = head + body + note;
    this.show('screen-results');
    return place;
  }
}
