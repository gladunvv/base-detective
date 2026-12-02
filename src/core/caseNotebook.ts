import { z } from 'zod'
import type { StorageBackend } from './storage.ts'

const notebookSchema = z.object({
  notes: z.string(),
  queries: z.array(z.string().min(1)),
})

export type CaseNotebook = z.infer<typeof notebookSchema>
type NotebookStorage = Pick<StorageBackend, 'getItem' | 'setItem' | 'removeItem'>

export function loadNotebook(storage: NotebookStorage, caseId: string): CaseNotebook {
  try {
    const raw = storage.getItem(`bd:notebook:${caseId}`)
    if (raw) {
      const parsed = notebookSchema.safeParse(JSON.parse(raw))
      if (parsed.success) return parsed.data
    }
  } catch {
    // Запись могла устареть, повредиться или быть недоступна в приватном режиме.
  }
  return { notes: '', queries: [] }
}

export function saveNotebook(storage: NotebookStorage, caseId: string, notebook: CaseNotebook): boolean {
  try {
    const key = `bd:notebook:${caseId}`
    if (!notebook.notes && notebook.queries.length === 0) {
      storage.removeItem(key)
    } else {
      storage.setItem(key, JSON.stringify(notebook))
    }
    return true
  } catch {
    return false
  }
}
