import { Link } from 'react-router'

const topics = [
  'SELECT · WHERE · LIMIT', 'DISTINCT · IN · LIKE', 'INNER JOIN', 'Несколько JOIN',
  'LEFT JOIN · NULL', 'COUNT · SUM · AVG', 'GROUP BY · HAVING', 'Транзакции',
  'Подзапросы · EXISTS', 'CASE · CAST · UNION', 'CTE · Оконные функции', 'Строки и даты',
]

type CaseCardProps = {
  id: string
  title?: string
  coverImage?: string
  unlocked: boolean
  completed: boolean
}

export function CaseCard({ id, title, coverImage, unlocked, completed }: CaseCardProps) {
  const index = Number(id)
  const topic = topics[index] ?? 'Новое дело'
  if (!unlocked) {
    return (
      <div className="file locked">
        {/* Превью всех 12 дел собраны в одну сетку 4 × 3. */}
        {index < 12 && (
          <span
            aria-hidden="true"
            className="preview"
            style={{ backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 50}%` }}
          />
        )}
        <div>Дело № {id}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-label="Недоступно">
            <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/>
          </svg>
        </div>
        <strong>{topic}</strong>
        <small>После дела № {String(index - 1).padStart(2, '0')}</small>
      </div>
    )
  }

  return (
    <Link to={'/case/' + id} className="file">
      {coverImage && <img src={coverImage} loading="lazy" alt="" />}
      <div>Дело № {id}<span>{completed ? '✓ Закрыто' : 'Открыть ↗'}</span></div>
      <strong>{title ?? '…'}</strong>
      <small>{topic}</small>
    </Link>
  )
}
