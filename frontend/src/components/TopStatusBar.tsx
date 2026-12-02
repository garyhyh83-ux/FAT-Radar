import { useEffect, useState } from 'react'
import axios from 'axios'
import { useRadarStore } from '../store/useRadarStore'
import { pctColor, formatYi } from '../utils/formatters'
import SettingsModal from './SettingsModal'

function tempColor(t: number): string {
  if (t >= 70) return '#FF3B5C'
  if (t >= 50) return '#FFB800'
  if (t >= 30) return '#00D084'
  return '#38BDF8'
}

const PHASE_LABELS: Record<string, string> = {
  auction: '集合竞价',
  intraday: '盘中交易',
  lunch: '午间休市',
  premarket: '盘前',
  afterhours: '盘后复盘',
  closed: '休市',
}

const PHASE_COLORS: Record<string, string> = {
  auction: 'text-amber',
  intraday: 'text-red',
  lunch: 'text-cyan-300',
  premarket: 'text-sky-400',
  afterhours: 'text-green',
  closed: 'text-gray',
}

const INDEX_SHORT_NAMES: Record<string, string> = {
  '000001.SH': '沪指',
  '399001.SZ': '深指',
  '399006.SZ': '创业',
  '000688.SH': '科创',
}

const NET_STATUS: Record<string, { label: string; color: string }> = {
  online: { label: '在线', color: '#00D084' },
  offline: { label: '离线', color: '#FF3B5C' },
  poor: { label: '网络不佳', color: '#FFB800' },
}

function renderSummary(content: string) {
  return content.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <span key={i} className="font-bold" style={{ color: '#FF3B5C' }}>{part.slice(2, -2)}</span>
    }
    return <span key={i}>{part}</span>
  })
}

export default function TopStatusBar() {
  const stats = useRadarStore((s) => s.snapshot?.stats)
  const phase = useRadarStore((s) => s.snapshot?.phase)
  const indexes = useRadarStore((s) => s.snapshot?.market_indexes) ?? []
  const mt = useRadarStore((s) => s.snapshot?.market_turnover)
  const lastAlert = useRadarStore((s) => s.lastAlert)
  const networkStatus = useRadarStore((s) => s.networkStatus)
  const net = NET_STATUS[networkStatus] ?? NET_STATUS.online
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  const [searchQ, setSearchQ] = useState('')
  const [searchResults, setSearchResults] = useState<{ thscode: string; ticker: string; name: string }[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [intraday, setIntraday] = useState<{ content?: string } | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  useEffect(() => {
    const load = () => axios.get('/api/radar/intraday-summary')
      .then(({ data }) => setIntraday(data && data.content ? data : null))
      .catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])
  const now = new Date()
  const dateText = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${'日一二三四五六'[now.getDay()]}`
  const onSearch = (v: string) => {
    setSearchQ(v)
    const q = v.trim()
    if (!q) { setSearchResults([]); setSearchOpen(false); return }
    axios.get('/api/radar/search-stock', { params: { q } })
      .then(({ data }) => { setSearchResults(data || []); setSearchOpen(true) })
      .catch(() => {})
  }
  if (!stats) return <div className="h-12 flex items-center px-4 text-sm text-gray">{dateText}</div>

  const diff = mt && mt.total != null && mt.prev_total != null ? mt.total - mt.prev_total : null

  return (
    <div className="h-12 flex items-center gap-5 px-4 bg-panel rounded border border-panel animate-flow-glow">
      <div className="flex items-center gap-2 pr-3 border-r border-panel">
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="flex items-center gap-2 rounded-md px-2 py-0.5 animate-flow-glow cursor-pointer hover:bg-panel/60"
          title="系统设置"
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5 text-red" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="4.5" />
            <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
            <path d="M12 12 L19 5" />
          </svg>
          <span className="font-bold text-red text-sm tracking-wide">FAT-Radar</span>
        </button>
      </div>
      {indexes.map((it) => {
        const pct = it.price_change_ratio_pct
        const up = pct != null && pct > 0
        const down = pct != null && pct < 0
        return (
          <div key={it.thscode} className="flex items-baseline gap-1">
            <span className="text-gray text-xs">{INDEX_SHORT_NAMES[it.thscode] ?? it.name}</span>
            <span className={`text-[10px] leading-none ${up ? 'text-red' : down ? 'text-green' : 'text-gray'}`}>
              {up ? '▲' : down ? '▼' : '·'}
            </span>
            <span className={`tabular text-sm ${pct != null ? pctColor(pct) : 'text-gray'}`}>
              {pct != null ? `${up ? '+' : ''}${pct.toFixed(2)}%` : '--'}
            </span>
          </div>
        )
      })}
      {mt && mt.total > 0 && (
        <div className="flex items-center gap-2">
          <span className="w-[3px] h-[14px] bg-amber rounded-sm shrink-0" />
          <div className="flex items-baseline gap-2">
            <span className="text-gray text-xs font-bold">两市</span>
            <span className="tabular text-base font-bold text-red">{formatYi(mt.total)}</span>
            {diff != null && (
              <span className="flex items-baseline gap-1">
                <span className="text-[10px] text-gray">{mt.same_time ? '较昨同时' : '较上日'}</span>
                <span className="tabular font-bold text-base text-amber animate-breath">{diff >= 0 ? '+' : ''}{formatYi(diff)}</span>
              </span>
            )}
          </div>
        </div>
      )}
      {stats.temperature != null && (
        <div className="flex items-center gap-2">
          <span className="w-[3px] h-[14px] bg-amber rounded-sm shrink-0" />
          <div className="flex items-center gap-1.5">
            <span className="text-gray text-xs">热度</span>
            <div className="flex items-center">
              <div className="w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 animate-breath" style={{ borderColor: tempColor(stats.temperature) }}>
                <div className="w-2 h-2 rounded-full" style={{ background: tempColor(stats.temperature) }} />
              </div>
              <div className="h-2 w-24 bg-panel rounded-full overflow-hidden -ml-1">
                <div className="h-full rounded-full" style={{ width: `${stats.temperature}%`, background: tempColor(stats.temperature) }} />
              </div>
            </div>
            <span className="tabular text-base font-bold animate-breath" style={{ color: tempColor(stats.temperature) }}>{stats.temperature.toFixed(0)}°</span>
          </div>
        </div>
      )}
      {stats.seal_rate != null && stats.seal_rate < 0.55 && (
        <span className="bg-amber/20 border border-amber text-amber px-2 py-0.5 rounded text-xs animate-breath shrink-0">
          ⚠ 分歧/退潮预警：封板率 {(stats.seal_rate * 100).toFixed(1)}%，炸板 {stats.open_stock_count ?? 0} 家
        </span>
      )}
      {intraday && intraday.content && (
        <span className="bg-amber/10 border border-amber/40 text-amber px-2 py-0.5 rounded text-xs shrink-0 max-w-[360px] truncate" title={intraday.content}>
          📡 {renderSummary(intraday.content)}
        </span>
      )}
      <div className="flex-1" />
      <div className="relative shrink-0">
        <input
          value={searchQ}
          onChange={(e) => onSearch(e.target.value)}
          onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
          onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
          placeholder="🔍 搜索股票"
          className="w-36 bg-panel border border-[#2A2F3A] rounded px-2 py-0.5 text-xs text-[#E5E7EB] outline-none focus:border-amber placeholder:text-gray"
        />
        {searchOpen && searchResults.length > 0 && (
          <div className="absolute right-0 top-full mt-1 w-48 bg-[#11151F] border border-[#4A6488] rounded shadow-lg z-50 max-h-72 overflow-y-auto">
            {searchResults.map((r) => (
              <button key={r.thscode} type="button"
                onMouseDown={() => { setLensTarget(r.thscode, r.name); setSearchOpen(false); setSearchQ(''); setSearchResults([]) }}
                className="w-full text-left px-2 py-1.5 text-xs hover:bg-panel/60 flex items-center justify-between">
                <span className="text-[#E5E7EB]">{r.name}</span>
                <span className="text-gray tabular">{r.ticker}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {lastAlert && (
        <div className="flex items-center gap-1.5 text-xs text-amber min-w-0">
          <span className="w-2 h-2 rounded-full bg-red animate-breath shrink-0" />
          <span className="truncate max-w-[220px]">{lastAlert.text}</span>
        </div>
      )}
      <div className="text-xs text-gray">{dateText}</div>
      <div className="text-xs text-gray">交易时段：<span className={`font-bold ${PHASE_COLORS[phase ?? ''] ?? 'text-gray'}`}>{phase ? PHASE_LABELS[phase] ?? phase : '--'}</span></div>
      <div className="flex items-center gap-1.5 text-xs border-l border-panel pl-3">
        <span className={`w-2 h-2 rounded-full ${networkStatus !== 'online' ? 'animate-breath' : ''}`} style={{ background: net.color }} />
        <span className="font-bold" style={{ color: net.color }}>{net.label}</span>
      </div>
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  )
}
