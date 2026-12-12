import { Component, type ReactNode } from 'react'
import FormAlert from '../components/FormAlert'

// A page that failed to draw shows this under the header, instead of an empty window: without a
// boundary, React removes the whole app. The likely cause is a tab opened before a deploy, whose
// code files are gone, so the way out is a reload. It adds no element around the page, so the
// workspace's full-height layout (workspace.css, `.app:has(> main > .workspace)`) still applies.
export default class PageError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="wrap app-page">
        <div className="page-block page-problem">
          <FormAlert title="This page could not be shown">
            CourseQuest may have been updated since this tab was opened. Reload the page to get the new version.
          </FormAlert>
          <p className="form-actions">
            <button type="button" className="button" onClick={() => window.location.reload()}>
              Reload the page
            </button>
          </p>
        </div>
      </div>
    )
  }
}
