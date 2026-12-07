/**
 * Голая обвязка над sql.js без знания о воркерах и React. Использует и браузерный
 * воркер, и CLI-валидатор, и тесты — три места, где иначе пришлось бы держать
 * одну и ту же пару функций в синхронизации руками.
 */
import type { Database, SqlJsStatic } from 'sql.js'

export type SqlValue = number | string | Uint8Array | null

export type SqlEffect = { kind: 'changed'; rows: number } | { kind: 'begin' | 'commit' | 'rollback' }

export type TableSnapshot = { table: string; rows: string[] }

export type SqlResult = {
  columns: string[]
  rows: SqlValue[][]
  effect?: SqlEffect
  snapshot?: TableSnapshot[]
  transaction?: { end: 'commit' | 'rollback'; beforeEnd: TableSnapshot[] }
}

export type RunOutcome = { ok: true; result: SqlResult } | { ok: false; error: string }

export type SqlPolicy = 'read' | 'write' | 'verify-write' | 'transaction'

export const READ_ONLY_QUERY_ERROR = 'В этом шаге можно выполнить один запрос SELECT, в том числе с WITH.'
export const WRITE_QUERY_ERROR = 'Выполните одну команду: SELECT, INSERT, UPDATE, DELETE, BEGIN, COMMIT или ROLLBACK.'
export const TRANSACTION_QUERY_ERROR = 'Отправьте BEGIN, команды изменения данных и завершающий COMMIT или ROLLBACK.'

// SQLite пропускает разделители, пробелы и комментарии по краям инструкции.
const LEADING_SQL_TRIVIA = /^(?:[ \t\n\v\f\r;\uFEFF]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))*/

export function execReadOnly(db: Database, sql: string): SqlResult {
  const query = sql.replace(LEADING_SQL_TRIVIA, '')
  if (!/^(?:SELECT|WITH)\b/i.test(query)) throw new Error(READ_ONLY_QUERY_ERROR)

  const wasReadOnly = db.exec('PRAGMA query_only')[0]?.values[0]?.[0] === 1
  if (!wasReadOnly) db.run('PRAGMA query_only = ON')
  try {
    return execSingle(db, query, READ_ONLY_QUERY_ERROR)
  } finally {
    if (!wasReadOnly) db.run('PRAGMA query_only = OFF')
  }
}

export function execSql(db: Database, sql: string, policy: SqlPolicy): SqlResult {
  if (policy === 'read') return execReadOnly(db, sql)
  if (policy === 'transaction') return execTransaction(db, sql)

  const query = sql.replace(LEADING_SQL_TRIVIA, '')
  const command = query.match(/^[A-Za-z]+/)?.[0].toLowerCase()
  if (command === 'select' || command === 'with') return execReadOnly(db, query)

  switch (command) {
    case 'insert':
    case 'update':
    case 'delete': {
      const result = execSingle(db, query, WRITE_QUERY_ERROR)
      const effect = { kind: 'changed' as const, rows: db.getRowsModified() }
      return policy === 'verify-write'
        ? { ...result, effect, snapshot: snapshotTables(db) }
        : { ...result, effect }
    }
    case 'begin':
    case 'commit':
    case 'rollback':
      return { ...execSingle(db, query, WRITE_QUERY_ERROR), effect: { kind: command } }
    default:
      throw new Error(WRITE_QUERY_ERROR)
  }
}

function execTransaction(db: Database, sql: string): SqlResult {
  let query = sql.replace(LEADING_SQL_TRIVIA, '')
  let open = false
  let changed = false
  try {
    while (query) {
      const command = query.match(/^[A-Za-z]+/)?.[0].toLowerCase()
      const end = command === 'commit' || command === 'rollback' ? command : null
      if (open ? !end && !['insert', 'update', 'delete'].includes(command ?? '') : command !== 'begin') {
        throw new Error(TRANSACTION_QUERY_ERROR)
      }

      const statement = db.prepare(query)
      const first = statement.getSQL()
      statement.free()
      query = query.slice(first.length).replace(LEADING_SQL_TRIVIA, '')

      if (end) {
        if (!changed || query) throw new Error(TRANSACTION_QUERY_ERROR)
        const beforeEnd = snapshotTables(db)
        const result = execSql(db, first, 'write')
        open = false
        return { ...result, snapshot: snapshotTables(db), transaction: { end, beforeEnd } }
      }

      const result = execSql(db, first, 'write')
      open = true
      if (result.effect?.kind === 'changed' && result.effect.rows > 0) changed = true
    }
    throw new Error(TRANSACTION_QUERY_ERROR)
  } finally {
    if (open) {
      try { db.run('ROLLBACK') } catch { /* SQLite may already have rolled back the transaction. */ }
    }
  }
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

function snapshotTables(db: Database): TableSnapshot[] {
  const tables = db.exec(
    "SELECT name FROM main.sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name",
  )[0]?.values ?? []

  return tables.map(([name]) => {
    const table = String(name)
    const columns = db.exec(
      "SELECT name FROM pragma_table_xinfo(?, 'main') WHERE hidden <> 1 ORDER BY cid", [table],
    )[0].values
    const expressions = columns.map(([name]) => {
      const column = quoteIdentifier(String(name))
      // Сохраняем точность 64-битных INTEGER и все байты TEXT, включая NUL.
      return `CASE typeof(${column})
        WHEN 'integer' THEN 'i:' || ${column}
        WHEN 'text' THEN 't:' || hex(${column})
        WHEN 'blob' THEN 'b:' || hex(${column})
        ELSE ${column}
      END`
    })
    const values = db.exec(`SELECT ${expressions.join(', ')} FROM main.${quoteIdentifier(table)}`)[0]?.values ?? []
    // Действительные числа остаются числами SQLite до этого преобразования.
    // Метки i:/t:/b: уже отделяют остальные непустые типы от чисел.
    const rows = values.map((row) => JSON.stringify(row.map((value) =>
      typeof value === 'number' ? String(value) : value,
    ))).sort()
    return { table, rows }
  })
}

function execSingle(db: Database, query: string, multipleStatementsError: string): SqlResult {
  const statement = db.prepare(query)
  try {
    const tail = query.slice(statement.getSQL().length)
    if (tail.replace(LEADING_SQL_TRIVIA, '') !== '') throw new Error(multipleStatementsError)

    const rows: SqlValue[][] = []
    while (statement.step()) rows.push(statement.get())
    return { columns: rows.length ? statement.getColumnNames() : [], rows }
  } finally {
    statement.free()
  }
}

/** Собирает базу из `schema` + `seed` и восстанавливает подтверждённые изменения. */
export function openDb(SQL: SqlJsStatic, schema: string, seed: string, history: readonly string[] = []): Database {
  const db = new SQL.Database()
  try {
    db.run('PRAGMA foreign_keys = ON')
    db.run(schema)
    if (seed.trim() !== '') db.run(seed)
    for (const sql of history) {
      const transaction = /^BEGIN\b/i.test(sql.replace(LEADING_SQL_TRIVIA, ''))
      const result = execSql(db, sql, transaction ? 'transaction' : 'write')
      if (!result.transaction && result.effect?.kind !== 'changed') {
        throw new Error('Эталон предыдущего шага должен изменять данные одной командой.')
      }
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
