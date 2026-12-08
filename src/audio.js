import * as MidiPackage from "@tonejs/midi";
import { assetUrl } from "./assets.js";
const { Midi } = MidiPackage.default ?? MidiPackage;

export function createAudio(onBeat, onSongTime, onSongEnd) {
  let ctx,
    rhythmGain,
    songGain,
    clicks,
    metroClock,
    metroAnchor,
    songClock,
    beat = 0;
  let score,
    cursor = 0,
    startTime = 0,
    origin = 0,
    rate = 1,
    request = 0;
  const voices = new Set();
  const pendingClicks = [];
  const metroSources = new Set();
  function audibleTime() {
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.contextTime > 0 && stamp.performanceTime > 0) {
      return Math.min(ctx.currentTime, stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000);
    }
    return Math.max(0, ctx.currentTime - (ctx.baseLatency ?? 0) - (ctx.outputLatency ?? 0));
  }
  async function activate() {
    if (!ctx) {
      ctx = new AudioContext();
      rhythmGain = ctx.createGain();
      rhythmGain.connect(ctx.destination);
      songGain = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      songGain.connect(limiter);
      limiter.connect(ctx.destination);
    }
    if (ctx.state !== "running") await ctx.resume();
  }
  async function getFile(path) {
    const res = await fetch(assetUrl(path));
    if (!res.ok) throw new Error("无法读取音频文件，请检查站点资源。");
    return res.arrayBuffer();
  }
  function volume(kind, v, max = 10) {
    const gain = kind === "song" ? songGain : rhythmGain;
    if (gain)
      gain.gain.setTargetAtTime(v / Math.max(1, max), ctx.currentTime, 0.008);
  }
  function stopMetro() {
    clearInterval(metroClock);
    metroClock = null;
    metroAnchor = null;
    pendingClicks.length = 0;
    for (const source of metroSources) source.stop();
    metroSources.clear();
    beat = 0;
  }
  function updateAudibleBeat(now) {
    while (pendingClicks.length && pendingClicks[0].start <= now) {
      metroAnchor = pendingClicks.shift();
      onBeat(metroAnchor.beat);
    }
  }
  async function metro(settings) {
    const token = ++request;
    await activate();
    clicks ??= Promise.all(
      ["click1", "click2"].map(async (name) =>
        ctx.decodeAudioData(await getFile(`audio/${name}.wav`)),
      ),
    ).catch((e) => {
      clicks = null;
      throw e;
    });
    const samples = await clicks;
    if (token !== request) return;
    stopMetro();
    let next = ctx.currentTime + 0.018;
    let side = 1;
    const run = () => {
      updateAudibleBeat(audibleTime());
      const now = ctx.currentTime;
      if (now + 0.032 < next) return;
      const { bpm, beats, denominator, level, max } = settings();
      const interval = ((60 / bpm) * 4) / denominator;
      const when = Math.max(next, now + 0.006);
      beat %= beats;
      volume("rhythm", level, max);
      const src = ctx.createBufferSource();
      src.buffer = samples[beat ? 1 : 0];
      src.connect(rhythmGain);
      metroSources.add(src);
      src.onended = () => {
        metroSources.delete(src);
        src.disconnect();
      };
      src.start(when);
      next = when + interval;
      pendingClicks.push({ start: when, end: next, side, beat });
      side = -side;
      beat = (beat + 1) % beats;
    };
    run();
    metroClock = setInterval(run, 10);
  }
  function silence() {
    clearInterval(songClock);
    songClock = null;
    for (const osc of voices) {
      try {
        osc.stop();
      } catch {}
    }
    voices.clear();
  }
  function playNote(note, when, duration) {
    const frequency = 440 * 2 ** ((note.midi - 69) / 12);
    const env = ctx.createGain();
    env.connect(songGain);
    const peak = 0.16 * note.velocity;
    const release = Math.max(0.06, Math.min(3, duration));
    env.gain.setValueAtTime(0.00001, when);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), when + 0.006);
    env.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * 0.24),
      when + Math.min(0.5, release),
    );
    env.gain.exponentialRampToValueAtTime(0.00001, when + release + 0.15);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = frequency;
    osc.connect(env);
    voices.add(osc);
    osc.onended = () => {
      voices.delete(osc);
      osc.disconnect();
      env.disconnect();
    };
    osc.start(when);
    osc.stop(when + release + 0.16);
  }
  const position = () =>
    Math.min(
      score?.duration ?? 0,
      origin + (songClock ? (ctx.currentTime - startTime) * rate : 0),
    );
  function schedule(seconds) {
    silence();
    origin = Math.max(0, seconds);
    startTime = ctx.currentTime;
    let lo = 0,
      hi = score.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (score.notes[mid].time < origin) lo = mid + 1;
      else hi = mid;
    }
    cursor = lo;
    function run() {
      const pos = position();
      const limit = pos + 0.12 * rate;
      while (cursor < score.notes.length && score.notes[cursor].time < limit) {
        const n = score.notes[cursor++];
        if (n.time + n.duration < pos) continue;
        playNote(
          n,
          ctx.currentTime + Math.max(0, (n.time - pos) / rate),
          n.duration / rate,
        );
      }
      onSongTime(pos, score.duration);
      if (pos >= score.duration) {
        silence();
        origin = 0;
        onSongEnd();
      }
    }
    songClock = setInterval(run, 30);
    run();
  }
  async function song(index, seconds, bpm, level, max) {
    const token = ++request;
    await activate();
    if (score?.id !== index) {
      const midi = new Midi(
        await getFile(`midi/D${String(index).padStart(3, "0")}.mid`),
      );
      if (token !== request) return;
      score = {
        id: index,
        notes: midi.tracks
          .flatMap((t) => t.notes)
          .sort((a, b) => a.time - b.time),
        duration: midi.duration,
        bpm: midi.header.tempos[0]?.bpm || 120,
      };
    }
    if (token !== request) return;
    rate = bpm / score.bpm;
    volume("song", level, max);
    schedule(Math.min(seconds, Math.max(0, score.duration - 0.01)));
  }
  return {
    metro,
    metroFrame() {
      if (!metroClock) return null;
      const now = audibleTime();
      const active = pendingClicks.findLast(click => click.start <= now) ?? metroAnchor;
      return active && { now, ...active };
    },
    song,
    volume,
    seek(seconds) {
      if (songClock) schedule(seconds);
    },
    songRate(bpm) {
      if (songClock) {
        const p = position();
        rate = bpm / score.bpm;
        schedule(p);
      }
    },
    stop() {
      request++;
      stopMetro();
      silence();
      origin = 0;
    },
  };
}
