import { useState } from 'react'
import { loadNotebook, saveNotebook, type CaseNotebook as NotebookData } from '../core/caseNotebook.ts'

const controlClass = 'rounded border border-folder/50 px-2 py-1 text-sm disabled:opacity-50'

export function CaseNotebook({ caseId, acceptedSql }: { caseId: string; acceptedSql: string | null }) {
  const [notebook, setNotebook] = useState(() => loadNotebook(localStorage, caseId))
  const [saved, setSaved] = useState(true)
  const { notes, queries } = notebook

  function update(next: NotebookData) {
    setNotebook(next)
    setSaved(saveNotebook(localStorage, caseId, next))
  }

  return (
    <details className="rounded bg-screen p-3 font-sans text-sm">
      <summary className="cursor-pointer font-semibold">Блокнот{queries.length > 0 && ` · ${queries.length} SQL`}</summary>
      <div className="mt-3 flex flex-col gap-3">
        <label className="grid gap-1">
          <span>Заметки по делу</span>
          <textarea
            rows={3}
            value={notes}
            onChange={(event) => update({ ...notebook, notes: event.currentTarget.value })}
            className="w-full rounded border border-folder/50 bg-screen p-2 text-paper"
          />
        </label>
        {acceptedSql && (
          <button
            type="button"
            disabled={queries.includes(acceptedSql)}
            onClick={() => update({ ...notebook, queries: [...queries, acceptedSql] })}
            className={`self-start ${controlClass}`}
          >
            Сохранить принятый запрос
          </button>
        )}
        {queries.length > 0 && (
          <ul className="grid gap-2">
            {queries.map((query, index) => (
              <li key={query} className="rounded border border-folder/30 p-2">
                <pre className="whitespace-pre-wrap break-all font-mono text-xs">{query}</pre>
                <button
                  type="button"
                  aria-label={`Удалить запрос ${index + 1}`}
                  onClick={() => update({ ...notebook, queries: queries.filter((value) => value !== query) })}
                  className={`mt-2 ${controlClass}`}
                >
                  Удалить запрос
                </button>
              </li>
            ))}
          </ul>
        )}
        {(notes || queries.length > 0) && (
          <button
            type="button"
            onClick={() => update({ notes: '', queries: [] })}
            className={`self-start ${controlClass}`}
          >
            Очистить блокнот
          </button>
        )}
        {!saved && <p role="status">Браузер не сохранил изменения блокнота.</p>}
      </div>
    </details>
  )
}
