import { track } from '@vercel/analytics'

/**
 * Свойства событий помогают увидеть, на каких шагах игрокам нужна помощь.
 * Передаём идентификаторы дела и шага, а также порядковые номера шага или подсказки.
 */
export const analytics = {
  caseOpened(caseId: string): void {
    track('case_opened', { case: caseId })
  },

  stepSolved(caseId: string, stepId: string, stepNumber: number): void {
    track('step_solved', { case: caseId, step: stepId, number: stepNumber })
  },

  hintRevealed(caseId: string, stepId: string, hintNumber: number): void {
    track('hint_revealed', { case: caseId, step: stepId, hint: hintNumber })
  },

  /** Текст ошибки не отправляется: он может содержать кусок запроса игрока. */
  queryFailed(caseId: string, stepId: string): void {
    track('query_failed', { case: caseId, step: stepId })
  },

  caseFinished(caseId: string): void {
    track('case_finished', { case: caseId })
  },
}
