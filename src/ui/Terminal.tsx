import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { schemaCompletionSource, sql, SQLite } from '@codemirror/lang-sql'
import { Compartment, Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { basicSetup } from 'codemirror'
import { useEffect, useRef, useState } from 'react'
import type { SchemaInfo } from './schemaInfo.ts'

/** На macOS сочетание пишется через ⌘, на остальных — Ctrl: подпись должна не врать. */
const RUN_SHORTCUT =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
    ? '\u2318\u21a9'
    : 'Ctrl+Enter'

const sqlHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.typeName, tags.bool, tags.null], color: 'var(--color-violet)', fontWeight: 'bold' },
  { tag: [tags.string, tags.number], color: 'var(--color-glow)' },
  { tag: tags.comment, color: 'var(--color-folder)', opacity: '0.85', fontStyle: 'italic' },
])
const sqlLanguage = sql({ dialect: SQLite, upperCaseKeywords: true })

type TerminalProps = {
  value: string
  onChange: (value: string) => void
  onRun: () => void
  onSubmit: () => void
  canSubmit: boolean
  schema: SchemaInfo
  disabled: boolean
}

/**
 * Тонкая обёртка над CodeMirror 6: react-биндинги в задаче не просили,
 * а сам компонент — держатель `EditorView`, не более полусотни строк.
 */
export function Terminal({ value, onChange, onRun, onSubmit, canSubmit, schema, disabled }: TerminalProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  // Замыкания в extensions ставятся один раз при монтировании — держим свежие
  // колбэки в ref (обновляется эффектом после каждого рендера, не во время него),
  // чтобы не пересоздавать редактор из-за смены пропсов.
  const [editable] = useState(() => new Compartment())
  const [completions] = useState(() => new Compartment())
  const onChangeRef = useRef(onChange)
  const onRunRef = useRef(onRun)
  useEffect(() => {
    onChangeRef.current = onChange
    onRunRef.current = onRun
  })

  useEffect(() => {
    if (!hostRef.current) return

    const view = new EditorView({
      parent: hostRef.current,
      extensions: [
        basicSetup,
        EditorView.lineWrapping,
        syntaxHighlighting(sqlHighlight),
        editable.of(EditorView.editable.of(false)),
        // Prec.highest обязателен: defaultKeymap внутри basicSetup сам держит
        // Mod-Enter (вставка пустой строки) и без повышения приоритета
        // перехватывает выполнение запроса.
        // Два биндинга, потому что Mod — это Cmd на macOS и Ctrl на остальных,
        // а Ctrl+Enter должен работать везде: игрок приходит с чужой шпаргалкой.
        Prec.highest(
          keymap.of(
            (['Mod-Enter', 'Ctrl-Enter'] as const).map((key) => ({
              key,
              run: () => {
                onRunRef.current()
                return true
              },
            })),
          ),
        ),
        sqlLanguage,
        completions.of([]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current(update.state.doc.toString())
        }),
        // Без имени скринридер объявляет поле просто «текстовое поле» (axe:
        // aria-input-field-name). CodeMirror ставит role=textbox сам, имя — за нами.
        EditorView.contentAttributes.of({
          'aria-label': 'Поле ввода SQL-запроса',
          autocapitalize: 'off',
          autocorrect: 'off',
          spellcheck: 'false',
        }),
        EditorView.theme({
          '&': { height: '100%' },
          '.cm-scroller': { overflow: 'auto' },
          '.cm-gutters': { background: 'transparent', color: 'var(--color-folder)', border: 'none' },
          '.cm-activeLine, .cm-activeLineGutter': { background: '#72baff0e' },
          '.cm-cursor': { borderLeftColor: 'var(--color-glow)' },
          '.cm-content': { caretColor: 'var(--color-glow)', fontFamily: 'var(--font-mono)' },
        }, { dark: true }),
      ],
    })
    viewRef.current = view
    return () => {
      viewRef.current = null
      view.destroy()
    }
  }, [editable, completions])

  // Меняем источник подсказок отдельно от парсера и состояния редактора.
  useEffect(() => {
    const source = schemaCompletionSource({ dialect: SQLite, schema })
    const autocomplete: typeof source = (context) => {
      const result = source(context)
      if (result && (!('from' in result) || result.from < context.pos)) return result

      // Если дерево ещё не дошло до курсора, известная таблица всё равно
      // однозначно задаёт список столбцов после точки.
      const token = syntaxTree(context.state).resolveInner(context.pos, -1)
      if (/String|Comment|QuotedIdentifier/.test(token.name)) return result
      const qualified = context.matchBefore(/\b[A-Za-z_]\w*\.\w*/)
      if (!qualified) return result
      const [table, prefix] = qualified.text.split('.')
      if (!Object.hasOwn(schema, table)) return result
      return {
        from: context.pos - prefix.length,
        options: schema[table].map((label) => ({
          label,
          type: 'property',
          apply: /^[A-Za-z_]\w*$/.test(label) ? label : `"${label.replaceAll('"', '""')}"`,
        })),
        validFor: /^\w*$/,
      }
    }
    const extension = SQLite.language.data.of({ autocomplete })
    viewRef.current?.dispatch({ effects: completions.reconfigure(extension) })
  }, [completions, schema])

  // Заблокированный редактор реально не принимает ввод, а не только выглядит серым.
  useEffect(() => {
    viewRef.current?.dispatch({ effects: editable.reconfigure(EditorView.editable.of(!disabled)) })
  }, [disabled, editable])

  // Внешнее изменение value (переход к новому шагу) синхронизируется в редактор.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } })
    }
  }, [value])

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={hostRef}
        aria-disabled={disabled}
        className="h-40 min-h-32 resize-y overflow-hidden rounded border border-glow/30 bg-ink text-base text-paper aria-disabled:opacity-50 md:h-64 md:text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onRun}
          disabled={disabled}
          className="min-h-11 rounded border border-glow px-3 py-1 font-sans text-sm font-semibold text-glow disabled:opacity-50 md:min-h-0"
        >
          Выполнить<span className="hidden md:inline"> ({RUN_SHORTCUT})</span>
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={disabled || !canSubmit}
          className="min-h-11 rounded bg-glow px-3 py-1 font-sans text-sm font-semibold text-ink disabled:opacity-50 md:min-h-0"
        >
          Отправить ответ
        </button>
      </div>
    </div>
  )
}
