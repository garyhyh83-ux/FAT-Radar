import { useState } from 'react'
import { useRadarStore } from '../../store/useRadarStore'
import { formatAmount, pctColor } from '../../utils/formatters'
import type { DragonTigerStock, DragonTigerSeat } from '../../types/market'

const RED = '#FF3B5C'
const GREEN = '#00D084'

type BoardType = 'all' | 'org' | 'hot_money'
type SortKey = 'net' | 'org_net' | 'hm_net'

const BOARD_TABS: { key: BoardType; label: string }[] = [
  { key: 'all', label: '全部榜' },
  { key: 'org', label: '机构榜' },
  { key: 'hot_money', label: '游资榜' },
]

const SORT_TABS: { key: SortKey; label: string }[] = [
  { key: 'net', label: '净额' },
  { key: 'org_net', label: '机构净额' },
  { key: 'hm_net', label: '游资净额' },
]

function signedYi(v: number | null | undefined): string {
  const n = v || 0
  return `${n >= 0 ? '+' : '-'}${formatAmount(Math.abs(n))}`
}

function dedup(stocks: DragonTigerStock[]): DragonTigerStock[] {
  const seen = new Set<string>()
  const out: DragonTigerStock[] = []
  for (const it of stocks) {
    if (seen.has(it.thscode)) continue
    seen.add(it.thscode)
    out.push(it)
  }
  return out
}

function MetricCard({ label, value, note, color = '#E5E7EB', glow = RED }: {
  label: string; value: string; note?: string; color?: string; glow?: string
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-panel bg-panel px-4 py-3.5">
      <div className="absolute -right-7 -top-7 w-24 h-24 rounded-full pointer-events-none"
        style={{ background: `radial-gradient(circle, ${glow}24, transparent 70%)` }} />
      <div className="text-[11px] text-gray">{label}</div>
      <div className="text-xl font-bold tabular mt-1.5" style={{ color }}>{value}</div>
      {note && <div className="text-[10px] text-gray mt-1">{note}</div>}
    </div>
  )
}

// 居中双向资金条：左绿净流出、右红净流入，中心线分隔
function FlowTrack({ value, maxAbs }: { value: number; maxAbs: number }) {
  const pct = (Math.abs(value) / maxAbs) * 50
  return (
    <div className="h-2 rounded-full relative overflow-hidden"
      style={{ background: `linear-gradient(90deg, ${GREEN}12 0 49.6%, #2A2F3A 49.6% 50.4%, ${RED}12 50.4%)` }}>
      {value >= 0 ? (
        <div className="absolute h-full top-0 rounded-full" style={{ left: '50%', width: `${pct}%`, background: `linear-gradient(90deg, ${RED}, #FF8A9A)` }} />
      ) : (
        <div className="absolute h-full top-0 rounded-full" style={{ right: '50%', width: `${pct}%`, background: `linear-gradient(90deg, #35c79b, ${GREEN})` }} />
      )}
    </div>
  )
}

export default function DragonTigerChart() {
  const data = useRadarStore((s) => s.snapshot?.dragon_tiger)
  const [boardType, setBoardType] = useState<BoardType>('all')
  const [sortBy, setSortBy] = useState<SortKey>('net')
  const [selectedStock, setSelectedStock] = useState<DragonTigerStock | null>(null)
  const [selectedSeat, setSelectedSeat] = useState<DragonTigerSeat | null>(null)

  if (!data || !data.stock_items?.length) {
    return <div className="text-gray text-sm p-2">暂无龙虎榜数据</div>
  }

  const stocks = dedup(data.stock_items ?? [])
  const seats: DragonTigerSeat[] = data.hot_money_items ?? []

  // 汇总（与官方样例一致：4 项指标）
  const totalNet = stocks.reduce((s, it) => s + (it.net_value || 0), 0)
  const totalOrgNet = stocks.reduce((s, it) => s + (it.org_net_value || 0), 0)
  const totalHmBuying = seats.reduce((s, it) => s + (it.buying || 0), 0)

  const orgStocks = stocks.filter((it) => (it.org_buy_num || 0) + (it.org_sell_num || 0) > 0)
  const keyOf = (it: DragonTigerStock): number =>
    sortBy === 'net' ? it.net_value || 0 : sortBy === 'org_net' ? it.org_net_value || 0 : it.hot_money_net_value || 0

  const list = boardType === 'org' ? orgStocks : stocks
  const sorted = [...list].sort((a, b) => keyOf(b) - keyOf(a))
  const maxAbs = Math.max(1, ...sorted.map((it) => Math.abs(keyOf(it))))

  const seatSorted = [...seats].sort((a, b) => (b.buying || 0) - (a.buying || 0))
  const seatMaxAbs = Math.max(1, ...seats.map((s) => Math.abs(s.buying || 0)))

  return (
    <div className="flex flex-col">
      {/* 头部 */}
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div className="min-w-0">
          <div className="text-[#E5E7EB] font-medium">龙虎榜 · 机构与游资观察</div>
          <div className="text-[11px] text-gray mt-0.5">中心线左侧为净流出，右侧为净流入</div>
        </div>
        {data.trade_date && (
          <span className="ml-auto text-[11px] text-gray border border-panel rounded-full px-2.5 py-1">
            交易日 {data.trade_date} · 同花顺 REST API
          </span>
        )}
      </div>

      {/* 指标卡 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
        <MetricCard label="上榜股票" value={String(stocks.length)} note="全部榜" />
        <MetricCard label="全榜净额" value={signedYi(totalNet)} note="买入额减卖出额" color={totalNet >= 0 ? RED : GREEN} glow={totalNet >= 0 ? RED : GREEN} />
        <MetricCard label="机构净额" value={signedYi(totalOrgNet)} note="全部榜股票汇总" color={totalOrgNet >= 0 ? RED : GREEN} glow={totalOrgNet >= 0 ? RED : GREEN} />
        <MetricCard label="活跃游资买入" value={signedYi(totalHmBuying)} note={`${seats.length} 个席位标签`} color={totalHmBuying >= 0 ? RED : GREEN} glow={totalHmBuying >= 0 ? RED : GREEN} />
      </div>

      {/* 切换 + 排序 */}
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <div className="flex rounded-lg border border-panel overflow-hidden">
          {BOARD_TABS.map((t) => (
            <button key={t.key} type="button" aria-pressed={boardType === t.key}
              onClick={() => { setBoardType(t.key); setSelectedStock(null); setSelectedSeat(null) }}
              className={`px-3 py-1.5 text-xs ${boardType === t.key ? 'bg-red text-white' : 'bg-panel text-gray hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </div>
        {boardType !== 'hot_money' && (
          <div className="flex items-center gap-1 text-xs">
            <span className="text-gray">排序</span>
            {SORT_TABS.map((t) => (
              <button key={t.key} type="button" aria-pressed={sortBy === t.key}
                onClick={() => setSortBy(t.key)}
                className={`px-2 py-1 rounded-lg ${sortBy === t.key ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <span className="ml-auto text-[11px] text-gray">
          {boardType === 'hot_money' ? `活跃席位 ${seats.length}` : `${sorted.length} 只`}
        </span>
      </div>

      {/* 列表 */}
      {boardType === 'hot_money' ? (
        <div className="grid gap-1.5">
          {seatSorted.map((seat) => (
            <button key={seat.name} type="button"
              onClick={() => setSelectedSeat(selectedSeat?.name === seat.name ? null : seat)}
              className={`text-left rounded-xl border px-3 py-2 ${selectedSeat?.name === seat.name ? 'border-red bg-panel/60' : 'border-panel hover:border-red/50'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs text-[#E5E7EB]">{seat.name}</span>
                  <div className="text-[10px] text-gray truncate">{seat.rows.length} 只关联</div>
                </div>
                <span className="tabular text-sm font-bold shrink-0" style={{ color: (seat.buying || 0) >= 0 ? RED : GREEN }}>
                  {signedYi(seat.buying)}
                </span>
              </div>
            </button>
          ))}
          {seats.length === 0 && <div className="text-gray text-sm p-2">暂无游资席位</div>}
        </div>
      ) : (
        <div>
          {sorted.map((it) => {
            const v = keyOf(it)
            const sel = selectedStock?.thscode === it.thscode
            return (
              <button key={it.thscode} type="button"
                onClick={() => setSelectedStock(sel ? null : it)}
                className={`w-full text-left border-b border-panel py-1.5 ${sel ? 'bg-panel/50' : 'hover:bg-panel/30'}`}>
                <div className="flex items-center gap-3">
                  <div className="w-16 shrink-0 min-w-0">
                    <span className="text-xs text-[#E5E7EB] truncate block">{it.name}</span>
                    <span className="text-[10px] text-gray block truncate">{it.thscode}</span>
                  </div>
                  <FlowTrack value={v} maxAbs={maxAbs} />
                  <span className="tabular text-xs w-20 text-right shrink-0 font-bold" style={{ color: v >= 0 ? RED : GREEN }}>
                    {signedYi(v)}
                  </span>
                </div>
              </button>
            )
          })}
          {sorted.length === 0 && <div className="text-gray text-sm p-2">暂无上榜股票</div>}
        </div>
      )}

      {/* 代表记录 */}
      {selectedStock && (
        <div className="mt-3 border-t border-panel pt-2.5 text-xs space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[#E5E7EB] font-bold">{selectedStock.name}</span>
            <span className="text-gray">{selectedStock.thscode}</span>
            <span className={`tabular ${pctColor(selectedStock.change || 0)}`}>
              {(selectedStock.change || 0) > 0 ? '+' : ''}{((selectedStock.change || 0) * 100).toFixed(2)}%
            </span>
            {selectedStock.range_days > 1 && <span className="text-[10px] text-amber">{selectedStock.range_days}日榜</span>}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1 text-[#9CA3AF]">
            <div>买入 <span className="text-red tabular">{formatAmount(selectedStock.buy_value || 0)}</span></div>
            <div>卖出 <span className="text-green tabular">{formatAmount(selectedStock.sell_value || 0)}</span></div>
            <div>净额 <span className="tabular">{signedYi(selectedStock.net_value)}</span></div>
            <div>机构净额 <span className="tabular">{signedYi(selectedStock.org_net_value)}</span></div>
            <div>游资净额 <span className="tabular">{signedYi(selectedStock.hot_money_net_value)}</span></div>
            <div>机构 买{selectedStock.org_buy_num || 0} 卖{selectedStock.org_sell_num || 0}</div>
          </div>
          {selectedStock.limit_reason && <div className="text-gray">涨跌停原因：{selectedStock.limit_reason}</div>}
          {selectedStock.concept_list?.length > 0 && (
            <div className="text-gray">概念：{selectedStock.concept_list.map((c) => c.name).filter(Boolean).join('、')}</div>
          )}
        </div>
      )}

      {selectedSeat && (
        <div className="mt-3 border-t border-panel pt-2.5 text-xs space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-[#E5E7EB] font-bold">{selectedSeat.name}</span>
            <span className="tabular" style={{ color: (selectedSeat.buying || 0) >= 0 ? RED : GREEN }}>{signedYi(selectedSeat.buying)}</span>
          </div>
          <div className="space-y-0.5">
            {selectedSeat.rows.slice(0, 8).map((r) => (
              <div key={r.thscode} className="flex items-center gap-2">
                <span className="text-[#E5E7EB]">{r.name}</span>
                <span className="tabular text-gray">{signedYi(r.net_value)}</span>
                <span className="text-gray truncate">{r.limit_reason || ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 口径 */}
      <div className="mt-3 pt-2 border-t border-panel text-[10px] text-[#6B7280] leading-snug">
        口径：全部榜=龙虎榜整体榜单；机构榜=含机构席位个股；游资榜=游资席位聚合。金额单位元，净额正=净买入、负=净卖出（原始口径）。上榜与净买入只描述公开榜单结构，不代表后续价格方向，非投资建议。
      </div>
    </div>
  )
}
