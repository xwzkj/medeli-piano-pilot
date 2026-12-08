<script setup>
import { computed, ref, onMounted } from 'vue'
import { ArrowLeft, ArrowUpRight, Bluetooth, ChevronRight, FileText, Info, Link2, LockKeyhole, RefreshCw, ShieldCheck, Usb } from 'lucide-vue-next'
import EditorSheet from './EditorSheet.vue'

const props = defineProps({ topic: {type:String,required:true}, studio:{type:Object,required:true} })
const emit = defineEmits(['close'])
const guide = ref('ble')
const detail = ref('')
const titles = {guide:'连接操作指南',about:'关于钢琴助手',security:'安全中心',permissions:'系统权限管理',sharing:'第三方信息共享清单'}
const title = computed(() => titles[detail.value || props.topic])
const docsBase = 'https://yun.yodrum.com/extern/'
const agreements = [['用户服务协议','Service_Agreement.html'],['隐私政策','Privacy_Policy.html'],['儿童隐私政策','Child_Privacy_Policy.html']]
const services = [
  {name:'友盟统计分析服务 SDK',data:'设备标识符与设备型号、网络状态、软件版本及崩溃日志。'},
  {name:'友盟应用性能监测服务 SDK',data:'设备标识符、MAC 地址、SIM 卡 IMSI、地理位置等设备信息。'},
]
const steps = {
  ble:[['开启钢琴蓝牙','打开钢琴电源，在琴上启用蓝牙 MIDI。确保琴与电脑或手机相距较近。'],['选择蓝牙设备','点击「连接钢琴」，选择「蓝牙 MIDI」，再在浏览器弹窗里选中琴的 MIDI 端。'],['等待同步','保持钢琴开机。同步音色、节奏和曲目后，连接面板会显示钢琴已连接。']],
  usb:[['接入数据线','使用带数据传输功能的 USB 线连接钢琴的 USB TO HOST 端口。手机或平板可使用支持数据传输的转接头。'],['允许 MIDI 权限','点击「连接钢琴」，选择「USB MIDI」，允许浏览器访问 MIDI 设备与系统专属消息（SysEx）。'],['配对输入与输出','从两个端口列表中选中同一台琴，再点击「连接所选端口」开始同步。']],
}
const permissions = ref({ midi:'读取中', bluetooth:'读取中' })
const busy = ref(false)
let revision = 0
async function inspectPermissions() {
  const token = ++revision
  busy.value = true
  const statusNames = {granted:'已允许',denied:'已阻止',prompt:'使用时询问'}
  const readMidi = async () => {
    if (!navigator.requestMIDIAccess) return '浏览器不支持'
    try { return statusNames[(await navigator.permissions.query({name:'midi',sysex:true})).state] || '由浏览器管理' }
    catch { return '由浏览器管理' }
  }
  const readBluetooth = async () => {
    if (!navigator.bluetooth) return '浏览器不支持'
    if (!navigator.bluetooth.getDevices) return '由浏览器管理'
    try { const devices = await navigator.bluetooth.getDevices(); return devices.length ? `已授权 ${devices.length} 台设备` : '尚未授权设备' }
    catch { return '由浏览器管理' }
  }
  const [midi, bluetooth] = await Promise.all([readMidi(), readBluetooth()])
  if (token === revision) { permissions.value = {midi,bluetooth}; busy.value = false }
}
function openPermissions() { detail.value = 'permissions'; inspectPermissions() }
function connect() { emit('close'); props.studio.openConnection() }
function close() { if (detail.value) detail.value=''; else emit('close') }
onMounted(() => { if (props.topic === 'permissions') inspectPermissions() })
</script>

<template>
  <EditorSheet :title="title" @close="close">
    <section v-if="topic === 'guide'" class="support-content">
      <div class="guide-modes" aria-label="指南连接方式"><button type="button" :aria-pressed="guide==='ble'" @click="guide='ble'"><Bluetooth :size="16"/>蓝牙 MIDI</button><button type="button" :aria-pressed="guide==='usb'" @click="guide='usb'"><Usb :size="16"/>USB MIDI</button></div>
      <ol class="steps"><li v-for="([label,description],index) in steps[guide]" :key="label"><span>{{index+1}}</span><div><h3>{{ label }}</h3><p>{{ description }}</p></div></li></ol>
      <details class="tip"><summary>找不到我的钢琴</summary><p>{{ guide === 'ble' ? '确认手机或电脑蓝牙已开启，并关闭正在占用钢琴 MIDI 连接的其他应用。使用支持 Web Bluetooth 的浏览器，通过 HTTPS 或 localhost 打开本页面。' : '检查 USB 线是否支持数据传输。重新插拔钢琴，在连接面板刷新端口；核对浏览器的网站 MIDI 权限。' }}</p></details>
      <button type="button" class="connect" @click="connect"><Link2 :size="16"/>{{ studio.state.connected ? '管理连接' : '连接钢琴' }}</button>
    </section>
    <section v-else-if="topic === 'about'" class="support-content about">
      <div class="about-brand"><span>MEDELI</span><h3>美得理钢琴助手</h3><p>Piano Pilot</p></div>
      <dl><div><dt>原应用版本</dt><dd>1.0.9</dd></div><div><dt>支持的连接方式</dt><dd>蓝牙 MIDI / USB MIDI</dd></div></dl>
      <a class="link-row" href="https://beian.miit.gov.cn" target="_blank" rel="noopener noreferrer">原应用备案 · 沪ICP备20017431号-5A <ArrowUpRight :size="17"/></a>
    </section>
    <section v-else class="support-content security">
      <button v-if="detail" type="button" class="back" @click="detail=''"><ArrowLeft :size="16"/>返回安全中心</button>
      <template v-if="!detail">
        <a v-for="[name,path] in agreements" :key="path" class="link-row" :href="docsBase + path" target="_blank" rel="noopener noreferrer"><FileText :size="17"/><span>{{name}}</span><ArrowUpRight :size="16"/></a>
        <button type="button" class="link-row" @click="openPermissions"><LockKeyhole :size="17"/><span>系统权限管理</span><ChevronRight :size="16"/></button>
        <button type="button" class="link-row" @click="detail='sharing'"><ShieldCheck :size="17"/><span>第三方信息共享清单</span><ChevronRight :size="16"/></button>
        <a href="tel:4008328817" class="contact">美得理服务热线　400–832–8817</a>
      </template>
      <template v-else-if="detail === 'permissions'">
        <dl><div><dt>蓝牙设备访问</dt><dd>{{permissions.bluetooth}}</dd></div><div><dt>MIDI 系统专属消息</dt><dd>{{permissions.midi}}</dd></div></dl>
        <p>点击地址栏旁的网站信息图标，在网站设置中管理此页面的设备授权。</p>
        <button type="button" class="minor" :disabled="busy" @click="inspectPermissions"><RefreshCw :size="15"/>刷新权限状态</button>
      </template>
      <template v-else>
        <p class="notice"><Info :size="17"/>以下为原 Android 应用公开的 SDK 清单。</p>
        <details v-for="service in services" :key="service.name" class="tip"><summary>{{service.name}}</summary><dl>
          <div><dt>公司主体</dt><dd>友盟同欣（北京）科技有限公司</dd></div><div><dt>使用目的</dt><dd>应用性能和稳定性监测</dd></div><div><dt>使用场景</dt><dd>使用原应用期间</dd></div><div><dt>收集方式</dt><dd>SDK 自行采集</dd></div><div><dt>数据类型</dt><dd>{{service.data}}</dd></div>
        </dl><div class="service-links"><a href="https://devs.umeng.com/" target="_blank" rel="noopener noreferrer">官方网站 ↗</a><a href="https://developer.umeng.com/docs/147377/detail/209997" target="_blank" rel="noopener noreferrer">SDK 隐私政策 ↗</a></div></details>
      </template>
    </section>
  </EditorSheet>
</template>
<style scoped>
.support-content { font-size:14px; color:#354b3c; line-height:1.65; }.support-content p { margin:4px 0 10px; color:#617063; }.guide-modes,.guide-modes button,.connect,.minor,.back,.notice,.link-row { display:flex; align-items:center; gap:8px; }.guide-modes { border-radius:14px; padding:4px; gap:4px; background:#e9eee3; }.guide-modes button { flex:1; justify-content:center; min-height:38px; padding:6px 10px; border:0; border-radius:11px; color:#4c6251; background:transparent; font:inherit; cursor:pointer; }.guide-modes button[aria-pressed=true] { background:#fffefa; color:#2b5037; box-shadow:0 1px 3px #27412b1a; }
.steps { padding:4px 0 0; list-style:none; }.steps li { display:flex; gap:13px; margin:19px 0; }.steps li>span { display:grid; place-items:center; flex:0 0 28px; height:28px; border-radius:50%; background:#dae6d2; color:#2d5339; font-weight:650; }.steps h3 { font-size:15px; color:#2d4435; margin:1px 0 4px; }.steps p { margin:0; }.tip { padding:12px 15px; background:#eff2e9; border-radius:12px; margin:10px 0; }.tip summary { font-weight:600; cursor:pointer; }.tip p { margin:10px 0 0; }
.connect,.minor,.back { border:0; cursor:pointer; font:inherit; font-size:13px; font-weight:600; padding:9px 14px; border-radius:100px; }.connect { margin-top:18px; color:#fff; background:#365d43; }.minor,.back { color:#34533d; background:#e6ecdf; }.back { margin:0 0 12px; }
.link-row { min-height:48px; text-decoration:none; border:0; border-bottom:1px solid #dbe2d5; background:transparent; width:100%; color:#334d3b; font:inherit; text-align:left; cursor:pointer; padding:10px 4px; }.link-row span { flex:1; }.link-row:hover { color:#1a6b3e; }.contact { display:block; margin-top:18px; color:#506754; }.about-brand { background:#e7eddc; border-radius:18px; padding:22px; }.about-brand span { font-size:12px; font-weight:700; letter-spacing:.18em; }.about-brand h3 { margin:12px 0 0; font-size:24px; letter-spacing:-.04em; }.about-brand p { margin:0; }
dl { margin:12px 0; } dl div { display:flex; justify-content:space-between; gap:16px; padding:9px 0; border-bottom:1px solid #e2e7da; }dt { color:#687668; flex:none; }dd { margin:0; text-align:right; }.notice { align-items:flex-start; }.notice svg { flex:none; margin-top:3px; }.service-links { display:flex; gap:16px; }.service-links a { color:#386542; }
</style>
