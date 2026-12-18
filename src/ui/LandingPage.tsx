import { useRef } from 'react'
import { Link } from 'react-router'
import type { ProgressStore } from '../core/storage.ts'
import cases from '../../public/cases/index.json'

export function LandingPage({ storage }: { storage: ProgressStore }) {
  const help = useRef<HTMLDialogElement>(null)
  const { completed, step } = storage.getProgress()
  const next = cases.find(id => !completed.includes(id) && storage.isUnlocked(id))
  const started = completed.length > 0 || (next && step[next] !== undefined)

  return (
    <div className="home">
      <div className="sky" aria-hidden="true">
        <picture>
          <source media="(max-width: 760px)" srcSet="/city-small.jpg" />
          <img src="/city.jpg" fetchPriority="high" alt="" />
        </picture>
        <div className="rain" />
      </div>
      <header>
        <Link className="brand" to="/"><img src="/favicon.svg" alt="" width="34" />Base Detective</Link>
        <button onClick={() => help.current?.showModal()}>Как играть</button>
        <Link to="/archive" className="archive-link">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 8h18v12H3zM2 4h20v4H2zM9 12h6"/></svg>
          Архив дел
        </Link>
      </header>
      <main>
        <div className="kicker">Детективная игра про SQL</div>
        <h1>Base<br/><span>Detective</span></h1>
        <p>Дед уехал и оставил вам ключи от агентства. В городе уже ждут ответов. Ищите улики в базах данных и учитесь SQL с первого запроса.</p>
        <Link className="primary" to={next ? '/case/' + next : '/archive'}>
          {next ? started ? 'Продолжить дело № ' + next : 'Начать расследование' : 'Все дела раскрыты'} <span aria-hidden="true">→</span>
        </Link>
      </main>
      <div className="stats">
        <div><b>12</b> дел</div><div><b>97</b> заданий</div><div><b>SQLite</b> в браузере</div>
      </div>
      <dialog ref={help} aria-labelledby="guide">
        <h2 id="guide">Как играть</h2>
        <p>Начните с дела № 00. Опыт не нужен. В каждом задании есть теория, примеры и подсказки.</p>
        <p>Откройте таблицы, напишите запрос и нажмите «Выполнить». Сверьте результат с заданием и отправьте ответ. Попытки не ограничены.</p>
        <p>В конце дела выберите версию и отметьте улики. Прогресс сохраняется в этом браузере без регистрации.</p>
        <button className="primary" onClick={() => help.current?.close()}>Понятно</button>
      </dialog>
      <footer><a href="https://github.com/gladunvv/base-detective">Исходный код на GitHub</a> · MIT · Тексты и дела CC BY-SA 4.0</footer>
    </div>
  )
}
