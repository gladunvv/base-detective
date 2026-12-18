import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkAnswer, type FreshExecutor } from './checker.ts'
import { execReadOnly, execSql, openDb, READ_ONLY_QUERY_ERROR } from './sqlite.ts'
import { caseHistory } from './caseHistory.ts'
import { parseCase } from './caseLoader.ts'
import type { Case, Check, Step } from './types.ts'

let SQL: SqlJsStatic

beforeAll(async () => {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  SQL = await initSqlJs({ locateFile: (file) => join(root, 'node_modules', 'sql.js', 'dist', file) })
})

/** Executor «как в проде»: свежая база на каждый вызов, никакого общего состояния между ними. */
function executorFor(schema: string, seed: string, history: readonly string[] = []): FreshExecutor {
  return (sql, policy) =>
    Promise.resolve().then(() => {
      const db = openDb(SQL, schema, seed, history)
      try {
        return { ok: true as const, result: execSql(db, sql, policy) }
      } catch (error) {
        return { ok: false as const, error: (error as Error).message }
      } finally {
        db.close()
      }
    })
}

const suspectsSchema = `
  CREATE TABLE suspects (id INTEGER PRIMARY KEY, name TEXT NOT NULL, job TEXT NOT NULL);
`
const suspectsSeed = `
  INSERT INTO suspects (id, name, job) VALUES
    (1, 'Анна Верес', 'садовник'),
    (2, 'Борис Клем', 'повар');
`
const shadowSeed = `
  INSERT INTO suspects (id, name, job) VALUES
    (10, 'Илья Сотов', 'кучер'),
    (11, 'Ким Раух', 'повар');
`

function makeStep(overrides: { solution: string; check: Partial<Check> }): Step {
  return {
    id: 's1',
    brief: '',
    theory: '',
    teaches: [],
    evidence: [],
    solution: overrides.solution,
    hints: [],
    errors: [],
    outro: '',
    check: {
      mode: 'resultset',
      ordered: false,
      shadow: false,
      require: [],
      forbid: [],
      expect_empty: false,
      ...overrides.check,
    },
  }
}

function loadCaseFixture(id: string): Case {
  const filename = `${id}.json`
  const path = new URL(`../../public/cases/${filename}`, import.meta.url)
  return parseCase(JSON.parse(readFileSync(path, 'utf8')), filename)
}

describe('resultset', () => {
  const runOnMain = () => executorFor(suspectsSchema, suspectsSeed)

  it.each([
    'WITH names AS (SELECT name FROM suspects) SELECT name FROM names;',
    '; -- комментарий\n /* SELECT ; */ select name FROM suspects; /* конец */ ;',
  ])('принимает один читающий запрос: %s', async (playerSql) => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({ step, playerSql, runOnMain: runOnMain() })
    expect(verdict).toEqual({ verdict: 'accepted' })
  })

  it.each([
    'SELECT name FROM suspects; SELECT name FROM suspects',
    "UPDATE suspects SET name = 'Анна' WHERE id = 1",
    "WITH target AS (SELECT 1) UPDATE suspects SET name = 'Анна' WHERE id IN (SELECT * FROM target)",
  ])('отклоняет запрос вне политики чтения: %s', async (playerSql) => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({ step, playerSql, runOnMain: runOnMain() })
    expect(verdict).toEqual({ verdict: 'error', error: READ_ONLY_QUERY_ERROR })
  })

  it('сохраняет точки с запятой внутри значений и поддерживает просмотр схемы', () => {
    const db = openDb(SQL, suspectsSchema, suspectsSeed)
    try {
      expect(execReadOnly(db, "SELECT 'улика;фото' AS note;").rows).toEqual([['улика;фото']])
      expect(execReadOnly(db, "SELECT name FROM pragma_table_info('suspects')").rows)
        .toEqual([['id'], ['name'], ['job']])
    } finally {
      db.close()
    }
  })

  it('засчитывает правильный ответ', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({ step, playerSql: 'SELECT name FROM suspects', runOnMain: runOnMain() })
    expect(verdict).toEqual({ verdict: 'accepted' })
  })

  it('не важен порядок строк при ordered: false', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects ORDER BY id', check: { ordered: false } })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT name FROM suspects ORDER BY id DESC',
      runOnMain: runOnMain(),
    })
    expect(verdict.verdict).toBe('accepted')
  })

  it('важен порядок строк при ordered: true', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects ORDER BY id', check: { ordered: true } })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT name FROM suspects ORDER BY id DESC',
      runOnMain: runOnMain(),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it('не важен регистр имени колонки', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT name AS "NAME" FROM suspects',
      runOnMain: runOnMain(),
    })
    expect(verdict.verdict).toBe('accepted')
  })

  it('псевдоним колонки не влияет на вердикт', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT name AS кто FROM suspects',
      runOnMain: runOnMain(),
    })
    expect(verdict.verdict).toBe('accepted')
  })

  // Ради этого случая сверка имён и убрана: SQLite назовёт колонку по тексту
  // выражения, и `COUNT(*)` против `n` разошлись бы при одинаковом числе.
  it('агрегат принимается и с псевдонимом, и без него', async () => {
    const step = makeStep({ solution: 'SELECT COUNT(*) FROM suspects', check: {} })

    const сПсевдонимом = await checkAnswer({
      step,
      playerSql: 'SELECT COUNT(*) AS n FROM suspects',
      runOnMain: runOnMain(),
    })
    expect(сПсевдонимом.verdict).toBe('accepted')

    const безПсевдонима = await checkAnswer({
      step,
      playerSql: 'SELECT COUNT(*) FROM suspects',
      runOnMain: runOnMain(),
    })
    expect(безПсевдонима.verdict).toBe('accepted')
  })

  it('но неверный агрегат по-прежнему отклоняется', async () => {
    const step = makeStep({ solution: 'SELECT COUNT(*) FROM suspects', check: {} })
    const verdict = await checkAnswer({
      step,
      playerSql: "SELECT COUNT(*) AS n FROM suspects WHERE job = 'садовник'",
      runOnMain: runOnMain(),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it('перепутанный порядок колонок ловится значениями, а не именами', async () => {
    const step = makeStep({ solution: 'SELECT name, job FROM suspects', check: {} })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT job, name FROM suspects',
      runOnMain: runOnMain(),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  describe.each([false, true])('сравнение значений при ordered: %s', (ordered) => {
    it.each([
      ['совпадающие числа и строки', "SELECT 1, 'повар'", "SELECT 1 AS n, 'повар' AS job", 'accepted'],
      ['число и его текстовое представление', 'SELECT 1', "SELECT '1'", 'rejected'],
      ['одинаковые BLOB', "SELECT X'00FF'", "SELECT X'00FF' AS payload", 'accepted'],
      ['BLOB с разными байтами', "SELECT X'00FF'", "SELECT X'00FE'", 'rejected'],
      ['BLOB и текст', "SELECT X'41'", "SELECT 'A'", 'rejected'],
      [
        'другая кратность при равном числе строк',
        'SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 2',
        'SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 2',
        'rejected',
      ],
      ['лишняя колонка с тем же значением', 'SELECT 1', 'SELECT 1, 1', 'rejected'],
      ['NULL и пустая строка', 'SELECT NULL', "SELECT ''", 'rejected'],
      ['пустая строка и NULL', "SELECT ''", 'SELECT NULL', 'rejected'],
      ['два NULL', 'SELECT NULL', 'SELECT NULL AS value', 'accepted'],
      ['две пустые строки', "SELECT ''", "SELECT '' AS value", 'accepted'],
      ['NULL и бесконечность SQLite', 'SELECT NULL', 'SELECT 1e999', 'rejected'],
    ] as const)('%s', async (_name, solution, playerSql, expected) => {
      const step = makeStep({ solution, check: { ordered } })
      const verdict = await checkAnswer({ step, playerSql, runOnMain: runOnMain() })
      expect(verdict.verdict).toBe(expected)
    })
  })

  it.each([
    ['совпавшие дубликаты в другом порядке', 'SELECT 2 UNION ALL SELECT 1 UNION ALL SELECT 1', 'accepted'],
    ['дубликат потерян', 'SELECT 1 UNION SELECT 2', 'rejected'],
  ] as const)('%s', async (_name, playerSql, expected) => {
    const step = makeStep({ solution: 'SELECT 1 UNION ALL SELECT 1 UNION ALL SELECT 2', check: {} })
    const verdict = await checkAnswer({ step, playerSql, runOnMain: runOnMain() })
    expect(verdict.verdict).toBe(expected)
  })

  it.each([
    ['пустой результат для отсутствующей записи', 'SELECT name FROM suspects WHERE id IN (99)', true, 'accepted'],
    ['лишняя строка при пустом эталоне', 'SELECT name FROM suspects WHERE id = 1', true, 'rejected'],
    ['пустой результат при непустом эталоне', 'SELECT name FROM suspects WHERE id = 99', false, 'rejected'],
  ] as const)('%s', async (_name, playerSql, expectEmpty, expected) => {
    const id = expectEmpty ? 99 : 1
    const step = makeStep({
      solution: `SELECT name FROM suspects WHERE id = ${id}`,
      check: { expect_empty: expectEmpty },
    })
    const verdict = await checkAnswer({ step, playerSql, runOnMain: runOnMain() })
    expect(verdict.verdict).toBe(expected)
  })

  it('сообщает о поломке эталона отдельно от ошибки игрока', async () => {
    const step = makeStep({ solution: 'SELECT missing_column FROM suspects', check: {} })
    const verdict = await checkAnswer({ step, playerSql: 'SELECT name FROM suspects', runOnMain: runOnMain() })
    expect(verdict).toEqual({
      verdict: 'error',
      error: 'внутренняя ошибка дела: эталон не выполнился (no such column: missing_column)',
    })
  })

  it('отклоняет неверный результат', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({
      step,
      playerSql: "SELECT name FROM suspects WHERE job = 'повар'",
      runOnMain: runOnMain(),
    })
    expect(verdict).toEqual({ verdict: 'rejected', reason: 'Число строк отличается. Проверьте фильтры и возможные повторы.' })
  })

  it('переводит ошибку игрока на человеческий язык (фаза 6, errorDict)', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: {} })
    const verdict = await checkAnswer({ step, playerSql: 'SELECT nam FROM suspects', runOnMain: runOnMain() })
    expect(verdict.verdict).toBe('error')
    expect((verdict as { error: string }).error).not.toBe('no such column: nam')
    expect((verdict as { error: string }).error).toContain('nam')
  })

  it('правило errors конкретного шага перекрывает общий словарь и здесь', async () => {
    const step = makeStep({
      solution: 'SELECT name FROM suspects',
      check: {},
    })
    step.errors.push({ match: 'no such column', say: 'Проверьте название колонки в задании.' })
    const verdict = await checkAnswer({ step, playerSql: 'SELECT nam FROM suspects', runOnMain: runOnMain() })
    expect(verdict).toEqual({ verdict: 'error', error: 'Проверьте название колонки в задании.' })
  })
})

describe('shadow', () => {
  it('ловит захардкоженный ответ', async () => {
    const step = makeStep({
      solution: 'SELECT name FROM suspects',
      check: { shadow: true },
    })
    const verdict = await checkAnswer({
      step,
      // Совпадает с эталоном на основном seed, но не имеет отношения к shadow_seed.
      playerSql: "SELECT 'Анна Верес' AS name UNION ALL SELECT 'Борис Клем'",
      runOnMain: executorFor(suspectsSchema, suspectsSeed),
      runOnShadow: executorFor(suspectsSchema, shadowSeed),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it('пропускает честный ответ', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: { shadow: true } })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT name FROM suspects',
      runOnMain: executorFor(suspectsSchema, suspectsSeed),
      runOnShadow: executorFor(suspectsSchema, shadowSeed),
    })
    expect(verdict).toEqual({ verdict: 'accepted' })
  })

  it('падает, если runOnShadow не передан, а check.shadow включён', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: { shadow: true } })
    await expect(
      checkAnswer({ step, playerSql: 'SELECT name FROM suspects', runOnMain: executorFor(suspectsSchema, suspectsSeed) }),
    ).rejects.toThrow('runOnShadow')
  })
})

describe('require / forbid', () => {
  const runOnMain = () => executorFor(suspectsSchema, suspectsSeed)

  it('принимает решение и добавляет мягкое замечание при отсутствии require', () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: { require: ['WHERE'] } })
    return checkAnswer({ step, playerSql: 'SELECT name FROM suspects', runOnMain: runOnMain() }).then((verdict) => {
      expect(verdict.verdict).toBe('accepted')
      expect((verdict as { note?: string }).note).toMatch(/WHERE/)
    })
  })

  it('принимает решение и добавляет замечание при использовании forbid', () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects', check: { forbid: ['UNION'] } })
    return checkAnswer({
      step,
      playerSql: "SELECT name FROM suspects UNION SELECT name FROM suspects",
      runOnMain: runOnMain(),
    }).then((verdict) => {
      expect(verdict.verdict).toBe('accepted')
      expect((verdict as { note?: string }).note).toMatch(/UNION/)
    })
  })

  it('не добавляет замечание, когда всё совпало', async () => {
    const step = makeStep({ solution: 'SELECT name FROM suspects WHERE id = 1', check: { require: ['WHERE'] } })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT name FROM suspects WHERE id = 1',
      runOnMain: runOnMain(),
    })
    expect(verdict).toEqual({ verdict: 'accepted' })
  })
})

describe('проверка состояния после изменения данных', () => {
  it('требует эффект изменения даже при нулевом числе затронутых строк', async () => {
    const step = makeStep({
      solution: 'DELETE FROM suspects WHERE id = 99',
      check: { mode: 'rowcount' },
    })
    const verdict = await checkAnswer({
      step,
      playerSql: 'SELECT 0',
      runOnMain: executorFor(suspectsSchema, suspectsSeed),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it.each([
    ['правильное изменение', "UPDATE suspects SET job = 'уволен' WHERE id = 2", 'accepted'],
    ['неверное значение при том же числе строк', "UPDATE suspects SET job = 'бывший повар' WHERE id = 2", 'rejected'],
    ['неверная строка при том же числе строк', "UPDATE suspects SET job = 'уволен' WHERE id = 1", 'rejected'],
    ['тот же итог при другом числе затронутых строк',
      "UPDATE suspects SET job = CASE WHEN id = 2 THEN 'уволен' ELSE job END", 'accepted'],
    ['ни одна строка не изменена', "UPDATE suspects SET job = 'уволен' WHERE id = 99", 'rejected'],
    ['изменены обе строки', "UPDATE suspects SET job = 'уволен'", 'rejected'],
  ] as const)('%s', async (_name, playerSql, expected) => {
    const step = makeStep({
      solution: "UPDATE suspects SET job = 'уволен' WHERE job = 'повар'",
      check: { mode: 'rowcount' },
    })
    const verdict = await checkAnswer({
      step,
      playerSql,
      runOnMain: executorFor(suspectsSchema, suspectsSeed),
    })
    expect(verdict.verdict).toBe(expected)
  })

  it.each([
    ['вставка в другую таблицу', 'INSERT INTO backup VALUES (1)', 'INSERT INTO items VALUES (1)'],
    ['удаление другой строки', 'DELETE FROM items WHERE value = 2', 'DELETE FROM items WHERE value = 1'],
    ['потерянный дубликат', 'INSERT INTO items VALUES (1)', 'INSERT INTO items SELECT DISTINCT value FROM items'],
    ['соседние 64-битные числа', 'INSERT INTO items VALUES (9007199254740993)',
      'INSERT INTO items VALUES (9007199254740992)'],
    ['текст после NUL', "INSERT INTO items VALUES ('a' || char(0) || 'b')",
      "INSERT INTO items VALUES ('a' || char(0) || 'c')"],
  ] as const)('отклоняет неверный итог: %s', async (_name, solution, playerSql) => {
    const step = makeStep({ solution, check: { mode: 'rowcount' } })
    const verdict = await checkAnswer({
      step,
      playerSql,
      runOnMain: executorFor('CREATE TABLE items (value); CREATE TABLE backup (value);',
        'INSERT INTO items VALUES (1), (2), (1)'),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it('сравнивает строки независимо от порядка вставки', async () => {
    const step = makeStep({ solution: 'INSERT INTO "журнал заявок" VALUES (1), (2), (1)', check: { mode: 'rowcount' } })
    const verdict = await checkAnswer({
      step,
      playerSql: 'INSERT INTO "журнал заявок" VALUES (2), (1), (1)',
      runOnMain: executorFor('CREATE TABLE "журнал заявок" ("номер заявки");', ''),
    })
    expect(verdict).toEqual({ verdict: 'accepted' })
  })

  it('применяет внешние ключи к изменениям', async () => {
    const step = makeStep({ solution: 'INSERT INTO entries VALUES (1)', check: { mode: 'rowcount' } })
    const verdict = await checkAnswer({
      step,
      playerSql: 'INSERT INTO entries VALUES (2)',
      runOnMain: executorFor(
        'CREATE TABLE items (id INTEGER PRIMARY KEY); CREATE TABLE entries (item_id INTEGER REFERENCES items(id));',
        'INSERT INTO items VALUES (1)',
      ),
    })
    expect(verdict.verdict).toBe('error')
  })
})

const caseManifest: string[] = JSON.parse(
  readFileSync(new URL('../../public/cases/index.json', import.meta.url), 'utf8'),
)

describe.each(caseManifest)('дело %s.json целиком', (caseId) => {
  let kase: Case

  beforeAll(() => {
    kase = loadCaseFixture(caseId)
  })

  it('решение каждого шага засчитывается', async () => {
    for (const [index, step] of kase.steps.entries()) {
      const history = caseHistory(kase, index)
      const verdict = await checkAnswer({
        step,
        playerSql: step.solution,
        runOnMain: executorFor(kase.db.schema, kase.db.seed, history),
        runOnShadow: kase.db.shadow_seed
          ? executorFor(kase.db.schema, kase.db.shadow_seed, history)
          : undefined,
      })
      expect(verdict.verdict, `шаг ${step.id}`).toBe('accepted')
    }
  })

  it('не засчитывает пустую выборку вместо первого ответа', async () => {
    const verdict = await checkAnswer({
      step: kase.steps[0]!,
      playerSql: 'SELECT NULL WHERE 0',
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: kase.db.shadow_seed ? executorFor(kase.db.schema, kase.db.shadow_seed) : undefined,
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 11.json: восстановление письма', () => {
  it('возвращает три строки письма в порядке архивных карточек', async () => {
    const { db, steps } = loadCaseFixture('11')
    const actual = await executorFor(db.schema, db.seed)(steps[9]!.solution, 'read')
    expect(actual).toMatchObject({ ok: true, result: { rows: [
      [1, 'Агентство теперь твоё.'],
      [2, 'Береги истории людей.'],
      [3, 'Открой следующее дело.'],
    ] } })
  })

  it.each([
    ["c.scan_day = '2026-11-06' AND ", ''],
    [' AND LENGTH(c.line_text) = a.expected_length', ''],
    ['ORDER BY a.line_no', 'ORDER BY a.line_no DESC'],
    ['COALESCE(primary_scan, backup_scan)', 'primary_scan'],
  ])('отклоняет финальный запрос после замены %s', async (original, replacement) => {
    const kase = loadCaseFixture('11')
    const step = kase.steps[9]!
    const verdict = await checkAnswer({
      step,
      playerSql: step.solution.replaceAll(original, replacement),
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: executorFor(kase.db.schema, kase.db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 10.json: последовательность событий рейса', () => {
  it.each([
    ['сравнение без даты', 'event_at < previous_at', 'substr(event_at, 12) < substr(previous_at, 12)'],
    ['сортировка по ошибочному времени', 'ORDER BY event_no, id', 'ORDER BY event_at, id'],
    ['соседние рейсы одного поезда', 'PARTITION BY train, service_day ORDER BY event_no, id', 'PARTITION BY train ORDER BY event_no, id'],
  ])('отклоняет ошибочное решение: %s', async (_name, original, replacement) => {
    const kase = loadCaseFixture('10')
    const step = kase.steps[6]!
    const verdict = await checkAnswer({
      step,
      playerSql: step.solution.replace(original, replacement),
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: executorFor(kase.db.schema, kase.db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 09.json: заявки на кастинг', () => {
  it.each([
    [3, 4],
    [4, 3],
  ] as const)('различает результаты UNION и UNION ALL на шаге с индексом %i', async (index, otherIndex) => {
    const kase = loadCaseFixture('09')
    const verdict = await checkAnswer({
      step: kase.steps[index]!,
      playerSql: kase.steps[otherIndex]!.solution,
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: executorFor(kase.db.schema, kase.db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it('отклоняет отбор со сравнением текстовых баллов', async () => {
    const kase = loadCaseFixture('09')
    const step = kase.steps[7]!
    const verdict = await checkAnswer({
      step,
      playerSql: step.solution.replaceAll('CAST(score AS INTEGER) >=', 'score >='),
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: executorFor(kase.db.schema, kase.db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 08.json: журнал выдачи носков', () => {
  it.each([
    [3, 'SELECT o.id, o.customer FROM laundry_orders AS o JOIN pickups AS p ON p.order_id = o.id'],
    [4, 'SELECT id, pattern FROM socks WHERE id = 108'],
    [6, 'SELECT s.id, s.order_id, s.pattern FROM socks AS s WHERE NOT EXISTS (SELECT 1 FROM pickups AS p WHERE p.sock_id = s.id)'],
  ] as const)('отклоняет ошибочное решение шага с индексом %i', async (index, playerSql) => {
    const kase = loadCaseFixture('08')
    const verdict = await checkAnswer({
      step: kase.steps[index]!,
      playerSql,
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: executorFor(kase.db.schema, kase.db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 07.json: изменения в музейном реестре', () => {
  it.each([
    [2, "UPDATE registry SET location = 'витрина А'"],
    [3, 'DELETE FROM registry'],
    [5, "BEGIN; UPDATE registry SET location = 'запасник'; ROLLBACK;"],
    [5, "BEGIN; UPDATE registry SET location = 'запасник' WHERE inventory = 'M-12'; COMMIT;"],
    [7, "BEGIN; UPDATE registry SET location = 'витрина Б' WHERE inventory = 'M-12'; ROLLBACK;"],
  ] as const)('отклоняет неверное изменение на шаге с индексом %s', async (index, playerSql) => {
    const kase = loadCaseFixture('07')
    const history = caseHistory(kase, index)
    const { steps, db } = kase
    const verdict = await checkAnswer({
      step: steps[index],
      playerSql,
      runOnMain: executorFor(db.schema, db.seed, history),
      runOnShadow: executorFor(db.schema, db.shadow_seed!, history),
    })
    expect(verdict.verdict).toBe('rejected')
  })

  it('воспроизводит откат и последующую фиксацию из истории', () => {
    const kase = loadCaseFixture('07')
    for (const [index, expected] of [[6, [['M-12', 'стол сверки'], ['M-13', 'стол сверки']]], [8, [['M-12', 'витрина Б'], ['M-13', 'витрина В']]]] as const) {
      const db = openDb(SQL, kase.db.schema, kase.db.seed, caseHistory(kase, index))
      try {
        expect(execReadOnly(db, "SELECT inventory, location FROM registry WHERE inventory IN ('M-12', 'M-13') ORDER BY inventory").rows).toEqual(expected)
      } finally {
        db.close()
      }
    }
  })
})

describe('дело 04.json: внешний JOIN и отсутствие брони', () => {
  it.each([
    [2, "SELECT r.number, b.id FROM rooms AS r LEFT JOIN bookings AS b ON b.room_id = r.id WHERE b.status = 'активна'"],
    [3, "SELECT r.number, r.displayed_status FROM rooms AS r LEFT JOIN bookings AS b ON b.room_id = r.id AND b.status = 'активна' WHERE r.displayed_status = 'занят' AND b.id = NULL"],
  ] as const)('отклоняет неверный фильтр на шаге с индексом %s', async (index, playerSql) => {
    const { steps, db } = loadCaseFixture('04')
    const verdict = await checkAnswer({
      step: steps[index],
      playerSql,
      runOnMain: executorFor(db.schema, db.seed),
      runOnShadow: executorFor(db.schema, db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 06.json: заявки и голоса', () => {
  it.each([
    ['seed', ['Робот', 8, 2], ['Лика', 'Картонная коробка', 6]],
    ['shadow_seed', ['Рыцарь', 9, 2], ['Оля', 'Дракон', 7]],
  ] as const)('различает голоса и участников на %s', (dataset, merged, winner) => {
    const kase = loadCaseFixture('06')
    const db = openDb(SQL, kase.db.schema, kase.db[dataset]!)
    try {
      const tally = execReadOnly(db, kase.steps[2].solution)
      expect(tally.rows.find(([character]) => character === merged[0])).toEqual(merged)
      expect(execReadOnly(db, kase.steps[7].solution).rows).toEqual([winner])
    } finally {
      db.close()
    }
  })

  it('отклоняет повторный подсчёт голосов в столбце заявок', async () => {
    const { steps, db } = loadCaseFixture('06')
    const step = steps[2]
    const verdict = await checkAnswer({
      step,
      playerSql: step.solution.replace('COUNT(DISTINCT e.id)', 'COUNT(*)'),
      runOnMain: executorFor(db.schema, db.seed),
      runOnShadow: executorFor(db.schema, db.shadow_seed!),
    })
    expect(verdict.verdict).toBe('rejected')
  })
})

describe('дело 05.json: сверка витрины с журналом', () => {
  it.each([
    ['seed', [3, 300, 89, 116, 35.1, 240, 30, 30, 24]],
    ['shadow_seed', [4, 350, 60, 110, 43.5, 252, 24, 74, 15]],
  ] as const)('подтверждает расчёты на %s', (dataset, expected) => {
    const kase = loadCaseFixture('05')
    const db = openDb(SQL, kase.db.schema, kase.db[dataset]!)
    try {
      const totals = kase.steps.slice(0, 7).flatMap((step) =>
        execReadOnly(db, step.solution).rows[0],
      )
      const [physical, reported, recalculated] = execReadOnly(db, kase.steps[7].solution).rows[0]
      expect([...totals, reported]).toEqual(expected)
      expect(physical).toBe(totals.at(-1))
      expect(recalculated).toBe(reported)
    } finally {
      db.close()
    }
  })
})

describe('дело 01.json: поиск слова в описании без совпадений на основном seed', () => {
  it.each([
    ['поиск через INSTR', "SELECT category, route, description FROM finds WHERE INSTR(description, 'хомяк') > 0", 'accepted'],
    ['запрос с условием, которое всегда ложно', 'SELECT category, route, description FROM finds WHERE 1=0', 'rejected'],
  ] as const)('%s', async (_name, playerSql, expected) => {
    const { db, steps } = loadCaseFixture('01')
    const step = steps.find(({ id }) => id === 's6')!
    const verdict = await checkAnswer({
      step,
      playerSql,
      runOnMain: executorFor(db.schema, db.seed),
      runOnShadow: executorFor(db.schema, db.shadow_seed!),
    })
    expect(verdict.verdict).toBe(expected)
    if (verdict.verdict === 'rejected') expect(verdict.reason).toContain('на контрольных данных')
  })

  it('схема требует контрольную проверку для ожидаемо пустого результата', () => {
    const kase = loadCaseFixture('01')
    kase.steps.find(({ id }) => id === 's6')!.check.shadow = false
    expect(() => parseCase(kase, '01.json')).toThrow('expect_empty требует')
  })
})

describe('дело 00.json: попытка обмана хардкодом ловится', () => {
  // Шаг с LIMIT возвращает одну строку, которую легко выписать из основной базы.
  it('ответ, верный на seed, но захардкоженный — отклоняется на shadow_seed', async () => {
    const kase = loadCaseFixture('00')
    const step = kase.steps.find(({ id }) => id === 's6')!
    expect(step.check.shadow).toBe(true)

    // Ровно та строка, которую отдаёт эталон на основной базе, — но не запрос, а список значений.
    const playerSql = "SELECT 11 AS room, 'Паша Горелик' AS name, 1904 AS gigabytes, 1800 AS upload_gb"

    const withoutShadow = await checkAnswer({
      step: { ...step, check: { ...step.check, shadow: false } },
      playerSql,
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
    })
    // Без второй базы подлог неотличим от решения — ради этого shadow и существует.
    expect(withoutShadow.verdict).toBe('accepted')

    const verdict = await checkAnswer({
      step,
      playerSql,
      runOnMain: executorFor(kase.db.schema, kase.db.seed),
      runOnShadow: executorFor(kase.db.schema, kase.db.shadow_seed!),
    })

    expect(verdict.verdict).toBe('rejected')
  })
})

it('показывает только выборку игрока, даже если проверка использует два набора данных', async () => {
  const shown: unknown[] = []
  const step = makeStep({ solution: 'SELECT name FROM suspects', check: { shadow: true } })
  await checkAnswer({
    step,
    playerSql: 'SELECT name AS person FROM suspects ORDER BY id',
    runOnMain: executorFor(suspectsSchema, suspectsSeed),
    runOnShadow: executorFor(suspectsSchema, shadowSeed),
    onSelection: result => shown.push(result),
  })
  expect(shown).toEqual([{ columns: ['person'], rows: [['Анна Верес'], ['Борис Клем']] }])
})
