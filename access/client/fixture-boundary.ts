import {recoveryHoldFetch} from '../store/recovery-hold-gateway.ts'

// This candidate has no hosted configuration mode. Its eventual deployment
// configuration must be reviewed in the separately approved cutover.
export const CLIENT_FIXTURE_ORIGIN = 'http://127.0.0.1:54321'
export function assertClientFixture() {
  if (typeof location === 'undefined' || location.protocol !== 'http:' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ||
      !location.port || new URL(location.href).username || new URL(location.href).password) {
    throw Error('This Roadmap review candidate runs only on a local test server.')
  }
}
export async function clientFixtureFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  assertClientFixture()
  const url = new URL(input instanceof Request ? input.url : String(input), location.href)
  if (url.origin !== CLIENT_FIXTURE_ORIGIN || url.username || url.password ||
      !/^\/(?:auth|rest)\/v1(?:\/|$)/.test(url.pathname)) {
    throw Error('This Roadmap review candidate accepts only its disposable local test service.')
  }
  // A local 307/308 must not forward an action body to another service.
  return recoveryHoldFetch(input, {...init, cache: 'no-store', redirect: 'error'})
}
