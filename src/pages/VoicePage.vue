<script setup>
import { computed, ref, watch } from 'vue'
import { BookmarkPlus, Check, Layers, Piano, Search, SlidersHorizontal, Split, X } from 'lucide-vue-next'
import VoiceEditor from './editors/VoiceEditor.vue'
import { normalizeArtworkName, voiceArtworkStem } from './editors/voiceArtwork.js'
import catalog from '../data/catalog.json'

const props = defineProps({ studio: { type: Object, required: true } })
const state = computed(() => props.studio.state)
const caps = computed(() => props.studio.cfg?.VOICE_CFG || {})
const voices = computed(() => props.studio.catalog?.voices || [])
const mode = computed(() => state.value.split ? 'split' : state.value.layer ? 'layer' : 'off')
const modes = computed(() => [
  { key: 'off', title: '单音色', icon: Piano },
  ...(Number(caps.value.V_LAYER) > 0 ? [{ key:'layer', title:'叠加', icon: Layers }] : []),
  ...(Number(caps.value.V_SPLIT) > 0 ? [{ key:'split', title:'分离', icon: Split }] : []),
])
const part = ref(1)
const editorOpen = ref(false)
const group = ref('')
const query = ref('')
const primaryKey = 'voiceR1'
const secondaryKey = computed(() => state.value.split ? 'voiceL' : 'voiceR2')
const selectedKey = computed(() => part.value === 1 ? primaryKey : secondaryKey.value)
function findVoice(key) { return voices.value.find(item => Number(item.id) === Number(state.value[key])) }
const selected = computed(() => findVoice(selectedKey.value))
const groups = computed(() => [...new Map(voices.value.map(item => [item.group, item.group_zh || item.group_en || item.group])).entries()])
const visible = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return voices.value.filter(item => (!term ? item.group === group.value : [item.name_zh, item.name_en, item.id].some(value => String(value ?? '').toLocaleLowerCase().includes(term))))
})
// A panel report may select a voice in another group or replace the device catalog.
watch([selected, voices], ([item]) => { group.value = item?.group ?? groups.value[0]?.[0] ?? '' }, { immediate:true })
watch(mode, next => { if (next === 'off') part.value = 1 })
watch(() => state.value.twinova, on => { if (on) { part.value = 1; editorOpen.value = false } })
const artwork = import.meta.glob('./editors/artwork/*.webp', { eager:true, query:'?url', import:'default' })
const artworkStems = new Map(Object.keys(artwork).map(path => {
  const stem = path.split('/').at(-1).replace(/\.webp$/, '')
  return [normalizeArtworkName(stem), stem]
}))
for (const voice of catalog.voices) {
  const stem = artworkStems.get(normalizeArtworkName(voice.name_en))
  if (stem && voice.name_zh) artworkStems.set(normalizeArtworkName(voice.name_zh), stem)
}
const pictures = computed(() => new Map(voices.value.map(voice => {
  const stem = voiceArtworkStem(voice, artworkStems)
  return [voice.id, artwork[`./editors/artwork/${stem}.webp`]]
})))
const art = voice => pictures.value.get(voice?.id)
const picture = computed(() => art(selected.value))
function changeMode(next) {
  if (next === mode.value || state.value.twinova || (next === 'split' && state.value.recording)) return
  props.studio.change('mode',next)
  if (mode.value === next) part.value = next === 'off' ? 1 : 2
}
function selectVoice(item) {
  if (Number(item.id) !== Number(state.value[selectedKey.value])) props.studio.change(selectedKey.value,Number(item.id))
}
const labelFor = voice => voice?.name_zh || voice?.name_en || '未选择音色'
</script>

<template>
  <div class="voice-page">
    <section class="voicing" aria-label="当前演奏配置">
      <div class="voicing-top">
        <div class="mode-list" aria-label="演奏模式">
          <button v-for="item in modes" :key="item.key" type="button" :aria-pressed="mode === item.key" :disabled="state.twinova || (item.key === 'split' && state.recording)" @click="changeMode(item.key)"><component :is="item.icon" :size="15" />{{ item.title }}</button>
        </div>
        <button type="button" class="save" @click="studio.openSave()"><BookmarkPlus :size="16" />保存到收藏</button>
      </div>
      <div class="voice-stage">
        <div class="stage-image" :class="{ 'has-art':picture }"><img v-if="picture" :src="picture" alt="" /><Piano v-else :size="98" :stroke-width="1" /></div>
        <div class="stage-info">
          <div class="stage-kicker"><i></i>{{ part === 1 ? '主音色 · R1' : state.split ? '分离音色 · L' : '叠加音色 · R2' }}</div>
          <h2>{{ labelFor(selected) }}</h2><p>{{ selected?.name_en }}</p>
          <button type="button" class="edit-button" :disabled="!selected" @click="editorOpen = true"><SlidersHorizontal :size="15" />编辑音色</button>
        </div>
      </div>
      <div v-if="mode !== 'off'" class="part-list" aria-label="当前编辑声部">
        <button type="button" :aria-pressed="part === 1" @click="part=1"><Piano :size="18" /><span>音色 1<b>{{ labelFor(findVoice(primaryKey)) }}</b></span><Check v-if="part===1" :size="16" /></button>
        <button type="button" :aria-pressed="part === 2" :disabled="state.twinova" @click="part=2"><Layers :size="18" /><span>音色 2<b>{{ labelFor(findVoice(secondaryKey)) }}</b></span><Check v-if="part===2" :size="16" /></button>
      </div>
      <p v-if="state.twinova || state.recording" class="mode-notice">{{ state.twinova ? '钢琴已开启双钢琴模式，演奏模式由琴端控制。' : '钢琴正在录音，停止录音后可切换至分离模式。' }}</p>
    </section>
    <section class="voice-library" aria-label="音色库">
      <header class="library-head"><div><h3>音色库</h3><span>{{ voices.length }} 个音色</span></div>
        <label class="search"><Search :size="16" /><input v-model="query" type="search" placeholder="搜索音色" aria-label="搜索音色" /><button v-if="query" type="button" aria-label="清空搜索" @click="query='' "><X :size="14" /></button></label>
      </header>
      <div v-if="!query.trim()" class="group-list" aria-label="音色分类">
        <button v-for="[code,title] in groups" :key="code" type="button" :aria-pressed="group === code" @click="group = code">{{ title }}</button>
      </div>
      <div class="voice-list">
        <button v-for="item in visible" :key="item.id" type="button" class="voice-item" :aria-pressed="Number(state[selectedKey]) === Number(item.id)" @click="selectVoice(item)">
          <span class="thumb"><img v-if="art(item)" :src="art(item)" alt="" loading="lazy" /><Piano v-else :size="22" /></span>
          <span class="voice-name"><strong>{{ labelFor(item) }}</strong><small>{{ item.name_en }}</small></span>
          <span v-if="Number(state[selectedKey]) === Number(item.id)" class="check"><Check :size="13" /></span>
        </button>
      </div>
      <p v-if="!visible.length" class="empty">{{ query.trim() ? '没有匹配的音色。可尝试中文、英文或音色编号。' : '设备音色目录为空。' }}</p>
    </section>
    <VoiceEditor v-if="editorOpen && selected" :studio="studio" :voice="selected" :part="part" @close="editorOpen=false" />
  </div>
</template>
<style scoped>
.voice-page { color:#213a2d; display:grid; gap:20px; min-width:0; }
.voice-page *, .voice-page *::before,.voice-page *::after { box-sizing:border-box; }
.voice-page button,.voice-page input { font-family:inherit; } .voice-page button { cursor:pointer; }.voice-page button:disabled { cursor:default; opacity:.55; }
.voicing,.voice-library { background:#fffefa; border:1px solid #dce2d6; border-radius:22px; min-width:0; }
.voicing { overflow:hidden; } .voicing-top,.library-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
.voicing-top { padding:16px 20px; }.mode-list,.group-list,.save,.edit-button,.mode-list button { display:flex; align-items:center; }
.mode-list { background:#edf1e8; border-radius:100px; padding:3px; gap:2px; }.mode-list button,.group-list button { border:0; background:transparent; color:#53675a; font-size:13px; font-weight:600; }
.mode-list button { justify-content:center; min-height:34px; gap:6px; padding:5px 13px; border-radius:100px; }.mode-list button[aria-pressed=true] { background:#365942; color:#fff; }
.save { gap:7px; font-size:13px; font-weight:650; border:1px solid #ced7ca; background:#fffefa; color:#345941; border-radius:100px; min-height:36px; padding:5px 13px; }.save:hover { background:#edf2e9; }
.voice-stage { position:relative; overflow:hidden; isolation:isolate; background:#213e37; min-height:203px; color:#fff; display:flex; align-items:center; }
.stage-image { position:absolute; z-index:-1; inset:0 0 0 33%; display:flex; align-items:center; justify-content:center; color:#afc1af; background:#365545; }
.stage-image.has-art::after { content:''; position:absolute; inset:0; background:linear-gradient(90deg,#213e37,rgba(33,62,55,.35) 36%,transparent 70%); }
.stage-image img { position:absolute; inset:0; display:block; height:100%; width:100%; max-width:none; object-fit:cover; object-position:center 40%; filter:saturate(.66); }
.stage-info { padding:25px 30px; position:relative; z-index:1; max-width:72%; }.stage-kicker { display:flex; align-items:center; gap:8px; font-size:12px; color:#d2e4d1; font-weight:600; }.stage-kicker i { width:6px; height:6px; background:#b1d4ac; border-radius:50%; }
.stage-info h2 { margin:12px 0 3px; color:#fffdf4; font-size:clamp(25px,3vw,36px); line-height:1.25; letter-spacing:-.04em; text-wrap:balance; }.stage-info p { margin:0; color:#dce4d7; font-size:14px; letter-spacing:.025em; }
.edit-button { margin-top:18px; padding:8px 14px; font-size:13px; border:0; font-weight:600; gap:7px; color:#263e2e; background:#e2ecd8; border-radius:100px; }.edit-button:hover { background:white; }
.part-list { display:grid; grid-template-columns:1fr 1fr; gap:8px; padding:12px; }.part-list button { display:flex; align-items:center; gap:10px; text-align:left; border:1px solid #dce2d7; background:#fffefa; border-radius:12px; padding:10px 12px; min-width:0; color:#586a5b; }.part-list button[aria-pressed=true] { color:#31553c; background:#e9efdf; border-color:#b2c4a9; }.part-list span { flex:1; min-width:0; font-size:11px; }.part-list b { display:block; margin-top:2px; font-size:13px; }.mode-notice,.empty { color:#637061; font-size:13px; line-height:1.7; margin:14px 18px; }
.voice-library { padding:20px; }.library-head > div,.search { display:flex; align-items:center; gap:10px; }.library-head h3 { margin:0; font-size:19px; }.library-head span,.voice-name small { color:#6b776a; font-size:12px; }.search { background:#f0f2eb; color:#617464; border-radius:100px; padding:0 12px; min-height:36px; }.search input { border:0; background:transparent; width:112px; color:#2c4433; outline:0; font-size:13px; }.search:focus-within { outline:2px solid #567a5c; }.search input::-webkit-search-cancel-button { display:none; }.search button { border:0; background:none; padding:2px; color:inherit; display:grid; place-items:center; }
.group-list { gap:6px; flex-wrap:wrap; margin:16px 0; }.group-list button { border:1px solid #d6ded1; min-height:33px; border-radius:9px; padding:4px 12px; }.group-list button[aria-pressed=true] { background:#dfebd7; color:#2d503a; border-color:#c7d6c1; }
.voice-list { margin-top:14px; display:grid; grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr)); gap:8px; }.voice-item { text-align:left; color:#314738; display:flex; gap:11px; align-items:center; min-width:0; min-height:65px; border:1px solid #dfe4da; background:#fcfcf7; border-radius:13px; padding:8px 12px 8px 8px; }.voice-item:hover { background:#f0f4e9; }.voice-item[aria-pressed=true] { background:#eaf1e4; border-color:#8da889; }.thumb { flex:0 0 55px; height:43px; display:grid; place-items:center; background:#e1e8d9; border-radius:7px; overflow:hidden; }.thumb img { width:100%; height:100%; object-fit:cover; }.voice-name { display:grid; gap:3px; flex:1; min-width:0; }.voice-name strong { font-size:14px; }.voice-name small { font-size:11px; }.check { color:white; background:#496e50; border-radius:50%; display:grid; place-items:center; width:20px; height:20px; flex:none; }
@media(max-width:560px) { .voice-page { gap:13px; }.voicing-top { padding:12px; }.mode-list button { padding:4px 8px; }.mode-list button svg { display:none; }.save { font-size:12px; padding:5px 9px; }.voice-library { padding:15px; }.stage-info { padding:22px 18px; }.voice-stage { min-height:178px; }.stage-image { left:23%; }.stage-image.has-art::after { background:linear-gradient(90deg,#213e37,rgba(33,62,55,.62) 48%,rgba(33,62,55,.06)); }.search input { width:84px; }.group-list button { padding:4px 9px; }.voicing,.voice-library { border-radius:18px; } }
</style>
