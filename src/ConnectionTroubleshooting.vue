<script setup>
defineProps({ android: Boolean })
</script>

<template>
  <details class="connection-disclosure connection-help">
    <summary>疑难解答</summary>
    <ul v-if="!android">
      <li>安卓和 Windows：请使用最新版 Chrome 或 Edge 浏览器打开本页面，避免使用微信等应用内置浏览器。</li>
      <li>iPhone / iPad（iOS / iPadOS 18 及以上）：安装 <a href="https://apps.apple.com/cn/app/beacio/id6761301368" target="_blank" rel="noopener noreferrer">Beacio（App Store）</a> 后，在「设置 → App → Safari → 扩展 → beacio」启用扩展，并允许其访问本网站。然后继续用 Safari 打开本页面，刷新后连接蓝牙 MIDI。此扩展提供 Web Bluetooth 支持，USB MIDI 是否可用仍以按钮提示为准。</li>
      <li>网页连接需要 HTTPS 或 localhost。蓝牙 MIDI 需要 Web Bluetooth，USB MIDI 需要 Web MIDI；支持情况以连接按钮的提示为准。首次连接时，请允许所需的蓝牙或 MIDI 权限（含 SysEx）。</li>
    </ul>
    <ul>
      <li>蓝牙找不到钢琴：确认钢琴和系统蓝牙已开启，设备相距较近，并关闭其他占用钢琴 MIDI 的应用。{{ android ? '请允许应用访问附近的设备；Android 11 及更早版本还需要定位权限并开启系统定位。' : '若曾拒绝授权，请在浏览器的网站设置中检查权限后重试。' }}</li>
      <li>USB 找不到端口：使用支持数据传输的 USB 线，接到琴的 USB TO HOST 端口；手机或平板需支持 USB 主机模式，必要时开启 OTG。重新插拔后刷新端口，选择同一台琴的输入和输出。</li>
    </ul>
  </details>
</template>

<style scoped>
.connection-help { line-height:1.65; }
ul { margin:10px 0 0; padding-left:20px; }
li + li { margin-top:8px; }
a { color:var(--primary, var(--palette-green, #365d43)); text-decoration:underline; }
</style>
