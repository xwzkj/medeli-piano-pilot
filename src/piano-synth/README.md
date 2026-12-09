# 本地数字钢琴引擎

此目录内含完整 DSP、AudioWorklet、客户端及生成器。构建美得理网页时运行仓库根目录的 `npm run build`，先从这里的源码生成 Worklet 与 ES module，然后打入 Vite 应用与独立 `Piano Pilot.html`。

MIDI 事件接入位于 `../audio.js`，时间统一使用宿主 `AudioContext` 绝对秒；MIDI 曲目解析和踏板/定位状态在 `../piano-score.js`。引擎不读外部采样，也不依赖独立钢琴合成器仓库。
