import { MIDI_SERVICE, createBleWriter } from './transports.js';
import { createBleDecoder, createMidiSysexDecoder } from './wire.js';

const idPrefix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
let nextId = 0;
const toBase64 = bytes => btoa(String.fromCharCode(...bytes));
const fromBase64 = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
const cancelled = (message = '连接已取消') => new DOMException(message, 'AbortError');

function createTransport(native, writeTimeoutMs, usb = false) {
  const label = usb ? 'USB MIDI' : '蓝牙 MIDI';
  let receiveEvent, pickerAction;
  return {
    receive: event => receiveEvent?.(event),
    selectCandidate: address => pickerAction?.('select', address),
    rescan: () => pickerAction?.('rescan'),
    open({ mode, name, ports, onScan }, { signal, frame, lost, stage }, interval) {
      const id = `${idPrefix}-${++nextId}`;
      let pendingWrite, nextWrite = 0, closed = false, ready = false, rejectOpen;
      let scanning = true;
      const candidates = mode === 'pick' ? new Set() : null;
      const decode = usb ? createMidiSysexDecoder(frame) : createBleDecoder(frame);
      function close(error = cancelled(), notifyNative = true) {
        if (closed) return;
        closed = true;
        if (receiveEvent === receive) {
          receiveEvent = undefined;
          pickerAction = undefined;
        }
        signal.removeEventListener('abort', abort);
        pendingWrite?.finish(error);
        rejectOpen(error);
        if (notifyNative) {
          try {
            if (usb) native.cancelUsbMidi(id);
            else native.cancel(id);
          } catch { /* local cleanup is already complete */ }
        }
      }
      const abort = () => close();
      function writePacket(packet) {
        if (closed || signal.aborted) throw cancelled();
        return new Promise((resolve, reject) => {
          const writeId = String(++nextWrite);
          const finish = error => {
            clearTimeout(timer);
            pendingWrite = undefined;
            if (error) reject(error);
            else resolve();
          };
          const timer = setTimeout(() => finish(new Error(`向钢琴写入 ${label} 超时，请检查连接。`)), writeTimeoutMs);
          pendingWrite = { writeId, finish };
          try {
            const data = toBase64(packet);
            if (usb) native.writeUsbMidi(id, writeId, data);
            else native.write(id, writeId, data);
          } catch (error) { finish(error); }
        });
      }
      let resolveOpen;
      const opened = new Promise((resolve, reject) => { resolveOpen = resolve; rejectOpen = reject; });
      function receive(event) {
        if (event?.id !== id || closed) return;
        switch (event.type) {
          case 'scan':
            if (!pickerAction || typeof event.scanning !== 'boolean') break;
            scanning = event.scanning;
            if (scanning) candidates.clear();
            onScan?.({ type: 'scan', scanning });
            break;
          case 'candidate':
            if (!pickerAction || !scanning || typeof event.address !== 'string' || typeof event.name !== 'string') break;
            candidates.add(event.address);
            onScan?.({ type: 'candidate', address: event.address, name: event.name });
            break;
          case 'connecting':
            pickerAction = undefined;
            if (!ready) stage('connecting', { name: event.name });
            break;
          case 'ready':
            if (ready) break;
            pickerAction = undefined;
            ready = true;
            resolveOpen({
              name: event.name || name || (usb ? 'USB MIDI 钢琴' : '蓝牙钢琴'),
              close: abort,
              write: usb ? writePacket : createBleWriter(writePacket, signal, interval),
              remember: usb ? undefined : () => { if (!closed && !signal.aborted) native.remember(id); },
            });
            break;
          case 'packet': {
            if (!ready || typeof event.data !== 'string') break;
            let packet;
            try { packet = fromBase64(event.data); } catch { break; }
            decode(packet);
            break;
          }
          case 'write':
            if (pendingWrite?.writeId === event.writeId) pendingWrite.finish(event.error ? new Error(event.error) : undefined);
            break;
          case 'lost':
          case 'error':
          case 'cancelled': {
            const error = event.type === 'cancelled' ? cancelled('未选择蓝牙钢琴，可重新选择附近的设备。') :
              Object.assign(new Error(event.message || `钢琴 ${label} 连接已断开`), { retryable: !usb && (event.type === 'lost' || event.retryable === true) });
            close(error, false);
            // Errors during setup reject the open. After the transport is ready,
            // notify the device even if it is still running its protocol handshake.
            if (ready || event.type === 'lost' || event.type === 'cancelled') lost(error);
            break;
          }
        }
      }
      if (signal.aborted) {
        rejectOpen(cancelled());
        return opened;
      }
      receiveEvent = receive;
      if (candidates) {
        pickerAction = (action, address) => {
          if (action === 'select' && candidates.has(address)) native.selectBluetooth(id, address);
          if (action === 'rescan' && !scanning) native.rescanBluetooth(id);
        };
      }
      signal.addEventListener('abort', abort, { once: true });
      stage(usb ? 'connecting' : mode === 'pick' ? 'choosing' : 'scanning', { name });
      if (!closed) {
        try {
          if (usb) native.startUsbMidi(id, ports.inputId, ports.outputId);
          else native.start(id, mode, name, MIDI_SERVICE);
        } catch (error) {
          close(Object.assign(new Error(error.message || `无法打开 Android ${label} 连接`), { retryable: false }));
        }
      }
      return opened;
    },
  };
}

export function createAndroidConnection(host, { connect, close, status, packetIntervalMs, writeTimeoutMs = 7000 }) {
  const native = host?.PianoPilotAndroid;
  if (!native) return null;

  const transport = createTransport(native, writeTimeoutMs);
  const usbTransport = ['listUsbMidiPorts', 'startUsbMidi', 'writeUsbMidi', 'cancelUsbMidi']
    .every(method => typeof native[method] === 'function') ? createTransport(native, writeTimeoutMs, true) : null;
  let target, timer, attached = false, nativeForeground = true;
  const foreground = () => nativeForeground && host.document?.visibilityState !== 'hidden';
  const clearRetry = () => { clearTimeout(timer); timer = undefined; };
  function begin(current) {
    if (target !== current) return Promise.reject(cancelled());
    current.waiting = undefined;
    const mode = current.remembered ? 'saved' : current.mode;
    const selected = mode === 'usb' ? usbTransport : transport;
    const name = mode === 'name' ? current.name : '';
    return connect(current, mode, callbacks => selected.open({ mode, name, ports: current.ports, onScan: current.onScan }, callbacks, packetIntervalMs));
  }
  function publishRetry() {
    const waiting = target?.waiting;
    if (!waiting) return;
    status({
      phase: 'reconnecting', name: target.name, message: waiting.message,
      paused: !foreground(), retryDelay: waiting.delay, automatic: target.mode === 'saved' || target.remembered === true,
    });
  }
  function schedule(current) {
    clearRetry();
    const waiting = current.waiting;
    if (foreground()) {
      timer = setTimeout(() => {
        timer = undefined;
        if (target === current && current.waiting === waiting && foreground()) begin(current).catch(() => {});
      }, waiting.delay);
    }
  }
  function resume() {
    if (!target?.waiting) return;
    clearRetry();
    if (foreground()) begin(target).catch(() => {});
    else publishRetry();
  }
  async function select(mode, { name = '', ports, onScan } = {}) {
    clearRetry();
    const current = target = { mode, name, ports, onScan, attempts: 0 };
    const closing = close();
    if (closing) await closing;
    if (target !== current) throw cancelled();
    if ((mode === 'name' || mode === 'saved') && !foreground()) {
      current.waiting = { delay: 0 };
      publishRetry();
      return;
    }
    return begin(current);
  }
  function disable() {
    const wasWaiting = !!target?.waiting;
    clearRetry();
    target = undefined;
    return wasWaiting;
  }
  const launch = name => {
    if (typeof name === 'string' && name) select('name', { name }).catch(() => {});
  };
  const show = () => {
    nativeForeground = true;
    resume();
    host.dispatchEvent?.(new Event('pianopilot:foreground'));
  };
  const hide = () => {
    nativeForeground = false;
    resume();
    host.dispatchEvent?.(new Event('pianopilot:background'));
  };
  return {
    pick: ({ onScan } = {}) => select('pick', { onScan }),
    selectCandidate: transport.selectCandidate,
    rescan: transport.rescan,
    hasUsb: !!usbTransport,
    async listMidiPorts() {
      if (!usbTransport) throw new Error('此版本的 Android 应用未提供 USB MIDI');
      const ports = JSON.parse(native.listUsbMidiPorts());
      if (!Array.isArray(ports?.inputs) || !Array.isArray(ports?.outputs)) {
        throw new Error(ports?.message || '无法读取 USB MIDI 端口，请重新连接设备后刷新。');
      }
      return ports;
    },
    connectMidi(ports) {
      if (!usbTransport) return Promise.reject(new Error('此版本的 Android 应用未提供 USB MIDI'));
      if (!ports.inputId || !ports.outputId) return Promise.reject(new Error('请选择钢琴的 MIDI 输入和输出端口'));
      return select('usb', { ports });
    },
    getNfcLinkStatus: typeof native.getNfcLinkStatus === 'function' ? () => {
      try {
        const result = native.getNfcLinkStatus();
        if (result === 'enabled' || result === 'disabled') return result;
      } catch { /* Treat unavailable Android status as unknown. */ }
      return 'unknown';
    } : undefined,
    openLinkSettings: typeof native.openLinkSettings === 'function' ? () => native.openLinkSettings() : undefined,
    disable,
    attach() {
      if (attached) return;
      attached = true;
      host.__pianoPilotBleEvent = transport.receive;
      if (usbTransport) host.__pianoPilotUsbMidiEvent = usbTransport.receive;
      host.__pianoPilotLaunch = launch;
      host.__pianoPilotForeground = show;
      host.__pianoPilotBackground = hide;
      host.document?.addEventListener('visibilitychange', resume);
      try {
        const initial = JSON.parse(native.getLaunch());
        if (typeof initial.foreground === 'boolean') nativeForeground = initial.foreground;
        if (typeof initial.name === 'string' && initial.name) launch(initial.name);
        else if (initial.saved === true) select('saved').catch(() => {});
      } catch {
        status({ phase: 'error', message: '无法读取 Android 蓝牙连接设置，可手动选择钢琴。' });
      }
    },
    detach() {
      attached = false;
      disable();
      host.document?.removeEventListener('visibilitychange', resume);
      if (host.__pianoPilotBleEvent === transport.receive) delete host.__pianoPilotBleEvent;
      if (usbTransport && host.__pianoPilotUsbMidiEvent === usbTransport.receive) delete host.__pianoPilotUsbMidiEvent;
      if (host.__pianoPilotLaunch === launch) delete host.__pianoPilotLaunch;
      if (host.__pianoPilotForeground === show) delete host.__pianoPilotForeground;
      if (host.__pianoPilotBackground === hide) delete host.__pianoPilotBackground;
    },
    ready(current, name, remember) {
      if (target !== current) return;
      current.name = name;
      current.attempts = 0;
      try { remember(); current.remembered = true; }
      catch { /* Keep the live link even if Android cannot save this piano. */ }
    },
    ended(current, error) {
      if (target !== current || !error || error.name === 'AbortError' || error.retryable === false ||
          (!current.remembered && current.mode !== 'saved')) return false;
      const delay = Math.min(1000 * 2 ** current.attempts++, 30000);
      current.waiting = { delay, message: error.message };
      schedule(current);
      return true;
    },
    publishRetry,
  };
}
