export const MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const MIDI_IO = '7772e5db-3868-4112-a1a9-f2669d106bf3';
import { blePackets, createBleDecoder } from './wire.js';

function check(signal) {
  if (signal.aborted) throw new Error('连接已取消');
}

const openingBluetooth = new WeakMap();

export async function openBluetooth(nav, { namePrefix, serviceUUID = MIDI_SERVICE, previous } = {}, { signal, frame, lost, stage }, interval) {
  const bluetooth = nav?.bluetooth;
  if (!bluetooth?.requestDevice) throw new Error('此浏览器或当前页面未提供 Web Bluetooth。请使用支持该功能的浏览器并通过 HTTPS 或 localhost 打开。');
  let device;
  if (previous) {
    serviceUUID = previous.serviceUUID || MIDI_SERVICE;
    stage('reconnecting', { name: previous.name });
    device = previous.device;
    if (!device && bluetooth.getDevices) {
      const granted = await bluetooth.getDevices();
      device = granted.find(item => item.id === previous.id);
    }
    if (!device) throw new Error('无法重用上次的蓝牙授权，请重新选择附近的钢琴。');
  } else {
    stage('choosing');
    const options = namePrefix ? { filters: [{ namePrefix }] } : { acceptAllDevices: true };
    try {
      device = await bluetooth.requestDevice({ ...options, optionalServices: [serviceUUID] });
    } catch (error) {
      if (error.name === 'NotFoundError') return null;
      throw error;
    }
  }
  check(signal);
  const name = device.name || previous?.name || '蓝牙钢琴';
  stage('connecting', { name });
  // Let an aborted GATT open finish cleaning up before reopening the same handle.
  const pending = openingBluetooth.get(device);
  const opened = (async () => {
    if (pending) await pending.catch(() => {});
    check(signal);
    return openGatt(device, serviceUUID, name, { signal, frame, lost }, interval);
  })();
  openingBluetooth.set(device, opened);
  try { return await opened; }
  finally { if (openingBluetooth.get(device) === opened) openingBluetooth.delete(device); }
}

async function openGatt(device, serviceUUID, name, { signal, frame, lost }, interval) {
  let io;
  const receive = createBleDecoder(frame);
  const notification = event => {
    const v = event.target.value;
    receive(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  };
  const disconnected = () => lost(new Error('钢琴蓝牙连接已断开'));
  const close = () => {
    device.removeEventListener('gattserverdisconnected', disconnected);
    io?.removeEventListener('characteristicvaluechanged', notification);
    if (device.gatt?.connected) device.gatt.disconnect();
    signal.removeEventListener('abort', close);
  };
  signal.addEventListener('abort', close, { once: true });
  device.addEventListener('gattserverdisconnected', disconnected);
  try {
    const gatt = await device.gatt.connect(); check(signal);
    const service = await gatt.getPrimaryService(serviceUUID); check(signal);
    io = await service.getCharacteristic(MIDI_IO); check(signal);
    const method = io.properties.writeWithoutResponse ? 'writeValueWithoutResponse' : io.properties.write ? 'writeValueWithResponse' : null;
    if (!method) throw new Error('钢琴 MIDI 特征未开放写入');
    const write = io[method] || io.writeValue;
    if (typeof write !== 'function') throw new Error('浏览器未提供所需的 GATT 写入方法');
    io.addEventListener('characteristicvaluechanged', notification);
    await io.startNotifications(); check(signal);
    let lastWrite = -Infinity;
    return { name, bluetooth: { device, id: device.id, name, serviceUUID }, close, async write(frame) {
      for (const packet of blePackets(frame)) {
        const wait = interval - (performance.now() - lastWrite);
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        check(signal);
        lastWrite = performance.now();
        await write.call(io, packet);
      }
    } };
  } catch (error) {
    close();
    if (error.name === 'NotFoundError') throw new Error('此设备未提供所选的蓝牙 MIDI 服务，请开启钢琴的蓝牙 MIDI 后重新选择设备。', { cause: error });
    throw error;
  }
}

export async function openMidi(access, { inputId, outputId }, { signal, frame, lost }) {
  check(signal);
  const input = access.inputs.get(inputId), output = access.outputs.get(outputId);
  if (!input || !output || input.state === 'disconnected' || output.state === 'disconnected') throw new Error('请选择钢琴的 MIDI 输入和输出端口');
  if (access.sysexEnabled === false) throw new Error('MIDI SysEx 权限未启用');
  const message = event => { if (event.data?.[0] === 0xf0) frame(new Uint8Array(event.data)); };
  const statechange = () => { if (input.state === 'disconnected' || output.state === 'disconnected') lost(new Error('钢琴 MIDI 端口已断开')); };
  const close = () => {
    input.removeEventListener('midimessage', message);
    access.removeEventListener('statechange', statechange);
    signal.removeEventListener('abort', close);
    for (const port of [input, output]) Promise.resolve(port.close()).catch(() => {});
  };
  signal.addEventListener('abort', close, { once: true });
  access.addEventListener('statechange', statechange);
  input.addEventListener('midimessage', message);
  try {
    await input.open(); check(signal);
    await output.open(); check(signal);
    return { name: input.name || output.name || 'MIDI 钢琴', close, write(bytes) { check(signal); output.send(bytes); } };
  } catch (error) { close(); throw error; }
}
