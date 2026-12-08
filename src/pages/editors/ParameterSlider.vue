<script setup>
import { computed, ref, watch } from 'vue'
import { Minus, Plus, RotateCcw } from 'lucide-vue-next'

const props = defineProps({
  label: { type: String, required: true }, value: Number, min: { type: Number, default: 0 },
  max: { type: Number, required: true }, step: { type: Number, default: 1 }, format: Function,
  editable: Boolean, suffix: String, reset: Number,
})
const emit = defineEmits(['change'])
const draft = ref(null)
const typed = ref(null)
const current = computed(() => draft.value ?? props.value ?? props.min)
const display = computed(() => props.format ? props.format(current.value) : current.value)
const digits = computed(() => {
  const step = String(props.step)
  const dot = step.indexOf('.')
  return dot < 0 ? 0 : step.length - dot - 1
})
const plain = computed(() => Number(current.value).toFixed(digits.value))
const resetText = computed(() => props.reset == null ? '' : (props.format ? props.format(props.reset) : props.reset))
watch(() => props.value, () => { draft.value = null; typed.value = null })
watch(() => props.reset, () => { typed.value = null })
function clamp(number) { return Math.min(props.max, Math.max(props.min, number)) }
function commit(number) {
  draft.value = null
  const next = Number(clamp(number).toFixed(2))
  if (Number.isFinite(next) && next !== props.value) emit('change', next)
}
function onInput(event) {
  const raw = event.target.value
  typed.value = raw
  if (raw === '') return
  const next = Number(raw)
  if (Number.isFinite(next)) draft.value = clamp(next)
}
function commitTyped() {
  if (typed.value === null) return
  const raw = typed.value
  typed.value = null
  const next = Number(raw)
  if (raw === '' || !Number.isFinite(next)) { draft.value = null; return }
  commit(next)
}
function resetValue() {
  typed.value = null
  draft.value = null
  commit(props.reset)
}
</script>
<template>
  <div class="parameter">
    <div class="param-frame">
      <span class="param-label">{{ label }}</span>
      <div class="track">
        <button type="button" class="step" :aria-label="`降低${label}`" :disabled="current <= min" @click="commit(current - step)"><Minus :size="15" /></button>
        <input type="range" :value="current" :aria-label="label" :aria-valuetext="String(display)" :min="min" :max="max" :step="step" @input="draft = $event.target.valueAsNumber" @change="commit($event.target.valueAsNumber)" @pointercancel="draft = null" />
        <button type="button" class="step" :aria-label="`提高${label}`" :disabled="current >= max" @click="commit(current + step)"><Plus :size="15" /></button>
        <div class="param-value">
          <label v-if="editable" class="value-field">
            <input type="number" :value="typed ?? plain" :min="min" :max="max" :step="step" :aria-label="`${label}数值`"
              @input="onInput" @change="commitTyped" @keydown.enter.prevent="commitTyped" @blur="commitTyped" />
            <span v-if="suffix">{{ suffix }}</span>
          </label>
          <output v-else>{{ display }}</output>
          <button v-if="editable && reset != null" type="button" class="reset" :title="`重置为 ${resetText}`"
            :aria-label="`重置${label}为${resetText}`" @click="resetValue"><RotateCcw :size="14" /></button>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.parameter { min-width:0; }
.param-frame { position:relative; padding:15px 16px 14px; border:1px solid var(--palette-line, #dbe1d5); border-radius:14px; }
.param-label { position:absolute; top:0; left:16px; transform:translateY(-50%); padding:0 5px; background:var(--surface-container-low, #eef2ea); color:var(--palette-on-surface-variant, #506756); font-size:13px; font-weight:600; line-height:1.3; white-space:nowrap; }
.param-value { flex:none; display:flex; align-items:center; gap:6px; margin-left:2px; color:var(--palette-green, #396044); font-size:13px; font-weight:600; line-height:1.3; font-variant-numeric:tabular-nums; }
.param-value output { min-width:3.4em; text-align:right; }
.value-field { display:flex; align-items:center; gap:4px; min-height:30px; padding:0 8px; border:1px solid var(--palette-line, #c8d4c6); border-radius:9px; background:var(--palette-surface-container-lowest, #f4f7ef); color:var(--palette-green, #244d36); }
.value-field input { width:4.6em; padding:0; border:0; background:transparent; color:inherit; font:inherit; font-size:13px; font-variant-numeric:tabular-nums; text-align:right; -moz-appearance:textfield; }
.value-field input::-webkit-outer-spin-button,.value-field input::-webkit-inner-spin-button { appearance:none; margin:0; }
.value-field input:focus-visible { outline:2px solid var(--palette-green, #426e52); outline-offset:2px; border-radius:4px; }
.value-field span { font-size:12px; font-weight:500; color:var(--palette-on-surface-variant, #4b6052); }
.reset { display:grid; place-items:center; width:30px; height:30px; padding:0; border:1px solid var(--palette-line, #c8d4c6); border-radius:50%; background:var(--palette-surface-container-lowest, #f4f7ef); color:var(--palette-green, #244d36); cursor:pointer; }
.reset:hover { background:var(--palette-surface-container-high, #e2e8de); }
.track { display:flex; align-items:center; gap:10px; }
.track input[type=range] { flex:1; width:0; min-width:32px; height:24px; margin:0; accent-color:var(--palette-green, #426e52); cursor:pointer; }
.step { display:grid; place-items:center; flex:none; width:34px; height:34px; padding:0; background:var(--palette-surface-container-lowest, #f9faf5); border:1px solid var(--palette-line, #cdd6ca); color:var(--palette-on-surface-variant, #304837); border-radius:50%; cursor:pointer; }
.step:disabled { opacity:.45; cursor:default; }
</style>
