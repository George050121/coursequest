import { useState } from 'react'
import { ApiError, saveListing, type Listing } from './api'

const CONDITION_LABEL: Record<Listing['book_condition'], string> = {
  new: 'Like new',
  good: 'Good',
  worn: 'Worn',
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export function ListingCard({ listing }: { listing: Listing }) {
  const [saveState, setSaveState] = useState<SaveState>('idle')

  async function handleSave() {
    setSaveState('saving')
    try {
      await saveListing(listing.id)
      setSaveState('saved')
    } catch (error) {
      // 409: it was already saved (for example in another tab), so the end state is the same.
      setSaveState(error instanceof ApiError && error.status === 409 ? 'saved' : 'error')
    }
  }

  return (
    <article className="listing-card">
      <h3>{listing.title}</h3>
      {listing.course_code && <p className="course">{listing.course_code}</p>}
      <p>
        ${(listing.price_cents / 100).toFixed(2)} · {CONDITION_LABEL[listing.book_condition]}
      </p>
      <button onClick={handleSave} disabled={saveState === 'saving' || saveState === 'saved'}>
        {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Save'}
      </button>
      {saveState === 'error' && <p role="alert">Could not save this listing. Try again.</p>}
    </article>
  )
}
