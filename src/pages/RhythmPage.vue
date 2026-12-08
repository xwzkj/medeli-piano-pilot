<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import {
  Gauge,
  Minus,
  Plus,
  Fingerprint,
  Play,
  Square,
  Activity,
  Volume2,
} from "lucide-vue-next";
import BpmInput from '../BpmInput.vue';
import MetronomeInstrument from '../MetronomeInstrument.vue';
import Catalog from "../Catalog.vue";
const { studio } = defineProps({ studio: Object });
const s = studio.state;
const minTempo = computed(() => studio.cfg.RHYTHM_CFG.R_TEMPO_MIN);
const maxTempo = computed(() => studio.cfg.RHYTHM_CFG.R_TEMPO_MAX);
const applyTempo = value => studio.change('rhythmTempo', value);
const previewTempo = ref(undefined);
const displayedTempo = computed(() => previewTempo.value ?? s.rhythmTempo);
const dragHintVisible = ref(false);
let dragHintTimer;
function showDragHint() {
  dragHintVisible.value = true;
  clearTimeout(dragHintTimer);
  dragHintTimer = setTimeout(() => { dragHintVisible.value = false; }, 4000);
}
const tempoPresets = computed(() => [60, 80, 100, 120, 140].filter(
  tempo => tempo >= minTempo.value && tempo <= maxTempo.value,
));
let hold, suppressClick;

function canStep(direction) {
  return direction < 0 ? s.rhythmTempo > minTempo.value : s.rhythmTempo < maxTempo.value;
}
function stepTempo(amount) {
  if (canStep(amount)) applyTempo(Math.min(maxTempo.value, Math.max(minTempo.value, s.rhythmTempo + amount)));
}
function beginHold(event, direction) {
  if (!event.isPrimary || event.button !== 0 || hold) return;
  suppressClick = undefined;
  showDragHint();
  if (!canStep(direction)) return;
  const button = event.currentTarget;
  const current = { id: event.pointerId, button, repeats: 0, timer: undefined };
  button.setPointerCapture(current.id);
  hold = current;
  function repeat() {
    if (hold !== current || !canStep(direction)) return;
    current.repeats += 1;
    showDragHint();
    stepTempo(direction * 10);
    current.timer = setTimeout(repeat, current.repeats < 3 ? 1000 : 500);
  }
  current.timer = setTimeout(repeat, 1000);
}
function endHold(event) {
  if (!hold || (event?.pointerId != null && hold.id !== event.pointerId)) return;
  const { id, button, repeats, timer } = hold;
  clearTimeout(timer);
  hold = undefined;
  if (event?.type === 'pointerup') {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const outside = event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    if (repeats || outside) suppressClick = button;
  }
  if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
}
function clickStep(event, direction) {
  showDragHint();
  if (event.detail === 0 || suppressClick !== event.currentTarget) stepTempo(direction);
  suppressClick = undefined;
}
function tapTempo() {
  showDragHint();
  studio.tap();
}
onMounted(() => window.addEventListener('blur', endHold));
onBeforeUnmount(() => {
  endHold();
  clearTimeout(dragHintTimer);
  window.removeEventListener('blur', endHold);
});
const bpmName = computed(() =>
  s.rhythmTempo < 60
    ? "Largo"
    : s.rhythmTempo < 76
      ? "Adagio"
      : s.rhythmTempo < 108
        ? "Andante"
        : s.rhythmTempo < 120
          ? "Moderato"
          : s.rhythmTempo < 168
            ? "Allegro"
            : "Presto",
);
</script>
<template>
  <div class="rhythm-grid">
    <section class="tempo-card">
      <MetronomeInstrument :value="s.rhythmTempo" :min="minTempo" :max="maxTempo" :playing="s.rhythmPlaying" :show-guide="dragHintVisible" :read-beat="studio.metronomeFrame" @apply="applyTempo" @preview="previewTempo = $event" />
      <div class="tempo-main">
        <div class="hero-label"><Gauge :size="17" />速度控制</div>
        <div class="big-tempo">
          <strong><BpmInput :value="displayedTempo" :min="minTempo" :max="maxTempo" label="节拍器 BPM" @apply="applyTempo" /></strong><span>BPM</span>
        </div>
        <div class="tempo-buttons">
          <button
            class="hero-round"
            aria-label="降低速度"
            :aria-disabled="!canStep(-1)"
            @pointerdown="beginHold($event, -1)"
            @pointerup="endHold"
            @pointercancel="endHold"
            @lostpointercapture="endHold"
            @contextmenu.prevent
            @click="clickStep($event, -1)"
          >
            <Minus :size="17" /></button
          ><button
            class="hero-round"
            aria-label="提高速度"
            :aria-disabled="!canStep(1)"
            @pointerdown="beginHold($event, 1)"
            @pointerup="endHold"
            @pointercancel="endHold"
            @lostpointercapture="endHold"
            @contextmenu.prevent
            @click="clickStep($event, 1)"
          >
            <Plus :size="17" /></button
          ><button class="tap-btn" @click="tapTempo">
            <Fingerprint :size="16" />击拍测速
          </button>
        </div>
        <div v-if="tempoPresets.length" class="tempo-presets" role="group" aria-label="常用速度">
          <button
            v-for="tempo in tempoPresets"
            :key="tempo"
            type="button"
            :aria-label="`${tempo} BPM`"
            :aria-pressed="s.rhythmTempo === tempo"
            @click="applyTempo(tempo)"
          >{{ tempo }}</button>
        </div>
      </div>
      <div class="tempo-footer">
        <div>
          <i class="signal-bars"><b></b><b></b><b></b><b></b></i
          ><span>{{ studio.rhythm.value?.name_zh || "未选择节奏" }}</span>
        </div>
        <mdui-button
          class="play-btn"
          variant="filled"
          @click="studio.play('rhythm')"
          ><component
            :is="s.rhythmPlaying ? Square : Play"
            slot="icon"
            :size="15"
            fill="currentColor"
          />{{ s.rhythmPlaying ? "停止播放" : "开始播放" }}</mdui-button
        >
      </div>
    </section>
    <section class="panel monitor">
      <div class="monitor-top">
        <div class="section-heading">
          <span class="icon-tile"><Activity :size="20" /></span>
          <h2>节拍监视器</h2>
        </div>
        <span class="meter-badge">{{ studio.meter.value[1] ? studio.meter.value.join(' / ') : studio.meter.value[0] + ' 拍' }}</span>
      </div>
      <div
        class="beat-boxes"
        :style="{ '--cols': Math.min(5, studio.meter.value[0]) }"
      >
        <div
          v-for="n in Math.min(16, studio.meter.value[0])"
          :key="n"
          :class="{ lit: n === s.rhythmBeat + 1 }"
        >
          <i></i><span>{{ String(n).padStart(2, "0") }}</span>
        </div>
      </div>
      <div class="beat-caption">
        <span
          ><b :class="{ pulsing: s.rhythmPlaying }"></b
          >{{ s.rhythmPlaying ? "播放中" : "待播放" }}</span
        ><span>{{ bpmName }}<i>·</i>第 {{ s.rhythmBar || 1 }} 小节</span>
      </div>
      <div class="volume">
        <div>
          <span><Volume2 :size="17" />节奏音量</span
          ><b
            >{{
              Math.round(
                (100 * s.rhythmVolume) / studio.cfg.RHYTHM_CFG.R_VOLUME_MAX,
              )
            }}<small>%</small></b
          >
        </div>
        <input
          type="range"
          min="0"
          :max="studio.cfg.RHYTHM_CFG.R_VOLUME_MAX"
          :value="s.rhythmVolume"
          aria-label="节奏音量"
          :style="{
            '--fill':
              (100 * s.rhythmVolume) / studio.cfg.RHYTHM_CFG.R_VOLUME_MAX + '%',
          }"
          @input="studio.change('rhythmVolume', +$event.target.value)"
        />
      </div>
    </section>
  </div>
  <Catalog
    :items="studio.catalog.rhythms"
    :selected="s.rhythmId"
    kind="rhythm"
    @select="(x) => studio.change('rhythmId', x.id)"
  />
</template>

<style scoped>
.tempo-card { padding-bottom: 61px; }
.tempo-main { width: 57%; box-sizing: border-box; padding-right: 0; }
.tempo-buttons { flex-wrap: wrap; }
.big-tempo { gap: 6px; }
.hero-round { touch-action: none; user-select: none; -webkit-touch-callout: none; }
.hero-round[aria-disabled="true"] { opacity: 0.5; cursor: default; }
.tempo-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 10px;
}
.tempo-presets button {
  min-width: 29px;
  min-height: 24px;
  padding: 2px 5px;
  border-radius: 6px;
  background: #ffffff12;
  color: var(--palette-on-dark, #f7f9eb);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.tempo-presets button:hover { background: #ffffff29; }
.tempo-presets button[aria-pressed="true"] {
  background: var(--palette-hero-accent, #dcebbf);
  color: var(--palette-on-hero-accent, #1e392f);
}
@media (max-width: 565px) {
  .tempo-card { padding-bottom: 54px; }
}
</style>
