const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// Firmware can use different spellings or provide voices absent from the bundled catalog.
// Match the names first; a device's program number may refer to a different instrument.
const families = [
  [/harpsi|羽管键琴|拨弦古钢琴/, 'harpsichord'],
  [/clavi|击弦古钢琴/, 'clavinet'],
  [/churchorgan|pipeorgan|教堂风琴|管风琴/, 'church_organ'],
  [/tonewheel|drawbar|拉杆风琴/, 'tonewheel_organ'],
  [/organ|风琴/, 'classic_organ'],
  [/celest|钢片琴/, 'celesta'],
  [/bell|chime|钟|铃/, 'bell'],
  [/fretlessbass|electricbass|fingerbass|pickedbass|slapbass|电贝[司斯]/, 'electric_bass'],
  [/bass|贝[司斯]|低音提琴/, 'acoustic_bass'],
  [/guitar|吉[他它]/, 'nylon_guitar'],
  [/string|violin|cello|orchestra|弦乐|提琴/, 'strings'],
  [/choir|chorus|合唱/, 'choir'],
  [/square|方波/, 'square_lead'],
  [/saw|锯齿/, 'saw_lead'],
  [/synth|pad|lead|合成/, 'synth_pad'],
  [/^ep\d*$|^epiano|^ep[\p{L}]|electricpiano|rhodes|wurlitzer|电钢琴/, 'vintage_ep'],
  [/piano|grand|钢琴|大钢琴/, 'german_grand'],
  [/keyboard|键盘/, 'clavinet'],
]

export function voiceArtworkStem(voice, available) {
  if (!voice) return undefined
  const labels = [normalize(voice.name_en), normalize(voice.name_zh)]
  const exact = labels.map(label => available.get(label)).find(Boolean)
  if (exact) return exact
  for (const names of [labels, [normalize(voice.group_en), normalize(voice.group_zh)]]) {
    const family = families.find(([pattern]) => names.some(name => pattern.test(name)))
    if (family) return family[1]
  }
  return 'german_grand'
}

export { normalize as normalizeArtworkName }
