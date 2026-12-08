<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'

defineProps({ title: { type: String, required: true }, subtitle: String })
const emit = defineEmits(['close'])
const dialog = ref(null)
const closing = ref(false)
let opener

onMounted(() => {
  opener = document.activeElement
  dialog.value.showModal()
})
onBeforeUnmount(() => {
  dialog.value?.close()
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})

async function requestClose() {
  const sheet = dialog.value
  if (!sheet?.open || closing.value) return
  closing.value = true
  await nextTick()
  // Keep the dialog in the top layer until its exit animation finishes.
  const exit = sheet.getAnimations?.().find(animation => animation.animationName?.startsWith('sheet-out'))
  if (exit) await exit.finished.catch(() => {})
  if (dialog.value !== sheet) return
  sheet.close()
  emit('close')
}

defineExpose({ requestClose })

function backdrop(event) {
  if (event.target !== dialog.value) return
  const { left, right, top, bottom } = dialog.value.getBoundingClientRect()
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) requestClose()
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="dialog-surface editor-sheet" :class="{ closing }" :aria-label="title" @cancel.prevent="requestClose" @click="backdrop">
      <div class="dialog-header sheet-head">
        <div><p v-if="subtitle">{{ subtitle }}</p><h2 tabindex="-1" autofocus>{{ title }}</h2></div>
        <button type="button" class="dialog-close" aria-label="关闭" @click="requestClose"><X :size="20" aria-hidden="true" /></button>
      </div>
      <div class="sheet-body"><slot /></div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.editor-sheet {
  --sheet-travel: 20px;
  width: min(660px, calc(100vw - 32px));
  height: min(78dvh, 680px);
  max-width: 100vw;
  max-height: 100%;
  margin: auto;
  padding: 0;
  overflow: hidden;
}
.editor-sheet[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  animation: sheet-in 280ms cubic-bezier(.16, 1, .3, 1) both;
}
.editor-sheet[open].closing {
  animation: sheet-out 210ms cubic-bezier(.4, 0, 1, 1) both;
}
.editor-sheet::backdrop {
  animation: backdrop-in 280ms ease-out both;
}
.editor-sheet.closing::backdrop { animation: backdrop-out 210ms ease-in both; }
.sheet-head { padding: 24px 24px 15px; }
.sheet-head p {
  margin: 0 0 4px;
  color: var(--on-surface-variant);
  font-size: 13px;
}
.sheet-body {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0 24px 24px;
}
@media (max-width: 720px) {
  .editor-sheet {
    --sheet-travel: 100%;
    width: 100%;
    height: min(82dvh, 680px);
    margin: auto 0 0;
    border-radius: var(--dialog-radius) var(--dialog-radius) 0 0;
  }
  .sheet-head { padding:20px 18px 14px; }
  .sheet-body { padding:0 18px max(20px,env(safe-area-inset-bottom)); }
}
@keyframes sheet-in { from { transform: translateY(var(--sheet-travel)); } to { transform: translateY(0); } }
@keyframes sheet-out { from { transform: translateY(0); } to { transform: translateY(var(--sheet-travel)); } }
@keyframes backdrop-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes backdrop-out { from { opacity: 1; } to { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .editor-sheet[open],
  .editor-sheet[open].closing,
  .editor-sheet::backdrop,
  .editor-sheet.closing::backdrop { animation: none; }
}
</style>
