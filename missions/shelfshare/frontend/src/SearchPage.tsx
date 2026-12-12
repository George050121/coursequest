import { useEffect, useState } from 'react'
import { searchListings, type Listing } from './api'
import { ListingCard } from './ListingCard'

const PAGE_SIZE = 20

export function SearchPage() {
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<Listing[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!submitted) return
    let cancelled = false
    searchListings(submitted, page)
      .then((result) => {
        if (!cancelled) {
          setItems(result.items)
          setError(null)
        }
      })
      .catch(() => {
        if (!cancelled) setError('Search is not available right now. Try again in a minute.')
      })
    return () => {
      cancelled = true
    }
  }, [submitted, page])

  return (
    <main>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          setSubmitted(query.trim())
          setPage(1)
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Title or course" />
        <button type="submit">Search</button>
      </form>

      {error && <p role="alert">{error}</p>}
      {items.map((listing) => (
        <ListingCard key={listing.id} listing={listing} />
      ))}

      <nav>
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>Page {page}</span>
        <button disabled={items.length < PAGE_SIZE} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </nav>
    </main>
  )
}
