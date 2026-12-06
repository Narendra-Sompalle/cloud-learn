import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { clearDevelopmentAppCache } from './appCache'
import './style.css'
import './usage.css'
import './experience.css'
import './adventure/adventure.css'
import './adventure/refinements.css'
import './adventure/pages.css'
import './adventure/reading.css'
import './adventure/integration.css'
import './adventure/template.css'
import './adventure/road.css'
import './colors.css'
import './adventure/compact-road.css'
import './certification-paths.css'
import './challenges-section.css'

if (import.meta.env.DEV && 'serviceWorker' in navigator && 'caches' in window) {
  void clearDevelopmentAppCache(navigator.serviceWorker, window.caches)
    .then(reload => { if (reload) window.location.reload() })
    .catch(() => { /* Restricted browsers can still load directly from Vite. */ })
} else if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => registration.update()).catch(() => {}) })
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
