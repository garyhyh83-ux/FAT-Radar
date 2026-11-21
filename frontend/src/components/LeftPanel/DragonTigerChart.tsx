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

function StatCard({ label, value, color = '#E5E7EB' }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-lg border border-panel bg-panel/50 px-2 py-1.5">
      <div className="text-[10px] text-gray truncate">{label}</div>
      <div className="text-xs font-bold tabular" style={{ color }}>{value}</div>
    </div>
  )
}

// 居中双向金额条：净买向右（红），净卖向左（绿）
function DivergingBar({ value, maxAbs }: { value: number; maxAbs: number }) {
  const pct = (Math.abs(value) / maxAbs) * 50
  const left = value >= 0 ? 50 : 50 - pct
  return (
    <div className="flex-1 h-3 relative rounded bg-black/40 overflow-hidden">
      <div className="absolute inset-y-0 left-1/2 w-px bg-[#2A2F3A]" />
      <div className="h-full" style={{ width: `${pct}%`, marginLeft: `${left}%`, background: value >= 0 ? RED : GREEN }} />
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

  // 汇总
  const totalBuy = stocks.reduce((s, it) => s + (it.buy_value || 0), 0)
  const totalSell = stocks.reduce((s, it) => s + (it.sell_value || 0), 0)
  const totalNet = stocks.reduce((s, it) => s + (it.net_value || 0), 0)
  const totalOrgNet = stocks.reduce((s, it) => s + (it.org_net_value || 0), 0)
  const totalHmNet = stocks.reduce((s, it) => s + (it.hot_money_net_value || 0), 0)

  // 机构榜 = 有机构席位的个股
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
      {/* 头部：交易日 + 数据源 */}
      <div className="flex items-center gap-3 mb-2 flex-wrap">
        <span className="text-[#E5E7EB] font-medium">龙虎榜</span>
        {data.trade_date && <span className="text-xs text-gray">交易日 {data.trade_date}</span>}
        <span className="ml-auto text-[10px] text-[#6B7280]">数据源：同花顺 Fuyao</span>
      </div>

      {/* 汇总卡片 */}
      <div className="grid grid-cols-3 md:grid-cols-6 gap-1.5 mb-2">
        <StatCard label="股票数量" value={String(stocks.length)} />
        <StatCard label="买入总额" value={formatAmount(totalBuy)} color={RED} />
        <StatCard label="卖出总额" value={formatAmount(totalSell)} color={GREEN} />
        <StatCard label="净额" value={signedYi(totalNet)} color={totalNet >= 0 ? RED : GREEN} />
        <StatCard label="机构净额" value={signedYi(totalOrgNet)} color={totalOrgNet >= 0 ? RED : GREEN} />
        <StatCard label="游资净额" value={signedYi(totalHmNet)} color={totalHmNet >= 0 ? RED : GREEN} />
      </div>

      {/* 榜切换 + 排序 */}
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <div className="flex rounded border border-panel overflow-hidden">
          {BOARD_TABS.map((t) => (
            <button key={t.key} type="button"
              onClick={() => { setBoardType(t.key); setSelectedStock(null); setSelectedSeat(null) }}
              className={`px-3 py-1 text-xs ${boardType === t.key ? 'bg-red text-white' : 'bg-panel text-gray hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </div>
        {boardType !== 'hot_money' && (
          <div className="flex items-center gap-1 text-xs">
            <span className="text-gray">排序</span>
            {SORT_TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setSortBy(t.key)}
                className={`px-2 py-1 rounded ${sortBy === t.key ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <span className="ml-auto text-[10px] text-[#6B7280]">
          {boardType === 'hot_money' ? `活跃席位 ${seats.length}` : `${sorted.length} 只`}
        </span>
      </div>

      {/* 列表 */}
      {boardType === 'hot_money' ? (
        <div>
          {seatSorted.map((seat) => (
            <button key={seat.name} type="button"
              onClick={() => setSelectedSeat(selectedSeat?.name === seat.name ? null : seat)}
              className={`w-full text-left border-t border-panel py-1.5 ${selectedSeat?.name === seat.name ? 'bg-panel/60' : 'hover:bg-panel/40'}`}>
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#E5E7EB] w-24 truncate shrink-0">{seat.name}</span>
                <DivergingBar value={seat.buying || 0} maxAbs={seatMaxAbs} />
                <span className="tabular text-xs w-20 text-right shrink-0" style={{ color: (seat.buying || 0) >= 0 ? RED : GREEN }}>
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
                className={`w-full text-left border-t border-panel py-1.5 ${sel ? 'bg-panel/60' : 'hover:bg-panel/40'}`}>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#E5E7EB] w-16 truncate shrink-0">{it.name}</span>
                  <DivergingBar value={v} maxAbs={maxAbs} />
                  <span className="tabular text-xs w-20 text-right shrink-0" style={{ color: v >= 0 ? RED : GREEN }}>{signedYi(v)}</span>
                </div>
              </button>
            )
          })}
          {sorted.length === 0 && <div className="text-gray text-sm p-2">暂无上榜股票</div>}
        </div>
      )}

      {/* 代表记录 */}
      {selectedStock && (
        <div className="mt-2 border-t border-panel pt-2 text-xs space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[#E5E7EB] font-medium">{selectedStock.name}</span>
            <span className="text-gray">{selectedStock.thscode}</span>
            <span className={`tabular ${pctColor(selectedStock.change || 0)}`}>
              {(selectedStock.change || 0) > 0 ? '+' : ''}{((selectedStock.change || 0) * 100).toFixed(2)}%
            </span>
            {selectedStock.range_days > 1 && <span className="text-[10px] text-amber">{selectedStock.range_days}日榜</span>}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-0.5 text-[#9CA3AF]">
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
        <div className="mt-2 border-t border-panel pt-2 text-xs space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[#E5E7EB] font-medium">{selectedSeat.name}</span>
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
      <div className="mt-2 text-[10px] text-[#6B7280] leading-snug">
        口径：全部榜=龙虎榜整体榜单；机构榜=含机构席位的个股；游资榜=游资席位聚合。金额单位元，净额正=净买入、负=净卖出（原始口径，不代表投资建议）。
      </div>
    </div>
  )
}
