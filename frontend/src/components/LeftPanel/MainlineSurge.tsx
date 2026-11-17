import { useRadarStore } from '../../store/useRadarStore'

export default function MainlineSurge() {
  const list = useRadarStore((s) => s.snapshot?.mainline_surge) ?? []
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">主线强势（5%~9%）</h2>
      {list.length === 0 ? (
        <div className="text-gray text-xs">无</div>
      ) : (
        <div className="space-y-1">
          {list.map((it) => (
            <div key={it.thscode} onClick={() => setLensTarget(it.thscode, it.name)}
              className="flex justify-between text-xs border-t border-panel pt-1 cursor-pointer hover:bg-panel/70">
              <span>{it.name}</span>
              <span className="tabular text-red">+{it.price_change_ratio_pct.toFixed(2)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
