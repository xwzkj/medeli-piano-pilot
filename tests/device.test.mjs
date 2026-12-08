import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { blePackets, createBleDecoder, createPianoDevice, encodeCommand, encodeFavourite, parseNotification, parseSnapshot, parseSysex, parseTable, sysex, unpackTable } from '../src/device/index.js';
import { parseManifest, sum16, TABLES } from '../src/device/tables.js';

const fixture = name => new URL(`../docs/catalog/${name}`, import.meta.url);
const bytes = (...values) => Uint8Array.from(values);
const hex = s => bytes(...s.split(' ').map(v => parseInt(v, 16)));
const encode = text => new TextEncoder().encode(text);
const nibbles = (v, n = 4) => Array.from({ length: n }, (_, i) => (v >> (4 * (n - i - 1))) & 15);
const nibbleGroup = values => { const d = values.flatMap(x => nibbles(x)); return [...d, ...nibbles(sum16(d), 2)]; };
function pack(raw) {
  const out = [];
  let bits = 0, count = 0;
  for (const b of raw) {
    bits |= b << count; count += 8;
    while (count >= 7) { out.push(bits & 127); bits >>>= 7; count -= 7; }
  }
  if (count) out.push(bits & 127);
  return Uint8Array.from(out);
}

test('BLE vectors, all fragmentation boundaries, merged notifications and arbitrary timestamps', () => {
  assert.deepEqual(blePackets(sysex(0, 6, [0x55, 0x79])), [hex('80 80 f0 00 20 2b 69 00 06 55 79 80 f7')]);
  assert.deepEqual(blePackets(sysex(1, 0x22, Array.from({ length: 13 }, (_, i) => i))), [hex('80 80 f0 00 20 2b 69 01 22 00 01 02 03 04 05 06 07 08 09 0a'), hex('80 0b 0c 80 f7')]);
  for (let length = 0; length <= 256; length++) {
    const payload = Uint8Array.from({ length }, (_, i) => i & 127);
    const frame = sysex(0x41, 0x22, payload);
    const packets = blePackets(frame);
    const got = [];
    const decode = createBleDecoder(f => got.push(f));
    for (const packet of packets) { assert.ok(packet.length <= 20); decode(packet); }
    assert.deepEqual(got, [frame]);
    assert.deepEqual(unpackTable(pack(payload)), payload);
  }
  const frames = [], decode = createBleDecoder(b => frames.push(b));
  const a = sysex(0x42, 0x20, [7]), b = sysex(0x43, 0x11, [1]);
  decode(bytes(0xaf, 0xf7, ...a.slice(0, 8)));
  decode(bytes(0x8f, 0xa2, ...a.slice(8, -1), 0xf7, 0xa1, ...b.slice(0, -1), 0x83, 0xf7));
  assert.deepEqual(frames, [a, b]);
  decode(bytes(0x80, 0x8e, ...a, 0x8f, ...b));
  assert.deepEqual(frames, [a, b, a, b]);
  assert.deepEqual(unpackTable(hex('7f 01 00')), bytes(255, 0));
});

test('commands preserve MIDI units, part order, U28 and favourite checksum', () => {
  for (const [name, value, tail] of [
    ['rhythmTempo', 140, '02 12 01 0c'], ['voice', { part: 1, group: 0, id: 1 }, '03 10 01 00 00 01'],
    ['tuning', 440, '03 20 22 30'], ['transpose', -2, '03 25 0a'], ['songTick', 960, '05 18 00 00 07 40'],
    ['touch', { value: 66, curve: 3 }, '03 26 42 03'], ['scale', { type: 2, root: 9 }, '03 27 29'], ['led', { theme: 3, brightness: 2 }, '06 03 03 02'],
  ]) assert.deepEqual(encodeCommand(name, value), hex(`f0 00 20 2b 69 ${tail} f7`));
  assert.throws(() => encodeCommand('songTick', 2 ** 28));
  assert.throws(() => encodeCommand('voice', { part: 1, id: -1 }));
  assert.throws(() => sysex(6, 3, [128]));
  const state = parseSnapshot(new Uint8Array(48));
  Object.assign(state, { voiceL: 11, voiceR1: 1, voiceR2: 6, split: true, tuning: 440, lid: 6, scaleType: 2, scaleRoot: 3 });
  const fav = encodeFavourite(state, 5);
  assert.equal(fav.length, 33);
  assert.deepEqual(fav.slice(0, 11), bytes(30, 2, 0, 11, 0, 0, 1, 1, 0, 6, 1));
  assert.deepEqual(fav.slice(19, 21), hex('22 30'));
  assert.equal(fav[25], 6); assert.equal(fav[30], 0x23);
  assert.equal(fav[31] * 16 + fav[32], sum16(fav.slice(1, 31)) & 255);
  assert.deepEqual(parseNotification(0x44, 0x7f, [1]), { type: 'favourite', ok: true });
});

test('state snapshots, incremental updates and truncated frames', () => {
  const old = new Uint8Array(48);
  old.set([0, 0x10, 0, 5, 0, 16, 0, 2, 34, 48, 80, 3, 0x21, 60]);
  old.set([0, 1, 0x34, 0, 0, 7, 64, 1, 12, 8, 1, 2, 0x46, 0, 3, 2, 1, 12, 7], 27);
  const d = parseSnapshot(old);
  assert.equal(d.transpose, undefined); assert.equal(d.rhythmId, 130); assert.equal(d.rhythmTempo, 140);
  assert.equal(d.tuning, 440); assert.equal(d.voiceR2, 16); assert.equal(d.songTick, 960); assert.equal(d.rhythmPulse, 2);
  const newer = bytes(...old.slice(0, 18), 10, ...old.slice(18));
  assert.deepEqual(parseSnapshot(newer), { ...d, transpose: -2 });
  assert.equal(parseSnapshot(old.slice(0, -1)), null);
  assert.equal(parseNotification(0x43, 0x10, [1, 0, 0]), null);
  assert.equal(parseNotification(0x41, 0x12, [5, 0, 0, 0, 0, 1]), null);
  const mode = parseNotification(0x41, 0x12, [5, 0x10, 0x21, 1, 0, 2, 3, 1, 2]).patch;
  assert.equal(mode.songPlaying, true); assert.equal(mode.localSupported, true); assert.equal(mode.ledThemeType, 2); assert.equal(mode.ledBrightness, 2);
  assert.deepEqual(parseNotification(0x43, 0x14, [0, 1, 2, 3, 0, 5]).patch, { voiceR1: 130, voiceL: 5 });
  assert.equal(parseNotification(0x42, 0x13, [0x46]).patch.rhythmMeterNumerator, 6);
  assert.equal(parseNotification(0x42, 0x15, [4]).patch.rhythmPulse, 4);
  assert.equal(parseNotification(0x45, 0x20, [8]).patch.songVolume, 8);
  assert.equal(parseSysex(hex('f0 00 01 2b 69 40 08 f7')), null);
});

// Read five entries from the committed ZIP without unpacking or writing fixtures.
function readBundledTables() {
  const zip = readFileSync(fixture('piano-assets.zip'));
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let p = zip.readUInt32LE(eocd + 16);
  const output = {};
  const names = { CFG: 'config', VOICE: 'voices', RHYTHM: 'rhythms', SONG: 'songs', SONG_TEMPO: 'tempos' };
  while (zip.readUInt32LE(p) === 0x02014b50) {
    const nameLen = zip.readUInt16LE(p + 28);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    const match = /^initData\/APP_(\w+)_TB\.bin$/.exec(name);
    if (match) {
      const local = zip.readUInt32LE(p + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const compressed = zip.subarray(start, start + zip.readUInt32LE(p + 20));
      output[names[match[1]]] = zip.readUInt16LE(p + 10) === 8 ? inflateRawSync(compressed) : compressed;
    }
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return output;
}

test('original five APK tables match the catalog including 24,257 tempo events', () => {
  const catalog = Object.fromEntries(Object.entries(readBundledTables()).map(([key, raw]) => [key, parseTable(key, raw)]));
  assert.deepEqual(JSON.parse(JSON.stringify(catalog.config)), JSON.parse(readFileSync(fixture('device-profile.json'), 'utf8')).config);
  assert.deepEqual([catalog.voices.length, catalog.rhythms.length, catalog.songs.length, catalog.tempos.length], [25, 50, 100, 100]);
  assert.equal(catalog.voices[0].name_zh, '德国三角钢琴'); assert.equal(catalog.songs[0].tempo_idx, 10);
  const csv = name => readFileSync(fixture(name), 'utf8').trim().split(/\r?\n/).slice(1).map(row => row.split(',').map(Number));
  const records = csv('tempo-records.csv');
  for (const [i, off, len, ppqn, ticks, bpm, changes, secs] of records) {
    const r = catalog.tempos[i - 1];
    assert.deepEqual([r.offset, r.payload_bytes, r.ppqn, r.total_ticks, r.initial_bpm, r.events.length], [off, len, ppqn, ticks, bpm, changes]);
    assert.ok(Math.abs(r.duration_s - secs) < 0.00051);
  }
  for (const [i, n, tick, bpm] of csv('tempo-changes.csv')) assert.deepEqual(catalog.tempos[i - 1].events[n - 1], { tick, bpm });
});

test('legacy SP200 tempo table and optional LED group data', () => {
  const record = bytes(1, 0, 16, 0, 0, 120, 240, 0, 0, 0, 7, 0xa1, 0x20, 120, 0, 0, 0, 0x0f, 0x42, 0x40);
  const [tempo] = parseTable('tempos', record);
  assert.equal(tempo.initial_bpm, 120); assert.equal(tempo.duration_s, 1.5);
  assert.deepEqual(tempo.events, [{ tick: 120, bpm: 60 }]);
  assert.throws(() => parseTable('tempos', record.slice(0, -1)));
  const cfg = parseTable('config', encode('[LIGHT]\nLT_MAX=2\nalpha={3,4}\nbeta={2}\nLT_CN={亮,暗}\n'));
  assert.deepEqual(cfg.LIGHT.LT_MAX, [[], [3, 4], [2]]); assert.deepEqual(cfg.LIGHT.LT_CN, ['亮', '暗']);
});

function mockPiano({ badEnd = false, silent = false, legacy = false, withResponse = false } = {}) {
  const log = [], starts = [], snapshot = new Uint8Array(48);
  let active, segment, sentBad, sendToApp, writes = 0;
  const tables = { voices: encode('$VOC_GRP00$Piano$钢琴\n1$A$甲'), rhythms: encode('$STY_GRP00$Beat$节奏\n1$A$甲'), songs: encode('$SNG_GRP00$Song$歌曲\n1$1$A$甲'), tempos: bytes(255, 255, 0, 0), config: encode('[VOICE_CFG]\nV_MAX_NB=1') };
  const info = () => Array.from({ length: 5 }, (_, i) => TABLES.find(x => x.index === i));
  const sizes = () => nibbleGroup(info().map(t => legacy ? tables[t.key].length : Math.ceil(tables[t.key].length / 2)));
  const sums = () => nibbleGroup(info().map(t => sum16(tables[t.key])));
  let manifestAttempts = 0;
  function send(main, sub, data) { sendToApp(sysex(main, sub, data)); }
  function chunk(ack) {
    const chunks = active.chunks;
    const current = chunks[segment];
    const sum = sum16(current);
    send(0x41, active.sub + 8, [0, 0, 0, 0, ...current, ...nibbles(sum + (ack ? 0 : 1))]);
  }
  function fromApp(bytes) {
    const { main, sub, data } = parseSysex(bytes);
    log.push([main, sub, ...data]);
    if (silent) return;
    if (main === 0 && sub === 6) send(0x40, 6, [4, 65, 66, 67, 0, 0, 0, 0, 1, 2, 3, 4]);
    if (main === 1 && sub === 0x20) {
      const group = sizes(); if (!manifestAttempts++) group[20] ^= 1;
      send(0x40, 8, [0x63, 0x36]); send(0x41, legacy ? 0x20 : 0x28, legacy ? group : [...group, ...sums()]);
    }
    if (main === 1 && TABLES.some(t => t.sub === sub)) {
      if (data[0] === 0) {
        const raw = tables[TABLES.find(x => x.sub === sub).key];
        const p = pack(raw); active = { sub, sum: sum16(p), chunks: [p.slice(0, 2), p.slice(2)] };
        starts.push(sub); segment = 0; chunk(sentBad); sentBad = true;
      } else if (data[0] === 0x11) chunk(true);
      else if (++segment < active.chunks.length) chunk(true);
      else send(0x41, 0x30, nibbles(active.sum + Number(badEnd)));
    }
    if (main === 1 && sub === 0x11) send(0x41, sub, snapshot);
    if (main === 1 && sub === 0x12) send(0x41, sub, [3, 16, 33, 0]);
    if (main === 2 && sub === 0x12) send(0x42, sub, data);
  }
  const input = Object.assign(new EventTarget(), { id: 'in', name: 'Piano In', state: 'connected', open() {}, close() {} });
  const output = Object.assign(new EventTarget(), { id: 'out', name: 'Piano Out', state: 'connected', open() {}, close() {}, send: fromApp });
  const access = Object.assign(new EventTarget(), { inputs: new Map([['in', input]]), outputs: new Map([['out', output]]), sysexEnabled: true });
  const io = new EventTarget(), device = new EventTarget();
  const decodeOutgoing = createBleDecoder(fromApp);
  io.properties = withResponse ? { write: true } : { writeWithoutResponse: true };
  let notifications = false;
  io.startNotifications = async () => { notifications = true; };
  io[withResponse ? 'writeValueWithResponse' : 'writeValueWithoutResponse'] = async bytes => {
    assert.ok(notifications); assert.equal(writes++, 0); await Promise.resolve(); decodeOutgoing(bytes); --writes;
  };
  const gatt = { connected: false, async connect() { this.connected = true; return this; }, disconnect() { this.connected = false; }, async getPrimaryService(uuid) {
    assert.equal(uuid, '03b80e5a-ede8-4b33-a751-6ce34ec4c700'); return { async getCharacteristic(id) { assert.equal(id, '7772e5db-3868-4112-a1a9-f2669d106bf3'); return io; } };
  } };
  Object.assign(device, { gatt, id: 'piano-browser-id', name: 'Piano' });
  const sendBluetooth = bytes => {
    for (const p of blePackets(bytes)) {
      const v = new Uint8Array(p.length + 4); v.set(p, 2); io.value = new DataView(v.buffer, 2, p.length);
      io.dispatchEvent(new Event('characteristicvaluechanged'));
    }
  };
  const nav = {
    async requestMIDIAccess(options) {
      assert.deepEqual(options, { sysex: true });
      sendToApp = data => input.dispatchEvent(Object.assign(new Event('midimessage'), { data }));
      return access;
    },
    bluetooth: {
      async requestDevice(options) {
        assert.ok(options.acceptAllDevices);
        sendToApp = sendBluetooth;
        return device;
      },
      async getDevices() {
        sendToApp = sendBluetooth;
        return [{ id: 'other', name: 'Another Piano' }, device];
      },
    },
  };
  return { nav, log, starts, send, gatt, device, tables, input, access };
}
const ports = { inputId: 'in', outputId: 'out' };
for (const transport of ['usb', 'ble-response', 'ble-no-response']) test(`complete ${transport} handshake, retry, tables, cache reuse and disconnect`, async () => {
  const piano = mockPiano({ withResponse: transport === 'ble-response' }), events = [];
  let resolveTempo;
  const tempoReceived = new Promise(resolve => { resolveTempo = resolve; });
  const device = createPianoDevice({ navigator: piano.nav, packetIntervalMs: 0, timeoutMs: 1000, onEvent(e) {
    events.push(e);
    if (e.type === 'state' && e.patch.rhythmTempo === 140) resolveTempo(e.patch.rhythmTempo);
  } });
  const connect = () => transport === 'usb' ? device.connectMidi(ports) : device.connectBluetooth();
  await assert.rejects(device.send('rhythmTempo', 120));
  if (transport === 'usb') assert.equal((await device.listMidiPorts()).outputs[0].id, 'out');
  const result = await connect();
  assert.equal(result.deviceId, 'ABC_1234');
  assert.equal(result.catalog.voices[0].name_zh, '甲');
  assert.deepEqual(piano.starts, [0x22, 0x23, 0x26, 0x24, 0x21]);
  assert.ok(piano.log.some(v => v.toString() === '1,34,17'));
  assert.ok(piano.log.some(v => v.toString() === '0,8,85,121'));
  assert.deepEqual(piano.log.slice(-3), [[0, 9, 51, 105], [1, 17], [1, 18]]);
  assert.equal(events.at(-1).phase, 'ready');
  await device.send('rhythmTempo', 140);
  assert.equal(await tempoReceived, 140);
  await device.disconnect();
  assert.equal(events.at(-1).phase, 'disconnected');
  const prior = events.length; piano.send(0x42, 0x12, [0, 99]); assert.equal(events.length, prior);
  await connect(); assert.equal(piano.starts.length, 5);
  await device.disconnect();
  piano.tables.config = encode('[VOICE_CFG]\nV_MAX_NB=2');
  await connect(); assert.deepEqual(piano.starts.slice(5), [0x21]);
  if (transport === 'usb') { piano.input.state = 'disconnected'; piano.access.dispatchEvent(new Event('statechange')); }
  else { piano.device.dispatchEvent(new Event('gattserverdisconnected')); assert.equal(piano.gatt.connected, false); }
  assert.equal(events.at(-1).phase, 'disconnected');
});

test('BLE reconnect reuses the successful device in memory and through its saved browser ID', async () => {
  const piano = mockPiano(), events = [];
  let saved, chooserCount = 0;
  const storage = { getItem: () => saved, setItem: (_, value) => { saved = value; } };
  const pick = piano.nav.bluetooth.requestDevice;
  piano.nav.bluetooth.requestDevice = options => { chooserCount++; return pick(options); };
  const create = () => createPianoDevice({ storage, navigator: piano.nav, packetIntervalMs: 0, onEvent: e => events.push(e) });
  const initial = create();
  assert.equal(initial.previousBluetoothName, '');
  await initial.connectBluetooth();
  assert.equal(initial.previousBluetoothName, 'ABC');
  assert.equal(JSON.parse(saved).id, piano.device.id);
  assert.ok(events.some(e => e.phase === 'choosing'));
  assert.ok(events.some(e => e.phase === 'tables' && e.table === 'voices' && e.received > 0));
  assert.ok(events.some(e => e.phase === 'snapshots'));
  piano.device.dispatchEvent(new Event('gattserverdisconnected'));
  assert.equal(events.at(-1).phase, 'disconnected');
  await initial.reconnectBluetooth();
  await initial.disconnect();

  const reloaded = create();
  assert.equal(reloaded.previousBluetoothName, 'ABC');
  assert.equal((await reloaded.reconnectBluetooth()).deviceId, 'ABC_1234');
  await reloaded.disconnect();
  assert.ok(events.some(e => e.phase === 'reconnecting' && e.name === 'ABC'));
  assert.ok(events.some(e => e.phase === 'closing'));
  piano.nav.bluetooth.getDevices = async () => [{ id: 'other', name: 'Another Piano' }];
  await assert.rejects(create().reconnectBluetooth(), /重新选择/);
  assert.equal(chooserCount, 1);
});

test('dismissing the native BLE picker returns to disconnected and allows another selection', async () => {
  const piano = mockPiano(), events = [];
  const pick = piano.nav.bluetooth.requestDevice;
  piano.nav.bluetooth.requestDevice = async () => { throw new DOMException('No device selected', 'NotFoundError'); };
  const device = createPianoDevice({ navigator: piano.nav, packetIntervalMs: 0, onEvent: e => events.push(e) });
  await assert.rejects(device.connectBluetooth(), /未选择蓝牙钢琴/);
  assert.equal(events.at(-1).phase, 'disconnected');
  assert.equal(device.previousBluetoothName, '');
  piano.nav.bluetooth.requestDevice = pick;
  await device.connectBluetooth();
  await device.disconnect();
});

test('checksum failure rejects and leaves the bad table uncached; legacy manifests redownload', async () => {
  const piano = mockPiano({ badEnd: true });
  const cache = { async get() {}, async put() { assert.fail('bad table was cached'); } };
  const device = createPianoDevice({ navigator: piano.nav, cache });
  await assert.rejects(device.connectMidi(ports), /整表校验/);
  const old = mockPiano({ legacy: true });
  const legacyDevice = createPianoDevice({ navigator: old.nav });
  await legacyDevice.connectMidi(ports); await legacyDevice.disconnect();
  await legacyDevice.connectMidi(ports); await legacyDevice.disconnect();
  assert.equal(old.starts.length, 10);
  assert.throws(() => parseManifest(0x28, bytes(...nibbleGroup([0, 1, 2, 3, 4]), 1)));
});

test('timeout, chooser cancellation, pending handshake disconnect and stale session clean-up', async () => {
  const piano = mockPiano({ silent: true });
  const device = createPianoDevice({ navigator: piano.nav, timeoutMs: 20 });
  await assert.rejects(device.connectBluetooth(), /超时/);
  assert.equal(piano.gatt.connected, false);
  const pending = device.connectBluetooth();
  await device.disconnect(); await assert.rejects(pending, /关闭/);
  const cancelled = createPianoDevice({ navigator: { bluetooth: { requestDevice: async () => { throw new Error('已取消选择'); } } } });
  await assert.rejects(cancelled.connectBluetooth(), /取消/);
});
