import { useRadarStore } from '../store/useRadarStore'
import { pctColor, formatYi } from '../utils/formatters'

function tempColor(t: number): string {
  if (t >= 70) return '#FF3B5C'
  if (t >= 50) return '#FFB800'
  if (t >= 30) return '#00D084'
  return '#38BDF8'
}

export default function TopStatusBar() {
  const stats = useRadarStore((s) => s.snapshot?.stats)
  const phase = useRadarStore((s) => s.snapshot?.phase)
  const indexes = useRadarStore((s) => s.snapshot?.market_indexes) ?? []
  const mt = useRadarStore((s) => s.snapshot?.market_turnover)
  const now = new Date()
  const dateText = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${'日一二三四五六'[now.getDay()]}`
  if (!stats) return <div className="h-12 flex items-center px-4 text-sm text-gray">{dateText}</div>

  const diff = mt && mt.total != null && mt.prev_total != null ? mt.total - mt.prev_total : null

  return (
    <div className={`h-12 flex items-center gap-5 px-4 bg-panel rounded border border-panel ${stats.seal_rate > 0.7 ? 'animate-flow-glow' : ''}`}>
      <div className="flex items-center gap-2 pr-3 border-r border-panel">
        <svg viewBox="0 0 24 24" className="w-5 h-5 text-red" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
          <path d="M12 12 L19 5" />
        </svg>
        <span className="font-bold text-red text-sm tracking-wide">FAT-Radar</span>
      </div>
      {indexes.map((it) => (
        <div key={it.thscode} className="flex items-baseline gap-1">
          <span className="text-gray text-xs">{it.name}</span>
          <span className={`tabular text-sm ${pctColor(it.price_change_ratio_pct)}`}>
            {it.price_change_ratio_pct > 0 ? '+' : ''}{it.price_change_ratio_pct.toFixed(2)}%
          </span>
        </div>
      ))}
      {mt && mt.total > 0 && (
        <div className="flex items-baseline gap-1.5 border-l border-panel pl-3">
          <span className="text-gray text-xs">两市</span>
          <span className="tabular text-sm text-red">{formatYi(mt.total)}</span>
          {diff != null && (
            <span className="text-[10px] text-gray">较上日 <span className={`tabular ${diff >= 0 ? 'text-red' : 'text-green'}`}>{diff >= 0 ? '+' : ''}{formatYi(diff)}</span></span>
          )}
        </div>
      )}
      {stats.temperature != null && (
        <div className="flex items-center gap-1.5">
          <span className="text-gray text-xs">热度</span>
          <div className="flex items-center">
            <div className="w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0" style={{ borderColor: tempColor(stats.temperature) }}>
              <div className="w-2 h-2 rounded-full" style={{ background: tempColor(stats.temperature) }} />
            </div>
            <div className="h-2 w-24 bg-panel rounded-full overflow-hidden -ml-1">
              <div className="h-full rounded-full" style={{ width: `${stats.temperature}%`, background: tempColor(stats.temperature) }} />
            </div>
          </div>
          <span className="tabular text-xs font-bold" style={{ color: tempColor(stats.temperature) }}>{stats.temperature.toFixed(0)}°</span>
        </div>
      )}
      <div className="flex-1" />
      <div className="text-xs text-gray">{dateText}</div>
      <div className="text-xs text-gray">阶段：{phase}</div>
    </div>
  )
}
