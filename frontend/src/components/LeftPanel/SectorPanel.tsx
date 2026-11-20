import { useRadarStore } from '../../store/useRadarStore'
import { hasConcept, pctColor } from '../../utils/formatters'

export default function SectorPanel() {
  const sectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const setSelectedSector = useRadarStore((s) => s.setSelectedSector)
  const recentNewLimitUps = useRadarStore((s) => s.recentNewLimitUps)
  const limitDownPool = useRadarStore((s) => s.snapshot?.limit_down_pool) ?? []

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

  // 主线红色不变，其余题材按名次区分颜色：第二琥珀、第三青蓝
  function accent(i: number, isMain: boolean) {
    if (isMain) return {
      card: 'bg-gradient-to-br from-red/25 via-red/10 to-transparent border border-red/40 shadow-[0_0_12px_rgba(255,59,92,0.35)]',
      name: 'text-red mainline-name',
      count: 'text-red glow-red',
      bar: 'bg-gradient-to-r from-red to-amber',
    }
    if (i === 1) return {
      card: 'bg-amber/[0.05] border border-amber/20 hover:bg-amber/[0.09]',
      name: 'text-amber',
      count: 'text-amber',
      bar: 'bg-amber/50',
    }
    return {
      card: 'bg-cyan-400/[0.05] border border-cyan-400/20 hover:bg-cyan-400/[0.09]',
      name: 'text-cyan-300',
      count: 'text-cyan-300',
      bar: 'bg-cyan-400/50',
    }
  }

  return (
    <div className="bg-panel rounded p-3 h-full">
      <h2 className="text-sm font-bold mb-2 text-amber">主线题材</h2>
      <div className="space-y-2">
        {sectors.map((s, i) => {
          const isMain = s.label === '主线'
          const pulse = pulseMap.get(s.name) ?? 0
          const widthPct = (s.limit_up_count / maxCount) * 100
          const downCount = limitDownPool.filter((it) => hasConcept(it.concepts, s.name)).length
          const c = accent(i, isMain)
          return (
            <div key={s.name} onClick={() => toggle(s.name)}
              className={`relative overflow-hidden rounded-lg p-2.5 cursor-pointer transition-colors ${c.card} ${selectedSector === s.name ? 'ring-1 ring-red/60' : ''}`}>
              {isMain && (
                <span className="absolute top-0 right-0 px-1.5 py-0.5 rounded-bl-lg bg-red text-white text-[10px] font-bold tracking-wider shadow-[0_0_10px_rgba(255,59,92,0.8)]">
                  主线
                </span>
              )}
              <div className={`text-xs font-bold truncate mb-1.5 pr-9 ${c.name}`}>
                {s.name}
                {s.index_pct != null && (
                  <span className={`tabular ml-1 text-[10px] font-normal ${pctColor(s.index_pct)}`}>
                    {s.index_pct > 0 ? '+' : ''}{s.index_pct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1 mb-1.5">
                <span className={`tabular text-xl font-bold leading-none ${c.count}`}>
                  {s.limit_up_count}
                </span>
                <span className="text-[10px] text-gray">家</span>
                {pulse >= 2 && <span className="ml-auto text-amber text-[10px] animate-breath">+{pulse}板</span>}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex-1 h-1 rounded-full bg-black/40 overflow-hidden">
                  <div className={`h-full rounded-full ${c.bar}`}
                    style={{ width: `${widthPct}%` }} />
                </div>
                {downCount > 0 && (
                  <span className="tabular text-[10px] text-green shrink-0">{downCount}跌停</span>
                )}
              </div>
            </div>
          )
        })}
        {sectors.length === 0 && <div className="text-gray text-xs">暂无数据</div>}
      </div>
    </div>
  )
}
