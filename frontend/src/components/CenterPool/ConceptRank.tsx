import { useEffect, useState } from 'react'
import axios from 'axios'
import { useRadarStore } from '../../store/useRadarStore'
import { formatAmount } from '../../utils/formatters'
import type { ConceptRankItem } from '../../types/market'
import MarkdownContent from './MarkdownContent'

const RED = '#FF3B5C'
const GREEN = '#00D084'

function fmtPct(v: number | null): string {
  if (v == null) return '—'
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
}
function pctColor(v: number | null): string {
  if (v == null) return '#6B7280'
  return v >= 0 ? RED : GREEN
}
function boardLabel(cnt: number | undefined): string {
  if (!cnt || cnt <= 0) return '—'
  if (cnt === 1) return '首板'
  return `${cnt}板`
}

export default function ConceptRank() {
  const [concepts, setConcepts] = useState<ConceptRankItem[]>([])
  const [selected, setSelected] = useState<ConceptRankItem | null>(null)
  const [stocks, setStocks] = useState<ConceptRankItem[]>([])
  const [sectorLogic, setSectorLogic] = useState<string | null>(null)
  const [logicExpanded, setLogicExpanded] = useState(false)
  const [sortBy, setSortBy] = useState<'pct' | 'tsi'>('tsi')
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  const selectedSector = useRadarStore((s) => s.selectedSector)

  const sortedConcepts = [...concepts].sort((a, b) =>
    sortBy === 'tsi'
      ? (b.tsi ?? 0) - (a.tsi ?? 0)
      : (b.price_change_ratio_pct ?? -1e9) - (a.price_change_ratio_pct ?? -1e9)
  )
  // TSI 最强三甲（同一金色高亮）
  const top3ByTsi = new Set(
    [...concepts].sort((a, b) => (b.tsi ?? 0) - (a.tsi ?? 0)).slice(0, 3).map((c) => c.thscode)
  )

  useEffect(() => {
    let cancelled = false
    const fetch = () => {
      axios.get<ConceptRankItem[]>('/api/radar/concept-rank')
        .then(({ data }) => { if (!cancelled) setConcepts(data ?? []) })
        .catch(() => {})
    }
    fetch()
    const timer = setInterval(fetch, 60000)  // 概念列表 60s 轮询
    return () => { cancelled = true; clearInterval(timer) }
  }, [])

  useEffect(() => {
    // 默认关联：TSI 最强的概念
    if (sortedConcepts.length > 0 && !selected) setSelected(sortedConcepts[0])
  }, [sortedConcepts, selected])

  // 题材下钻联动：点击主线题材概念 -> 选中对应概念
  useEffect(() => {
    if (selectedSector && concepts.length > 0) {
      const c = concepts.find((x) => x.name === selectedSector)
      if (c) setSelected(c)
    }
  }, [selectedSector, concepts])

  useEffect(() => {
    if (!selected) return
    let cancelled = false
    const fetch = () => {
      axios.get<ConceptRankItem[]>(`/api/radar/concept-stocks?thscode=${selected.thscode}`)
        .then(({ data }) => { if (!cancelled) setStocks(data ?? []) })
        .catch(() => {})
    }
    setStocks([])
    fetch()
    const timer = setInterval(fetch, 30000)  // 个股关联 30s 轮询
    return () => { cancelled = true; clearInterval(timer) }
  }, [selected])

  // 题材逻辑解读（选中概念时拉取）
  useEffect(() => {
    if (!selected) { setSectorLogic(null); return }
    setLogicExpanded(false)
    let cancelled = false
    axios.get<{ content?: string }>(`/api/radar/sector-logic?thscode=${selected.thscode}`)
      .then(({ data }) => { if (!cancelled) setSectorLogic(data?.content ?? null) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [selected])

  return (
    <div className="grid grid-cols-2 gap-2 h-full">
      {/* 左：概念涨幅排行 */}
      <div className="border border-[#4A6488] bg-panel rounded flex flex-col min-h-0">
        <div className="px-3 py-2 border-b border-panel shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
            <span className="text-sm font-bold text-amber">概念涨幅排行</span>
            <div className="ml-auto flex rounded border border-[#2A2F3A] overflow-hidden text-xs">
              <button onClick={() => setSortBy('pct')} className={`px-2 py-0.5 ${sortBy === 'pct' ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>涨幅</button>
              <button onClick={() => setSortBy('tsi')} className={`px-2 py-0.5 ${sortBy === 'tsi' ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>TSI</button>
            </div>
          </div>
          <div className="text-[10px] text-gray mt-0.5">共 {concepts.length} 个概念</div>
        </div>
        <div className="flex items-center gap-2 px-3 py-1 border-b border-panel text-[10px] text-gray shrink-0">
          <span className="w-6 text-center">#</span>
          <span className="flex-1">概念</span>
          <span className="w-8 text-right">涨停</span>
          <span className="w-11 text-right">TSI</span>
          <span className="w-16 text-right">涨跌幅</span>
        </div>
        <div className="flex-1 overflow-auto">
          {sortedConcepts.map((c, i) => {
            const isTop3 = top3ByTsi.has(c.thscode)
            return (
              <button key={c.thscode} onClick={() => setSelected(c)}
                className={`w-full text-left px-3 py-1.5 flex items-center gap-2 border-b border-panel ${selected?.thscode === c.thscode ? 'bg-panel/60' : 'hover:bg-panel/30'}`}>
                <span className={`text-[10px] tabular w-6 text-center shrink-0 ${isTop3 ? 'mainline-name font-bold' : 'text-gray'}`}>{i + 1}</span>
                <span className={`text-xs truncate flex-1 ${isTop3 ? 'mainline-name font-medium' : 'text-[#E5E7EB]'}`}>{c.name}</span>
                <span className="text-xs tabular text-amber w-8 text-right shrink-0">{c.limit_up_count && c.limit_up_count > 0 ? c.limit_up_count : '—'}</span>
                <span className="text-xs tabular font-bold w-11 text-right shrink-0" style={{ color: '#38BDF8' }}>{c.tsi != null && c.tsi > 0 ? c.tsi.toFixed(1) : '—'}</span>
                <span className="text-xs font-bold tabular w-16 text-right shrink-0" style={{ color: pctColor(c.price_change_ratio_pct) }}>{fmtPct(c.price_change_ratio_pct)}</span>
              </button>
            )
          })}
          {concepts.length === 0 && <div className="text-gray text-sm p-3">加载中…</div>}
        </div>
      </div>

      {/* 右：关联个股 */}
      <div className="border border-[#4A6488] bg-panel rounded flex flex-col min-h-0">
        <div className="px-3 py-2 border-b border-panel shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
            <span className="text-sm font-bold text-amber truncate">{selected?.name ?? '关联个股'}</span>
          </div>
          <div className="text-[10px] text-gray mt-0.5">关联个股按涨跌幅降序 · 共 {stocks.length} 只 · 点击看透视镜</div>
        </div>
        {sectorLogic && (
          <div className="px-3 py-2 border-b border-panel text-xs shrink-0">
            <button onClick={() => setLogicExpanded(!logicExpanded)} className="w-full flex items-center justify-between text-left">
              <span className="text-amber font-bold">题材逻辑</span>
              <span className="text-gray shrink-0">{logicExpanded ? '收起 ▲' : '展开 ▼'}</span>
            </button>
            {logicExpanded && <div className="mt-1.5"><MarkdownContent content={sectorLogic} /></div>}
          </div>
        )}
        <div className="flex items-center gap-2 px-3 py-1 border-b border-panel text-[10px] text-gray shrink-0">
          <span className="w-6 text-center">#</span>
          <span className="w-14">代码</span>
          <span className="flex-1">个股</span>
          <span className="w-16 text-right">成交额</span>
          <span className="w-10 text-right">连板</span>
          <span className="w-16 text-right">涨跌幅</span>
        </div>
        <div className="flex-1 overflow-auto">
          {stocks.map((s, i) => {
            const down = s.limit_down === true
            return (
              <button key={s.thscode} onClick={() => setLensTarget(s.thscode, s.name)}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 border-b border-panel hover:bg-panel/30">
                <span className="text-[10px] tabular text-gray w-6 text-center shrink-0">{i + 1}</span>
                <span className="text-[10px] tabular text-gray w-14 shrink-0">{s.thscode?.split('.')[0]}</span>
                <span className="text-xs text-[#E5E7EB] truncate flex-1">{s.name}</span>
                <span className="text-xs tabular text-gray w-16 text-right shrink-0">{s.turnover != null ? formatAmount(s.turnover) : '—'}</span>
                <span className={`text-xs tabular w-10 text-right shrink-0 ${down ? 'text-green font-bold' : (s.board_cnt ?? 0) > 0 ? 'text-amber font-bold' : 'text-gray'}`}>
                  {down ? '跌停' : boardLabel(s.board_cnt)}
                </span>
                <span className="text-xs font-bold tabular w-16 text-right shrink-0" style={{ color: pctColor(s.price_change_ratio_pct) }}>{fmtPct(s.price_change_ratio_pct)}</span>
              </button>
            )
          })}
          {stocks.length === 0 && <div className="text-gray text-sm p-3">加载中…</div>}
        </div>
      </div>
    </div>
  )
}
