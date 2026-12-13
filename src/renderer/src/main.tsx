import { createRoot } from 'react-dom/client'
import App from './App'
import { I18nProvider } from './i18n'
import './styles.css'
import './flow.css'
import './theme-secretary.css'
import './theme-minimal.css'
import './theme-brutal.css'

createRoot(document.getElementById('root') as HTMLElement).render(
  <I18nProvider>
    <App />
  </I18nProvider>
)
