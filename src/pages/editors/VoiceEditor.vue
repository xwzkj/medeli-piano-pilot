<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { Piano } from 'lucide-vue-next'
import EditorSheet from './EditorSheet.vue'
import ParameterSlider from './ParameterSlider.vue'
import { configValue, noteName, noteNames, optionList, signed } from './voiceOptions.js'
import options from '../../../docs/catalog/editor-options.json'

const props = defineProps({ studio: { type: Object, required: true }, part: { type: Number, required: true }, voice: Object })
const emit = defineEmits(['close'])
const s = computed(() => props.studio.state)
const cfg = computed(() => props.studio.cfg?.VOICE_CFG || {})
const tab = ref('tune')
const secondary = computed(() => props.part === 2)
const channel = computed(() => s.value.split ? 'split' : 'layer')
const modelAllowed = computed(() => !s.value.twinova && cfg.value.V_PIANO_PARAM?.some(id => Number(id) === Number(props.voice?.id)))
const tabs = computed(() => [ ['tune','触键与调音'], ['model','钢琴建模'], secondary.value ? ['part','声部设置'] : ['fx','空间效果'] ])
const knobs = [
  ['stringResonance','琴弦共鸣','V_STR_RESO'], ['damperResonance','制音器共鸣','V_DAMP_RESO'],
  ['damperNoise','踏板噪音','V_DAMP_NOISE'], ['hammerNoise','琴槌噪音','V_HAMR_NOISE'],
]
const effects = [ ['reverb','混响','V_REV'], ['chorus','合唱','V_CHR'] ]
const roots = computed(() => noteNames.slice(0, Math.min(12, Number(cfg.value.V_SCALE_ROOT) || 0)))
const transpose = computed(() => {
  const range = configValue(props.studio.cfg, 'G_XPOSE')
  if (Array.isArray(range)) return range.map(Number)
  return s.value.connected && Number.isFinite(s.value.transpose) ? Array.from({ length:25 }, (_, i) => i - 12) : []
})
const temperamentNames = ['十二平均律','纯律大调','纯律小调','五度相生律','中全音律','不可用']
function choices(key, labels) { return optionList(cfg.value[key], code => labels[code]) }
function effectTypes(prefix) {
  return optionList(cfg.value[`${prefix}_TYPE`], (code, index) => cfg.value[`${prefix}_TYPE_NAME_CH`]?.[index] || cfg.value[`${prefix}_TYPE_NAME`]?.[index] || `类型 ${code}`)
}
function change(key, value) { props.studio.change(key, value) }
function number(key, fallback) { return Number(s.value[key] ?? fallback) }
const level = value => value === 0 ? '关闭' : `${value} 级`
function cancelLearn() { if (s.value.splitLearn) change('splitLearn',false) }
watch(tab, cancelLearn)
watch(() => s.value.split, split => { if (!split) cancelLearn() })
onBeforeUnmount(cancelLearn)
</script>

<template>
  <EditorSheet :title="`音色 ${part} 编辑器`" :subtitle="voice?.name_zh || voice?.name_en" @close="emit('close')">
    <div class="edit-tabbar" aria-label="编辑器分类">
      <button v-for="[key,title] in tabs" :key="key" type="button" :aria-pressed="tab === key" @click="tab = key">{{ title }}</button>
    </div>
    <div v-if="tab === 'tune'" class="edit-stack">
      <ParameterSlider v-if="cfg.V_TUNING_MAX > cfg.V_TUNING_MIN" label="主调音 · A4" :value="number('tuning',cfg.V_TUNING_DFT)" :min="Number(cfg.V_TUNING_MIN)" :max="Number(cfg.V_TUNING_MAX)" :step="0.1" :format="v => `${v.toFixed(1)} Hz`" editable suffix="Hz" :reset="Number(cfg.V_TUNING_DFT ?? 440)" @change="change('tuning',$event)" />
      <label v-if="cfg.V_TOUCH_CURVE?.length" class="select-row">触键力度曲线
        <select :value="number('touchCurve',cfg.V_TOUCH_CURVE_DFT)" @change="change('touchCurve',Number($event.target.value))">
          <option v-for="o in choices('V_TOUCH_CURVE',options.touch_curve.zh)" :key="o.code" :value="o.code">{{ o.title }}</option>
        </select>
      </label>
      <ParameterSlider v-if="cfg.V_TOUCH_CURVE?.length && number('touchCurve',cfg.V_TOUCH_CURVE_DFT) === 0" label="固定力度" :value="number('touchValue',100)" :min="1" :max="127" @change="change('touchValue',$event)" />
      <label v-if="cfg.V_SCALE_TYPE?.length" class="select-row">律制
        <select :value="number('scaleType',cfg.V_SCALE_TYPE_DFT)" @change="change('scaleType',Number($event.target.value))">
          <option v-for="o in choices('V_SCALE_TYPE',temperamentNames)" :key="o.code" :value="o.code">{{ o.title }}</option>
        </select>
      </label>
      <fieldset v-if="roots.length && cfg.V_SCALE_TYPE?.length"><legend>律制根音</legend><div class="pitches">
        <button v-for="(pitch,code) in roots" :key="pitch" type="button" :aria-pressed="number('scaleRoot',cfg.V_SCALE_ROOT_DFT) === code" @click="change('scaleRoot',code)">{{ pitch }}</button>
      </div></fieldset>
      <label v-if="transpose.length" class="select-row">移调
        <select :value="number('transpose',0)" @change="change('transpose',Number($event.target.value))">
          <option v-for="n in transpose" :key="n" :value="n">{{ signed(n) }} 半音</option>
        </select>
      </label>
    </div>
    <div v-else-if="tab === 'model'" class="edit-stack">
      <template v-if="modelAllowed">
        <template v-for="[key,title,cap] in knobs" :key="key">
          <ParameterSlider v-if="Number(cfg[cap]) > 0" :label="title" :max="Number(cfg[cap])" :value="number(key,cfg[cap + '_DFT'])" :format="level" @change="change(key,$event)" />
        </template>
        <label v-if="cfg.V_LID_EFFECT?.length" class="select-row">盖板开度
          <select :value="number('lid',cfg.V_LID_EFFECT_DFT)" @change="change('lid',Number($event.target.value))">
            <option v-for="o in choices('V_LID_EFFECT',options.lid.zh)" :value="o.code" :key="o.code">{{ o.title }}</option>
          </select>
        </label>
      </template>
      <p v-else class="hint"><Piano :size="20" />{{ s.twinova ? '双钢琴模式下无法调整钢琴建模。' : '当前音色不支持钢琴建模。' }}</p>
    </div>
    <div v-else-if="tab === 'fx'" class="edit-stack">
      <template v-for="[key,title,prefix] in effects" :key="key">
        <label v-if="effectTypes(prefix).length" class="select-row">{{ title }}类型
          <select :value="number(key + 'Type',cfg[prefix + '_TYPE_DFT'])" @change="change(key + 'Type',Number($event.target.value))">
            <option v-for="o in effectTypes(prefix)" :value="o.code" :key="o.code">{{ o.title }}</option>
          </select>
        </label>
        <ParameterSlider v-if="Number(cfg[prefix + '_LEV']) > 0" :label="title + '深度'" :value="number(key + 'Depth',cfg[prefix + '_LEV_DFT'])" :max="Number(cfg[prefix + '_LEV'])" :format="level" @change="change(key + 'Depth',$event)" />
      </template>
    </div>
    <div v-else class="edit-stack">
      <ParameterSlider v-if="Number(cfg.V2_VOLUME_MAX) > 0" :label="s.split ? '左手音量' : '叠加音量'" :value="number(channel + 'Volume',cfg.V2_VOLUME_DFT)" :max="Number(cfg.V2_VOLUME_MAX)" @change="change(channel + 'Volume',$event)" />
      <ParameterSlider v-if="Number(cfg.V2_OCTAVE) > 0" label="八度偏移" :value="number(channel + 'Octave',cfg.V2_OCTAVE)" :max="2 * Number(cfg.V2_OCTAVE)" :format="v => signed(v - Number(cfg.V2_OCTAVE)) + ' 八度'" @change="change(channel + 'Octave',$event)" />
      <template v-if="s.split">
        <ParameterSlider v-if="!s.connected" label="键盘分离点" :value="number('splitPoint',54)" :min="21" :max="108" :format="noteName" @change="change('splitPoint',$event)" />
        <div v-else class="learn"><span>键盘分离点 <b>{{ noteName(number('splitPoint',54)) }}</b></span>
          <button type="button" :disabled="s.recording" @click="change('splitLearn',!s.splitLearn)">{{ s.splitLearn ? '取消选取' : '在琴键上设置' }}</button>
          <small v-if="s.splitLearn" role="status">请在钢琴上按下作为分离点的琴键。</small>
        </div>
      </template>
    </div>
  </EditorSheet>
</template>
<style scoped>
.edit-tabbar { display:flex; gap:4px; margin:4px 0 18px; padding:4px; background:var(--palette-surface-container-high, #e7ece3); border-radius:15px; }
.edit-tabbar button,.pitches button,.learn button { border:0; color:var(--palette-on-surface-variant, #4b6052); background:transparent; font:inherit; cursor:pointer; }
.edit-tabbar button { flex:1; min-height:39px; font-size:13px; font-weight:600; border-radius:12px; }
.edit-tabbar button[aria-pressed=true] { background:var(--palette-surface-container-lowest, #fffefa); color:var(--palette-green, #244f3b); box-shadow:0 1px 4px #1b392017; }
.edit-stack { display:grid; gap:16px; }
.select-row,.learn,fieldset { margin:0; padding:14px 16px; border:1px solid var(--palette-line, #dbe1d5); border-radius:14px; }
.select-row,.learn { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; color:var(--palette-ink, #38493d); font-size:14px; font-weight:600; }
select,.learn button { max-width:100%; min-height:36px; padding:5px 10px; border:1px solid var(--palette-line, #c8d4c6); border-radius:9px; color:var(--palette-green, #244d36); background:var(--palette-surface-container-lowest, #f4f7ef); font-family:inherit; font-size:14px; }
fieldset { min-width:0; } legend { color:var(--palette-on-surface-variant, #506756); padding:0 4px; font-size:13px; } .pitches { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:5px; }
.pitches button { min-height:35px; background:var(--palette-surface-container-low, #eef2e9); border-radius:8px; font-size:13px; }.pitches button[aria-pressed=true] { background:var(--palette-green, #395d45); color:var(--on-dark); }
.learn b { padding-left:8px; }.learn small { flex-basis:100%; color:var(--palette-on-surface-variant, #546958); }.hint { display:flex; align-items:center; gap:10px; font-size:14px; color:var(--palette-on-surface-variant, #576b5a); }
</style>
