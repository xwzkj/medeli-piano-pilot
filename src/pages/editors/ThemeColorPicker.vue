<script setup>
import { computed, onMounted, ref } from 'vue'
import { Check, X } from 'lucide-vue-next'
import 'vanilla-colorful/hex-color-picker.js'

const props = defineProps({ color: { type: String, required: true } })
const emit = defineEmits(['apply', 'close'])
const dialog = ref(null)
const draft = ref(props.color)
const hex = ref(props.color.toUpperCase())
const presets = [
  ['森绿', '#315e48'], ['青绿', '#14786c'], ['海蓝', '#1966b5'], ['靛蓝', '#515ab7'], ['淡紫', '#7954ad'],
  ['梅红', '#a84b78'], ['砖红', '#b3454a'], ['暖橙', '#b66029'], ['琥珀', '#9b741c'], ['灰蓝', '#586775'],
]

const parsedHex = computed(() => {
  const value = hex.value.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(value)) return `#${value}`
  if (/^[0-9a-f]{3}$/.test(value)) return `#${[...value].map(char => char.repeat(2)).join('')}`
  return null
})

onMounted(() => dialog.value.showModal())

function select(color) {
  draft.value = color.toLowerCase()
  hex.value = color.toUpperCase()
}

function typeHex(event) {
  hex.value = event.target.value
  if (parsedHex.value) draft.value = parsedHex.value
}

function close() {
  dialog.value.close()
  emit('close')
}

function apply() {
  if (!parsedHex.value) return
  emit('apply', parsedHex.value)
  close()
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="dialog-surface modal theme-picker" aria-labelledby="theme-picker-title" @cancel.prevent="close">
      <header class="dialog-header">
        <h2 id="theme-picker-title" tabindex="-1" autofocus>选择主题色</h2>
        <button type="button" class="dialog-close" aria-label="关闭选色" @click="close"><X :size="20" aria-hidden="true" /></button>
      </header>

      <form @submit.prevent="apply">
        <hex-color-picker class="color-area" :color.prop="draft" aria-label="色相、饱和度和明度" @color-changed="select($event.detail.value)" />

        <label class="hex-field">
          <span class="hex-swatch" :style="{ backgroundColor: draft }" aria-hidden="true"></span>
          <span>十六进制</span>
          <input id="theme-hex" :value="hex" :aria-invalid="!parsedHex" :aria-describedby="parsedHex ? undefined : 'theme-hex-error'" maxlength="7" spellcheck="false" autocomplete="off" @input="typeHex" />
        </label>
        <p v-if="!parsedHex" id="theme-hex-error" class="hex-error">请输入 3 位或 6 位十六进制色码</p>

        <div class="theme-swatches" role="group" aria-label="预设颜色">
          <button
            v-for="[name, color] in presets"
            :key="color"
            type="button"
            :style="{ '--swatch': color }"
            :aria-label="name"
            :aria-pressed="draft === color"
            :title="name"
            @click="select(color)"
          ><span><Check v-if="draft === color" :size="15" aria-hidden="true" /></span></button>
        </div>

        <div class="modal-actions">
          <button type="button" class="chip-button" @click="close">取消</button>
          <button type="submit" class="primary" :disabled="!parsedHex">应用</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.theme-picker { width:min(408px, calc(100% - 24px)); }
.color-area {
  width:100%;
  height:clamp(140px, 33dvh, 207px);
  gap:8px;
  margin-bottom:14px;
}
.color-area::part(saturation) { border:0; border-radius:14px; }
.color-area::part(hue) { flex-basis:24px; border-radius:100px; }
.color-area::part(saturation-pointer), .color-area::part(hue-pointer) { width:20px; height:20px; }
.theme-picker .hex-field {
  display:grid;
  grid-template-columns:26px auto minmax(76px, 1fr);
  align-items:center;
  gap:10px;
  min-height:46px;
  margin:0;
  padding:0 12px;
  border-radius:12px;
  background:var(--surface-container-lowest);
}
.hex-field .hex-swatch { width:24px; height:24px; border:1px solid var(--line); border-radius:8px; }
.theme-picker .hex-field input { padding:0 2px; border-radius:4px; font-family:monospace; font-size:16px; text-align:right; }
.theme-picker .hex-field input:focus-visible { outline-offset:0; }
.theme-picker .hex-error { margin:6px 4px 0; color:#9f4031; }
.theme-swatches { display:grid; grid-template-columns:repeat(5, 1fr); gap:4px 6px; margin-top:10px; }
.theme-swatches button {
  display:grid;
  justify-items:center;
  align-items:center;
  min-height:44px;
  padding:0;
  border-radius:10px;
  background:transparent;
}
.theme-swatches button:hover { background:var(--surface-container-high); }
.theme-swatches span {
  display:grid;
  place-items:center;
  width:28px;
  height:28px;
  border-radius:50%;
  background:var(--swatch);
  color:#fff;
}
.theme-swatches [aria-pressed=true] span { outline:2px solid var(--swatch); outline-offset:3px; }
.theme-swatches svg { filter:drop-shadow(0 0 2px rgb(0 0 0 / 65%)); }
.theme-picker .modal-actions { margin-top:12px; }
</style>
