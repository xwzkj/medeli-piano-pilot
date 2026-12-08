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
      getDevices() { assert.fail('Bluetooth must use the device chooser'); },
    },
  };
  return { nav, log, starts, send, gatt, device, tables, input, access, fromApp, setOutput(fn) { sendToApp = fn; } };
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

test('each BLE connection opens the device chooser, including after a dropped connection', async () => {
  const piano = mockPiano(), events = [];
  let chooserCount = 0;
  const pick = piano.nav.bluetooth.requestDevice;
  piano.nav.bluetooth.requestDevice = options => { chooserCount++; return pick(options); };
  const create = () => createPianoDevice({ navigator: piano.nav, packetIntervalMs: 0, onEvent: e => events.push(e) });
  const initial = create();
  await initial.connectBluetooth();
  assert.equal(chooserCount, 1);
  assert.ok(events.some(e => e.phase === 'tables' && e.table === 'voices' && e.received > 0));
  assert.ok(events.some(e => e.phase === 'snapshots'));
  piano.device.dispatchEvent(new Event('gattserverdisconnected'));
  assert.equal(events.at(-1).phase, 'disconnected');
  await initial.connectBluetooth();
  assert.equal(chooserCount, 2);
  await initial.disconnect();
  assert.ok(events.some(e => e.phase === 'closing'));

  const reloaded = create();
  assert.equal((await reloaded.connectBluetooth()).deviceId, 'ABC_1234');
  await reloaded.disconnect();
  assert.equal(chooserCount, 3);
  assert.equal(events.filter(e => e.phase === 'choosing').length, 3);
});

test('dismissing the native BLE picker returns to disconnected and allows another selection', async () => {
  const piano = mockPiano(), events = [];
  const pick = piano.nav.bluetooth.requestDevice;
  piano.nav.bluetooth.requestDevice = async () => { throw new DOMException('No device selected', 'NotFoundError'); };
  const device = createPianoDevice({ navigator: piano.nav, packetIntervalMs: 0, onEvent: e => events.push(e) });
  await assert.rejects(device.connectBluetooth(), /未选择蓝牙钢琴/);
  assert.equal(events.at(-1).phase, 'disconnected');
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

const flush = () => new Promise(resolve => setImmediate(resolve));
function mockAndroid(launch, { usb = false } = {}) {
  const piano = mockPiano(), events = [], starts = [], cancels = [], remembers = [], writes = [];
  const selections = [], rescans = [];
  const host = { document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) };
  const base64 = packet => Buffer.from(packet).toString('base64');
  const portList = { inputs: [{ id: 'key-in', name: 'Keys', manufacturer: 'Maker' }], outputs: [{ id: 'key-out', name: 'Keys' }] };
  let decode, holdSnapshot, releaseSnapshot, deferWrite;
  function emit(id, type, extras, isUsb = false) {
    host[isUsb ? '__pianoPilotUsbMidiEvent' : '__pianoPilotBleEvent']({ id, type, ...extras });
  }
  function write(id, writeId, data, isUsb = false) {
    writes.push({ id, writeId });
    const process = () => {
      emit(id, 'write', { writeId }, isUsb);
      if (isUsb) piano.fromApp(Buffer.from(data, 'base64'));
      else decode(Buffer.from(data, 'base64'));
    };
    if (deferWrite) deferWrite({ id, writeId, process });
    else process();
  }
  host.PianoPilotAndroid = {
    getLaunch() { return JSON.stringify(launch); },
    start(id, mode, name, serviceUUID) { starts.push({ id, mode, name, serviceUUID }); },
    selectBluetooth(id, address) { selections.push({ id, address }); },
    rescanBluetooth(id) { rescans.push(id); },
    cancel(id) { cancels.push(id); emit(id, 'cancelled'); },
    remember(id) { remembers.push(id); },
    write,
    ...usb && {
      listUsbMidiPorts: () => JSON.stringify(portList),
      startUsbMidi(id, inputId, outputId) { starts.push({ id, mode: 'usb', inputId, outputId }); },
      writeUsbMidi(id, writeId, data) { write(id, writeId, data, true); },
      cancelUsbMidi(id) { cancels.push(id); },
    },
  };
  const device = createPianoDevice({ host, timeoutMs: 7000, packetIntervalMs: 0, onEvent: e => events.push(e) });
  function ready({ id, mode } = starts.at(-1)) {
    decode = createBleDecoder(piano.fromApp);
    piano.setOutput(frame => {
      const send = () => {
        if (mode === 'usb') {
          emit(id, 'packet', { data: base64(bytes(0x90, 60, 127, ...frame.slice(0, 4))) }, true);
          emit(id, 'packet', { data: base64(bytes(0xf8, ...frame.slice(4))) }, true);
        } else {
          for (const packet of blePackets(frame)) emit(id, 'packet', { data: base64(packet) });
        }
      };
      if (holdSnapshot && frame[5] === 0x41 && frame[6] === 0x12) releaseSnapshot = send;
      else send();
    });
    emit(id, 'ready', { name: 'Piano' }, mode === 'usb');
  }
  return { host, device, starts, cancels, remembers, writes, selections, rescans, events, emit, ready, portList, log: piano.log,
    holdSnapshot: () => { holdSnapshot = true; },
    releaseSnapshot: () => releaseSnapshot(),
    deferWrite: fn => { deferWrite = fn; },
  };
}

test('Android picker has its own setup budget and persists the BLE address only after full sync', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = mockAndroid({ name: '', saved: false });
  app.device.attachAndroid();
  assert.equal(app.device.isAndroid, true);
  assert.equal(app.device.hasUsb, false);
  assert.deepEqual(app.starts, []);
  const connecting = app.device.connectBluetooth();
  const { id, mode, name, serviceUUID } = app.starts[0];
  assert.deepEqual([mode, name, serviceUUID], ['pick', '', '03b80e5a-ede8-4b33-a751-6ce34ec4c700']);
  t.mock.timers.tick(60_000);
  assert.equal(app.events.at(-1).phase, 'choosing');
  app.emit(id, 'connecting', { name: 'Piano' });
  t.mock.timers.tick(8000);
  assert.equal(app.events.at(-1).phase, 'connecting');
  assert.deepEqual(app.writes, []);
  app.holdSnapshot();
  app.ready();
  await flush();
  assert.equal(app.events.findLast(event => event.type === 'status').phase, 'snapshots');
  assert.deepEqual(app.remembers, []);
  app.releaseSnapshot();
  assert.equal((await connecting).deviceId, 'ABC_1234');
  assert.deepEqual(app.remembers, [id]);
  assert.ok(app.events.some(event => event.phase === 'tables' && event.table === 'voices' && event.received));
  assert.deepEqual(app.log.slice(-3), [[0, 9, 51, 105], [1, 17], [1, 18]]);

  let writing;
  app.deferWrite(write => { writing = write; });
  const command = app.device.send('rhythmTempo', 140);
  const rejected = assert.rejects(command, /蓝牙已断开/);
  await flush();
  app.emit(id, 'write', { writeId: 'stale', error: 'wrong write' });
  app.emit(id, 'lost', { message: '蓝牙已断开' });
  await rejected;
  writing.process();
  assert.equal(app.events.at(-1).phase, 'reconnecting');
  app.device.detachAndroid();
});

test('Android web picker reports candidates, refreshes, and selects only from the current scan', async () => {
  const app = mockAndroid({ name: '', saved: false });
  const events = [];
  const firstAddress = '11:22:33:44:55:66';
  const secondAddress = 'AA:BB:CC:DD:EE:FF';
  app.device.attachAndroid();
  const connecting = app.device.connectBluetooth({ onScan: event => events.push(event) });
  const { id } = app.starts[0];
  app.emit(id, 'scan', { scanning: true });
  app.emit('stale-session', 'candidate', { address: secondAddress, name: 'Stale' });
  app.device.selectBluetoothCandidate(secondAddress);
  app.device.rescanBluetooth();
  assert.deepEqual(app.selections, []);
  assert.deepEqual(app.rescans, []);
  app.emit(id, 'candidate', { address: firstAddress, name: 'First piano' });
  app.emit(id, 'scan', { scanning: false });
  assert.deepEqual(events, [
    { type: 'scan', scanning: true },
    { type: 'candidate', address: firstAddress, name: 'First piano' },
    { type: 'scan', scanning: false },
  ]);
  app.device.rescanBluetooth();
  assert.deepEqual(app.rescans, [id]);
  app.emit(id, 'scan', { scanning: true });
  app.device.selectBluetoothCandidate(firstAddress);
  assert.deepEqual(app.selections, []);
  app.emit(id, 'candidate', { address: secondAddress, name: 'Second piano' });
  app.device.selectBluetoothCandidate(secondAddress);
  assert.deepEqual(app.selections, [{ id, address: secondAddress }]);
  app.emit(id, 'connecting', { name: 'Second piano' });
  app.device.selectBluetoothCandidate(secondAddress);
  assert.equal(app.selections.length, 1);
  app.ready();
  assert.equal((await connecting).deviceId, 'ABC_1234');
  app.device.detachAndroid();
});

test('Android web picker cancellation closes the session and the protocol timer starts at native readiness', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = mockAndroid({ name: '', saved: false });
  app.device.attachAndroid();
  const picking = app.device.connectBluetooth();
  const first = app.starts[0];
  await app.device.disconnect();
  await assert.rejects(picking, { name: 'AbortError' });
  assert.equal(app.events.at(-1).phase, 'disconnected');
  app.emit(first.id, 'candidate', { address: 'AA:BB:CC:DD:EE:FF', name: 'Stale' });
  app.device.selectBluetoothCandidate('AA:BB:CC:DD:EE:FF');
  assert.deepEqual(app.selections, []);

  const connecting = app.device.connectBluetooth();
  const { id } = app.starts.at(-1);
  app.emit(id, 'connecting', { name: 'Silent piano' });
  t.mock.timers.tick(25000);
  assert.equal(app.events.at(-1).phase, 'connecting');
  app.deferWrite(() => {});
  app.ready();
  await flush();
  t.mock.timers.tick(6999);
  assert.equal(app.events.at(-1).phase, 'handshake');
  const timeout = assert.rejects(connecting, /等待钢琴响应超时/);
  t.mock.timers.tick(1);
  await timeout;
  assert.deepEqual(app.remembers, []);
  assert.deepEqual(app.cancels, [first.id, id]);
  app.device.detachAndroid();
});

test('Android NFC preempts current sessions, ignores late IDs, and saved retry stops after disconnect', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = mockAndroid({ name: 'NFC first', saved: true });
  app.device.attachAndroid();
  const initial = app.starts[0];
  assert.deepEqual([initial.mode, initial.name], ['name', 'NFC first']);
  app.host.__pianoPilotLaunch('Next piano');
  const next = app.starts[1];
  assert.deepEqual([next.mode, next.name, ...app.cancels], ['name', 'Next piano', initial.id]);
  app.emit(initial.id, 'ready', { name: 'Old piano' });
  app.emit(initial.id, 'error', { message: 'stale', retryable: true });
  assert.equal(app.events.at(-1).phase, 'scanning');
  app.ready();
  await flush();
  assert.equal(app.events.at(-1).phase, 'ready');

  app.host.__pianoPilotLaunch('Superseded');
  app.host.__pianoPilotLaunch('Last NFC piano');
  await flush();
  assert.deepEqual(app.starts.map(x => [x.mode, x.name]), [['name', 'NFC first'], ['name', 'Next piano'], ['name', 'Last NFC piano']]);
  const latest = app.starts.at(-1);
  app.ready();
  await flush();
  assert.equal(app.events.at(-1).phase, 'ready');
  app.emit(latest.id, 'lost', { message: 'Lost' });
  assert.equal(app.events.at(-1).retryDelay, 1000);
  t.mock.timers.tick(1000);
  assert.deepEqual([app.starts.at(-1).mode, app.starts.at(-1).name], ['saved', '']);
  await app.device.disconnect();
  app.host.__pianoPilotForeground();
  t.mock.timers.tick(120_000);
  assert.equal(app.starts.length, 4);
  assert.equal(app.events.at(-1).phase, 'disconnected');
  app.device.detachAndroid();
});

test('Android saved retries are capped, pause in background, and resume once with terminal errors surfaced', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = mockAndroid({ name: '', saved: true, foreground: false });
  app.device.attachAndroid();
  assert.deepEqual(app.starts, []);
  assert.equal(app.events.at(-1).paused, true);
  app.host.__pianoPilotForeground();
  app.host.__pianoPilotForeground();
  assert.equal(app.starts.length, 1);
  for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
    app.emit(app.starts.at(-1).id, 'error', { retryable: true, message: 'Outside range' });
    await flush();
    assert.equal(app.events.at(-1).retryDelay, delay);
    const count = app.starts.length;
    t.mock.timers.tick(delay - 1);
    assert.equal(app.starts.length, count);
    t.mock.timers.tick(1);
    assert.equal(app.starts.length, count + 1);
  }
  app.emit(app.starts.at(-1).id, 'error', { retryable: true, message: 'Outside range' });
  await flush();
  app.host.__pianoPilotBackground();
  app.host.document.visibilityState = 'hidden';
  app.host.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(app.events.at(-1).paused, true);
  t.mock.timers.tick(120_000);
  assert.equal(app.starts.length, 8);
  app.host.__pianoPilotForeground();
  app.host.document.visibilityState = 'visible';
  app.host.document.dispatchEvent(new Event('visibilitychange'));
  app.host.__pianoPilotForeground();
  assert.equal(app.starts.length, 9);
  app.emit(app.starts.at(-1).id, 'error', { retryable: false, message: 'No permission' });
  await flush();
  assert.equal(app.events.at(-1).message, 'No permission');
  assert.equal(app.events.at(-1).phase, 'error');
  app.host.__pianoPilotForeground();
  t.mock.timers.tick(120_000);
  assert.equal(app.starts.length, 9);
  app.device.detachAndroid();
});

test('Android USB uses raw fragmented MIDI through full sync and can be superseded by NFC', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = mockAndroid({ name: '', saved: true }, { usb: true });
  app.device.attachAndroid();
  assert.equal(app.device.hasUsb, true);
  assert.deepEqual(await app.device.listMidiPorts(), app.portList);
  const ble = app.starts[0];
  const connect = app.device.connectMidi({ inputId: 'key-in', outputId: 'key-out' });
  const { mode, id, inputId, outputId } = app.starts[1];
  assert.deepEqual([mode, inputId, outputId], ['usb', 'key-in', 'key-out']);
  assert.deepEqual(app.cancels, [ble.id]);
  app.emit(ble.id, 'lost', { message: 'stale BLE' });
  app.ready();
  assert.equal((await connect).deviceId, 'ABC_1234');
  assert.deepEqual(app.remembers, []);
  await app.device.send('rhythmTempo', 140);
  app.emit(id, 'lost', { message: 'USB removed' }, true);
  assert.equal(app.events.at(-1).message, 'USB removed');
  app.host.__pianoPilotForeground();
  t.mock.timers.tick(120_000);
  assert.equal(app.starts.length, 2);

  const again = app.device.connectMidi({ inputId: 'key-in', outputId: 'key-out' });
  const secondUsb = app.starts.at(-1);
  app.ready();
  await again;
  app.host.__pianoPilotLaunch('NFC');
  await flush();
  assert.deepEqual(app.cancels, [ble.id, secondUsb.id]);
  assert.deepEqual([app.starts.at(-1).mode, app.starts.at(-1).name], ['name', 'NFC']);
  app.device.detachAndroid();
});
