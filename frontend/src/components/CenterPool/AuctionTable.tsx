import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { AuctionItem } from '../../types/market'

const col = createColumnHelper<AuctionItem>()
const columns = [
  col.accessor('name', { header: '名称' }),
  col.accessor('auction_pct', { header: '竞价涨幅', cell: (c) => `${c.getValue().toFixed(2)}%` }),
  col.accessor('auction_yesterday_ratio_pct', { header: '竞价/昨量', cell: (c) => `${c.getValue().toFixed(1)}%` }),
  col.accessor('auction_amount', { header: '竞价金额', cell: (c) => formatAmount(c.getValue()) }),
  col.accessor('auction_unmatched', { header: '未匹配量' }),
]

export default function AuctionTable() {
  const pool = useRadarStore((s) => s.snapshot?.auction) ?? []
  return <PoolTable columns={columns} data={pool} />
}
