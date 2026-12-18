import { CheatSheet } from './CheatSheet.tsx'
import { ResultTable } from './ResultTable.tsx'
import { SchemaPanel } from './SchemaPanel.tsx'
import { lazy, Suspense } from 'react'
import type { SqlEffect } from '../core/sqlite.ts'
import type { useCaseEngine } from './useCaseEngine.ts'

const Terminal = lazy(() => import('./Terminal.tsx').then(module => ({ default: module.Terminal })))

function describeEffect(effect: SqlEffect): string {
  switch (effect.kind) {
    case 'changed': return `Затронуто строк: ${effect.rows}.`
    case 'begin': return 'Транзакция открыта.'
    case 'commit': return 'Изменения сохранены в учебной базе.'
    case 'rollback': return 'Изменения в транзакции отменены.'
  }
}

/** Правая колонка — машина: ввод запроса и результат, ничего третьего. */
export function Monitor({ engine, learned }: { engine: ReturnType<typeof useCaseEngine>; learned: string[] }) {
  const { sql, setSql, run, submit, busy, rejected, accepted, outcome, schema, resetDatabase, step, verdict } = engine

  return (
    <div className="console flex h-full min-w-0 flex-1 flex-col gap-3 bg-ink p-4 md:overflow-y-auto md:p-6">
      <h2 className="flex items-center justify-between font-mono text-sm text-glow">SQL-терминал <span className="text-xs text-folder">SQLite</span></h2>
      <div className="flex flex-wrap items-start gap-2">
        <SchemaPanel schema={schema} />
        <CheatSheet learned={learned} />
        <button
          type="button"
          onClick={() => void resetDatabase()}
          disabled={busy}
          className="self-start rounded border border-folder/60 px-2 py-1 font-sans text-sm text-folder disabled:opacity-50"
        >
          {engine.persistsChanges ? 'Вернуть данные к началу шага' : 'Вернуть данные как были'}
        </button>
      </div>

      <div className="rounded border border-folder/40 bg-screen/40 p-3">
        <Suspense fallback={<div className="h-40 text-folder md:h-64">Загрузка редактора…</div>}>
          <Terminal
            value={sql}
            onChange={setSql}
            onRun={() => void run()}
            onSubmit={() => void submit()}
            canSubmit={!accepted && sql.trim() !== ''}
            schema={schema}
            disabled={busy || rejected || !step}
          />
        </Suspense>
      </div>

      {busy && <p role="status" className="text-sm text-folder">Обработка запроса…</p>}
      {!busy && !outcome && !verdict && <p className="empty-result">Здесь появится результат запроса</p>}
      {verdict && (
        <p role="status" className="self-start font-sans text-sm text-paper md:hidden">
          <a href="#case-feedback" className="inline-block rounded px-2 py-3 underline underline-offset-4">
            {accepted ? 'Ответ принят. Продолжить' : 'Посмотреть замечание к ответу'}
          </a>
        </p>
      )}

      {step?.check.mode === 'transaction' && (
        <p className="font-sans text-sm text-paper">
          «Выполнить» запускает одну команду для пробы. На проверку отправьте весь блок от BEGIN до COMMIT или ROLLBACK.
        </p>
      )}
      {engine.persistsChanges && step?.check.mode === 'rowcount' && (
        <p className="font-sans text-sm text-paper">
          Пробные изменения видны в терминале. При отправке ответа база вернётся к началу шага.
          Подтверждённое изменение сохранится при переходе дальше.
        </p>
      )}

      {outcome?.kind === 'error' && (
        <p className="rounded border border-glow/30 bg-screen p-3 font-mono text-sm text-glow">{outcome.message}</p>
      )}
      {outcome?.kind === 'empty' && (
        <p className="rounded border border-glow/30 bg-screen p-3 font-mono text-sm text-glow">
          {/* Там, где пустота и есть ответ, догадка про лишнее условие сбивала бы с толку. */}
          {step?.check.expect_empty
            ? 'Запрос отработал, подходящих строк в базе нет.'
            : 'Запрос отработал, база ничего не нашла. Скорее всего, лишнее условие.'}
        </p>
      )}
      {outcome?.kind === 'result' && (
        <>
          {outcome.result.effect && (
            <p role="status" className="rounded border border-glow/30 bg-screen p-3 font-mono text-sm text-glow">
              {describeEffect(outcome.result.effect)}
            </p>
          )}
          {outcome.result.rows.length > 0 && <ResultTable result={outcome.result} />}
        </>
      )}
    </div>
  )
}
