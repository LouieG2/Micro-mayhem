// Procedural sound effects using the Web Audio API. No sample files.

export class AudioFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem('mm-muted') === '1';
    } catch (e) { /* storage unavailable */ }
    this.engineOn = false;
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // White noise buffer reused by many effects.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Engine: two detuned oscillators through a low-pass filter.
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 900;
    this.engFilter.Q.value = 3;
    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    const o2g = ctx.createGain();
    o2g.gain.value = 0.35;
    this.osc1.connect(this.engFilter);
    this.osc2.connect(o2g);
    o2g.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.master);
    this.osc1.start();
    this.osc2.start();

    // Tyre squeal: band-passed noise.
    this.sqGain = ctx.createGain();
    this.sqGain.gain.value = 0;
    const sqSrc = ctx.createBufferSource();
    sqSrc.buffer = this.noise;
    sqSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2200;
    bp.Q.value = 9;
    this.sqFilter = bp;
    sqSrc.connect(bp);
    bp.connect(this.sqGain);
    this.sqGain.connect(this.master);
    sqSrc.start();

    // Off-road rumble: low-passed noise.
    this.rbGain = ctx.createGain();
    this.rbGain.gain.value = 0;
    const rbSrc = ctx.createBufferSource();
    rbSrc.buffer = this.noise;
    rbSrc.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    rbSrc.connect(lp);
    lp.connect(this.rbGain);
    this.rbGain.connect(this.master);
    rbSrc.start();
  }

  setMuted(m) {
    this.muted = m;
    try {
      localStorage.setItem('mm-muted', m ? '1' : '0');
    } catch (e) { /* ignore */ }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  get ready() {
    return !!this.ctx && !this.muted;
  }

  /** Continuous player-car sounds, called every frame. */
  updateCar(speedRatio, throttle, squeal, rumble, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const on = active ? 1 : 0;
    const r = Math.min(Math.abs(speedRatio), 1.4);
    // Fake gearbox: pitch climbs then drops back at each shift.
    const gears = 4;
    const g = Math.min(Math.floor(r * gears), gears - 1);
    const within = r * gears - g;
    const f = 55 + g * 18 + within * 95 + throttle * 12;
    this.osc1.frequency.setTargetAtTime(f, t, 0.03);
    this.osc2.frequency.setTargetAtTime(f * 0.502, t, 0.03);
    this.engFilter.frequency.setTargetAtTime(500 + r * 1400 + throttle * 500, t, 0.05);
    this.engGain.gain.setTargetAtTime(on * (0.07 + throttle * 0.05 + r * 0.04), t, 0.05);
    this.sqGain.gain.setTargetAtTime(on * Math.min(squeal, 1) * 0.12, t, 0.04);
    this.sqFilter.frequency.setTargetAtTime(1900 + Math.min(squeal, 1) * 600, t, 0.1);
    this.rbGain.gain.setTargetAtTime(on * Math.min(rumble, 1) * 0.25, t, 0.08);
  }

  silenceCar() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0, t, 0.05);
    this.sqGain.gain.setTargetAtTime(0, t, 0.05);
    this.rbGain.gain.setTargetAtTime(0, t, 0.05);
  }

  // ---------- one-shot helpers ----------
  tone(freq, dur, type = 'square', vol = 0.2, slideTo = null, delay = 0) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noiseBurst(dur, freq, vol = 0.3, type = 'lowpass', q = 1, delay = 0, freqEnd = null) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  countdown(final) {
    this.tone(final ? 880 : 440, final ? 0.6 : 0.25, 'square', 0.18);
  }

  crash(intensity = 1, vol = 1) {
    const v = Math.min(1, intensity) * vol;
    if (v < 0.05) return;
    this.noiseBurst(0.18 + v * 0.15, 500 + v * 600, 0.35 * v, 'lowpass', 1);
    this.tone(90 + Math.random() * 40, 0.12, 'triangle', 0.25 * v, 40);
  }

  bump(vol = 1) {
    this.noiseBurst(0.08, 300, 0.15 * vol, 'lowpass');
  }

  pickup(vol = 1) {
    [660, 880, 1100, 1320].forEach((f, i) => this.tone(f, 0.09, 'square', 0.08 * vol, null, i * 0.05));
  }

  itemReady() {
    this.tone(1320, 0.12, 'triangle', 0.15);
    this.tone(1760, 0.2, 'triangle', 0.12, null, 0.08);
  }

  rocket(vol = 1) {
    this.noiseBurst(0.7, 400, 0.3 * vol, 'bandpass', 2, 0, 3000);
    this.tone(200, 0.5, 'sawtooth', 0.08 * vol, 800);
  }

  explosion(vol = 1) {
    this.noiseBurst(0.9, 900, 0.6 * vol, 'lowpass', 1, 0, 80);
    this.tone(70, 0.5, 'sine', 0.4 * vol, 30);
  }

  boost(vol = 1) {
    this.tone(220, 0.45, 'sawtooth', 0.12 * vol, 880);
    this.noiseBurst(0.5, 800, 0.18 * vol, 'bandpass', 1, 0, 2500);
  }

  driftLevel(level) {
    this.tone(600 + level * 250, 0.12, 'triangle', 0.12);
  }

  spring(vol = 1) {
    this.tone(180, 0.35, 'triangle', 0.25 * vol, 900);
    this.tone(400, 0.25, 'sine', 0.1 * vol, 1200, 0.05);
  }

  emp(vol = 1) {
    this.tone(1200, 0.6, 'sawtooth', 0.12 * vol, 60);
    this.noiseBurst(0.5, 3000, 0.15 * vol, 'highpass', 1);
  }

  shieldUp(vol = 1) {
    this.tone(500, 0.3, 'sine', 0.18 * vol, 1000);
  }

  shieldPop(vol = 1) {
    this.tone(1400, 0.25, 'triangle', 0.2 * vol, 300);
    this.noiseBurst(0.2, 4000, 0.12 * vol, 'highpass');
  }

  oil(vol = 1) {
    this.noiseBurst(0.3, 300, 0.2 * vol, 'lowpass', 4);
  }

  spinOut(vol = 1) {
    this.tone(900, 0.6, 'square', 0.08 * vol, 200);
  }

  splash(vol = 1) {
    this.noiseBurst(0.25, 1200, 0.12 * vol, 'bandpass', 2, 0, 500);
  }

  lap() {
    [784, 1047].forEach((f, i) => this.tone(f, 0.15, 'square', 0.12, null, i * 0.12));
  }

  finalLap() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.14, 'square', 0.12, null, i * 0.1));
  }

  wrongWay() {
    this.tone(220, 0.2, 'square', 0.1);
  }

  finish(good) {
    const notes = good ? [523, 659, 784, 1047, 784, 1047, 1319] : [392, 349, 330, 262];
    notes.forEach((f, i) => this.tone(f, 0.22, 'square', 0.13, null, i * 0.13));
  }

  click() {
    this.tone(900, 0.05, 'square', 0.08);
  }
}
