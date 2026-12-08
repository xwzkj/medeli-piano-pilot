<script setup>
import { computed } from "vue";
import {
  Gauge,
  Minus,
  Plus,
  Fingerprint,
  Play,
  Square,
  Activity,
  Volume2,
  Drum,
} from "lucide-vue-next";
import BpmInput from '../BpmInput.vue';
import Catalog from "../Catalog.vue";
const { studio } = defineProps({ studio: Object });
const s = studio.state;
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
import { assetUrl } from "../assets.js";
const art = assetUrl("art/metronome.webp");
</script>
<template>
  <div class="rhythm-grid">
    <section class="tempo-card">
      <div class="dial-grid"></div>
      <div class="dial-rings"></div>
      <img class="instrument" :src="art" alt="" />
      <div class="tempo-main">
        <div class="hero-label"><Gauge :size="17" />速度控制</div>
        <div class="big-tempo">
          <strong><BpmInput :value="s.rhythmTempo" :min="studio.cfg.RHYTHM_CFG.R_TEMPO_MIN" :max="studio.cfg.RHYTHM_CFG.R_TEMPO_MAX" label="节拍器 BPM" @apply="v => studio.change('rhythmTempo', v)" /></strong><span>BPM</span>
        </div>
        <div class="tempo-buttons">
          <button
            class="hero-round"
            aria-label="降低速度"
            :disabled="s.rhythmTempo <= studio.cfg.RHYTHM_CFG.R_TEMPO_MIN"
            @click="studio.change('rhythmTempo', s.rhythmTempo - 1)"
          >
            <Minus :size="17" /></button
          ><button
            class="hero-round"
            aria-label="提高速度"
            :disabled="s.rhythmTempo >= studio.cfg.RHYTHM_CFG.R_TEMPO_MAX"
            @click="studio.change('rhythmTempo', s.rhythmTempo + 1)"
          >
            <Plus :size="17" /></button
          ><button class="tap-btn" @click="studio.tap">
            <Fingerprint :size="16" />击拍测速
          </button>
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
