import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'
import { useRadarStore } from '../../store/useRadarStore'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const GRAY = '#6B7280'
const TEXT = '#E5E7EB'
const PULSE = '#FFD166'

function colorOf(pct: number | null): string {
  if (pct == null) return GRAY
  return pct > 0 ? RED : GREEN
}

export default function SectorPanel() {
  const sectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const recentNewLimitUps = useRadarStore((s) => s.recentNewLimitUps)
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    if (!ref.current) return
    const chart = echarts.init(ref.current)
    chartRef.current = chart
    const onResize = () => chart.resize()
    window.addEventListener('resize', onResize)
    chart.on('click', (p: any) => {
      const { selectedSector, setSelectedSector } = useRadarStore.getState()
      if (p?.name && p.name === selectedSector) setSelectedSector(null)
      else if (p?.name) setSelectedSector(p.name)
    })
    return () => {
      window.removeEventListener('resize', onResize)
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!chartRef.current) return
    const now = Date.now()
    const cutoff = now - 180000
    const countMap = new Map<string, number>()
    for (const r of recentNewLimitUps) {
      if (r.ts < cutoff) continue
      countMap.set(r.sector, (countMap.get(r.sector) ?? 0) + 1)
    }
    chartRef.current.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        backgroundColor: '#11151F',
        borderColor: '#2A2F3A',
        textStyle: { color: TEXT },
        formatter: (p: any) => {
          const pct = p.data?.pct
          const pctText = pct == null ? '--' : `${pct.toFixed(2)}%`
          const board = p.data?.board
          const boardText = board >= 2 ? `<br/>脉冲：+${board}板` : ''
          const label = p.data?.label ? `<br/>标签：${p.data.label}` : ''
          return `${p.name}<br/>家数：${p.value}<br/>涨跌幅：${pctText}${boardText}${label}`
        },
      },
      series: [{
        type: 'treemap',
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        label: {
          show: true,
          color: '#FFFFFF',
          fontSize: 10,
          overflow: 'breakAll',
          formatter: (p: any) => {
            const board = p.data?.board
            const suffix = board >= 2 ? ` +${board}板` : ''
            const main = p.data?.label === '主线' ? '【主线】' : ''
            return `${main}${p.name}${suffix}\n${p.value}`
          },
        },
        itemStyle: { borderColor: '#0B0E14', borderWidth: 1, gapWidth: 1 },
        data: sectors.map((s) => {
          const board = countMap.get(s.name) ?? 0
          const pulse = board >= 2
          const isMain = s.label === '主线'
          return {
            name: s.name,
            value: s.limit_up_count,
            pct: s.index_pct,
            board,
            label: s.label,
            itemStyle: { color: isMain ? RED : (pulse ? PULSE : colorOf(s.index_pct)) },
          }
        }),
      }],
    })
  }, [sectors, recentNewLimitUps])

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">主线题材</h2>
      <p className="text-xs text-gray mb-2">点击题材下钻，再点取消</p>
      <div className="relative h-60 overflow-hidden">
        <div ref={ref} className="h-60 w-full" />
        {sectors.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-gray text-sm">暂无数据</div>
        )}
      </div>
    </div>
  )
}
