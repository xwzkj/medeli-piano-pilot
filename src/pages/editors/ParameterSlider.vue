<script setup>
import { computed, ref, watch } from 'vue'
import { Minus, Plus } from 'lucide-vue-next'

const props = defineProps({
  label: { type: String, required: true }, value: Number, min: { type: Number, default: 0 },
  max: { type: Number, required: true }, step: { type: Number, default: 1 }, format: Function,
})
const emit = defineEmits(['change'])
const draft = ref(null)
const current = computed(() => draft.value ?? props.value ?? props.min)
const display = computed(() => props.format ? props.format(current.value) : current.value)
watch(() => props.value, () => { draft.value = null })
function commit(number) {
  draft.value = null
  const next = Number(Math.min(props.max, Math.max(props.min, number)).toFixed(2))
  if (Number.isFinite(next) && next !== props.value) emit('change', next)
}
</script>
<template>
  <div class="parameter">
    <div class="param-label"><span>{{ label }}</span><output>{{ display }}</output></div>
    <div class="track">
      <button type="button" :aria-label="`降低${label}`" :disabled="current <= min" @click="commit(current - step)"><Minus :size="15" /></button>
      <input type="range" :value="current" :aria-label="label" :aria-valuetext="String(display)" :min="min" :max="max" :step="step" @input="draft = $event.target.valueAsNumber" @change="commit($event.target.valueAsNumber)" @pointercancel="draft = null" />
      <button type="button" :aria-label="`提高${label}`" :disabled="current >= max" @click="commit(current + step)"><Plus :size="15" /></button>
    </div>
  </div>
</template>
<style scoped>
.parameter { padding:14px 16px; background:var(--palette-surface-container-low, #f0f2eb); border-radius:14px; }
.param-label,.track { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.param-label { font-size:14px; font-weight:600; color:var(--palette-on-surface-variant, #344a3c); }
output { font-variant-numeric:tabular-nums; color:var(--palette-green, #396044); }
.track { margin-top:8px; }
.track input { flex:1; width:0; min-width:32px; height:24px; accent-color:var(--palette-green, #426e52); cursor:pointer; }
.track button { display:grid; place-items:center; width:34px; height:34px; background:var(--palette-surface-container-lowest, #f9faf5); border:1px solid var(--palette-line, #cdd6ca); color:var(--palette-on-surface-variant, #304837); border-radius:50%; cursor:pointer; }
.track button:disabled { opacity:.45; cursor:default; }
</style>
