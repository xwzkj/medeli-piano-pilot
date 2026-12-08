<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({ value: Number, min: Number, max: Number, playing: Boolean, readBeat: Function })
const emit = defineEmits(['apply'])
const pendulum = ref(null)
const dragging = ref(false)
const hovering = ref(false)
const paused = computed(() => hovering.value || dragging.value)
const pivotX = 129
const pivotY = 171
const scaleTop = 55
const scaleHeight = 97
const tempoRange = computed(() => Math.max(1, props.max - props.min))
const scaleY = bpm => scaleTop + scaleHeight * (bpm - props.min) / tempoRange.value
const weightY = computed(() => scaleY(Math.max(props.min, Math.min(props.max, props.value))))
const ticks = computed(() => {
  const marks = []
  for (let bpm = Math.ceil(props.min / 10) * 10; bpm <= props.max; bpm += 10) {
    marks.push({ bpm, y: scaleY(bpm), major: bpm % 40 === 0 })
  }
  return marks
})
let drag, frame

function apply(value) {
  const bpm = Math.max(props.min, Math.min(props.max, Math.round(value)))
  if (bpm !== props.value) emit('apply', bpm)
}

function grab(event) {
  if (!event.isPrimary || event.button !== 0 || drag) return
  event.preventDefault()
  const handle = event.currentTarget
  handle.focus({ preventScroll: true })
  handle.setPointerCapture(event.pointerId)
  drag = {
    id: event.pointerId,
    y: event.clientY,
    value: props.value,
    travel: scaleHeight * handle.ownerSVGElement.getScreenCTM().d,
  }
  dragging.value = true
}
function move(event) {
  if (drag?.id !== event.pointerId) return
  apply(drag.value + (event.clientY - drag.y) * tempoRange.value / drag.travel)
}
function release(event) {
  if (drag?.id !== event.pointerId) return
  drag = undefined
  dragging.value = false
}
function keyStep(event) {
  let value
  switch (event.key) {
    case 'ArrowRight': case 'ArrowDown': value = props.value + 1; break
    case 'ArrowLeft': case 'ArrowUp': value = props.value - 1; break
    case 'PageUp': value = props.value + 10; break
    case 'PageDown': value = props.value - 10; break
    case 'Home': value = props.min; break
    case 'End': value = props.max; break
    default: return
  }
  event.preventDefault()
  apply(value)
}

function updatePendulum() {
  const beat = props.readBeat()
  let angle = 0
  if (beat && beat.end > beat.start) {
    const phase = Math.max(0, Math.min(1, (beat.now - beat.start) / (beat.end - beat.start)))
    // The rod crosses the center at the audible click.
    angle = 25 * beat.side * Math.sin(Math.PI * phase)
  }
  pendulum.value?.style.setProperty('--pendulum-angle', `${angle}deg`)
  frame = requestAnimationFrame(updatePendulum)
}
watch([() => props.playing, paused], ([playing, suspended]) => {
  cancelAnimationFrame(frame)
  if (!playing || suspended) pendulum.value?.style.removeProperty('--pendulum-angle')
  else updatePendulum()
}, { immediate: true, flush: 'post' })
function enterInstrument(event) {
  if (event.pointerType === 'mouse' || event.pointerType === 'pen') hovering.value = true
}
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <div class="instrument metronome-visual">
    <svg class="metronome-art" viewBox="0 0 280 260" @pointerenter="enterInstrument" @pointerleave="hovering = false">
      <g aria-hidden="true" class="cabinet">
        <ellipse cx="140" cy="235" rx="81" ry="5" fill="#10291f" opacity=".28" />
        <!-- Walnut case, with a turned plinth and three visible felt feet. -->
        <path fill="#29342b" d="M62 221h15l-2 13H64zm115 0h16l-2 14h-12zm26-7h12l-1 11h-10z" />
        <path fill="#78533d" d="m155 29 21-7 42 185-26 13z" />
        <path fill="#d2a279" d="m102 28 17-7h57l-21 9z" />
        <path fill="#b88863" d="M102 28h53l37 192H59z" />
        <path d="m103 30-41 186m92-185 35 183" fill="none" stroke="#dcb18a" stroke-width="1.4" />
        <!-- Recessed scale plate and the slot behind the moving arm. -->
        <path fill="#77543d" d="M105 36h47l26 142H74z" />
        <path fill="#efe3c2" d="M108 40h41l25 134H79z" />
        <path fill="#d8c9a5" d="M108 40h41l1 3h-40L82 174h-3z" />
        <path d="M129 46v121" stroke="#6b6752" stroke-width="4.5" stroke-linecap="round" />
        <g v-for="tick in ticks" :key="tick.bpm" :transform="`translate(${pivotX} ${tick.y})`" fill="#635d48">
          <path :d="tick.major ? 'M-12 0h8m8 0h5' : 'M-8 0h4m8 0h2'" stroke="currentColor" stroke-width=".8" />
          <text v-if="tick.major" x="11" y="2.2" font-size="6.8" font-weight="600">{{ tick.bpm }}</text>
        </g>
        <!-- Maker's plate and the winding key on the right cheek. -->
        <rect x="107" y="190" width="44" height="13" rx="2" fill="#765740" />
        <rect x="108" y="190" width="42" height="11" rx="1.5" fill="#dac38d" />
        <g stroke="#856d44" stroke-linecap="round">
          <path d="M114 195.5h8m14 0h8" />
          <path d="m125 196 4-3 4 3-4 2z" fill="#856d44" />
        </g>
        <ellipse cx="201" cy="160" rx="3.3" ry="6" fill="#554531" />
        <path d="m202 160 12-4" fill="none" stroke="#dfc995" stroke-width="3.5" />
        <path d="M214 156c-5-2-6-9-3-10 3-1 5 4 5 7 1-3 4-6 6-4s-1 6-5 8z" fill="#e6d09d" stroke="#8c764f" stroke-width="1" />
        <path fill="#92694c" d="M59 211h132l27-11 2 8-27 13H57z" />
        <path fill="#674c3b" d="M57 219h136l27-12 1 7-28 13H56z" />
        <path d="M58 219h135l26-12" fill="none" stroke="#dcc197" stroke-width="1.5" />
      </g>
      <g ref="pendulum" class="pendulum" :style="{ transformOrigin: `${pivotX}px ${pivotY}px` }">
        <g aria-hidden="true">
          <path d="M129 171V37" stroke="#584a31" stroke-width="3.8" stroke-linecap="round" />
          <path d="M128.4 168V37" stroke="#e2c788" stroke-width="1.6" stroke-linecap="round" />
        </g>
        <g class="pendulum-weight" :class="{ dragging }" :transform="`translate(${pivotX} ${weightY})`"
          role="slider" tabindex="0" aria-label="节拍器配重" aria-description="向上减速，向下加速" aria-orientation="vertical"
          :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="value" :aria-valuetext="`${value} BPM`"
          @pointerdown="grab" @pointermove="move" @pointerup="release" @pointercancel="release" @lostpointercapture="release" @keydown="keyStep">
          <g class="brass" aria-hidden="true">
            <path d="m-12 0 4-11H7l5 11-2 5H-10z" fill="#c6a15e" stroke="#614e32" stroke-width="1.2" stroke-linejoin="round" />
            <path d="m-11.5 0 4-10.5h3L-7.5 0z" fill="#efdaa0" />
            <path d="M7-10.5 11.5 0 9.7 4.5H6.5L8 0 4-10.5z" fill="#a78047" />
            <path d="M-11.5 0h23" stroke="#f5dda3" stroke-width="1.6" />
          </g>
          <rect class="weight-focus" x="-16" y="-15" width="32" height="24" rx="5" />
          <rect x="-9" y="-9" width="18" height="14" fill="transparent" stroke="transparent" stroke-width="36" vector-effect="non-scaling-stroke" />
        </g>
      </g>
      <g aria-hidden="true" pointer-events="none">
        <circle :cx="pivotX" :cy="pivotY" r="6.8" fill="#654e35" />
        <circle :cx="pivotX" :cy="pivotY - .6" r="4.7" fill="#ddc48d" />
        <path d="m127 172 4-3" stroke="#886d46" stroke-width="1.3" stroke-linecap="round" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.metronome-visual {
  container-type: size;
  width: 43%;
  height: calc(100% - 61px);
  top: 0;
  right: 0;
  display: grid;
  place-items: center;
  z-index: 1;
  filter: none;
  user-select: none;
}
.metronome-art { display: block; width: min(100%, calc(100cqh * 14 / 13)); }
.cabinet { color: #706950; pointer-events: visiblePainted; }
.pendulum { transform: rotate(var(--pendulum-angle, 0deg)); }
.pendulum-weight { pointer-events: all; touch-action: none; cursor: ns-resize; outline: none; }
.weight-focus { fill: none; stroke: transparent; stroke-width: 2; }
.pendulum-weight:focus-visible .weight-focus { stroke: #315441; }
@media (prefers-reduced-motion: no-preference) {
  .pendulum-weight:not(:hover):not(:focus-visible):not(.dragging) .brass {
    animation: brass-breathe 2.8s ease-in-out infinite;
  }
  @keyframes brass-breathe {
    0%, 100% { filter: brightness(.84); }
    50% { filter: brightness(1.19); }
  }
}
@media (max-width: 565px) {
  .metronome-visual { height: calc(100% - 54px); }
}
@media (prefers-reduced-motion: reduce) {
  .pendulum { transform: none; }
}
</style>
