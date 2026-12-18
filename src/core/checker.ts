/**
 * Проверка ответа игрока. Ноль React, ноль знания о воркерах — только SQL-текст
 * и функция, которая умеет выполнить запрос на свежей базе и вернуть результат.
 * Игрок и эталон всегда прогоняются на СВОЕЙ копии базы: делить одно соединение
 * между ними нельзя — для rowcount это дало бы неверную картину
 * (второй запрос видел бы изменения первого), а для shadow смысл в том, чтобы
 * прогнать обоих ровно на одинаковых стартовых данных.
 */
import { translateError } from './errorDict.ts'
import type { RunOutcome, SqlPolicy, SqlResult, SqlValue, TableSnapshot } from './sqlite.ts'
import type { Check, ErrorRule, Step } from './types.ts'

export type CheckVerdict =
  | { verdict: 'accepted'; note?: string }
  | { verdict: 'rejected'; reason: string }
  | { verdict: 'error'; error: string }

/** Выполняет `sql` на свежей базе (schema + seed) и возвращает результат или ошибку. */
export type FreshExecutor = (sql: string, policy: SqlPolicy) => Promise<RunOutcome>

type CheckParams = {
  step: Step
  /** Запрос, который написал игрок. */
  playerSql: string
  runOnMain: FreshExecutor
  /** Обязателен, если `step.check.shadow`. */
  runOnShadow?: FreshExecutor
  /** Только выборка игрока на основном наборе. Эталон и контрольные данные остаются внутри проверки. */
  onSelection?: (result: SqlResult) => void
}

export async function checkAnswer(params: CheckParams): Promise<CheckVerdict> {
  const { step, playerSql, runOnMain, runOnShadow } = params
  const { check } = step

  const main = await runBoth(check, playerSql, step.solution, step.errors, runOnMain, params.onSelection)
  if (main.verdict !== 'accepted') return main

  if (check.shadow) {
    if (!runOnShadow) {
      throw new TypeError('check.shadow требует runOnShadow')
    }
    const shadow = await runBoth(check, playerSql, step.solution, step.errors, runOnShadow)
    if (shadow.verdict === 'error') return shadow
    if (shadow.verdict === 'rejected') {
      return {
        verdict: 'rejected',
        reason: 'на контрольных данных результат другой — похоже на ответ, подогнанный под пример',
      }
    }
  }

  const note = checkKeywordHints(playerSql, check.require, check.forbid)
  return note ? { verdict: 'accepted', note } : { verdict: 'accepted' }
}

/** Прогоняет игрока и эталон на одной и той же (по составу) свежей базе и сравнивает. */
async function runBoth(
  check: Check,
  playerSql: string,
  solutionSql: string,
  stepErrors: ErrorRule[],
  run: FreshExecutor,
  onSelection?: (result: SqlResult) => void,
): Promise<CheckVerdict> {
  const policy = check.mode === 'transaction' ? 'transaction' : check.mode === 'rowcount' ? 'verify-write' : 'read'
  const player = await run(playerSql, policy)
  // Ошибка игрока — единственная, которую переводим: она дойдёт до экрана.
  // Ошибка эталона ниже — сигнал о поломке самого дела, её нарочно не переводим.
  if (!player.ok) return { verdict: 'error', error: translateError(player.error, stepErrors) }

  if (policy === 'read') onSelection?.(player.result)

  const solution = await run(solutionSql, policy)
  if (!solution.ok) {
    return { verdict: 'error', error: `внутренняя ошибка дела: эталон не выполнился (${solution.error})` }
  }

  const comparison = compareByMode(check, solution.result, player.result)
  return comparison.ok ? { verdict: 'accepted' } : { verdict: 'rejected', reason: comparison.reason }
}

type Comparison = { ok: true } | { ok: false; reason: string }

function compareByMode(check: Check, expected: SqlResult, actual: SqlResult): Comparison {
  switch (check.mode) {
    case 'resultset':
      return compareResultSets(expected, actual, check.ordered)
    case 'rowcount':
      return compareTableStates(expected, actual)
    case 'transaction':
      if (!expected.transaction || !actual.transaction || expected.transaction.end !== actual.transaction.end) {
        return { ok: false, reason: 'Проверьте, нужно сохранить или отменить транзакцию.' }
      }
      if (!sameTables(expected.transaction.beforeEnd, actual.transaction.beforeEnd)) {
        return { ok: false, reason: 'Перед завершением транзакции данные отличаются. Проверьте изменения внутри неё.' }
      }
      return compareTableStates(expected, actual)
  }
}

// --- resultset ------------------------------------------------------------

/**
 * Сравнение результата: сходиться должны число колонок и сами значения по
 * позициям. `NULL` и пустая строка — разные значения. Порядок строк
 * учитывается только при `ordered: true`; порядок колонок — всегда, колонки
 * в SQL позиционные, а не именованные.
 *
 * Имена колонок не сверяются вовсе, и это осознанно. SQLite называет колонку
 * по тексту выражения, поэтому `SELECT COUNT(*)` даёт имя `COUNT(*)`, а
 * `SELECT COUNT(*) AS n` — имя `n`. Числа одинаковые, имена разные: сверка имён
 * отклоняла бы верный ответ на каждом шаге с агрегатом, то есть на всём блоке
 * COUNT/SUM/GROUP BY. Псевдоним — дело вкуса пишущего, а не часть ответа.
 *
 * Потеря от этого почти нулевая: выбранная не та колонка ловится значениями,
 * перепутанный порядок — тоже, лишняя или недостающая — числом колонок.
 */
function compareResultSets(expected: SqlResult, actual: SqlResult, ordered: boolean): Comparison {
  if (actual.rows.length === 0 && expected.rows.length > 0) {
    return { ok: false, reason: 'Запрос не вернул строк. Проверьте условия WHERE и связи между таблицами.' }
  }
  if (expected.rows.length === 0 && actual.rows.length > 0) {
    return { ok: false, reason: 'В ответе есть строки. Проверьте, какие записи должны пройти фильтр.' }
  }
  if (expected.columns.length !== actual.columns.length) {
    return { ok: false, reason: 'Число столбцов отличается. Сверьте список полей после SELECT с заданием.' }
  }
  if (expected.rows.length !== actual.rows.length) {
    return { ok: false, reason: 'Число строк отличается. Проверьте фильтры и возможные повторы.' }
  }

  if (ordered && expected.rows.every((row, i) => rowEquals(row, actual.rows[i]))) return { ok: true }
  if (!multisetEquals(expected.rows, actual.rows)) {
    return { ok: false, reason: 'Значения отличаются. Проверьте выбранные поля, их порядок и условия.' }
  }
  if (ordered) {
    return { ok: false, reason: 'Строки верны, но идут в другом порядке. Проверьте ORDER BY и направление сортировки.' }
  }
  return { ok: true }
}

function rowEquals(a: SqlValue[], b: SqlValue[]): boolean {
  return a.length === b.length && a.every((value, i) => valuesEqual(value, b[i]))
}

function valuesEqual(a: SqlValue, b: SqlValue): boolean {
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    return a instanceof Uint8Array && b instanceof Uint8Array && bytesEqual(a, b)
  }
  return a === b
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

function multisetEquals(expected: SqlValue[][], actual: SqlValue[][]): boolean {
  const key = (row: SqlValue[]): string =>
    JSON.stringify(row.map((value) => {
      if (value instanceof Uint8Array) return Array.from(value)
      // JSON сериализует бесконечность как null, хотя SQLite различает их.
      if (typeof value === 'number' && !Number.isFinite(value)) return [String(value)]
      return value
    }))

  const counts = new Map<string, number>()
  for (const row of expected) {
    const k = key(row)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  for (const row of actual) {
    const k = key(row)
    const left = counts.get(k)
    if (!left) return false
    counts.set(k, left - 1)
  }
  return Array.from(counts.values()).every((n) => n === 0)
}

// --- rowcount ---------------------------------------------------------------

function compareTableStates(expected: SqlResult, actual: SqlResult): Comparison {
  const expectedTables = expected.snapshot
  const actualTables = actual.snapshot
  if (!expectedTables || !actualTables) {
    return { ok: false, reason: 'Для проверки отправьте одну команду INSERT, UPDATE или DELETE.' }
  }
  return sameTables(expectedTables, actualTables)
    ? { ok: true }
    : { ok: false, reason: 'Данные после запроса не совпадают с эталоном. Проверьте строки и значения.' }
}

function sameTables(expected: TableSnapshot[], actual: TableSnapshot[]): boolean {
  return expected.length === actual.length && expected.every(({ table, rows }, i) => {
    const other = actual[i]
    return table === other.table && rows.length === other.rows.length &&
      rows.every((row, j) => row === other.rows[j])
  })
}

// --- require / forbid -------------------------------------------------------

/**
 * Мягкая подсказка по формулировке, а не блокирующая ошибка: решение уже принято
 * выше, задача этой функции — заметить, что оно написано не той конструкцией,
 * под которую задуман шаг.
 */
function checkKeywordHints(sql: string, require: string[], forbid: string[]): string | undefined {
  const normalized = sql.toUpperCase()
  const missing = require.filter((kw) => !normalized.includes(kw.toUpperCase()))
  const used = forbid.filter((kw) => normalized.includes(kw.toUpperCase()))

  if (missing.length === 0 && used.length === 0) return undefined

  const parts: string[] = []
  if (missing.length > 0) parts.push(`не найдено: ${missing.join(', ')}`)
  if (used.length > 0) parts.push(`использовано лишнее: ${used.join(', ')}`)
  return `Решение засчитано, но задумано под другую конструкцию (${parts.join('; ')}).`
}
