/*
 * AudioWorklet wrapper. The DSP core is inlined by scripts/build.mjs.
 */
import { PianoEngine } from './dsp.js';

class NocturnePianoProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.sampleRate = sampleRate;
    this.originFrame = typeof currentFrame === 'number' ? currentFrame : 0;
    this.originTime = this.originFrame / this.sampleRate;
    this.engine = new PianoEngine({ ...options?.processorOptions, sampleRate: this.sampleRate });
    this.blocks = 0;
    this.port.onmessage = (event) => this._onMessage(event.data);
    this.port.postMessage({ type: 'ready', sampleRate: this.sampleRate });
  }

  _onMessage(msg) {
    if (!msg || !msg.type) return;
    const when = msg.when == null ? this.engine.now() : Math.max(this.engine.now(), msg.when - this.originTime);
    switch (msg.type) {
      case 'noteOn':
        this.engine.noteOn(msg.midi, msg.velocity, when);
        break;
      case 'noteOff':
        this.engine.noteOff(msg.midi, when);
        break;
      case 'pedal':
        this.engine.setPedal(msg.value, when);
        break;
      case 'pitchBend':
        this.engine.setPitchBend(msg.value, when);
        break;
      case 'param':
        this.engine.setParam(msg.name, msg.value, when);
        break;
      case 'allNotesOff':
        this.engine.allNotesOff(when);
        break;
      case 'allSoundOff':
        this.engine.allSoundOff(when);
        break;
      case 'panic':
        this.engine.reset();
        break;
      case 'ping':
        this.port.postMessage({ type: 'pong', diagnostics: this.engine.getDiagnostics() });
        break;
      default:
        break;
    }
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || !output[0]) return true;
    this.engine.process(output[0], output[1] || output[0], output[0].length);
    this.blocks++;
    if (this.blocks % 40 === 0) {
      this.port.postMessage({ type: 'stats', ...this.engine.getDiagnostics() });
    }
    return true;
  }
}

registerProcessor('nocturne-piano', NocturnePianoProcessor);