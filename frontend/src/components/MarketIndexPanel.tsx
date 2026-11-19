import { useRadarStore } from '../store/useRadarStore'
import { pctColor } from '../utils/formatters'

function formatYi(v: number): string {
  if (Math.abs(v) >= 1e12) return (v / 1e12).toFixed(2) + '万亿'
  return (v / 1e8).toFixed(0) + '亿'
}

export default function MarketIndexPanel() {
  const indexes = useRadarStore((s) => s.snapshot?.market_indexes) ?? []
  const mt = useRadarStore((s) => s.snapshot?.market_turnover)
  const diff = mt && mt.total != null && mt.prev_total != null ? mt.total - mt.prev_total : null

  return (
    <div className="bg-panel rounded p-3 flex items-center gap-4">
      {indexes.map((it) => {
        const pct = it.price_change_ratio_pct
        return (
          <div key={it.thscode} className="flex-1">
            <div className="text-gray text-xs">{it.name}</div>
            <div className={`tabular text-lg ${pctColor(pct ?? 0)}`}>
              {pct != null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : '-'}
            </div>
          </div>
        )
      })}
      {mt && mt.total > 0 && (
        <div className="flex-1 border-l border-panel pl-4">
          <div className="text-gray text-xs">两市成交额</div>
          <div className="tabular text-lg text-red">{formatYi(mt.total)}</div>
          {diff != null && (
            <div className="text-[10px] text-gray">
              较上日 <span className={`tabular ${diff >= 0 ? 'text-red' : 'text-green'}`}>{diff >= 0 ? '+' : ''}{formatYi(diff)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
