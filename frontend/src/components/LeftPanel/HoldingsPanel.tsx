import { useEffect, useState } from 'react'
import axios from 'axios'
import type { PaperTradeState } from '../../types/market'
import { parseThsTradeList, netPositions, toThscode, type HoldingPosition } from '../../utils/parseThsTrade'

const RED = '#FF3B5C'
const GREEN = '#00D084'

interface Quote {
  last_price?: number | null
  price_change_ratio_pct?: number | null
}

export default function HoldingsPanel() {
  const [paper, setPaper] = useState<PaperTradeState | null>(null)
  const [holdings, setHoldings] = useState<HoldingPosition[]>([])
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  const [detail, setDetail] = useState<HoldingPosition | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<HoldingPosition[] | null>(null)

  useEffect(() => {
    const load = () => axios.get<PaperTradeState>('/api/radar/paper-trade')
      .then(({ data }) => setPaper(data))
      .catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  const loadHoldings = () => axios.get<HoldingPosition[]>('/api/radar/user-holdings')
    .then(({ data }) => setHoldings(data || []))
    .catch(() => {})
  useEffect(() => { loadHoldings() }, [])

  useEffect(() => {
    if (holdings.length === 0) return
    const codes = holdings.map((p) => toThscode(p.code)).join(',')
    const load = () => axios.get<Record<string, Quote>>(`/api/radar/holdings-quotes?codes=${codes}`)
      .then(({ data }) => setQuotes(data || {}))
      .catch(() => {})
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [holdings])

  const parse = () => setPreview(netPositions(parseThsTradeList(text)))

  const save = async () => {
    if (!preview) return
    await axios.post('/api/radar/user-holdings', { positions: preview })
    setHoldings(preview)
    setShowModal(false)
    setText('')
    setPreview(null)
  }

  const h = paper?.holding
  const dq = detail ? quotes[toThscode(detail.code)] : null
  const lastPrice = dq?.last_price
  const pnl = detail && lastPrice != null ? (lastPrice - detail.avgCost) * detail.quantity : null
  const pnlPct = detail && lastPrice != null && detail.avgCost > 0 ? ((lastPrice - detail.avgCost) / detail.avgCost) * 100 : null

  return (
    <div className="bg-panel rounded p-3">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-bold text-amber">持仓股</h2>
        <button onClick={() => setShowModal(true)}
          className="w-5 h-5 flex items-center justify-center rounded border border-amber text-amber text-sm leading-none hover:bg-amber/10 transition-colors"
          title="添加持仓">+</button>
      </div>

      {holdings.length === 0 ? (
        <div className="text-gray text-xs">点击 + 粘贴交割单添加持仓</div>
      ) : (
        <div className="space-y-1 text-xs">
          {holdings.map((p) => {
            const q = quotes[toThscode(p.code)]
            const pct = q?.price_change_ratio_pct
            return (
              <div key={p.code} onClick={() => setDetail(p)}
                className="flex items-center justify-between border-t border-panel pt-1 cursor-pointer hover:bg-panel/70 rounded px-1 -mx-1">
                <span>
                  <span className="font-bold text-amber">{p.name}</span>
                  <span className="text-gray ml-1.5">{p.code}</span>
                </span>
                <span className="tabular" style={{ color: pct == null ? '#8A94A6' : (pct >= 0 ? RED : GREEN) }}>
                  {pct == null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {h && (
        <div className="mt-2 border-t border-panel pt-1.5 text-xs text-gray">
          <span className="text-gray">模拟盘 </span>
          <span className="text-amber">{h.name}</span>
          <span className="text-gray"> {h.shares} 股</span>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setShowModal(false)}>
          <div className="bg-[#11151F] border border-[#4A6488] rounded-lg p-4 w-[560px] max-w-[92vw] max-h-[82vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-bold text-amber">添加持仓（粘贴同花顺交割单）</span>
              <button onClick={() => setShowModal(false)} className="text-gray hover:text-white text-lg leading-none">×</button>
            </div>
            <textarea value={text} onChange={(e) => setText(e.target.value)}
              className="w-full h-44 bg-[#0D1117] border border-[#4A6488] rounded p-2 text-xs text-[#E5E7EB] font-mono resize-none outline-none"
              placeholder={'成交时间\t证券代码\t证券名称\t操作\t成交数量\t成交均价\t成交金额…'} />
            <div className="flex items-center gap-2 mt-2">
              <button onClick={parse} className="px-3 py-1.5 rounded bg-amber text-black text-xs font-bold hover:opacity-90">解析</button>
              {preview && <span className="text-xs text-gray">解析到 {preview.length} 只持仓</span>}
            </div>
            {preview && (
              <div className="mt-2 flex-1 overflow-auto space-y-1 text-xs">
                {preview.map((p) => (
                  <div key={p.code} className="flex justify-between border-t border-panel pt-1">
                    <span><span className="text-[#E5E7EB]">{p.name}</span> <span className="text-gray">{p.code}</span></span>
                    <span className="tabular text-gray">{p.quantity} 股 · 成本 {p.avgCost.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setShowModal(false)} className="px-3 py-1.5 rounded border border-[#2A2F3A] text-gray text-xs hover:border-[#4A6488]">取消</button>
              <button onClick={save} disabled={!preview || preview.length === 0}
                className="px-3 py-1.5 rounded bg-amber text-black text-xs font-bold hover:opacity-90 disabled:opacity-40">保存</button>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setDetail(null)}>
          <div className="bg-[#11151F] border border-[#4A6488] rounded-lg p-4 w-[300px]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-amber">{detail.name}</span>
              <button onClick={() => setDetail(null)} className="text-gray hover:text-white text-lg leading-none">×</button>
            </div>
            <div className="text-xs space-y-1.5">
              <div className="text-gray">代码 <span className="text-[#E5E7EB]">{detail.code}</span></div>
              <div className="text-gray">持股 <span className="tabular text-white font-bold">{detail.quantity} 股</span></div>
              <div className="text-gray">成本 <span className="tabular text-white">{detail.avgCost.toFixed(3)}</span> · 总成本 <span className="tabular text-white">{detail.totalCost.toFixed(2)}</span></div>
              {lastPrice != null && <div className="text-gray">现价 <span className="tabular text-white">{lastPrice.toFixed(2)}</span></div>}
              {pnl != null && pnlPct != null && (
                <div className="text-gray">
                  浮动盈亏 <span className="tabular font-bold" style={{ color: pnl >= 0 ? RED : GREEN }}>
                    {pnl >= 0 ? '+' : ''}{pnl.toFixed(2)}（{pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%）
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
