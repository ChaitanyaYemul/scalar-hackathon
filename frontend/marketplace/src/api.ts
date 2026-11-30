export type Point = { lat: number; lng: number }
export type Filters = { category: string; area: string; location: Point | null; available: boolean; budget: number | null; sort: string }
export type Listing = {
  id: string; name: string; category: string; area: string; price: number;
  description: string; available: boolean; demo: boolean; distance: number | null
}
export type ServiceRequest = {
  id: string; customer_name: string; provider_name: string; job: string;
  status: 'requested' | 'accepted' | 'declined' | 'cancelled'; created: string; demo: boolean
}

const storageKey = 'nearby-help-profile'
export function randomId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
let localProfile = localStorage.getItem(storageKey)
if (!localProfile) {
  localProfile = randomId()
  localStorage.setItem(storageKey, localProfile)
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      method,
      headers: { 'X-Local-Profile': localProfile ?? '', ...(body === undefined ? {} : {
        'Content-Type': body instanceof Blob ? body.type : 'application/json',
      }) },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(path === '/assistant' ? 100000 : 25000),
    })
  } catch {
    throw new Error('Could not reach Nearby Help. Check your connection and retry.')
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : 'Check the details and try again.')
  return payload as T
}
