import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App.tsx'
import { WORDS } from './data/words.ts'
import { clearSaved } from './lib/clearSaved.ts'

clearSaved()

// Without a Firebase project the app still works. The SDK is loaded apart, so the cards don't wait for it.
const loadCloud = import.meta.env.VITE_FIREBASE_PROJECT_ID ? () => import('./lib/firebase.ts') : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App words={WORDS} loadCloud={loadCloud} />
  </StrictMode>,
)
