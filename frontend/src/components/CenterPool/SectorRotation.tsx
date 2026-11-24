import { useRadarStore } from '../../store/useRadarStore'

export default function SectorRotation() {
  const mainSectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const negative = useRadarStore((s) => s.snapshot?.negative_sectors) ?? []
  const setSelectedSector = useRadarStore((s) => s.setSelectedSector)

  const now = new Date()
  const dateText = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

  const top3 = [...mainSectors].sort((a, b) => (b.tsi ?? 0) - (a.tsi ?? 0)).slice(0, 3)

  return (
    <div className="bg-panel rounded p-3 h-full overflow-y-auto">
      <div className="text-center text-gray text-xs mb-1.5">{dateText}</div>
      <div className="border-t border-[#4A6488]" />

      <div className="mt-2 mb-1.5 flex items-center gap-2">
        <span className="w-[3px] h-3.5 bg-red rounded-sm" />
        <span className="text-red text-sm font-bold">最强主线</span>
      </div>
      <div className="space-y-0.5">
        {top3.length === 0 ? (
          <div className="text-gray text-xs">无</div>
        ) : (
          top3.map((s, i) => (
            <div key={s.name} onClick={() => setSelectedSector(s.name)}
              className="flex justify-between items-center text-xs py-1.5 border-b border-panel cursor-pointer hover:bg-panel/60">
              <span className="text-white">{i + 1}. {s.name}</span>
              <span className="tabular text-amber">TSI {s.tsi?.toFixed(0)} · {s.limit_up_count}涨停</span>
            </div>
          ))
        )}
      </div>

      <div className="border-t border-[#4A6488] my-2" />

      <div className="mb-1.5 flex items-center gap-2">
        <span className="w-[3px] h-3.5 bg-green rounded-sm" />
        <span className="text-green text-sm font-bold">最弱题材</span>
      </div>
      <div className="space-y-0.5">
        {negative.length === 0 ? (
          <div className="text-gray text-xs">无</div>
        ) : (
          negative.map((s, i) => (
            <div key={s.name} onClick={() => setSelectedSector(s.name)}
              className="flex justify-between items-center text-xs py-1.5 border-b border-panel cursor-pointer hover:bg-panel/60">
              <span className="text-white">{i + 1}. {s.name}</span>
              <span className="tabular text-green">{s.down_count} 跌停</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
