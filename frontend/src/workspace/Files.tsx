import { useState, type ReactNode } from 'react'
import type { AttemptFile } from '../api'

// The files of the mission: first the ones the student may change (name, then folder), then
// `between` (what Rosa looks for, so it is in view from the start), then the whole codebase as a
// tree. Folders are <details>, so they open and close without any script. The whole tree is
// one too, closed at first on a phone, where it would push the ticket a long way down. A file
// the student changed says "edited" in words.

type Node = { name: string; path: string; file?: AttemptFile; children: Node[] }

function tree(files: AttemptFile[]): Node[] {
  const root: Node = { name: '', path: '', children: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    let node = root
    parts.forEach((part, index) => {
      const isFolder = index < parts.length - 1
      let child = node.children.find((entry) => entry.name === part && !entry.file === isFolder)
      if (!child) {
        child = { name: part, path: parts.slice(0, index + 1).join('/'), children: [] }
        if (!isFolder) child.file = file
        node.children.push(child)
      }
      node = child
    })
  }
  // Folders first, then files, each in name order, as editors list them.
  const sort = (nodes: Node[]): Node[] =>
    nodes
      .sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name))
      .map((node) => ({ ...node, children: sort(node.children) }))
  return sort(root.children)
}

type Props = { files: AttemptFile[]; current: string; onOpen: (path: string) => void; between?: ReactNode }
type Shared = Pick<Props, 'current' | 'onOpen'>

function FileButton({ file, folder, current, onOpen }: { file: AttemptFile; folder?: string } & Shared) {
  return (
    <button
      type="button"
      className="file-button"
      aria-current={current === file.path ? 'true' : undefined}
      onClick={() => onOpen(file.path)}
    >
      <span className="file-label">
        <span className="file-name mono">{file.path.split('/').pop()}</span>
        {folder && (
          <>
            {' '}
            <span className="file-folder mono">{folder}</span>
          </>
        )}
      </span>
      {file.changed && <span className="file-edited">edited</span>}
    </button>
  )
}

function Tree({ nodes, current, onOpen }: { nodes: Node[] } & Shared) {
  return (
    <ul role="list">
      {nodes.map((node) => (
        <li key={node.path}>
          {node.file ? (
            <FileButton file={node.file} current={current} onOpen={onOpen} />
          ) : (
            <details open>
              <summary className="mono">{node.name}</summary>
              <Tree nodes={node.children} current={current} onOpen={onOpen} />
            </details>
          )}
        </li>
      ))}
    </ul>
  )
}

const wideScreen = () =>
  typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 760px)').matches

export default function Files({ files, current, onOpen, between }: Props) {
  const editable = files.filter((file) => file.editable)
  const [treeOpen, setTreeOpen] = useState(() => editable.length === 0 || wideScreen())
  const treeTitle = editable.length > 0 ? 'All files' : 'Files you can open'
  return (
    <>
      {editable.length > 0 && (
        <nav className="ws-files" aria-labelledby="files-to-change">
          <h2 className="ws-heading" id="files-to-change">
            Files you can change
          </h2>
          <ul role="list" className="file-list">
            {editable.map((file) => (
              <li key={file.path}>
                <FileButton
                  file={file}
                  folder={file.path.split('/').slice(0, -1).join('/')}
                  current={current}
                  onOpen={onOpen}
                />
              </li>
            ))}
          </ul>
        </nav>
      )}
      {between}
      <nav className="ws-files" aria-labelledby="all-files">
        <details
          className="file-tree"
          open={treeOpen}
          onToggle={(event) => setTreeOpen(event.currentTarget.open)}
        >
          <summary className="ws-summary">
            <h2 className="ws-heading" id="all-files">
              {treeTitle}
            </h2>
          </summary>
          <Tree nodes={tree(files)} current={current} onOpen={onOpen} />
          {editable.length > 0 && <p className="ws-note">The other files are read-only in this mission.</p>}
        </details>
      </nav>
    </>
  )
}
