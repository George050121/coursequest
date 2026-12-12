// Words that would hint at how M1 to M3 are solved (the answers are in docs/mockups/html). The
// home page and the demo video are public and the missions are graded, so neither uses any of
// them. App.test.tsx and demo.test.tsx check against this list.
export const spoilers = [
  // Paging (M2).
  /\boffsets?\b/i,
  /\b(?:[01]|zero|one)-based\b/i,
  /\boff[\s-]by[\s-]one\b/i,
  /\brow 21\b/i,
  /\b21\s*(?:\.\.|–|-|to)\s*40\b/,
  /\bfirst 20\b/i,
  /\(page\s*-\s*1\)|\bpage\s*\*\s*size\b/i,
  /\bLIMIT\b/,
  /\bcursor\b/i,
  // Ordering (M2).
  /\border by\b/i,
  /\btie-?break/i,
  /\b(?:stable|row|result) order\b/i,
  /\b(?:non-?)?deterministic\b/i,
  /\bcreated_at\b/i,
  // Saving twice (M1).
  /\bunique (?:key|constraint|index)\b/i,
  /\bidempoten/i,
  // Search speed (M3).
  /\b(?:re)?index(?:es|ed|ing)?\b/i,
  /\bindices\b/i,
  /\bb-?tree\b/i,
  /\bwildcards?\b/i,
  /\bLIKE\b/,
  /\blike\s+'%/i,
  /\bfull[\s-]?text\b/i,
  /\bEXPLAIN\b/,
  /\btable scan\b/i,
  /\bp9[59]\b/i,
  /\bcach(?:e|es|ed|ing)\b/i,
  /\bttl\b/i,
  /\btime[\s-]to[\s-]live\b/i,
  /\bstale(?:ness)?\b/i,
  /\bredis\b/i,
  /\bmemcache/i,
  /\belastic ?search\b/i,
  /\binvalidat/i,
  // Log lines with ids, as in the M2 logs.
  /\b(?:DEBUG|INFO|WARN|WARNING|ERROR)\b/,
  /\bids?=/i,
]

// Characters the copy never uses, however they are written (an escape, an entity, an ASCII arrow).
export const bannedCharacters =
  /(?![©®™])\p{Extended_Pictographic}|[←-⇿➔-➿⟰-⟿⤀-⥿⬀-⯿\u{1F800}-\u{1F8FF}]|->|=>|[·•‧∙⋅・]|[—―⸺⸻]/u
