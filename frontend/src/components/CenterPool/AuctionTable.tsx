import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { AuctionItem } from '../../types/market'

const col = createColumnHelper<AuctionItem>()

// 有效竞价抢筹：竞价涨幅 2%~6%，竞价金额 > 1000 万，竞价换手率 > 0.1%
const isValid = (it: AuctionItem) =>
  it.auction_pct > 2 && it.auction_pct < 6 &&
  it.auction_amount > 10000000 &&
  (it.auction_turnover_pct ?? 0) > 0.1

const columns = [
  col.accessor('continue_day_cnt', {
    header: '身位',
    cell: (c) => {
      const n = c.getValue() ?? 1
      return n === 1 ? '首板' : `${n}板`
    },
  }),
  col.accessor('name', { header: '名称' }),
  col.accessor('auction_pct', { header: '竞价涨幅', cell: (c) => `${c.getValue().toFixed(2)}%` }),
  col.accessor('auction_amount', { header: '竞价金额', cell: (c) => formatAmount(c.getValue()) }),
  col.accessor('auction_turnover_pct', { header: '竞价换手', cell: (c) => `${(c.getValue() ?? 0).toFixed(2)}%` }),
  col.accessor('auction_unmatched', { header: '未匹配量' }),
]

export default function AuctionTable() {
  const pool = useRadarStore((s) => s.snapshot?.auction) ?? []
  const data = pool.filter(isValid)
  return <PoolTable columns={columns} data={data} />
}
