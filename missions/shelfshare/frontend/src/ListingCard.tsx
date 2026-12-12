import type { Listing } from './api'

const CONDITION_LABEL: Record<Listing['book_condition'], string> = {
  new: 'Like new',
  good: 'Good',
  worn: 'Worn',
}

export function ListingCard({ listing }: { listing: Listing }) {
  return (
    <article className="listing-card">
      <h3>{listing.title}</h3>
      {listing.course_code && <p className="course">{listing.course_code}</p>}
      <p>
        ${(listing.price_cents / 100).toFixed(2)} · {CONDITION_LABEL[listing.book_condition]}
      </p>
    </article>
  )
}
