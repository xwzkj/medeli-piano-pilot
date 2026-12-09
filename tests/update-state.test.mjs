import test from 'node:test'
import assert from 'node:assert/strict'
import { createUpdateState } from '../src/update-state.js'

test('shell and About share one in-flight check and retain update on transient failure', async () => {
  let finish, calls = 0
  const updates = createUpdateState('0.1.0', () => {
    calls++
    return new Promise(resolve => { finish = resolve })
  })
  const first = updates.check()
  assert.equal(updates.state.pending, true)
  assert.equal(updates.check(), first)
  await Promise.resolve()
  assert.equal(calls, 1)
  finish({ version: 'v0.2.0', newer: true, notes: '更新说明' })
  await first
  assert.equal(updates.state.release.newer, true)
  assert.equal(updates.state.checked, true)
  await updates.refresh()
  assert.equal(calls, 1)
})

test('manual retry updates shared result and network failures keep known update', async () => {
  let mode = 'new'
  const updates = createUpdateState('0.1.0', async () => {
    if (mode === 'network' || mode === 'no-release') throw new Error(mode)
    return { newer: mode === 'new', version: 'v0.2.0' }
  })
  await updates.check()
  mode = 'network'
  await updates.check()
  assert.equal(updates.state.error, 'network')
  assert.equal(updates.state.release.newer, true)
  assert.equal(updates.state.pending, false)
  mode = 'current'
  await updates.check()
  assert.equal(updates.state.release.newer, false)
  assert.equal(updates.state.error, '')
  mode = 'no-release'
  await updates.check()
  assert.equal(updates.state.release, null)
})
