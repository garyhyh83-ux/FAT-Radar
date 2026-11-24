import { useRadarStore } from '../../store/useRadarStore'
import { hasConcept, formatPct } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

// 连板数 -> 晋级率键：2板对应 1→2，3板对应 2→3，4板对应 3→4，5板及以上对应 5+
const PROMO_KEY: Record<number, string> = {
  2: '1to2',
  3: '2to3',
  4: '3to4',
}

function promoColor(v: number): string {
  if (v >= 0.4) return 'text-red animate-breath'
  if (v < 0.2) return 'text-gray'
  return 'text-amber'
}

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

  return (
    <div className="bg-panel rounded p-3 flex flex-col flex-1 min-h-0">
      <h2 className="text-sm font-bold mb-2 text-red shrink-0">连板天梯</h2>
      <div className="overflow-y-auto min-h-0">
        {boards.map(([n, items]) => {
          const boardNum = Number(n)
          const promoKey = boardNum >= 5 ? '5plus' : PROMO_KEY[boardNum]
          const promoRate = promoKey ? stats?.promotion_rates?.[promoKey] : undefined
          return (
            <div key={n} className="mb-2">
              <div className="text-amber text-sm font-bold">
                {n} 板（{items.length}）
                {promoRate != null && (
                  <span className="ml-1.5 text-xs font-normal text-gray">晋级率：<span className={promoColor(promoRate)}>{formatPct(promoRate)}</span></span>
                )}
              </div>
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
          )
        })}
      </div>
    </div>
  )
}
