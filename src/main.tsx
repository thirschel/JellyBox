import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './styles/index.css'

const root = document.getElementById('root')
if (!root) throw new Error('The Jellybox application root is missing.')

createRoot(root).render(<StrictMode><App /></StrictMode>)
