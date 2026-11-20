import { useRadarStore } from '../../store/useRadarStore'
import { hasConcept, formatPct } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

export default function LadderTree() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool) ?? []
  const mainSectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const stats = useRadarStore((s) => s.snapshot?.stats)
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  const mainlineName = mainSectors.find((s) => s.label === '主线')?.name ?? null
  const isMain = (it: LimitUpPoolItem) => !!mainlineName && hasConcept(it.concepts, mainlineName)

  const byBoard: Record<number, LimitUpPoolItem[]> = {}
  for (const it of pool) {
    if (it.continue_day_cnt >= 2) (byBoard[it.continue_day_cnt] ??= []).push(it)
  }
  const boards = Object.entries(byBoard).sort((a, b) => Number(b[0]) - Number(a[0]))

  const promos = [
    { label: '1→2', v: stats?.promotion_rates?.['1to2'] },
    { label: '2→3', v: stats?.promotion_rates?.['2to3'] },
    { label: '3→4', v: stats?.promotion_rates?.['3to4'] },
    { label: '5+', v: stats?.promotion_rates?.['5plus'] },
  ]

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">连板天梯</h2>
      {boards.map(([n, items]) => (
        <div key={n} className="mb-2">
          <div className="text-amber text-sm font-bold">{n} 板（{items.length}）</div>
          <div className="space-y-0.5">
            {items.map((it) => {
              const main = isMain(it)
              return (
                <div key={it.thscode}
                  onClick={() => setLensTarget(it.thscode, it.name)}
                  className="flex items-baseline gap-2 px-1 py-0.5 rounded cursor-pointer hover:bg-panel/70 text-xs">
                  <span className={`shrink-0 ${main ? 'text-red font-medium mainline-name' : 'text-white'}`}>{it.name}</span>
                  <span className="text-gray truncate min-w-0">{it.limit_up_reason ?? '-'}</span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="mt-2 pt-2 border-t border-panel">
        <div className="text-gray text-xs mb-1">连板晋级率</div>
        <div className="flex flex-wrap gap-1">
          {promos.map((p) => {
            const v = p.v ?? 0
            const cls = v >= 0.4 ? 'text-red animate-breath' : v < 0.2 ? 'text-gray' : 'text-amber'
            return <span key={p.label} className={`px-1.5 py-0.5 rounded-full bg-panel text-[10px] ${cls}`}>{p.label} <span className="tabular">{formatPct(v)}</span></span>
          })}
        </div>
      </div>
    </div>
  )
}
