import { nb } from '../home/content'

// Numbers and lists as the promotion rule and the scores show them (screens 2, 6 and 8).

export const outOf5 = `out${nb}of${nb}5`

/** A score as the review shows it: whole numbers as they are, others to one decimal place. */
export const score = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))

/** "M1, M2 and M3" */
export function listKeys(keys: readonly string[]) {
  return keys.length < 2 ? keys.join('') : `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`
}
