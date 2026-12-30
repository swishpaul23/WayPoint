import '@fontsource-variable/geist'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AccountProvider } from './account/Account'
import { App } from './App'
import { ToastProvider } from './components/Toast'
import { StoreProvider } from './state/store'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app.css'
import './styles/public.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <StoreProvider>
        <ToastProvider>
          <AccountProvider>
            <App />
          </AccountProvider>
        </ToastProvider>
      </StoreProvider>
    </BrowserRouter>
  </StrictMode>,
)
