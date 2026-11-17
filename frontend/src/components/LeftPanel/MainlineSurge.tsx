import { useRadarStore } from '../../store/useRadarStore'

export default function MainlineSurge() {
  const list = useRadarStore((s) => s.snapshot?.mainline_surge) ?? []
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">主线强势（涨幅 &gt;5%）</h2>
      {list.length === 0 ? (
        <div className="text-gray text-xs">无</div>
      ) : (
        <div className="space-y-1 max-h-40 overflow-auto">
          {list.map((it) => (
            <div key={it.thscode} className="flex justify-between text-xs border-t border-panel pt-1">
              <span>{it.name}</span>
              <span className="tabular text-red">+{it.price_change_ratio_pct.toFixed(2)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
