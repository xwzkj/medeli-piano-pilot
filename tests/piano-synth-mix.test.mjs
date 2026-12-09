import test from 'node:test';
import assert from 'node:assert/strict';
import { PianoEngine } from '../src/piano-synth/dsp.js';

test('dense full velocity MIDI chord mix stays below output safety ceiling', () => {
  const sampleRate = 48000;
  const engine = new PianoEngine({ sampleRate, maxVoices: 40 });
  for (let midi = 36; midi <= 96; midi++) engine.noteOn(midi, 1, 0);
  let peak = 0;
  for (let block = 0; block < 48; block++) {
    const left = new Float32Array(128), right = new Float32Array(128);
    engine.process(left, right, 128);
    for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  assert.ok(Number.isFinite(peak));
  assert.ok(peak <= 1, `output peak ${peak} exceeded full-scale ceiling`);
});

test('dense retriggers keep fading voices within the configured polyphony budget', () => {
  const engine = new PianoEngine({ sampleRate: 48000, maxVoices: 12 });
  for (let i = 0; i < 80; i++) engine.noteOn(48 + (i % 24), 1, i * 0.0005);
  const left = new Float32Array(128), right = new Float32Array(128);
  let peakVoices = 0;
  for (let block = 0; block < 50; block++) {
    engine.process(left, right, 128);
    peakVoices = Math.max(peakVoices, engine.getDiagnostics().voices);
  }
  assert.ok(peakVoices <= 13, `voice count ${peakVoices} exceeded polyphony plus one fade slot`);
});

test('retriggering a fading note never restores its old gain', () => {
  const engine = new PianoEngine({ sampleRate: 48000, maxVoices: 24 });
  engine.noteOn(60, 0.8, 0);
  const left = new Float32Array(128), right = new Float32Array(128);
  engine.process(left, right, 128);
  engine.noteOn(60, 0.8, engine.now());
  engine.process(left, right, 128);
  const fading = engine.voices.filter(v => v.midi === 60 && v.stealing);
  assert.equal(fading.length, 1);
  const gain = fading[0].stealGain;
  engine.noteOn(60, 0.8, engine.now());
  engine.process(left, right, 128);
  assert.ok(fading[0].stealGain < gain, `fading gain rose from ${gain} to ${fading[0].stealGain}`);
});
