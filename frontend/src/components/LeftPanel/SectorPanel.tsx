import { useRadarStore } from '../../store/useRadarStore'

export default function SectorPanel() {
  const sectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const setSelectedSector = useRadarStore((s) => s.setSelectedSector)
  const recentNewLimitUps = useRadarStore((s) => s.recentNewLimitUps)

  const maxCount = Math.max(...sectors.map((s) => s.limit_up_count), 1)

  // 3 分钟内该题材新增涨停数（脉冲）
  const cutoff = Date.now() - 180000
  const pulseMap = new Map<string, number>()
  for (const r of recentNewLimitUps) {
    if (r.ts < cutoff) continue
    pulseMap.set(r.sector, (pulseMap.get(r.sector) ?? 0) + 1)
  }

  function toggle(name: string) {
    if (name === selectedSector) setSelectedSector(null)
    else setSelectedSector(name)
  }

  return (
    <div className="bg-panel rounded p-3 h-full">
      <h2 className="text-sm font-bold mb-2 text-amber">主线题材</h2>
      <p className="text-xs text-gray mb-2">点击题材下钻，再点取消</p>
      <div className="space-y-2">
        {sectors.map((s) => {
          const isMain = s.label === '主线'
          const pulse = pulseMap.get(s.name) ?? 0
          const widthPct = (s.limit_up_count / maxCount) * 100
          return (
            <div key={s.name} onClick={() => toggle(s.name)}
              className={`cursor-pointer rounded p-1.5 ${selectedSector === s.name ? 'bg-red/10' : 'hover:bg-white/5'}`}>
              <div className="flex items-baseline justify-between text-xs mb-1">
                <span className={`truncate ${isMain ? 'text-red font-medium' : 'text-gray'}`}>
                  {isMain ? '【主线】' : ''}{s.name}
                  {pulse >= 2 && <span className="text-amber ml-1">+{pulse}板</span>}
                </span>
                <span className="tabular shrink-0 ml-2">{s.limit_up_count}家</span>
              </div>
              <div className="h-2 bg-panel rounded overflow-hidden">
                <div className={`h-full rounded ${isMain ? 'bg-red' : 'bg-amber/60'}`} style={{ width: `${widthPct}%` }} />
              </div>
            </div>
          )
        })}
        {sectors.length === 0 && <div className="text-gray text-xs">暂无数据</div>}
      </div>
    </div>
  )
}
