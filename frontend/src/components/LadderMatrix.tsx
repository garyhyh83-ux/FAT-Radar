import { Fragment, useEffect, useState } from 'react'
import axios from 'axios'
import type { LadderMatrixData } from '../types/market'

const HAS = '#8B2433'   // 有板（连板）暗红
const EMPTY = '#3A141B' // 未有板 更暗红
const GOLD = '#dfb45b'  // 5板情绪阈值分隔线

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

  const { trade_date, limit_up_count, max_board, board_level_counts, matrix } = data
  // 高位板在上、2板在下，预留到 11板（8板~11板为保留空行）
  const DISPLAY_LEVELS = ['11板', '10板', '9板', '8板', '7板+', '6板', '5板', '4板', '3板', '2板']
  // 反转：从左到右 过去 → 现在
  const rows = [...matrix.rows].reverse()
  const dates = rows.map((r) => r.date)
  const levelRows = DISPLAY_LEVELS.map((level, li) => ({
    level,
    counts: rows.map((r) => (li < 4 ? 0 : r.counts[9 - li])),
  }))

  return (
    <div className="space-y-2.5">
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

      {/* 连板天梯矩阵（横向铺满：高位板在上、日期为列过去→现在，日期在下方，长方形格） */}
      <div className="flex flex-col gap-[2px]">
        {levelRows.map(({ level, counts }) => (
          <Fragment key={level}>
            <div className="flex items-center gap-[2px]">
              <div className="w-9 shrink-0 text-[10px] text-gray text-right pr-1">{level}</div>
              <div className="flex-1 flex gap-[2px]">
                {counts.map((c, i) => (
                  <div key={i} className="flex-1 h-[16px] flex items-center justify-center rounded-[2px] text-[9px] font-bold tabular"
                    style={{ background: c > 0 ? HAS : EMPTY, color: c > 0 ? '#fff' : 'transparent' }}>
                    {c > 0 ? c : ''}
                  </div>
                ))}
              </div>
            </div>
            {level === '5板' && <div className="h-[2px] rounded-full" style={{ background: GOLD }} />}
          </Fragment>
        ))}
        {/* 底部日期行（过去 → 现在） */}
        <div className="flex items-center gap-[2px]">
          <div className="w-9 shrink-0" />
          <div className="flex-1 flex gap-[2px]">
            {dates.map((d) => (
              <div key={d} className="flex-1 flex justify-center items-end h-7">
                <span className="[writing-mode:vertical-rl] text-[9px] text-gray whitespace-nowrap leading-none">{fmtDate(d)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="text-[10px] text-gray">数据源：同花顺金融数据 API · 连板天梯近 30 交易日 · 非投资建议</div>
    </div>
  )
}
