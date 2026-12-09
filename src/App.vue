<script setup>
import { computed, ref, onMounted, onBeforeUnmount, provide, watch } from "vue";
import { createTheme, themeKey } from "./theme.js";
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
import { createStudio } from "./studio.js";
import RhythmPage from "./pages/RhythmPage.vue";
import VoicePage from "./pages/VoicePage.vue";
import FavoritesPage from "./pages/FavoritesPage.vue";
import SongPage from "./pages/SongPage.vue";
import SettingsPage from "./pages/SettingsPage.vue";
import StudioDialogs from "./StudioDialogs.vue";
import SettingsInfo from "./pages/editors/SettingsInfo.vue";
import { createUpdateState, updateKey } from "./update-state.js";
const updates = createUpdateState(__APP_VERSION__);
provide(updateKey, updates);
const hasUpdate = computed(() => Boolean(updates.state.release?.newer));
const aboutOpen = ref(false);
function openAbout() {
  drawer.value = false;
  aboutOpen.value = true;
}
function refreshUpdates() {
  if (!document.hidden) updates.refresh();
}
const studio = createStudio(),
  s = studio.state,
  drawer = ref(false);
const theme = createTheme();
provide(themeKey, theme);
const nav = [
  {
    id: "rhythm",
    name: "节拍器",
    icon: Timer,
    view: RhythmPage,
    desc: "选择节奏与速度，找到你的练习节拍。",
  },
  {
    id: "voice",
    name: "音色编辑",
    icon: Piano,
    view: VoicePage,
    desc: "选择声部音色，调整钢琴的触感与音效。",
  },
  {
    id: "favorites",
    name: "收藏",
    icon: Bookmark,
    view: FavoritesPage,
    desc: "保存常用音色配置，在练习时快速调用。",
  },
  {
    id: "songs",
    name: "歌曲",
    icon: Music2,
    view: SongPage,
    desc: "浏览内置曲目，选择一首开始聆听或跟弹。",
  },
  {
    id: "settings",
    name: "设置",
    icon: Settings2,
    view: SettingsPage,
    desc: "管理钢琴连接、设备选项与应用信息。",
  },
];
const current = computed(() => nav.find((n) => n.id === s.page) || nav[0]);
const { brand } = theme;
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
function visibilityChanged() {
  if (document.hidden) studio.pauseLocalPlayback();
  else refreshUpdates();
}
onMounted(() => {
  route();
  document.addEventListener("visibilitychange", visibilityChanged);
  window.addEventListener("pagehide", studio.pauseLocalPlayback);
  window.addEventListener("pianopilot:background", studio.pauseLocalPlayback);
  window.addEventListener("hashchange", route);
  window.addEventListener("keydown", keydown);
  if (!s.connected) studio.openConnection();
  studio.device.attachAndroid();
  updates.refresh();
  window.addEventListener("online", refreshUpdates);
  window.addEventListener("pianopilot:foreground", refreshUpdates);
});
onBeforeUnmount(() => {
  window.removeEventListener("online", refreshUpdates);
  window.removeEventListener("pianopilot:foreground", refreshUpdates);
  document.removeEventListener("visibilitychange", visibilityChanged);
  window.removeEventListener("pagehide", studio.pauseLocalPlayback);
  window.removeEventListener("pianopilot:background", studio.pauseLocalPlayback);
  studio.pauseLocalPlayback();
  studio.device.detachAndroid();
  window.removeEventListener("hashchange", route);
  window.removeEventListener("keydown", keydown);
});
let connectionPromptPending = false;
watch([() => s.phase, () => s.dialog], ([phase, dialog], [previousPhase]) => {
  if ((phase !== "disconnected" && phase !== "error") || dialog === "connection") {
    connectionPromptPending = false;
    return;
  }
  if (previousPhase === "ready") connectionPromptPending = true;
  // Let the user finish any open studio dialog before prompting.
  if (connectionPromptPending && !dialog) {
    connectionPromptPending = false;
    studio.openConnection();
  }
});
watch(current, (x) => (document.title = `${x.name} · 美得理钢琴助手`), {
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
        <strong>美得理钢琴助手</strong>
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
          ><component :is="n.icon" :size="19" /><span>{{ n.name }}</span></a>
      </nav>
      <div class="nav-divider"></div>
      <div class="nav-section">设备</div>
      <nav>
        <a
          href="#settings"
          :class="{ active: s.page === 'settings' }"
          :aria-current="s.page === 'settings' ? 'page' : undefined"
          @click.prevent="go('settings')"
          ><Settings2 :size="19" />设置</a>
      </nav>
      <div class="side-foot">
        <button v-if="hasUpdate" type="button" class="sidebar-update" @click="openAbout">
          <span class="update-dot" aria-hidden="true"></span>
          <span><b>有新版本可用</b><small>{{ updates.state.release.version }} · 查看更新说明</small></span>
          <ChevronRight :size="17" aria-hidden="true" />
        </button>
        <div class="mode-card">
          <span class="mode-icon"
            ><component :is="s.connected ? Cable : studio.connectionBusy.value ? Bluetooth : Headphones" :size="19"
          /></span>
          <div>
            <b>{{ s.connected || studio.connectionBusy.value ? s.deviceName || "钢琴" : "本地模式" }}</b>
            <small><i></i>{{ s.connected || studio.connectionBusy.value ? studio.connectionStatus.value : "使用内置资源" }}</small>
          </div>
        </div>
      </div>
    </aside>
    <div class="main-shell">
      <header class="topbar">
        <div class="breadcrumb">
          <button
            class="mobile-only round-icon menu-button"
            :aria-label="hasUpdate ? '打开导航，有新版本可用' : '打开导航'"
            :aria-expanded="drawer"
            @click="drawer = true"
          >
            <Menu /><span v-if="hasUpdate" class="menu-update-dot update-dot" aria-hidden="true"></span></button
          ><PanelLeft class="desktop-icon" :size="16" /><span class="workspace-label">工作台</span
          ><ChevronRight class="breadcrumb-separator" :size="14" /><b>{{ current.name }}</b>
        </div>
        <div class="top-actions">
          <button
            v-if="
              (s.rhythmPlaying && s.page !== 'rhythm') ||
              (s.songPlaying && s.page !== 'songs')
            "
            class="chip-button stop-playback"
            aria-label="停止播放"
            @click="studio.play(s.songPlaying ? 'song' : 'rhythm', false)"
          >
            <Square :size="13" aria-hidden="true" /><span>停止播放</span></button
          ><span v-if="!studio.connectionBusy.value" class="device-status" role="status"
            ><i :class="{ online: s.connected }"></i
            >{{ s.phase === "ready" ? "设备在线" : "设备未连接" }}</span
          ><button class="connect-btn" @click="studio.openConnection()">
            <Bluetooth :size="16" />
            <span aria-live="polite">{{ studio.connectionBusy.value ? studio.connectionStatus.value : s.connected ? "管理设备" : "连接钢琴" }}</span>
          </button>
        </div>
      </header>
      <main>
        <div class="page-heading">
          <h1>{{ current.name }}</h1>
          <p>{{ current.desc }}</p>
        </div>
        <component :is="current.view" :studio="studio" />
      </main>
    </div>
    <mdui-navigation-bar class="bottom-nav" role="navigation" aria-label="工作空间" label-visibility="labeled" :value="s.page">
      <mdui-navigation-bar-item
        v-for="n in nav.slice(0, 4)"
        :key="n.id"
        :value="n.id"
        :href="`#${n.id}`"
        :aria-current="s.page === n.id ? 'page' : undefined"
        @click.prevent="go(n.id)"
      >
        <component :is="n.icon" slot="icon" :size="24" aria-hidden="true" />
        {{ n.name }}
      </mdui-navigation-bar-item>
    </mdui-navigation-bar>
    <SettingsInfo v-if="aboutOpen" topic="about" :studio="studio" @close="aboutOpen = false" />
    <StudioDialogs :studio="studio" /><Transition name="fade"
      ><div v-if="s.toast" class="toast" role="status">
        <AudioLines :size="16" />{{ s.toast
        }}<button @click="s.toast = ''" aria-label="关闭提示">
          <X :size="15" />
        </button></div
    ></Transition>
  </div>
</template>

<style scoped>
.menu-button { position:relative; }
.update-dot { flex:none; display:block; width:7px; height:7px; border-radius:50%; background:#d84444; }
.menu-update-dot { position:absolute; top:5px; right:5px; box-shadow:0 0 0 2px var(--surface-container-low, #f1f4ed); }
.sidebar-update { display:flex; align-items:center; gap:11px; width:100%; margin:16px 0 12px; padding:13px; border:1px solid var(--line); border-radius:14px; background:var(--surface-container-low); color:var(--ink); text-align:left; font:inherit; cursor:pointer; }
.sidebar-update:hover { background:var(--surface-container-high); }
.sidebar-update>span:nth-child(2) { flex:1; min-width:0; }
.sidebar-update b { display:block; font-size:13px; font-weight:600; }
.sidebar-update small { display:block; margin-top:4px; font-size:11px; color:var(--on-surface-variant); overflow-wrap:anywhere; }
.sidebar-update>svg { flex:none; color:var(--on-surface-variant); }
</style>
