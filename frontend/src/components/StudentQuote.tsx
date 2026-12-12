// The only way the app renders <mark>. A highlight tells the reader "the student wrote exactly
// this", so pass only words that passed the server's word-for-word quote check. Never use it
// for a paraphrase, for AI text or for anything the student did not write. The quotation marks
// come from <q> and sit outside the highlight.
export default function StudentQuote({ children }: { children: string }) {
  return (
    <q className="voice">
      <mark>{children}</mark>
    </q>
  )
}
