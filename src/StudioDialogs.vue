<script setup>
import { ref, computed, watch, nextTick } from "vue";
import {
  X,
  Bluetooth,
  Usb,
  Headphones,
  Bookmark,
  LoaderCircle,
} from "lucide-vue-next";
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
  prefix = ref(new URLSearchParams(location.search).get("name") || "");
const working = computed(() => busy.value || studio.connectionBusy.value);
const connectionError = computed(() => err.value || s.connectionMessage);
function connectBluetooth() {
  return run(() => studio.device.connectBluetooth({
    namePrefix: prefix.value.trim() || undefined,
    serviceUUID: service.value.trim() || undefined,
  }));
}
function cancelConnection() {
  studio.disconnect();
}
const slotLabel = (i) =>
  `${"ABCD"[Math.floor(i / 4)]} · ${String((i % 4) + 1).padStart(2, "0")}`;
watch(
  () => s.dialog,
  async (open) => {
    await nextTick();
    if (open) {
      err.value = "";
      name.value =
        s.slots[s.saveIndex]?.name ||
        studio.catalog.voices.find((x) => x.id === s.voiceR1)?.name_zh ||
        "";
      if (!dialog.value.open) dialog.value.showModal();
    } else dialog.value?.close();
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
async function midi() {
  await run(async () => {
    ports.value = await studio.device.listMidiPorts();
    input.value = ports.value.inputs[0]?.id || "";
    output.value = ports.value.outputs[0]?.id || "";
    if (!input.value || !output.value)
      err.value = "未发现成对的 MIDI 端口，请连接钢琴后刷新。";
  });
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
    class="modal"
    @close="s.dialog = ''"
    @click="
      (e) => {
        if (
          e.target === dialog &&
          (e.clientX < dialog.getBoundingClientRect().left ||
            e.clientX > dialog.getBoundingClientRect().right ||
            e.clientY < dialog.getBoundingClientRect().top ||
            e.clientY > dialog.getBoundingClientRect().bottom)
        )
          s.dialog = '';
      }
    "
  >
    <div class="modal-top">
      <span class="icon-tile"
        ><component
          :is="s.dialog === 'connection' ? Bluetooth : Bookmark"
          :size="21" /></span
      ><button class="round-icon" aria-label="关闭弹窗" @click="s.dialog = ''">
        <X />
      </button>
    </div>
    <template v-if="s.dialog === 'connection'"
      ><h2>连接钢琴</h2>
      <p>开启钢琴的蓝牙 MIDI 并让钢琴靠近电脑，或使用 USB 数据线。</p>
      <template v-if="studio.connectionBusy.value">
        <div class="connection-info" role="status">
          <LoaderCircle class="spin" :size="16" />
          {{ studio.connectionStatus.value }} {{ s.transfer }}
        </div>
        <p v-if="s.phase === 'choosing'">请在浏览器的设备列表里选择钢琴。找不到时，请确认钢琴未被其他应用占用。</p>
        <p v-else-if="s.phase === 'tables' || s.phase === 'snapshots'">同步完成前请保持钢琴开机并靠近电脑。</p>
        <div v-if="!['choosing', 'closing'].includes(s.phase)" class="modal-actions">
          <button class="chip-button" @click="cancelConnection">取消连接</button>
        </div>
      </template>
      <template v-else-if="s.connected">
        <div class="connection-info">{{ s.deviceName || "钢琴" }} · 已连接</div>
        <div class="modal-actions">
          <button class="primary" @click="studio.disconnect()">断开连接</button>
        </div>
      </template>
      <template v-else>
        <button
          v-if="s.previousBluetoothName"
          class="method"
          :disabled="working"
          @click="run(() => studio.device.reconnectBluetooth())"
        >
          <Bluetooth /><span><b>重连蓝牙 MIDI</b><small>{{ s.previousBluetoothName }}</small></span><span>→</span>
        </button>
        <button class="method" :disabled="working" @click="connectBluetooth">
          <Bluetooth /><span><b>{{ s.previousBluetoothName ? '选择其他蓝牙钢琴' : '连接蓝牙 MIDI' }}</b><small>在浏览器中选择附近的钢琴</small></span><span>→</span>
        </button>
        <button class="method" :disabled="working" @click="midi">
          <Usb /><span
            ><b>USB MIDI</b
            ><small>{{
              ports ? "刷新 MIDI 端口" : "查找已连接的 MIDI 端口"
            }}</small></span
          ><span>→</span>
        </button>
        <div v-if="ports" class="port-controls">
          <label
            >输入端口<select v-model="input">
              <option v-for="p in ports.inputs" :value="p.id">
                {{ p.name }}
              </option>
            </select></label
          ><label
            >输出端口<select v-model="output">
              <option v-for="p in ports.outputs" :value="p.id">
                {{ p.name }}
              </option>
            </select></label
          ><button
            class="primary"
            :disabled="working || !input || !output"
            @click="
              run(() =>
                studio.device.connectMidi({ inputId: input, outputId: output }),
              )
            "
          >
            连接所选端口
          </button>
        </div>
        <details class="advanced">
          <summary>蓝牙连接选项</summary>
          <label
            >设备名称前缀<input v-model="prefix" placeholder="可选" /></label
          ><label
            >自定义服务 UUID<input v-model="service" placeholder="可选"
          /></label>
        </details>
        <p v-if="connectionError && !working" class="error" role="alert">{{ connectionError }}</p>
        <p class="local-note">
          <Headphones :size="16" />本地模式可试听歌曲与基础节拍。
        </p></template
      ></template
    >
    <form v-else @submit.prevent="accept">
      <h2>
        {{
          s.dialog === "save"
            ? "保存音色配置"
            : s.dialog === "rename"
              ? "重命名收藏"
              : "删除收藏"
        }}
      </h2>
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
          :disabled="s.dialog !== 'delete' && !name.trim()"
        >
          {{ s.dialog === "delete" ? "删除" : "保存" }}
        </button>
      </div>
    </form>
  </dialog>
</template>
