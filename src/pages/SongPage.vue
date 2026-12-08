<script setup>
import { computed } from "vue";
import {
  Play,
  Square,
  SkipBack,
  SkipForward,
  Volume2,
  Music2,
  Minus,
  Plus,
} from "lucide-vue-next";
import BpmInput from '../BpmInput.vue';
import Catalog from "../Catalog.vue";
const { studio } = defineProps({ studio: Object }),
  s = studio.state;
const list = computed(() => studio.catalog.songs),
  idx = computed(() => list.value.findIndex((x) => x.id === s.songId));
const ratio = computed(() => s.songSeconds / (s.songDuration || 1));
const time = (v) =>
  `${Math.floor((v || 0) / 60)}:${String(Math.floor((v || 0) % 60)).padStart(2, "0")}`;
function step(by) {
  studio.change(
    "songId",
    list.value[(idx.value + by + list.value.length) % list.value.length].id,
  );
}
</script>
<template>
  <div class="rhythm-grid song-grid">
    <section class="song-card">
      <div class="vinyl"><i></i></div>
      <div class="song-copy">
        <div class="hero-label">
          <Music2 :size="17" />{{ s.connected ? "钢琴播放" : "本地 MIDI 播放" }}
        </div>
        <h2>{{ studio.song.value?.name_zh }}</h2>
        <p>{{ studio.song.value?.name_en }}</p>
      </div>
      <div class="song-transport">
        <button class="hero-round" aria-label="上一首" @click="step(-1)">
          <SkipBack :size="18" /></button
        ><button
          class="song-play"
          :aria-label="s.songPlaying ? '停止播放' : '开始播放'"
          @click="studio.play('song')"
        >
          <component
            :is="s.songPlaying ? Square : Play"
            :size="20"
            fill="currentColor"
          /></button
        ><button class="hero-round" aria-label="下一首" @click="step(1)">
          <SkipForward :size="18" />
        </button>
      </div>
      <div class="song-progress">
        <input
          type="range"
          aria-label="歌曲进度"
          max="1000"
          min="0"
          :value="Math.round(ratio * 1000)"
          :style="{ '--fill': ratio * 100 + '%' }"
          @change="studio.seek($event.target.value / 1000)"
        />
        <div>
          <span>{{ time(s.songSeconds) }}</span
          ><span>{{ time(s.songDuration) }}</span>
        </div>
      </div>
    </section>
    <section class="panel monitor">
      <div class="section-heading">
        <span class="icon-tile"><Volume2 :size="19" /></span>
        <h2>播放控制</h2>
      </div>
      <div class="volume song-volume">
        <div>
          <span>歌曲音量</span
          ><b>{{ s.songVolume }} / {{ studio.cfg.SONG_CFG.S_VOLUME_MAX }}</b>
        </div>
        <input
          type="range"
          min="0"
          :max="studio.cfg.SONG_CFG.S_VOLUME_MAX"
          :value="s.songVolume"
          aria-label="歌曲音量"
          :style="{
            '--fill':
              (s.songVolume * 100) / studio.cfg.SONG_CFG.S_VOLUME_MAX + '%',
          }"
          @input="studio.change('songVolume', +$event.target.value)"
        />
      </div>
      <div class="speed-line">
        <span>速度 <small>BPM</small></span>
        <div>
          <button
            class="round-icon"
            aria-label="减慢歌曲"
            @click="studio.change('songTempo', s.songTempo - 1)"
          >
            <Minus /></button
          ><b><BpmInput :value="s.songTempo" :min="studio.cfg.SONG_CFG.S_TEMPO_MIN" :max="studio.cfg.SONG_CFG.S_TEMPO_MAX" label="歌曲 BPM" @apply="v => studio.change('songTempo', v)" /></b
          ><button
            class="round-icon"
            aria-label="加快歌曲"
            @click="studio.change('songTempo', s.songTempo + 1)"
          >
            <Plus />
          </button>
        </div>
      </div>
    </section>
  </div>
  <Catalog
    :items="list"
    :selected="s.songId"
    kind="song"
    @select="(x) => studio.change('songId', x.id)"
  />
</template>
