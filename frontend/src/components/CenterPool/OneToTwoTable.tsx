import { useState } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount, pctColor, reasonMatches } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()

export default function OneToTwoTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool) ?? []
  const oneToTwo = useRadarStore((s) => s.snapshot?.one_to_two)
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const laggards = oneToTwo?.laggards ?? []
  const rate = oneToTwo?.promotion_rate
  const [showLaggards, setShowLaggards] = useState(false)

  const oneToTwoPool = pool.filter((it) => it.continue_day_cnt === 2)
  let timeLeaderCode: string | null = null
  let moneyLeaderCode: string | null = null
  if (oneToTwoPool.length > 0) {
    const timed = oneToTwoPool.filter((it) => it.limit_up_time)
    if (timed.length > 0) {
      timeLeaderCode = timed.reduce((a, b) => (a.limit_up_time <= b.limit_up_time ? a : b)).thscode
    }
    moneyLeaderCode = oneToTwoPool.reduce((a, b) => (a.seal_money >= b.seal_money ? a : b)).thscode
  }

  const columns = [
    col.accessor('continue_day_text', { header: '身位' }),
    col.accessor('name', {
      header: '名称',
      cell: (c) => (
        <span className="inline-flex items-center gap-1">
          {c.getValue()}
          {c.row.original.resealed && (
            <span className="px-1 rounded bg-green/20 text-green text-[10px]">[回封]</span>
          )}
        </span>
      ),
    }),
    col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
    col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
    col.display({
      header: '标签',
      cell: (c) => {
        const code = c.row.original.thscode
        const tags: string[] = []
        if (code === timeLeaderCode) tags.push('时间先锋')
        if (code === moneyLeaderCode) tags.push('资金中军')
        if (tags.length === 0) return <span className="text-gray">-</span>
        return (
          <span className="flex gap-1">
            {tags.map((t) => (
              <span key={t} className={`px-1 rounded text-[10px] ${t === '时间先锋' ? 'bg-red/20 text-red' : 'bg-amber/20 text-amber'}`}>{t}</span>
            ))}
          </span>
        )
      },
    }),
  ]

  const filtered = selectedSector
    ? oneToTwoPool.filter((it) => reasonMatches(it.limit_up_reason, selectedSector))
    : oneToTwoPool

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
