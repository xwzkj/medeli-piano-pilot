<script setup>
import { computed, inject, ref } from 'vue'
import { BookOpen, ChevronRight, Info, LampDesk, Link2, MonitorSpeaker, Palette, Piano, Sun, Wallpaper } from 'lucide-vue-next'
import { DEFAULT_THEME_COLOR, themeKey } from '../theme.js'
import SettingsInfo from './editors/SettingsInfo.vue'
import ThemeColorPicker from './editors/ThemeColorPicker.vue'
import { configValue } from './editors/voiceOptions.js'
import options from '../../docs/catalog/editor-options.json'

const props = defineProps({ studio: {type:Object,required:true} })
const s = computed(() => props.studio.state)
const { preference, available, activeSystem, setColor, resetColor, toggleSystem } = inject(themeKey)
const manualColor = computed(() => preference.value.color ?? DEFAULT_THEME_COLOR)
const topic = ref('')
const pickingColor = ref(false)
const localSupported = computed(() => s.value.localSupported || configValue(props.studio.cfg,'G_LOCAL') != null)
const hasTheme = computed(() => Number(s.value.ledThemeType) > 0)
const themes = computed(() => {
  const table = configValue(props.studio.cfg, 'LT_MAX')
  const ids = table?.[s.value.ledThemeType]
  const zh = configValue(props.studio.cfg, 'LT_CN') || []
  const en = configValue(props.studio.cfg, 'LT_EN') || []
  if (!Array.isArray(ids)) return []
  return ids.map((id,index) => ({value:index, name:zh[Number(id)-1] || en[Number(id)-1] || `主题 ${index+1}`}))
})
const hasControls = computed(() => localSupported.value || hasTheme.value || s.value.ledBrightnessSupported)
const connecting = props.studio.connectionBusy
const android = props.studio.device.isAndroid
const hasUsb = props.studio.device.hasUsb
const version = __APP_VERSION__
const cards = [
  ['updates','版本与更新',`当前版本 v${version}`,Info],
  ['guide','连接操作指南',hasUsb ? '蓝牙 MIDI 与 USB MIDI' : '蓝牙 MIDI',BookOpen],
  ['about','关于钢琴助手','项目来源与支持的设备',Info],
]
</script>
<template>
  <div class="settings-page">
    <section class="device-card" aria-label="设备连接">
      <div class="device-icon"><Piano :size="32" :stroke-width="1.5" /></div>
      <div class="device-label"><span><i :class="{online:s.connected}"/>{{ s.connected ? '已连接' : connecting ? (android ? studio.connectionStatus.value : '正在连接') : '未连接' }}</span>
        <h2>{{ s.connected || connecting ? (s.deviceName || '钢琴设备') : '连接你的钢琴' }}</h2>
        <p>{{ s.connected ? '音色和演奏参数已与设备同步。' : connecting ? (s.connectionMessage || '正在读取设备信息。') : hasUsb ? '使用蓝牙或 USB MIDI，在这里调节钢琴。' : '通过蓝牙 MIDI，在这里调节钢琴。' }}</p>
      </div>
      <button type="button" class="device-action" @click="studio.openConnection()"><Link2 :size="16"/>{{ s.connected ? '管理连接' : connecting ? '查看进度' : '连接钢琴' }}</button>
    </section>
    <section class="setting-card" aria-labelledby="appearance-title">
      <div class="card-title"><h3 id="appearance-title">应用外观</h3></div>
      <div class="setting-row theme-color-row">
        <span class="row-icon"><Palette :size="20" aria-hidden="true" /></span>
        <div class="row-text">
          <b>主题色</b>
          <small v-if="activeSystem">关闭系统配色后可手动选择</small>
          <small v-else>选色后会更新整个界面</small>
        </div>
        <div class="theme-color-controls">
          <button id="theme-color" type="button" class="color-picker" :disabled="activeSystem" aria-label="选择主题色" aria-haspopup="dialog" @click="pickingColor = true">
            <span class="color-preview" :style="{ backgroundColor: activeSystem ? 'var(--green)' : manualColor }" aria-hidden="true"></span>
            <span>{{ activeSystem ? '系统配色' : manualColor.toUpperCase() }}</span>
          </button>
          <button type="button" class="chip-button" :disabled="activeSystem || manualColor === DEFAULT_THEME_COLOR" @click="resetColor">恢复默认</button>
        </div>
      </div>
      <div v-if="available" class="setting-row">
        <span class="row-icon"><Wallpaper :size="20" aria-hidden="true" /></span>
        <div class="row-text">
          <b id="monet-label">跟随安卓系统配色</b>
          <small id="monet-description">使用系统从壁纸或主题生成的颜色</small>
        </div>
        <button type="button" role="switch" class="toggle" aria-labelledby="monet-label" aria-describedby="monet-description" :aria-checked="activeSystem" @click="toggleSystem"><i /></button>
      </div>
    </section>
    <section class="setting-card" aria-label="琴上设置"><div class="card-title"><h3>琴上设置</h3></div>
      <div v-if="!hasControls" class="empty-state"><span class="row-icon"><MonitorSpeaker :size="21" /></span><div><b>{{ s.connected ? '此机型未提供可调设置' : '等待设备配置' }}</b><p>{{ s.connected ? '仍可通过音色页编辑设备支持的演奏参数。' : '连接后可查看本机键盘发声与机型支持的灯光选项。' }}</p></div></div>
      <template v-else>
        <div v-if="localSupported" class="setting-row"><span class="row-icon"><Piano :size="20"/></span><div class="row-text"><b id="local-label">本机键盘发声</b><small>按下琴键时直接触发钢琴内置音源</small></div><button type="button" role="switch" aria-labelledby="local-label" :aria-checked="Boolean(s.local)" class="toggle" @click="studio.change('local',!s.local)"><i/></button></div>
        <label v-if="s.ledBrightnessSupported" class="setting-row"><span class="row-icon"><Sun :size="20"/></span><span class="row-text"><b>幻彩呼吸灯亮度</b></span><select :value="s.ledBrightness" @change="studio.change('ledBrightness',Number($event.target.value))"><option v-for="(name,index) in options.led_brightness.zh" :key="index" :value="index">{{name}}</option></select></label>
        <label v-if="hasTheme" class="setting-row"><span class="row-icon"><LampDesk :size="20"/></span><span class="row-text"><b>灯光主题</b></span><select :disabled="!themes.length" :value="s.ledTheme" @change="studio.change('ledTheme',Number($event.target.value))"><option v-if="!themes.length" :value="s.ledTheme">设备未提供主题列表</option><option v-for="theme in themes" :value="theme.value" :key="theme.value">{{ theme.name }}</option></select></label>
      </template>
    </section>
    <section class="setting-card" aria-label="帮助与信息"><div class="card-title"><h3>帮助与信息</h3></div>
      <button v-for="[key,title,subtitle,icon] in cards" :key="key" type="button" class="setting-row nav-row" @click="topic=key">
        <span class="row-icon"><component :is="icon" :size="20" /></span><span class="row-text"><b>{{title}}</b><small>{{subtitle}}</small></span><ChevronRight :size="19"/>
      </button>
    </section>
    <ThemeColorPicker v-if="pickingColor" :color="manualColor" @apply="setColor" @close="pickingColor = false" />
    <SettingsInfo v-if="topic" :topic="topic" :studio="studio" @close="topic=''"/>
  </div>
</template>
<style scoped>
.settings-page { display:grid; gap:18px; color:var(--palette-ink, #293f31); }.settings-page * { box-sizing:border-box; }.settings-page button,.settings-page select { font-family:inherit; }.settings-page button { cursor:pointer; }
.device-card,.setting-card { border-radius:var(--card-radius); box-shadow:var(--card-shadow); background:var(--surface-container-low); overflow:hidden; }.device-card { background:var(--card-container); padding:24px; display:flex; gap:18px; align-items:center; }.device-icon { flex:none; width:62px; height:62px; border-radius:18px; color:var(--palette-hero-tint, #e5efd9); background:var(--palette-green, #365741); display:grid; place-items:center; }.device-label { flex:1; min-width:0; }.device-label span { display:flex; gap:6px; align-items:center; color:var(--palette-on-surface-variant, #536654); font-size:12px; }.device-label span i { width:7px; height:7px; background:var(--palette-outline, #849282); border-radius:50%; }.device-label span i.online { background:#4a8049; }.device-label h2 { margin:3px 0 0; font-size:clamp(21px,2.4vw,28px); letter-spacing:-.045em; overflow-wrap:anywhere; }.device-label p,.empty-state p { margin:4px 0 0; color:var(--palette-on-surface-variant, #5e6d5f); line-height:1.55; font-size:13px; }
.device-action { display:flex; align-items:center; justify-content:center; gap:7px; border:0; border-radius:100px; min-height:38px; padding:7px 16px; color:var(--on-dark); background:var(--palette-green, #345c42); font-size:13px; font-weight:600; }.device-action:hover { background:var(--palette-primary-hover, #254731); }.card-title { padding:18px 21px 11px; }.card-title h3 { margin:0; font-size:17px; letter-spacing:-.025em; }.empty-state,.setting-row { display:flex; align-items:center; gap:14px; padding:14px 21px; }.empty-state { padding-top:8px; padding-bottom:19px; }.row-icon { flex:none; display:grid; place-items:center; width:39px; height:39px; border-radius:12px; color:var(--palette-on-surface-variant, #526c55); background:var(--palette-surface-container-low, #edf1e7); }.empty-state b,.row-text b { font-weight:650; font-size:14px; }.setting-row { min-height:70px; width:100%; background:transparent; border:0; text-align:left; color:inherit; }.setting-row + .setting-row { border-top:1px solid var(--palette-line, #e8ece2); }.row-text { min-width:0; flex:1; display:grid; gap:2px; }.row-text small { color:var(--palette-muted, #6b796c); font-size:12px; }.setting-row select { max-width:53%; color:var(--palette-on-surface-variant, #34543c); border:1px solid var(--palette-line, #ccd7c8); border-radius:9px; background:var(--palette-surface-container-lowest, #f5f7f0); min-height:36px; padding:5px 8px; font-size:13px; }.nav-row>svg { color:var(--palette-muted, #778578); }.nav-row:hover { background:var(--surface-container-high); }
.toggle { display:flex; align-items:center; width:48px; height:28px; border-radius:100px; background:var(--palette-surface-container-high, #e1e5dc); border:2px solid var(--palette-outline, #798579); padding:3px; }.toggle i { width:16px; height:16px; background:var(--palette-outline, #738071); border-radius:50%; }.toggle[aria-checked=true] { justify-content:flex-end; border-color:var(--palette-green, #466c4e); background:var(--palette-green, #466c4e); }.toggle[aria-checked=true] i { width:19px; height:19px; background:var(--surface-container-lowest); }
.theme-color-controls { display:flex; align-items:center; gap:8px; }
.color-picker { min-height:44px; display:flex; align-items:center; gap:8px; padding:0 11px 0 7px; border-radius:12px; background:var(--surface-container-high); color:var(--on-surface-variant); font-size:12px; font-variant-numeric:tabular-nums; }
.color-preview { width:24px; height:24px; border:1px solid var(--line); border-radius:7px; }
.settings-page .color-picker:disabled { cursor:default; }
.theme-color-controls .chip-button { min-height:40px; }
.toggle { flex:none; }
@media(max-width:460px) {
  .theme-color-row { display:grid; grid-template-columns:auto minmax(0,1fr); }
  .theme-color-controls { grid-column:2; flex-wrap:wrap; }
}
@media(max-width:560px) { .settings-page { gap:13px; }.device-card { flex-wrap:wrap; gap:11px; padding:17px; }.device-icon { width:48px; height:48px; border-radius:13px; }.device-action { margin-left:59px; }.device-label { flex-basis:calc(100% - 60px); }.card-title { padding:16px 16px 8px; }.setting-row,.empty-state { padding-left:16px; padding-right:16px; gap:10px; } }
</style>
