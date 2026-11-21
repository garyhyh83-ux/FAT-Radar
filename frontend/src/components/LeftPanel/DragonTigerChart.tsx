import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'
import axios from 'axios'
import type { DragonTigerFlowData, DragonTigerFlowConcept } from '../../types/market'

const UP = '#FF5B68'
const DOWN = '#24C7A5'
const ACCENT = '#4C8DFF'
const MUTED = '#91A5BC'
const TEXT = '#EAF2FF'

type Board = 'all' | 'org' | 'hot'

const BOARDS: { key: Board; label: string }[] = [
  { key: 'all', label: '全部榜' },
  { key: 'org', label: '机构榜' },
  { key: 'hot', label: '游资榜' },
]

const RANGES: { days: number; label: string }[] = [
  { days: 1, label: '当天' },
  { days: 5, label: '5日' },
]

function yi(v: number): string {
  return `${(v / 1e8).toFixed(1)}亿`
}
function signedYi(v: number): string {
  return `${v >= 0 ? '+' : ''}${yi(v)}`
}
function flowColor(end: number, i: number): string {
  if (end >= 0) return ['#FFB4AE', '#FF9A96', '#FF817F', '#FF6D73', '#FF5B68', '#E5484D'][i % 6]
  return ['#8FE3CB', '#70D9BD', '#52CFB0', '#38C4A4', '#24B995', '#087F5B'][i % 6]
}

// Top5 净流入 + Top5 净流出（共 10 只）
function topFlowStocks(stocks: { name: string; net: number }[]) {
  const pos = stocks.filter((s) => s.net >= 0).slice(0, 5)
  const neg = stocks.filter((s) => s.net < 0).slice(-5)
  return [...pos, ...neg]
}

// Top5 净流入概念 + Top5 净流出概念（共 10 个）
function topConcepts(concepts: DragonTigerFlowConcept[]) {
  const pos = concepts.filter((c) => c.end >= 0).slice(0, 5)
  const neg = concepts.filter((c) => c.end < 0).slice(0, 5)
  return [...pos, ...neg]
}

export default function DragonTigerChart() {
  const [days, setDays] = useState(5)
  const [board, setBoard] = useState<Board>('all')
  const [data, setData] = useState<DragonTigerFlowData | null>(null)
  const [selIdx, setSelIdx] = useState(0)

  const lineRef = useRef<HTMLDivElement>(null)
  const sankeyRef = useRef<HTMLDivElement>(null)
  const barsRef = useRef<HTMLDivElement>(null)
  const lineC = useRef<echarts.ECharts>()
  const sankeyC = useRef<echarts.ECharts>()
  const barsC = useRef<echarts.ECharts>()

  useEffect(() => {
    let cancelled = false
    axios.get<DragonTigerFlowData>(`/api/radar/dragon-tiger-flow?days=${days}`)
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [days])

  useEffect(() => {
    const onResize = () => { lineC.current?.resize(); sankeyC.current?.resize(); barsC.current?.resize() }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      lineC.current?.dispose(); sankeyC.current?.dispose(); barsC.current?.dispose()
      lineC.current = undefined; sankeyC.current = undefined; barsC.current = undefined
    }
  }, [])

  const concepts = data?.concepts ?? []
  const valuesKey: 'values' | 'org_values' | 'hot_values' =
    board === 'org' ? 'org_values' : board === 'hot' ? 'hot_values' : 'values'
  const dates = data?.trade_dates ?? []
  const shownConcepts = topConcepts(concepts)

  useEffect(() => {
    // 图表容器在数据加载后才渲染，故在此懒初始化
    if (lineRef.current && !lineC.current) lineC.current = echarts.init(lineRef.current)
    if (sankeyRef.current && !sankeyC.current) sankeyC.current = echarts.init(sankeyRef.current)
    if (barsRef.current && !barsC.current) barsC.current = echarts.init(barsRef.current)

    if (!data || shownConcepts.length === 0) return
    const idx = Math.min(selIdx, shownConcepts.length - 1)
    const sel = shownConcepts[idx]

    lineC.current?.setOption({
      backgroundColor: 'transparent',
      grid: { left: 58, right: 210, top: 22, bottom: 30 },
      xAxis: {
        type: 'category',
        data: dates.map((_, i) => `D-${dates.length - 1 - i}`),
        axisLine: { lineStyle: { color: '#203247' } },
        axisLabel: { color: MUTED, fontSize: 9, interval: Math.max(0, Math.floor(dates.length / 5) - 1) },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: MUTED, fontSize: 9 },
        splitLine: { lineStyle: { color: '#203247' } },
        name: '累计净额（亿）',
        nameTextStyle: { color: MUTED, fontSize: 9 },
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#050B13',
        borderColor: '#20344A',
        textStyle: { color: TEXT, fontSize: 11 },
        valueFormatter: (v: any) => yi(Number(v)),
      },
      series: shownConcepts.map((c, i) => ({
        type: 'line',
        name: c.name,
        data: c[valuesKey].map((v) => v / 1e8),
        showSymbol: false,
        lineStyle: { width: i === idx ? 3 : 1.2 },
        itemStyle: { color: flowColor(c.end, i) },
        emphasis: { focus: 'series' },
        endLabel: {
          show: true,
          formatter: () => `${c.name} ${signedYi(c.end)}`,
          distance: 12,
          color: flowColor(c.end, i),
          fontSize: i === idx ? 11 : 10,
          fontWeight: i === idx ? 'bold' : 'normal',
        },
      })),
    }, true)

    // 机构/游资/其他 → 概念 → 股票 Sankey
    const other = sel.end - sel.org - sel.hot
    const stocks = topFlowStocks(sel.stocks)
    sankeyC.current?.setOption({
      backgroundColor: 'transparent',
      tooltip: { backgroundColor: '#050B13', borderColor: '#20344A', textStyle: { color: TEXT, fontSize: 11 } },
      series: [{
        type: 'sankey',
        left: 8, right: 130, top: 12, bottom: 12,
        nodeWidth: 14, nodeGap: 12,
        nodeAlign: 'justify',
        label: { color: TEXT, fontSize: 10 },
        emphasis: { focus: 'adjacency' },
        data: [
          { name: '机构' }, { name: '游资' }, { name: '其他' }, { name: sel.name },
          ...stocks.map((s) => ({ name: s.name })),
        ],
        links: [
          { source: '机构', target: sel.name, value: Math.abs(sel.org) / 1e8 },
          { source: '游资', target: sel.name, value: Math.abs(sel.hot) / 1e8 },
          { source: '其他', target: sel.name, value: Math.abs(other) / 1e8 },
          ...stocks.map((s) => ({ source: sel.name, target: s.name, value: Math.abs(s.net) / 1e8 })),
        ],
        lineStyle: { color: 'source', opacity: 0.35, curveness: 0.5 },
        itemStyle: { color: '#4C8DFF', borderColor: '#4C8DFF' },
      }],
    }, true)

    // 个股正负贡献（Top5 净流入 + Top5 净流出）
    const rows = topFlowStocks(sel.stocks).sort((a, b) => b.net - a.net)
    barsC.current?.setOption({
      backgroundColor: 'transparent',
      grid: { left: 76, right: 46, top: 16, bottom: 24 },
      xAxis: {
        type: 'value',
        axisLabel: { color: MUTED, fontSize: 9 },
        splitLine: { lineStyle: { color: '#203247' } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((r) => r.name),
        axisLabel: { color: MUTED, fontSize: 10 },
        axisLine: { lineStyle: { color: '#203247' } },
      },
      tooltip: {
        backgroundColor: '#050B13', borderColor: '#20344A',
        textStyle: { color: TEXT, fontSize: 11 },
        formatter: (p: any) => `${p.name}<br/>${signedYi(p.value * 1e8)}`,
      },
      series: [{
        type: 'bar',
        data: rows.map((r) => ({
          value: r.net / 1e8,
          itemStyle: { color: r.net >= 0 ? UP : DOWN },
        })),
        barMaxWidth: 14,
        label: { show: true, position: 'right', color: TEXT, fontSize: 10, formatter: (p: any) => signedYi(p.value * 1e8) },
      }],
    }, true)
  }, [data, board, selIdx, concepts, valuesKey, dates])

  if (!data) return <div className="text-gray text-sm p-2">加载龙虎榜资金流…</div>

  const s = data.summary
  const top5 = concepts.slice(0, 5).reduce((a, c) => a + Math.abs(c.end), 0)
  const totalAbs = concepts.reduce((a, c) => a + Math.abs(c.end), 0)
  const top5Ratio = totalAbs > 0 ? (top5 / totalAbs * 100).toFixed(1) + '%' : '--'
  const sel = shownConcepts[Math.min(selIdx, shownConcepts.length - 1)]

  return (
    <div className="flex flex-col gap-2.5">
      {/* 标题 + 控件 */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="mr-auto">
          <div className="text-[#EAF2FF] font-semibold">龙虎榜资金流向拓扑台</div>
          <div className="text-[10px] text-gray">收盘后龙虎榜净额按交易日、概念和股票建立资金证据链</div>
        </div>
        <div className="flex rounded border border-panel overflow-hidden">
          {BOARDS.map((b) => (
            <button key={b.key} type="button" onClick={() => setBoard(b.key)}
              className="px-2.5 py-1 text-xs"
              style={board === b.key ? { background: ACCENT, color: '#fff' } : { color: '#6B7280' }}>
              {b.label}
            </button>
          ))}
        </div>
        <div className="flex rounded border border-panel overflow-hidden">
          {RANGES.map((r) => (
            <button key={r.days} type="button" onClick={() => setDays(r.days)}
              className="px-2.5 py-1 text-xs"
              style={days === r.days ? { background: ACCENT, color: '#fff' } : { color: '#6B7280' }}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* 汇总 */}
      <div className="grid grid-cols-4 md:grid-cols-7 border border-panel bg-panel rounded overflow-hidden">
        {[
          ['上榜股票', String(s.stock_count), ''],
          ['买入额', yi(s.buy_value), ''],
          ['卖出额', yi(s.sell_value), ''],
          ['全榜净额', signedYi(s.net_value), s.net_value >= 0 ? UP : DOWN],
          ['机构净额', signedYi(s.org_net_value), s.org_net_value >= 0 ? UP : DOWN],
          ['游资净额', signedYi(s.hot_money_net_value), s.hot_money_net_value >= 0 ? UP : DOWN],
          ['Top5集中度', top5Ratio, ''],
        ].map(([label, value, color]) => (
          <div key={label as string} className="px-3 py-2 border-l border-panel first:border-l-0">
            <div className="text-[10px] text-gray">{label}</div>
            <div className="text-base font-bold tabular" style={{ color: (color as string) || TEXT }}>{value}</div>
          </div>
        ))}
      </div>

      {/* 主图 + 排行 */}
      <div className="grid grid-cols-[2.2fr_0.8fr] gap-2">
        <div className="border border-panel bg-panel rounded">
          <div className="px-3 py-2 border-b border-panel">
            <div className="text-xs text-[#EAF2FF] font-medium">近 {days} 个交易日概念累计龙虎榜净额</div>
            <div className="text-[10px] text-gray">亿元 · 右端标签自动避让 · 点击线选中概念</div>
          </div>
          <div ref={lineRef} className="h-[360px]" />
        </div>
        <div className="border border-panel bg-panel rounded overflow-auto max-h-[360px]">
          <div className="px-3 py-2 border-b border-panel sticky top-0 bg-panel">
            <div className="text-xs text-[#EAF2FF] font-medium">区间净流向排行</div>
          </div>
          {shownConcepts.map((c, i) => (
            <button key={c.name} type="button" onClick={() => setSelIdx(i)}
              className={`w-full text-left px-3 py-2 border-b border-panel flex items-center gap-2 ${i === selIdx ? 'bg-panel/60' : 'hover:bg-panel/30'}`}>
              <span className={`text-sm ${c.end >= 0 ? '' : ''}`} style={{ color: c.end >= 0 ? UP : DOWN }}>{c.end >= 0 ? '↗' : '↘'}</span>
              <span className="flex-1 min-w-0">
                <span className="text-xs text-[#EAF2EB] block truncate">{c.name}</span>
                <span className="text-[9px] text-gray block truncate">机构 {signedYi(c.org)} · 游资 {signedYi(c.hot)}</span>
              </span>
              <span className="text-xs font-bold tabular" style={{ color: c.end >= 0 ? UP : DOWN }}>{signedYi(c.end)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 资金路径 + 个股贡献 */}
      <div className="grid grid-cols-2 gap-2">
        <div className="border border-panel bg-panel rounded">
          <div className="px-3 py-2 border-b border-panel">
            <div className="text-xs text-[#EAF2FF] font-medium">机构 / 游资 / 其他 → 概念 → 股票</div>
            <div className="text-[10px] text-gray">{sel?.name} · 资金路径</div>
          </div>
          <div ref={sankeyRef} className="h-[260px]" />
        </div>
        <div className="border border-panel bg-panel rounded">
          <div className="px-3 py-2 border-b border-panel">
            <div className="text-xs text-[#EAF2FF] font-medium">所选概念个股贡献</div>
            <div className="text-[10px] text-gray">Top5 净流入 + Top5 净流出 · 亿元</div>
          </div>
          <div ref={barsRef} className="h-[260px]" />
        </div>
      </div>

      <div className="text-[10px] text-gray leading-snug border-t border-panel pt-2">
        一股多概念按概念数等分净额，保证概念总额与股票总额守恒。口径：全部榜=net_value、机构榜=org_net_value、游资榜=hot_money_net_value；仅纳入当日榜（range_days=1）。数据源：同花顺金融数据 API · 交易日级收盘榜单，非投资建议。
      </div>
    </div>
  )
}
