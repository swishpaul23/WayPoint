import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { NeedsAccount } from './account/Account'
import { Shell } from './components/Shell'
import { AccountSettings } from './pages/AccountSettings'
import { AllCategories } from './pages/AllCategories'
import { Appearance } from './pages/Appearance'
import { AskAdvisor } from './pages/AskAdvisor'
import { DegreePlan } from './pages/DegreePlan'
import { Explorer } from './pages/Explorer'
import { Landing } from './pages/Landing'
import { Onboarding } from './pages/Onboarding'
import { Overview } from './pages/Overview'
import { Profile } from './pages/Profile'
import { Requirements } from './pages/Requirements'
import { useStore } from './state/store'

export function App() {
  useTheme()
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/start" element={<Onboarding />} />
      <Route path="/app" element={<NeedsAccount><Shell /></NeedsAccount>}>
        <Route index element={<Overview />} />
        <Route path="plan" element={<DegreePlan />} />
        <Route path="requirements" element={<Requirements />} />
        <Route path="courses" element={<Explorer />} />
        <Route path="courses/all" element={<AllCategories />} />
        <Route path="messages" element={<AskAdvisor />} />
        <Route path="profile" element={<Profile />} />
        <Route path="settings" element={<AccountSettings />} />
        <Route path="appearance" element={<Appearance />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function useTheme() {
  const { mode, light, dark, contrast } = useStore().state.appearance
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const isDark = mode === 'dark' || (mode === 'system' && query.matches)
      const root = document.documentElement
      root.dataset.theme = isDark ? 'dark' : 'light'
      root.dataset.side = isDark ? dark : light
      root.dataset.contrast = contrast ? 'more' : 'normal'
    }
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [mode, light, dark, contrast])
}
