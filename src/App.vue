<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch } from "vue";
import {
  Timer,
  Piano,
  Bookmark,
  Music2,
  Settings2,
  Bluetooth,
  PanelLeft,
  ChevronRight,
  Cable,
  Headphones,
  Menu,
  X,
  Check,
  AudioLines,
  Square,
} from "lucide-vue-next";
import { assetUrl } from "./assets.js";
import { createStudio } from "./studio.js";
import RhythmPage from "./pages/RhythmPage.vue";
import VoicePage from "./pages/VoicePage.vue";
import FavoritesPage from "./pages/FavoritesPage.vue";
import SongPage from "./pages/SongPage.vue";
import SettingsPage from "./pages/SettingsPage.vue";
import StudioDialogs from "./StudioDialogs.vue";
const studio = createStudio(),
  s = studio.state,
  drawer = ref(false);
const nav = [
  {
    id: "rhythm",
    name: "节拍器",
    en: "METRONOME",
    icon: Timer,
    view: RhythmPage,
    desc: "选择节奏与速度，找到你的练习节拍。",
  },
  {
    id: "voice",
    name: "音色编辑",
    en: "VOICE EDITOR",
    icon: Piano,
    view: VoicePage,
    desc: "选择声部音色，调整钢琴的触感与音效。",
  },
  {
    id: "favorites",
    name: "收藏",
    en: "MEMORY BANK",
    icon: Bookmark,
    view: FavoritesPage,
    desc: "保存常用音色配置，在练习时快速调用。",
  },
  {
    id: "songs",
    name: "歌曲",
    en: "SONG LIBRARY",
    icon: Music2,
    view: SongPage,
    desc: "浏览内置曲目，选择一首开始聆听或跟弹。",
  },
  {
    id: "settings",
    name: "设置",
    en: "SETTINGS",
    icon: Settings2,
    view: SettingsPage,
    desc: "管理钢琴连接、设备选项与应用信息。",
  },
];
const current = computed(() => nav.find((n) => n.id === s.page) || nav[0]);
const brand = assetUrl("mark.svg");
function go(id) {
  studio.navigate(id);
  drawer.value = false;
  window.scrollTo(0, 0);
}
function route() {
  const id = location.hash.slice(1);
  if (nav.some((n) => n.id === id)) go(id);
  else if (!id) go("rhythm");
}
function keydown(e) {
  if (e.key === "Escape") drawer.value = false;
}
onMounted(() => {
  route();
  window.addEventListener("hashchange", route);
  window.addEventListener("keydown", keydown);
  if (new URLSearchParams(location.search).has("name")) studio.openConnection();
});
onBeforeUnmount(() => {
  window.removeEventListener("hashchange", route);
  window.removeEventListener("keydown", keydown);
});
watch(current, (x) => (document.title = `${x.name} · Piano Pilot`), {
  immediate: true,
});
</script>
<template>
  <div class="shell">
    <button
      v-if="drawer"
      class="backdrop"
      aria-label="关闭导航"
      @click="drawer = false"
    ></button>
    <aside class="side" :class="{ open: drawer }">
      <div class="brand">
        <img :src="brand" alt="" />
        <div><strong>Piano Pilot</strong><span>钢琴工作台</span></div>
        <button
          class="mobile-only round-icon"
          aria-label="关闭导航"
          @click="drawer = false"
        >
          <X />
        </button>
      </div>
      <div class="nav-section">工作空间</div>
      <nav>
        <a
          v-for="n in nav.slice(0, 4)"
          :href="'#' + n.id"
          :aria-current="s.page === n.id ? 'page' : undefined"
          :class="{ active: s.page === n.id }"
          @click.prevent="go(n.id)"
          ><component :is="n.icon" :size="19" /><span>{{ n.name }}</span
          ><i v-if="s.page === n.id"></i
        ></a>
      </nav>
      <div class="nav-divider"></div>
      <div class="nav-section">设备</div>
      <nav>
        <a
          href="#settings"
          :class="{ active: s.page === 'settings' }"
          @click.prevent="go('settings')"
          ><Settings2 :size="19" />设置<i v-if="s.page === 'settings'"></i
        ></a>
      </nav>
      <div class="side-foot">
        <div class="mode-card">
          <span class="mode-icon"
            ><component :is="s.connected ? Cable : Headphones" :size="19"
          /></span>
          <div>
            <b>{{ s.connected ? s.deviceName || "钢琴已连接" : "本地模式" }}</b
            ><small
              ><i></i>{{ s.connected ? "钢琴已连接" : "使用内置资源" }}</small
            >
          </div>
        </div>
        <div class="wordmark">MEDELI<span>PIANO PILOT</span></div>
      </div>
    </aside>
    <div class="main-shell">
      <header class="topbar">
        <div class="breadcrumb">
          <button
            class="mobile-only round-icon"
            aria-label="打开导航"
            @click="drawer = true"
          >
            <Menu /></button
          ><PanelLeft class="desktop-icon" :size="16" /><span>工作台</span
          ><ChevronRight :size="14" /><b>{{ current.name }}</b>
        </div>
        <div class="top-actions">
          <button
            v-if="
              (s.rhythmPlaying && s.page !== 'rhythm') ||
              (s.songPlaying && s.page !== 'songs')
            "
            class="chip-button"
            @click="studio.play(s.songPlaying ? 'song' : 'rhythm', false)"
          >
            <Square :size="13" />停止播放</button
          ><span class="device-status"
            ><i :class="{ online: s.connected }"></i
            >{{ s.connected ? "设备在线" : "设备未连接" }}</span
          ><button class="connect-btn" @click="studio.openConnection()">
            <Bluetooth :size="16" />{{ s.connected ? "管理设备" : "连接设备" }}
          </button>
        </div>
      </header>
      <main>
        <div class="page-heading">
          <div class="page-eyebrow"><i></i>{{ current.en }}</div>
          <h1>{{ current.name }}</h1>
          <p>{{ current.desc }}</p>
        </div>
        <component :is="current.view" :studio="studio" />
      </main>
    </div>
    <StudioDialogs :studio="studio" /><Transition name="fade"
      ><div v-if="s.toast" class="toast" role="status">
        <AudioLines :size="16" />{{ s.toast
        }}<button @click="s.toast = ''" aria-label="关闭提示">
          <X :size="15" />
        </button></div
    ></Transition>
  </div>
</template>
