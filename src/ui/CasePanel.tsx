import { Fragment } from 'react'
import { Link } from 'react-router'
import type { Case } from '../core/types.ts'
import { CaseNotebook } from './CaseNotebook.tsx'
import { CaseResolution } from './CaseResolution.tsx'
import { useCheatsheet, titlesFor } from './cheatsheet.ts'
import { Hints } from './Hints.tsx'
import { Markdown } from './markdown.tsx'
import type { useCaseEngine } from './useCaseEngine.ts'

type CasePanelProps = {
  kase: Case
  engine: ReturnType<typeof useCaseEngine>
  restarted: boolean
}

/**
 * Левая колонка — бумага: комикс (не в MVP), завязка, задание, улики. Здесь же
 * бьёт штамп «Принято»/«Отказано» — по дизайн-документу штамп ложится на лист,
 * а не на монитор.
 */
export function CasePanel({ kase, engine, restarted }: CasePanelProps) {
  const {
    step,
    stepNumber,
    totalSteps,
    stepTeaches,
    finished,
    resolving,
    resolutionFeedback,
    submitResolution,
    verdict,
    accepted,
    acceptedSql,
    hintsRevealed,
    revealHint,
    advance,
    retry,
  } = engine
  const { entries } = useCheatsheet()
  const teaches = titlesFor(stepTeaches, entries)
  const solved = resolving || finished ? totalSteps : stepNumber - (accepted ? 0 : 1)
  const evidence = kase.steps.slice(0, solved).flatMap((item, index) =>
    item.evidence.map((card) => ({ ...card, stepNumber: index + 1 })),
  )

  return (
    <div className="flex flex-col gap-4 bg-folder p-4 text-ink md:h-full md:overflow-y-auto md:p-6">
      <Link to="/archive" className="self-start font-sans text-sm underline">
        ← К списку дел
      </Link>

      <header className="font-mono">
        <p className="text-sm">
          ДЕЛО № {kase.id}
          {!finished && teaches.length > 0 && (
            <>
              {' · '}
              <span className="font-bold">{teaches.join(' + ')}</span>
            </>
          )}
        </p>
        <h1 className="text-xl font-bold">{kase.title}</h1>
        <StepDots current={Math.min(stepNumber, totalSteps)} total={totalSteps} finished={finished} resolving={resolving} />
      </header>

      {restarted && !finished && stepNumber === 1 && (
        <p role="status" className="rounded bg-paper p-3 font-sans text-sm">
          Это дело обновилось. Начните с первого шага.
        </p>
      )}

      <Markdown text={kase.intro} className="font-sans text-sm leading-relaxed" />

      {!resolving && kase.steps.some(({ evidence }) => evidence.length > 0) && (
        <details className="rounded bg-paper p-3 font-sans text-sm">
          <summary className="cursor-pointer font-semibold">Доска улик · {evidence.length}</summary>
          {evidence.length > 0 ? (
            <ul className="mt-3 grid gap-2">
              {evidence.map(({ id, text, stepNumber: source }) => (
                <li key={id} className="rounded border border-ink/30 p-2">
                  <p>{text}</p>
                  <p className="text-xs">Шаг {source}</p>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2">Улики появятся здесь после проверки запросов.</p>}
        </details>
      )}
      <CaseNotebook caseId={kase.id} acceptedSql={acceptedSql} />

      {finished ? (
        <section className="flex flex-col gap-3 rounded bg-paper p-4">
          <Markdown text={kase.epilogue} className="font-sans text-sm leading-relaxed" />
          {kase.epilogue_image && (
            <CasePhoto src={kase.epilogue_image} alt={kase.epilogue_image_alt ?? ''} />
          )}
        </section>
      ) : resolving && kase.resolution ? (
        <CaseResolution
          resolution={kase.resolution}
          evidence={evidence}
          feedback={resolutionFeedback}
          onSubmit={submitResolution}
        />
      ) : step ? (
        <section id="case-task" tabIndex={-1} className="flex scroll-mt-16 flex-col gap-4 rounded bg-paper p-4">
          <div>
            <h2 className="font-mono text-sm font-bold tracking-wide uppercase">Задание</h2>
            <Markdown text={step.brief} className="font-sans text-sm leading-relaxed" />
          </div>

          {step.theory.trim() !== '' && (
            <div>
              <h2 className="font-mono text-sm font-bold tracking-wide uppercase">Теория</h2>
              <Markdown text={step.theory} className="max-w-[70ch] font-sans text-sm leading-relaxed" />
            </div>
          )}

          <Hints hints={step.hints} revealed={hintsRevealed} onReveal={revealHint} />

          {verdict && verdict.verdict !== 'accepted' && (
            <div id="case-feedback" tabIndex={-1} className="flex scroll-mt-16 flex-col gap-3">
              <p role="status" className="rounded border border-stamp p-3 font-sans text-sm">
                <strong className="block">{verdict.verdict === 'error' ? 'Ошибка SQL' : 'Ответ не совпал'}</strong>
                {verdict.verdict === 'rejected' ? verdict.reason : verdict.error}
              </p>
              <button
                type="button"
                onClick={retry}
                className="self-start rounded bg-ink px-3 py-1 font-sans text-sm text-paper"
              >
                Исправить запрос
              </button>
            </div>
          )}

          {accepted && (
            <div id="case-feedback" tabIndex={-1} className="flex scroll-mt-16 flex-col gap-3">
              <Stamp
                text={verdict?.verdict === 'accepted' ? verdict.note : undefined}
              />
              {step.outro.trim() !== '' && <Markdown text={step.outro} className="font-sans text-sm leading-relaxed" />}
              {step.image && (
                <CasePhoto src={step.image} alt={step.image_alt ?? ''} />
              )}
              <button
                type="button"
                onClick={advance}
                className="self-start rounded bg-ink px-3 py-1 font-sans text-sm text-paper"
              >
                {stepNumber < totalSteps ? 'Далее' : kase.resolution ? 'Выбрать версию' : 'Закрыть дело'}
              </button>
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}

/**
 * Сколько шагов позади и сколько впереди — одним взглядом. Номер шага словами
 * рядом не пишется: это тот же факт во второй раз, а длину хвоста кружки
 * показывают лучше, чем число.
 *
 * Глазу достаётся ряд, скринридеру — та же строка, что была раньше в шапке;
 * тринадцать отдельных кружков он бы читал как тринадцать пустых элементов.
 * Кружки не кликабельны: движок не умеет открывать произвольный шаг, и прыжок
 * вперёд ломал бы проверку.
 */
function StepDots({ current, total, finished, resolving }: {
  current: number
  total: number
  finished: boolean
  resolving: boolean
}) {
  const done = finished || resolving ? total : current - 1
  const label = finished
    ? `Дело закрыто, шагов: ${total}`
    : resolving ? `Все ${total} шагов пройдены. Выберите версию` : `Шаг ${current} из ${total}`
  return (
    <div
      className="mt-2 flex items-center"
      role="img"
      aria-label={label}
    >
      {Array.from({ length: total }, (_, i) => (
        <Fragment key={i}>
          {/* Лента между кружками: пройденный отрезок тёмный, оставшийся — бледный. */}
          {i > 0 && <span className={`h-0.5 w-2 ${i <= done ? 'bg-ink' : 'bg-ink/60'}`} />}
          <span
            className={
              i < done
                ? 'size-3.5 rounded-full bg-ink'
                : i === done
                  ? 'size-3.5 rounded-full border-3 border-ink'
                  : 'size-3.5 rounded-full border border-ink/60'
            }
          />
        </Fragment>
      ))}
    </div>
  )
}

function CasePhoto({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="w-full max-w-lg animate-[reveal_1.2s_ease-out] rounded border border-ink/30 bg-folder p-1.5">
      <img src={src} alt={alt} decoding="async" className="h-auto w-full" />
    </div>
  )
}

function Stamp({ text }: { text?: string }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <p
        className="w-fit -rotate-3 border-4 border-stamp px-3 py-1 font-sans text-lg font-extrabold tracking-widest text-stamp"
        role="status"
      >
        ПРИНЯТО
      </p>
      {text && <p className="font-mono text-sm text-ink">{text}</p>}
    </div>
  )
}
