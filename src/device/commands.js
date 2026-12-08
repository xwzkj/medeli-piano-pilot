import { numberIn, readU7s, sysex, u7s } from './wire.js';

const byte = n => numberIn(n, 127);
const bool = n => typeof n === 'boolean' ? Number(n) : numberIn(n, 1);
const scaleByte = (type, root) => (numberIn(type, 7) << 4) | numberIn(root, 15);
const tuningValue = hz => u7s(Math.round(hz * 10), 2);
const voiceParts = ['voiceL', 'voiceR1', 'voiceR2'];

// [main, sub, wire format]; snapshots and incremental notifications use the same units.
const fields = {
  rhythmPlaying: [2, 0x10, 'bool'], rhythmId: [2, 0x11, 'u14'], rhythmTempo: [2, 0x12, 'u14'], rhythmVolume: [2, 0x20],
  split: [3, 0x11, 'bool'], layer: [3, 0x12, 'bool'], splitPoint: [3, 0x13],
  tuning: [3, 0x20, 'hz'], layerOctave: [3, 0x21], splitOctave: [3, 0x22], layerVolume: [3, 0x23], splitVolume: [3, 0x24], transpose: [3, 0x25, 'offset12'],
  stringResonance: [3, 0x30], damperResonance: [3, 0x31], damperNoise: [3, 0x32], hammerNoise: [3, 0x33], lid: [3, 0x34], reverbType: [3, 0x35], reverbDepth: [3, 0x36], chorusType: [3, 0x37], chorusDepth: [3, 0x38],
  songPlaying: [5, 0x10, 'bool'], songId: [5, 0x11, 'u14'], songTempo: [5, 0x12, 'u14'], songTick: [5, 0x18, 'u28'], songVolume: [5, 0x20], local: [6, 2, 'bool'],
};
const incomingFields = new Map(Object.entries(fields).map(([key, [main, sub, format]]) => [((main + 0x40) << 8) + sub, [key, format]]));
const widths = { u14: 2, hz: 2, u28: 4 };

export function encodeFavourite(state, voicesPerGroup) {
  numberIn(voicesPerGroup, 0x3fff, '每组音色数', 1);
  const data = [0x1e];
  for (const key of voiceParts) {
    const id = numberIn(state[key], 0x3fff, key, 1);
    data.push(Math.floor((id - 1) / voicesPerGroup) & 127, 0, id & 127);
  }
  data.push(bool(state.split), bool(state.layer), byte(state.splitPoint), byte(state.layerOctave), byte(state.splitOctave), byte(state.layerVolume), byte(state.splitVolume), byte(state.touchValue), byte(state.touchCurve), ...tuningValue(state.tuning));
  for (const key of ['stringResonance', 'damperResonance', 'damperNoise', 'hammerNoise', 'lid', 'reverbType', 'reverbDepth', 'chorusType', 'chorusDepth']) data.push(byte(state[key]));
  data.push(scaleByte(state.scaleType, state.scaleRoot));
  const sum = data.slice(1).reduce((a, b) => a + b, 0) & 255;
  return Uint8Array.from([...data, sum >> 4, sum & 15]);
}

export function encodeCommand(name, value) {
  if (Object.hasOwn(fields, name)) {
    const [main, sub, format] = fields[name];
    let data;
    if (format === 'bool') data = [bool(value)];
    else if (format === 'hz') data = tuningValue(value);
    else if (format === 'offset12') data = [numberIn(value, 115, name, -12) + 12];
    else data = u7s(value, widths[format] || 1);
    return sysex(main, sub, data);
  }
  switch (name) {
    case 'voice': return sysex(3, 0x10, [numberIn(value.part, 2), byte(value.group), ...u7s(value.id, 2)]);
    case 'touch': return sysex(3, 0x26, [byte(value.value), byte(value.curve)]);
    case 'scale': return sysex(3, 0x27, [scaleByte(value.type, value.root)]);
    case 'led': return sysex(6, 3, [byte(value.theme), byte(value.brightness)]);
    case 'favourite': return sysex(4, 0x10, encodeFavourite(value.state, value.voicesPerGroup));
    case 'favouritePage': return sysex(4, 0, [bool(value)]);
    case 'rhythmLeave': return sysex(2, 1, [byte(value)]);
    case 'favouriteLeave': return sysex(4, 9, [byte(value)]);
    case 'songLeave': return sysex(5, 1, [byte(value)]);
    case 'songProgress': return sysex(5, 0x21, [1]);
    default: throw new Error(`未知钢琴命令 ${name}`);
  }
}

const splitLayer = b => ({ split: Boolean(b >> 4), layer: Boolean(b & 15) });
export function parseSnapshot(data) {
  // RemoteManager strips the last two payload bytes before choosing a layout.
  const length = data.length - 2;
  if (length < 46) return null;
  const shift = Number(length > 46);
  const get = i => data[i + shift];
  const word = (i, w = 2) => readU7s(data, i + shift, w);
  return {
    ...splitLayer(data[1]), voiceR1: readU7s(data, 2, 2), voiceR2: readU7s(data, 4, 2), voiceL: readU7s(data, 6, 2),
    tuning: readU7s(data, 8, 2) / 10, touchValue: data[10], touchCurve: data[11], scaleType: data[12] >> 4, scaleRoot: data[12] & 15,
    splitPoint: data[13], layerOctave: data[14], splitOctave: data[15], layerVolume: data[16], splitVolume: data[17], ...(shift ? { transpose: data[18] - 12 } : {}),
    stringResonance: get(18), damperResonance: get(19), damperNoise: get(20), hammerNoise: get(21), lid: get(22), reverbType: get(23), reverbDepth: get(24), chorusType: get(25), chorusDepth: get(26),
    songId: word(27), songMeterNumerator: get(29) & 15, songMeterDenominatorCode: get(29) >> 4, songTick: word(30, 4), songTempo: word(34), songVolume: get(36),
    rhythmId: word(37), rhythmMeterNumerator: get(39) & 15, rhythmMeterDenominatorCode: get(39) >> 4, rhythmBar: word(40), rhythmBeat: get(42), rhythmPulse: get(42), rhythmTempo: word(43), rhythmVolume: get(45),
  };
}

function parseMode(d) {
  if (d.length < 4 || (d[0] > 3 && d.length < 5) || (d[0] > 4 && (d.length < 6 || (d[5] !== 0 && d.length < 9)))) return null;
  const mode = d[2] >> 4;
  const playing = (d[2] & 15) === 1;
  const ledThemeType = d[0] > 4 ? d[5] : 0;
  return {
    ...splitLayer(d[1]), rhythmPlaying: mode === 1 && playing, songPlaying: mode === 2 && playing,
    recording: mode === 3 && playing, twinova: !!d[3], localSupported: d[0] > 3,
    ...(d[0] > 3 ? { local: !!d[4] } : {}), ledThemeType,
    ledBrightnessSupported: Boolean(ledThemeType && d[7]),
    ...(ledThemeType ? { ledInit: Array.from(d.slice(5, 9)), ledTheme: d[6], ledBrightness: d[8] } : {}),
  };
}

// Returns null for unknown or truncated notifications. parseSysex has validated all bytes.
export function parseNotification(main, sub, d) {
  const key = (main << 8) + sub;
  if (main === 0x44) return d.length ? { type: 'favourite', ok: d[0] === 1 } : null;
  let patch;
  if (incomingFields.has(key)) {
    const [field, format] = incomingFields.get(key);
    const width = widths[format] || 1;
    if (d.length < width) return null;
    let value = readU7s(d, 0, width);
    if (format === 'bool') value = !!value;
    if (format === 'hz') value /= 10;
    if (format === 'offset12') value -= 12;
    patch = { [field]: value };
  } else if (key === 0x4111) patch = parseSnapshot(d);
  else if (key === 0x4112) patch = parseMode(d);
  else if (!d.length) return null;
  else switch (key) {
    case 0x4113: patch = { recording: d[0] === 0x10 || d[0] === 0x11 }; break;
    case 0x4114: patch = { twinova: !!d[0] }; break;
    case 0x4200: case 0x4300: case 0x4500: patch = { [({ 0x42: 'rhythmPage', 0x43: 'voicePage', 0x45: 'songPage' })[main]]: !!d[0] }; break;
    case 0x4213: patch = { rhythmMeterNumerator: d[0] & 15 }; break;
    case 0x4215: patch = { rhythmPulse: d[0], rhythmBeat: d[0] }; break;
    case 0x4310: if (d.length >= 4 && d[0] < 3) patch = { [voiceParts[d[0]]]: readU7s(d, 2, 2) }; break;
    case 0x4314: case 0x4315:
      if (d.length >= 6) patch = { voiceR1: readU7s(d, 1, 2), [sub === 0x14 ? 'voiceL' : 'voiceR2']: readU7s(d, 4, 2) };
      break;
    case 0x4326: if (d.length >= 2) patch = { touchValue: d[0], touchCurve: d[1] }; break;
    case 0x4327: patch = { scaleType: d[0] >> 4, scaleRoot: d[0] & 15 }; break;
    case 0x4513: patch = { songBeat: d[0] & 15, songBeatHigh: d[0] >> 4 }; break;
    case 0x4514: case 0x4515: if (d.length >= 2) patch = { [sub === 0x14 ? 'songBar' : 'songCountIn']: readU7s(d, 0, 2) }; break;
    case 0x4516: patch = { songBeatCount: d[0] }; break;
    case 0x4603: if (d.length >= 2) patch = { ledTheme: d[0], ledBrightness: d[1] }; break;
  }
  return patch ? { type: 'state', patch } : null;
}
