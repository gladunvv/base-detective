/**
 * Проверяет контраст цветовых пар по WCAG 2.1. Запуск: npm run check:contrast
 *
 * Держится отдельно от Lighthouse нарочно: Lighthouse проверяет только то, что
 * реально отрендерено на конкретном экране в конкретный момент, а здесь —
 * все пары палитры разом, включая состояния, до которых ещё надо доиграть.
 * Список пар ведётся руками: добавили цветовое сочетание в UI — добавьте сюда.
 */

import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const PALETTE = Object.fromEntries(
  Array.from(css.matchAll(/--color-(\w+):\s*(#[a-f0-9]{6});/gi), ([, name, color]) => [name, color]),
)

type ColorName = string

/** Цвет палитры, возможно полупрозрачный (Tailwind `text-ink/90` → `['ink', 0.9]`). */
type Layer = ColorName | [ColorName, number]

type Pair = {
  what: string
  fg: Layer
  bg: Layer
  /** Крупный текст (≥ 24px или ≥ 19px жирный) и нетекстовые элементы — порог 3:1. */
  large?: boolean
}

// Пары, которые реально встречаются в интерфейсе.
const PAIRS: Pair[] = [
  { what: 'основной текст', fg: 'paper', bg: 'ink' },
  { what: 'подписи и ссылки', fg: 'folder', bg: 'ink' },
  { what: 'описание дела и задание', fg: 'paper', bg: 'screen' },
  { what: 'вторичный текст', fg: 'folder', bg: 'screen' },
  { what: 'заголовки заданий', fg: 'glow', bg: 'screen' },
  { what: 'ключевые слова SQL', fg: 'violet', bg: 'ink' },
  { what: 'строки и числа SQL', fg: 'glow', bg: 'ink' },
  { what: 'комментарии в редакторе', fg: ['folder', 0.85], bg: 'ink' },
  { what: 'счётчик строк', fg: ['glow', 0.9], bg: 'ink' },
  { what: 'рамка ошибки', fg: 'stamp', bg: 'screen', large: true },
  { what: 'основные кнопки', fg: 'ink', bg: 'glow' },
  { what: 'текущий шаг', fg: 'violet', bg: 'screen', large: true },
]

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Полупрозрачный цвет смешивается с фоном — иначе контраст считался бы не по тому, что видно. */
function flatten(layer: Layer, behind: string): string {
  if (typeof layer === 'string') return PALETTE[layer]
  const [name, alpha] = layer
  const fg = channels(PALETTE[name])
  const bg = channels(behind)
  const mixed = fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)))
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(fg: string, bg: string): number {
  const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

let failed = 0
for (const pair of PAIRS) {
  const bg = flatten(pair.bg, PALETTE.ink)
  const fg = flatten(pair.fg, bg)
  const threshold = pair.large ? 3 : 4.5
  const ratio = contrast(fg, bg)

  if (ratio >= threshold) {
    console.log(`  ok  ${pair.what.padEnd(38)} ${ratio.toFixed(2)}:1`)
  } else {
    failed += 1
    console.error(`FAIL  ${pair.what.padEnd(38)} ${ratio.toFixed(2)}:1 — нужно ${threshold}:1`)
  }
}

console.log(`\n${PAIRS.length - failed} из ${PAIRS.length} пар проходят порог контраста`)
process.exit(failed === 0 ? 0 : 1)
