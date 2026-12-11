package com.wanzii.medelipiano;

import android.app.Activity;
import android.media.midi.MidiDevice;
import android.media.midi.MidiDeviceInfo;
import android.media.midi.MidiDeviceStatus;
import android.media.midi.MidiInputPort;
import android.media.midi.MidiManager;
import android.media.midi.MidiOutputPort;
import android.media.midi.MidiReceiver;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.Closeable;
import java.io.IOException;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Main-thread bridge for Android's byte-stream USB MIDI devices. */
public final class UsbMidi {
    public interface Sink {
        void emit(JSONObject event);
    }

    private static final String EMPTY_PORTS = "{\"inputs\":[],\"outputs\":[]}";
    private static final String DEFAULT_NAME = "USB MIDI 钢琴";
    private static final int MAX_WRITE_BYTES = 64 * 1024;
    private static final long OPEN_TIMEOUT_MS = 10_000;
    private static final long WRITE_TIMEOUT_MS = 5_000;
    private static final ExecutorService IO = Executors.newCachedThreadPool();

    private static final class Port {
        final MidiDeviceInfo device;
        final int number;
        final String name;

        Port(MidiDeviceInfo device, int number, String name) {
            this.device = device;
            this.number = number;
            this.name = name;
        }
    }

    private static final class Session {
        final String id;
        final Port fromPiano;
        final Port toPiano;
        MidiDevice device;
        MidiOutputPort output;
        MidiInputPort input;
        Runnable openTimeout;
        Runnable writeTimeout;

        Session(String id, Port fromPiano, Port toPiano) {
            this.id = id;
            this.fromPiano = fromPiano;
            this.toPiano = toPiano;
        }
    }

    private final Sink sink;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final MidiManager manager;
    private final Map<Integer, MidiDeviceInfo> devices = new LinkedHashMap<>();
    private final Map<String, Port> inputs = new LinkedHashMap<>();
    private final Map<String, Port> outputs = new LinkedHashMap<>();
    private volatile String portSnapshot = EMPTY_PORTS;
    private Session current;
    private boolean registered;
    private boolean destroyed;

    private final MidiManager.DeviceCallback deviceCallback = new MidiManager.DeviceCallback() {
        @Override public void onDeviceAdded(MidiDeviceInfo device) {
            if (destroyed || device.getType() != MidiDeviceInfo.TYPE_USB) return;
            devices.put(device.getId(), device);
            rebuildPorts();
        }

        @Override public void onDeviceRemoved(MidiDeviceInfo device) {
            if (destroyed || device.getType() != MidiDeviceInfo.TYPE_USB) return;
            devices.remove(device.getId());
            rebuildPorts();
            Session s = current;
            if (s != null && s.fromPiano.device.getId() == device.getId()) {
                terminate(s, s.input == null ? "error" : "lost", "USB MIDI 设备已拔出。");
            }
        }

        @Override public void onDeviceStatusChanged(MidiDeviceStatus status) {
            MidiDeviceInfo device = status.getDeviceInfo();
            if (destroyed || !devices.containsKey(device.getId())) return;
            // Open-port counts include our own opens and closes. Removal is reported separately.
            devices.put(device.getId(), device);
            rebuildPorts();
        }
    };

    @SuppressWarnings("deprecation") // The legacy calls enumerate and observe MIDI 1.0 byte streams on API 23+.
    public UsbMidi(Activity activity, Sink sink) {
        this.sink = sink;
        manager = activity.getSystemService(MidiManager.class);
        if (manager != null) {
            try {
                manager.registerDeviceCallback(deviceCallback, main);
                registered = true;
                for (MidiDeviceInfo device : manager.getDevices()) {
                    if (device.getType() == MidiDeviceInfo.TYPE_USB) devices.put(device.getId(), device);
                }
                rebuildPorts();
            } catch (RuntimeException ignored) {
                // A device callback can still populate the snapshot if initial enumeration failed.
            }
        }
    }

    /** Also called from the JavascriptInterface thread. */
    public String listPorts() {
        return portSnapshot;
    }

    private void rebuildPorts() {
        inputs.clear();
        outputs.clear();
        JSONArray inputList = new JSONArray();
        JSONArray outputList = new JSONArray();
        for (MidiDeviceInfo device : devices.values()) {
            String name = deviceName(device);
            String manufacturer = property(device, MidiDeviceInfo.PROPERTY_MANUFACTURER, "");
            for (MidiDeviceInfo.PortInfo info : device.getPorts()) {
                // Android names ports from the MIDI device's perspective, Web MIDI from the app's.
                boolean fromPiano = info.getType() == MidiDeviceInfo.PortInfo.TYPE_OUTPUT;
                int number = info.getPortNumber();
                String id = device.getId() + (fromPiano ? ":in:" : ":out:") + number;
                String portName = info.getName();
                String label = portName == null || portName.isEmpty() || name.equals(portName)
                        ? name : name + " · " + portName;
                (fromPiano ? inputs : outputs).put(id, new Port(device, number, name));
                (fromPiano ? inputList : outputList).put(json("id", id, "name", label, "manufacturer", manufacturer));
            }
        }
        portSnapshot = json("inputs", inputList, "outputs", outputList).toString();
    }

    private static String deviceName(MidiDeviceInfo device) {
        return property(device, MidiDeviceInfo.PROPERTY_NAME,
                property(device, MidiDeviceInfo.PROPERTY_PRODUCT, DEFAULT_NAME));
    }

    private static String property(MidiDeviceInfo device, String key, String fallback) {
        Bundle properties = device.getProperties();
        String value = properties.getString(key);
        return value == null || value.isEmpty() ? fallback : value;
    }

    public void start(String id, String inputId, String outputId) {
        if (destroyed) return;
        if (id == null || id.isEmpty()) {
            emit(id, "error", "message", "缺少 USB MIDI 连接请求标识。");
            return;
        }
        cancel(null);
        Port fromPiano = inputs.get(inputId);
        Port toPiano = outputs.get(outputId);
        if (manager == null || fromPiano == null || toPiano == null) {
            emit(id, "error", "message", "请选择已连接的 USB MIDI 输入和输出端口。");
            return;
        }
        if (fromPiano.device.getId() != toPiano.device.getId()) {
            emit(id, "error", "message", "请选择同一台 USB MIDI 设备的输入和输出端口。");
            return;
        }
        Session s = new Session(id, fromPiano, toPiano);
        current = s;
        s.openTimeout = () -> terminate(s, "error", "打开 USB MIDI 端口超时。");
        main.postDelayed(s.openTimeout, OPEN_TIMEOUT_MS);
        try {
            manager.openDevice(fromPiano.device, device -> onDeviceOpened(s, device), main);
        } catch (RuntimeException e) {
            terminate(s, "error", "无法打开 USB MIDI 设备。");
        }
    }

    private void onDeviceOpened(Session s, MidiDevice device) {
        if (current != s) {
            closeAsync(device, null, null);
        } else if (device == null) {
            terminate(s, "error", "无法打开 USB MIDI 设备。");
        } else {
            IO.execute(() -> openPorts(s, device));
        }
    }

    private void openPorts(Session s, MidiDevice device) {
        MidiOutputPort output = null;
        MidiInputPort input = null;
        try {
            output = device.openOutputPort(s.fromPiano.number);
            if (output != null) input = device.openInputPort(s.toPiano.number);
        } catch (RuntimeException ignored) {
            // A cable removal or an occupied port can race the open.
        }
        MidiOutputPort openedOutput = output;
        MidiInputPort openedInput = input;
        main.post(() -> finishOpen(s, device, openedOutput, openedInput));
    }

    private void finishOpen(Session s, MidiDevice device, MidiOutputPort output, MidiInputPort input) {
        if (current != s) {
            closeAsync(device, output, input);
            return;
        }
        s.device = device;
        s.output = output;
        s.input = input;
        if (input == null || output == null) {
            terminate(s, "error", "无法打开 USB MIDI 端口，请检查设备是否被占用。");
            return;
        }
        try {
            output.connect(new MidiReceiver() {
                @Override public void onSend(byte[] bytes, int offset, int count, long timestamp) {
                    if (count == 0) return;
                    byte[] packet = Arrays.copyOfRange(bytes, offset, offset + count);
                    main.post(() -> {
                        if (current == s) emit(s.id, "packet", "data", Base64.encodeToString(packet, Base64.NO_WRAP));
                    });
                }
            });
        } catch (RuntimeException e) {
            terminate(s, "error", "无法接收 USB MIDI 数据。");
            return;
        }
        main.removeCallbacks(s.openTimeout);
        s.openTimeout = null;
        emit(s.id, "ready", "name", s.fromPiano.name);
    }

    public void write(String id, String writeId, String base64) {
        Session s = current;
        if (s == null || !s.id.equals(id)) return;
        if (s.openTimeout != null || s.input == null) {
            emit(s.id, "write", "writeId", writeId, "error", "USB MIDI 尚未就绪。");
            return;
        }
        if (s.writeTimeout != null) {
            emit(s.id, "write", "writeId", writeId, "error", "USB MIDI 正在发送数据。");
            return;
        }
        byte[] data;
        try {
            if (base64 == null || base64.length() > ((MAX_WRITE_BYTES + 2) / 3) * 4) throw new IllegalArgumentException();
            data = Base64.decode(base64, Base64.NO_WRAP);
            if (data.length == 0 || data.length > MAX_WRITE_BYTES) throw new IllegalArgumentException();
        } catch (IllegalArgumentException e) {
            emit(s.id, "write", "writeId", writeId, "error", "无效的 USB MIDI 数据。");
            return;
        }
        MidiInputPort port = s.input;
        Runnable timeout = () -> finishWrite(s, writeId, "USB MIDI 写入超时。");
        s.writeTimeout = timeout;
        main.postDelayed(timeout, WRITE_TIMEOUT_MS);
        IO.execute(() -> {
            boolean sent = false;
            try {
                port.send(data, 0, data.length);
                sent = true;
            } catch (IOException | RuntimeException ignored) {
                // The Android MIDI socket may have closed during the write.
            }
            String error = sent ? null : "USB MIDI 写入失败，请检查线缆连接。";
            main.post(() -> {
                if (s.writeTimeout == timeout) finishWrite(s, writeId, error);
            });
        });
    }

    private void finishWrite(Session s, String writeId, String error) {
        if (current != s) return;
        main.removeCallbacks(s.writeTimeout);
        s.writeTimeout = null;
        if (error == null) {
            emit(s.id, "write", "writeId", writeId);
        } else {
            close(s);
            emit(s.id, "write", "writeId", writeId, "error", error);
            emit(s.id, "lost", "message", error);
        }
    }

    public void cancel(String id) {
        Session s = current;
        if (s != null && (id == null || s.id.equals(id))) close(s);
    }

    public void destroy() {
        destroyed = true;
        cancel(null);
        if (registered) {
            try { manager.unregisterDeviceCallback(deviceCallback); } catch (RuntimeException ignored) { }
            registered = false;
        }
        devices.clear();
        inputs.clear();
        outputs.clear();
        portSnapshot = EMPTY_PORTS;
    }

    private void terminate(Session s, String type, String message) {
        if (current != s) return;
        close(s);
        emit(s.id, type, "message", message);
    }

    private void close(Session s) {
        current = null;
        if (s.openTimeout != null) main.removeCallbacks(s.openTimeout);
        if (s.writeTimeout != null) main.removeCallbacks(s.writeTimeout);
        s.openTimeout = null;
        s.writeTimeout = null;
        closeAsync(s.device, s.output, s.input);
    }

    private static void closeAsync(MidiDevice device, MidiOutputPort output, MidiInputPort input) {
        if (device == null) return;
        IO.execute(() -> {
            closeQuietly(output);
            closeQuietly(device);
            closeQuietly(input);
        });
    }

    private static void closeQuietly(Closeable resource) {
        if (resource == null) return;
        try { resource.close(); } catch (IOException | RuntimeException ignored) { }
    }

    private void emit(String id, String type, Object... fields) {
        JSONObject event = json(fields);
        try {
            event.put("id", id == null ? JSONObject.NULL : id);
            event.put("type", type);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        sink.emit(event);
    }

    private static JSONObject json(Object... fields) {
        JSONObject result = new JSONObject();
        try {
            for (int i = 0; i < fields.length; i += 2) {
                result.put((String) fields[i], fields[i + 1] == null ? JSONObject.NULL : fields[i + 1]);
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return result;
    }
}
