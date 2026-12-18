import { readFileSync } from 'node:fs'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, expect, it } from 'vitest'
import { caseHistory } from './caseHistory.ts'
import { parseCase } from './caseLoader.ts'
import { execSql, openDb } from './sqlite.ts'

// Факты, на которые опираются развязки. Валидатор отдельно проверяет
// исполнимость запросов, в том числе на контрольных данных.
const facts = {
  '00': [
    [expect.stringContaining('библиотеки'), 1200, expect.any(String)],
    [expect.stringContaining('зеркало'), 600, expect.any(String)],
  ],
  '01': [[12, 7, expect.stringContaining('Весёлый ряд 14')]],
  '02': [['Граф', 'белый кончик хвоста', 'GT-2291']],
  '03': [['GL-03', 'Борис', 'камышовый остров', 'ЗАЛ 2']],
  '04': [[404, '20:16', 'служебная карта', 'гость']],
  '05': [[30, 24, 24, 'выпечка, продажи по чекам, пересчёт витрины']],
  '06': [['Лика', 'Картонная коробка', 6]],
  '07': [['красная кнопка', 'учебный каталог', 'рабочий реестр']],
  '08': [[11, 'Лида'], [13, 'Рая'], [14, 'Миша']],
  '09': [['Ада', 'пилот', 90], ['Соня', 'штурман', 100]],
  '10': [['К-7', '2026-11-05', 'повтор', '2026-11-04']],
  '11': [[1, 'Агентство теперь твоё.'], [2, 'Береги истории людей.'], [3, 'Открой следующее дело.']],
}

let SQL: SqlJsStatic
beforeAll(async () => { SQL = await initSqlJs() })

it.each(Object.entries(facts))('дело %s — итоговый запрос подтверждает развязку', (id, expected) => {
  const file = new URL('../../public/cases/' + id + '.json', import.meta.url)
  const kase = parseCase(JSON.parse(readFileSync(file, 'utf8')), id)
  const last = kase.steps.length - 1
  const db = openDb(SQL, kase.db.schema, kase.db.seed, caseHistory(kase, last))
  try {
    const { rows } = execSql(db, kase.steps[last].solution, 'read')
    expect(rows).toHaveLength(expected.length)
    expect(rows).toEqual(kase.steps[last].check.ordered ? expected : expect.arrayContaining(expected))
    expect(kase.resolution).toBeDefined()
    // Выбор улик должен требовать решения даже после выбора версии.
    const evidence = kase.steps.flatMap(step => step.evidence)
    expect(evidence.length).toBeGreaterThan(kase.resolution!.answer.evidence_ids.length)
    if (id === '11') expect(kase.epilogue).toContain(rows.map(row => row[1]).join(' '))
  } finally {
    db.close()
  }
})
