import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'
import axios from 'axios'
import type { KlineResponse } from '../../types/market'
import { formatAmount } from '../../utils/formatters'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const YELLOW = '#FFD700'
const PURPLE = '#A855F7'
const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

function fmtDate(ms: number): string {
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function calcMA(closes: number[], n: number): (number | null)[] {
  const out: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i]
    if (i >= n) sum -= closes[i - n]
    out.push(i >= n - 1 ? sum / n : null)
  }
  return out
}

// 涨停板阈值：主板 10%、创业板/科创板 20%、北交所 30%
function limitPct(thscode: string): number {
  const t = (thscode || '').split('.')[0]
  if (t.startsWith('30') || t.startsWith('68')) return 0.20
  if (t.startsWith('8') || t.startsWith('4')) return 0.30
  return 0.10
}

function pct(v: number | null | undefined): string {
  if (v == null) return '—'
  return `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`
}

const RANGE_OPTIONS: { key: 'all' | number; label: string }[] = [
  { key: 90, label: '90日' },
  { key: 180, label: '180日' },
  { key: 'all', label: '全部' },
]

export default function KLineChart({ thscode, name }: { thscode: string; name?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const [data, setData] = useState<KlineResponse | null>(null)
  const [range, setRange] = useState<'all' | number>(90)

  useEffect(() => {
    let cancelled = false
    axios.get<KlineResponse>(`/api/radar/stock-kline/${thscode}`)
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [thscode])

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
    if (!data || !chartRef.current || data.bars.length === 0) return
    const bars = data.bars
    const dates = bars.map((b) => fmtDate(b.date_ms))
    const limit = limitPct(thscode)
    const ohlc = bars.map((b, i) => {
      const prev = i > 0 ? bars[i - 1].close_price : 0
      const change = prev > 0 ? (b.close_price - prev) / prev : 0
      const isLimitUp = change >= limit - 0.002
      const isLimitDown = change <= -(limit - 0.002)
      return {
        value: [b.open_price, b.close_price, b.low_price, b.high_price],
        itemStyle: isLimitUp
          ? { color: YELLOW, color0: YELLOW, borderColor: YELLOW, borderColor0: YELLOW }
          : isLimitDown
          ? { color: PURPLE, color0: PURPLE, borderColor: PURPLE, borderColor0: PURPLE }
          : undefined,
      }
    })
    const closes = bars.map((b) => b.close_price)
    const volumes = bars.map((b) => ({
      value: b.volume,
      itemStyle: { color: b.close_price >= b.open_price ? RED : GREEN },
    }))

    const total = bars.length
    const startPct = range === 'all' ? 0 : Math.max(0, ((total - Number(range)) / total) * 100)

    chartRef.current.setOption({
      backgroundColor: 'transparent',
      animation: false,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        backgroundColor: '#11151F',
        borderColor: '#2A2F3A',
        textStyle: { color: TEXT, fontSize: 11 },
        formatter: (params: any[]) => {
          const idx = params[0]?.dataIndex ?? 0
          const b = bars[idx]
          if (!b) return ''
          const up = b.close_price >= b.open_price
          const color = up ? RED : GREEN
          const sign = up ? '涨' : '跌'
          const chg = b.open_price ? ((b.close_price - b.open_price) / b.open_price * 100).toFixed(2) : '0.00'
          return `<div style="font-size:11px;line-height:1.6">
            <div>${dates[idx]}</div>
            <div>开 ${b.open_price}　高 ${b.high_price}</div>
            <div>低 ${b.low_price}　收 <b style="color:${color}">${b.close_price}</b></div>
            <div>${sign} <b style="color:${color}">${chg}%</b>　量 ${(b.volume / 10000).toFixed(0)}万手</div>
            <div>额 ${formatAmount(b.turnover)}</div>
          </div>`
        },
      },
      legend: {
        data: ['日K', 'MA5', 'MA20', 'MA60'],
        textStyle: { color: TEXT, fontSize: 10 },
        top: 0,
        right: 0,
      },
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      grid: [
        { left: 62, right: 20, top: 28, height: '55%' },
        { left: 62, right: 20, top: '73%', height: '16%' },
      ],
      xAxis: [
        { type: 'category', data: dates, gridIndex: 0, axisLabel: { show: false }, axisLine: { lineStyle: { color: '#2A2F3A' } } },
        { type: 'category', data: dates, gridIndex: 1, axisLabel: { color: '#6B7280', fontSize: 10 }, axisLine: { lineStyle: { color: '#2A2F3A' } } },
      ],
      yAxis: [
        { scale: true, gridIndex: 0, axisLabel: { color: '#6B7280', fontSize: 10 }, splitLine: { lineStyle: { color: '#1A1F2A' } } },
        { scale: true, gridIndex: 1, axisLabel: { color: '#6B7280', fontSize: 10, formatter: (v: number) => `${(v / 10000).toFixed(0)}万` }, splitLine: { show: false } },
      ],
      dataZoom: [
        { type: 'inside', xAxisIndex: [0, 1], start: startPct, end: 100 },
      ],
      series: [
        { name: '日K', type: 'candlestick', data: ohlc, itemStyle: { color: RED, color0: GREEN, borderColor: RED, borderColor0: GREEN } },
        { name: 'MA5', type: 'line', data: calcMA(closes, 5), smooth: true, showSymbol: false, lineStyle: { width: 1, color: TEXT } },
        { name: 'MA20', type: 'line', data: calcMA(closes, 20), smooth: true, showSymbol: false, lineStyle: { width: 1, color: AMBER } },
        { name: 'MA60', type: 'line', data: calcMA(closes, 60), smooth: true, showSymbol: false, lineStyle: { width: 1, color: '#38BDF8' } },
        { name: '成交量', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: volumes },
      ],
    }, true)
  }, [data, range, thscode])

  const ind = data?.indicators
  const snap = data?.snapshot

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm font-bold text-white">
          日K
          {name && <span className="text-gray font-normal ml-1 text-xs">{name}（{thscode.split('.')[0]}）</span>}
        </div>
        <div className="flex rounded border border-[#2A2F3A] overflow-hidden text-xs">
          {RANGE_OPTIONS.map((r) => (
            <button key={r.label} onClick={() => setRange(r.key)}
              className={`px-2.5 py-1 transition-colors ${range === r.key ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* 指标 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="text-gray">区间涨跌 <span className="tabular font-bold" style={{ color: (ind?.range_change ?? 0) >= 0 ? RED : GREEN }}>{pct(ind?.range_change)}</span></span>
        <span className="text-gray">MA5 <span className="tabular text-white">{ind?.ma5 != null ? ind.ma5.toFixed(2) : '—'}</span></span>
        <span className="text-gray">MA20 <span className="tabular text-amber">{ind?.ma20 != null ? ind.ma20.toFixed(2) : '—'}</span></span>
        <span className="text-gray">MA60 <span className="tabular" style={{ color: '#38BDF8' }}>{ind?.ma60 != null ? ind.ma60.toFixed(2) : '—'}</span></span>
        <span className="text-gray">60日最大回撤 <span className="tabular" style={{ color: GREEN }}>{pct(ind?.max_drawdown_60)}</span></span>
        <span className="text-gray">20日均额 <span className="tabular text-white">{ind?.avg_turnover_20 != null ? formatAmount(ind.avg_turnover_20) : '—'}</span></span>
        {snap && snap.price_change_ratio_pct != null && (
          <span className="text-gray">现价 <span className="tabular font-bold" style={{ color: snap.price_change_ratio_pct >= 0 ? RED : GREEN }}>{snap.last_price?.toFixed(2)}（{snap.price_change_ratio_pct >= 0 ? '+' : ''}{snap.price_change_ratio_pct.toFixed(2)}%）</span></span>
        )}
      </div>

      <div ref={ref} className="w-full" style={{ height: 480 }} />

      <div className="text-[10px] text-gray">前复权日K · 滚轮缩放 / 拖拽平移 · 数据源：同花顺金融数据 API · 非投资建议</div>
    </div>
  )
}
