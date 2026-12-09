import { reactive, shallowReactive, computed } from "vue";
import data from "./data/catalog.json";
import profile from "../docs/catalog/device-profile.json";
import { createPianoDevice } from "./device/index.js";
import { createAudio } from "./audio.js";
import { quarterFrame } from "./beat-clock.js";

const voiceKeys = [
  "voiceL",
  "voiceR1",
  "voiceR2",
  "split",
  "layer",
  "splitPoint",
  "layerOctave",
  "splitOctave",
  "layerVolume",
  "splitVolume",
  "touchValue",
  "touchCurve",
  "tuning",
  "stringResonance",
  "damperResonance",
  "damperNoise",
  "hammerNoise",
  "lid",
  "reverbType",
  "reverbDepth",
  "chorusType",
  "chorusDepth",
  "scaleType",
  "scaleRoot",
];
const sections = { rhythm: 2, voice: 3, favorites: 4, songs: 5, settings: 6 };
const fresh = () => ({
  rhythmId: 1,
  rhythmTempo: 120,
  rhythmVolume: 7,
  rhythmBeat: 0,
  rhythmBar: 1,
  rhythmPlaying: false,
  songId: 1,
  songPlaying: false,
  songVolume: 8,
  songTempo: data.songs[0].localBpm,
  songTick: 0,
  songSeconds: 0,
  songDuration: data.songs[0].localDuration,
  voiceR1: 1,
  voiceR2: 6,
  voiceL: 1,
  split: false,
  layer: false,
  splitLearn: false,
  splitPoint: 54,
  layerOctave: 2,
  splitOctave: 2,
  layerVolume: 6,
  splitVolume: 6,
  tuning: 440,
  touchValue: 64,
  touchCurve: 3,
  scaleType: 0,
  scaleRoot: 0,
  stringResonance: 3,
  damperResonance: 3,
  damperNoise: 3,
  hammerNoise: 3,
  lid: 3,
  reverbType: 4,
  reverbDepth: 5,
  chorusType: 0,
  chorusDepth: 0,
  local: null,
  localSupported: false,
  ledThemeType: 0,
  ledBrightnessSupported: false,
  ledBrightness: null,
  ledTheme: null,
  recording: false,
  twinova: false,
});
export function tempoClock(record, tick) {
  if (!record?.ppqn) return 0;
  let last = 0,
    bpm = record.initial_bpm,
    sec = 0;
  for (const e of record.events || []) {
    if (e.tick > tick) break;
    sec += ((e.tick - last) * Math.floor(60000000 / bpm)) / record.ppqn / 1e6;
    last = e.tick;
    bpm = e.bpm;
  }
  return sec + ((tick - last) * Math.floor(60000000 / bpm)) / record.ppqn / 1e6;
}
export function createStudio() {
  const state = reactive({
    ...fresh(),
    connected: false,
    phase: "disconnected",
    deviceName: "",
    deviceId: "",
    connectionMessage: "",
    autoConnecting: false,
    retryDelay: 0,
    reconnectPaused: false,
    syncTable: "",
    transfer: "",
    dialog: "",
    saveIndex: 0,
    toast: "",
    page: "rhythm",
    slots: Array(16).fill(null),
  });
  const catalog = shallowReactive({ ...data }),
    cfg = reactive({ ...profile.config });
  const rhythm = computed(() =>
      catalog.rhythms.find((x) => x.id === state.rhythmId),
    ),
    song = computed(() => catalog.songs.find((x) => x.id === state.songId));
  const record = computed(() =>
    catalog.tempos?.find((x) => x.tempo_idx === song.value?.tempo_idx),
  );
  const meter = computed(() => {
    if (state.connected && state.rhythmMeterNumerator)
      return [state.rhythmMeterNumerator, null];
    const match = rhythm.value?.name_en?.match(/(\d+)\/(\d+)/);
    return match
      ? [+match[1], +match[2]]
      : /waltz/i.test(rhythm.value?.name_en || "")
        ? [3, 4]
        : [4, 4];
  });
  let toastClock,
    taps = [],
    soundVersion = 0,
    pendingRecall = null;
  const notify = (msg) => {
    clearTimeout(toastClock);
    state.toast = msg;
    toastClock = setTimeout(() => (state.toast = ""), 3600);
  };
  const audio = createAudio(
    (beat, bar) => {
      state.rhythmBeat = beat;
      state.rhythmBar = bar;
    },
    (sec, duration) => {
      state.songSeconds = sec;
      state.songDuration = duration;
    },
    () => {
      state.songPlaying = false;
      state.songSeconds = 0;
    },
  );
  let deviceQuarterStart;
  function metronomeFrame() {
    if (!state.rhythmPlaying) return null;
    if (!state.connected) return audio.metroFrame();
    const now = performance.now();
    deviceQuarterStart ??= now;
    return quarterFrame(now, deviceQuarterStart, 60000 / state.rhythmTempo);
  }
  function stopAudio() {
    soundVersion++;
    audio.stop();
    deviceQuarterStart = undefined;
    state.rhythmPlaying = false;
    state.songPlaying = false;
    state.rhythmBeat = 0;
    state.rhythmBar = 1;
  }
  function pauseLocalPlayback() {
    if (!state.connected && (state.rhythmPlaying || state.songPlaying)) stopAudio();
  }
  let offlineSession;
  function localMode() {
    if (!offlineSession && !state.connected) return;
    stopAudio();
    Object.assign(catalog, data);
    for (const key of Object.keys(cfg)) delete cfg[key];
    Object.assign(cfg, profile.config);
    for (const key of ['transpose','rhythmMeterNumerator','rhythmMeterDenominatorCode','songMeterNumerator','songMeterDenominatorCode','ledInit']) delete state[key];
    Object.assign(state, fresh(), offlineSession, {
      connected: false,
      deviceId: "",
      deviceName: "",
    });
    pendingRecall = null;
    offlineSession = undefined;
    loadSlots();
  }
  function updateSong() {
    state.songSeconds = 0;
    state.songTick = 0;
    state.songDuration = state.connected
      ? record.value?.duration_s || 0
      : song.value?.localDuration || 0;
    state.songTempo = state.connected
      ? record.value?.initial_bpm || 120
      : song.value?.localBpm || 120;
  }
  function deviceEvent(e) {
    if (e.type === "status") {
      state.phase = e.phase;
      state.connectionMessage = e.message || "";
      state.autoConnecting = e.automatic === true;
      state.retryDelay = e.retryDelay || 0;
      state.reconnectPaused = e.paused === true;
      state.syncTable = e.table || "";
      state.transfer = e.total ? `${Math.min(Math.floor((e.received ?? 0) * 7 / 8), e.total)} / ${e.total} 字节` : "";
      if (e.phase === "handshake" && !offlineSession) {
        stopAudio();
        offlineSession = Object.fromEntries(Object.keys(fresh()).map(key => [key,state[key]]));
      }
      if (e.name) state.deviceName = e.name;
      if (e.deviceId) state.deviceId = e.deviceId;
      if (e.phase === "ready") {
        state.connected = true;
        if (state.dialog === "connection") state.dialog = "";
        loadSlots();
        notify("钢琴已连接并同步");
      }
      if (e.phase === "disconnected" || e.phase === "error") {
        localMode();
        if (e.message && !e.retrying) notify(e.message);
      }
    } else if (e.type === "catalog") {
      Object.assign(catalog, e.catalog);
      for (const k of Object.keys(cfg)) delete cfg[k];
      Object.assign(cfg, e.catalog.config);
    } else if (e.type === "state") {
      const patch = e.patch;
      if (patch.songId != null && patch.songId !== state.songId) {
        state.songSeconds = 0;
        state.songTick = 0;
      }
      if (patch.splitPoint != null) state.splitLearn = false;
      if (patch.rhythmPlaying === false ||
          (patch.rhythmTempo != null && patch.rhythmTempo !== state.rhythmTempo) ||
          (patch.rhythmId != null && patch.rhythmId !== state.rhythmId)) {
        deviceQuarterStart = undefined;
      }
      Object.assign(state, patch);
      if (patch.rhythmPulse > 0 && state.rhythmMeterNumerator) {
        state.rhythmBeat = (patch.rhythmPulse - 1) % state.rhythmMeterNumerator;
        if (state.rhythmPlaying) deviceQuarterStart ??= performance.now();
      }
      if (record.value) {
        state.songDuration = record.value.duration_s;
        state.songSeconds = tempoClock(record.value, state.songTick);
      }
    } else if (e.type === "favourite") {
      if (e.ok && pendingRecall) Object.assign(state, pendingRecall);
      pendingRecall = null;
      notify(e.ok ? "已调用音色配置" : "钢琴未接受此收藏");
    }
  }
  const device = createPianoDevice({ onEvent: deviceEvent });
  const connectionBusy = computed(() => !["ready", "disconnected", "error"].includes(state.phase));
  const connectionStatus = computed(() => {
    switch (state.phase) {
      case "choosing": return "等待选择钢琴…";
      case "scanning": return "正在寻找钢琴…";
      case "reconnecting": return state.reconnectPaused ? "重连已暂停" : "等待自动重连…";
      case "connecting": return "正在连接设备…";
      case "handshake": return "正在识别钢琴…";
      case "tables": {
        const labels = { voices: "音色目录", rhythms: "节奏目录", tempos: "歌曲速度表", songs: "歌曲目录", config: "设备配置" };
        return `正在同步${labels[state.syncTable] || "资源清单"}…`;
      }
      case "snapshots": return "正在同步钢琴当前状态…";
      case "ready": return "钢琴已连接";
      case "closing": return "正在断开连接…";
      case "error": return "连接失败";
      default: return "设备未连接";
    }
  });
  function send(name, value) {
    if (state.connected)
      return Promise.resolve(device.send(name, value)).catch((e) => {
        notify(e.message);
        device.requestSnapshots().catch(() => {});
      });
  }
  function raw(main, sub, payload) {
    if (state.connected)
      Promise.resolve(device.sendRaw(main, sub, payload)).catch((e) =>
        notify(e.message),
      );
  }
  function change(key, value) {
    if (connectionBusy.value && state.phase !== "reconnecting") {
      notify("设备正在同步，请稍候");
      return;
    }
    if (key === "mode") {
      if (state.split && value !== 'split') change('split', false);
      if (state.layer && value !== 'layer') change('layer', false);
      if (value === 'split' && !state.split) change('split', true);
      if (value === 'layer' && !state.layer) change('layer', true);
      return;
    }
    if (key === "splitLearn") {
      state.splitLearn = value;
      raw(3, 0x13, [+value]);
      return;
    }
    if (key === "rhythmTempo")
      value = Math.max(
        cfg.RHYTHM_CFG?.R_TEMPO_MIN ?? 30,
        Math.min(cfg.RHYTHM_CFG?.R_TEMPO_MAX ?? 280, Math.round(value)),
      );
    if (key === "songTempo")
      value = Math.max(
        cfg.SONG_CFG?.S_TEMPO_MIN ?? 30,
        Math.min(cfg.SONG_CFG?.S_TEMPO_MAX ?? 280, Math.round(value)),
      );
    if (typeof value === "number" && !Number.isFinite(value)) return;
    if (state.connected && (key === "rhythmId" || key === "rhythmTempo") && value !== state[key]) {
      deviceQuarterStart = undefined;
    }
    if (key === "songId" || key === "rhythmId") {
      const isSong = key === "songId",
        wasPlaying = state[isSong ? "songPlaying" : "rhythmPlaying"];
      state[key] = value;
      if (isSong) updateSong();
      else {
        state.rhythmBeat = 0;
        state.rhythmBar = 1;
      }
      if (state.connected) {
        send(key, value);
        return;
      }
      if (wasPlaying) play(isSong ? "song" : "rhythm", true);
      return;
    }
    state[key] = value;
    if (key === "rhythmVolume" || key === "songVolume")
      audio.volume(
        key === "rhythmVolume" ? "rhythm" : "song",
        value,
        key === "rhythmVolume"
          ? cfg.RHYTHM_CFG?.R_VOLUME_MAX
          : cfg.SONG_CFG?.S_VOLUME_MAX,
      );
    if (key === "songTempo" && !state.connected) audio.songRate(value);
    if (
      key.startsWith("voice") &&
      ["voiceR1", "voiceR2", "voiceL"].includes(key)
    ) {
      const entry = catalog.voices.find((v) => v.id === value);
      if (entry)
        send("voice", {
          part: { voiceL: 0, voiceR1: 1, voiceR2: 2 }[key],
          group: entry.groupIndex,
          id: value,
        });
      return;
    }
    if (key === "touchValue" || key === "touchCurve") {
      send("touch", { value: state.touchValue, curve: state.touchCurve });
      return;
    }
    if (key === "scaleType" || key === "scaleRoot") {
      send("scale", { type: state.scaleType, root: state.scaleRoot });
      return;
    }
    if (key === "ledBrightness" || key === "ledTheme") {
      send("led", { theme: state.ledTheme, brightness: state.ledBrightness });
      return;
    }
    send(key, value);
  }
  async function play(kind, force) {
    if (!["ready", "disconnected", "error"].includes(state.phase))
      return notify("正在同步设备");
    if (state.recording) return notify("钢琴正在录音");
    const key = kind + "Playing",
      next = force ?? !state[key],
      other = kind === "song" ? "rhythmPlaying" : "songPlaying";
    if (state.connected) {
      if (kind === "rhythm" || (next && other === "rhythmPlaying")) deviceQuarterStart = undefined;
      if (next && state[other]) {
        send(other, false);
        state[other] = false;
      }
      state[key] = next;
      send(key, next);
      return;
    }
    if (next && globalThis.document?.hidden) return;
    stopAudio();
    const token = soundVersion;
    state[key] = next;
    if (!next) {
      if (kind === "song") state.songSeconds = 0;
      return;
    }
    if (kind === "song" && state.songSeconds >= state.songDuration) state.songSeconds = 0;
    try {
      if (kind === "rhythm")
        await audio.metro(() => ({
          bpm: state.rhythmTempo,
          beats: meter.value[0],
          denominator: meter.value[1],
          level: state.rhythmVolume,
          max: cfg.RHYTHM_CFG.R_VOLUME_MAX,
        }));
      else
        await audio.song(song.value.tempo_idx, duration => ({
          seconds: Math.min(state.songSeconds, duration),
          bpm: state.songTempo,
          level: state.songVolume,
          max: cfg.SONG_CFG.S_VOLUME_MAX,
        }));
    } catch (e) {
      if (token === soundVersion) {
        stopAudio();
        notify("音频播放失败 · " + e.message);
      }
    }
  }
  function seek(ratio) {
    if (!Number.isFinite(ratio)) return;
    ratio = Math.max(0, Math.min(1, ratio));
    if (state.connected) {
      const rec = record.value;
      if (!rec) return;
      const seconds = ratio * rec.duration_s;
      let low = 0, high = rec.total_ticks;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (tempoClock(rec, mid) < seconds) low = mid + 1;
        else high = mid;
      }
      const tick = low;
      state.songTick = tick;
      state.songSeconds = tempoClock(record.value, tick);
      send("songTick", tick);
    } else {
      state.songSeconds = ratio * state.songDuration;
      audio.seek(state.songSeconds);
    }
  }
  function tap() {
    const t = performance.now();
    if (t - taps.at(-1) > 2100) taps = [];
    taps.push(t);
    taps = taps.slice(-7);
    if (taps.length > 1)
      change("rhythmTempo", (60000 * (taps.length - 1)) / (t - taps[0]));
    else notify("请继续按节奏击拍");
  }
  const storageKey = () =>
    `piano-pilot:memory:1:${state.connected ? state.deviceId || state.deviceName : "local"}`;
  function loadSlots() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey()));
      state.slots = Array.from({ length: 16 }, (_, i) =>
        saved?.[i]?.params ? saved[i] : null,
      );
    } catch {
      state.slots = Array(16).fill(null);
    }
  }
  function writeSlot(i, obj) {
    const slots = state.slots.slice();
    slots[i] = obj;
    try {
      localStorage.setItem(storageKey(), JSON.stringify(slots));
      state.slots = slots;
      return true;
    } catch {
      notify("浏览器未能保存收藏，请检查存储空间");
      return false;
    }
  }
  function saveSlot(i, name) {
    const params = Object.fromEntries(voiceKeys.map((k) => [k, state[k]]));
    if (writeSlot(i, { name: name.trim() || `音色配置 ${i + 1}`, params })) {
      state.dialog = "";
      notify("已保存到收藏");
    }
  }
  function recallSlot(i) {
    const slot = state.slots[i];
    if (!slot) return;
    if (state.connected) {
      pendingRecall = slot.params;
      send("favourite", {
        state: slot.params,
        voicesPerGroup: Math.max(
          1,
          Math.floor(
            catalog.voices.length /
              new Set(catalog.voices.map((v) => v.group)).size,
          ),
        ),
      });
    } else {
      Object.assign(state, slot.params);
      notify(`已调用「${slot.name}」`);
    }
  }
  function navigate(page) {
    if (!(page in sections)) return;
    if (state.page !== page) {
      const prev = sections[state.page],
        dest = sections[page];
      if ([2, 3, 4, 5].includes(dest)) {
        if (prev === 2 || prev === 5) raw(prev, 1, [dest]);
        if (prev === 4) raw(4, 9, [dest]);
      }
      if (dest === 4) raw(4, 0, [1]);
      state.page = page;
    }
    if (location.hash !== `#${page}`) history.pushState(null, "", `#${page}`);
  }
  loadSlots();
  return {
    state,
    catalog,
    cfg,
    device,
    connectionBusy,
    connectionStatus,
    change,
    play,
    pauseLocalPlayback,
    metronomeFrame,
    seek,
    tap,
    notify,
    navigate,
    saveSlot,
    recallSlot,
    writeSlot,
    rhythm,
    song,
    record,
    meter,
    openSave(i) {
      state.saveIndex =
        i ??
        Math.max(
          0,
          state.slots.findIndex((s) => !s),
        );
      state.dialog = "save";
    },
    openConnection() {
      state.dialog = "connection";
    },
    disconnect: () => device.disconnect(),
  };
}
