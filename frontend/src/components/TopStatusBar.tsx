import { useRadarStore } from '../store/useRadarStore'
import { formatPct } from '../utils/formatters'

function sentimentColor(phase: string): string {
  switch (phase) {
    case '退潮期': return 'bg-green/20 text-green'
    case '高潮期': return 'bg-red/20 text-red'
    case '发酵期': return 'bg-amber/20 text-amber'
    default: return 'bg-panel text-gray'
  }
}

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
      <div className="font-bold text-red glow-red">涨停 <span className="tabular">{stats.limit_up_stock_count}</span></div>
      <div className="text-amber glow-amber">炸板 <span className="tabular">{stats.open_stock_count}</span></div>
      <div className="text-green glow-green">跌停 <span className="tabular">{stats.limit_down_stock_count}</span></div>
      <div className="flex-1">
        <div className="text-xs text-gray mb-0.5">封板率 <span className="tabular glow-red text-red">{formatPct(stats.seal_rate)}</span></div>
        <div className="h-1.5 bg-panel rounded overflow-hidden">
          <div className="h-full bg-red" style={{ width: `${sealPct}%` }} />
        </div>
      </div>
      <div className="flex gap-2">
        {promos.map((p) => {
          const v = p.v ?? 0
          const cls = v >= 0.4 ? 'text-red animate-breath' : v < 0.2 ? 'text-gray' : 'text-amber'
          return <span key={p.label} className={`px-2 py-0.5 rounded-full bg-panel text-xs ${cls}`}>{p.label} <span className="tabular">{formatPct(v)}</span></span>
        })}
      </div>
      {stats.sentiment && (
        <div className="flex flex-col items-center">
          <div className={`px-2 py-0.5 rounded text-xs font-bold ${sentimentColor(stats.sentiment.phase)}`}>
            {stats.sentiment.phase}
          </div>
          <div className="text-[10px] text-gray mt-0.5">{stats.sentiment.advice}</div>
        </div>
      )}
      <div className="text-xs text-gray">{dateText}</div>
      <div className="text-xs text-gray">阶段：{phase}</div>
    </div>
  )
}
