import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { ModuleRegistryProvider } from './core/moduleRuntime.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ModuleRegistryProvider>
      <App />
    </ModuleRegistryProvider>
  </StrictMode>,
)
