import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import MidiPackage from '@tonejs/midi'

const catalog = JSON.parse(await readFile(new URL('../src/data/catalog.json', import.meta.url), 'utf8'))

test('离线节奏和音色目录保留原始编号与分组', () => {
  for (const [key, total, groups] of [['voices', 25, 5], ['rhythms', 50, 11]]) {
    assert.equal(catalog[key].length, total)
    assert.deepEqual(catalog[key].map(x => x.id), Array.from({length:total}, (_, i) => i+1))
    assert.equal(new Set(catalog[key].map(x => x.groupIndex)).size, groups)
  }
})

test('100 首歌曲按速度索引使用自己的 MIDI 序列、时长与节奏', async () => {
  assert.equal(catalog.songs.length, 100)
  assert.equal(catalog.songs[0].tempo_idx, 10)
  assert.equal(catalog.songs[1].tempo_idx, 1)
  for (const song of catalog.songs) {
    const filename = `D${String(song.tempo_idx).padStart(3,'0')}.mid`
    assert.equal(song.midi_by_tempo_idx, `assets/midi/${filename}`)
    const midi = new MidiPackage.Midi(await readFile(new URL(`../public/midi/${filename}`, import.meta.url)))
    assert.ok(midi.tracks.some(t => t.notes.length))
    assert.ok(song.localDuration > 0 && song.localBpm > 0)
    assert.equal(midi.header.ppq > 0, true)
    const record = catalog.tempos.find(t => t.tempo_idx===song.tempo_idx)
    assert.ok(record.duration_s > 0 && record.total_ticks > 0)
  }
})
