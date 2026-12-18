import type { Case } from '../core/types.ts'
import { CasePanel } from './CasePanel.tsx'
import { Monitor } from './Monitor.tsx'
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
  const showTerminal = Boolean(engine.step) && !engine.finished

  return (
    <div className="workspace flex min-h-dvh flex-col md:grid md:h-dvh md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:overflow-hidden">
      {showTerminal && (
        <nav aria-label="Рабочее пространство дела" className="sticky top-0 z-10 flex gap-2 border-b border-folder/30 bg-ink px-3 py-1 text-sm font-semibold text-paper md:hidden">
          <a href="#case-task" className="rounded px-3 py-3 underline underline-offset-4">К заданию</a>
          <a href="#case-terminal" className="rounded px-3 py-3 underline underline-offset-4">К терминалу</a>
        </nav>
      )}
      <div className="min-w-0 md:min-h-0">
        <CasePanel kase={kase} engine={engine} restarted={restarted} />
      </div>

      {showTerminal ? (
        <div id="case-terminal" tabIndex={-1} className="flex min-w-0 scroll-mt-16 md:min-h-0">
          <Monitor engine={engine} learned={learned} />
        </div>
      ) : (
        <div className="case-art hidden md:block" style={{ backgroundImage: 'url(' + (kase.cover_image ?? '/city.jpg') + ')' }} />
      )}
    </div>
  )
}
