import type { Case } from './types.ts'

/** Сохранённый индекс задаёт уже пройденные шаги. Воспроизводим их эталоны на нужном seed. */
export function caseHistory(kase: Case, stepIndex: number): string[] {
  if (!kase.db.persist_between_steps) return []
  return kase.steps.slice(0, stepIndex)
    .filter(({ check }) => check.mode !== 'resultset')
    .map(({ solution }) => solution)
}
