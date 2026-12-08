// MIDI uses big-endian groups of seven bits. BLE timestamps never enter this layer.
export const HEADER = [0xf0, 0, 0x20, 0x2b, 0x69];
export function numberIn(value, max, name = '数值', min = 0) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`${name} 应为 ${min}–${max} 的整数`);
  return value;
}
export function u7s(value, width) {
  numberIn(value, 2 ** (7 * width) - 1);
  return Array.from({ length: width }, (_, i) => (value >>> (7 * (width - i - 1))) & 127);
}
export function readU7s(bytes, offset, width) {
  let value = 0;
  for (let i = 0; i < width; i++) value = value * 128 + numberIn(bytes[offset + i], 127);
  return value;
}
export function sysex(main, sub, data = []) {
  const payload = Array.from(data, n => numberIn(n, 127));
  return Uint8Array.of(...HEADER, numberIn(main, 127), numberIn(sub, 127), ...payload, 0xf7);
}
export function parseSysex(frame) {
  if (frame.length < 8 || !HEADER.every((n, i) => frame[i] === n) || frame.at(-1) !== 0xf7) return null;
  const data = frame.slice(7, -1);
  if (frame[5] > 127 || frame[6] > 127 || data.some(n => n > 127)) return null;
  return { main: frame[5], sub: frame[6], data };
}
export function blePackets(frame) {
  const wire = Uint8Array.of(0x80, 0x80, ...frame.subarray(0, -1), 0x80, 0xf7);
  const packets = [wire.slice(0, 20)];
  for (let i = 20; i < wire.length; i += 19) packets.push(Uint8Array.of(0x80, ...wire.subarray(i, i + 19)));
  return packets;
}

// Native Android MIDI callbacks can split or combine multiple messages.
export function createMidiSysexDecoder(onFrame) {
  let pending;
  return bytes => {
    for (const byte of bytes) {
      if (byte >= 0xf8) continue; // Real-time MIDI may interleave with SysEx.
      if (byte === 0xf0) {
        pending = [byte];
      } else if (pending && byte === 0xf7) {
        pending.push(byte);
        const completed = Uint8Array.from(pending);
        pending = undefined;
        onFrame(completed);
      } else if (pending && byte < 0x80 && pending.length < 160000) {
        pending.push(byte);
      } else {
        pending = undefined;
      }
    }
  };
}

// One decoder per GATT session. Keep only SysEx; ignore channel messages and MIDI clock.
export function createBleDecoder(onFrame) {
  let pending = null;
  let afterTimestamp = false;
  return packet => {
    if (!packet.length || (packet[0] & 0xc0) !== 0x80) return;
    for (let i = 1; i < packet.length; i++) {
      const b = packet[i];
      if (b < 128) {
        if (pending) {
          pending.push(b);
          // Largest possible table is 131070 decoded bytes, normally split across many messages.
          if (pending.length > 160000) pending = null;
        }
        afterTimestamp = false;
        continue;
      }
      // A timestamp can have any value 80–FF. Within an open SysEx, F7
      // can also be a bare EOX, including immediately before another event.
      const bareEnd = pending && b === 0xf7 && packet[i + 1] !== 0xf7;
      if (!afterTimestamp && !bareEnd) {
        afterTimestamp = true;
        continue;
      }
      afterTimestamp = false;
      if (b === 0xf0) pending = [b];
      else if (b === 0xf7 && pending) {
        pending.push(b);
        const frame = Uint8Array.from(pending);
        pending = null;
        onFrame(frame);
      } else if (b < 0xf8) pending = null;
    }
  };
}
