import { useRadarStore } from '../../store/useRadarStore'
import type { LimitUpPoolItem } from '../../types/market'

export default function LadderTree() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool) ?? []
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  const byBoard: Record<number, LimitUpPoolItem[]> = {}
  for (const it of pool) {
    if (it.continue_day_cnt >= 2) (byBoard[it.continue_day_cnt] ??= []).push(it)
  }
  const boards = Object.entries(byBoard).sort((a, b) => Number(b[0]) - Number(a[0]))
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">连板天梯</h2>
      {boards.map(([n, items]) => (
        <div key={n} className="mb-2">
          <div className="text-amber text-sm font-bold">{n} 板（{items.length}）</div>
          <div className="flex flex-wrap gap-1">
            {items.map((it) => (
              <span key={it.thscode} onClick={() => setLensTarget(it.thscode)}
                className="text-xs bg-panel px-1.5 py-0.5 rounded cursor-pointer hover:bg-panel/70">{it.name}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
