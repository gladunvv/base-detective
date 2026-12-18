import { useEffect, useState } from 'react'
import { checkAnswer, type CheckVerdict } from '../core/checker.ts'
import { caseHistory } from '../core/caseHistory.ts'
import { checkResolution } from '../core/resolution.ts'
import { translateError } from '../core/errorDict.ts'
import { SqlRunner } from '../core/sqlRunner.ts'
import type { SqlPolicy, SqlResult } from '../core/sqlite.ts'
import { caseHintsKey } from '../core/storage.ts'
import type { Case, Step } from '../core/types.ts'
import { analytics } from './analytics.ts'
import { fetchSchemaInfo, type SchemaInfo } from './schemaInfo.ts'

export type Outcome =
  | { kind: 'error'; message: string }
  | { kind: 'empty' }
  | { kind: 'result'; result: SqlResult }

type HintsState = Record<string, number>

function loadHints(key: string): HintsState {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as HintsState) : {}
  } catch {
    return {}
  }
}

function saveHints(key: string, state: HintsState): void {
  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // приватный режим браузера или переполненная квота — подсказки просто не переживут перезагрузку
  }
}

/** Один воркер проверки на дело. Каждый запрос получает отдельную свежую БД. */
function makeFreshExecutor(checker: SqlRunner, seed: string, history: readonly string[]) {
  return async (sql: string, policy: SqlPolicy) => {
    const init = await checker.reset(history, seed)
    return init.ok ? checker.exec(sql, policy) : init
  }
}

type EngineOptions = {
  onFinished?: () => void
  /** Шаг, на котором игрок остановился в прошлый заход. */
  initialStep?: number
  onStepChange?: (index: number) => void
  /** Конструкции текущего шага. Срабатывает и при входе в дело, не только при переходе. */
  onReach?: (teaches: string[]) => void
}

export function useCaseEngine(kase: Case, options: EngineOptions = {}) {
  // Инициализатор useState вызывается один раз — раннер создаётся ровно
  // один раз на дело, без чтения/записи ref во время рендера.
  const [runner] = useState(() => new SqlRunner({
    schema: kase.db.schema,
    seed: kase.db.seed,
    history: caseHistory(kase, options.initialStep ?? 0),
  }))

  const [checker] = useState(() => new SqlRunner(kase.db))
  const [schema, setSchema] = useState<SchemaInfo>({})
  // Хранилище движку не передаётся: он знает только число и колбэк, как и с onFinished.
  const [stepIndex, setStepIndex] = useState(() => options.initialStep ?? 0)
  const [sql, setSql] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [verdict, setVerdict] = useState<CheckVerdict | null>(null)
  const [acceptedSql, setAcceptedSql] = useState<string | null>(null)
  const hintsKey = caseHintsKey(kase.id, kase.progress_revision)
  const [hints, setHints] = useState<HintsState>(() => loadHints(hintsKey))
  const [finished, setFinished] = useState(false)
  const [resolutionFeedback, setResolutionFeedback] = useState<string | null>(null)
  const resolving = !finished && stepIndex === kase.steps.length && kase.resolution !== undefined

  const step: Step | undefined = kase.steps[stepIndex]
  const accepted = verdict?.verdict === 'accepted'
  // После отказа поле и кнопки заблокированы до «Попробовать ещё раз».
  const rejected = verdict !== null && !accepted

  // Справка нужна во время работы над шагом, а не после: открываем конструкцию,
  // как только игрок до шага дошёл.
  const reach = options.onReach
  const teaches = step?.teaches
  useEffect(() => {
    if (teaches) reach?.(teaches)
  }, [reach, teaches])

  useEffect(() => {
    let active = true
    runner.reopen()
    checker.reopen()
    void fetchSchemaInfo((s) => runner.exec(s)).then((result) => {
      if (active) setSchema(result)
    })
    return () => {
      active = false
      runner.dispose()
      checker.dispose()
    }
  }, [runner, checker])

  /** Просто выполняет запрос — поиграть с данными. Ничего не проверяет. */
  async function run(): Promise<void> {
    if (!step || busy || rejected) return

    setBusy(true)
    const live = await runner.exec(sql, step.check.mode === 'resultset' ? 'read' : 'write')
    if (!live.ok) {
      setOutcome({ kind: 'error', message: translateError(live.error, step.errors) })
      analytics.queryFailed(kase.id, step.id)
    } else if (live.result.rows.length === 0 && !live.result.effect) {
      setOutcome({ kind: 'empty' })
    } else {
      setOutcome({ kind: 'result', result: live.result })
    }
    setBusy(false)
  }

  /** Сдаёт текущий текст запроса на проверку. */
  async function submit(): Promise<void> {
    if (!step || busy || verdict || sql.trim() === '') return

    setBusy(true)
    if (kase.db.persist_between_steps) {
      const reset = await runner.reset()
      if (!reset.ok) {
        setOutcome({ kind: 'error', message: translateError(reset.error, step.errors) })
        setBusy(false)
        return
      }
    }
    const history = caseHistory(kase, stepIndex)
    const runOnMain = makeFreshExecutor(checker, kase.db.seed, history)
    const runOnShadow =
      step.check.shadow && kase.db.shadow_seed !== undefined
        ? makeFreshExecutor(checker, kase.db.shadow_seed, history)
        : undefined
    setOutcome(null)
    const result = await checkAnswer({
      step,
      playerSql: sql,
      runOnMain,
      runOnShadow,
      onSelection: (selection) => setOutcome(selection.rows.length
        ? { kind: 'result', result: selection }
        : { kind: 'empty' }),
    })

    setVerdict(result)
    if (result.verdict === 'accepted') {
      setAcceptedSql(sql)
      analytics.stepSolved(kase.id, step.id, stepIndex + 1)
    }
    setBusy(false)
  }

  /** Разрешает исправить запрос, сохраняя открытые подсказки. */
  function retry(): void {
    if (!step || !rejected) return
    setVerdict(null)
  }

  async function resetDatabase(): Promise<void> {
    if (busy) return
    setBusy(true)
    const reset = await runner.reset()
    setOutcome(reset.ok ? null : { kind: 'error', message: translateError(reset.error, step?.errors) })
    setBusy(false)
  }

  function finish(): void {
    setFinished(true)
    analytics.caseFinished(kase.id)
    options.onFinished?.()
  }

  function submitResolution(optionId: string, evidenceIds: string[]): void {
    if (!resolving || !kase.resolution) return
    const result = checkResolution(kase.resolution.answer, optionId, evidenceIds)
    if (result === 'accepted') {
      finish()
      return
    }
    setResolutionFeedback(result === 'wrong-version'
      ? 'Эта версия не объясняет находки. Сверьте её с уликами и попробуйте ещё раз.'
      : 'Доказательства не сходятся. Отметьте недостающие факты и снимите отметки с тех, которые не подтверждают версию.')
  }

  function advance(): void {
    if (!accepted) return
    const next = stepIndex + 1
    setSql('')
    setOutcome(null)
    setVerdict(null)
    setAcceptedSql(null)
    if (next === kase.steps.length && !kase.resolution) {
      finish()
      return
    }
    setStepIndex(next)
    options.onStepChange?.(next)
    if (next < kase.steps.length) {
      void runner.reset(caseHistory(kase, next))
    }
  }

  function revealHint(): void {
    if (!step) return
    // Считаем и пишем снаружи updater'а: React может вызвать его дважды
    // (StrictMode), а событие аналитики и запись в localStorage — побочные
    // эффекты, которые от этого задвоились бы.
    const current = hints[step.id] ?? 0
    if (current >= step.hints.length) return

    const next = { ...hints, [step.id]: current + 1 }
    setHints(next)
    saveHints(hintsKey, next)
    analytics.hintRevealed(kase.id, step.id, current + 1)
  }

  return {
    step,
    stepNumber: stepIndex + 1,
    totalSteps: kase.steps.length,
    /** id конструкций текущего шага — для подписи на экране и для шпаргалки. */
    stepTeaches: step?.teaches ?? [],
    finished,
    resolving,
    persistsChanges: kase.db.persist_between_steps,
    resolutionFeedback,
    submitResolution,
    schema,
    sql,
    setSql,
    outcome,
    busy,
    verdict,
    accepted,
    acceptedSql,
    rejected,
    run,
    submit,
    retry,
    resetDatabase,
    advance,
    hintsRevealed: step ? (hints[step.id] ?? 0) : 0,
    revealHint,
  }
}
