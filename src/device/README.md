# 钢琴设备 API

从 [index.js](./index.js) 导入 `createPianoDevice`。在 HTTPS 或 localhost 下，从用户点击事件调用连接方法。

```js
const piano = createPianoDevice({ onEvent(event) {
  if (event.type === 'state') Object.assign(state, event.patch);
  if (event.type === 'catalog') loadCatalog(event.catalog);
  if (event.type === 'status') showConnection(event);
  if (event.type === 'favourite') showRecallResult(event.ok);
} });

// 蓝牙按钮。可选 {namePrefix, serviceUUID}。
await piano.connectBluetooth();
// 在已断开的情况下，重连按钮可调用 await piano.reconnectBluetooth()。
// 当前页面复用已授权的句柄，刷新后通过 getDevices() 查找保存的浏览器设备 ID。
// USB 按钮先调用 await piano.listMidiPorts()，让用户选中输入和输出，
// 再调用 await piano.connectMidi({inputId, outputId})。
await piano.send('rhythmTempo', 140);
await piano.send('voice', {part: 1, group: 0, id: 1});
await piano.requestSnapshots();
await piano.disconnect();
```

两种连接均返回 `Promise<{name, deviceId, catalog}>`。收到身份、完成五表同步、收到两份快照后进入 `ready`。失败会拒绝 Promise 并释放连接。`listMidiPorts()` 返回 `{inputs, outputs}`，每项有 `id`、`name`、`manufacturer`。Web MIDI 需要用户授权 SysEx。

## 接收事件

| `type` | 主要字段 |
| --- | --- |
| `status` | 蓝牙初次选择为 `choosing`，重连查找为 `reconnecting`，随后是 `connecting`、`handshake`、`tables`、`snapshots`、`ready`。主动断开前进入 `closing`，断开及取消选择后为 `disconnected`，失败为 `error`。身份回报后提供 `deviceId`，失败原因在 `message`。下载时提供 `table`、`received`、`total`，分别表示表名、已收 packed 字节数和固件申报长度。 |
| `catalog` | `catalog.config` 按原始 section 和键组织。`voices`、`rhythms`、`songs` 沿用资源 CSV 字段 `id/group/group_en/group_zh/name_en/name_zh`，带零基 `groupIndex`。歌曲另有 `tempo_idx`。`tempos` 的记录含 `tempo_idx/ppqn/total_ticks/initial_bpm/duration_s/events`，每个变速点是 `{tick,bpm}`。 |
| `state` | `patch` 是可直接合并的增量。旧快照缺少移调时会省略 `transpose`。收到模式快照后用 `localSupported`、`ledThemeType`、`ledBrightnessSupported` 判断控件是否可用。 |
| `favourite` | `ok` 为琴回报的调用结果。 |

## 命令与单位

`send(name, value)` 在 `ready` 时可用，返回 Promise。它完成时表示命令已写入传输端。UI 通过后续 `state` 或 `favourite` 事件确认琴端状态。`requestSnapshots()` 重发两次查询，回包仍通过事件传递。`sendRaw(main, sub, data=[])` 接受七位整数和数组，各参数均为十进制或 JavaScript 的 `0x…` 数字。

| `name` | `value` 与回报约定 |
| --- | --- |
| `rhythmId`、`rhythmTempo`、`rhythmVolume`、`rhythmPlaying` | 目录原始编号、BPM、设备音量档、布尔。`rhythmMeterNumerator` 是每小节拍数。`rhythmPulse` 为琴端当前拍，原 App 的指示灯用 `(rhythmPulse-1)%rhythmMeterNumerator`。`rhythmBar` 来自快照。 |
| `songId`、`songTempo`、`songVolume`、`songPlaying`、`songTick` | 曲号、BPM、设备音量档、布尔、曲首起绝对 tick。只读回报有 `songBar`、`songBeat`、`songBeatHigh`、`songBeatCount`、`songCountIn`。曲速记录用所选歌曲的 `tempo_idx` 关联。 |
| `voice` | `{part,group,id}`。`part` 的 0、1、2 分别对应 `voiceL`、`voiceR1`、`voiceR2`，状态字段均为音色编号。`group` 用 `groupIndex`。 |
| `split`、`layer`、`local` | 布尔。`splitPoint` 是 MIDI 音符编号。`splitOctave`、`layerOctave`、`splitVolume`、`layerVolume` 均按设备档位。 |
| `tuning`、`transpose`、`lid` | 主调音以 Hz 传入，精度 0.1 Hz。移调以实际半音传入。琴盖用能力表原始码，默认 0、3、6。 |
| `touch`、`scale`、`led` | 分别传 `{value,curve}`、`{type,root}`、`{theme,brightness}`。回报拆为 `touchValue/touchCurve`、`scaleType/scaleRoot` 和 `ledTheme/ledBrightness`。 |
| `stringResonance`、`damperResonance`、`damperNoise`、`hammerNoise`、`reverbType`、`reverbDepth`、`chorusType`、`chorusDepth` | 按设备配置表限制代码或档位。 |
| `favourite` | `{state,voicesPerGroup}`。使用收藏时保存的完整音色与编辑参数。`voicesPerGroup` 是计算收藏组号的每组音色数。收藏槽位由上层按 `deviceId` 保存。 |
| `favouritePage`、`rhythmLeave`、`favouriteLeave`、`songLeave`、`songProgress` | 收藏页开关为布尔，离页值为原 APP 的目标页代码，`songProgress` 使用固定载荷 `01`。 |

节奏、歌曲快照的 `*MeterDenominatorCode` 保留高半字节原值。`recording`、`twinova`、`rhythmPage`、`voicePage` 和 `songPage` 由琴端回报。所有音量保存设备档位，百分比换算使用相应机型上限。

## 同步和验证

表块先验证 16 位加法和，整表校验通过后才解包、解析并写入 IndexedDB。缓存键包含设备标识和表名。新清单带指纹时，仅复用长度、指纹、本地数据校验均通过的表。旧清单缺少指纹时重新下载，以纳入同长度的固件变更。IndexedDB 不可用时使用会话内存。

离线运行 `node --test tests/device.test.mjs`。覆盖原始 APK 五张表、现代和 SP200 旧曲速格式、模拟 GATT 和 USB 收发、缓存命中与校验重试。真琴服务 UUID、固件权限和往返时序仍需硬件确认。[测试](../../tests/device.test.mjs) · [协议说明](../../docs/midi-protocol.md) · [同步说明](../../docs/synchronization.md)
