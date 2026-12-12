import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/schibsted-grotesk/wght.css'
import '@fontsource-variable/source-serif-4/opsz.css'
import '@fontsource/commit-mono/latin-400.css'
import '@fontsource/commit-mono/latin-600.css'
import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/components.css'
import '../styles/forms.css'
import './storyboard.css'
import DemoPage from './DemoPage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DemoPage />
  </StrictMode>,
)
