<script setup>
import { ref, watch } from 'vue'
const props = defineProps({ value: Number, min: Number, max: Number, label: String })
const emit = defineEmits(['apply'])
const draft = ref(String(props.value)), editing = ref(false)
watch(() => props.value, value => { if (!editing.value) draft.value = String(value) })
function finish(event) {
  if (!editing.value) return
  const field = event.target
  const number = field.valueAsNumber
  if (Number.isFinite(number)) {
    const bpm = Math.max(props.min, Math.min(props.max, Math.round(number)))
    draft.value = String(bpm)
    if (bpm !== props.value) emit('apply', bpm)
  } else draft.value = String(props.value)
  field.value = draft.value
  editing.value = false
}
function confirm(event) { finish(event); event.target.blur() }
function cancel(event) { editing.value = false; draft.value = String(props.value); event.target.value = draft.value; event.target.blur() }
</script>
<template><input class="bpm-input" type="number" inputmode="numeric" step="1" :min="min" :max="max" :aria-label="label" :title="`输入速度（${min}–${max} BPM）`" :value="draft" @input="editing=true;draft=$event.target.value" @focus="editing=true;$event.target.select()" @blur="finish" @keydown.enter.prevent="confirm" @keydown.esc.prevent="cancel" /></template>
<style scoped>
.bpm-input { color:inherit; background:transparent; font:inherit; font-variant-numeric:tabular-nums; width:3.05ch; padding:0; border:0; border-radius:3px; outline-offset:2px; appearance:textfield; cursor:text; }
.bpm-input::-webkit-inner-spin-button,.bpm-input::-webkit-outer-spin-button { -webkit-appearance:none; margin:0; }
.bpm-input:hover { background:#808d7920; }
.bpm-input:focus { outline:2px solid currentColor; }
@supports (field-sizing: content) {
  .bpm-input { width:auto; min-width:1ch; field-sizing:content; }
}
</style>
