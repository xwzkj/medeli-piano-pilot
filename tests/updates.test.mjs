import test from 'node:test'
import assert from 'node:assert/strict'
import { compareVersions, normalizeRelease, checkForUpdates } from '../src/updates.js'
const data = { tag_name: 'v0.2.0', name: '更新', body: '# 日志\n修复连接', html_url: 'https://github.com/xwzkj/medeli-piano-pilot/releases/tag/v0.2.0' }
test('compares numeric release versions rather than strings', () => {
  assert.equal(compareVersions('v0.10.0', '0.2.0'), 1)
  assert.equal(compareVersions('0.1.0', '0.1.0'), 0)
  assert.equal(compareVersions('0.1.0', '1.0.0'), -1)
  assert.throws(() => compareVersions('v0.2.0-beta', '0.1.0'))
})
test('normalizes release notes and rejects unsafe or nonstable releases', () => {
  assert.equal(normalizeRelease(data, '0.1.0').notes, data.body)
  assert.equal(normalizeRelease(data, '0.1.0').newer, true)
  assert.equal(normalizeRelease(data, '0.2.0').newer, false)
  assert.throws(() => normalizeRelease({ ...data, prerelease:true }, '0.1.0'))
  assert.throws(() => normalizeRelease({ ...data, html_url:'https://example.com/download' }, '0.1.0'))
  assert.match(normalizeRelease({ ...data, body:null }, '0.1.0').notes, /未提供/)
})
test('web fetch handles release, no publication and throttling', async () => {
  assert.equal((await checkForUpdates('0.1.0', { bridge:null, fetcher:async () => ({ok:true,json:async()=>data}) })).version, 'v0.2.0')
  for (const [status, error] of [[404, 'no-release'], [403, 'rate-limit'], [500, 'network']]) {
    await assert.rejects(checkForUpdates('0.1.0', {bridge:null,fetcher:async()=>({ok:false,status})}), new RegExp(error))
  }
})
test('Android asynchronous check resolves matching callback without a blocking request', async () => {
  const bridge = { checkForUpdatesAsync(id) {
    queueMicrotask(() => globalThis.__pianoPilotUpdateResult({ id, release:data }))
  }, checkForUpdates() { throw new Error('must not block') } }
  assert.equal((await checkForUpdates('0.1.0', {bridge})).newer, true)
})

test('Android bridge returns release and errors without browser networking', async () => {
  assert.equal((await checkForUpdates('0.1.0', {bridge:{checkForUpdates:()=>JSON.stringify(data)}})).newer, true)
  await assert.rejects(checkForUpdates('0.1.0', {bridge:{checkForUpdates:()=>' {"error":"no-release"}'}}), /no-release/)
})
