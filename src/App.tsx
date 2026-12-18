import { Analytics } from '@vercel/analytics/react'
import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Route, Routes, useParams } from 'react-router'
import { createStorage, type ProgressStore } from './core/storage.ts'
import { LandingPage } from './ui/LandingPage.tsx'
import { NotFoundPage } from './ui/NotFoundPage.tsx'

const CasePage = lazy(() => import('./ui/CasePage.tsx').then(module => ({ default: module.CasePage })))

const CaseListPage = lazy(() => import('./ui/CaseListPage.tsx').then(module => ({ default: module.CaseListPage })))

/** `key={id}` пересоздаёт CasePage при переходе на другое дело — своё состояние загрузки на каждое. */
function CaseRoute({ storage }: { storage: ProgressStore }) {
  const { id } = useParams<{ id: string }>()
  if (!id) return <NotFoundPage />
  return <CasePage key={id} id={id} storage={storage} />
}

function App() {
  const [storage] = useState(() => createStorage(localStorage))

  return (
    <BrowserRouter>
      <Suspense fallback={<main className="p-8">Загрузка…</main>}>
        <Routes>
          <Route path="/" element={<LandingPage storage={storage} />} />
          <Route path="/archive" element={<CaseListPage storage={storage} />} />
          <Route path="/case/:id" element={<CaseRoute storage={storage} />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      <Analytics />
    </BrowserRouter>
  )
}

export default App
