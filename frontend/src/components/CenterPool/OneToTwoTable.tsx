import { useState } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount, pctColor, reasonMatches } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()
const columns = [
  col.accessor('continue_day_text', { header: '身位' }),
  col.accessor('name', { header: '名称' }),
  col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
]

export default function OneToTwoTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool) ?? []
  const oneToTwo = useRadarStore((s) => s.snapshot?.one_to_two)
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const laggards = oneToTwo?.laggards ?? []
  const rate = oneToTwo?.promotion_rate
  const [showLaggards, setShowLaggards] = useState(false)

  const filtered = selectedSector
    ? pool.filter((it) => it.continue_day_cnt === 2 && reasonMatches(it.limit_up_reason, selectedSector))
    : pool.filter((it) => it.continue_day_cnt === 2)

  return (
    <div>
      <PoolTable columns={columns} data={filtered} />
      <div className="mt-3 border-t border-panel pt-2">
        <button onClick={() => setShowLaggards(!showLaggards)} className="text-xs text-amber">
          {showLaggards ? '▾' : '▸'} 昨日首板掉队 ({laggards.length})
          {rate != null && <span className="ml-2 text-gray">晋级率 {(rate * 100).toFixed(1)}%</span>}
        </button>
        {showLaggards && (
          <div className="mt-2 space-y-1 max-h-48 overflow-auto">
            {laggards.map((l) => (
              <div key={l.thscode} className="flex justify-between text-xs">
                <span>{l.name}</span>
                <span className={l.price_change_ratio_pct != null ? pctColor(l.price_change_ratio_pct) : 'text-gray'}>
                  {l.price_change_ratio_pct != null ? `${l.price_change_ratio_pct.toFixed(2)}%` : '-'}
                </span>
              </div>
            ))}
            {laggards.length === 0 && <div className="text-gray text-xs">无掉队</div>}
          </div>
        )}
      </div>
    </div>
  )
}
