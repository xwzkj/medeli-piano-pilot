# 美得理钢琴助手-网页复刻版

直接用浏览器打开 **[美得理钢琴助手独立网页](./Piano%20Pilot.html)** 即可使用。Vue、MDUI、字体、曲库、100 个 MIDI 与节拍音效均已内嵌，可离线练习。桌面使用侧栏导航，小屏使用左上角菜单。

- **节拍器**支持 50 个节奏、分组搜索、击拍测速、音量与播放。离线时使用原包的强弱拍 WAV，完整节奏伴奏由实琴演奏。
- **音色与收藏**支持分离或叠加声部、机型可用的音色参数、四个记忆库共 16 个位置。离线配置和各台琴的配置分别保存在当前浏览器。
- **歌曲**支持本地 MIDI 数字钢琴合成播放、上下首、音量与进度定位。合成器 DSP 与 AudioWorklet 源码内置于 `src/piano-synth/`，按曲目力度、松键和 CC64 延音踏板发声，支持变速和定位后的踏板状态恢复；混音使用平滑软限幅，并对淡出声部计入发声上限，避免逐样本硬压缩带来的失真和快速 MIDI 事件造成的声部失控。独立 HTML 与 Android WebView 均通过离线 data 模块加载 AudioWorklet。无需下载钢琴采样或依赖独立合成器项目。实琴模式使用设备曲号和独立速度表。
- **应用外观**。在「设置 → 应用外观」用内置色板选色，或恢复默认绿。支持动态配色的 Android 12 及以上设备默认跟随系统配色，切换会记忆。桌面图标始终使用系统配色，状态栏和底部手势条也会随主题着色。
- **设备与设置**支持蓝牙 MIDI 和 USB MIDI。打开页面时会提示连接钢琴，也可选择「暂不连接」，继续使用本地模式。握手后下载或复用设备的五张表，并同步实时参数。连接前会分别检查 Web Bluetooth / Web MIDI、安全环境与页面权限策略，不支持的连接方式会置灰并说明原因；Android App 使用原生连接能力。连接弹窗和操作指南均提供疑难解答：安卓、Windows 请使用最新版 Chrome / Edge，iPhone / iPad（iOS / iPadOS 18 及以上）可安装 [Beacio](https://apps.apple.com/cn/app/beacio/id6761301368)，在「设置 → App → Safari → 扩展 → beacio」启用扩展并允许访问本网站，然后继续用 Safari 打开页面，刷新后连接蓝牙 MIDI。Beacio 提供 Web Bluetooth 支持，USB MIDI 仍以浏览器实际能力为准。API 可用不代表已获得权限或设备可用，实际授权仍在连接时进行。连接弹窗也支持深链传入的 `?name=` 蓝牙名称前缀。本机键盘发声和灯光选项按设备能力显示。

### 本地开发与静态部署

在项目根目录运行 `npm ci`，然后运行 `npm run dev`。运行 `npm test` 执行离线验证。部署网站使用 `npm run build:web`：从 `src/piano-synth/` 构建 DSP/AudioWorklet，并生成 `dist/`，其中 HTML、JS、CSS、字体和图片分别输出，MIDI 和音效作为独立文件按需请求，避免首次加载下载整个离线包。构建使用相对资源路径，可部署在 GitHub Pages 的仓库子路径或自定义域名。`npm run build` 则保留原有离线单文件构建。通过 `npm run preview` 可在 localhost 预览生产版。硬件连接请使用支持相应 API 的浏览器，并通过 HTTPS 或 localhost 访问。当前验证覆盖浏览器离线操作及模拟 MIDI 设备，具体钢琴型号仍需联机核验。

仓库已配置 [GitHub Pages 自动部署](./.github/workflows/pages.yml)。首次使用时，在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。之后每次向仓库默认分支推送提交，都会依次安装依赖、运行测试、构建网页版并部署 `dist/`；也可在 Actions 中手动运行 **Deploy web to GitHub Pages**。其他分支的提交不更新线上站点。部署完成后，工作流的 `github-pages` 环境会显示访问地址。

## Android 版

安装 [调试 APK](./android/app/build/outputs/apk/debug/app-debug.apk) 后，可在 Android 手机和平板上使用。屏幕方向跟随系统，支持手机竖屏和平板横屏。曲库和本地节拍器可离线使用。第一次连接请开启钢琴的蓝牙 MIDI，在 App 中选琴并授予蓝牙权限。Android 11 及更早版本扫描时还需要定位权限并开启系统定位。

- **USB MIDI**。用支持数据传输的 USB 线把琴接到手机或平板。设备需要支持 USB 主机模式，部分机型需要打开 OTG。打开「连接钢琴」→「USB MIDI」，选择同一台琴的输入和输出端口后连接。插线后可刷新端口列表。
- **蓝牙自动回连**。有一次完整同步后，App 即记住该琴。普通启动会尝试回连这台琴，意外断开后会在前台自动重试。主动断开或取消会停止本次运行的自动重试。
- **原厂 NFC 标签**。在 App 的「连接钢琴 → 连接蓝牙 MIDI」里点「设置 NFC 一碰连」。在系统设置中开启「打开支持的链接」，点「添加链接」并勾选 `yun.yodrum.com`。Android 12 及以上可读取该域名的启用状态，设置完成后提示卡片会隐藏。收到 `https://yun.yodrum.com/pianoClip/launch?name=MEDELI%20SP-C220%20MIDI%205441` 后，会按链接里的蓝牙名称自动搜索。这台琴优先于上次连接的琴。Android 16 起，系统把 HTTP(S) NFC 标签当作普通链接分发。厂商域名的 [App Links 声明](https://yun.yodrum.com/.well-known/assetlinks.json) 当前只授权原厂包名，能否从后台直接打开取决于系统的链接设置。若厂商 App 已被设为默认入口，可先清除它对该域名的默认设置。
- **自写 NFC 标签**。可将 `medeli-piano-pilot://connect?name=MEDELI%20SP-C220%20MIDI%205441` 写为 NDEF URI 记录，替换 `name` 为钢琴完整的蓝牙广播名称。

构建需要 Node.js、JDK 17 或以上及 Android SDK Platform 36。先在仓库根目录运行 `npm ci`，再进入 `android` 运行 `./gradlew assembleDebug`。Windows 命令提示符使用 `gradlew.bat assembleDebug`。Gradle 会同时构建并打包网页资源。

正式签名配置保存在仓库外的 Gradle 用户目录（默认 `~/.gradle/`）下，文件名为 `piano-pilot-signing.properties`，包含 `storeFile`、`storePassword`、`keyAlias`、`keyPassword` 四项；`storeFile` 使用本机密钥的绝对路径（Windows 推荐正斜杠）。不要把真实签名配置或密钥加入仓库。配置后在 `android` 目录运行 `./gradlew assembleRelease`（Windows 命令提示符用 `gradlew.bat assembleRelease`），产物为 `android/app/build/outputs/apk/release/app-release.apk`。缺少配置会使正式签名任务失败，不会使用调试密钥替代。后续版本必须沿用同一个签名密钥；版本名称读取根 `package.json`，每次正式更新还需递增 `android/app/build.gradle` 的 `versionCode`。

## 原始解包资料

这份资料从[官方 Android 安装包](./sppiano_原app.apk)提取，供 Web Bluetooth 版本实现设备连接、状态同步和五个功能页面。设备控制沿 **BLE-MIDI → Medeli SysEx** 传输。App 内的音色、节奏和曲目是离线默认目录，成功连接后会换成琴提供的表。

| 要做的事 | 从这里开始 |
| --- | --- |
| 在浏览器里选琴，读取第一条通知 | [GATT UUID、连接探针、20 字节分包与测试向量](./docs/web-bluetooth.md) |
| 让琴和页面显示相同的状态 | [身份握手、心跳、五张表的下载/校验和快照查询顺序](./docs/synchronization.md) |
| 写节拍器、音色编辑、收藏、播放和设置 | [MIDI 协议与参数字段](./docs/midi-protocol.md) · [可导入的双向命令表 TSV](./docs/protocol-data/commands.tsv) |
| 建立离线曲库，恢复不同机型的控件 | [资源目录与字段说明](./docs/catalog/README.md) · [默认设备配置](./docs/catalog/device-profile.json) · [五个页面及其功能](./docs/catalog/ui-features.json) |
| 直接使用原始曲目、控件图片、节拍声音及配置表 | [原始素材 ZIP，含来源映射](./docs/catalog/piano-assets.zip) |

## 第一条有意义的往返

订阅 MIDI I/O 特征后，一次写入 `80 80 F0 00 20 2B 69 00 06 55 79 80 F7`。去掉 BLE-MIDI 头并拼好跨通知分片后，预期会收到以 `F0 00 20 2B 69 40 06` 开头的身份回复。它能同时验证服务选择、写入和通知三条路径。之后再发 `01 20` 查询目录，完成同步后读 `01 11`、`01 12` 两份快照。

## 三处跨页面关联

- **曲号与速度索引**分开存。默认第 1 首《升C大调前奏曲》发送曲号 `1`，播放进度查速度记录 `10`。音色、节奏和曲目均保留原始编号，前端过滤或排序后也应使用这些编号。[曲目表](./docs/catalog/songs.csv) · [速度记录](./docs/catalog/tempo-records.csv)
- **收藏**是按设备保存的 16 个本地位置。`FavouriteDataManager` 将槽位与参数集合保存在 Android 私有目录下的 `__favourite__<设备标识>/favourite.bin`，采用 Java 对象序列化。Web 版可用设备标识及槽位作键，调用收藏时把保存的参数组合发给琴。[收藏命令与负载](./docs/midi-protocol.md)
- **碰一碰连接**通过 NFC 的 NDEF URI 或 Android 深链传递蓝牙名称。`TransparentActivity` 对 `https://yun.yodrum.com/pianoClip/` 路径前缀读取 `name` 查询参数，`BluetoothActivity.findDeviceByInfo` 优先按名称查找，在模糊匹配模式中比较前缀与 RSSI。网页可以把标签给出的名字用作蓝牙选择器提示，实际连接仍经用户选择。这与握手回报的设备标识是两个字段。

## 来源和验证范围

| 项目 | 值 |
| --- | --- |
| 应用 | Piano Pilot，`com.medeli.sppiano`，`1.0.9`（versionCode `38`） |
| APK SHA-256 | `2341d7d8bdf7dfad1ca2572f640ee0fca054b8a1331fbf40fbb1eb79365e0d6c` |
| 清单 | minSdk `23`，targetSdk `36` |
| 包内声明的源码修订 | `1d070687d2c6fbc5419849ae0db7e9e92cdf0446` |

协议追踪覆盖 `classes.dex` 中的 `Bluetooth_LE_Manager`、`Bluetooth_LE_MIDIPackage`、`MIDIPackage`、`RemoteControllerAdapter`、`RemoteManager`、`MainActivity`、`GlobalConfigManager` 和各功能页面。复核时可用 JADX 1.5.3 打开原 APK，按类名、方法名定位。大方法使用 `--decompilation-mode fallback` 查看寄存器操作。

离线核验包括 257 种负载长度的 BLE 分包、257 种长度的表数据解包、模拟 GATT 上的订阅与两种写入分支，以及素材包与源 APK 的逐项比对。本次没有实琴通信记录。目标琴的父服务 UUID、特征写权限、固件支持的参数范围，以及首次同步的真实时序仍需在设备上核对。
