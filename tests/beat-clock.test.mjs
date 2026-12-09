import assert from 'node:assert/strict';
import test from 'node:test';
import { createAudio } from '../src/audio.js';
import { quarterFrame } from '../src/beat-clock.js';

test('offline clicks follow the meter while the pendulum follows quarter-note BPM', async (t) => {
  let now = 0;
  let tick;
  const starts = [];
  const beats = [];
  const context = {
    state: 'running',
    get currentTime() { return now; },
    createGain: () => ({ connect() {}, gain: { setTargetAtTime() {} } }),
    createBufferSource: () => ({ connect() {}, start: (when) => starts.push(when), stop() {} }),
    decodeAudioData: async () => ({}),
  };
  t.mock.method(globalThis, 'setInterval', (fn) => { tick = fn; return 1; });
  t.mock.method(globalThis, 'clearInterval', () => {});
  const restore = ['AudioContext', 'window'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of restore) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  globalThis.AudioContext = function () { return context; };
  globalThis.window = { PianoPilotAssets: {
    'audio/click1.wav': 'data:application/octet-stream;base64,AA==',
    'audio/click2.wav': 'data:application/octet-stream;base64,AA==',
  } };
  const audio = createAudio((beat, bar) => beats.push([beat, bar]));
  for (const [numerator, denominator, spacing] of [[4, 4, 0.5], [3, 8, 0.25]]) {
    now = 0;
    starts.length = beats.length = 0;
    await audio.metro(() => ({ bpm: 120, beats: numerator, denominator, level: 7, max: 10 }));
    const sides = [];
    for (let ms = 10; ms <= 2100; ms += 10) {
      now = ms / 1000;
      tick();
      if ([150, 400, 650, 900].includes(ms)) {
        const frame = audio.metroFrame();
        assert.ok(Math.abs(frame.end - frame.start - 0.5) < 1e-9);
        sides.push(frame.side);
      }
    }
    assert.ok(Math.abs(starts[1] - starts[0] - spacing) < 1e-9);
    assert.deepEqual(sides, [1, 1, -1, -1]);
    assert.deepEqual(beats[numerator], [0, 2]);
    audio.stop();
  }
});

test('the pendulum advances through quarter notes from a fixed clock anchor', () => {
  assert.deepEqual(quarterFrame(1250, 1000, 500), { now: 1250, start: 1000, end: 1500, side: 1 });
  assert.deepEqual(quarterFrame(1750, 1000, 500), { now: 1750, start: 1500, end: 2000, side: -1 });
  assert.deepEqual(quarterFrame(2250, 1000, 500), { now: 2250, start: 2000, end: 2500, side: 1 });
});
