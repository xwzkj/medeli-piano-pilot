import { parseNotification, encodeCommand } from './commands.js';
import { parseSysex, sysex } from './wire.js';
import { nibbles, parseManifest, parseTable, sum16, unpackTable } from './tables.js';
import { openBluetooth, openMidi } from './transports.js';
import { createTableCache } from './cache.js';

export { encodeCommand, encodeFavourite, parseSnapshot, parseNotification } from './commands.js';
export { sysex, parseSysex, blePackets, createBleDecoder } from './wire.js';
export { parseTable, parseManifest, unpackTable } from './tables.js';
export { MIDI_SERVICE, MIDI_IO } from './transports.js';

function identity(d) {
  const n = d[0];
  if (!n || n + 8 > d.length) return null;
  const name = new TextDecoder().decode(d.slice(1, n));
  return { name, deviceId: `${name}_${Array.from(d.slice(n + 4, n + 8)).join('')}` };
}

const LAST_BLUETOOTH_KEY = 'piano-pilot:bluetooth:1';

// Per-session promises, TX queue, timers and transport listeners never cross reconnects.
export function createPianoDevice({ onEvent = () => {}, navigator: nav = globalThis.navigator, storage, cache = createTableCache(), timeoutMs = 7000, packetIntervalMs = 50 } = {}) {
  let session, midiAccess, previousBluetooth;
  try {
    const saved = JSON.parse((storage ?? globalThis.localStorage)?.getItem(LAST_BLUETOOTH_KEY) ?? 'null');
    if (typeof saved?.id === 'string' && saved.id && typeof saved.name === 'string') previousBluetooth = saved;
  } catch { /* Storage is optional; the same page can still reconnect. */ }

  function rememberBluetooth(s) {
    if (!s.link.bluetooth) return;
    const { id, serviceUUID } = s.link.bluetooth;
    previousBluetooth = { ...s.link.bluetooth, name: s.name };
    try {
      if (id) (storage ?? globalThis.localStorage)?.setItem(LAST_BLUETOOTH_KEY, JSON.stringify({ id, name: s.name, serviceUUID }));
    } catch { /* Keep the browser handle for this page. */ }
  }
  const live = s => session === s;
  function status(s, phase, extra = {}) {
    s.phase = phase;
    onEvent({ type: 'status', phase, name: s.name, deviceId: s.deviceId, ...extra });
  }
  function finish(s, phase, error) {
    if (!live(s)) return;
    session = undefined;
    clearTimeout(s.timer);
    s.controller.abort();
    s.reject(error || new DOMException('连接已关闭', 'AbortError'));
    status(s, phase, error ? { message: error.message } : {});
  }
  function progress(s, message = '等待钢琴响应超时，请确认钢琴已开机后重试。') {
    clearTimeout(s.timer);
    if (s.phase !== 'ready') s.timer = setTimeout(() => finish(s, 'error', new Error(message)), timeoutMs);
  }
  function write(s, bytes) {
    const task = s.tx.then(() => {
      if (!live(s) || !s.link) throw new Error('钢琴已断开');
      return s.link.write(bytes);
    });
    s.tx = task.catch(err => finish(s, 'error', err));
    return task;
  }
  const tx = (s, main, sub, data) => write(s, sysex(main, sub, data));
  async function snapshots(s) {
    await tx(s, 1, 0x11);
    await tx(s, 1, 0x12);
  }
  async function nextTable(s) {
    if (!live(s)) return;
    s.table = s.pending.shift();
    if (s.table) {
      s.chunks = []; s.received = 0; s.sum = 0; s.retries = 0;
      status(s, 'tables', { table: s.table.key, received: 0, total: s.table.length });
      await tx(s, 1, s.table.sub, [0]);
    } else {
      onEvent({ type: 'catalog', catalog: s.catalog });
      status(s, 'snapshots'); progress(s);
      await tx(s, 0, 9, [0x33, 0x69]);
      await snapshots(s);
    }
  }
  async function manifest(s, sub, data) {
    let tables;
    try { tables = parseManifest(sub, data); } catch (error) {
      if (++s.retries > 3) throw error;
      await tx(s, 1, 0x20); return;
    }
    progress(s);
    for (const table of tables) {
      // Without a firmware fingerprint, equal lengths do not establish freshness.
      if (table.checksum !== undefined) {
        const old = await cache.get(s.deviceId, table.key);
        if (!live(s)) return;
        if (old?.checksum === table.checksum && old?.length === table.length && old?.bytes instanceof Uint8Array && sum16(old.bytes) === old.byteSum) {
          try { s.catalog[table.key] = parseTable(table.key, old.bytes); continue; } catch { /* redownload */ }
        }
      }
      s.pending.push(table);
    }
    await nextTable(s);
  }
  async function block(s, data) {
    const packed = data.subarray(4, -4);
    const sum = sum16(packed);
    if (data.length < 9 || sum !== nibbles(data, data.length - 4, 4)) {
      if (++s.retries > 3) throw new Error('琴端连续发送无效资源块');
      await tx(s, 1, s.table.sub, [0x11]); return;
    }
    s.retries = 0;
    progress(s);
    s.received += packed.length;
    if (s.received > 160000) throw new Error('设备资源表过大');
    s.chunks.push(packed); s.sum = (s.sum + sum) & 65535;
    status(s, 'tables', { table: s.table.key, received: s.received, total: s.table.length });
    await tx(s, 1, s.table.sub, [0x10]);
  }
  async function endTable(s, data) {
    if (data.length < 4 || nibbles(data, 0, 4) !== s.sum) throw new Error('设备资源整表校验失败');
    const packed = new Uint8Array(s.received);
    let offset = 0;
    for (const chunk of s.chunks) { packed.set(chunk, offset); offset += chunk.length; }
    const bytes = unpackTable(packed);
    const t = s.table;
    const catalog = parseTable(t.key, bytes);
    s.catalog[t.key] = catalog;
    await cache.put(s.deviceId, t.key, { checksum: t.checksum, length: t.length, byteSum: sum16(bytes), bytes });
    if (!live(s)) return;
    progress(s);
    await nextTable(s);
  }
  async function receive(s, { main, sub, data }) {
    if (!live(s)) return;
    if (main === 0x40 && sub === 6 && s.phase === 'handshake') {
      const id = identity(data);
      if (!id) return;
      Object.assign(s, id);
      status(s, 'tables'); progress(s);
      await tx(s, 1, 0x20); return;
    }
    if (main === 0x41 && s.phase === 'tables') {
      if (!s.table && (sub === 0x20 || sub === 0x28)) { await manifest(s, sub, data); return; }
      if (s.table && (sub === s.table.sub || sub === s.table.sub + 8)) { await block(s, data); return; }
      if (s.table && sub === 0x30) { await endTable(s, data); return; }
    }
    const event = parseNotification(main, sub, data);
    if (event) {
      onEvent(event);
      if (s.phase === 'snapshots' && main === 0x41 && (sub === 0x11 || sub === 0x12)) {
        s.snapshots.add(sub); progress(s);
        if (s.snapshots.size === 2) {
          clearTimeout(s.timer);
          rememberBluetooth(s);
          status(s, 'ready');
          s.resolve({ name: s.name, deviceId: s.deviceId, catalog: s.catalog });
        }
      }
    }
  }
  function start(open) {
    if (session) return Promise.reject(new Error('请先断开当前连接'));
    const s = { controller: new AbortController(), phase: '', snapshots: new Set(), pending: [], catalog: {}, retries: 0, tx: Promise.resolve(), rx: Promise.resolve() };
    session = s;
    const ready = new Promise((resolve, reject) => { s.resolve = resolve; s.reject = reject; });
    const frame = bytes => {
      if (!live(s)) return;
      const parsed = parseSysex(bytes);
      if (!parsed) return;
      // Reply even during IndexedDB reads. write() still preserves whole-frame boundaries.
      if (parsed.main === 0x40 && parsed.sub === 8 && parsed.data[0] === 0x63 && parsed.data[1] === 0x36 && s.link) {
        tx(s, 0, 8, [0x55, 0x79]).catch(() => {}); return;
      }
      s.rx = s.rx.then(() => receive(s, parsed)).catch(err => finish(s, 'error', err));
    };
    const lost = error => finish(s, 'disconnected', error);
    const stage = (phase, { name } = {}) => {
      if (!live(s)) return;
      if (name) s.name = name;
      status(s, phase);
      if (phase !== 'choosing') progress(s, '打开设备连接超时，请确认钢琴已开机且未被其他应用占用后重试。');
    };
    // Invoke immediately so the browser chooser retains user activation.
    open({ signal: s.controller.signal, frame, lost, stage }).then(async link => {
      if (!live(s)) { link?.close(); return; }
      if (!link) { finish(s, 'disconnected', new Error('未选择蓝牙钢琴，可重新选择附近的设备。')); return; }
      s.link = link; s.name = link.name;
      status(s, 'handshake'); progress(s);
      await tx(s, 0, 6, [0x55, 0x79]);
    }).catch(err => finish(s, 'error', err));
    return ready;
  }
  async function midi() {
    if (!nav?.requestMIDIAccess) throw new Error('当前浏览器或页面未提供 Web MIDI');
    return midiAccess || (midiAccess = await nav.requestMIDIAccess({ sysex: true }));
  }
  function connected() {
    if (session?.phase !== 'ready') throw new Error('钢琴尚未同步就绪');
    return session;
  }
  return {
    get previousBluetoothName() { return previousBluetooth?.name || ''; },
    connectBluetooth: (options = {}) => start(callbacks => openBluetooth(nav, options, callbacks, packetIntervalMs)),
    reconnectBluetooth() {
      if (!previousBluetooth) return Promise.reject(new Error('还没有可重连的蓝牙钢琴，请先选择附近的设备。'));
      return start(callbacks => openBluetooth(nav, { previous: previousBluetooth }, callbacks, packetIntervalMs));
    },
    async listMidiPorts() {
      const access = await midi();
      const list = ports => Array.from(ports.values()).filter(p => p.state !== 'disconnected').map(({ id, name, manufacturer }) => ({ id, name, manufacturer }));
      return { inputs: list(access.inputs), outputs: list(access.outputs) };
    },
    connectMidi: (ports = {}) => start(async callbacks => {
      callbacks.stage('connecting');
      return openMidi(await midi(), ports, callbacks);
    }),
    async disconnect() {
      const s = session;
      if (!s || s.phase === 'closing') return;
      if (s.phase === 'ready') {
        status(s, 'closing');
        let timer;
        try { await Promise.race([tx(s, 0, 7, [0x55, 0x79]), new Promise(resolve => { timer = setTimeout(resolve, 300); })]); } catch { /* close regardless */ }
        finally { clearTimeout(timer); }
      }
      finish(s, 'disconnected');
    },
    async send(name, value) { await write(connected(), encodeCommand(name, value)); },
    async sendRaw(main, sub, data = []) { await tx(connected(), main, sub, data); },
    async requestSnapshots() { await snapshots(connected()); },
  };
}
