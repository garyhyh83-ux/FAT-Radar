import { useMemo } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount, hasConcept } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()

function isMainline(it: LimitUpPoolItem, mainlineName: string | null): boolean {
  return !!mainlineName && hasConcept(it.concepts, mainlineName)
}

function buildColumns(mainlineName: string | null) {
  return [
    col.accessor('limit_up_time', { header: '封板', cell: (c) => c.getValue() || '-' }),
    col.accessor('name', {
      header: '名称',
      cell: (c) => {
        const main = isMainline(c.row.original, mainlineName)
        return (
          <span className="inline-flex items-center gap-1">
            <span className={main ? 'text-red font-medium mainline-name' : ''}>{c.getValue()}</span>
            {main && <span className="px-1 rounded bg-amber/20 text-amber text-[10px]">主线</span>}
            {c.row.original.resealed && (
              <span className="px-1 rounded bg-green/20 text-green text-[10px]">[回封]</span>
            )}
          </span>
        )
      },
    }),
    col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
    col.accessor('continue_day_text', { header: '连板', cell: (c) => c.getValue() ?? '-' }),
    col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
    col.accessor('open_times', {
      header: '开板',
      cell: (c) => {
        const v = c.getValue()
        return v != null && v > 0 ? v : '-'
      },
    }),
  ]
}

export default function LimitUpTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool) ?? []
  const mainSectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const selectedThemeCodes = useRadarStore((s) => s.selectedThemeCodes)

  const mainlineName = useMemo(
    () => mainSectors.find((s) => s.label === '主线')?.name ?? null,
    [mainSectors],
  )
  const columns = useMemo(() => buildColumns(mainlineName), [mainlineName])

  const data = useMemo(() => {
    let list = [...pool].sort((a, b) =>
      (a.limit_up_time || '99:99').localeCompare(b.limit_up_time || '99:99'),
    )
    if (selectedThemeCodes) list = list.filter((it) => selectedThemeCodes.includes(it.thscode))
    else if (selectedSector) list = list.filter((it) => hasConcept(it.concepts, selectedSector))
    return list
  }, [pool, selectedSector, selectedThemeCodes])

  return (
    <PoolTable columns={columns} data={data} />
  )
}
