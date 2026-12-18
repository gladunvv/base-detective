import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import caseIds from '../../public/cases/index.json'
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
  const position = caseIds.indexOf(kase.id)
  const nextId = position >= 0 ? caseIds[position + 1] : undefined
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (verdict) {
      if (window.matchMedia('(min-width: 768px)').matches) {
        document.getElementById('case-feedback')?.scrollIntoView({ block: 'nearest' })
      }
    } else if (finished || (stepNumber > 1 && !resolving)) {
      if (finished) panel.current?.scrollTo(0, 0)
      const target = finished ? panel.current : document.getElementById('case-task')
      target?.scrollIntoView({ block: 'start' })
    }
  }, [verdict, stepNumber, finished, resolving])
  const { entries } = useCheatsheet()
  const teaches = titlesFor(stepTeaches, entries)
  const solved = resolving || finished ? totalSteps : stepNumber - (accepted ? 0 : 1)
  const evidence = kase.steps.slice(0, solved).flatMap((item, index) =>
    item.evidence.map((card) => ({ ...card, stepNumber: index + 1 })),
  )

  return (
    <div ref={panel} className="dossier flex flex-col gap-4 p-4 text-paper md:h-full md:overflow-y-auto md:p-6">
      <Link to="/archive" className="self-start font-sans text-sm underline">
        ← К списку дел
      </Link>

      <header className="case-heading">
        {kase.cover_image && <img className="case-icon" src={kase.cover_image} width="74" height="74" alt="" />}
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
        <p role="status" className="rounded bg-screen p-3 font-sans text-sm">
          Это дело обновилось. Начните с первого шага.
        </p>
      )}

      {stepNumber === 1 && !finished ? (
        <Markdown text={kase.intro} className="intro" />
      ) : (
        <details className="text-sm"><summary>Начало дела</summary><Markdown text={kase.intro} className="intro" /></details>
      )}
      {step && stepNumber > 1 && !finished && (
        <details key={stepNumber} className="text-sm">
          <summary>Что выяснили на прошлом шаге</summary>
          <Markdown text={kase.steps[stepNumber - 2].outro} className="intro" />
        </details>
      )}

      {!resolving && kase.steps.some(({ evidence }) => evidence.length > 0) && (
        <details className="rounded bg-screen p-3 font-sans text-sm">
          <summary className="cursor-pointer font-semibold">Доска улик · {evidence.length}</summary>
          {evidence.length > 0 ? (
            <ul className="mt-3 grid gap-2">
              {evidence.map(({ id, text, stepNumber: source }) => (
                <li key={id} className="rounded border border-folder/30 p-2">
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
        <section className="flex flex-col gap-3 rounded bg-screen p-4">
          <h2>✓ Дело закрыто</h2>
          <Markdown text={kase.epilogue} className="font-sans text-sm leading-relaxed" />
          {nextId ? (
            <Link to={'/case/' + nextId} className="primary self-start">Начать дело № {nextId} →</Link>
          ) : (
            <Link to="/archive" className="primary self-start">К архиву дел →</Link>
          )}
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
        <section key={step.id} id="case-task" tabIndex={-1} className="flex scroll-mt-16 flex-col gap-4 rounded bg-screen p-4">
          <div>
            <h2 className="font-mono text-sm font-bold tracking-wide uppercase">Задание · {stepNumber} / {totalSteps}</h2>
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
                className="self-start rounded bg-glow px-3 py-1 font-sans text-sm text-ink"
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
                className="self-start rounded bg-glow px-3 py-1 font-sans text-sm text-ink"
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
      className="clear-both flex gap-1"
      role="img"
      aria-label={label}
    >
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={'h-1 flex-1 rounded-full ' + (i < done ? 'bg-glow' : i === done ? 'bg-violet' : 'bg-folder/20')} />
      ))}
    </div>
  )
}

function CasePhoto({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="w-full max-w-lg animate-[reveal_1.2s_ease-out] rounded border border-folder/30 overflow-hidden">
      <img src={src} alt={alt} decoding="async" className="h-auto w-full" />
    </div>
  )
}

function Stamp({ text }: { text?: string }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <p
        className="text-sm font-semibold tracking-wide text-glow"
        role="status"
      >
        ✓ Ответ принят
      </p>
      {text && <p className="font-mono text-sm text-paper">{text}</p>}
    </div>
  )
}
