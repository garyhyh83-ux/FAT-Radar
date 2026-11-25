import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { pctColor, hasConcept } from '../../utils/formatters'
import type { LimitDownPoolItem } from '../../types/market'

const col = createColumnHelper<LimitDownPoolItem>()
const columns = [
  col.accessor('name', { header: '名称' }),
  col.accessor('concepts', {
    header: '所属概念',
    cell: (c) => {
      const v = c.getValue()
      return v && v.length > 0 ? v[0] : '-'
    },
  }),
  col.accessor('price_change_ratio_pct', { header: '跌幅', cell: (c) => <span className={pctColor(c.getValue())}>{c.getValue().toFixed(2)}%</span> }),
  col.accessor('first_limit_time', { header: '首次跌停' }),
  col.accessor('turnover_ratio_pct', { header: '换手率', cell: (c) => `${c.getValue().toFixed(2)}%` }),
]

export default function LimitDownTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_down_pool) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const selectedThemeCodes = useRadarStore((s) => s.selectedThemeCodes)
  const data = selectedThemeCodes
    ? pool.filter((it) => selectedThemeCodes.includes(it.thscode))
    : selectedSector ? pool.filter((it) => hasConcept(it.concepts, selectedSector)) : pool
  return <PoolTable columns={columns} data={data} />
}
