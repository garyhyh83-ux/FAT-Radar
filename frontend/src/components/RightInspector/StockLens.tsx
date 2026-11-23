import { useEffect, useState } from 'react'
import axios from 'axios'
import { useRadarStore } from '../../store/useRadarStore'
import { fetchStockLens } from '../../services/api'
import { formatAmount } from '../../utils/formatters'
import KLineChart from './KLineChart'
import MarkdownContent from '../CenterPool/MarkdownContent'

export default function StockLens() {
  const [lens, setLens] = useState<any>(null)
  const [aiResult, setAiResult] = useState<string | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [aiVisible, setAiVisible] = useState(false)
  const [visible, setVisible] = useState(false)
  const lensTarget = useRadarStore((s) => s.lensTarget)
  const lensTargetName = useRadarStore((s) => s.lensTargetName)
  const lensHolding = useRadarStore((s) => s.lensHolding)
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  const setLensHolding = useRadarStore((s) => s.setLensHolding)
  const mainSectors = useRadarStore((s) => s.snapshot?.main_sectors) ?? []
  const skyrocket = useRadarStore((s) => s.snapshot?.skyrocket) ?? []

  async function query(c: string) {
    if (!c) return
    setVisible(true)
    try {
      setLens(await fetchStockLens(c))
    } catch {
      setLens(null)
    }
  }

  useEffect(() => {
    if (lensTarget) {
      setVisible(true)
      void query(lensTarget)
    }
  }, [lensTarget])

  const fetchAI = async () => {
    if (!lensTarget) return
    setAiLoading(true)
    setAiVisible(true)
    setAiResult(null)
    try {
      const { data } = await axios.get<{ content?: string }>(`/api/radar/stock-decision?thscode=${lensTarget}`)
      setAiResult(data?.content ?? '(无内容)')
    } catch {
      setAiResult('(请求失败)')
    } finally {
      setAiLoading(false)
    }
  }

  function close() {
    setVisible(false)
    setLensTarget(null)
    setLensHolding(null)
    setAiVisible(false)
    setAiResult(null)
  }

  useEffect(() => {
    if (!visible) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setVisible(false); setLensTarget(null); setLensHolding(null); setAiVisible(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible, setLensTarget, setLensHolding])

  if (!visible) return null

  const concepts = (lens?.concepts ?? []).filter((c: any) => c.type === 'cn_concept')
  const industries = (lens?.concepts ?? []).filter((c: any) => c.type === 'industry')
  const hotNames = new Set(mainSectors.map((s: any) => s.name))
  const anomaly = lens?.anomaly
  const dt = lens?.dragon_tiger
  const dtItem = dt?.item?.[0]
  const monitor = lens?.monitor
  const hotRank = lens?.hot_rank
  const skyItem = skyrocket.find((s) => s.thscode === lens?.thscode)

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/40 animate-fade-in" onClick={close} />
      <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(1240px,96vw)] bg-panel rounded-xl border-2 border-[#A855F7] shadow-[0_0_16px_rgba(168,85,247,0.7),0_0_42px_rgba(168,85,247,0.35)] max-h-[85vh] p-4 animate-pop-in">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 min-w-0">
            {lensTargetName && (
              <span className="text-base font-bold text-white truncate">
                {lensTargetName}
                {lensTarget && (
                  <span className="text-gray font-normal ml-1 text-xs">（{lensTarget.split('.')[0]}）</span>
                )}
              </span>
            )}
          </div>
          <button onClick={close}
            className="text-gray hover:text-red hover:scale-125 transition-transform text-xl leading-none font-bold shrink-0"
            title="关闭（Esc）">
            ×
          </button>
        </div>

        <div className="grid grid-cols-[3fr_1fr] gap-4 max-h-[calc(85vh-64px)]">
          {/* 左：日K */}
          <div className="min-w-0">
            {lensTarget && <KLineChart thscode={lensTarget} />}
          </div>

          {/* 右：透视镜 */}
          <div className="min-w-0 overflow-auto pr-1 border-l border-[#3E6DB5] pl-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
                <span className="text-sm font-bold text-amber">个股透视镜</span>
              </div>
              <button onClick={fetchAI} disabled={aiLoading}
                className="px-2 py-0.5 rounded border border-amber text-amber text-[10px] hover:bg-amber/10 disabled:opacity-50 transition-colors shrink-0">
                {aiLoading ? '解读中…' : 'AI解读'}
              </button>
            </div>
            {lensHolding && (
              <div className="text-xs border border-amber/40 bg-amber/5 rounded p-2 mb-2">
                <div className="text-white font-bold mb-1.5">持仓信息</div>
                <div className="space-y-1">
                  {lensHolding.buyTime && (
                    <div className="text-gray">买入时间 <span className="text-[#E5E7EB]">{lensHolding.buyTime}</span></div>
                  )}
                  <div className="text-gray">
                    成本 <span className="tabular text-white">{lensHolding.avgCost?.toFixed(3)}</span>
                    {' · '}总成本 <span className="tabular text-white">{lensHolding.totalCost?.toFixed(2)}</span>
                  </div>
                  {(() => {
                    const lp = lensHolding.lastPrice
                    const cost = lensHolding.avgCost
                    if (lp == null || cost == null) return null
                    const pnl = (lp - cost) * lensHolding.quantity
                    const pct = cost > 0 ? ((lp - cost) / cost) * 100 : 0
                    return (
                      <div className="text-gray">
                        浮动盈亏 <span className="tabular font-bold" style={{ color: pnl >= 0 ? '#FF3B5C' : '#00D084' }}>
                          {pnl >= 0 ? '+' : ''}{pnl.toFixed(2)}（{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%）
                        </span>
                      </div>
                    )
                  })()}
                </div>
              </div>
            )}
            {lens && (
              <div className="text-xs">
                {monitor && (
                  <div className="bg-red/20 border border-red text-red px-2 py-1.5 rounded mb-3">
                    ⚠ 重点监控期（至 {monitor.end_date || '近期'}）
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <div className="text-white font-bold mb-1">题材概念</div>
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
                      <div className="text-white font-bold mb-1">行业</div>
                      <div className="flex flex-wrap gap-1">
                        {industries.map((c: any) => (
                          <span key={c.thscode} className="px-1.5 py-0.5 rounded bg-panel text-gray">{c.name}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-white font-bold mb-1">异动解读</div>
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
                      <div className="text-white font-bold mb-1">龙虎榜（{dt.trade_date}）</div>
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

                  <div>
                    <div className="text-white font-bold mb-1">人气排名</div>
                    <div className="space-y-0.5">
                      <div>
                        飙升榜{' '}
                        {skyItem ? (
                          <>
                            <span className="tabular">#{skyItem.rank}</span>
                            {skyItem.rank_change ? (
                              <span className="tabular">
                                （{skyItem.rank_change > 0 ? `↑${skyItem.rank_change}` : `↓${Math.abs(skyItem.rank_change)}`}名）
                              </span>
                            ) : null}
                          </>
                        ) : (
                          '未上榜'
                        )}
                      </div>
                      <div>
                        热股榜{' '}
                        {hotRank ? (
                          <>
                            <span className="tabular">#{hotRank.rank}</span>
                            {hotRank.rank_change ? (
                              <span className="tabular">
                                （{hotRank.rank_change > 0 ? `↑${hotRank.rank_change}` : `↓${Math.abs(hotRank.rank_change)}`}名）
                              </span>
                            ) : null}
                          </>
                        ) : (
                          '未上榜'
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {!lens && <div className="text-gray text-xs">加载中…</div>}
          </div>
        </div>
      </div>

      {aiVisible && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60" onClick={() => setAiVisible(false)}>
          <div className="bg-[#11151F] border border-[#4A6488] rounded-lg p-4 w-[600px] max-w-[92vw] max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-bold text-amber">AI解读 {lensTargetName ? `· ${lensTargetName}` : ''}</span>
              <button onClick={() => setAiVisible(false)} className="text-gray hover:text-white text-lg leading-none">×</button>
            </div>
            <div className="flex-1 overflow-auto">
              {aiLoading ? (
                <div className="text-gray text-xs py-4 text-center">解读中…（约 10~30 秒）</div>
              ) : (
                <MarkdownContent content={aiResult || ''} />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
