import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts'
import axios from 'axios'
import type { PaperTradeState } from '../../types/market'
import { formatAmount } from '../../utils/formatters'
import MarkdownContent from './MarkdownContent'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
}

export default function SimTrade() {
  const [paper, setPaper] = useState<PaperTradeState | null>(null)
  const [attribution, setAttribution] = useState<string | null>(null)
  const curveRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts>()

  const loadPaper = () => {
    axios.get<PaperTradeState>('/api/radar/paper-trade')
      .then(({ data }) => setPaper(data))
      .catch(() => {})
  }

  const resetPaper = async () => {
    await axios.post('/api/radar/paper-trade/reset')
    loadPaper()
  }

  useEffect(() => {
    loadPaper()
    const timer = setInterval(loadPaper, 30000)
    return () => clearInterval(timer)
  }, [])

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

  // 账户净值曲线（实时盘）
  useEffect(() => {
    if (curveRef.current && !chartRef.current) chartRef.current = echarts.init(curveRef.current)
    if (!paper || !chartRef.current) return
    const dates = (paper.curve || []).map((c) => c.date)
    const values = (paper.curve || []).map((c) => c.value)
    chartRef.current.setOption({
      backgroundColor: 'transparent',
      grid: { left: 70, right: 24, top: 20, bottom: 28 },
      xAxis: { type: 'category', data: dates, axisLabel: { color: '#6B7280', fontSize: 10 }, axisLine: { lineStyle: { color: '#2A2F3A' } } },
      yAxis: { type: 'value', scale: true, axisLabel: { color: '#6B7280', fontSize: 10 }, splitLine: { lineStyle: { color: '#1A1F2A' } } },
      series: [{
        type: 'line', smooth: true, showSymbol: true,
        data: values,
        lineStyle: { width: 2.5, color: AMBER },
        itemStyle: { color: AMBER },
        areaStyle: { color: 'rgba(255,184,0,0.08)' },
      }],
    }, true)
  }, [paper])

  const holding = paper?.holding

  // 交易明细（已结算 + 当前持仓「持仓中」）
  const rows = useMemo(() => {
    const list = [...(paper?.trades ?? [])]
    if (holding) {
      list.push({
        name: holding.name,
        code: holding.code,
        concept: holding.concept,
        buy_date: holding.buy_date,
        buy_time: holding.buy_time,
        buy_price: holding.price,
        sell_date: null,
        sell_price: null,
        sell_method: '持仓中',
        shares: holding.shares,
        pnl: null,
        pnl_pct: null,
      })
    }
    return list
  }, [paper, holding])

  return (
    <div className="space-y-3">
      {/* 实时模拟盘 */}
      {paper && (
        <div className="border border-amber/40 bg-amber/5 rounded-lg p-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
              <span className="text-sm font-bold text-amber">实时模拟盘</span>
              <span className="text-[10px] text-gray">启动资金 3 万 · 次日集合竞价开盘价卖 · T+1</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-gray">现金 <span className="tabular text-white font-bold">{formatAmount(paper.capital)}</span></span>
              <button onClick={resetPaper} className="px-2 py-0.5 rounded border border-[#2A2F3A] text-gray text-[10px] hover:border-red hover:text-red">重置</button>
            </div>
          </div>
          {holding ? (
            <div className="mt-2 text-xs text-[#E5E7EB]">
              持仓 <b className="text-amber">{holding.name}</b>（{holding.code.split('.')[0]}）· 买入 {holding.buy_date} {holding.buy_time ?? ''} · 成本 {holding.price.toFixed(2)} · {holding.shares} 股
              <div className="text-[10px] text-gray mt-1">
                买入理由：{holding.concept}主线首板{holding.reason ? `（涨停原因：${holding.reason}）` : ''}
              </div>
            </div>
          ) : (
            <div className="mt-2 text-xs text-gray">空仓 · 等待主线首板</div>
          )}
        </div>
      )}

      {/* 账户净值曲线 */}
      <div className="border border-[#4A6488] bg-panel rounded p-3">
        <div className="text-xs font-bold text-amber mb-1 flex items-center gap-2">
          <span className="w-[3px] h-[12px] bg-amber rounded-sm" />
          账户净值曲线
        </div>
        <div ref={curveRef} className="w-full" style={{ height: 220 }} />
      </div>

      {/* 交易明细 */}
      <div className="border border-[#4A6488] bg-panel rounded overflow-hidden">
        <div className="px-3 py-2 border-b border-panel flex items-center justify-between">
          <span className="text-xs font-bold text-amber">交易明细</span>
          <span className="text-[10px] text-gray">{(paper?.trades ?? []).length} 笔已结算 · {holding ? '1 笔持仓中' : '空仓'}</span>
        </div>
        {rows.length === 0 ? (
          <div className="text-gray text-sm p-3">暂无成交（等待主线首板）</div>
        ) : (
          <div className="overflow-auto max-h-[360px]">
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
                {[...rows].reverse().map((t, i) => (
                  <tr key={i} className="border-b border-panel hover:bg-panel/40">
                    <td className="px-3 py-2" style={{ color: TEXT }}>{t.name}</td>
                    <td className="px-3 py-2 text-gray tabular">{t.code.split('.')[0]}</td>
                    <td className="px-3 py-2 text-gray tabular">
                      {t.buy_date}
                      {t.buy_time && <span className="text-[10px] text-gray/70"> {t.buy_time}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: TEXT }}>{t.buy_price.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: TEXT }}>{formatAmount(t.buy_price * t.shares)}</td>
                    <td className="px-3 py-2 text-gray tabular">{t.sell_date ?? '持仓中'}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: TEXT }}>{t.sell_price != null ? t.sell_price.toFixed(2) : '—'}</td>
                    <td className="px-3 py-2 text-right tabular" style={{ color: t.pnl == null ? '#8A94A6' : (t.pnl >= 0 ? RED : GREEN) }}>
                      {t.pnl == null ? '—' : `${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(0)}`}
                    </td>
                    <td className="px-3 py-2 text-right tabular font-bold" style={{ color: t.pnl_pct == null ? '#8A94A6' : (t.pnl_pct >= 0 ? RED : GREEN) }}>
                      {t.pnl_pct == null ? '—' : fmtPct(t.pnl_pct * 100)}
                    </td>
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
          <MarkdownContent content={attribution} />
        </div>
      )}

      <div className="text-[10px] text-gray leading-snug">
        口径：买入价=涨停价（盘中封板价），次日集合竞价开盘价卖出，T+1 满仓，无后视镜。数据源：实时模拟盘 · 非投资建议。
      </div>
    </div>
  )
}
