import { Markdown } from './markdown.tsx'

type HintsProps = {
  hints: string[]
  revealed: number
  onReveal: () => void
}

export function Hints({ hints, revealed, onReveal }: HintsProps) {
  if (hints.length === 0) return null

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-mono text-sm font-bold tracking-wide uppercase">Подсказки</h2>
      <ol className="flex flex-col gap-2 font-sans text-sm">
        {hints.slice(0, revealed).map((hint, index) => (
          <li key={index} className="rounded border border-folder/30 p-2">
            <Markdown text={hint} className="wrap-break-word" />
          </li>
        ))}
      </ol>
      {revealed < hints.length && (
        <button
          type="button"
          onClick={onReveal}
          className="self-start rounded border border-folder/50 px-2 py-1 font-sans text-sm"
        >
          {revealed === 0 ? 'Открыть подсказку' : 'Следующая подсказка'} ({revealed + 1} из {hints.length})
        </button>
      )}
    </section>
  )
}
