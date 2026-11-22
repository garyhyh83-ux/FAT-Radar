import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts'
import axios from 'axios'
import type { SimTradeResponse, PaperTradeState } from '../../types/market'
import { formatAmount } from '../../utils/formatters'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

const METHOD_COLORS: Record<string, string> = {
  auction: AMBER,
  t0945: RED,
  t1000: '#38BDF8',
  ma_break: '#A855F7',
}

function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
}

export default function SimTrade() {
  const [data, setData] = useState<SimTradeResponse | null>(null)
  const [method, setMethod] = useState('auction')
  const [backfilling, setBackfilling] = useState(false)
  const [backfillMsg, setBackfillMsg] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts>()

  const loadData = () => {
    axios.get<SimTradeResponse>('/api/radar/sim-trade?days=20')
      .then(({ data }) => setData(data))
      .catch(() => {})
  }

  const [paper, setPaper] = useState<PaperTradeState | null>(null)

  const loadPaper = () => {
    axios.get<PaperTradeState>('/api/radar/paper-trade')
      .then(({ data }) => setPaper(data))
      .catch(() => {})
  }

  useEffect(() => {
    loadData()
    loadPaper()
    const timer = setInterval(loadPaper, 30000)  // 实时状态 30s 轮询
    return () => clearInterval(timer)
  }, [])

  const resetPaper = async () => {
    await axios.post('/api/radar/paper-trade/reset')
    loadPaper()
  }

  const backfill = async () => {
    setBackfilling(true)
    setBackfillMsg('正在补归档最近 30 个交易日…（约 30-60 秒，请稍候）')
    try {
      const { data } = await axios.post('/api/radar/backfill?days=30')
      setBackfillMsg(`补归档完成：新增 ${data.archived_days} 个交易日`)
      loadData()
    } catch {
      setBackfillMsg('补归档失败（请确认后端已重启）')
    } finally {
      setBackfilling(false)
    }
  }

  const [attribution, setAttribution] = useState<string | null>(null)
  useEffect(() => {
    axios.get<{ content?: string }>('/api/radar/paper-trade-attribution')
      .then(({ data }) => setAttribution(data?.content ?? null))
      .catch(() => {})
  }, [])

  useEffect(() => {
    const onResize = () => chartRef.current?.resize()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      chartRef.current?.dispose()
      chartRef.current = undefined
    }
  }, [])

  const methods = useMemo(() => data ? Object.entries(data.methods) : [], [data])

  useEffect(() => {
    // 数据加载后才渲染图表容器，故在此懒初始化
    if (ref.current && !chartRef.current) chartRef.current = echarts.init(ref.current)

    if (!data || !chartRef.current || methods.length === 0) return
    const dates = data.trade_dates
    chartRef.current.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#11151F',
        borderColor: '#2A2F3A',
        textStyle: { color: TEXT },
        formatter: (params: any[]) => {
          const idx = params[0]?.dataIndex ?? 0
          const point = data.methods[method]?.curve?.[idx]
          if (!point) return ''
          let html = `<div style="font-size:11px;line-height:1.6"><b>${point.date}</b>`
          params.forEach((p: any) => {
            html += `<div><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${p.color};margin-right:4px"></span>${p.seriesName}：${Number(p.value).toFixed(0)}</div>`
          })
          if (point.bought) {
            html += `<div style="color:#FFB800">买入 <b>${point.bought.name}</b>（${point.bought.code.split('.')[0]}）</div>`
          }
          if (point.holding) {
            html += `<div style="color:#38BDF8">持有 <b>${point.holding.name}</b>（${point.holding.code.split('.')[0]}）</div>`
          }
          html += '</div>'
          return html
        },
      },
      legend: { textStyle: { color: TEXT, fontSize: 10 }, top: 0 },
      grid: { left: 60, right: 20, top: 28, bottom: 28 },
      xAxis: { type: 'category', data: dates, axisLabel: { color: '#6B7280', fontSize: 10 }, axisLine: { lineStyle: { color: '#2A2F3A' } } },
      yAxis: { type: 'value', scale: true, axisLabel: { color: '#6B7280', fontSize: 10 }, splitLine: { lineStyle: { color: '#1A1F2A' } } },
      series: methods.map(([key, m]) => ({
        name: m.label,
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: m.curve.map((c) => c.value),
        lineStyle: { width: key === method ? 2.5 : 1.2, color: METHOD_COLORS[key] },
        itemStyle: { color: METHOD_COLORS[key] },
      })),
    }, true)
  }, [data, methods, method])

  if (!data) return <div className="text-gray text-sm p-2">加载模拟盘…</div>

  const sel = data.methods[method]

  return (
    <div className="space-y-3">
      {/* 实时模拟盘 */}
      {paper && (
        <div className="border border-amber/40 bg-amber/5 rounded-lg p-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
              <span className="text-sm font-bold text-amber">实时模拟盘</span>
              <span className="text-[10px] text-gray">启动资金 3 万 · 集合竞价开盘价卖 · T+1</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-gray">现金 <span className="tabular text-white font-bold">{formatAmount(paper.capital)}</span></span>
              <button onClick={resetPaper} className="px-2 py-0.5 rounded border border-[#2A2F3A] text-gray text-[10px] hover:border-red hover:text-red">重置</button>
            </div>
          </div>
          {paper.holding ? (
            <div className="mt-2 text-xs text-[#E5E7EB]">
              持仓 <b className="text-amber">{paper.holding.name}</b>（{paper.holding.code.split('.')[0]}）· 买入 {paper.holding.buy_date} · 成本 {paper.holding.price.toFixed(2)} · {paper.holding.shares} 股
            </div>
          ) : (
            <div className="mt-2 text-xs text-gray">空仓 · 等待主线首板</div>
          )}
        </div>
      )}

      {/* 标题 */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] tracking-[0.18em] uppercase" style={{ color: AMBER }}>Paper Trading</div>
          <div className="text-lg font-bold" style={{ color: TEXT }}>模拟盘回测</div>
          <div className="text-xs text-gray">主线首板打板 · 启动资金 3 万 · 满仓 · T+1 · 四种卖法对比</div>
        </div>
        <div className="flex items-center gap-2">
          {backfillMsg && <span className="text-[11px] text-gray">{backfillMsg}</span>}
          <button onClick={backfill} disabled={backfilling}
            className="px-3 py-1.5 rounded border border-amber text-amber text-xs hover:bg-amber/10 disabled:opacity-50 transition-colors">
            {backfilling ? '补归档中…' : '补归档'}
          </button>
        </div>
      </div>

      {/* 四法收益卡片 */}
      <div className="grid grid-cols-4 gap-2">
        {methods.map(([key, m]) => (
          <button key={key} onClick={() => setMethod(key)}
            className={`text-left rounded-lg border bg-panel px-3 py-2.5 transition-colors ${key === method ? 'border-amber' : 'border-[#2A2F3A] hover:border-[#4A6488]'}`}>
            <div className="text-[10px] text-gray">{m.label}</div>
            <div className="text-xl font-bold tabular mt-0.5" style={{ color: m.return_pct >= 0 ? RED : GREEN }}>{fmtPct(m.return_pct)}</div>
            <div className="text-[10px] text-gray mt-0.5">{m.trade_count} 笔 · 终值 {formatAmount(m.final_value)}</div>
          </button>
        ))}
      </div>

      {/* 收益曲线 */}
      <div className="border border-[#4A6488] bg-panel rounded p-3">
        <div className="text-xs font-bold text-amber mb-1 flex items-center gap-2">
          <span className="w-[3px] h-[12px] bg-amber rounded-sm" />
          收益率曲线
        </div>
        <div ref={ref} className="w-full" style={{ height: 260 }} />
      </div>

      {/* 明细表 */}
      <div className="border border-[#4A6488] bg-panel rounded overflow-hidden">
        <div className="px-3 py-2 border-b border-panel flex items-center justify-between">
          <span className="text-xs font-bold text-amber">{sel.label} · 交易明细</span>
          <span className="text-[10px] text-gray">总买入金额 {formatAmount(sel.trades.reduce((s, t) => s + t.buy_price * t.shares, 0))} · {sel.trade_count} 笔</span>
        </div>
        {sel.trades.length === 0 ? (
          <div className="text-gray text-sm p-3">暂无成交（区间内无主线首板）</div>
        ) : (
          <div className="overflow-auto max-h-[320px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-panel">
                <tr className="text-left text-gray border-b border-panel">
                  <th className="px-3 py-2 font-normal">名称</th>
                  <th className="px-3 py-2 font-normal">代码</th>
                  <th className="px-3 py-2 font-normal">买入日期</th>
                  <th className="px-3 py-2 font-normal text-right">成本价</th>
                  <th className="px-3 py-2 font-normal text-right">买入金额</th>
                  <th className="px-3 py-2 font-normal">卖出日期</th>
                  <th className="px-3 py-2 font-normal text-right">卖出价</th>
                  <th className="px-3 py-2 font-normal text-right">收益金额</th>
                  <th className="px-3 py-2 font-normal text-right">收益率</th>
                </tr>
              </thead>
              <tbody>
                {[...sel.trades].reverse().map((t, i) => (
                  <tr key={i} className="border-b border-panel hover:bg-panel/40">
                    <td className="px-3 py-2" style={{ color: TEXT }}>{t.name}</td>
                    <td className="px-3 py-2 text-gray tabular">{t.code.split('.')[0]}</td>
                    <td className="px-3 py-2 text-gray tabular">{t.buy_date}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: TEXT }}>{t.buy_price.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: TEXT }}>{formatAmount(t.buy_price * t.shares)}</td>
                    <td className="px-3 py-2 text-gray tabular">{t.sell_date}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: TEXT }}>{t.sell_price.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: t.pnl >= 0 ? RED : GREEN }}>{t.pnl >= 0 ? '+' : ''}{t.pnl.toFixed(0)}</td>
                    <td className="px-3 py-2 text-right tabular font-bold" style={{ color: t.pnl_pct >= 0 ? RED : GREEN }}>{fmtPct(t.pnl_pct * 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {attribution && (
        <div className="border border-[#4A6488] bg-panel rounded p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-[3px] h-[12px] bg-amber rounded-sm" />
            <span className="text-xs font-bold text-amber">策略归因（AI）</span>
          </div>
          <div className="text-xs text-gray leading-relaxed whitespace-pre-wrap">{attribution}</div>
        </div>
      )}

      <div className="text-[10px] text-gray leading-snug">
        口径：买入价=涨停价（收盘价近似），集合竞价/9:45/10:00 三种卖法均按次日开盘价近似（无分时数据），跌破均线=阴线开盘卖/阳线持有。数据源：本地 DuckDB 归档 · 非投资建议。
      </div>
    </div>
  )
}
