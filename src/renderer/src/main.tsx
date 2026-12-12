import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './flow.css'
import './theme-secretary.css'
import './theme-minimal.css'
import './theme-brutal.css'

createRoot(document.getElementById('root') as HTMLElement).render(<App />)
