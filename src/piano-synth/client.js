/*
 * Main-thread client for the Nocturne piano engine.
 * Prefers AudioWorklet; falls back to ScriptProcessor (still sample-free).
 */
import { PianoEngine } from './dsp.js';
import { WORKLET_SOURCE } from './generated-worklet.js';

export class PianoSynth {
  static async create(options = {}) {
    const ctx = options.context || new (window.AudioContext || window.webkitAudioContext)({
      latencyHint: 'interactive',
    });
    const synth = new PianoSynth(ctx, options);
    await synth.init();
    return synth;
  }

  constructor(ctx, options = {}) {
    this.ctx = ctx;
    this.options = options;
    this.mode = 'idle';
    this.node = null;
    this.engine = null;
    this.master = null;
    this.analyser = null;
    this.originTime = 0;
    this._pending = [];
    this._ready = false;
    this.onStats = null;
    this._statsTimer = 0;
  }

  async init() {
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch (_) {}
    }

    if (this.ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        // A blob created by a file:// document has an opaque origin; Chromium
        // rejects it as a worklet module. A data module works offline in both
        // the standalone document and Android's local HTTPS WebView.
        const url = `data:text/javascript;charset=utf-8,${encodeURIComponent(WORKLET_SOURCE)}`;
        await this.ctx.audioWorklet.addModule(url);
        this.node = new AudioWorkletNode(this.ctx, 'nocturne-piano', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { maxVoices: this.options.maxVoices, params: this.options.params },
        });
        this.mode = 'worklet';
        this.node.port.onmessage = (event) => {
          if (event.data?.type === 'ready') this._flush();
          else if (event.data?.type === 'stats' && this.onStats) this.onStats(event.data);
        };
      } catch (err) {
        console.warn('[Nocturne] AudioWorklet unavailable, using ScriptProcessor fallback.', err);
        this.node = null;
      }
    }

    if (!this.node) {
      const size = 1024;
      if (!this.ctx.createScriptProcessor) {
        throw new Error('当前浏览器不支持 Web Audio 合成。');
      }
      const node = this.ctx.createScriptProcessor(size, 0, 2);
      this.engine = new PianoEngine({ sampleRate: this.ctx.sampleRate, maxVoices: this.options.maxVoices, params: this.options.params });
      const self = this;
      node.onaudioprocess = (event) => {
        const out = event.outputBuffer;
        self.engine.process(out.getChannelData(0), out.getChannelData(1), out.length);
      };
      this.node = node;
      this.mode = 'script';
      this._statsTimer = setInterval(() => {
        if (this.onStats && this.engine) this.onStats(this.engine.getDiagnostics());
      }, 350);
    }

    this.master = this.ctx.createGain();
    this.master.gain.value = this.options.volume ?? 0.82;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.35;

    this.node.connect(this.master);
    this.master.connect(this.analyser);
    this.analyser.connect(this.options.destination ?? this.ctx.destination);
    this.originTime = this.ctx.currentTime;
    this._ready = true;
    this._flush();
    return this;
  }

  _flush() {
    for (const msg of this._pending.splice(0)) this._send(msg);
    this._pending.length = 0;
  }

  _send(msg) {
    if (!this._ready) {
      this._pending.push(msg);
      return;
    }
    if (this.mode === 'worklet') {
      this.node.port.postMessage(msg);
    } else if (this.engine) {
      const when = msg.when == null ? this.engine.now() : Math.max(0, msg.when - this.originTime);
      switch (msg.type) {
        case 'noteOn': this.engine.noteOn(msg.midi, msg.velocity, when); break;
        case 'noteOff': this.engine.noteOff(msg.midi, when); break;
        case 'pedal': this.engine.setPedal(msg.value, when); break;
        case 'pitchBend': this.engine.setPitchBend(msg.value, when); break;
        case 'param': this.engine.setParam(msg.name, msg.value, when); break;
        case 'allNotesOff': this.engine.allNotesOff(when); break;
        case 'allSoundOff': this.engine.allSoundOff(when); break;
        case 'panic': this.engine.reset(); break;
        default: break;
      }
    }
  }

  now() { return this.ctx.currentTime; }

  noteOn(midi, velocity = 0.8, when = this.ctx.currentTime) {
    this._send({ type: 'noteOn', midi, velocity, when });
  }

  noteOff(midi, when = this.ctx.currentTime) {
    this._send({ type: 'noteOff', midi, when });
  }

  setPedal(value, when = this.ctx.currentTime) {
    this._send({ type: 'pedal', value, when });
  }

  setPitchBend(value, when = this.ctx.currentTime) {
    this._send({ type: 'pitchBend', value, when });
  }

  setParam(name, value, when = this.ctx.currentTime) {
    this._send({ type: 'param', name, value, when });
  }

  allNotesOff(when = this.ctx.currentTime) {
    this._send({ type: 'allNotesOff', when });
  }

  allSoundOff(when = this.ctx.currentTime) {
    this._send({ type: 'allSoundOff', when });
  }

  panic() {
    this._send({ type: 'panic' });
  }

  setMaster(value) {
    if (!this.master) return;
    const v = Math.max(0, Math.min(1, value));
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.035);
  }

  getLevel() {
    if (!this.analyser) return 0;
    const data = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const x of data) {
      const y = (x - 128) / 128;
      sum += y * y;
    }
    return Math.sqrt(sum / data.length);
  }

  ping() {
    this._send({ type: 'ping' });
  }
}