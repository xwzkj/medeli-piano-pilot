import * as MidiPackage from "@tonejs/midi";
import { assetUrl } from "./assets.js";
import { quarterFrame } from "./beat-clock.js";
import { PianoSynth } from "./piano-synth/bundle.js";
import { createPianoScore, pianoStateAt } from "./piano-score.js";
const { Midi } = MidiPackage.default ?? MidiPackage;
const SONG_OUTPUT_GAIN = 0.75;

export function createAudio(onBeat, onSongTime, onSongEnd) {
  let ctx, rhythmGain, songGain, clicks, metroClock, metroAnchor, songClock;
  let score, cursor = 0, startTime = 0, origin = 0, rate = 1, request = 0;
  let piano, pianoLoading;
  const pendingClicks = [];
  const metroSources = new Set();
  function audibleTime() {
    // Keep the display on the scheduling clock, including during startup and
    // on WebViews that report stalled or discontinuous output timestamps.
    return Math.max(0, ctx.currentTime - (ctx.baseLatency ?? 0) - (ctx.outputLatency ?? 0));
  }
  async function activate() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "interactive" });
      rhythmGain = ctx.createGain();
      rhythmGain.connect(ctx.destination);
      songGain = ctx.createGain();
      songGain.gain.value = SONG_OUTPUT_GAIN;
      songGain.connect(ctx.destination);
    }
    if (ctx.state !== "running") await ctx.resume();
  }
  async function getPiano() {
    pianoLoading ??= PianoSynth.create({ context: ctx, destination: songGain, volume: 1 })
      .then(value => (piano = value))
      .catch(error => { pianoLoading = null; throw error; });
    return pianoLoading;
  }
  async function getFile(path) {
    const res = await fetch(assetUrl(path));
    if (!res.ok) throw new Error("无法读取音频文件，请检查站点资源。");
    return res.arrayBuffer();
  }
  function volume(kind, v, max = 10) {
    const gain = kind === "song" ? songGain : rhythmGain;
    if (gain) {
      const normalized = Math.min(1, Math.max(0, v / Math.max(1, max)));
      gain.gain.setTargetAtTime(kind === "song" ? SONG_OUTPUT_GAIN * normalized : normalized, ctx.currentTime, 0.025);
    }
  }
  function stopMetro() {
    clearInterval(metroClock);
    metroClock = null;
    metroAnchor = null;
    pendingClicks.length = 0;
    for (const source of metroSources) source.stop();
    metroSources.clear();
  }
  function updateAudibleBeat(now) {
    let latest;
    while (pendingClicks.length && pendingClicks[0].start <= now) {
      latest = pendingClicks.shift();
    }
    if (latest) {
      metroAnchor = latest;
      onBeat(latest.beat, latest.bar);
    }
  }
  async function metro(settings) {
    const token = ++request;
    await activate();
    clicks ??= Promise.all(["click1", "click2"].map(async name => ctx.decodeAudioData(await getFile(`audio/${name}.wav`))))
      .catch(e => { clicks = null; throw e; });
    const samples = await clicks;
    if (token !== request) return;
    stopMetro();
    let next = ctx.currentTime + 0.018, beat = 0, bar = 1, quarterPosition = 0;
    const run = () => {
      updateAudibleBeat(audibleTime());
      const now = ctx.currentTime;
      if (now + 0.032 < next) return;
      const { bpm, beats, denominator, level, max } = settings();
      // Offline rhythms also use quarter-note BPM; the meter's denominator
      // determines the length of each displayed/audible beat.
      const quarter = 60 / bpm;
      const beatLength = 4 / (denominator || 4);
      const interval = quarter * beatLength;
      const when = Math.max(next, now + 0.006);
      beat %= beats;
      volume("rhythm", level, max);
      const src = ctx.createBufferSource();
      src.buffer = samples[beat ? 1 : 0];
      src.connect(rhythmGain);
      metroSources.add(src);
      src.onended = () => { metroSources.delete(src); src.disconnect(); };
      src.start(when);
      next = when + interval;
      pendingClicks.push({ start: when, beat, bar, quarter, quarterPosition });
      quarterPosition = (quarterPosition + beatLength) % 2;
      beat = (beat + 1) % beats;
      if (beat === 0) bar++;
    };
    run();
    metroClock = setInterval(run, 10);
  }
  function silence() {
    clearInterval(songClock);
    songClock = null;
    piano?.panic();
  }
  function playEvent(event, when) {
    if (event.type === "on") piano.noteOn(event.midi, event.velocity, when);
    else if (event.type === "off") piano.noteOff(event.midi, when);
    else piano.setPedal(event.value, when);
  }
  const position = () => Math.min(score?.duration ?? 0, origin + (songClock ? (ctx.currentTime - startTime) * rate : 0));
  function schedule(seconds) {
    silence();
    origin = Math.max(0, seconds);
    startTime = ctx.currentTime;
    const state = pianoStateAt(score, origin);
    cursor = state.cursor;
    piano.setPedal(state.pedal, startTime);
    for (const note of state.held) {
      const age = Math.max(0, origin - note.time);
      piano.noteOn(note.midi, note.velocity * Math.exp(-age / 5), startTime);
      if (note.released) piano.noteOff(note.midi, startTime + 0.005);
    }
    function run() {
      const pos = position(), limit = pos + 0.12 * rate;
      while (cursor < score.events.length && score.events[cursor].time < limit) {
        const event = score.events[cursor++];
        playEvent(event, startTime + Math.max(0, (event.time - origin) / rate));
      }
      onSongTime(pos, score.duration);
      if (pos >= score.duration) {
        silence(); origin = 0; onSongEnd();
      }
    }
    songClock = setInterval(run, 30);
    run();
  }
  async function song(index, settings) {
    const token = ++request;
    await activate();
    if (token !== request) return;
    if (score?.id !== index) {
      const midi = new Midi(await getFile(`midi/D${String(index).padStart(3, "0")}.mid`));
      if (token !== request) return;
      score = createPianoScore(midi, index);
    }
    if (token !== request) return;
    await getPiano();
    if (token !== request) return;
    const { seconds, bpm, level, max } = settings(score.duration);
    rate = bpm / score.bpm;
    volume("song", level, max);
    schedule(seconds >= score.duration ? 0 : seconds);
  }
  return {
    metro,
    metroFrame() {
      if (!metroClock) return null;
      const now = audibleTime();
      updateAudibleBeat(now);
      if (!metroAnchor) return null;
      const { start, quarter, quarterPosition } = metroAnchor;
      return quarterFrame(now, start, quarter, quarterPosition);
    },
    song,
    volume,
    seek(seconds) { if (songClock) schedule(seconds); },
    songRate(bpm) {
      if (songClock) { const p = position(); rate = bpm / score.bpm; schedule(p); }
    },
    stop() { request++; stopMetro(); silence(); origin = 0; },
  };
}
