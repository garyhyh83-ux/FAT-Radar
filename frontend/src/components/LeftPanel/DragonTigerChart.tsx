import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'
import { useRadarStore } from '../../store/useRadarStore'
import type { DragonTigerItem } from '../../types/market'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const TEXT = '#E5E7EB'

const boardTypeLabel: Record<string, string> = { org: '机构', hot_money: '游资' }

interface Row { name: string; value: number; boardType: string }

function toRows(items: DragonTigerItem[]): Row[] {
  return items
    .filter((it) => typeof it.net_value === 'number')
    .map((it) => ({
      name: it.name ?? it.thscode ?? '--',
      value: +(it.net_value! / 1e8).toFixed(2),
      boardType: boardTypeLabel[it.board_type] ?? it.board_type,
    }))
    .sort((a, b) => b.value - a.value)
}

export default function DragonTigerChart() {
  const items = useRadarStore((s) => s.snapshot?.dragon_tiger) ?? []
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)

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
          const isOrg = r.boardType === '机构'
          const badge = isOrg
            ? '<span style="display:inline-block;background:#FF3B5C;color:#fff;border-radius:3px;padding:1px 6px;margin-right:6px;font-size:11px">机构</span>'
            : '<span style="display:inline-block;background:#FFB800;color:#1a1a1a;border-radius:3px;padding:1px 6px;margin-right:6px;font-size:11px">游资</span>'
          const amount = isOrg ? `机构净买 ${r.value}亿` : `游资 ${r.value}亿`
          return `${badge}${r.name}<br/>${amount}`
        },
      },
      grid: { left: 8, right: 32, top: 8, bottom: 8, containLabel: true },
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
          itemStyle: { color: r.value >= 0 ? RED : GREEN },
        })),
        barMaxWidth: 12,
      }],
    })
  }, [items])

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-green">龙虎榜净额</h2>
      <div className="relative" style={{ height: 260 }}>
        <div ref={ref} className="w-full h-full" />
        {items.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-gray text-sm">暂无数据</div>
        )}
      </div>
    </div>
  )
}
