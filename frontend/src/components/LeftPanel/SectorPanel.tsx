import { useRadarStore } from '../../store/useRadarStore'

export default function SectorPanel() {
  const sectors = useRadarStore((s) => s.snapshot?.main_sectors ?? [])
  const top = sectors.slice(0, 10)
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">主线题材 Top{top.length}</h2>
      {top.map((s) => (
        <div key={s.name} className="flex justify-between py-1 border-t border-panel text-sm">
          <span>{s.name}</span>
          <span>
            <span className="text-red mr-2">{s.limit_up_count} 板</span>
            {s.index_pct != null && <span className={s.index_pct >= 0 ? 'text-red' : 'text-green'}>{s.index_pct.toFixed(2)}%</span>}
          </span>
        </div>
      ))}
      {top.length === 0 && <div className="text-gray text-sm">暂无数据</div>}
    </div>
  )
}
