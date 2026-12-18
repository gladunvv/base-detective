import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { CaseLoadError, loadCase, loadCaseManifest } from '../core/caseLoader.ts'
import type { ProgressStore } from '../core/storage.ts'
import { CaseCard } from './CaseCard.tsx'

export function CaseListPage({ storage }: { storage: ProgressStore }) {
  const [ids, setIds] = useState<string[] | null>(null)
  const [manifestError, setManifestError] = useState<string | null>(null)
  const [cardInfo, setCardInfo] = useState<Record<string, { title: string; coverImage?: string }>>({})
  const [progress, setProgress] = useState(() => storage.getProgress())

  useEffect(() => {
    loadCaseManifest()
      .then(setIds)
      .catch((error: unknown) => {
        setManifestError(error instanceof CaseLoadError ? error.message : String(error))
      })
  }, [])

  useEffect(() => {
    if (!ids) return
    for (const id of ids) {
      if (!storage.isUnlocked(id)) continue
      void loadCase(id).then((kase) =>
        setCardInfo((prev) => ({ ...prev, [id]: { title: kase.title, coverImage: kase.cover_image } })),
      ).catch(() => setCardInfo(prev => ({ ...prev, [id]: { title: 'Повторить загрузку' } })))
    }
  }, [ids, storage])

  function handleReset(): void {
    if (!confirm('Сбросить весь прогресс? Это нельзя отменить.')) return
    storage.resetProgress()
    setProgress(storage.getProgress())
  }

  return (
    <div className="archive mx-auto min-h-dvh max-w-7xl p-6">
      <Link to="/" className="font-sans text-sm text-folder underline">
        ← На главную
      </Link>

      <header className="mt-6 mb-6 flex-wrap flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold text-paper">Архив дел</h1>
        <button
          type="button"
          onClick={handleReset}
          className="rounded border border-folder/60 px-3 py-1 font-sans text-sm text-folder"
        >
          Сбросить прогресс
        </button>
      </header>
      {ids && ids.length > 0 && (
        <div className="mb-7 flex items-center gap-4 text-sm text-glow">
          Закрыто дел · {progress.completed.length} / {ids.length}
          <progress aria-label="Закрытые дела" className="h-1 flex-1 accent-glow" max={ids.length} value={progress.completed.length} />
        </div>
      )}

      {manifestError && <p className="font-mono text-sm text-paper">{manifestError}</p>}

      {ids !== null && ids.length === 0 && (
        <p className="max-w-[46ch] font-sans text-sm text-folder">
          В архиве пока пусто — ни одного дела. Загляните позже.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {ids?.map((id) => (
          <CaseCard
            key={id}
            id={id}
            title={cardInfo[id]?.title}
            coverImage={cardInfo[id]?.coverImage}
            unlocked={storage.isUnlocked(id)}
            completed={progress.completed.includes(id)}
          />
        ))}
      </div>
    </div>
  )
}
