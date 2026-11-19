import { useRadarStore } from '../../store/useRadarStore'
import { pctColor } from '../../utils/formatters'

export default function SkyrocketList() {
  const list = useRadarStore((s) => s.snapshot?.hot_rank) ?? []
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">人气榜前30</h2>
      <div className="overflow-y-auto max-h-[360px]">
        {list.map((it) => {
          const pct = it.price_change_ratio_pct
          return (
            <div key={it.thscode} onClick={() => setLensTarget(it.thscode, it.name)}
              className="flex items-center gap-2 py-1 border-t border-panel text-xs cursor-pointer hover:bg-panel/70">
              <span className="flex-1 truncate">{it.rank}. {it.name}</span>
              <span className={`tabular shrink-0 ${pct != null ? pctColor(pct) : 'text-gray'}`}>
                {pct != null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : '-'}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
