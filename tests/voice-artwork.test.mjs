import { readdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeArtworkName, voiceArtworkStem } from '../src/pages/editors/voiceArtwork.js'

const files = await readdir(new URL('../src/pages/editors/artwork/', import.meta.url))
const stems = files.filter(file => file.endsWith('.webp')).map(file => file.slice(0, -5))
const available = new Map(stems.map(stem => [normalizeArtworkName(stem), stem]))

test('内置音色仍保留各自的配图', async () => {
  const catalog = JSON.parse(await readFile(new URL('../src/data/catalog.json', import.meta.url), 'utf8'))
  assert.equal(catalog.voices.length, 25)
  assert.equal(new Set(catalog.voices.map(voice => voiceArtworkStem(voice, available))).size, 25)
})

test('设备音色按名称和分类配图，避免将设备编号当作内置编号', () => {
  assert.equal(voiceArtworkStem({ id: 1, name_en: ' Electric-Bass ' }, available), 'electric_bass')
  assert.equal(voiceArtworkStem({ id: 2, name_en: 'Custom 01', name_zh: '室内弦乐' }, available), 'strings')
  assert.equal(voiceArtworkStem({ id: 3, name_en: 'Custom 02', group_en: 'EP' }, available), 'vintage_ep')
  assert.ok(stems.includes(voiceArtworkStem({ id: 16300, name_en: 'Custom 03' }, available)))
  assert.equal(voiceArtworkStem(null, available), undefined)
})
