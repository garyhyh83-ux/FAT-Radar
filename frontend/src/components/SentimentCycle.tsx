import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'
import { useRadarStore } from '../store/useRadarStore'

const PHASES = ['冰点期', '发酵期', '高潮期', '退潮期']
const COLORS: Record<string, string> = {
  '冰点期': '#6B7280',
  '发酵期': '#FFB800',
  '高潮期': '#FF3B5C',
  '退潮期': '#00D084',
}

export default function SentimentCycle() {
  const sentiment = useRadarStore((s) => s.snapshot?.stats?.sentiment)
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
    if (!chartRef.current || !sentiment) return
    const data = PHASES.map((p) => ({
      name: p,
      value: 1,
      itemStyle: { color: COLORS[p], opacity: p === sentiment.phase ? 1 : 0.15 },
    }))
    chartRef.current.setOption({
      backgroundColor: 'transparent',
      title: {
        text: sentiment.phase,
        left: 'center',
        top: '40%',
        textStyle: { color: COLORS[sentiment.phase], fontSize: 14, fontWeight: 'bold' },
      },
      series: [{
        type: 'pie',
        radius: ['60%', '85%'],
        label: { show: false },
        itemStyle: { borderColor: '#0B0E14', borderWidth: 1 },
        data,
      }],
    })
  }, [sentiment])

  if (!sentiment) return null
  return (
    <div className="bg-panel rounded p-3 w-36 flex flex-col shrink-0 animate-breath">
      <h2 className="text-sm font-bold mb-2 text-amber">市场情绪</h2>
      <div className="flex-1 flex flex-col items-center justify-center">
        <div ref={ref} className="w-28 h-28" />
        <div className="text-[10px] text-gray text-center mt-1 leading-tight">{sentiment.advice}</div>
      </div>
    </div>
  )
}
