export type Listing = {
  id: number
  seller_id: number
  title: string
  course_code: string
  price_cents: number
  book_condition: 'new' | 'good' | 'worn'
  created_at: string
}

export type SearchPage = { page: number; items: Listing[] }

export class ApiError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, { credentials: 'include', ...init })
  if (!response.ok) {
    throw new ApiError(response.status)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

export function searchListings(q: string, page: number): Promise<SearchPage> {
  const params = new URLSearchParams({ q, page: String(page) })
  return request<SearchPage>(`/search?${params}`)
}

export function getListing(id: number): Promise<Listing> {
  return request<Listing>(`/listings/${id}`)
}

export function saveListing(id: number): Promise<{ listing_id: number; saved: true }> {
  return request(`/listings/${id}/save`, { method: 'POST' })
}

export function unsaveListing(id: number): Promise<void> {
  return request<void>(`/listings/${id}/save`, { method: 'DELETE' })
}

export function getSavedListings(): Promise<{ items: Listing[] }> {
  return request<{ items: Listing[] }>('/saved')
}
