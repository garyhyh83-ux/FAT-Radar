import { useRadarStore } from '../store/useRadarStore'
import { pctColor, formatAmount } from '../utils/formatters'

export default function MarketIndexPanel() {
  const indexes = useRadarStore((s) => s.snapshot?.market_indexes) ?? []
  const mt = useRadarStore((s) => s.snapshot?.market_turnover)
  return (
    <div className="bg-panel rounded p-3">
      <div className="flex gap-4">
        {indexes.map((it) => (
          <div key={it.thscode} className="flex-1">
            <div className="text-gray text-xs">{it.name}</div>
            <div className={`tabular text-lg ${pctColor(it.price_change_ratio_pct)}`}>
              {it.price_change_ratio_pct > 0 ? '+' : ''}{it.price_change_ratio_pct.toFixed(2)}%
            </div>
            <div className="text-gray text-[10px] tabular">{formatAmount(it.turnover)}</div>
          </div>
        ))}
      </div>
      {mt && mt.total > 0 && (
        <div className="mt-2 pt-2 border-t border-panel text-xs">
          两市成交额 <span className="tabular text-red">{formatAmount(mt.total)}</span>
          {mt.prev_total > 0 && mt.ratio != null && (
            <span className="ml-2">
              较昨日
              <span className={`tabular ml-1 ${mt.ratio >= 0 ? 'text-red' : 'text-green'}`}>
                {mt.ratio >= 0 ? '放量' : '缩量'} {Math.abs(mt.ratio * 100).toFixed(1)}%
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
