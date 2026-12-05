// VScript v1.8.0 - WebAudio Ambient Mood Tester engine. Zero audio files: every bed is synthesized in the browser.
//
//   rain     Soft Rain        pink noise through a band filter, a slow swell and sparse soft drops
//   hum      Night Room Hum   a low 50 Hz mains-style hum with two soft harmonics and a dark air layer
//   vinyl    Vinyl Crackle    a faint surface hiss with random clicks and the odd louder pop
//
// All beds are kept quiet and gently modulated so they do not fatigue the ear. `setMuted(true)` ramps the master
// gain to silence; the Recording Studio uses it for Auto-Mute on Play so the bed never reaches OBS / VB-Cable.

export const AMBIENT_MODES = Object.freeze([
  { id: 'off', label: 'Off' },
  { id: 'rain', label: 'Soft Rain' },
  { id: 'hum', label: 'Night Room Hum' },
  { id: 'vinyl', label: 'Vinyl Crackle' },
]);

export const isAmbientSupported = () => typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);

const clamp01 = (n) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));

// Per-bed level trim so every bed sits at a similar loudness at the same slider position.
const TRIM = { rain: 0.9, hum: 0.55, vinyl: 0.7 };
const MASTER_MAX = 0.5; // slider 100% = half of full scale: this is a tester, never a loud bed

function noiseBuffer(ctx, seconds, kind) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (kind === 'pink') {
    // Paul Kellet's economy pink-noise filter
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else if (kind === 'brown') {
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  } else if (kind === 'crackle') {
    // Mostly silence, ~14 small clicks per second and a rare louder pop. The loop is seamless (it starts and ends silent).
    const perSample = 14 / ctx.sampleRate;
    for (let i = 4; i < len - 4; i++) {
      if (Math.random() < perSample) {
        const big = Math.random() < 0.06;
        const amp = (big ? 0.55 : 0.12) * (0.3 + Math.random() * 0.7) * (Math.random() < 0.5 ? -1 : 1);
        d[i] = amp;
        d[i + 1] = -amp * 0.55;
        d[i + 2] = amp * 0.25;
      }
    }
  } else {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return buf;
}

/**
 * Small controller around one AudioContext. Create it from a user gesture (a click on a bed button).
 *   setMode(id)     crossfades to another bed ('off' fades out)
 *   setVolume(0-1)  slider position
 *   setMuted(bool)  hard safety mute (smooth ramp), independent of the slider
 *   dispose()       stops everything and closes the context
 */
export class AmbientEngine {
  constructor() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);
    this.mode = 'off';
    this.volume = 0.5;
    this.muted = false;
    this.bed = null;
    this.timers = new Set();
    this.disposed = false;
    this.buffers = {};
  }

  buffer(kind, seconds) {
    const key = `${kind}:${seconds}`;
    if (!this.buffers[key]) this.buffers[key] = noiseBuffer(this.ctx, seconds, kind);
    return this.buffers[key];
  }

  get level() {
    return this.muted ? 0 : clamp01(this.volume) * MASTER_MAX;
  }

  applyLevel(timeConstant = 0.06) {
    if (this.disposed) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.level, t, timeConstant);
  }

  setVolume(v) {
    this.volume = clamp01(v);
    this.applyLevel(0.08);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.applyLevel(this.muted ? 0.02 : 0.15); // mute fast, come back gently
  }

  async setMode(mode) {
    if (this.disposed) return;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Autoplay blocked: the next click retries.
      }
    }
    if (mode === this.mode) return;
    this.mode = mode;
    this.stopBed(this.bed);
    this.bed = null;
    if (mode !== 'off') this.bed = this.startBed(mode);
    this.applyLevel();
  }

  stopBed(bed) {
    if (!bed) return;
    bed.dead = true;
    const t = this.ctx.currentTime;
    bed.out.gain.cancelScheduledValues(t);
    bed.out.gain.setTargetAtTime(0, t, 0.12);
    bed.timers.forEach((id) => {
      clearTimeout(id);
      this.timers.delete(id);
    });
    bed.timers.clear();
    setTimeout(() => {
      bed.nodes.forEach((n) => {
        try {
          n.stop?.();
        } catch {
          // already stopped
        }
        try {
          n.disconnect();
        } catch {
          // already disconnected
        }
      });
      try {
        bed.out.disconnect();
      } catch {
        // already disconnected
      }
    }, 900);
  }

  startBed(mode) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    out.gain.setTargetAtTime(TRIM[mode] ?? 0.7, ctx.currentTime, 0.25);
    const bed = { out, nodes: [out], timers: new Set(), dead: false };
    const loop = (kind, seconds) => {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer(kind, seconds);
      src.loop = true;
      bed.nodes.push(src);
      return src;
    };
    const filter = (type, freq, q = 0.7) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      bed.nodes.push(f);
      return f;
    };
    const gain = (v) => {
      const g = ctx.createGain();
      g.gain.value = v;
      bed.nodes.push(g);
      return g;
    };
    const lfo = (rate, depth, target) => {
      const o = ctx.createOscillator();
      o.frequency.value = rate;
      const g = gain(depth);
      o.connect(g);
      g.connect(target);
      o.start();
      bed.nodes.push(o);
      return o;
    };

    if (mode === 'rain') {
      const wash = loop('pink', 4);
      const hp = filter('highpass', 500);
      const lp = filter('lowpass', 6500);
      const body = gain(0.55);
      wash.connect(hp);
      hp.connect(lp);
      lp.connect(body);
      body.connect(out);
      lfo(0.07, 0.08, body.gain); // slow swell, like gusts of rain
      const low = loop('brown', 4);
      const lowLp = filter('lowpass', 420);
      const lowGain = gain(0.12);
      low.connect(lowLp);
      lowLp.connect(lowGain);
      lowGain.connect(out);
      wash.start();
      low.start();
      // Sparse soft drops on a window: tiny band-passed noise ticks at random times.
      const drop = () => {
        if (this.disposed || bed.dead) return;
        const t = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.buffer('white', 1);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800 + Math.random() * 2600;
        bp.Q.value = 6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.07, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07 + Math.random() * 0.05);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(t, Math.random() * 0.5);
        src.stop(t + 0.2);
        const id = setTimeout(drop, 120 + Math.random() * 520);
        bed.timers.add(id);
        this.timers.add(id);
      };
      drop();
    } else if (mode === 'hum') {
      const mk = (freq, level) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq;
        const g = gain(level);
        o.connect(g);
        g.connect(out);
        o.start();
        bed.nodes.push(o);
        return g;
      };
      const base = mk(50, 0.5);
      mk(100.3, 0.18);
      mk(150.5, 0.06);
      lfo(0.11, 0.08, base.gain); // the hum breathes very slowly
      const air = loop('brown', 4);
      const airLp = filter('lowpass', 260);
      const airGain = gain(0.22);
      air.connect(airLp);
      airLp.connect(airGain);
      airGain.connect(out);
      air.start();
    } else if (mode === 'vinyl') {
      const hiss = loop('pink', 4);
      const hp = filter('highpass', 2500);
      const lp = filter('lowpass', 9000);
      const hissGain = gain(0.07);
      hiss.connect(hp);
      hp.connect(lp);
      lp.connect(hissGain);
      hissGain.connect(out);
      const crackle = loop('crackle', 9);
      const crackleHp = filter('highpass', 900);
      const crackleGain = gain(0.8);
      crackle.connect(crackleHp);
      crackleHp.connect(crackleGain);
      crackleGain.connect(out);
      const rumble = loop('brown', 4);
      const rumbleLp = filter('lowpass', 90);
      const rumbleGain = gain(0.05);
      rumble.connect(rumbleLp);
      rumbleLp.connect(rumbleGain);
      rumbleGain.connect(out);
      hiss.start();
      crackle.start();
      rumble.start();
    }
    return bed;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.clear();
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, 0.02);
    if (this.bed) this.bed.dead = true;
    this.bed?.timers.forEach((id) => clearTimeout(id));
    setTimeout(() => {
      this.ctx.close().catch(() => {});
    }, 150);
  }
}
