# Piano Pilot · 美得理钢琴助手

官方美得理钢琴助手的复刻版，功能完整，体积更小，体验更佳，提供节拍器、音色编辑、收藏、歌曲播放和设备设置。支持浏览器运行、导出独立 HTML，以及通过 Android WebView 封装为原生应用。

设备通信根据官方应用的协议和资源整理实现，通过 BLE-MIDI 或 USB MIDI 与钢琴交互。未连接钢琴时，可使用本地节拍器和内置 MIDI 曲目播放。

**[在线使用](https://xwzkj.github.io/medeli-piano-pilot/)**

## 功能

完整复刻了原版app的所有功能。

- **节拍器**：选择节奏、调整速度与音量，显示当前节拍。
- **音色编辑**：选择左手与右手声部音色，配置分离、叠加、力度、调音、共鸣、混响和合唱等参数；可用选项随设备能力调整。
- **收藏**：保存常用音色与编辑参数，连接设备后快速调用。
- **歌曲**：浏览内置的 100 首 MIDI 曲目，控制播放、速度和进度；本地播放使用项目内的数字钢琴合成引擎。
- **设备连接**：网页端支持 Web Bluetooth 和 Web MIDI，Android 端提供原生蓝牙与 USB MIDI 桥接。连接时同步设备身份、配置、音色、节奏、歌曲和曲速表。
- **界面设置**：支持明暗主题与主题色调整，适配桌面及移动端布局。

内置目录用于离线浏览和初始显示，连接后的目录及参数范围以钢琴同步的数据为准。本地合成引擎不依赖外部采样，音色目录中的设备预置不代表本地具备对应的完整音源。

## 本地开发

建议使用 **Node.js 22 LTS** 和 npm，与 GitHub Pages 构建环境保持一致。

```bash
npm ci
npm run dev
```

打开终端输出的本地地址，默认是 `http://127.0.0.1:5173`。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm test` | 运行 Node.js 自动化测试 |
| `npm run build:web` | 构建用于静态托管的网页，输出到 `dist/` |
| `npm run build` | 构建网页，并在项目根目录生成独立的 `Piano Pilot.html` |
| `npm run preview` | 本地预览 `dist/` 中的构建结果 |

两种 npm 构建命令都会先生成钢琴合成引擎的 Worklet 和模块。独立 HTML 会内嵌脚本、样式和播放所需的媒体资源，适合分发与本地体验；连接设备时建议使用 HTTPS 或 localhost 部署。

## 连接钢琴

### 浏览器

使用支持相应 API 的浏览器，优先选择较新的 Chrome 或 Edge，并通过 **HTTPS 或 localhost** 打开应用。

1. 打开连接面板，选择蓝牙或 USB。
2. 蓝牙连接时，在浏览器设备选择器中选择钢琴的 MIDI 设备。
3. USB 连接时，接入设备并选择对应的 MIDI 输入、输出端口；允许浏览器请求的 **SysEx** 权限。
4. 等待身份握手、五张设备表同步和状态快照完成，再操作设备。

浏览器和操作系统对 Web Bluetooth、Web MIDI 的支持不同，设备能够出现在选择器中也不代表已完成协议连接。蓝牙服务和分包细节见[网页蓝牙说明](docs/web-bluetooth.md)。

### Android

Android 客户端将网页资源打包进应用，并通过原生代码处理 BLE-MIDI 与 USB MIDI。当前最低支持 Android 6.0（API 23），编译和目标 SDK 均为 36。

准备 JDK 17、Android SDK 36，并配置 Android SDK 路径（例如 `ANDROID_HOME` 或本机的 `android/local.properties`）。在项目根目录安装依赖并生成合成引擎后构建：

```bash
npm ci
node scripts/build-piano-synth.mjs
```

在 `android/` 目录执行：

```bash
# macOS / Linux / Git Bash
./gradlew assembleDebug

# Windows 命令提示符
 gradlew.bat assembleDebug
```

Gradle 会自动调用 Vite，将网页打包为应用资源。调试 APK 输出到 `android/app/build/outputs/apk/debug/app-debug.apk`。

发布构建使用 `assembleRelease`，并要求在 **Gradle 用户目录**下配置 `piano-pilot-signing.properties`，提供以下字段：

```properties
storeFile=/absolute/path/to/release.keystore
storePassword=YOUR_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_KEY_PASSWORD
```

签名文件和密钥应保存在仓库外。缺少发布签名配置时，构建会报错。

## 静态部署

```bash
npm ci
npm test
npm run build:web
```

将 `dist/` 部署到支持 HTTPS 的静态站点。构建使用相对资源路径，可部署在站点子目录。

## 项目结构

```text
src/
  App.vue            应用入口与页面导航
  studio.js          应用状态、播放与设备控制协调
  pages/             节拍器、音色、收藏、歌曲和设置页面
  device/            MIDI 协议、传输、能力解析和设备表缓存
  piano-synth/       本地钢琴 DSP、AudioWorklet 与客户端
  audio.js           本地音频播放与 MIDI 事件接入
  piano-score.js     MIDI 曲目解析和定位状态
  data/              初始曲库目录
public/              MIDI 曲目、节拍音效及静态素材
android/             Android WebView 容器与原生 MIDI 桥接
docs/                协议、同步流程和原始资源索引
scripts/             合成引擎生成、独立网页导出和素材处理脚本
tests/               协议、曲库、音频、时钟及更新等自动化测试
```

## 协议与开发资料

- [设备 API](src/device/README.md)：连接接口、状态事件、命令参数与缓存行为。
- [MIDI 协议](docs/midi-protocol.md)：SysEx 命令与编码规则。
- [握手和表同步](docs/synchronization.md)：连接流程、表传输与校验。
- [Web Bluetooth](docs/web-bluetooth.md)：GATT 特征、分包与实琴探针。
- [资源目录](docs/catalog/README.md)：音色、节奏、曲目、曲速和素材的来源与索引。
- [本地数字钢琴引擎](src/piano-synth/README.md)：合成引擎与音频接入位置。