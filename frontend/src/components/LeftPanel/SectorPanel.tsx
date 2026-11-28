import { useRadarStore } from '../../store/useRadarStore'

export default function SectorPanel() {
  const themeRank = useRadarStore((s) => s.snapshot?.theme_rank) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const setSelectedSector = useRadarStore((s) => s.setSelectedSector)
  const setSelectedThemeCodes = useRadarStore((s) => s.setSelectedThemeCodes)

  const sectors = themeRank.slice(0, 3)
  const maxLu = Math.max(...sectors.map((s) => s.lu), 1)

  function toggle(s: { name: string; codes?: string[] }) {
    if (s.name === selectedSector) {
      setSelectedSector(null)
      setSelectedThemeCodes(null)
    } else {
      setSelectedSector(s.name)
      setSelectedThemeCodes(s.codes ?? null)
    }
  }

  function completenessColor(c: string): string {
    if (c === '完整') return 'bg-green/20 text-green'
    if (c === '半完整') return 'bg-amber/20 text-amber'
    if (c === '空心') return 'bg-red/20 text-red'
    if (c === '过载') return 'bg-red/20 text-red'
    return 'bg-gray/20 text-gray'
  }

  function accent(i: number) {
    if (i === 0) return {
      card: 'bg-gradient-to-br from-red/25 via-red/10 to-transparent border border-red/40 animate-flow-glow',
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
          const widthPct = (s.lu / maxLu) * 100
          const c = accent(i)
          return (
            <div key={s.name} onClick={() => toggle(s)}
              className={`relative overflow-hidden rounded-lg p-2.5 cursor-pointer transition-colors ${c.card} ${selectedSector === s.name ? 'ring-1 ring-red/60' : ''}`}>
              {i === 0 && (
                <span className="absolute top-0 right-0 px-1.5 py-0.5 rounded-bl-lg bg-red text-white text-[10px] font-bold tracking-wider shadow-[0_0_10px_rgba(255,59,92,0.8)]">
                  主线
                </span>
              )}
              <div className="flex items-baseline gap-1.5 truncate mb-1.5 pr-9">
                <span className={`text-sm font-bold ${c.name}`}>{s.name}</span>
                {s.completeness && (
                  <span className={`px-1 py-0.5 rounded text-[9px] font-bold shrink-0 ${completenessColor(s.completeness)}`}>
                    {s.completeness}
                  </span>
                )}
                {s.sub_concept && <span className="text-[10px] text-gray truncate">--{s.sub_concept}</span>}
              </div>
              <div className="flex items-baseline gap-1 mb-1.5">
                <span className={`tabular text-xl font-bold leading-none ${c.count}`}>{s.lu}</span>
                <span className="text-[10px] text-gray">家涨停</span>
              </div>
              <div className="flex items-center gap-1.5 min-h-4">
                <div className="flex-1 h-1 rounded-full bg-black/40 overflow-hidden">
                  <div className={`h-full rounded-full ${c.bar}`} style={{ width: `${widthPct}%` }} />
                </div>
              </div>
            </div>
          )
        })}
        {sectors.length === 0 && <div className="text-gray text-xs">暂无数据</div>}
      </div>
    </div>
  )
}
