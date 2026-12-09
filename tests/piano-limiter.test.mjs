import test from 'node:test';
import assert from 'node:assert/strict';
import { PianoEngine } from '../src/piano-synth/dsp.js';

for (const sampleRate of [44100, 48000]) {
  test(`lookahead limiter preserves quiet waveforms and stereo balance at ${sampleRate} Hz`, () => {
    const engine = new PianoEngine({ sampleRate });
    const length = Math.round(sampleRate * 0.12);
    const left = new Float32Array(length), right = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      left[i] = 0.2 * Math.sin(i * 0.07);
      right[i] = left[i] * 0.5;
    }
    const original = left.slice();
    engine.limiter.process(left, right, length);
    const delay = Math.round(sampleRate * 0.004);
    for (let i = 0; i < length; i++) {
      assert.equal(left[i], i < delay ? 0 : original[i - delay]);
      assert.equal(right[i], left[i] * 0.5);
    }
  });

  test(`limiter catches isolated peaks and recovers without clipping at ${sampleRate} Hz`, () => {
    const engine = new PianoEngine({ sampleRate });
    const length = Math.round(sampleRate * 0.5);
    const left = new Float32Array(length), right = new Float32Array(length);
    left.fill(0.1); right.fill(0.05);
    for (const frame of [10, 128, 511, 1200]) { left[frame] = 8; right[frame] = 4; }
    for (let start = 0; start < length; start += 128) {
      const end = Math.min(start + 128, length);
      engine.limiter.process(left.subarray(start, end), right.subarray(start, end), end - start);
    }
    for (let i = 0; i < length; i++) {
      assert.ok(Number.isFinite(left[i]) && Math.abs(left[i]) <= 0.940001);
      assert.equal(right[i], left[i] * 0.5);
    }
    assert.ok(left.at(-1) > 0.099);
  });
}
