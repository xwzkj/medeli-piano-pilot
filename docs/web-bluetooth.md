# 从网页连到琴

Piano Pilot 1.0.9 通过同一个 GATT 特征读写。网页先订阅通知，再写连接请求，然后等琴回报身份。GATT 写入成功只说明这一包交给了蓝牙栈，握手和状态同步要以琴回报的 SysEx 为准。

| 项目 | 值 | 依据 |
| --- | --- | --- |
| MIDI 服务 | `03b80e5a-ede8-4b33-a751-6ce34ec4c700` | 标准 BLE-MIDI UUID，需用实琴确认父服务。Android 代码遍历所有服务 |
| MIDI I/O 特征 | `7772e5db-3868-4112-a1a9-f2669d106bf3` | `Bluetooth_LE_Manager.UUID_MIDI_CHARACTERISTIC` 同时用于写入与通知 |
| 单次写入上限 | 20 字节 | `Bluetooth_LE_MIDIPackage.PACK_SIZE`，包含 BLE-MIDI 头 |
| App 发送节奏 | 每 50 ms 检查队列，前一笔写回调才放行下一笔 | `MyGATTCallback.onConnectionStateChange`、`onCharacteristicWrite`、`sendNextPack` |

Android 扫描窗口为 9 秒，列表丢弃无名称设备，没有校验名称前缀。选中设备后连接 GATT，枚举特征，匹配 MIDI I/O 后等待 1.5 秒并打开通知，描述符写回调触发上层握手。Web 端通过 `startNotifications()` 让浏览器处理描述符。App 的 `sendData` 沿用 Android 特征的默认写入类型，网页应读取 `properties` 再选写法。标准 UUID 可对照 [BlueZ 的 BLE-MIDI 定义](https://github.com/bluez/bluez/blob/master/profiles/midi/libmidi.h)。

## 首次连接的最小探针

以下代码可放入 HTTPS 或 localhost 页面的按钮回调。它订阅后仅发一次身份请求，把每条 GATT 通知按原始十六进制打印。后续解析见[握手和表同步](./synchronization.md)。这段代码尚未经过实琴验证。

```js
const MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const MIDI_IO = '7772e5db-3868-4112-a1a9-f2669d106bf3';

async function probePiano() {
  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [MIDI_SERVICE],
  });
  const gatt = await device.gatt.connect();
  try {
    const service = await gatt.getPrimaryService(MIDI_SERVICE);
    const io = await service.getCharacteristic(MIDI_IO);
    io.addEventListener('characteristicvaluechanged', event => {
      const view = event.target.value;
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      console.log('琴 → 网页', Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(' '));
    });
    await io.startNotifications();
    const hello = Uint8Array.of(0x80, 0x80, 0xf0, 0, 0x20, 0x2b, 0x69, 0, 6, 0x55, 0x79, 0x80, 0xf7);
    if (io.properties.writeWithoutResponse) await io.writeValueWithoutResponse(hello);
    else if (io.properties.write) await io.writeValueWithResponse(hello);
    else throw new Error('此特征未开放 GATT 写入');
    return device; // 用 device.gatt.disconnect() 结束本次连接
  } catch (error) {
    gatt.disconnect();
    throw error;
  }
}
```

选择器显示全部附近设备，可兼容没有广播 MIDI 服务 UUID 的琴。用户应选琴的 MIDI 端。若确认琴会广播标准服务，可改用 `filters: [{services: [MIDI_SERVICE]}]`。若设备能选中但标准服务不存在，查看实琴 GATT 服务表，找到承载上述 I/O 特征的服务，再将该服务 UUID 放入 `optionalServices` 重新授权。浏览器支持情况见 [MDN Web Bluetooth](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API)。

## 逐包还原 App 的发送格式

1. 编码完整 MIDI 帧 `F0 00 20 2B 69 main sub [data…] F7`。参数位宽与字节序取决于具体命令。
2. 在 `F0` 前加 `80 80`，在 `F7` 前插一个 `80`。这三个 `80` 属于 BLE-MIDI 层。App 固定使用这个时间戳值。非 SysEx 的构造分支仅在 MIDI 字节前加 `80 80`。
3. 结果不超过 20 字节时一次写完。更长时，第一笔取最前 20 字节，其后每笔写 `80` 加上最多 19 个尚未发送的字节。即使 `80 F7` 刚好被切开，也按相同算法分包。
4. 多个 GATT 写按序执行。同一个 SysEx 的续包要在下一条命令前发完，处理心跳回复时也要保持这个边界。

**分包样例**（合成测试向量，仅用于比对编码）：给 `01 22` 附加 `00` 到 `0C` 共 13 个递增字节，会得到下面两次写入。

```text
80 80 F0 00 20 2B 69 01 22 00 01 02 03 04 05 06 07 08 09 0A
80 0B 0C 80 F7
```

接收时保留跨通知的 SysEx 缓冲。`Bluetooth_LE_Manager.receiveBLE` 在首包第 3 个字节识别 `F0`；续包跳过一个头，若续包长度大于 2 且第 2 个字节最高位为 1，则多跳过一个时间戳。遇 `F7` 后移除其前可选的时间戳，才交给 `RemoteManager`。设备时间戳可以不同于 `80`，不能对整包按值删除 `80`。网页解析器还应在消息边界继续消费同一通知内的下一事件，并在断开时清空残帧，避免新连接接上旧数据。

探针收到 `40 06` 即可确认身份请求有往返。要验证控制通路，可完成初始同步，手动在琴上改变一个可逆设置，比较通知、页面状态与重新读取的快照。
