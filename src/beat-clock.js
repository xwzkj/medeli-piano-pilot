// Clock values must use the same units. One half-swing takes one quarter note.
export function quarterFrame(now, anchor, quarter, offset = 0) {
  const phase = Math.max(0, offset + (now - anchor) / quarter);
  const index = Math.floor(phase);
  const start = anchor + (index - offset) * quarter;
  return { now, start, end: start + quarter, side: index % 2 ? -1 : 1 };
}
