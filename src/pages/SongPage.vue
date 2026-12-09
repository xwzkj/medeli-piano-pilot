<script setup>
import { computed, ref, watch } from "vue";
import {
  Play,
  Square,
  SkipBack,
  SkipForward,
  Volume2,
  Music2,
} from "lucide-vue-next";
import Catalog from "../Catalog.vue";
const { studio } = defineProps({ studio: Object }),
  s = studio.state;
const list = computed(() => studio.catalog.songs),
  idx = computed(() => list.value.findIndex((x) => x.id === s.songId));
const seekPreview = ref(null);
const ratio = computed(() => seekPreview.value ?? s.songSeconds / (s.songDuration || 1));
function commitSeek(event) {
  studio.seek(event.target.valueAsNumber / 1000);
  seekPreview.value = null;
}
watch([() => s.songId, () => s.connected], () => { seekPreview.value = null; });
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
  <section class="song-card" aria-label="歌曲播放器">
    <div class="song-copy">
      <div class="hero-label">
        <Music2 :size="17" />{{ s.connected ? "钢琴播放" : "本地 MIDI 播放" }}
      </div>
      <h2>{{ studio.song.value?.name_zh }}</h2>
      <p>{{ studio.song.value?.name_en }}</p>
    </div>
    <div class="song-transport">
      <button class="hero-round" aria-label="上一首" @click="step(-1)">
        <SkipBack :size="18" />
      </button>
      <button
        class="song-play"
        :data-playing="s.songPlaying"
        :aria-label="s.songPlaying ? '停止播放' : '开始播放'"
        @click="studio.play('song')"
      >
        <component :is="s.songPlaying ? Square : Play" :size="20" fill="currentColor" />
      </button>
      <button class="hero-round" aria-label="下一首" @click="step(1)">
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
        @input="seekPreview = $event.target.valueAsNumber / 1000"
        @change="commitSeek"
        @pointercancel="seekPreview = null"
        @blur="seekPreview = null"
      />
      <div>
        <span>{{ time(ratio * s.songDuration) }}</span>
        <span>{{ time(s.songDuration) }}</span>
      </div>
    </div>
    <div class="song-volume">
      <div class="song-volume-label">
        <span><Volume2 :size="16" aria-hidden="true" />歌曲音量</span>
        <b>{{ s.songVolume }} / {{ studio.cfg.SONG_CFG.S_VOLUME_MAX }}</b>
      </div>
      <input
        type="range"
        min="0"
        :max="studio.cfg.SONG_CFG.S_VOLUME_MAX"
        :value="s.songVolume"
        aria-label="歌曲音量"
        :style="{ '--fill': (s.songVolume * 100) / studio.cfg.SONG_CFG.S_VOLUME_MAX + '%' }"
        @input="studio.change('songVolume', +$event.target.value)"
      />
    </div>
  </section>
  <Catalog
    :items="list"
    :selected="s.songId"
    kind="song"
    @select="(x) => studio.change('songId', x.id)"
  />
</template>
