import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()

const columns = [
  col.accessor('limit_up_time', { header: '封板' }),
  col.accessor('name', { header: '名称' }),
  col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  col.accessor('open_times', { header: '开板' }),
]

export default function FirstBoardTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool ?? [])
  const first = pool.filter((it) => it.continue_day_cnt === 1 && !it.is_st)
  return <PoolTable columns={columns} data={first} />
}
