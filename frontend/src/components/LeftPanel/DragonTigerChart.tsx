import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'
import { useRadarStore } from '../../store/useRadarStore'
import type { DragonTigerItem } from '../../types/market'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

const boardTypeLabel: Record<string, string> = { org: '机构', hot_money: '游资' }
const MAX_BARS = 24

interface Row { name: string; value: number; boardType: string; org: boolean }

function toRows(items: DragonTigerItem[]): Row[] {
  const rows: Row[] = items
    .filter((it) => typeof it.net_value === 'number')
    .map((it) => ({
      name: it.name ?? it.thscode ?? '--',
      value: +(it.net_value! / 1e8).toFixed(2),
      boardType: boardTypeLabel[it.board_type] ?? it.board_type,
      org: it.board_type === 'org',
    }))
  // 只取净额绝对值最大的前 N 名，避免上百根柱子挤成一团
  rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
  const top = rows.slice(0, MAX_BARS)
  top.sort((a, b) => b.value - a.value)
  return top
}

export default function DragonTigerChart() {
  const items = useRadarStore((s) => s.snapshot?.dragon_tiger) ?? []
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)

  const orgCount = items.filter((it) => it.board_type === 'org').length
  const hmCount = items.length - orgCount

  useEffect(() => {
    if (!ref.current) return
    const chart = echarts.init(ref.current)
    chartRef.current = chart
    const onResize = () => chart.resize()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!chartRef.current) return
    const rows = toRows(items)
    chartRef.current.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        backgroundColor: '#11151F',
        borderColor: '#2A2F3A',
        textStyle: { color: TEXT },
        formatter: (p: any) => {
          const r = p.data as Row
          const badge = r.org
            ? '<span style="display:inline-block;background:#FF3B5C;color:#fff;border-radius:3px;padding:1px 6px;margin-right:6px;font-size:11px">机构</span>'
            : '<span style="display:inline-block;background:#FFB800;color:#1a1a1a;border-radius:3px;padding:1px 6px;margin-right:6px;font-size:11px">游资</span>'
          const amount = r.value >= 0 ? `净买 ${r.value}亿` : `净卖 ${Math.abs(r.value)}亿`
          return `${badge}${r.name}<br/>${amount}`
        },
      },
      grid: { left: 8, right: 40, top: 20, bottom: 16, containLabel: true },
      xAxis: {
        type: 'value',
        name: '净额(亿)',
        nameTextStyle: { color: TEXT },
        axisLabel: { color: TEXT },
        splitLine: { lineStyle: { color: '#1A1F2A' } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((r) => r.name),
        axisLabel: { color: TEXT, fontSize: 11 },
        axisLine: { lineStyle: { color: '#2A2F3A' } },
      },
      series: [{
        type: 'bar',
        data: rows.map((r) => ({
          value: r.value,
          boardType: r.boardType,
          name: r.name,
          org: r.org,
          itemStyle: { color: r.value >= 0 ? RED : GREEN },
        })),
        barMaxWidth: 12,
      }],
    })
  }, [items])

  return (
    <div className="relative flex flex-col h-full min-h-[320px]">
      <div className="flex items-center gap-3 mb-1 text-xs text-[#9CA3AF]">
        <span className="text-[#E5E7EB] font-medium">龙虎榜</span>
        <span className="flex items-center gap-1">
          <i className="inline-block w-2 h-2 rounded-full" style={{ background: RED }} />
          机构 {orgCount}
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block w-2 h-2 rounded-full" style={{ background: AMBER }} />
          游资 {hmCount}
        </span>
        <span className="ml-auto text-[#6B7280]">净额绝对值前 {MAX_BARS} 名</span>
      </div>
      <div ref={ref} className="flex-1 w-full" />
      {items.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-gray text-sm">暂无数据</div>
      )}
    </div>
  )
}
