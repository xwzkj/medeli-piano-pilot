/*
 * Nocturne piano timbre engine — pure DSP core.
 *
 * Digital modal synthesis of a piano-like string:
 *   - inharmonic partials, two-stage decay (prompt thump + aftersound)
 *   - velocity-dependent spectral shape, hammer noise, body formants
 *   - stereo string spread, damper, continuous sustain pedal
 *   - a small Schroeder/FDN plate for soundboard space
 *
 * This file is dependency-free and runs in both AudioWorklet and Node.
 * Event times are seconds relative to this engine's own frame zero.
 */

export const PIANO_SYNTH_VERSION = '0.1.0';
export const PIANO_MIN_MIDI = 21;
export const PIANO_MAX_MIDI = 108;

export const DEFAULT_PARAMS = {
  a4: 440,
  brightness: 0.46,
  hammer: 0.50,
  resonance: 0.38,
  inharmonicity: 0.5,
  stereoWidth: 0.62,
  tuneCents: 0,
  stretch: 0.55,
  decayScale: 1,
  pedalNoise: 0.5,
  attackScale: 1,
  master: 0.86,
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const log2 = Math.log2;
const TWO_PI = Math.PI * 2;
const NOISE_LEN = 65536;
const NOISE_MASK = NOISE_LEN - 1;

function hash01(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

export function midiToFreq(midi, params = DEFAULT_PARAMS, bendSemitones = 0) {
  const a4 = params.a4 ?? 440;
  const oct = (midi - 69) / 12;
  const tune = (params.tuneCents ?? 0) / 1200;
  const stretch = params.stretch ?? 0;
  // A gentle Railsback-style stretch: zero at A4, widening toward both ends.
  const stretchCents = stretch * 13 * Math.sign(oct) * Math.pow(Math.abs(oct) / 4, 2);
  return a4 * Math.pow(2, oct + tune + stretchCents / 1200 + bendSemitones / 12);
}

export function noteName(midi) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const m = Math.round(midi);
  return `${names[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

function makeNoiseBuffer() {
  const buf = new Float32Array(NOISE_LEN);
  let seed = 0x1a2b3c4d;
  let lp = 0;
  for (let i = 0; i < NOISE_LEN; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 4294967296) * 2 - 1;
    // A touch of pink-ish tilt makes hammer noise feel like wood/felt, not hiss.
    lp += 0.18 * (white - lp);
    buf[i] = white * 0.50 + lp * 0.82;
  }
  return buf;
}

/* ------------------------------------------------------------------ *
 * A compact stereo reverb: 4 damped comb lines + 2 allpasses per side. *
 * ------------------------------------------------------------------ */
class Reverb {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.preDelay = Math.max(1, Math.floor(sampleRate * 0.018));
    this.preBufL = new Float32Array(this.preDelay);
    this.preBufR = new Float32Array(this.preDelay);
    this.preIdx = 0;

    const base = [0.0297, 0.0371, 0.0411, 0.0437, 0.0461, 0.0499];
    this.combsL = base.slice(0, 4).map((t, i) => this._comb(t + i * 0.00031));
    this.combsR = base.slice(0, 4).map((t, i) => this._comb(t + 0.00047 + i * 0.00029));
    this.apL = [0.0051, 0.0017].map((t) => this._allpass(t));
    this.apR = [0.0053, 0.0019].map((t) => this._allpass(t));

    this.room = 0.35;
    this.damp = 0.45;
    this.wet = 0.27;
    this.send = 0.34;
    this.wetLpL = 0;
    this.wetLpR = 0;
    this.wetHpL = 0;
    this.wetHpR = 0;
    this.wetPrevL = 0;
    this.wetPrevR = 0;
    this._setCoefs();
  }

  _comb(time) {
    const len = Math.max(2, Math.round(time * this.sr));
    return { buf: new Float32Array(len), len, idx: 0, lp: 0, fb: 0.82, damp: 0.2 };
  }

  _allpass(time) {
    const len = Math.max(2, Math.round(time * this.sr));
    return { buf: new Float32Array(len), len, idx: 0, fb: 0.5 };
  }

  set(room, damp) {
    this.room = clamp(room, 0, 1);
    this.damp = clamp(damp, 0, 1);
    this._setCoefs();
  }

  _setCoefs() {
    const fb = 0.775 + this.room * 0.145;
    const d = 0.10 + this.damp * 0.36;
    for (const c of [...this.combsL, ...this.combsR]) {
      c.fb = fb;
      c.damp = d;
    }
    this.wet = 0.155 + this.room * 0.175;
    this.send = 0.26 + this.room * 0.18;
  }

  process(outL, outR, n) {
    const send = this.send;
    const wet = this.wet;
    const hp = 0.9955;
    for (let i = 0; i < n; i++) {
      const inL = outL[i] * send;
      const inR = outR[i] * send;

      // predelay keeps the attack from being smeared
      const preL = this.preBufL[this.preIdx];
      const preR = this.preBufR[this.preIdx];
      this.preBufL[this.preIdx] = inL;
      this.preBufR[this.preIdx] = inR;
      this.preIdx = (this.preIdx + 1) % this.preDelay;

      let wl = 0;
      let wr = 0;
      for (let c = 0; c < 4; c++) {
        const cl = this.combsL[c];
        const cr = this.combsR[c];
        const yl = cl.buf[cl.idx];
        const yr = cr.buf[cr.idx];
        cl.lp += cl.damp * (yl - cl.lp);
        cr.lp += cr.damp * (yr - cr.lp);
        cl.buf[cl.idx] = preL + cl.lp * cl.fb;
        cr.buf[cr.idx] = preR + cr.lp * cr.fb;
        cl.idx = (cl.idx + 1) % cl.len;
        cr.idx = (cr.idx + 1) % cr.len;
        wl += yl;
        wr += yr;
      }

      for (let a = 0; a < 2; a++) {
        const al = this.apL[a];
        const ar = this.apR[a];
        const bl = al.buf[al.idx];
        const br = ar.buf[ar.idx];
        al.buf[al.idx] = wl + bl * al.fb;
        ar.buf[ar.idx] = wr + br * ar.fb;
        al.idx = (al.idx + 1) % al.len;
        ar.idx = (ar.idx + 1) % ar.len;
        wl = bl - wl * al.fb;
        wr = br - wr * ar.fb;
      }

      // remove low-frequency build-up from the feedback network
      this.wetLpL += 0.35 * (wl - this.wetLpL);
      this.wetLpR += 0.35 * (wr - this.wetLpR);
      // DC blocker: y[n] = x[n] - x[n-1] + R*y[n-1].
      // A negative feedback sign here instead creates a near-Nyquist resonance.
      this.wetHpL = this.wetLpL - this.wetPrevL + hp * this.wetHpL;
      this.wetHpR = this.wetLpR - this.wetPrevR + hp * this.wetHpR;
      this.wetPrevL = this.wetLpL;
      this.wetPrevR = this.wetLpR;

      outL[i] += this.wetHpL * wet;
      outR[i] += this.wetHpR * wet;
    }
  }
}

function bodyFormant(freq) {
  let g = 1;
  g += 0.38 * Math.exp(-Math.pow((freq - 175) / 95, 2));
  g += 0.30 * Math.exp(-Math.pow((freq - 500) / 190, 2));
  g += 0.28 * Math.exp(-Math.pow((freq - 1250) / 420, 2));
  g += 0.20 * Math.exp(-Math.pow((freq - 3100) / 1050, 2));
  return g;
}

function dampingCoef(midi, pedal, sr) {
  const base = 0.075 * Math.pow(2, -(midi - 60) / 36);
  const tau = clamp(base * (1 + 300 * Math.pow(clamp(pedal, 0, 1), 4)), 0.012, 45);
  return Math.exp(-1 / (tau * sr));
}

function softClip(x) {
  if (x > 0.96) return 0.96 + 0.04 * Math.tanh((x - 0.96) / 0.04);
  if (x < -0.96) return -0.96 + 0.04 * Math.tanh((x + 0.96) / 0.04);
  return x;
}

// Linked stereo look-ahead limiter: preserve the original waveform until the
// peak approaches full scale, then apply a smooth gain envelope to both sides.
class PeakLimiter {
  constructor(sampleRate) {
    this.lookahead = Math.max(1, Math.round(sampleRate * 0.004));
    this.left = new Float32Array(this.lookahead);
    this.right = new Float32Array(this.lookahead);
    this.index = 0;
    this.frame = 0;
    this.peaks = new Float64Array(this.lookahead + 2);
    this.peakFrames = new Float64Array(this.lookahead + 2);
    this.head = 0;
    this.tail = 0;
    this.gain = 1;
    this.release = Math.exp(-1 / (sampleRate * 0.075));
  }

  process(outL, outR, frames) {
    for (let i = 0; i < frames; i++) {
      const l = outL[i], r = outR[i];
      const size = this.peaks.length;
      while (this.head !== this.tail && this.peakFrames[this.head] < this.frame - this.lookahead) {
        this.head = (this.head + 1) % size;
      }
      const peak = Math.max(Math.abs(l), Math.abs(r));
      // Monotonic queue keeps the window maximum in amortized constant time.
      while (this.head !== this.tail) {
        const last = (this.tail + size - 1) % size;
        if (this.peaks[last] > peak) break;
        this.tail = last;
      }
      this.peaks[this.tail] = peak;
      this.peakFrames[this.tail] = this.frame++;
      this.tail = (this.tail + 1) % size;
      const windowPeak = this.peaks[this.head];
      const target = windowPeak > 0.94 ? 0.94 / windowPeak : 1;
      this.gain = target < this.gain ? target : target + (this.gain - target) * this.release;
      outL[i] = this.left[this.index] * this.gain;
      outR[i] = this.right[this.index] * this.gain;
      this.left[this.index] = l;
      this.right[this.index] = r;
      this.index = (this.index + 1) % this.lookahead;
    }
  }
}

/* ------------------------------------------------------------------ *
 * PianoEngine                                                         *
 * ------------------------------------------------------------------ */
export class PianoEngine {
  constructor(options = {}) {
    this.sampleRate = options.sampleRate || 48000;
    this.maxVoices = options.maxVoices || 24;
    this.params = Object.assign({}, DEFAULT_PARAMS, options.params || {});
    this.frame = 0;
    this.voices = [];
    this.events = [];
    this.pedal = 0;
    this.pitchBend = 0;
    this.pedalNoise = null;
    this.noiseBuf = makeNoiseBuffer();
    this.nyquist = this.sampleRate * 0.5;
    this.reverb = new Reverb(this.sampleRate);
    this.limiter = new PeakLimiter(this.sampleRate);
    this.reverb.set(this.params.resonance, 0.44);
    this.dcInL = 0;
    this.dcInR = 0;
    this.dcL = 0;
    this.dcR = 0;
    this._lastPedal = 0;
  }

  now() {
    return this.frame / this.sampleRate;
  }

  getDiagnostics() {
    let partials = 0;
    for (const v of this.voices) {
      for (const s of v.strings) partials += s.partials.length;
    }
    return {
      voices: this.voices.filter((v) => !v.dead).length,
      partials,
      sampleRate: this.sampleRate,
      pedal: this.pedal,
      pitchBend: this.pitchBend,
    };
  }

  reset() {
    this.voices.length = 0;
    this.events.length = 0;
    // Keep the audio clock continuous so absolute-time scheduling still works.
    this.pedal = 0;
    this.pitchBend = 0;
    this.pedalNoise = null;
    this.reverb = new Reverb(this.sampleRate);
    this.limiter = new PeakLimiter(this.sampleRate);
    this.reverb.set(this.params.resonance, 0.44);
  }

  _secToFrame(t) {
    return Math.round(t * this.sampleRate);
  }

  _push(event) {
    let at = event.at == null ? this.frame : Math.round(event.at);
    if (!Number.isFinite(at)) at = this.frame;
    if (at < this.frame) at = this.frame;
    event.at = at;
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].at > at) i--;
    this.events.splice(i, 0, event);
  }

  noteOn(midi, velocity = 0.8, when = this.now()) {
    if (midi < PIANO_MIN_MIDI || midi > PIANO_MAX_MIDI) return;
    if (velocity <= 0.0001) {
      this.noteOff(midi, when);
      return;
    }
    this._push({
      type: 'on',
      midi,
      velocity: clamp(velocity, 0.0001, 1),
      at: this._secToFrame(when),
    });
  }

  noteOff(midi, when = this.now()) {
    if (midi < PIANO_MIN_MIDI || midi > PIANO_MAX_MIDI) return;
    this._push({ type: 'off', midi, at: this._secToFrame(when) });
  }

  setPedal(value, when = this.now()) {
    this._push({ type: 'pedal', value: clamp(value, 0, 1), at: this._secToFrame(when) });
  }

  setPitchBend(semitones, when = this.now()) {
    this._push({ type: 'pitch', value: clamp(semitones, -2, 2), at: this._secToFrame(when) });
  }

  setParam(name, value, when = this.now()) {
    this._push({ type: 'param', name, value, at: this._secToFrame(when) });
  }

  allNotesOff(when = this.now()) {
    this._push({ type: 'alloff', at: this._secToFrame(when) });
  }

  allSoundOff(when = this.now()) {
    this._push({ type: 'allsoundoff', at: this._secToFrame(when) });
  }

  process(outL, outR, frames) {
    if (outL.length < frames) frames = outL.length;
    outL.fill(0);
    outR.fill(0);

    let i = 0;
    while (i < frames) {
      if (this.events.length && this.events[0].at <= this.frame) {
        this._applyEvent(this.events.shift());
        continue;
      }
      let end = this.frame + frames - i;
      if (this.events.length) end = Math.min(end, this.events[0].at);
      let n = end - this.frame;
      if (n <= 0) n = 1;
      if (i + n > frames) n = frames - i;
      this._render(outL, outR, i, n);
      i += n;
      this.frame += n;
    }

    this._finish(outL, outR, frames);
    return true;
  }

  _applyEvent(e) {
    if (!e) return;
    switch (e.type) {
      case 'on':
        this._startVoice(e.midi, e.velocity);
        break;
      case 'off':
        this._stopVoice(e.midi);
        break;
      case 'pedal':
        this._setPedal(e.value);
        break;
      case 'pitch':
        this._setPitchBend(e.value);
        break;
      case 'param':
        this._applyParam(e.name, e.value);
        break;
      case 'alloff':
        for (const v of this.voices) this._releaseVoice(v);
        break;
      case 'allsoundoff':
        for (const v of this.voices) {
          v.stealing = true;
          v.stealGain = 1;
          v.stealCoef = Math.exp(-1 / (0.025 * this.sampleRate));
        }
        break;
      default:
        break;
    }
  }

  _applyParam(name, value) {
    if (!(name in this.params)) return;
    this.params[name] = value;
    if (name === 'resonance') this.reverb.set(value, 0.44);
  }

  _startVoice(midi, velocity) {
    let activeCount = 0;
    for (const v of this.voices) if (!v.dead) activeCount++;
    // Permit one short release tail above the configured polyphony, then drop
    // excess events until it has been reclaimed instead of growing unbounded.
    if (activeCount > this.maxVoices) return;

    // Re-striking the same string damps the old vibration quickly.
    for (const v of this.voices) {
      if (v.midi === midi && !v.dead && !v.stealing) {
        v.stealing = true;
        v.stealCoef = Math.exp(-1 / (0.018 * this.sampleRate));
      }
    }

    // Prefer replacing a released voice; if every voice is already fading,
    // drop this onset rather than allowing a dense MIDI burst to grow unbounded.
    if (activeCount >= this.maxVoices) {
      let candidate = null;
      for (const v of this.voices) {
        if (v.dead || v.stealing) continue;
        if (!candidate) candidate = v;
        else if (v.released && !candidate.released) candidate = v;
        else if (v.released === candidate.released && v.startFrame < candidate.startFrame) candidate = v;
      }
      if (!candidate) return;
      candidate.stealing = true;
      candidate.stealGain = Math.min(candidate.stealGain, 1);
      candidate.stealCoef = Math.exp(-1 / (0.02 * this.sampleRate));
    }

    const voice = this._createVoice(midi, velocity);
    if (!voice || !voice.strings.length) return;
    this.voices.push(voice);
  }

  _createVoice(midi, velocity) {
    const sr = this.sampleRate;
    const params = this.params;
    const v = clamp(velocity, 0.03, 1);
    const bright = clamp(0.24 + params.brightness * 0.50 + (v - 0.5) * 0.24, 0.03, 1);
    const nStrings = midi < 40 ? 1 : midi < 52 ? 2 : 3;
    const width = clamp(params.stereoWidth, 0, 1);
    const basePan = clamp((((midi - 21) / 87) * 2 - 1) * width * 0.65, -0.9, 0.9);

    const f0Base = midiToFreq(midi, params, this.pitchBend);
    const B = (0.000035 + 0.00023 * clamp(params.inharmonicity, 0, 1)) *
      Math.pow(2, (60 - midi) / 18);
    const T0 = 4.4 * Math.pow(2, -(midi - 60) / 26) * params.decayScale;
    const maxN = clamp(Math.floor(9800 / Math.max(f0Base, 20)) + 1, 4, 20);
    const detuneSpread = 0.55 + 0.95 * width;

    const partialSets = [];
    let sumAmp = 0;

    for (let s = 0; s < nStrings; s++) {
      // Close unison strings beat slowly against one another on a real piano.
      const detune = nStrings === 1
        ? 0
        : (s - (nStrings - 1) / 2) * detuneSpread +
          0.12 * Math.sin(midi * 1.71 + s * 2.39) + 0.035 * Math.sin(midi * 0.37 + s * 4.1);
      const stringF0 = f0Base * Math.pow(2, detune / 1200);
      const parts = [];

      for (let n = 1; n <= maxN; n++) {
        const freq = n * stringF0 * Math.sqrt(1 + B * n * n);
        if (freq >= sr * 0.465) break;

        // 1/n harmonic ladder, made mellower at low velocity.
        let amp = Math.pow(n, -0.98 - 0.14 * (1 - bright));
        amp *= Math.exp(-n / (4.5 + 22 * bright * Math.pow(v, 0.52)));
        amp *= bodyFormant(freq);
        // Felt hammer contact and strike position shape a non-uniform spectrum.
        const strikePoint = 0.115 + 0.012 * Math.sin(midi * 0.19);
        amp *= 0.28 + 0.72 * Math.abs(Math.sin(Math.PI * n * strikePoint));
        amp *= 0.94 + 0.06 * Math.sin(midi * 0.73 + n * 1.91 + s * 0.47);
        // Air / radiation rolloff.
        const radiationCutoff = 3800 + 2400 * v;
        amp *= 1 / (1 + Math.pow(freq / radiationCutoff, 2.8));
        // Felt contact suppresses the upper ladder, especially on melody notes.
        amp *= Math.exp(-Math.max(0, n - 3) * (0.045 + 0.055 * (1 - v)));
        amp *= clamp((sr * 0.482 - freq) / (sr * 0.055), 0, 1);
        if (amp < 0.00035) continue;

        sumAmp += amp;
        parts.push({ n, freq, amp });
      }
      partialSets.push({ parts, detune });
    }

    const scale = 5.8 / Math.max(sumAmp, 0.001);
    const strings = [];
    for (let s = 0; s < partialSets.length; s++) {
      const set = partialSets[s];
      const parts = [];
      const sPan = clamp(basePan + (nStrings > 1 ? (s - (nStrings - 1) / 2) * 0.10 * width : 0), -1, 1);
      const gainL = Math.cos(((sPan + 1) * Math.PI) / 4);
      const gainR = Math.sin(((sPan + 1) * Math.PI) / 4);
      const stringT0 = T0 * (1 + (s - (nStrings - 1) / 2) * 0.035);
      const maxPartial = set.parts.length;

      for (const part of set.parts) {
        const { n, freq, amp } = part;
        const Tn = Math.max(
          0.055,
          stringT0 / (1 + 0.115 * (n - 1)) /
            (1 + Math.pow(freq / 4200, 1.25) * 0.80) /
            (1 + 0.045 * Math.pow(n - 1, 1.35)),
        );
        // Upper modes lose energy sooner; low modes retain the wooden aftersound.
        const fastMix = clamp(0.18 + 0.48 * (n / Math.max(1, maxPartial)) + 0.12 * v, 0, 0.82);
        const fastTau = clamp(Tn * (0.10 + 0.045 / n), 0.012, 0.38);
        const ampFast = amp * scale * fastMix;
        const ampSlow = amp * scale * (1 - fastMix);

        // Low partials start coherent (hammer impulse), highs get a diffuse phase.
        const phase = n <= 6 ? 0 : hash01(midi * 17 + n * 3 + s) * TWO_PI;
        const w = (TWO_PI * freq) / sr;
        parts.push({
          n,
          baseFreq: freq,
          c: 2 * Math.cos(w),
          y1: Math.sin(phase),
          y2: Math.sin(phase - w),
          gFast: ampFast,
          gSlow: ampSlow,
          dFast: Math.exp(-1 / (fastTau * sr)),
          dSlow: Math.exp(-1 / (Tn * sr)),
        });
      }

      strings.push({ gainL, gainR, pan: sPan, partials: parts });
    }

    const midiGain = 1 + 0.30 * Math.exp(-(midi - 21) / 22);
    const gain = 0.105 * (0.18 + 0.82 * Math.pow(v, 1.45)) * midiGain;
    const attack = clamp((0.0016 + 0.0038 * (1 - v)) * params.attackScale, 0.0008, 0.03);
    const pan = basePan;
    const noiseGain = (0.006 + 0.030 * params.hammer) * Math.pow(v, 1.55) * (0.72 + 0.45 * hash01(midi * 5 + 2));
    const noiseCut = clamp(560 + 2200 * Math.pow(v, 1.05) + midi * 7, 420, sr * 0.34);
    const noiseTau = 0.035 + 0.035 * (1 - v);
    const nPanL = Math.cos(((pan + 1) * Math.PI) / 4);
    const nPanR = Math.sin(((pan + 1) * Math.PI) / 4);

    return {
      midi,
      velocity: v,
      strings,
      gain,
      pan,
      envGain: 0,
      envInc: 1 / Math.max(1, Math.round(attack * sr)),
      relGain: 1,
      relCoef: 1,
      released: false,
      stealing: false,
      stealGain: 1,
      stealCoef: 1,
      startFrame: this.frame,
      ageFrames: 0,
      checkCounter: 0,
      noisePos: Math.floor(hash01(midi * 7 + this.frame * 0.001) * NOISE_LEN),
      noiseFramesLeft: Math.round(noiseTau * 2.4 * sr),
      noiseEnv: 0,
      noiseAttackLeft: Math.max(1, Math.round(0.0015 * sr)),
      noiseEnvInc: 1 / Math.max(1, Math.round(0.0015 * sr)),
      noiseDecay: Math.exp(-1 / (noiseTau * sr)),
      noiseLP: 0,
      noiseLP2: 0,
      noiseCoef: 1 - Math.exp((-TWO_PI * noiseCut) / sr),
      noiseGain,
      noisePanL: nPanL,
      noisePanR: nPanR,
      thumpPhase: 0,
      thumpInc: (TWO_PI * (54 + (midi - 21) * 0.32)) / sr,
      thumpGain: (0.006 + 0.010 * params.hammer) * Math.pow(v, 1.3),
      thumpDecay: Math.exp(-1 / ((0.035 + 0.025 * (1 - v)) * sr)),
      thumpEnv: 1,
      thumpFramesLeft: Math.round((0.04 + 0.025 * (1 - v)) * sr),
    };
  }

  _stopVoice(midi) {
    for (const v of this.voices) {
      if (v.midi === midi && !v.released && !v.dead) this._releaseVoice(v);
    }
  }

  _releaseVoice(v) {
    v.released = true;
    v.releaseFrame = this.frame;
    v.relCoef = dampingCoef(v.midi, this.pedal, this.sampleRate);
    v.relGain = 1;
  }

  _setPedal(value) {
    const old = this.pedal;
    const next = clamp(value, 0, 1);
    this.pedal = next;
    if ((old < 0.5 && next >= 0.5) || (old >= 0.5 && next < 0.5)) {
      const down = next > old;
      this.pedalNoise = {
        framesLeft: Math.round((down ? 0.085 : 0.055) * this.sampleRate),
        total: Math.round((down ? 0.085 : 0.055) * this.sampleRate),
        pos: Math.floor(hash01(this.frame + 7) * NOISE_LEN),
        lp: 0,
        coef: 1 - Math.exp((-TWO_PI * (down ? 420 : 700)) / this.sampleRate),
        gain: (down ? 0.040 : 0.024) * (0.4 + 0.6 * this.params.pedalNoise),
      };
    }
    for (const v of this.voices) {
      if (v.released && !v.dead) {
        v.relCoef = dampingCoef(v.midi, next, this.sampleRate);
      }
    }
  }

  _setPitchBend(value) {
    this.pitchBend = clamp(value, -2, 2);
    const factor = Math.pow(2, this.pitchBend / 12);
    for (const v of this.voices) {
      if (v.dead) continue;
      for (const s of v.strings) {
        for (const p of s.partials) {
          const f = p.baseFreq * factor;
          if (f >= this.sampleRate * 0.49) continue;
          p.c = 2 * Math.cos((TWO_PI * f) / this.sampleRate);
        }
      }
    }
  }

  _render(outL, outR, offset, n) {
    const sr = this.sampleRate;
    for (const v of this.voices) {
      if (v.dead) continue;

      let envGain = v.envGain;
      let relGain = v.relGain;
      let stealGain = v.stealGain;
      let noisePos = v.noisePos;
      let noiseFramesLeft = v.noiseFramesLeft;
      let noiseEnv = v.noiseEnv;
      let noiseAttackLeft = v.noiseAttackLeft;
      let noiseLP = v.noiseLP;
      let noiseLP2 = v.noiseLP2;
      let thumpPhase = v.thumpPhase;
      let thumpEnv = v.thumpEnv;
      let thumpFramesLeft = v.thumpFramesLeft;

      const gain = v.gain;
      const relCoef = v.relCoef;
      const stealCoef = v.stealCoef;
      const noiseGain = v.noiseGain;
      const noiseCoef = v.noiseCoef;
      const noiseDecay = v.noiseDecay;
      const noiseEnvInc = v.noiseEnvInc;
      const thumpGain = v.thumpGain;
      const thumpInc = v.thumpInc;
      const thumpDecay = v.thumpDecay;
      const strings = v.strings;

      for (let j = 0; j < n; j++) {
        let mixL = 0;
        let mixR = 0;

        for (let si = 0; si < strings.length; si++) {
          const s = strings[si];
          const parts = s.partials;
          let sm = 0;
          for (let pi = 0; pi < parts.length; pi++) {
            const p = parts[pi];
            p.gFast *= p.dFast;
            p.gSlow *= p.dSlow;
            sm += (p.gFast + p.gSlow) * p.y1;
            const y = p.c * p.y1 - p.y2;
            p.y2 = p.y1;
            p.y1 = y;
          }
          mixL += sm * s.gainL;
          mixR += sm * s.gainR;
        }

        envGain += v.envInc;
        if (envGain > 1) envGain = 1;
        if (v.released) relGain *= relCoef;
        if (v.stealing) stealGain *= stealCoef;

        let nzL = 0;
        let nzR = 0;
        if (noiseFramesLeft > 0) {
          const raw = this.noiseBuf[noisePos & NOISE_MASK];
          noisePos++;
          noiseLP += noiseCoef * (raw - noiseLP);
          noiseLP2 += noiseCoef * 0.62 * (noiseLP - noiseLP2);
          if (noiseAttackLeft > 0) {
            noiseEnv = Math.min(1, noiseEnv + noiseEnvInc);
            noiseAttackLeft--;
          } else {
            noiseEnv *= noiseDecay;
          }
          nzL = noiseLP2 * noiseEnv * noiseGain * v.noisePanL;
          nzR = noiseLP2 * noiseEnv * noiseGain * v.noisePanR;
          noiseFramesLeft--;
        }

        let thL = 0;
        let thR = 0;
        if (thumpFramesLeft > 0) {
          const th = Math.sin(thumpPhase) * thumpEnv * thumpGain;
          thumpPhase += thumpInc;
          thumpEnv *= thumpDecay;
          thumpFramesLeft--;
          thL = th * 0.65;
          thR = th * 0.65;
        }

        const eg = envGain * relGain * stealGain;
        outL[offset + j] += (mixL * gain + nzL + thL) * eg;
        outR[offset + j] += (mixR * gain + nzR + thR) * eg;
      }

      v.envGain = envGain;
      v.relGain = relGain;
      v.stealGain = stealGain;
      v.noisePos = noisePos;
      v.noiseFramesLeft = noiseFramesLeft;
      v.noiseEnv = noiseEnv;
      v.noiseAttackLeft = noiseAttackLeft;
      v.noiseLP = noiseLP;
      v.noiseLP2 = noiseLP2;
      v.thumpPhase = thumpPhase;
      v.thumpEnv = thumpEnv;
      v.thumpFramesLeft = thumpFramesLeft;
      v.ageFrames += n;

      if (v.stealing && stealGain < 0.0008) v.dead = true;
      if (v.released && relGain < 0.0004) v.dead = true;

      v.checkCounter += n;
      if (v.checkCounter >= 2048) {
        v.checkCounter = 0;
        let energy = 0;
        for (const s of v.strings) {
          for (const p of s.partials) energy += p.gFast + p.gSlow;
          s.partials = s.partials.filter((p) => p.gFast + p.gSlow > 1e-7);
        }
        if (energy < 1e-6) v.dead = true;
        if (v.ageFrames > sr * 36) v.dead = true;
      }
    }

    if (this.pedalNoise) {
      const pn = this.pedalNoise;
      for (let j = 0; j < n; j++) {
        if (pn.framesLeft <= 0) break;
        const raw = this.noiseBuf[pn.pos & NOISE_MASK];
        pn.pos++;
        pn.lp += pn.coef * (raw - pn.lp);
        const env = pn.framesLeft / pn.total;
        const s = pn.lp * pn.gain * env * env;
        outL[offset + j] += s * 0.72;
        outR[offset + j] += s * 0.72;
        pn.framesLeft--;
      }
      if (pn.framesLeft <= 0) this.pedalNoise = null;
    }

    if (this.voices.length && this.voices.some((v) => v.dead)) {
      this.voices = this.voices.filter((v) => !v.dead);
    }
  }

  _finish(outL, outR, n) {
    this.reverb.process(outL, outR, n);
    const master = clamp(this.params.master, 0, 1);
    for (let i = 0; i < n; i++) {
      let l = outL[i] * master;
      let r = outR[i] * master;

      // ~4 Hz DC blocker, prevents asymmetric hammer noise from offsetting the mix.
      this.dcL = l - this.dcInL + 0.9994 * this.dcL;
      this.dcR = r - this.dcInR + 0.9994 * this.dcR;
      this.dcInL = l;
      this.dcInR = r;
      outL[i] = this.dcL;
      outR[i] = this.dcR;
    }
    this.limiter.process(outL, outR, n);
    for (let i = 0; i < n; i++) {
      outL[i] = softClip(outL[i]);
      outR[i] = softClip(outR[i]);
    }
  }
}

export function createPianoEngine(options) {
  return new PianoEngine(options);
}