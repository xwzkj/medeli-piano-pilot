<script setup>
import { computed, ref } from 'vue'
import { Bluetooth, Link2, Piano, Usb } from 'lucide-vue-next'
import EditorSheet from './EditorSheet.vue'
import ConnectionTroubleshooting from '../../ConnectionTroubleshooting.vue'
import AppUpdates from './AppUpdates.vue'

const props = defineProps({ topic: {type:String,required:true}, studio:{type:Object,required:true} })
const emit = defineEmits(['close'])
const guide = ref('ble')
const title = computed(() => props.topic === 'guide' ? '连接操作指南' : '关于钢琴助手')
const android = props.studio.device.isAndroid
const hasUsb = props.studio.device.hasUsb
const troubleshooting = computed(() => {
  if (guide.value === 'usb') {
    return android
      ? '确认已开启 OTG，数据线插在琴的 USB TO HOST 端口。重新插拔后，在连接面板刷新 MIDI 端口。'
      : '检查 USB 线是否支持数据传输。重新插拔钢琴，在连接面板刷新端口，并核对浏览器的网站 MIDI 权限。'
  }
  return android
    ? '开启系统蓝牙，允许应用访问附近的设备，并关闭正在占用钢琴蓝牙 MIDI 的其他应用。'
    : '确认蓝牙已开启，并关闭正在占用钢琴 MIDI 连接的其他应用。通过 HTTPS 或 localhost 在支持 Web Bluetooth 的浏览器打开本页面。'
})
const steps = {
  ble:[['开启钢琴蓝牙','打开钢琴电源，在琴上启用蓝牙 MIDI （通常默认启用）。确保琴与此设备相距较近。'],['选择蓝牙设备',android ? '点击「连接钢琴」，选择「连接蓝牙 MIDI」，然后在应用的设备列表中选中钢琴。' : '点击「连接钢琴」，选择「蓝牙 MIDI」，再在浏览器弹窗里选中琴的 MIDI 端。'],['同步设备数据','保持钢琴开机。连接面板会显示正在同步的项目，同步完成后会显示钢琴已连接。']],
  usb:[['接入数据线','使用带数据传输功能的 USB 线连接钢琴的 USB TO HOST 端口。手机或平板可使用支持数据传输的转接头。'],android ? ['查找 MIDI 端口','确认手机或平板支持 USB 主机模式（OTG）。点击「连接钢琴」，选择「USB MIDI」查找端口。'] : ['允许 MIDI 权限','点击「连接钢琴」，选择「USB MIDI」，允许浏览器访问 MIDI 设备与系统专属消息（SysEx）。'],['配对输入与输出','从两个端口列表中选中同一台琴，再点击「连接所选端口」开始同步。']],
}
const sheet = ref(null)
let openConnectionAfterClose = false
function connect() {
  openConnectionAfterClose = true
  sheet.value.requestClose()
}
function closed() {
  emit('close')
  if (openConnectionAfterClose) props.studio.openConnection()
}
</script>

<template>
  <EditorSheet ref="sheet" :title="title" @close="closed">
    <section v-if="topic === 'guide'" class="support-content">
      <div v-if="hasUsb" class="guide-modes" aria-label="指南连接方式"><button type="button" :aria-pressed="guide==='ble'" @click="guide='ble'"><Bluetooth :size="16"/>蓝牙 MIDI</button><button type="button" :aria-pressed="guide==='usb'" @click="guide='usb'"><Usb :size="16"/>USB MIDI</button></div>
      <ol class="steps"><li v-for="([label,description],index) in steps[guide]" :key="label"><span>{{index+1}}</span><div><h3>{{ label }}</h3><p>{{ description }}</p></div></li></ol>
      <details class="tip"><summary>找不到我的钢琴</summary><p>{{ troubleshooting }}</p></details>
      <ConnectionTroubleshooting :android="android" />
      <button type="button" class="connect" @click="connect"><Link2 :size="16"/>{{ studio.state.connected ? '管理连接' : '连接钢琴' }}</button>
    </section>
    <section v-else class="support-content about">
      <div class="about-brand">
        <div class="brand-heading"><span class="brand-icon"><Piano :size="25" :stroke-width="1.5" aria-hidden="true" /></span><div><span class="brand-eyebrow">PIANO PILOT</span><h3>美得理钢琴助手</h3></div></div>
        <p class="brand-description">{{ android ? '基于原应用协议数据复刻，为 Android 手机和平板带来更顺手的钢琴控制体验。' : '基于原应用协议数据复刻，在电脑、手机和平板浏览器中轻松控制钢琴。' }}</p>
      </div>
      <AppUpdates />
      <dl><div><dt>参考的原应用版本</dt><dd>1.0.9</dd></div><div><dt>支持的连接方式</dt><dd>{{ hasUsb ? '蓝牙 MIDI / USB MIDI' : '蓝牙 MIDI' }}</dd></div></dl>
      <p class="about-footnote">独立非官方项目，与美得理 / 得理乐器官方无关。<br>使用 AI 辅助构建。</p>
    </section>
  </EditorSheet>
</template>
<style scoped>
.support-content { font-size:14px; color:var(--palette-ink, #354b3c); line-height:1.65; }.support-content p { margin:4px 0 10px; color:var(--palette-muted, #617063); }.guide-modes,.guide-modes button,.connect { display:flex; align-items:center; gap:8px; }.guide-modes { border-radius:14px; padding:4px; gap:4px; background:var(--palette-surface-container-high, #e9eee3); }.guide-modes button { flex:1; justify-content:center; min-height:38px; padding:6px 10px; border:0; border-radius:11px; color:var(--palette-on-surface-variant, #4c6251); background:transparent; font:inherit; cursor:pointer; }.guide-modes button[aria-pressed=true] { background:var(--palette-surface-container-lowest, #fffefa); color:var(--palette-green, #2b5037); box-shadow:0 1px 3px #27412b1a; }
.steps { padding:4px 0 0; list-style:none; }.steps li { display:flex; gap:13px; margin:19px 0; }.steps li>span { display:grid; place-items:center; flex:0 0 28px; height:28px; border-radius:50%; background:var(--palette-secondary-container, #dae6d2); color:var(--palette-on-secondary-container, #2d5339); font-weight:650; }.steps h3 { font-size:15px; color:var(--palette-ink, #2d4435); margin:1px 0 4px; }.steps p { margin:0; }.tip { padding:12px 15px; background:var(--palette-surface-container-low, #eff2e9); border-radius:12px; margin:10px 0; }.tip summary { font-weight:600; cursor:pointer; }.tip p { margin:10px 0 0; }
.connect { border:0; cursor:pointer; font:inherit; font-size:13px; font-weight:600; padding:9px 14px; border-radius:100px; margin-top:18px; color:var(--on-dark); background:var(--palette-green, #365d43); }
.about { display:grid; gap:20px; }
.about-brand { padding:4px 0 0; }
.brand-heading { display:flex; align-items:center; gap:12px; }
.brand-icon { display:grid; place-items:center; flex:none; width:48px; height:48px; border-radius:15px; background:var(--secondary-container); color:var(--on-secondary-container); }
.brand-eyebrow { display:block; margin-bottom:2px; color:var(--muted); font-size:10px; font-weight:650; letter-spacing:.14em; line-height:1.4; }
.about-brand h3 { margin:0; color:var(--ink); font-size:22px; line-height:1.3; font-weight:650; letter-spacing:-.04em; }
.support-content .brand-description { max-width:46ch; margin:13px 0 0; color:var(--on-surface-variant); font-size:13px; line-height:1.75; }
.about dl { margin:0; font-size:12px; }
.about dl div { display:flex; justify-content:space-between; gap:16px; padding:9px 0; border-bottom:1px solid var(--line); }
.about dt { color:var(--muted); flex:none; }
.about dd { margin:0; color:var(--ink); text-align:right; }
.support-content .about-footnote { margin:-5px 0 0; color:var(--muted); font-size:11px; line-height:1.8; }
@media(max-width:360px) { .about-brand h3 { font-size:20px; }.about { gap:17px; } }
</style>
