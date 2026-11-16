import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { pctColor, reasonMatches } from '../../utils/formatters'
import type { BreakPoolItem } from '../../types/market'

const col = createColumnHelper<BreakPoolItem>()
const columns = [
  col.accessor('name', { header: '名称' }),
  col.accessor('price_change_ratio_pct', { header: '现涨幅', cell: (c) => <span className={pctColor(c.getValue())}>{c.getValue().toFixed(2)}%</span> }),
  col.accessor('open_times', { header: '开板' }),
  col.accessor('turnover', { header: '成交额' }),
]

export default function BreakPoolTable() {
  const pool = useRadarStore((s) => s.snapshot?.break_pool) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const data = selectedSector ? pool.filter((it) => reasonMatches(it.limit_up_reason, selectedSector)) : pool
  return (
    <PoolTable
      columns={columns}
      data={data}
      rowClassName={(it) => (it.price_change_ratio_pct >= 8.5 ? 'animate-flash-red' : '')}
    />
  )
}
