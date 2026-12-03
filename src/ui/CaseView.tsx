import type { Case } from '../core/types.ts'
import { CasePanel } from './CasePanel.tsx'
import { Monitor } from './Monitor.tsx'
import { SchemaPanel } from './SchemaPanel.tsx'
import { useCaseEngine } from './useCaseEngine.ts'

export function CaseView({
  kase,
  onFinished,
  initialStep,
  restarted,
  onStepChange,
  onReach,
  learned,
}: {
  kase: Case
  onFinished?: () => void
  initialStep?: number
  restarted: boolean
  onStepChange?: (index: number) => void
  onReach?: (teaches: string[]) => void
  /** Конструкции, открытые в шпаргалке. */
  learned: string[]
}) {
  const engine = useCaseEngine(kase, { onFinished, initialStep, onStepChange, onReach })
  const mobileSql = kase.id === '00' || kase.id === '01'
  const showMobileTerminal = mobileSql && Boolean(engine.step) && !engine.finished

  return (
    <div className="flex min-h-dvh flex-col md:grid md:h-dvh md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:overflow-hidden">
      {showMobileTerminal && (
        <nav aria-label="Рабочее пространство дела" className="sticky top-0 z-10 flex gap-2 border-b border-folder/30 bg-ink px-3 py-1 text-sm font-semibold text-paper md:hidden">
          <a href="#case-task" className="rounded px-3 py-3 underline underline-offset-4">К заданию</a>
          <a href="#case-terminal" className="rounded px-3 py-3 underline underline-offset-4">К терминалу</a>
        </nav>
      )}
      <div className="min-w-0 md:min-h-0">
        <CasePanel kase={kase} engine={engine} restarted={restarted} />
      </div>

      <div
        id="case-terminal"
        tabIndex={-1}
        className={`${showMobileTerminal ? 'flex' : 'hidden'} min-w-0 scroll-mt-16 md:flex md:min-h-0`}
      >
        <Monitor engine={engine} learned={learned} />
      </div>

      {!mobileSql && (
        <div className="flex flex-wrap items-start gap-4 bg-ink p-4 font-sans text-sm text-paper md:hidden">
          <p className="basis-full">Для SQL в этом деле откройте его на компьютере. История и схема доступны здесь.</p>
          <SchemaPanel schema={engine.schema} />
        </div>
      )}
    </div>
  )
}
