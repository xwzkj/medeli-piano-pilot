import { reactive } from 'vue'
import { checkForUpdates } from './updates.js'

export const updateKey = Symbol('app-updates')

// Owned by the app shell so navigation, the badge and About always share one result.
export function createUpdateState(version, checker = checkForUpdates) {
  const state = reactive({ pending: false, release: null, error: '', checked: false })
  let request = null
  let lastCheck = 0
  function check() {
    if (request) return request
    state.pending = true
    state.error = ''
    request = Promise.resolve().then(() => checker(version)).then(result => {
      state.release = result
    }).catch(error => {
      state.error = error.message || 'network'
      if (state.error === 'no-release') state.release = null
    }).finally(() => {
      state.pending = false
      state.checked = true
      lastCheck = Date.now()
      request = null
    })
    return request
  }
  function refresh() {
    if (!state.checked || Date.now() - lastCheck >= 60 * 60 * 1000) return check()
    return Promise.resolve()
  }
  return { version, state, check, refresh }
}
