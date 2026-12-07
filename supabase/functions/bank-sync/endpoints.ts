// Read-only guard: the only endpoints this client may ever call. Payment endpoints
// (/payments, /payment-*) are not reachable from this code, on top of the app itself
// being registered for AIS only.
const ALLOWED_ENDPOINTS: Array<[string, RegExp]> = [
  ['POST', /^\/auth$/],
  ['POST', /^\/sessions$/],
  ['DELETE', /^\/sessions\/[\w-]+$/],
  ['GET', /^\/accounts\/[\w-]+\/transactions(\?.*)?$/],
]

export function isAllowedEndpoint(method: string, path: string): boolean {
  return ALLOWED_ENDPOINTS.some(([m, pattern]) => m === method && pattern.test(path))
}
