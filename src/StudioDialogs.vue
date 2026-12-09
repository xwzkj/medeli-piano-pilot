<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import {
  ArrowLeft,
  ChevronRight,
  Nfc,
  X,
  Bluetooth,
  Usb,
  Headphones,
  LoaderCircle,
} from "lucide-vue-next";
import ConnectionTroubleshooting from './ConnectionTroubleshooting.vue';
const { studio } = defineProps({ studio: Object }),
  s = studio.state;
const dialog = ref(null),
  name = ref(""),
  ports = ref(null),
  input = ref(""),
  output = ref(""),
  err = ref(""),
  busy = ref(false),
  service = ref(""),
  prefix = ref(new URLSearchParams(location.search).get("name") || ""),
  bleChoices = ref([]),
  bleScanning = ref(false),
  connectionPage = ref("methods"),
  nfcLinkStatus = ref("unknown"),
  usbLoading = ref(false),
  connectionTitle = ref(null);
const android = studio.device.isAndroid;
const hasUsb = studio.device.hasUsb;
const capabilities = ref(studio.device.getConnectionCapabilities());
function refreshCapabilities() {
  capabilities.value = studio.device.getConnectionCapabilities();
}
const working = computed(() => busy.value || studio.connectionBusy.value);
const connectionError = computed(() => err.value || s.connectionMessage);
const picking = computed(() => android && s.phase === "choosing");
const reconnecting = computed(() => s.autoConnecting || s.phase === "reconnecting");
const blePage = computed(() => connectionPage.value === "ble" &&
  (picking.value || !studio.connectionBusy.value) && !s.connected);
const usbPage = computed(() => connectionPage.value === "usb" && !s.connected);
const showNfcCard = computed(() => !!studio.device.openLinkSettings && nfcLinkStatus.value !== "enabled");
const dialogTitle = computed(() => {
  if (s.dialog === "connection") {
    if (blePage.value) return "选择蓝牙钢琴";
    if (usbPage.value) return "连接 USB MIDI";
    return "连接钢琴";
  }
  if (s.dialog === "save") return "保存音色配置";
  if (s.dialog === "rename") return "重命名收藏";
  return "删除收藏";
});
let usbRequest = 0;

function refreshNfcLinkStatus() {
  if (s.dialog !== "connection" || connectionPage.value !== "ble") return;
  try { nfcLinkStatus.value = studio.device.getNfcLinkStatus?.() ?? "unknown"; }
  catch { nfcLinkStatus.value = "unknown"; }
}
onMounted(() => window.addEventListener("pianopilot:foreground", refreshNfcLinkStatus));
onBeforeUnmount(() => window.removeEventListener("pianopilot:foreground", refreshNfcLinkStatus));

function showConnectionPage(page) {
  connectionPage.value = page;
  err.value = "";
  nextTick(() => {
    if (s.dialog !== "connection" || connectionPage.value !== page) return;
    dialog.value.scrollTop = 0;
    connectionTitle.value?.focus({ preventScroll: true });
  });
}
function updateBlePicker(event) {
  if (event.type === "scan") {
    bleScanning.value = event.scanning;
    if (event.scanning) bleChoices.value = [];
  } else {
    const index = bleChoices.value.findIndex(choice => choice.address === event.address);
    const choice = { address: event.address, name: event.name };
    if (index < 0) bleChoices.value.push(choice);
    else bleChoices.value[index] = choice;
  }
}
function connectBluetooth() {
  refreshCapabilities();
  if (!capabilities.value.bluetooth.supported) return;
  if (android) {
    showConnectionPage("ble");
    refreshNfcLinkStatus();
    bleChoices.value = [];
    bleScanning.value = true;
    return studio.device.connectBluetooth({ onScan: updateBlePicker }).catch(() => {});
  }
  return run(() => studio.device.connectBluetooth({
    namePrefix: prefix.value.trim() || undefined,
    serviceUUID: service.value.trim() || undefined,
  }));
}
function cancelConnection() {
  if (reconnecting.value) resetConnectionPage();
  studio.disconnect();
}
function resetConnectionPage() {
  usbRequest++;
  usbLoading.value = false;
  ports.value = null;
  input.value = "";
  output.value = "";
  showConnectionPage("methods");
}
function backToMethods() {
  if (picking.value) cancelConnection();
  resetConnectionPage();
}
function dismissDialog() {
  if (s.dialog === "connection" && picking.value) cancelConnection();
  s.dialog = "";
}
function openLinkSettings() {
  try { studio.device.openLinkSettings?.(); }
  catch { studio.notify('无法打开 Android 链接设置'); }
}
const slotLabel = (i) =>
  `${"ABCD"[Math.floor(i / 4)]} · ${String((i % 4) + 1).padStart(2, "0")}`;
watch(
  () => s.dialog,
  async (open) => {
    await nextTick();
    if (open) {
      refreshCapabilities();
      err.value = "";
      name.value =
        s.slots[s.saveIndex]?.name ||
        studio.catalog.voices.find((x) => x.id === s.voiceR1)?.name_zh ||
        "";
      if (!dialog.value.open) dialog.value.showModal();
    } else {
      resetConnectionPage();
      dialog.value?.close();
    }
  },
);
async function run(task) {
  busy.value = true;
  err.value = "";
  try {
    await task();
  } catch (e) {
    if (e.name !== "AbortError") err.value = e.message || "连接失败";
  } finally {
    busy.value = false;
  }
}
async function loadUsbPorts() {
  refreshCapabilities();
  if (!capabilities.value.midi.supported) return;
  const request = ++usbRequest;
  usbLoading.value = true;
  err.value = "";
  try {
    const nextPorts = await studio.device.listMidiPorts();
    if (request !== usbRequest || s.dialog !== "connection" || !usbPage.value) return;
    ports.value = nextPorts;
    if (!ports.value.inputs.some(port => port.id === input.value)) input.value = ports.value.inputs[0]?.id || "";
    if (!ports.value.outputs.some(port => port.id === output.value)) output.value = ports.value.outputs[0]?.id || "";
  } catch (error) {
    if (request !== usbRequest || s.dialog !== "connection" || !usbPage.value) return;
    ports.value = null;
    err.value = error.message || "无法读取 MIDI 端口，请重试。";
  } finally {
    if (request === usbRequest) usbLoading.value = false;
  }
}
function openUsbPage() {
  refreshCapabilities();
  if (!capabilities.value.midi.supported) return;
  showConnectionPage("usb");
  loadUsbPorts();
}
function connectUsb() {
  return run(() => studio.device.connectMidi({ inputId: input.value, outputId: output.value }));
}
function accept() {
  const i = s.saveIndex;
  if (s.dialog === "save") return studio.saveSlot(i, name.value);
  if (s.dialog === "rename") {
    if (!studio.writeSlot(i, { ...s.slots[i], name: name.value.trim() }))
      return;
  } else if (s.dialog === "delete") {
    if (!studio.writeSlot(i, null)) return;
  }
  s.dialog = "";
}
</script>
<template>
  <dialog
    ref="dialog"
    class="dialog-surface modal"
    aria-labelledby="studio-dialog-title"
    @cancel.prevent="dismissDialog"
    @click="
      (e) => {
        if (
          e.target === dialog &&
          (e.clientX < dialog.getBoundingClientRect().left ||
            e.clientX > dialog.getBoundingClientRect().right ||
            e.clientY < dialog.getBoundingClientRect().top ||
            e.clientY > dialog.getBoundingClientRect().bottom)
        )
          dismissDialog();
      }
    "
  >
    <header class="dialog-header">
      <h2 id="studio-dialog-title" ref="connectionTitle" tabindex="-1" autofocus>{{ dialogTitle }}</h2>
      <button type="button" class="dialog-close" aria-label="关闭弹窗" @click="dismissDialog">
        <X :size="20" aria-hidden="true" />
      </button>
    </header>
    <template v-if="s.dialog === 'connection'">
      <template v-if="blePage">
        <div v-if="picking" class="connection-info" role="status">
          <LoaderCircle v-if="bleScanning" class="spin" :size="16" />
          {{ bleScanning ? "正在搜索附近的蓝牙设备…" : bleChoices.length ? "搜索完成，请选择钢琴" : "未找到附近的蓝牙设备" }}
        </div>
        <p v-if="picking && !bleChoices.length">请在钢琴上开启蓝牙 MIDI，并确认钢琴没有被其他应用占用。</p>
        <ul v-if="picking && bleChoices.length" class="ble-picker" aria-label="附近的蓝牙设备">
          <li v-for="choice in bleChoices" :key="choice.address">
            <button type="button" class="method ble-choice" @click="studio.device.selectBluetoothCandidate(choice.address)">
              <Bluetooth :size="20" aria-hidden="true" />
              <span><b>{{ choice.name }}</b><small>{{ choice.address }}</small></span>
              <ChevronRight :size="17" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p v-if="!picking && connectionError" class="error" role="alert">{{ connectionError }}</p>
        <div v-if="showNfcCard" class="nfc-setup">
          <hr />
          <button type="button" class="method nfc-card" @click="openLinkSettings">
            <Nfc :size="20" aria-hidden="true" />
            <span><b>设置 NFC 一碰连</b><small>在下一页开启「打开支持的链接」，点「添加链接」，勾选 <strong>yun.yodrum.com</strong>。</small></span>
            <ChevronRight :size="17" aria-hidden="true" />
          </button>
        </div>
        <div class="modal-actions">
          <button type="button" class="chip-button" @click="backToMethods"><ArrowLeft :size="14" />返回</button>
          <button type="button" class="chip-button" :disabled="picking && bleScanning" @click="picking ? studio.device.rescanBluetooth() : connectBluetooth()">重新搜索</button>
        </div>
      </template>
      <template v-else-if="studio.connectionBusy.value">
        <div class="connection-info" role="status">
          <LoaderCircle v-if="!s.reconnectPaused" class="spin" :size="16" />
          {{ studio.connectionStatus.value }} {{ s.transfer }}
        </div>
        <p v-if="s.phase === 'choosing'">请在浏览器的设备列表里选择钢琴。找不到时，请确认钢琴未被其他应用占用。</p>
        <p v-else-if="s.phase === 'tables' || s.phase === 'snapshots'">同步完成前请保持钢琴开机并靠近{{ android ? '手机' : '电脑' }}。</p>
        <template v-else-if="s.phase === 'reconnecting'">
          <p v-if="s.connectionMessage">{{ s.connectionMessage }}</p>
          <p v-if="s.reconnectPaused">返回应用后将继续连接。</p>
          <p v-else-if="s.retryDelay">将在 {{ s.retryDelay / 1000 }} 秒后尝试重新连接。</p>
        </template>
        <div v-if="s.phase !== 'closing' && s.phase !== 'choosing'" class="modal-actions">
          <button type="button" class="chip-button" @click="cancelConnection">{{ reconnecting ? '取消重连' : '取消连接' }}</button>
        </div>
      </template>
      <template v-else-if="s.connected">
        <div class="connection-info">{{ s.deviceName || "钢琴" }} · 已连接</div>
        <div class="modal-actions">
          <button class="primary" @click="studio.disconnect()">断开连接</button>
        </div>
      </template>
      <template v-else-if="usbPage">
        <p>{{ android ? "用 USB 数据线把钢琴接到手机或平板。部分设备需要先开启 OTG。" : "用支持数据传输的 USB 线连接钢琴，然后选择同一台琴的输入和输出端口。" }}</p>
        <div v-if="usbLoading" class="connection-info" role="status">
          <LoaderCircle class="spin" :size="16" />正在查找 MIDI 端口…
        </div>
        <div v-else-if="ports?.inputs.length && ports?.outputs.length" class="port-controls">
          <label>输入端口<select v-model="input">
            <option v-for="port in ports.inputs" :key="port.id" :value="port.id">{{ port.name }}</option>
          </select></label>
          <label>输出端口<select v-model="output">
            <option v-for="port in ports.outputs" :key="port.id" :value="port.id">{{ port.name }}</option>
          </select></label>
        </div>
        <p v-else-if="!err" class="connection-info" role="status">未找到成对的 MIDI 端口。接好钢琴后，点「刷新端口」。</p>
        <p v-if="err && !usbLoading" class="error" role="alert">{{ err }}</p>
        <div class="modal-actions usb-actions">
          <button type="button" class="chip-button" @click="backToMethods"><ArrowLeft :size="14" />返回</button>
          <button type="button" class="chip-button" :disabled="usbLoading" @click="loadUsbPorts">刷新端口</button>
          <button v-if="ports?.inputs.length && ports?.outputs.length" type="button" class="primary" :disabled="working || usbLoading || !input || !output" @click="connectUsb">连接所选端口</button>
        </div>
      </template>
      <template v-else>
        <p>{{ android ? (hasUsb ? "开启钢琴的蓝牙 MIDI，或使用 USB 数据线连接钢琴与手机或平板。" : "开启钢琴的蓝牙 MIDI，并让钢琴靠近手机。") : "开启钢琴的蓝牙 MIDI 并让钢琴靠近电脑，或使用 USB 数据线。" }}</p>
        <button class="method" :disabled="working || !capabilities.bluetooth.supported" @click="connectBluetooth">
          <Bluetooth />
          <span><b>连接蓝牙 MIDI</b><small>{{ capabilities.bluetooth.message || (android ? '在应用中选择附近的钢琴' : '在浏览器中选择附近的钢琴') }}</small></span>
          <ChevronRight :size="17" aria-hidden="true" />
        </button>
        <button v-if="hasUsb" class="method" :disabled="working || !capabilities.midi.supported" @click="openUsbPage">
          <Usb /><span><b>USB MIDI</b><small>{{ capabilities.midi.message || '查找已连接的 MIDI 端口' }}</small></span><ChevronRight :size="17" aria-hidden="true" />
        </button>
        <div class="connection-extras">
          <details v-if="!android" class="connection-disclosure">
            <summary>蓝牙连接选项</summary>
            <label>设备名称前缀<input v-model="prefix" placeholder="可选" /></label>
            <label>自定义服务 UUID<input v-model="service" placeholder="可选" /></label>
          </details>
          <ConnectionTroubleshooting :android="android" />
        </div>
        <p v-if="connectionError && !working" class="error" role="alert">{{ connectionError }}</p>
        <p class="local-note">
          <Headphones :size="16" />本地模式可试听歌曲与基础节拍。
        </p>
        <div class="modal-actions">
          <button type="button" class="chip-button" @click="s.dialog = ''">暂不连接</button>
        </div></template
      ></template
    >
    <form v-else @submit.prevent="accept">
      <template v-if="s.dialog === 'save'"
        ><label
          >存储位置<select v-model.number="s.saveIndex">
            <option v-for="(_, i) in s.slots" :value="i">
              {{ slotLabel(i) }}　{{ s.slots[i]?.name || "空位置" }}
            </option>
          </select></label
        >
        <p v-if="s.slots[s.saveIndex]">
          保存会替换此位置的「{{ s.slots[s.saveIndex].name }}」。
        </p></template
      ><label v-if="s.dialog !== 'delete'"
        >配置名称<input v-model="name" required maxlength="48"
      /></label>
      <p v-else>
        删除 {{ slotLabel(s.saveIndex) }} 的「{{
          s.slots[s.saveIndex]?.name
        }}」？
      </p>
      <div class="modal-actions">
        <button type="button" class="chip-button" @click="s.dialog = ''">
          取消</button
        ><button
          type="submit"
          class="primary"
          :class="{ 'modal-delete': s.dialog === 'delete' }"
          :disabled="s.dialog !== 'delete' && !name.trim()"
        >
          {{ s.dialog === "delete" ? "删除" : "保存" }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.method:disabled {
  opacity: 1;
  color: var(--on-surface-variant);
  background: var(--surface-container-high);
}
.method:disabled > svg, .method:disabled b { opacity: .5; }
.method small { line-height: 1.5; white-space: normal; }
.ble-picker {
  margin: 0;
  padding: 0;
  list-style: none;
}
.ble-choice svg {
  flex: none;
}
.ble-choice b {
  overflow-wrap: anywhere;
}
.nfc-setup hr {
  margin: 16px 0 12px;
  border: 0;
  border-top: 1px solid var(--line);
}
.nfc-card {
  background: var(--secondary-container);
}
.nfc-card:hover {
  background: var(--surface-container-high);
}
.nfc-card small {
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.usb-actions {
  flex-wrap: wrap;
}
</style>
