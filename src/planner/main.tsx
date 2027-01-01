import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/gaegu/700.css'
import '@fontsource/gowun-dodum'
import './planner.css'
import Planner from './Planner.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Planner />
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}planner/sw.js`)
      const { active } = await navigator.serviceWorker.ready
      await document.fonts.ready
      const loaded = performance.getEntriesByType('resource').map((entry) => entry.name)
      active?.postMessage([
        location.pathname,
        ...new Set(loaded.filter((url) => url.startsWith(location.origin))),
      ])
    } catch (error) {
      console.warn('오프라인 저장을 켜지 못했습니다', error)
    }
  })
}
