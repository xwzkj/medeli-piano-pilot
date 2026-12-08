# 握手、资源表传输和状态同步

下表的十六进制从 `main sub` 开始，省略共同前缀 `F0 00 20 2B 69` 和结尾 `F7`。字节偏移若标为 `frame`，从完整 SysEx 的 `F0`（下标 0）起算；`data` 则从 `frame[7]` 起算。请先完成 [BLE-MIDI 拆包](./web-bluetooth.md)。

## 一次正常的新连接

| 顺序 | 网页 → 琴 | 琴 → 网页、触发条件 |
| --- | --- | --- |
| 1 | `00 06 55 79` | 启用通知后发出。等 `40 06 …`，取得设备标识 |
| 2 | `01 20` | 收到 `41 20 …` 或 `41 28 …`，得到五张表的长度，新格式还可带五个校验值 |
| 3 | `01 tt 00` | 若有缺失或失效的表，逐表启动下载。琴发一个或多个数据块，每个有效块应答 `01 tt 10`，块校验失败应答 `01 tt 11` |
| 4 | 等待 | `41 30 c3 c2 c1 c0` 表示当前表结束。校验通过后解包并缓存，再发下一张表的启动请求 |
| 5 | `00 09 33 69`，随后 `01 11` 和 `01 12` | 配置已载入。`41 11 …` 为实时参数快照，`41 12 …` 为演奏模式/开关。App 在解析实时参数后更新界面 |
| 随时 | `00 08 55 79` | 琴发 `40 08 63 36` 时应答，可穿插在同步期间 |

连接标识取法直接来自 `RemoteManager.handleRecvSysExData`。设 `n = frame[7] & 0x7f`，名称取 `frame[8 : 7+n]`（右边界不含），再拼下划线及 `frame[n+11]` 到 `frame[n+14]` 四个字节各自的十进制字符串。名称后几字节的产品含义尚未确认。网页可将该标识作为 IndexedDB 的键，并保留原始身份帧供兼容性核对。

这里采用的是 `MainActivity.MainInnerBroadcast.onReceive` 的实际连接路径。帮助方法 `RemoteControllerAdapter.sendConnect()`、`sendHeartbeat()` 分别构造主命令 `01` 的同名请求，直接照抄会与这个主界面流程相差一个字节。步骤 5 中两次查询在主界面间隔 10 ms 入队，实际 BLE 写入仍按发送队列节奏执行。App 在首次同步中每秒检查一次，等待进度超过 6 秒时判定连接失败；这是 App 的超时策略。

## 资源表清单

清单里依次是配置、音色、节奏、曲目、曲速五个 16 位长度。每个数用 4 个低半字节（nibble）表示，最高半字节在前。示例 `01 02 03 04` 表示 `0x1234`。前 20 字节按无符号字节求和，与后 2 个半字节组成的数比较。APK 直接比较该和，无显式 `& 0xff` 截断。清单校验不符时重发 `01 20`。

- `41 20` 中的长度乘 1。
- `41 28` 中的长度乘 2。若有扩展部分，`data[22:42]` 同样编码五个 16 位表校验值，`data[42:44]` 校验这 20 个字节。解析前检查字段长度。App 按设备标识比较已有缓存和新的表校验值，跳过可复用的表。

| 缺表时的请求顺序 | `tt` | 设备表 | App 同时接受的块子命令 |
| --- | --- | --- | --- |
| 1 | `22` | 音色 `APP_VOICE_TB.bin` | `22`、`2A` |
| 2 | `23` | 节奏 `APP_RHYTHM_TB.bin` | `23`、`2B` |
| 3 | `26` | 曲速 `APP_SONG_TEMPO_TB.bin` | `26`、`2E` |
| 4 | `24` | 曲目 `APP_SONG_TB.bin` | `24`、`2C` |
| 5 | `21` | 全局配置 `APP_CFG_TB.bin` | `21`、`29` |

接收器将上表十种子命令交给同一块解析器。表中扩展编号按两组命令的编号差列示，App 自身通过当前请求的 `tt` 决定将收到的数据写进哪张表；其回复仍用基本编号。一个连接同一时间只下载一张表。五张表均可复用时直接加载本地配置进入步骤 5。

## 块校验与 7 位还原

数据块为 `41 sub [4 个前导字节] [packed…] [4 个校验半字节]`。App 跳过四个前导字节。它们的含义尚未得到独立验证。末尾四个半字节从高到低组成 16 位块校验值，应等于 `sum(packed) & 0xffff`。握手小命令没有这个块校验字段。

1. 块校验通过，将 `packed` 原样追加到**当前表**的缓冲区。块校验错误时保留已有进度，对本块应答 `11`，等待重传。
2. 收到 `41 30` 时，对整表拼起来的 `packed` 计算同一个 16 位加法和，与结束帧给出的四个半字节比较。失败时 App 放弃本次连接。网页应在整表验证成功后再提交新缓存。
3. 将拼好的数据按连续的、低位在前的 7 位流还原为 8 位字节。每满 8 个输入字节产生 7 个输出字节，末尾不足一组仍输出其中完整的字节。位边界可跨 SysEx 数据块。

```js
function unpackTable(packed) {
  const output = [];
  let bits = 0;
  let count = 0;
  for (const value of packed) {
    if (value > 0x7f) throw new Error('表中出现非 7 位数据');
    bits |= value << count;
    count += 7;
    if (count >= 8) {
      output.push(bits & 0xff);
      bits >>>= 8;
      count -= 8;
    }
  }
  return Uint8Array.from(output);
}
```

**离线核对样例**：令一个块的 `packed` 为 `7F 01 00`，块尾四个校验半字节应为 `00 00 08 00`（和为 `0x0080`）。如果全表只有这一个块，结束帧内的校验也应为 `00 00 08 00`，解出的文件字节为 `FF 00`。这些数是按算法构造的测试输入。

**证据定位**：`com.medeli.sppiano.activity.MainActivity$MainInnerBroadcast.onReceive`、`MainActivity.getFirmWareConfig`、`loadLocalConfig`、`convert7BitTo8Bit`，以及 `com.medeli.sppiano.manager.RemoteManager.handleRecvSysExData`、`handleBigData`、`combineData`。两个较大的 `onReceive` / `handleRecvSysExData` 方法在 JADX 默认模式可能显示省略，使用 `--decompilation-mode fallback` 可查看寄存器操作和切片边界。
