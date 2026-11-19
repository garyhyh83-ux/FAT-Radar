import { useRadarStore } from '../../store/useRadarStore'
import { pctColor } from '../../utils/formatters'

const colors = [
  { card: 'bg-green/[0.08] border-green/30', name: 'text-green', count: 'text-green' },
  { card: 'bg-amber/[0.08] border-amber/30', name: 'text-amber', count: 'text-amber' },
  { card: 'bg-cyan-400/[0.08] border-cyan-400/30', name: 'text-cyan-300', count: 'text-cyan-300' },
]

export default function NegativeSectors() {
  const list = useRadarStore((s) => s.snapshot?.negative_sectors) ?? []

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-green">负反馈题材</h2>
      {list.length === 0 ? (
        <div className="text-gray text-xs">暂无数据</div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {list.map((x, i) => {
            const c = colors[i] ?? colors[2]
            return (
              <div key={x.name} className={`relative overflow-hidden rounded-lg p-2 border ${c.card} ${i === 0 ? 'negative-glow' : ''}`}>
                {i === 0 && (
                  <span className="absolute top-0 right-0 px-1 py-0.5 rounded-bl-md bg-green text-black text-[9px] font-bold tracking-wide">避雷</span>
                )}
                <div className={`text-[11px] font-bold truncate pr-5 leading-tight ${c.name}`}>{x.name}</div>
                <div className="flex items-baseline gap-0.5 mt-1">
                  <span className={`tabular text-base font-bold leading-none ${c.count}`}>{x.down_count}</span>
                  <span className="text-[9px] text-gray">家</span>
                </div>
                {x.index_pct != null && (
                  <div className={`tabular text-[10px] mt-0.5 ${pctColor(x.index_pct)}`}>
                    {x.index_pct > 0 ? '+' : ''}{x.index_pct.toFixed(2)}%
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
