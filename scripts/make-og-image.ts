/**
 * Рисует картинку превью для соцсетей: public/og.png, 1200×630.
 * Запуск: npm run og:image
 *
 * SVG собирается здесь же и конвертируется системным `sips` — внешних
 * зависимостей не нужно. Соцсети SVG не принимают, поэтому на выходе PNG.
 *
 * Шрифты проекта системному рендереру недоступны, поэтому надписи заданы
 * generic-семействами (monospace / sans-serif): на картинке важнее, чтобы
 * текст был на месте и читался, чем чтобы совпало начертание.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'public', 'og.png')
const tmp = join(root, 'public', '_og.svg')

const city = readFileSync(join(root, 'public', 'city.jpg')).toString('base64')
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#070c17"/>
  <image width="1200" height="630" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${city}"/>
  <defs><linearGradient id="shade"><stop stop-color="#070c17"/><stop offset="0.40" stop-color="#070c17" stop-opacity=".8"/><stop offset=".68" stop-color="#070c17" stop-opacity="0"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#shade)"/>
  <g font-family="sans-serif" font-weight="bold">
    <text x="70" y="163" font-size="23" fill="#58efde">ДЕТЕКТИВНАЯ ИГРА ПРО SQL</text>
    <text x="64" y="280" font-size="110" fill="#edf6ff">Base</text>
    <text x="64" y="390" font-size="110" fill="#58efde">Detective</text>
    <text x="70" y="470" font-size="28" fill="#edf6ff">12 дел · 97 заданий · SQLite</text>
  </g>
</svg>`

writeFileSync(tmp, svg)
try {
  execFileSync('sips', ['-s', 'format', 'png', tmp, '--out', out], { stdio: 'pipe' })
  const size = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', out]).toString()
  console.log(`  ok  public/og.png\n${size.trim()}`)
} finally {
  unlinkSync(tmp)
}
