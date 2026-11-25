import { useRadarStore } from '../../store/useRadarStore'
import type { ThemeRankItem } from '../../types/market'

export default function SectorRotation() {
  const themeRank = useRadarStore((s) => s.snapshot?.theme_rank) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const setSelectedSector = useRadarStore((s) => s.setSelectedSector)
  const setSelectedThemeCodes = useRadarStore((s) => s.setSelectedThemeCodes)

  const now = new Date()
  const dateText = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

  const top3 = themeRank.slice(0, 3)
  const bottom3 = [...themeRank].slice(-3).reverse()

  function selectTheme(t: ThemeRankItem) {
    if (t.name === selectedSector) {
      setSelectedSector(null)
      setSelectedThemeCodes(null)
    } else {
      setSelectedSector(t.name)
      setSelectedThemeCodes(t.codes ?? null)
    }
  }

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
          top3.map((t, i) => (
            <div key={t.name} onClick={() => selectTheme(t)}
              className="flex justify-between items-center text-xs py-1.5 border-b border-panel cursor-pointer hover:bg-panel/60">
              <span className="text-white">{i + 1}. {t.name}</span>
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
        {bottom3.length === 0 ? (
          <div className="text-gray text-xs">无</div>
        ) : (
          bottom3.map((t, i) => (
            <div key={t.name} onClick={() => selectTheme(t)}
              className="flex justify-between items-center text-xs py-1.5 border-b border-panel cursor-pointer hover:bg-panel/60">
              <span className="text-white">{i + 1}. {t.name}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
