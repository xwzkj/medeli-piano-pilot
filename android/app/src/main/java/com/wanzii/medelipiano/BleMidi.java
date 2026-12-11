package com.wanzii.medelipiano;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.provider.Settings;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Main-thread bridge for the BLE-MIDI GATT transport. */
@SuppressLint("MissingPermission") // Checked before starting; revocation is handled at each operation.
public final class BleMidi {
    public interface Sink {
        void emit(JSONObject event);
    }

    private static final UUID MIDI_SERVICE = UUID.fromString("03b80e5a-ede8-4b33-a751-6ce34ec4c700");
    private static final UUID MIDI_IO = UUID.fromString("7772e5db-3868-4112-a1a9-f2669d106bf3");
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final int PERMISSIONS_REQUEST = 0x424d;
    private static final long NAME_SCAN_MS = 12_000;
    private static final long PICK_SCAN_MS = 15_000;
    private static final long CONNECT_MS = 12_000;
    private static final long DISCOVER_MS = 8_000;
    private static final long SUBSCRIBE_MS = 5_000;
    private static final long WRITE_MS = 5_000;
    private static final int MAX_WAITING_WRITES = 32;
    private static final int MAX_EARLY_PACKETS = 16;
    private static final int MAX_ATT_VALUE = 512;
    private static final String PREF_ADDRESS = "address";
    private static final String PREF_ADDRESS_TYPE = "addressType";
    private static final String PREF_SERVICE = "service";
    private static final String DEFAULT_NAME = "蓝牙钢琴";
    private static final String PERMISSION_ERROR = "请在系统设置中允许蓝牙扫描或连接所需的权限。";

    private enum Mode { PICK, NAME, SAVED }
    private enum Phase { PERMISSION, SCANNING, CONNECTING, DISCOVERING, SUBSCRIBING, READY, CLOSING }

    private static final class Candidate {
        final BluetoothDevice device;
        final String address;
        final int addressType;
        final String name;

        Candidate(BluetoothDevice device, String name, int addressType) {
            this.device = device;
            this.address = device.getAddress();
            this.addressType = addressType;
            this.name = name;
        }

        static Candidate fromScan(BluetoothDevice device, String name) {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM
                    ? device.getAddressType() : BluetoothDevice.ADDRESS_TYPE_UNKNOWN;
            return new Candidate(device, name, type);
        }

    }

    private static final class Write {
        final String id;
        final byte[] data;

        Write(String id, byte[] data) {
            this.id = id;
            this.data = data;
        }
    }

    private static final class Session {
        final String id;
        final Mode mode;
        final String requestedName;
        final UUID service;
        final String savedAddress;
        final Map<String, Candidate> choices = new HashMap<>();
        final ArrayDeque<byte[]> earlyPackets = new ArrayDeque<>();
        final ArrayDeque<Write> writes = new ArrayDeque<>();
        Phase phase = Phase.PERMISSION;
        Runnable timeout;
        BluetoothLeScanner scanner;
        ScanCallback scanCallback;
        Candidate chosen;
        BluetoothGatt gatt;
        BluetoothGattCharacteristic io;
        BluetoothGattDescriptor cccd;
        int writeType;
        Write sending;

        Session(String id, Mode mode, String requestedName, UUID service, String savedAddress) {
            this.id = id;
            this.mode = mode;
            this.requestedName = requestedName;
            this.service = service;
            this.savedAddress = savedAddress;
        }
    }

    private final Activity activity;
    private final Sink sink;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Session current;
    private Session permissionOwner;
    private boolean destroyed;

    public BleMidi(Activity activity, Sink sink) {
        this.activity = activity;
        this.sink = sink;
        prefs = activity.getSharedPreferences("ble_midi", Context.MODE_PRIVATE);
    }

    public boolean hasSaved() {
        return BluetoothAdapter.checkBluetoothAddress(prefs.getString(PREF_ADDRESS, null))
                && parseUuid(prefs.getString(PREF_SERVICE, null)) != null;
    }

    public void start(String id, String mode, String name, String serviceUuid) {
        if (destroyed) return;
        if (id == null || id.isEmpty()) {
            emit(id, "error", "message", "缺少蓝牙连接请求标识。", "retryable", false);
            return;
        }
        cancel(null);
        Mode selected;
        if ("pick".equals(mode) || "picker".equals(mode)) selected = Mode.PICK;
        else if ("name".equals(mode) || "named".equals(mode)) selected = Mode.NAME;
        else if ("saved".equals(mode)) selected = Mode.SAVED;
        else {
            emit(id, "error", "message", "无效的蓝牙连接方式。", "retryable", false);
            return;
        }
        if (selected == Mode.NAME && (name == null || name.isEmpty())) {
            emit(id, "error", "message", "没有可用于搜索的蓝牙设备名称。", "retryable", false);
            return;
        }
        String address = null;
        UUID service;
        if (selected == Mode.SAVED) {
            address = prefs.getString(PREF_ADDRESS, null);
            service = parseUuid(prefs.getString(PREF_SERVICE, null));
            if (!BluetoothAdapter.checkBluetoothAddress(address) || service == null) {
                emit(id, "error", "message", "没有已保存的蓝牙钢琴。", "retryable", false);
                return;
            }
        } else {
            service = serviceUuid == null || serviceUuid.isEmpty() ? MIDI_SERVICE : parseUuid(serviceUuid);
            if (service == null) {
                emit(id, "error", "message", "无效的蓝牙 MIDI 服务 UUID。", "retryable", false);
                return;
            }
        }
        current = new Session(id, selected, name == null ? "" : name, service, address);
        requestOrBegin(current);
    }

    private static boolean knownAddressType(int type) {
        return type == BluetoothDevice.ADDRESS_TYPE_PUBLIC || type == BluetoothDevice.ADDRESS_TYPE_RANDOM;
    }

    private static UUID parseUuid(String value) {
        if (value == null) return null;
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private List<String> missingPermissions(Session s) {
        List<String> missing = new ArrayList<>(2);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            addMissing(missing, Manifest.permission.BLUETOOTH_CONNECT);
            if (s.mode != Mode.SAVED) addMissing(missing, Manifest.permission.BLUETOOTH_SCAN);
        } else if (s.mode != Mode.SAVED) {
            addMissing(missing, Manifest.permission.ACCESS_FINE_LOCATION);
        }
        return missing;
    }

    private void addMissing(List<String> missing, String permission) {
        if (activity.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            missing.add(permission);
        }
    }

    private void requestOrBegin(Session s) {
        List<String> missing = missingPermissions(s);
        if (missing.isEmpty()) {
            begin(s);
        } else if (permissionOwner == null) {
            permissionOwner = s;
            try {
                activity.requestPermissions(missing.toArray(new String[0]), PERMISSIONS_REQUEST);
            } catch (RuntimeException e) {
                permissionOwner = null;
                fail(s, PERMISSION_ERROR, false);
            }
        }
    }

    public void onRequestPermissionsResult(int requestCode) {
        if (requestCode != PERMISSIONS_REQUEST || permissionOwner == null) return;
        Session owner = permissionOwner;
        permissionOwner = null;
        Session s = current;
        if (s == null || s.phase != Phase.PERMISSION) return;
        if (s != owner) requestOrBegin(s);
        else if (missingPermissions(s).isEmpty()) begin(s);
        else fail(s, PERMISSION_ERROR, false);
    }

    private void begin(Session s) {
        try {
            BluetoothManager manager = (BluetoothManager) activity.getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter == null || !activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
                fail(s, "此设备不支持低功耗蓝牙。", false);
            } else if (!adapter.isEnabled()) {
                fail(s, "请开启系统蓝牙后重试。", s.mode == Mode.SAVED);
            } else if (s.mode == Mode.SAVED) {
                int addressType = prefs.getInt(PREF_ADDRESS_TYPE, BluetoothDevice.ADDRESS_TYPE_UNKNOWN);
                BluetoothDevice device = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && knownAddressType(addressType)
                        ? adapter.getRemoteLeDevice(s.savedAddress, addressType)
                        : adapter.getRemoteDevice(s.savedAddress);
                connect(s, new Candidate(device, DEFAULT_NAME, addressType));
            } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && !legacyLocationEnabled()) {
                fail(s, "此 Android 版本需要开启系统定位才能搜索蓝牙设备。", false);
            } else {
                s.scanner = adapter.getBluetoothLeScanner();
                if (s.scanner == null) {
                    fail(s, "无法使用低功耗蓝牙扫描。", true);
                    return;
                }
                s.phase = Phase.SCANNING;
                startScan(s);
            }
        } catch (SecurityException e) {
            fail(s, PERMISSION_ERROR, false);
        } catch (RuntimeException e) {
            fail(s, "无法启动蓝牙连接。", true);
        }
    }

    @SuppressWarnings("deprecation")
    private boolean legacyLocationEnabled() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            LocationManager manager = activity.getSystemService(LocationManager.class);
            return manager != null && manager.isLocationEnabled();
        }
        return Settings.Secure.getInt(activity.getContentResolver(), Settings.Secure.LOCATION_MODE,
                Settings.Secure.LOCATION_MODE_OFF) != Settings.Secure.LOCATION_MODE_OFF;
    }

    public void selectBluetooth(String id, String address) {
        Session s = current;
        if (s == null || !s.id.equals(id) || s.mode != Mode.PICK || s.phase != Phase.SCANNING) return;
        Candidate choice = s.choices.get(address);
        if (choice != null) connect(s, choice);
    }

    public void rescanBluetooth(String id) {
        Session s = current;
        if (s == null || !s.id.equals(id) || s.mode != Mode.PICK || s.phase != Phase.SCANNING
                || s.scanCallback != null) return;
        s.choices.clear();
        startScan(s);
    }

    private void startScan(Session s) {
        if (s.mode == Mode.PICK) emit(s.id, "scan", "scanning", true);
        ScanCallback callback = new ScanCallback() {
            @Override public void onScanResult(int callbackType, ScanResult result) {
                main.post(() -> scanResult(s, this, result));
            }

            @Override public void onScanFailed(int errorCode) {
                main.post(() -> {
                    if (live(s) && s.scanCallback == this) {
                        fail(s, "蓝牙扫描失败（" + errorCode + "）。", true);
                    }
                });
            }
        };
        s.scanCallback = callback;
        try {
            ScanSettings settings = new ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .build();
            // Match the actual advertisement, including its scan response, on the main thread.
            s.scanner.startScan(null, settings, callback);
            arm(s, s.mode == Mode.PICK ? PICK_SCAN_MS : NAME_SCAN_MS, () -> {
                stopScan(s);
                if (s.mode == Mode.NAME) {
                    fail(s, "未找到蓝牙设备「" + s.requestedName + "」。", true);
                } else {
                    emit(s.id, "scan", "scanning", false);
                }
            });
        } catch (SecurityException e) {
            fail(s, PERMISSION_ERROR, false);
        } catch (RuntimeException e) {
            fail(s, "无法开始蓝牙扫描。", true);
        }
    }

    private void scanResult(Session s, ScanCallback callback, ScanResult result) {
        if (!live(s) || s.scanCallback != callback || s.phase != Phase.SCANNING || result == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !result.isConnectable()) return;
        ScanRecord advertisement = result.getScanRecord();
        if (advertisement == null || result.getDevice() == null) return;
        String name = advertisement.getDeviceName();
        if (s.mode == Mode.NAME) {
            if (s.requestedName.equals(name)) connect(s, Candidate.fromScan(result.getDevice(), name));
            return;
        }
        if (!s.requestedName.isEmpty() && (name == null || !name.startsWith(s.requestedName))) return;
        if (name == null || name.isEmpty()) {
            List<ParcelUuid> advertisedServices = advertisement.getServiceUuids();
            if (advertisedServices == null || !advertisedServices.contains(new ParcelUuid(s.service))) return;
            name = DEFAULT_NAME;
        }
        Candidate choice = Candidate.fromScan(result.getDevice(), name);
        Candidate previous = s.choices.get(choice.address);
        if (previous != null && previous.name.equals(choice.name)) return;
        s.choices.put(choice.address, choice);
        emit(s.id, "candidate", "address", choice.address, "name", choice.name);
    }

    private void stopScan(Session s) {
        ScanCallback callback = s.scanCallback;
        s.scanCallback = null;
        if (callback != null) {
            try { s.scanner.stopScan(callback); } catch (RuntimeException ignored) { }
        }
    }

    private void connect(Session s, Candidate choice) {
        clearTimeout(s);
        stopScan(s);
        s.choices.clear();
        s.phase = Phase.CONNECTING;
        s.chosen = choice;
        emit(s.id, "connecting", "name", choice.name);
        if (!live(s)) return;
        try {
            s.gatt = choice.device.connectGatt(activity, false, callback(s), BluetoothDevice.TRANSPORT_LE);
            if (s.gatt == null) fail(s, "无法发起蓝牙 GATT 连接。", true);
            else arm(s, CONNECT_MS, () -> fail(s, "连接蓝牙钢琴超时。", true));
        } catch (SecurityException e) {
            fail(s, PERMISSION_ERROR, false);
        } catch (RuntimeException e) {
            fail(s, "无法发起蓝牙 GATT 连接。", true);
        }
    }

    private BluetoothGattCallback callback(Session s) {
        return new BluetoothGattCallback() {
            @Override public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
                main.post(() -> connectionChanged(s, gatt, status, newState));
            }

            @Override public void onServicesDiscovered(BluetoothGatt gatt, int status) {
                main.post(() -> servicesDiscovered(s, gatt, status));
            }

            @Override public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
                main.post(() -> subscriptionWritten(s, gatt, descriptor, status));
            }

            @SuppressWarnings("deprecation")
            @Override public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic io) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                    postPacket(s, gatt, io, io.getValue());
                }
            }

            @Override public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic io, byte[] value) {
                postPacket(s, gatt, io, value);
            }

            @Override public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic io, int status) {
                main.post(() -> {
                    if (!live(s, gatt) || s.phase != Phase.READY || s.io != io || s.sending == null) return;
                    finishWrite(s, status == BluetoothGatt.GATT_SUCCESS ? null : "蓝牙 MIDI 写入失败（" + status + "）。");
                    drainWrites(s);
                });
            }
        };
    }

    private void connectionChanged(Session s, BluetoothGatt gatt, int status, int newState) {
        if (!live(s, gatt)) return;
        if (status != BluetoothGatt.GATT_SUCCESS || newState == BluetoothProfile.STATE_DISCONNECTED) {
            String message = status == BluetoothGatt.GATT_SUCCESS
                    ? "蓝牙钢琴连接已断开。" : "蓝牙 GATT 连接失败（" + status + "）。";
            if (s.phase == Phase.READY) lost(s, message);
            else fail(s, message, true);
            return;
        }
        if (s.phase != Phase.CONNECTING || newState != BluetoothProfile.STATE_CONNECTED) return;
        s.phase = Phase.DISCOVERING;
        try {
            if (!gatt.discoverServices()) fail(s, "无法开始发现蓝牙 MIDI 服务。", true);
            else arm(s, DISCOVER_MS, () -> fail(s, "发现蓝牙 MIDI 服务超时。", true));
        } catch (SecurityException e) {
            fail(s, PERMISSION_ERROR, false);
        } catch (RuntimeException e) {
            fail(s, "无法开始发现蓝牙 MIDI 服务。", true);
        }
    }

    private void servicesDiscovered(Session s, BluetoothGatt gatt, int status) {
        if (!live(s, gatt) || s.phase != Phase.DISCOVERING) return;
        if (status != BluetoothGatt.GATT_SUCCESS) {
            fail(s, "发现蓝牙 MIDI 服务失败（" + status + "）。", true);
            return;
        }
        BluetoothGattService service = gatt.getService(s.service);
        s.io = service == null ? null : service.getCharacteristic(MIDI_IO);
        if (s.io == null) {
            fail(s, "此设备未提供所选的蓝牙 MIDI 服务或特征。", false);
            return;
        }
        int properties = s.io.getProperties();
        if ((properties & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0) {
            s.writeType = BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE;
        } else if ((properties & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0) {
            s.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;
        } else {
            fail(s, "蓝牙 MIDI 特征未开放写入。", false);
            return;
        }
        byte[] subscription;
        if ((properties & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0) {
            subscription = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE;
        } else if ((properties & BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0) {
            subscription = BluetoothGattDescriptor.ENABLE_INDICATION_VALUE;
        } else {
            fail(s, "蓝牙 MIDI 特征不支持通知。", false);
            return;
        }
        s.cccd = s.io.getDescriptor(CCCD);
        if (s.cccd == null) {
            fail(s, "蓝牙 MIDI 特征缺少通知描述符。", false);
            return;
        }
        s.phase = Phase.SUBSCRIBING;
        try {
            if (!gatt.setCharacteristicNotification(s.io, true) || !writeDescriptor(gatt, s.cccd, subscription)) {
                fail(s, "无法启用蓝牙 MIDI 通知。", true);
            } else {
                arm(s, SUBSCRIBE_MS, () -> fail(s, "订阅蓝牙 MIDI 通知超时。", true));
            }
        } catch (SecurityException e) {
            fail(s, PERMISSION_ERROR, false);
        } catch (RuntimeException e) {
            fail(s, "无法启用蓝牙 MIDI 通知。", true);
        }
    }

    @SuppressWarnings("deprecation")
    private static boolean writeDescriptor(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, byte[] value) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return gatt.writeDescriptor(descriptor, value) == BluetoothStatusCodes.SUCCESS;
        }
        return descriptor.setValue(value) && gatt.writeDescriptor(descriptor);
    }

    private void subscriptionWritten(Session s, BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
        if (!live(s, gatt) || s.phase != Phase.SUBSCRIBING || s.cccd != descriptor) return;
        if (status != BluetoothGatt.GATT_SUCCESS) {
            fail(s, "订阅蓝牙 MIDI 通知失败（" + status + "）。", true);
            return;
        }
        clearTimeout(s);
        s.phase = Phase.READY;
        emit(s.id, "ready", "name", s.chosen.name);
        while (live(s) && !s.earlyPackets.isEmpty()) emitPacket(s, s.earlyPackets.removeFirst());
    }

    private void postPacket(Session s, BluetoothGatt gatt, BluetoothGattCharacteristic io, byte[] value) {
        if (value == null || value.length == 0) return;
        byte[] packet = value.clone();
        main.post(() -> {
            if (!live(s, gatt) || s.io != io) return;
            if (s.phase == Phase.READY) emitPacket(s, packet);
            else if (s.phase == Phase.SUBSCRIBING && s.earlyPackets.size() < MAX_EARLY_PACKETS) {
                s.earlyPackets.addLast(packet);
            }
        });
    }

    private void emitPacket(Session s, byte[] packet) {
        emit(s.id, "packet", "data", Base64.encodeToString(packet, Base64.NO_WRAP));
    }

    public void write(String id, String writeId, String base64) {
        Session s = current;
        if (s == null || !s.id.equals(id)) return;
        if (s.phase != Phase.READY) {
            writeResult(s, writeId, "蓝牙 MIDI 尚未就绪。");
            return;
        }
        byte[] data;
        try {
            if (base64 == null || base64.length() > ((MAX_ATT_VALUE + 2) / 3) * 4) {
                throw new IllegalArgumentException();
            }
            data = Base64.decode(base64, Base64.NO_WRAP);
            if (data.length == 0 || data.length > MAX_ATT_VALUE) throw new IllegalArgumentException();
        } catch (IllegalArgumentException e) {
            writeResult(s, writeId, "无效的蓝牙 MIDI 数据包。");
            return;
        }
        if (s.writes.size() >= MAX_WAITING_WRITES) {
            writeResult(s, writeId, "蓝牙 MIDI 写入队列已满。");
            return;
        }
        s.writes.addLast(new Write(writeId, data));
        drainWrites(s);
    }

    private void drainWrites(Session s) {
        while (live(s) && s.phase == Phase.READY && s.sending == null && !s.writes.isEmpty()) {
            Write next = s.writes.removeFirst();
            s.sending = next;
            int status;
            try {
                status = writeCharacteristic(s, next.data);
            } catch (SecurityException e) {
                status = BluetoothStatusCodes.ERROR_MISSING_BLUETOOTH_CONNECT_PERMISSION;
            } catch (RuntimeException e) {
                status = BluetoothStatusCodes.ERROR_UNKNOWN;
            }
            if (status == BluetoothStatusCodes.SUCCESS) {
                // A late callback cannot safely acknowledge a later write on this GATT.
                arm(s, WRITE_MS, () -> failWriteAndClose(s, "蓝牙 MIDI 写入超时。", "蓝牙 MIDI 写入超时，连接已关闭。"));
            } else if (status == BluetoothStatusCodes.ERROR_MISSING_BLUETOOTH_CONNECT_PERMISSION
                    || status == BluetoothStatusCodes.ERROR_BLUETOOTH_NOT_ALLOWED) {
                // The terminal error rejects the pending Web write with its retry classification.
                fail(s, PERMISSION_ERROR, false);
            } else if (status == BluetoothStatusCodes.ERROR_GATT_WRITE_NOT_ALLOWED) {
                fail(s, "蓝牙 MIDI 特征不允许写入。", false);
            } else if (status == BluetoothStatusCodes.ERROR_BLUETOOTH_NOT_ENABLED
                    || status == BluetoothStatusCodes.ERROR_PROFILE_SERVICE_NOT_BOUND) {
                failWriteAndClose(s, "无法开始蓝牙 MIDI 写入。", "蓝牙 MIDI 连接已不可用。");
            } else {
                finishWrite(s, "无法开始蓝牙 MIDI 写入。");
            }
        }
    }

    private void failWriteAndClose(Session s, String writeError, String connectionError) {
        s.phase = Phase.CLOSING;
        finishWrite(s, writeError);
        if (live(s)) lost(s, connectionError);
    }

    @SuppressWarnings("deprecation")
    private static int writeCharacteristic(Session s, byte[] data) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return s.gatt.writeCharacteristic(s.io, data, s.writeType);
        }
        s.io.setWriteType(s.writeType);
        return s.io.setValue(data) && s.gatt.writeCharacteristic(s.io)
                ? BluetoothStatusCodes.SUCCESS : BluetoothStatusCodes.ERROR_UNKNOWN;
    }

    private void finishWrite(Session s, String error) {
        clearTimeout(s);
        Write write = s.sending;
        s.sending = null;
        writeResult(s, write.id, error);
    }

    private void writeResult(Session s, String id, String error) {
        if (error == null) emit(s.id, "write", "writeId", id);
        else emit(s.id, "write", "writeId", id, "error", error);
    }

    public void remember(String id) {
        Session s = current;
        if (s == null || s.phase != Phase.READY || !s.id.equals(id)) return;
        SharedPreferences.Editor editor = prefs.edit().putString(PREF_ADDRESS, s.chosen.address)
                .putString(PREF_SERVICE, s.service.toString());
        if (knownAddressType(s.chosen.addressType)) editor.putInt(PREF_ADDRESS_TYPE, s.chosen.addressType);
        else editor.remove(PREF_ADDRESS_TYPE);
        editor.apply();
    }

    public void cancel(String id) {
        Session s = current;
        if (s != null && (id == null || s.id.equals(id))) close(s);
    }

    public void destroy() {
        destroyed = true;
        cancel(null);
        permissionOwner = null;
    }

    private boolean live(Session s) {
        return current == s;
    }

    private boolean live(Session s, BluetoothGatt gatt) {
        return live(s) && s.gatt == gatt;
    }

    private void arm(Session s, long delayMs, Runnable action) {
        clearTimeout(s);
        s.timeout = () -> {
            if (live(s)) {
                s.timeout = null;
                action.run();
            }
        };
        main.postDelayed(s.timeout, delayMs);
    }

    private void clearTimeout(Session s) {
        if (s.timeout != null) {
            main.removeCallbacks(s.timeout);
            s.timeout = null;
        }
    }

    private void fail(Session s, String message, boolean retryable) {
        if (!live(s)) return;
        close(s);
        emit(s.id, "error", "message", message, "retryable", retryable);
    }

    private void lost(Session s, String message) {
        close(s);
        emit(s.id, "lost", "message", message);
    }

    private void close(Session s) {
        current = null;
        clearTimeout(s);
        stopScan(s);
        s.choices.clear();
        s.earlyPackets.clear();
        s.writes.clear();
        s.sending = null;
        BluetoothGatt gatt = s.gatt;
        s.gatt = null;
        if (gatt != null) {
            try { gatt.disconnect(); } catch (RuntimeException ignored) { }
            try { gatt.close(); } catch (RuntimeException ignored) { }
        }
    }

    private void emit(String id, String type, Object... fields) {
        JSONObject event = new JSONObject();
        try {
            event.put("id", id == null ? JSONObject.NULL : id);
            event.put("type", type);
            for (int i = 0; i < fields.length; i += 2) {
                event.put((String) fields[i], fields[i + 1] == null ? JSONObject.NULL : fields[i + 1]);
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        sink.emit(event);
    }
}
