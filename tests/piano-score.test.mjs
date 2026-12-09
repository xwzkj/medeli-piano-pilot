import test from 'node:test';
import assert from 'node:assert/strict';
import { createPianoScore, pianoStateAt } from '../src/piano-score.js';
const track = (notes, pedal = [], channel = 0) => ({ notes, controlChanges: { 64: pedal }, channel });
const note = { midi: 60, time: 0, duration: 1, velocity: 0.4 };

test('local piano preserves velocity and note-off timing and skips percussion', () => {
  const score = createPianoScore({ tracks: [track([note]), track([note], [], 9)], duration: 2, header: { tempos: [{ bpm: 90 }] } }, 1);
  assert.deepEqual(score.events.map(e => [e.type, e.time]), [['on', 0], ['off', 1]]);
  assert.equal(score.events[0].velocity, 0.4);
  assert.equal(score.bpm, 90);
});

test('seeking restores pedal and sustained notes until pedal release', () => {
  const score = createPianoScore({ tracks: [track([note], [{ time: 0, value: 1 }, { time: 2, value: 0 }])], duration: 3, header: { tempos: [] } }, 1);
  const state = pianoStateAt(score, 1.5);
  assert.equal(state.pedal, 1);
  assert.equal(state.held[0].released, true);
  assert.equal(state.cursor, 3);
  assert.equal(pianoStateAt(score, 2.5).held.length, 0);
});

test('pedal states from independent MIDI channels are combined', () => {
  const score = createPianoScore({ tracks: [track([note], [{ time: 0, value: 1 }, { time: 3, value: 0 }]), track([], [{ time: 1, value: 0 }], 1)], duration: 4, header: { tempos: [] } }, 1);
  assert.equal(pianoStateAt(score, 2).pedal, 1);
});
