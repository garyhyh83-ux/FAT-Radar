import { useRadarStore } from '../store/useRadarStore'
import { formatPct } from '../utils/formatters'

export default function TopStatusBar() {
  const stats = useRadarStore((s) => s.snapshot?.stats)
  const phase = useRadarStore((s) => s.snapshot?.phase)
  const now = new Date()
  const dateText = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${'日一二三四五六'[now.getDay()]}`
  if (!stats) return <div className="h-12 flex items-center px-4 text-sm text-gray">{dateText}</div>

  const sealPct = stats.seal_rate * 100
  const promos = [
    { label: '1→2', v: stats.promotion_rates['1to2'] },
    { label: '2→3', v: stats.promotion_rates['2to3'] },
    { label: '3→4', v: stats.promotion_rates['3to4'] },
    { label: '5+', v: stats.promotion_rates['5plus'] },
  ]

  return (
    <div className={`h-12 flex items-center gap-6 px-4 bg-panel rounded border border-panel ${stats.seal_rate > 0.7 ? 'animate-flow-glow' : ''}`}>
      <div className="font-bold text-red">涨停 {stats.limit_up_stock_count}</div>
      <div className="text-amber">炸板 {stats.open_stock_count}</div>
      <div className="text-green">跌停 {stats.limit_down_stock_count}</div>
      <div className="flex-1">
        <div className="text-xs text-gray mb-0.5">封板率 {formatPct(stats.seal_rate)}</div>
        <div className="h-1.5 bg-panel rounded overflow-hidden">
          <div className="h-full bg-red" style={{ width: `${sealPct}%` }} />
        </div>
      </div>
      <div className="flex gap-2">
        {promos.map((p) => {
          const v = p.v ?? 0
          const cls = v >= 0.4 ? 'text-red animate-breath' : v < 0.2 ? 'text-gray' : 'text-amber'
          return <span key={p.label} className={`px-2 py-0.5 rounded-full bg-panel text-xs ${cls}`}>{p.label} {formatPct(v)}</span>
        })}
      </div>
      <div className="text-xs text-gray">{dateText}</div>
      <div className="text-xs text-gray">阶段：{phase}</div>
    </div>
  )
}
