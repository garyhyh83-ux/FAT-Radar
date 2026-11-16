import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount, reasonMatches } from '../../utils/formatters'
import type { FirstBoardSignal } from '../../types/market'

const col = createColumnHelper<FirstBoardSignal>()

const columns = [
  col.accessor('limit_up_time', { header: '封板' }),
  col.accessor('name', {
    header: '名称',
    cell: (c) => {
      const isMainline = c.row.original.tags.includes('主线')
      return (
        <span className={`inline-flex items-center gap-1 ${isMainline ? 'text-red font-medium' : ''}`}>
          {c.getValue()}
          {c.row.original.resealed && (
            <span className="px-1 rounded bg-green/20 text-green text-[10px]">[回封]</span>
          )}
        </span>
      )
    },
  }),
  col.accessor('reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  col.accessor('tags', { header: '标签', cell: (c) => c.getValue().join('/') || '-' }),
  col.accessor('score', { header: '分' }),
]

export default function FirstBoardTable() {
  const signals = useRadarStore((s) => s.snapshot?.first_board_signals) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const data = selectedSector ? signals.filter((sig) => reasonMatches(sig.reason, selectedSector)) : signals
  return <PoolTable columns={columns} data={data} rowClassName={(sig) => (sig.tags.includes('主线') ? 'bg-red/5' : '')} />
}
