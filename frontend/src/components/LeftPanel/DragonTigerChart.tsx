import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'
import axios from 'axios'
import type { DragonTigerFlowData, DragonTigerFlowConcept } from '../../types/market'

const UP = '#FF5B68'
const DOWN = '#24C7A5'
const ACCENT = '#4C8DFF'
const MUTED = '#91A5BC'
const TEXT = '#EAF2FF'
const GOLD = '#dfb45b'

type Board = 'all' | 'org' | 'hot'

const BOARDS: { key: Board; label: string }[] = [
  { key: 'all', label: '全部榜' },
  { key: 'org', label: '机构榜' },
  { key: 'hot', label: '游资榜' },
]

const RANGES: { days: number; label: string }[] = [
  { days: 1, label: '当天' },
  { days: 5, label: '5日' },
  { days: 10, label: '10日' },
  { days: 20, label: '20日' },
]

function yi(v: number): string {
  return `${(v / 1e8).toFixed(1)}亿`
}
function signedYi(v: number): string {
  return `${v >= 0 ? '+' : ''}${yi(v)}`
}

// Top5 净流入 + Top5 净流出（共 10 只个股）
function topFlowStocks(stocks: { name: string; net: number }[]) {
  const pos = stocks.filter((s) => s.net >= 0).slice(0, 5)
  const neg = stocks.filter((s) => s.net < 0).slice(-5)
  return [...pos, ...neg]
}

// Top5 净流入概念 + Top5 净流出概念（共 10 个），整体按净额降序（最大净流入在上、最大净流出在下）
function topConcepts(concepts: DragonTigerFlowConcept[]) {
  const pos = concepts.filter((c) => c.end >= 0).slice(0, 5)
  const neg = concepts.filter((c) => c.end < 0).slice(0, 5)
  return [...pos, ...neg].sort((a, b) => b.end - a.end)
}

// 人民币图标 → 概念 的曲线流图（上=净流入、下=净流出，线宽随金额，流动动画）
function FlowDiagram({ concepts }: { concepts: DragonTigerFlowConcept[] }) {
  const n = Math.max(1, concepts.length)
  const maxAbs = Math.max(1, ...concepts.map((c) => Math.abs(c.end)))
  const W = 440, H = 360
  const iconX = 24, iconY = H / 2, iconR = 24
  const startX = iconX + iconR  // 曲线起点在圆边（右缘），不到圆心
  const endX = 250
  const labelX = 260

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full">
      {/* 呼吸发光圈 */}
      <circle cx={iconX} cy={iconY} r={iconR + 8} fill="none" stroke={GOLD} strokeWidth={1.5} className="animate-coin-glow" />
      {/* 人民币图标 */}
      <circle cx={iconX} cy={iconY} r={iconR} fill={GOLD} />
      <text x={iconX} y={iconY + 7} textAnchor="middle" fontSize="20" fontWeight="800" fill="#1a1a1a">¥</text>

      {concepts.map((c, i) => {
        const y = 18 + i * ((H - 36) / Math.max(1, n - 1))
        const color = c.end >= 0 ? UP : DOWN
        const w = 1 + (Math.abs(c.end) / maxAbs) * 4
        const name = c.name.length > 8 ? c.name.slice(0, 8) + '…' : c.name
        const d = `M ${startX} ${iconY} C ${startX + 80} ${iconY}, ${endX - 80} ${y}, ${endX} ${y}`
        const forward = c.end >= 0
        const r = 2 + (Math.abs(c.end) / maxAbs) * 2.5  // 粒子大小随金额
        return (
          <g key={c.name}>
            {/* 底衬路径 */}
            <path d={d} fill="none" stroke={color} strokeWidth={w} opacity={0.12} strokeLinecap="round" />
            {/* 沿曲线流动的发光粒子（正向 ¥→概念，负向 概念→¥） */}
            {[0, 1, 2].map((p) => (
              <g key={p}>
                <animateMotion
                  dur="2.4s"
                  repeatCount="indefinite"
                  path={d}
                  calcMode="linear"
                  keyPoints={forward ? '0;1' : '1;0'}
                  keyTimes="0;1"
                  begin={`${p * 0.8}s`}
                />
                <circle r={r * 2.1} fill={color} opacity={0.22} />
                <circle r={r} fill={color} opacity={0.95} />
              </g>
            ))}
            <text x={labelX} y={y + 4} fontSize="12" fill={TEXT}>{name}</text>
            <text x={W - 8} y={y + 4} fontSize="12" fill={color} fontWeight="700" textAnchor="end">{signedYi(c.end)}</text>
          </g>
        )
      })}
    </svg>
  )
}

// 机构/游资/其他 → 概念 → 股票 拓扑图（三源框 + 中间概念框 + 右侧股票框，宽曲线连线）
function TopologyDiagram({ concept }: { concept: DragonTigerFlowConcept | undefined }) {
  if (!concept) return null
  const other = concept.end - concept.org - concept.hot
  const sources = [
    { name: '机构', value: concept.org, color: '#4C8DFF' },
    { name: '游资', value: concept.hot, color: '#FF8A34' },
    { name: '其他', value: other, color: '#91A5BC' },
  ]
  const stocks = topFlowStocks(concept.stocks).sort((a, b) => b.net - a.net)

  const W = 520, H = 360
  const srcX = 8, srcW = 116, srcH = 44
  const srcYc = [72, 180, 288]
  const cx = 250, cy = H / 2
  const cHalfW = 82, cHalfH = 28
  const cLeft = cx - cHalfW, cRight = cx + cHalfW
  const stkX = 404, stkW = 116, stkH = 22

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full">
      {/* 源 → 概念 宽曲线 */}
      {sources.map((s, i) => {
        const sy = srcYc[i]
        const d = `M ${srcX + srcW} ${sy} C ${cLeft - 34} ${sy}, ${cLeft - 34} ${cy}, ${cLeft} ${cy}`
        return <path key={s.name} d={d} fill="none" stroke={s.color} strokeWidth={3 + Math.min(11, Math.abs(s.value) / 1e8)} opacity={0.45} />
      })}
      {/* 概念 → 股票 曲线 */}
      {stocks.map((s, i) => {
        const sy = 20 + i * ((H - 40) / Math.max(1, stocks.length - 1))
        const d = `M ${cRight} ${cy} C ${stkX - 30} ${cy}, ${stkX - 30} ${sy}, ${stkX} ${sy}`
        return <path key={s.name} d={d} fill="none" stroke={s.net >= 0 ? UP : DOWN} strokeWidth={2 + Math.min(6, Math.abs(s.net) / 1e8)} opacity={0.4} />
      })}
      {/* 三个源框：左上名称、右下 +资金 */}
      {sources.map((s, i) => {
        const sy = srcYc[i]
        return (
          <g key={s.name}>
            <rect x={srcX} y={sy - srcH / 2} width={srcW} height={srcH} rx={6} fill="#12263A" stroke="#20344A" />
            <text x={srcX + 12} y={sy - 5} fontSize="15" fill={TEXT} fontWeight="600">{s.name}</text>
            <text x={srcX + srcW - 8} y={sy + 17} fontSize="14" fill={s.value >= 0 ? UP : DOWN} textAnchor="end" fontWeight="700">{signedYi(s.value)}</text>
          </g>
        )
      })}
      {/* 中间概念框：上名称、下资金 */}
      <rect x={cLeft} y={cy - cHalfH} width={cHalfW * 2} height={cHalfH * 2} rx={8} fill="#183552" stroke={GOLD} />
      <text x={cx} y={cy - 3} fontSize="16" fill={TEXT} textAnchor="middle" fontWeight="700">{concept.name}</text>
      <text x={cx} y={cy + 18} fontSize="14" fill={concept.end >= 0 ? UP : DOWN} textAnchor="middle" fontWeight="700">{signedYi(concept.end)}</text>
      {/* 右侧股票框：框内名称 */}
      {stocks.map((s, i) => {
        const sy = 20 + i * ((H - 40) / Math.max(1, stocks.length - 1))
        return (
          <g key={s.name}>
            <rect x={stkX} y={sy - stkH / 2} width={stkW} height={stkH} rx={4} fill="#12263A" stroke="#20344A" />
            <text x={stkX + 8} y={sy + 5} fontSize="13" fill={TEXT}>{s.name}</text>
          </g>
        )
      })}
    </svg>
  )
}

export default function DragonTigerChart() {
  const [days, setDays] = useState(1)
  const [board, setBoard] = useState<Board>('all')
  const [data, setData] = useState<DragonTigerFlowData | null>(null)
  const [selIdx, setSelIdx] = useState(0)

  const barsRef = useRef<HTMLDivElement>(null)
  const barsC = useRef<echarts.ECharts>()

  useEffect(() => {
    let cancelled = false
    axios.get<DragonTigerFlowData>(`/api/radar/dragon-tiger-flow?days=${days}`)
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [days])

  useEffect(() => {
    const onResize = () => { barsC.current?.resize() }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      barsC.current?.dispose()
      barsC.current = undefined
    }
  }, [])

  const concepts = data?.concepts ?? []
  const shownConcepts = topConcepts(concepts)
  const valuesKey: 'values' | 'org_values' | 'hot_values' =
    board === 'org' ? 'org_values' : board === 'hot' ? 'hot_values' : 'values'
  const dates = data?.trade_dates ?? []
  const topRaw = topFlowStocks(data?.raw_stocks ?? []).sort((a, b) => b.net - a.net)

  useEffect(() => {
    if (barsRef.current && !barsC.current) barsC.current = echarts.init(barsRef.current)

    if (!data || shownConcepts.length === 0) return
    const idx = Math.min(selIdx, shownConcepts.length - 1)
    const sel = shownConcepts[idx]

    // 个股正负贡献（Top5 净流入 + Top5 净流出）
    const rows = topFlowStocks(sel.stocks).sort((a, b) => b.net - a.net)
    barsC.current?.setOption({
      backgroundColor: 'transparent',
      grid: { left: 96, right: 66, top: 16, bottom: 24 },
      xAxis: {
        type: 'value',
        axisLabel: { color: MUTED, fontSize: 10 },
        splitLine: { lineStyle: { color: '#203247' } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((r) => r.name),
        axisLabel: { color: TEXT, fontSize: 12 },
        axisLine: { lineStyle: { color: '#203247' } },
      },
      tooltip: {
        backgroundColor: '#050B13', borderColor: '#20344A',
        textStyle: { color: TEXT, fontSize: 12 },
        formatter: (p: any) => `${p.name}<br/>${signedYi(p.value * 1e8)}`,
      },
      series: [{
        type: 'bar',
        data: rows.map((r) => ({
          value: r.net / 1e8,
          itemStyle: { color: r.net >= 0 ? UP : DOWN },
        })),
        barMaxWidth: 16,
        label: { show: true, position: 'right', color: TEXT, fontSize: 11, formatter: (p: any) => signedYi(p.value * 1e8) },
      }],
    }, true)
  }, [data, board, selIdx, concepts, valuesKey, dates])

  if (!data) return <div className="text-gray text-sm p-2">加载龙虎榜资金流…</div>
  if (data.error) return <div className="text-gray text-sm p-2">龙虎榜数据暂时不可用（API 配额限制或接口异常）</div>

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
      <div className="grid grid-cols-4 md:grid-cols-7 gap-2">
        {[
          ['上榜股票', String(s.stock_count), ''],
          ['买入额', yi(s.buy_value), ''],
          ['卖出额', yi(s.sell_value), ''],
          ['全榜净额', signedYi(s.net_value), s.net_value >= 0 ? UP : DOWN],
          ['机构净额', signedYi(s.org_net_value), s.org_net_value >= 0 ? UP : DOWN],
          ['游资净额', signedYi(s.hot_money_net_value), s.hot_money_net_value >= 0 ? UP : DOWN],
          ['Top5集中度', top5Ratio, ''],
        ].map(([label, value, color]) => (
          <div key={label as string} className="px-3 py-2 rounded-lg border border-[#4A6488] bg-[#12263A]">
            <div className="text-[11px] text-gray">{label}</div>
            <div className="text-base font-bold tabular" style={{ color: (color as string) || TEXT }}>{value}</div>
          </div>
        ))}
      </div>

      {/* 个股净买入榜（真实净额，不按概念拆分） */}
      <div className="border border-[#4A6488] bg-panel rounded">
        <div className="px-3 py-2 border-b border-panel">
          <div className="text-xs text-[#EAF2FF] font-medium">个股净买入榜（当日真实净额）</div>
          <div className="text-[10px] text-gray">不按概念拆分 · 红为净买入、绿为净卖出</div>
        </div>
        <div className="px-3 py-2 flex flex-wrap gap-2">
          {topRaw.map((s) => (
            <div key={s.name} className="px-2.5 py-1 rounded bg-[#12263A] border border-[#4A6488] text-xs">
              <span className="text-[#EAF2FF]">{s.name}</span>
              <span className={`ml-1.5 font-bold tabular ${s.net >= 0 ? 'text-red' : 'text-green'}`}>{signedYi(s.net)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 概念流向图 + 排行 */}
      <div className="grid grid-cols-[2.2fr_0.8fr] gap-2">
        <div className="border border-[#4A6488] bg-panel rounded flex flex-col h-[408px]">
          <div className="px-3 py-2 border-b border-panel shrink-0">
            <div className="text-xs text-[#EAF2FF] font-medium">概念净额流向</div>
            <div className="text-[10px] text-gray">¥ 流向各概念 · 上为净流入、下为净流出 · 线宽随金额</div>
          </div>
          <div className="flex-1 min-h-0">
            <FlowDiagram concepts={shownConcepts} />
          </div>
        </div>
        <div className="border border-[#4A6488] bg-panel rounded flex flex-col h-[408px]">
          <div className="px-3 py-2 border-b border-panel shrink-0">
            <div className="text-xs text-[#EAF2FF] font-medium">净流向排行</div>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            {shownConcepts.map((c, i) => (
              <button key={c.name} type="button" onClick={() => setSelIdx(i)}
                className={`w-full text-left px-3 py-1 border-b border-panel flex items-center gap-2 ${i === selIdx ? 'bg-panel/60' : 'hover:bg-panel/30'}`}>
                <span style={{ color: c.end >= 0 ? UP : DOWN }}>{c.end >= 0 ? '↗' : '↘'}</span>
                <span className="flex-1 min-w-0">
                  <span className="text-xs text-[#EAF2EB] block truncate">{c.name}</span>
                  <span className="text-[9px] text-gray block truncate">机构 {signedYi(c.org)} · 游资 {signedYi(c.hot)}</span>
                </span>
                <span className="text-xs font-bold tabular" style={{ color: c.end >= 0 ? UP : DOWN }}>{signedYi(c.end)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 资金路径 + 个股贡献 */}
      <div className="grid grid-cols-2 gap-2">
        <div className="border border-[#4A6488] bg-panel rounded">
          <div className="px-3 py-2 border-b border-panel">
            <div className="text-xs text-[#EAF2FF] font-medium">机构 / 游资 / 其他 → 概念 → 股票</div>
            <div className="text-[10px] text-gray">{sel?.name} · 资金路径</div>
          </div>
          <div className="h-[260px]">
            <TopologyDiagram concept={sel} />
          </div>
        </div>
        <div className="border border-[#4A6488] bg-panel rounded">
          <div className="px-3 py-2 border-b border-panel">
            <div className="text-xs text-[#EAF2FF] font-medium">所选概念个股贡献</div>
            <div className="text-[10px] text-gray">Top5 净流入 + Top5 净流出 · 亿元</div>
          </div>
          <div ref={barsRef} className="h-[260px]" />
        </div>
      </div>

      <div className="text-[10px] text-gray leading-snug border-t border-panel pt-2">
        净额按涨停原因首个关键词（驱动概念）归属，不按概念标签等分。口径：全部榜=net_value、机构榜=org_net_value、游资榜=hot_money_net_value；仅纳入当日榜（range_days=1）。数据源：同花顺金融数据 API · 交易日级收盘榜单，非投资建议。
      </div>
    </div>
  )
}
