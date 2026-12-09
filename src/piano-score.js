// Convert parsed MIDI into the shared piano's note/pedal event timeline.
export function createPianoScore(midi, id) {
  const events = [];
  for (const track of midi.tracks.filter(t => !t.instrument?.isDrums && t.channel !== 9)) {
    for (const note of track.notes) {
      events.push({ type: 'on', time: note.time, midi: note.midi, velocity: note.velocity, end: note.time + note.duration });
      events.push({ type: 'off', time: note.time + note.duration, midi: note.midi });
    }
    for (const cc of track.controlChanges?.[64] ?? []) {
      events.push({ type: 'pedal', time: cc.time, value: cc.value, channel: track.channel ?? 0 });
    }
  }
  const order = { pedal: 0, off: 1, on: 2 };
  events.sort((a, b) => a.time - b.time || order[a.type] - order[b.type]);
  // One virtual piano: combine channels' pedal states rather than allowing
  // an unrelated track's pedal-up to damp another track's sustained notes.
  const pedals = new Map();
  for (const event of events) {
    if (event.type !== 'pedal') continue;
    pedals.set(event.channel, event.value);
    event.value = Math.max(0, ...pedals.values());
  }
  return { id, events, duration: midi.duration, bpm: midi.header.tempos[0]?.bpm || 120 };
}

export function pianoStateAt(score, seconds) {
  let pedal = 0;
  const held = new Map();
  let cursor = 0;
  for (; cursor < score.events.length && score.events[cursor].time < seconds; cursor++) {
    const event = score.events[cursor];
    if (event.type === 'pedal') {
      pedal = event.value;
      if (pedal < 0.5) {
        for (const [midi, note] of held) if (note.released) held.delete(midi);
      }
    } else if (event.type === 'on') held.set(event.midi, { ...event, released: false });
    else if (pedal >= 0.5 && held.has(event.midi)) held.set(event.midi, { ...held.get(event.midi), released: true });
    else held.delete(event.midi);
  }
  return { pedal, held: [...held.values()], cursor };
}
