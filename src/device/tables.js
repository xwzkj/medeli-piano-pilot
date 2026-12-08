// Catalogs are device-owned data. Preserve device IDs and localized titles exactly.
const textDecoder = new TextDecoder('utf-8', { fatal: true });
const lines = bytes => textDecoder.decode(bytes).replace(/\0+$/, '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith(';') && !s.startsWith('#'));
const scalar = s => /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) ? Number(s) : s;

export function parseConfig(bytes) {
  const config = Object.create(null);
  let section;
  const rows = lines(bytes);
  for (let row = 0; row < rows.length; row++) {
    const line = rows[row];
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) { section = config[header[1]] = Object.create(null); continue; }
    const i = line.indexOf('=');
    if (!section || i < 1) throw new Error('设备配置表格式错误');
    const value = line.slice(i + 1).trim();
    const key = line.slice(0, i).trim();
    if (key === 'LT_MAX') {
      const count = Number(value);
      if (!Number.isInteger(count) || count < 0 || row + count >= rows.length) throw new Error('灯光主题分组数无效');
      const groups = [[]];
      for (let n = 0; n < count; n++) {
        const match = /^[^=]+=\s*\{([^}]*)\}$/.exec(rows[++row]);
        if (!match) throw new Error('灯光主题分组格式错误');
        const ids = match[1].trim() ? match[1].split(',').map(s => scalar(s.trim())) : [];
        if (!ids.every(Number.isInteger)) throw new Error('灯光主题索引无效');
        groups.push(ids);
      }
      section[key] = groups;
    } else if (/^\{.*\}$/.test(value)) {
      const items = value.slice(1, -1).split(',').map(s => scalar(s.trim()));
      section[key] = key === 'G_XPOSE' ? items.map(n => n - 12) : items;
    } else section[key] = scalar(value);
  }
  if (!section) throw new Error('设备配置表为空');
  return config;
}

export function parseList(bytes, kind) {
  const result = [];
  const seen = new Set();
  let group;
  let index = -1;
  for (const line of lines(bytes)) {
    const values = line.split('$').map(s => s.trim());
    if (!values[0] && values[1]) {
      const [, key, en, zh] = values;
      const suffix = /GRP(\d+)$/i.exec(key);
      index++;
      group = { group: key, groupIndex: suffix ? Number(suffix[1]) : index, group_en: en || key, group_zh: zh || en || key };
      continue;
    }
    const song = kind === 'songs';
    const id = Number(values[0]), name = values[song ? 2 : 1];
    if (!group || !name || !Number.isInteger(id) || id < 1 || id > 16383 || seen.has(id)) throw new Error(`设备 ${kind} 目录条目错误`);
    seen.add(id);
    const item = { ...group, id, name_en: name, name_zh: values[song ? 3 : 2] || name };
    if (song) {
      item.tempo_idx = Number(values[1]);
      if (!Number.isInteger(item.tempo_idx) || item.tempo_idx < 0) throw new Error('曲速索引错误');
    }
    result.push(item);
  }
  return result;
}

export function parseTempos(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const modern = view.getUint16(0) === 0xffff;
  const count = view.getUint16(modern ? 2 : 0, true);
  const records = [];
  let p = modern ? 4 : 2;
  for (let index = 1; index <= count; index++) {
    const offset = p;
    const size = view.getUint16(p, true);
    p += 2;
    const end = p + size;
    if (end > bytes.length || size < (modern ? 8 : 9) || (!modern && (size - 9) % 7)) throw new Error('曲速记录长度错误');
    const ppqn = view.getUint16(p);
    const total = view.getUint32(p + 2, true);
    p += 6;
    const readTempo = () => {
      const micros = bytes[p++] * 65536 + bytes[p++] * 256 + bytes[p++];
      if (!micros) throw new Error('曲速值为零');
      return 60000000 / micros;
    };
    let bpm;
    if (modern) { bpm = view.getUint16(p); p += 2; } else bpm = readTempo();
    if (!ppqn || !bpm) throw new Error('曲速表头无效');
    const initial = bpm;
    const events = [];
    let tick = 0, seconds = 0;
    const duration = ticks => ticks * (modern ? Math.floor(60000000 / bpm) : Math.round(60000000 / bpm)) / (ppqn * 1000000);
    while (p < end) {
      let nextTick, nextBpm;
      if (modern) {
        let delta = 0, octet;
        do {
          if (p >= end || delta > 0x1ffffff) throw new Error('曲速表 tick 溢出');
          octet = bytes[p++]; delta = delta * 128 + (octet & 127);
        } while (octet & 128);
        nextTick = tick + delta;
        if (p >= end) throw new Error('曲速事件被截断');
        const b = bytes[p++];
        if (b & 128) nextBpm = bpm + (b & 63) * ((b & 64) ? -1 : 1);
        else {
          if (p >= end) throw new Error('曲速值被截断');
          nextBpm = b * 256 + bytes[p++];
        }
      } else {
        nextTick = view.getUint32(p, true); p += 4;
        nextBpm = readTempo();
      }
      if (nextBpm <= 0 || nextTick < tick || nextTick > total) throw new Error('曲速事件超出范围');
      seconds += duration(nextTick - tick);
      tick = nextTick; bpm = nextBpm; events.push({ tick, bpm });
    }
    records.push({ tempo_idx: index, ppqn, total_ticks: total, initial_bpm: initial, duration_s: seconds + duration(total - tick), events, offset, payload_bytes: size });
  }
  // A firmware image may align the binary table to a word boundary.
  if (bytes.subarray(p).some(b => b !== 0 && b !== 255)) throw new Error('曲速表尾部多出数据');
  return records;
}

export function parseTable(kind, bytes) {
  if (kind === 'config') return parseConfig(bytes);
  if (kind === 'tempos') return parseTempos(bytes);
  return parseList(bytes, kind);
}

export const TABLES = [
  { key: 'voices', sub: 0x22, index: 1 }, { key: 'rhythms', sub: 0x23, index: 2 }, { key: 'tempos', sub: 0x26, index: 4 },
  { key: 'songs', sub: 0x24, index: 3 }, { key: 'config', sub: 0x21, index: 0 },
];
export function sum16(bytes) { return bytes.reduce((a, b) => (a + b) & 65535, 0); }
export function nibbles(bytes, p, count) {
  if (p + count > bytes.length) throw new Error('校验字段过短');
  let v = 0;
  for (let i = 0; i < count; i++) v = v * 16 + (bytes[p + i] & 15);
  return v;
}
export function parseManifest(sub, data) {
  const group = p => {
    if (p + 22 > data.length || sum16(data.subarray(p, p + 20)) !== nibbles(data, p + 20, 2)) throw new Error('设备资源清单校验失败');
    return Array.from({ length: 5 }, (_, i) => nibbles(data, p + i * 4, 4));
  };
  const lengths = group(0).map(n => n * (sub === 0x28 ? 2 : 1));
  const checks = sub === 0x28 && data.length > 22 ? group(22) : [];
  return TABLES.map(table => ({ ...table, length: lengths[table.index], checksum: checks[table.index] }));
}
export function unpackTable(packed) {
  const out = new Uint8Array(Math.floor(packed.length * 7 / 8));
  let bits = 0, count = 0, pos = 0;
  for (const b of packed) {
    if (b > 127) throw new Error('表数据超出 7 位');
    bits |= b << count; count += 7;
    if (count >= 8) { out[pos++] = bits & 255; bits >>>= 8; count -= 8; }
  }
  return out;
}
