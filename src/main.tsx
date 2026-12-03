import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/geist-sans/400.css'
import '@fontsource/geist-sans/500.css'
import '@fontsource/geist-sans/600.css'
import { setPlatform } from './platform'
import { devPlatform } from './platform/dev'
import { tauriPlatform } from './platform/tauri'
import { applyTheme, savedTheme } from './app/theme'
import { App } from './app/App'

const tauri = '__TAURI_INTERNALS__' in window
if (tauri) document.documentElement.dataset.shell = 'tauri'
setPlatform(tauri ? tauriPlatform() : devPlatform())
applyTheme(savedTheme())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
