import { useRadarStore } from '../store/useRadarStore'
import { pctColor, formatAmount } from '../utils/formatters'

export default function MarketIndexPanel() {
  const indexes = useRadarStore((s) => s.snapshot?.market_indexes) ?? []
  return (
    <div className="bg-panel rounded p-3 flex gap-4">
      {indexes.map((it) => (
        <div key={it.thscode} className="flex-1">
          <div className="text-gray text-xs">{it.name}</div>
          <div className={`tabular text-lg ${pctColor(it.price_change_ratio_pct)}`}>
            {it.price_change_ratio_pct > 0 ? '+' : ''}{it.price_change_ratio_pct.toFixed(2)}%
          </div>
          <div className="text-gray text-[10px] tabular">成交额 {formatAmount(it.turnover)}</div>
        </div>
      ))}
    </div>
  )
}
