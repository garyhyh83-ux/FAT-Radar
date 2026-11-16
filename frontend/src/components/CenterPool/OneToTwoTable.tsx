import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()
const columns = [
  col.accessor('continue_day_text', { header: '身位' }),
  col.accessor('name', { header: '名称' }),
  col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
]

export default function OneToTwoTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool ?? [])
  return <PoolTable columns={columns} data={pool.filter((it) => it.continue_day_cnt === 2)} />
}
