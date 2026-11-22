import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'
import axios from 'axios'
import type { BacktestResponse } from '../types/market'
import BacktestV2Cards from './BacktestV2Cards'
import LadderMatrix from './LadderMatrix'
import ReviewReport from './CenterPool/ReviewReport'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

export default function BacktestPanel() {
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const [empty, setEmpty] = useState(false)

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
    let cancelled = false
    axios.get<BacktestResponse>('/api/radar/backtest').then(({ data }) => {
      if (cancelled) return
      const series = data.series ?? []
      setEmpty(series.length === 0)
      const dates = series.map((d) => d.date)
      const toPct = (v: number | null) => (v == null ? null : +(v * 100).toFixed(2))
      chartRef.current?.setOption({
        backgroundColor: 'transparent',
        color: [AMBER, RED, '#F59E0B', '#10B981'],
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#11151F',
          borderColor: '#2A2F3A',
          textStyle: { color: TEXT },
        },
        legend: {
          textStyle: { color: TEXT },
          top: 0,
        },
        grid: { left: 40, right: 48, top: 36, bottom: 28 },
        xAxis: {
          type: 'category',
          data: dates,
          axisLine: { lineStyle: { color: '#2A2F3A' } },
          axisLabel: { color: TEXT },
        },
        yAxis: [
          {
            type: 'value',
            name: '家数',
            nameTextStyle: { color: TEXT },
            axisLabel: { color: TEXT },
            splitLine: { lineStyle: { color: '#1A1F2A' } },
          },
          {
            type: 'value',
            name: '百分比',
            nameTextStyle: { color: TEXT },
            axisLabel: { color: TEXT, formatter: '{value}%' },
            splitLine: { show: false },
          },
        ],
        series: [
          {
            name: '涨停家数',
            type: 'line',
            smooth: true,
            symbol: 'none',
            data: series.map((d) => d.limit_up_count ?? 0),
            itemStyle: { color: RED },
          },
          {
            name: '炸板',
            type: 'line',
            smooth: true,
            symbol: 'none',
            data: series.map((d) => d.open_count ?? 0),
            itemStyle: { color: AMBER },
          },
          {
            name: '封板率',
            type: 'line',
            yAxisIndex: 1,
            smooth: true,
            symbol: 'none',
            data: series.map((d) => toPct(d.seal_rate)),
            itemStyle: { color: '#38BDF8' },
          },
          {
            name: '晋级率(1→2)',
            type: 'line',
            yAxisIndex: 1,
            smooth: true,
            symbol: 'none',
            data: series.map((d) => toPct(d.promo_1to2)),
            itemStyle: { color: GREEN },
          },
        ],
      })
    }).catch(() => { setEmpty(true) })
    return () => { cancelled = true }
  }, [])

  return (
    <div className="space-y-3">
      <ReviewReport />
      <div className="relative" style={{ height: 220 }}>
        <div ref={ref} className="w-full h-full" />
        {empty && (
          <div className="absolute inset-0 flex items-center justify-center text-gray text-sm">暂无数据</div>
        )}
      </div>
      <BacktestV2Cards />
      <LadderMatrix />
    </div>
  )
}
