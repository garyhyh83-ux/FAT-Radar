import { useEffect, useState } from 'react'
import { useRadarStore } from '../../store/useRadarStore'
import { fetchStockLens } from '../../services/api'
import { formatAmount } from '../../utils/formatters'

export default function StockLens() {
  const [code, setCode] = useState('')
  const [lens, setLens] = useState<any>(null)
  const lensTarget = useRadarStore((s) => s.lensTarget)
  const mainSectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []

  async function query(c: string) {
    if (!c) return
    try {
      setLens(await fetchStockLens(c))
    } catch {
      setLens(null)
    }
  }

  useEffect(() => {
    if (lensTarget) {
      setCode(lensTarget)
      void query(lensTarget)
    }
  }, [lensTarget])

  const concepts = (lens?.concepts ?? []).filter((c: any) => c.type === 'cn_concept')
  const industries = (lens?.concepts ?? []).filter((c: any) => c.type === 'industry')
  const hotNames = new Set(mainSectors.map((s: any) => s.name))
  const anomaly = lens?.anomaly
  const dt = lens?.dragon_tiger
  const dtItem = dt?.item?.[0]

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">个股透视镜</h2>
      <div className="flex gap-2 mb-2">
        <input value={code} onChange={(e) => setCode(e.target.value)}
          placeholder="如 600519.SH" className="bg-bg border border-panel rounded px-2 py-1 text-sm flex-1" />
        <button onClick={() => query(code)} className="bg-red text-white px-3 py-1 rounded text-sm">查询</button>
      </div>

      {lens && (
        <div className="space-y-3 text-xs">
          <div>
            <div className="text-gray mb-1">题材概念</div>
            <div className="flex flex-wrap gap-1">
              {concepts.map((c: any) => (
                <span key={c.thscode}
                  className={`px-1.5 py-0.5 rounded ${hotNames.has(c.name) ? 'bg-red/20 text-red' : 'bg-panel text-gray'}`}>
                  {c.name}
                </span>
              ))}
              {concepts.length === 0 && <span className="text-gray">无</span>}
            </div>
          </div>

          {industries.length > 0 && (
            <div>
              <div className="text-gray mb-1">行业</div>
              <div className="flex flex-wrap gap-1">
                {industries.map((c: any) => (
                  <span key={c.thscode} className="px-1.5 py-0.5 rounded bg-panel text-gray">{c.name}</span>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="text-gray mb-1">异动解读</div>
            {anomaly ? (
              <>
                <div className="text-red font-medium">{anomaly.tag_name}</div>
                <div className="text-gray mt-0.5">{anomaly.analysis_content}</div>
                {anomaly.keyword_list?.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {anomaly.keyword_list.map((k: string) => (
                      <span key={k} className="px-1.5 py-0.5 rounded bg-amber/20 text-amber">{k}</span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="text-gray">无</div>
            )}
          </div>

          {dtItem && (
            <div>
              <div className="text-gray mb-1">龙虎榜（{dt.trade_date}）</div>
              {dtItem.org_net_value != null ? (
                <div className={dtItem.org_net_value >= 0 ? 'text-red' : 'text-green'}>
                  机构净{dtItem.org_net_value >= 0 ? '买' : '卖'} {formatAmount(Math.abs(dtItem.org_net_value))}
                </div>
              ) : (
                <div className="text-gray">无机构席位</div>
              )}
              {dtItem.buy_departments?.length > 0 && (
                <div className="text-gray mt-1">买入营业部：{dtItem.buy_departments.slice(0, 3).map((d: any) => d.name).join('、')}</div>
              )}
            </div>
          )}
        </div>
      )}
      {!lens && <div className="text-gray text-xs">输入代码查询，或点连板天梯标的</div>}
    </div>
  )
}
