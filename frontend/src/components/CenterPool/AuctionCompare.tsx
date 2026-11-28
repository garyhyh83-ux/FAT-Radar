import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount, pctColor } from '../../utils/formatters'
import type { AuctionSealCompareItem, FirstBoardOneLineItem, AuctionBenchmarkItem } from '../../types/market'

const cmp = createColumnHelper<AuctionSealCompareItem>()
const one = createColumnHelper<FirstBoardOneLineItem>()
const bm = createColumnHelper<AuctionBenchmarkItem>()

function sealCell(v: number | null) {
  return v != null ? formatAmount(v) : '-'
}

function signedCell(v: number | null, bold = false) {
  if (v == null) return <span className="text-gray">-</span>
  return (
    <span className={`tabular ${bold ? 'font-bold ' : ''}${v >= 0 ? 'text-red' : 'text-green'}`}>
      {v >= 0 ? '+' : '-'}{formatAmount(Math.abs(v))}
    </span>
  )
}

function makeCompareColumns(maxBoard: number) {
  return [
    cmp.accessor('name', {
      header: '名称',
      cell: (c) => {
        const isLeader = maxBoard > 0 && c.row.original.continue_day_cnt === maxBoard
        return <span className={isLeader ? 'text-red font-bold' : ''}>{c.getValue()}</span>
      },
    }),
    cmp.accessor('continue_day_cnt', { header: '连板', cell: (c) => { const v = c.getValue(); return v != null ? `${v + 1}板` : '-' } }),
    cmp.accessor('auction_pct', {
      header: '竞价涨幅',
      cell: (c) => {
        const v = c.getValue()
        if (v == null) return <span className="text-gray">-</span>
        return <span className={`tabular ${pctColor(v)}`}>{v > 0 ? '+' : ''}{v.toFixed(2)}%</span>
      },
    }),
    cmp.accessor('today_seal', { header: '今日封单', cell: (c) => sealCell(c.getValue()) }),
    cmp.accessor('yesterday_seal', { header: '昨日封单', cell: (c) => sealCell(c.getValue()) }),
    cmp.accessor('diff', { header: '差异', cell: (c) => signedCell(c.getValue(), true) }),
    cmp.accessor('add_amount', { header: '9:20加单', cell: (c) => signedCell(c.getValue()) }),
    cmp.accessor('limit_up_reason', { header: '昨日涨停原因', cell: (c) => c.getValue() ?? '-' }),
  ]
}

const oneLineColumns = [
  one.accessor('name', { header: '名称' }),
  one.accessor('reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  one.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  one.accessor('limit_up_time', { header: '封板时间' }),
]

const benchmarkColumns = [
  bm.accessor('name', { header: '名称' }),
  bm.accessor('auction_pct', {
    header: '竞价涨幅',
    cell: (c) => {
      const v = c.getValue()
      return <span className={`tabular ${pctColor(v)}`}>{v > 0 ? '+' : ''}{v.toFixed(2)}%</span>
    },
  }),
  bm.accessor('tags', { header: '题材', cell: (c) => (c.getValue() || []).join(' / ') }),
]

export default function AuctionCompare() {
  const compare = useRadarStore((s) => s.snapshot?.auction_seal_compare) ?? []
  const oneLine = useRadarStore((s) => s.snapshot?.first_board_one_line) ?? []
  const benchmark = useRadarStore((s) => s.snapshot?.auction_benchmark) ?? []
  const maxBoard = Math.max(0, ...compare.map((c) => c.continue_day_cnt))
  const compareColumns = makeCompareColumns(maxBoard)
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-bold mb-2 text-amber">2板+连板竞价封单对比</h2>
        <PoolTable columns={compareColumns} data={compare} />
      </div>
      <div>
        <h2 className="text-sm font-bold mb-2 text-green">今日首板一字封单</h2>
        <PoolTable columns={oneLineColumns} data={oneLine} />
      </div>
      <div>
        <h2 className="text-sm font-bold mb-2 text-cyan-300">短线风向标竞价基准</h2>
        <PoolTable columns={benchmarkColumns} data={benchmark} />
      </div>
    </div>
  )
}
