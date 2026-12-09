export const RELEASES_URL = 'https://github.com/xwzkj/medeli-piano-pilot/releases'
export const RELEASE_API = 'https://api.github.com/repos/xwzkj/medeli-piano-pilot/releases/latest'

export function compareVersions(left, right) {
  const parse = value => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value)
  const a = parse(left), b = parse(right)
  if (!a || !b) throw new Error('invalid-version')
  for (let i = 1; i <= 3; i++) {
    const difference = Number(a[i]) - Number(b[i])
    if (difference) return Math.sign(difference)
  }
  return 0
}

export function normalizeRelease(data, currentVersion) {
  if (data.error) throw new Error(data.error)
  if (data.draft || data.prerelease) throw new Error('invalid-release')
  const newer = compareVersions(data.tag_name, currentVersion) > 0
  const url = new URL(data.html_url)
  if (url.origin !== 'https://github.com' || url.username || url.password ||
      !url.pathname.startsWith('/xwzkj/medeli-piano-pilot/releases/tag/')) throw new Error('invalid-release')
  return { version: data.tag_name, title: data.name || data.tag_name,
    notes: typeof data.body === 'string' && data.body.trim() ? data.body : '此版本未提供更新说明。',
    url: url.href, newer }
}

let nativeRequestId = 0
const nativeRequests = new Map()
function checkNative(bridge) {
  return new Promise((resolve, reject) => {
    const id = `update-${++nativeRequestId}`
    globalThis.__pianoPilotUpdateResult = result => {
      nativeRequests.get(result.id)?.(result.release)
    }
    const timeout = setTimeout(() => {
      nativeRequests.delete(id)
      reject(new Error('network'))
    }, 25000)
    nativeRequests.set(id, data => {
      clearTimeout(timeout)
      nativeRequests.delete(id)
      resolve(data)
    })
    try { bridge.checkForUpdatesAsync(id) }
    catch (error) {
      clearTimeout(timeout)
      nativeRequests.delete(id)
      reject(error)
    }
  })
}

export async function checkForUpdates(currentVersion, { bridge = globalThis.PianoPilotAndroid, fetcher = globalThis.fetch } = {}) {
  let data
  if (bridge?.checkForUpdatesAsync) {
    data = await checkNative(bridge)
  } else if (bridge?.checkForUpdates) {
    // Allow Vue to paint the pending state before entering the synchronous native bridge.
    await new Promise(resolve => setTimeout(resolve, 30))
    data = JSON.parse(bridge.checkForUpdates())
  } else {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      const response = await fetcher(RELEASE_API, {
        headers: { Accept: 'application/vnd.github+json' }, signal: controller.signal, cache: 'no-store',
      })
      if (response.status === 404) throw new Error('no-release')
      if (!response.ok) throw new Error(response.status === 403 || response.status === 429 ? 'rate-limit' : 'network')
      data = await response.json()
    } finally { clearTimeout(timeout) }
  }
  return normalizeRelease(data, currentVersion)
}
