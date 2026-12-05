import { useMemo } from 'react'
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { LimitUpPoolItem, FirstBoardSignal } from '../../types/market'

const poolCol = createColumnHelper<LimitUpPoolItem>()
const signalCol = createColumnHelper<FirstBoardSignal>()

const mainlineColumns = [
  poolCol.accessor('continue_day_text', { header: '连板', cell: (c) => c.getValue() ?? '-' }),
  poolCol.accessor('name', {
    header: '名称',
    cell: (c) => <span className="text-red font-medium">{c.getValue()}</span>,
  }),
  poolCol.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  poolCol.accessor('limit_up_time', { header: '封板时间', cell: (c) => c.getValue() ?? '-' }),
  poolCol.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  poolCol.accessor('turnover', {
    header: '成交额',
    cell: (c) => {
      const v = c.getValue()
      return v != null ? formatAmount(v) : '-'
    },
  }),
  poolCol.accessor('turnover_ratio_pct', {
    header: '换手率',
    cell: (c) => {
      const v = c.getValue()
      return v != null ? `${v.toFixed(2)}%` : '-'
    },
  }),
]

const candidateColumns = [
  signalCol.accessor('name', {
    header: '名称',
    cell: (c) => <span className="text-amber font-medium">{c.getValue()}</span>,
  }),
  signalCol.accessor('thscode', { header: '代码', cell: (c) => c.getValue()?.split('.')[0] ?? '-' }),
  signalCol.accessor('reason', { header: '涨停原因', cell: (c) => c.getValue() ?? '-' }),
  signalCol.accessor('limit_up_time', { header: '封板时间', cell: (c) => c.getValue() ?? '-' }),
  signalCol.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  signalCol.accessor('tags', {
    header: '一进二标签',
    cell: (c) => (
      <span className="flex gap-1 flex-wrap">
        {(c.getValue() ?? []).map((t) => (
          <span key={t} className="px-1 rounded bg-amber/20 text-amber text-[10px]">{t}</span>
        ))}
      </span>
    ),
  }),
  signalCol.accessor('score', {
    header: '评分',
    cell: (c) => <span className="tabular font-bold">{c.getValue()}/3</span>,
  }),
]

export default function MainlineBoard() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool) ?? []
  const themeRank = useRadarStore((s) => s.snapshot?.theme_rank) ?? []
  const signals = useRadarStore((s) => s.snapshot?.first_board_signals) ?? []

  const mainline = themeRank[0]
  const mainlineCodes = useMemo(() => mainline?.codes ?? [], [mainline])

  // 主线涨停的所有个股：按涨停板数从高到低，同梯队按涨停时间前后排序，包括首板
  const mainlineStocks = useMemo(() => {
    return pool
      .filter((it) => mainlineCodes.includes(it.thscode))
      .sort((a, b) => {
        const boardDiff = (b.continue_day_cnt ?? 0) - (a.continue_day_cnt ?? 0)
        if (boardDiff !== 0) return boardDiff
        return (a.limit_up_time || '99:99').localeCompare(b.limit_up_time || '99:99')
      })
  }, [pool, mainlineCodes])

  // 符合一进二的首板个股（主线内的首板，评分从高到低，同分按封板时间）
  const candidates = useMemo(() => {
    return signals
      .filter((s) => mainlineCodes.includes(s.thscode))
      .sort((a, b) => {
        const scoreDiff = (b.score ?? 0) - (a.score ?? 0)
        if (scoreDiff !== 0) return scoreDiff
        return (a.limit_up_time || '99:99').localeCompare(b.limit_up_time || '99:99')
      })
  }, [signals, mainlineCodes])

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-[3px] h-[14px] bg-red rounded-sm" />
        <span className="text-sm font-bold text-red">主线：{mainline?.name ?? '待判定'}</span>
        {mainline?.completeness && (
          <span className="px-1.5 rounded bg-red/20 text-red text-[10px]">{mainline.completeness}</span>
        )}
        <span className="text-[10px] text-gray ml-auto">
          主线涨停 {mainlineStocks.length} 只 · 一进二候选 {candidates.length} 只
        </span>
      </div>

      {/* 主线涨停所有个股（连板梯队） */}
      <div className="border border-[#4A6488] bg-panel rounded overflow-hidden">
        <div className="px-3 py-2 border-b border-panel">
          <span className="text-xs font-bold text-red">主线涨停个股</span>
          <span className="text-[10px] text-gray ml-2">按连板数从高到低 · 同梯队按涨停时间</span>
        </div>
        <PoolTable columns={mainlineColumns} data={mainlineStocks} />
      </div>

      {/* 符合一进二的首板个股 */}
      <div className="border border-amber/40 bg-panel rounded overflow-hidden">
        <div className="px-3 py-2 border-b border-panel">
          <span className="text-xs font-bold text-amber">符合一进二的首板个股</span>
          <span className="text-[10px] text-gray ml-2">主线内首板 · 小市值/时间先锋评分</span>
        </div>
        <PoolTable columns={candidateColumns} data={candidates} />
      </div>
    </div>
  )
}
