import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { indentOnInput, syntaxHighlighting, type LanguageSupport } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { EditorState, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'
import { useEffect, useRef, type RefObject } from 'react'

// The code editor (CodeMirror 6, docs/spec.md). One view, and one editor state per file, so a
// file keeps its text, undo history and cursor when the student switches tabs. The workspace
// keeps the states (statesRef), because this component unmounts whenever the workspace shows
// something else: the ticket, the pull request, the design review or a file still loading.
// Syntax colours come from workspace.css through CodeMirror's tok-* classes, so they use the
// --syntax-* tokens in every appearance.

function language(path: string): LanguageSupport | null {
  if (path.endsWith('.py')) return python()
  if (path.endsWith('.tsx')) return javascript({ typescript: true, jsx: true })
  if (path.endsWith('.ts')) return javascript({ typescript: true })
  if (path.endsWith('.js') || path.endsWith('.jsx')) return javascript({ jsx: true })
  if (path.endsWith('.sql')) return sql()
  if (path.endsWith('.md')) return markdown()
  return null
}

type Props = {
  path: string
  /** The content when the file was loaded; later edits live in the editor. */
  initial: string
  readOnly: boolean
  /** Each file's editor state, kept by the workspace so that it outlives this component. A
   * restored state still calls the handlers of the editor that made it, so the workspace's
   * onChange and onSave must stay the same functions for the attempt (useCallback). */
  statesRef: RefObject<Map<string, EditorState>>
  onChange: (path: string, content: string) => void
  onSave: () => void
}

export default function CodeEditor({ path, initial, readOnly, statesRef, onChange, onSave }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const shown = useRef<string | null>(null)
  const handlers = useRef({ onChange, onSave })

  useEffect(() => {
    handlers.current = { onChange, onSave }
  }, [onChange, onSave])

  useEffect(() => {
    const editor = new EditorView({ parent: host.current! })
    const saved = statesRef.current // the workspace's map, which outlives this view
    view.current = editor
    return () => {
      // Keep the file's state for the next view: React runs this twice in development, and the
      // workspace unmounts the editor whenever it shows a tab that is not a file.
      if (shown.current) saved.set(shown.current, editor.state)
      shown.current = null
      editor.destroy()
      view.current = null
    }
  }, [statesRef])

  useEffect(() => {
    const editor = view.current
    if (!editor) return
    if (shown.current) statesRef.current.set(shown.current, editor.state)
    let state = statesRef.current.get(path)
    if (!state) {
      const extensions: Extension[] = [
        lineNumbers(),
        history(),
        drawSelection(),
        indentOnInput(),
        search({ top: true }),
        highlightSelectionMatches(),
        syntaxHighlighting(classHighlighter),
        EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly),
        EditorState.tabSize.of(4),
        EditorView.contentAttributes.of({
          'aria-label': readOnly ? `${path}, read-only` : path,
          'aria-describedby': 'editor-keys',
        }),
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              handlers.current.onSave()
              return true
            },
          },
          ...searchKeymap,
          ...historyKeymap,
          ...defaultKeymap,
          // Tab indents, as Python needs. Escape, then Tab, leaves the editor (CodeMirror's
          // own way out, which the note under the editor explains).
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) handlers.current.onChange(path, update.state.doc.toString())
        }),
      ]
      const support = language(path)
      if (support) extensions.push(support)
      state = EditorState.create({ doc: initial, extensions })
    }
    editor.setState(state)
    shown.current = path
  }, [path, initial, readOnly, statesRef])

  return <div className="editor" ref={host} />
}
