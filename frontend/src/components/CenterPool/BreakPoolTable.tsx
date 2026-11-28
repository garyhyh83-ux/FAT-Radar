import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { pctColor, hasConcept } from '../../utils/formatters'
import type { BreakPoolItem } from '../../types/market'

const col = createColumnHelper<BreakPoolItem>()
const columns = [
  col.accessor('name', { header: '名称' }),
  col.accessor('price_change_ratio_pct', { header: '现涨幅', cell: (c) => <span className={pctColor(c.getValue())}>{c.getValue().toFixed(2)}%</span> }),
  col.accessor('open_times', { header: '开板' }),
  col.accessor('turnover', { header: '成交额', cell: (c) => (c.getValue() / 1e8).toFixed(2) + '亿' }),
  col.accessor('turnover_ratio_pct', { header: '换手率', cell: (c) => `${c.getValue().toFixed(2)}%` }),
]

export default function BreakPoolTable() {
  const pool = useRadarStore((s) => s.snapshot?.break_pool) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const selectedThemeCodes = useRadarStore((s) => s.selectedThemeCodes)
  const data = selectedThemeCodes
    ? pool.filter((it) => selectedThemeCodes.includes(it.thscode))
    : selectedSector ? pool.filter((it) => hasConcept(it.concepts, selectedSector)) : pool
  return (
    <PoolTable
      columns={columns}
      data={data}
      rowClassName={(it) => (it.price_change_ratio_pct >= 8.5 ? 'animate-flash-red' : '')}
    />
  )
}
