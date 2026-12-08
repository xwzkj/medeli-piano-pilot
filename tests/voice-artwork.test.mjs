import { readdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseTable } from '../src/device/tables.js'
import { voiceArtworkStem } from '../src/pages/editors/voiceArtwork.js'

const editor = new URL('../src/pages/editors/', import.meta.url)
const aliases = JSON.parse(await readFile(new URL('voiceArtworkAliases.json', editor), 'utf8'))
const files = await readdir(new URL('artwork/', editor))
const stems = new Set(files.filter(file => file.endsWith('.webp')).map(file => file.slice(0, -5)))

const resolve = voice => {
  const stem = voiceArtworkStem(voice, aliases)
  return stems.has(stem) ? stem : undefined
}

test('原包用英文名查找资源，保留每个分隔字符的位置', () => {
  const key = name_en => voiceArtworkStem({ name_en }, {})
  assert.equal(key(' Piano & EP '), 'piano___ep')
  assert.equal(key('Harpsichord 8+4'), 'harpsichord_8_4')
  assert.equal(key('A.B-C\tD'), 'a_b_c_d')
  assert.equal(resolve({ id: 1, name_en: 'Custom 01', name_zh: '德国三角钢琴', group_en: 'Piano' }), undefined)
  assert.equal(resolve(null), undefined)
})

test('默认 25 个音色保留各自的配图', async () => {
  const catalog = JSON.parse(await readFile(new URL('../src/data/catalog.json', import.meta.url), 'utf8'))
  assert.equal(catalog.voices.length, 25)
  const artwork = catalog.voices.map(resolve)
  assert.ok(artwork.every(Boolean))
  assert.equal(new Set(artwork).size, 25)
})

test('蓝牙实机读取的 SPC220 目录 35 项均能按原包资源键配图', async () => {
  const voices = parseTable('voices', await readFile(new URL('./fixtures/spc220-voices.txt', import.meta.url)))
  const index = await readFile(new URL('../docs/catalog/ui-media.csv', import.meta.url), 'utf8')
  const archive = new Map(index.split(/\r?\n/).flatMap(line => {
    const [resource, , , sha] = line.split(',')
    const prefix = 'mipmap/voice_'
    return resource.startsWith(prefix) ? [[resource.slice(prefix.length), sha]] : []
  }))
  assert.equal(voices.length, 35)
  for (const voice of voices) {
    const apkKey = voiceArtworkStem(voice, {})
    const localStem = resolve(voice)
    assert.ok(localStem, voice.name_en)
    assert.ok(archive.has(apkKey), apkKey)
    assert.equal(archive.get(localStem), archive.get(apkKey), voice.name_en)
  }
  assert.equal(resolve(voices[0]), 'concert_full_x_grand')
  assert.equal(resolve(voices[5]), 'piano___ep')
  assert.equal(resolve(voices[28]), 'cool_vibraphone')
})
