<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { X } from 'lucide-vue-next'

defineProps({ title: { type: String, required: true }, subtitle: String })
const emit = defineEmits(['close'])
const dialog = ref(null)
let opener
onMounted(() => {
  opener = document.activeElement
  dialog.value.showModal()
})
onBeforeUnmount(() => {
  dialog.value?.close()
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})
function backdrop(event) {
  if (event.target !== dialog.value) return
  const rect = dialog.value.getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) emit('close')
}
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialog" class="editor-sheet" :aria-label="title" @cancel.prevent="emit('close')" @click="backdrop">
      <div class="sheet-head">
        <div><p v-if="subtitle">{{ subtitle }}</p><h2>{{ title }}</h2></div>
        <button type="button" class="sheet-close" aria-label="关闭" @click="emit('close')"><X :size="20" /></button>
      </div>
      <div class="sheet-body"><slot /></div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.editor-sheet { box-sizing:border-box; width:min(660px, calc(100vw - 32px)); max-width:100vw; max-height:min(85dvh,860px); margin:auto; padding:0; overflow:auto; overscroll-behavior:contain; border:1px solid #d8ded3; border-radius:26px; color:#243b30; background:#fafaf5; box-shadow:0 24px 90px #152d2940; font:inherit; }
.editor-sheet::backdrop { background:#152a25a8; }
.sheet-head { display:flex; justify-content:space-between; align-items:center; gap:16px; padding:24px 24px 15px; }
.sheet-head h2 { margin:0; font-size:23px; line-height:1.35; letter-spacing:-.04em; }
.sheet-head p { color:#69776b; margin:0 0 4px; font-size:12px; font-weight:600; }
.sheet-close { flex:none; width:40px; height:40px; display:grid; place-items:center; border:0; border-radius:50%; background:#e9ede4; color:#385342; cursor:pointer; }
.sheet-close:hover { background:#dae3d6; }
.sheet-body { padding:0 24px 24px; }
@media(max-width:520px) { .editor-sheet { width:100%; max-height:88dvh; margin:auto 0 0; border-radius:24px 24px 0 0; } .sheet-head { padding:20px 18px 14px; } .sheet-body { padding:0 18px max(20px,env(safe-area-inset-bottom)); } }
</style>
