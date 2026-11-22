import { useEffect, useState } from 'react'
import axios from 'axios'
import type { PaperTradeState } from '../../types/market'
import { useRadarStore } from '../../store/useRadarStore'

export default function HoldingsPanel() {
  const [paper, setPaper] = useState<PaperTradeState | null>(null)
  const setLensTarget = useRadarStore((s) => s.setLensTarget)

  useEffect(() => {
    const load = () => axios.get<PaperTradeState>('/api/radar/paper-trade')
      .then(({ data }) => setPaper(data))
      .catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  const h = paper?.holding

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">持仓股</h2>
      {h ? (
        <div className="space-y-1 text-xs">
          <div onClick={() => setLensTarget(h.code, h.name)}
            className="cursor-pointer hover:bg-panel/70 rounded px-1 -mx-1 py-0.5">
            <span className="font-bold text-amber">{h.name}</span>
            <span className="text-gray ml-1.5">{h.code.split('.')[0]}</span>
          </div>
          <div className="text-gray">概念 <span className="text-[#E5E7EB]">{h.concept}</span></div>
          <div className="text-gray">
            买入 {h.buy_date} · 成本 <span className="tabular text-white">{h.price.toFixed(2)}</span> · {h.shares} 股
          </div>
        </div>
      ) : (
        <div className="text-gray text-xs">空仓 · 等待主线首板</div>
      )}
    </div>
  )
}
