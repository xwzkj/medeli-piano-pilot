<script setup>
import { computed, inject, ref } from 'vue'
import { ArrowDownToLine, Check, ExternalLink, RefreshCw } from 'lucide-vue-next'
import { updateKey } from '../../update-state.js'
import { RELEASES_URL } from '../../updates.js'

const { state, check, version } = inject(updateKey)
const launchError = ref('')
const newer = computed(() => Boolean(state.release?.newer))
const errorText = computed(() => {
  if (!state.error) return ''
  const errors = {
    'no-release': '尚未发布正式版本，可前往 GitHub 查看。',
    'rate-limit': 'GitHub 请求次数已达上限，请稍后重试。',
    network: '检查失败，请检查网络后重试。',
  }
  return errors[state.error] || String(state.error)
})
const statusText = computed(() => {
  if (state.pending) return '正在检查最新版本…'
  if (errorText.value) return errorText.value
  if (newer.value) return `新版本 ${state.release.version} 已发布`
  if (state.checked) return '当前已是最新版本'
  return '从 GitHub 获取最新正式版本'
})
const releaseUrl = computed(() => state.release?.url || RELEASES_URL)
function open(event) {
  const bridge = globalThis.PianoPilotAndroid
  launchError.value = ''
  if (bridge?.openReleasePage) {
    event.preventDefault()
    if (!bridge.openReleasePage(releaseUrl.value)) launchError.value = '无法打开浏览器，请稍后重试。'
  }
}
</script>

<template>
  <section class="updates" aria-label="版本与更新">
    <div class="version-card" :class="{ 'has-update': newer }" :aria-busy="state.pending">
      <div class="version-heading">
        <div class="version-label"><span>当前版本</span><strong>v{{ version }}</strong></div>
        <button type="button" class="check-button" :disabled="state.pending" @click="check">
          <RefreshCw :size="14" :class="{ spinning: state.pending }" aria-hidden="true" />
          {{ state.pending ? '检查中' : '检查更新' }}
        </button>
      </div>
      <p class="version-status" :class="{ 'has-error': errorText && !state.pending }" role="status" aria-live="polite">
        <Check v-if="state.checked && !state.pending && !state.error && !newer" :size="14" aria-hidden="true" />
        <span>{{ statusText }}</span>
      </p>
      <a v-if="newer" class="download-button" :href="releaseUrl" target="_blank" rel="noopener noreferrer" @click="open">
        <ArrowDownToLine :size="16" aria-hidden="true" /><span>下载 {{ state.release.version }}</span><ExternalLink :size="13" aria-hidden="true" />
      </a>
      <a v-else class="release-link" :href="releaseUrl" target="_blank" rel="noopener noreferrer" @click="open">GitHub Releases<ExternalLink :size="12" aria-hidden="true" /></a>
      <p v-if="launchError" class="launch-error" role="alert">{{ launchError }}</p>
    </div>
    <article v-if="state.release" class="release-notes" aria-label="Release 更新说明">
      <div class="notes-heading"><h4>更新日志</h4><span>{{ state.release.version }}</span></div>
      <h5 v-if="state.release.title && state.release.title !== state.release.version">{{ state.release.title }}</h5>
      <div class="notes-body">{{ state.release.notes }}</div>
    </article>
  </section>
</template>

<style scoped>
.updates { display:grid; gap:18px; color:var(--ink); font-size:13px; }
.version-card { position:relative; padding:17px 18px; border:1px solid var(--line); border-radius:18px; background:var(--surface-container-low); }
.version-card.has-update { background:var(--primary-container); border-color:transparent; }
.version-heading { display:flex; justify-content:space-between; align-items:center; gap:12px; }
.version-label { display:grid; gap:3px; }
.version-label>span { color:var(--on-surface-variant); font-size:11px; }
.version-label strong { font-size:23px; line-height:1.2; font-weight:650; letter-spacing:-.035em; font-variant-numeric:tabular-nums; }
.check-button { display:inline-flex; align-items:center; justify-content:center; gap:6px; flex:none; min-height:34px; padding:6px 11px; border:1px solid var(--line); border-radius:100px; background:var(--surface-container-lowest); color:var(--ink); font:inherit; font-size:12px; cursor:pointer; }
.check-button:hover:enabled { background:var(--surface-container-high); }
.check-button:disabled { opacity:.6; cursor:wait; }
.version-status { display:flex; align-items:center; gap:5px; margin:10px 0 0; color:var(--on-surface-variant); font-size:12px; line-height:1.6; }
.version-status>svg { flex:none; color:var(--green); }
.version-status.has-error { color:var(--ink); }
.download-button { display:flex; justify-content:center; align-items:center; gap:8px; min-height:40px; margin-top:14px; padding:9px 16px; border-radius:100px; background:var(--green); color:var(--on-dark); text-decoration:none; font-weight:600; }
.download-button>span { flex:1; text-align:center; }
.release-link { display:inline-flex; align-items:center; gap:5px; margin-top:10px; color:var(--green); font-size:11px; text-underline-offset:3px; }
.launch-error { margin:8px 0 0; color:var(--on-surface-variant); font-size:12px; }
.check-button:focus-visible,.download-button:focus-visible,.release-link:focus-visible { outline:2px solid var(--green); outline-offset:3px; }
.release-notes { padding:0 2px; }
.notes-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.notes-heading h4 { margin:0; font-size:13px; font-weight:650; }
.notes-heading>span { color:var(--muted); font-size:11px; font-variant-numeric:tabular-nums; }
.release-notes h5 { margin:12px 0 0; font-size:14px; font-weight:600; overflow-wrap:anywhere; }
.notes-body { margin-top:10px; padding-left:12px; border-left:2px solid var(--line); color:var(--on-surface-variant); white-space:pre-wrap; overflow-wrap:anywhere; font-size:13px; line-height:1.85; }
.spinning { animation:spin 1s linear infinite; }
@keyframes spin { to { transform:rotate(360deg); } }
@media(max-width:360px) { .version-card { padding:15px; }.check-button { padding-inline:9px; } }
@media(prefers-reduced-motion:reduce) { .spinning { animation:none; } }
</style>
