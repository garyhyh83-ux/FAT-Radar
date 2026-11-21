import { useEffect, useState } from 'react'
import axios from 'axios'
import type { LadderMatrixData } from '../types/market'

const HAS = '#8B2433'   // 有板（连板）暗红
const EMPTY = '#3A141B' // 未有板 更暗红

function fmtDate(s: string | null | undefined): string {
  if (!s) return '—'
  const clean = s.replace(/-/g, '')
  if (clean.length < 8) return s
  return `${clean.slice(4, 6)}-${clean.slice(6, 8)}`
}

export default function LadderMatrix() {
  const [data, setData] = useState<LadderMatrixData | null>(null)

  useEffect(() => {
    let cancelled = false
    axios.get<LadderMatrixData>('/api/radar/ladder-matrix')
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!data) return <div className="text-gray text-sm p-2">加载连板天梯…</div>

  const { trade_date, limit_up_count, max_board, board_level_counts, max_board_trend, matrix } = data
  const trendMax = Math.max(1, ...max_board_trend.map((t) => t.max_board ?? 0))
  const dates = matrix.rows.map((r) => r.date)
  const levelRows = matrix.levels.map((level, li) => ({ level, counts: matrix.rows.map((r) => r.counts[li]) }))

  return (
    <div className="space-y-3">
      {/* 统计 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
        <span>交易日 <span className="text-[#E5E7EB] font-bold tabular">{fmtDate(trade_date)}</span></span>
        <span>涨停 <span className="text-[#FF3B5C] font-bold tabular">{limit_up_count}</span> 家</span>
        <span>最高连板 <span className="text-[#FFB800] font-bold tabular">{max_board ?? '—'}</span> 板</span>
        <span className="flex items-center gap-1.5 flex-wrap">
          {board_level_counts.map((b) => (
            <span key={b.level} className="px-1.5 py-0.5 rounded bg-panel text-[#E5E7EB] tabular">{b.level}板:{b.count}</span>
          ))}
        </span>
      </div>

      {/* 近 30 日最高板高度变化 */}
      <div>
        <div className="text-[10px] text-gray mb-1">近 30 日最高板高度变化</div>
        <div className="flex items-end gap-[2px] h-9">
          {max_board_trend.map((t, i) => (
            <div key={i} className="flex-1 rounded-t"
              style={{ height: `${((t.max_board ?? 0) / trendMax) * 100}%`, background: t.max_board ? HAS : EMPTY }}
              title={`${fmtDate(t.date)} ${t.max_board ?? 0}板`} />
          ))}
        </div>
      </div>

      {/* 连板天梯矩阵（横向：板位为行、日期为列） */}
      <div className="overflow-x-auto">
        <table className="border-collapse">
          <thead>
            <tr>
              <th className="text-[10px] text-gray font-normal text-left pr-2 pb-1 sticky left-0 bg-panel">板位</th>
              {dates.map((d) => (
                <th key={d} className="text-[9px] text-gray font-normal px-1 pb-1 whitespace-nowrap">{fmtDate(d)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {levelRows.map(({ level, counts }) => (
              <tr key={level}>
                <td className="text-[10px] text-gray pr-2 whitespace-nowrap sticky left-0 bg-panel">{level}</td>
                {counts.map((c, i) => (
                  <td key={i} className="p-[1px]">
                    <div className="w-[18px] h-[18px] flex items-center justify-center rounded-[3px] text-[9px] font-bold tabular"
                      style={{ background: c > 0 ? HAS : EMPTY, color: c > 0 ? '#fff' : 'transparent' }}>
                      {c > 0 ? c : ''}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="text-[10px] text-gray">数据源：同花顺金融数据 API · 连板天梯近 30 交易日 · 非投资建议</div>
    </div>
  )
}
