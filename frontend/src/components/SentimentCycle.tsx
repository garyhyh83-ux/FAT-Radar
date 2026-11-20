import { useRadarStore } from '../store/useRadarStore'
import { formatPct } from '../utils/formatters'

const COLORS: Record<string, string> = {
  '冰点期': '#38BDF8',
  '发酵期': '#FFB800',
  '高潮期': '#FF3B5C',
  '退潮期': '#00D084',
}

// 顺时针：冰点期(顶) → 发酵期(右) → 高潮期(底) → 退潮期(左)
const ARCS = [
  { phase: '冰点期', arc: 'M 50 20 A 30 30 0 0 1 80 50', dot: [80, 50], arrow: '80,57 74,50 86,50' },
  { phase: '发酵期', arc: 'M 80 50 A 30 30 0 0 1 50 80', dot: [50, 80], arrow: '43,80 50,74 50,86' },
  { phase: '高潮期', arc: 'M 50 80 A 30 30 0 0 1 20 50', dot: [20, 50], arrow: '20,43 14,50 26,50' },
  { phase: '退潮期', arc: 'M 20 50 A 30 30 0 0 1 50 20', dot: [50, 20], arrow: '57,20 50,14 50,26' },
]

export default function SentimentCycle() {
  const sentiment = useRadarStore((s) => s.snapshot?.stats?.sentiment)
  const stats = useRadarStore((s) => s.snapshot?.stats)
  if (!sentiment || !stats) return null
  const promos = [
    { label: '1→2', v: stats.promotion_rates['1to2'] },
    { label: '2→3', v: stats.promotion_rates['2to3'] },
    { label: '3→4', v: stats.promotion_rates['3to4'] },
    { label: '5+', v: stats.promotion_rates['5plus'] },
  ]
  const curColor = COLORS[sentiment.phase] ?? '#FF3B5C'
  const curArc = ARCS.find((a) => a.phase === sentiment.phase) ?? ARCS[0]

  return (
    <div className="bg-panel rounded p-3 w-56 flex flex-col shrink-0">
      <h2 className="text-sm font-bold mb-2 text-amber">市场情绪</h2>
      <div className="flex-1 flex flex-col items-center justify-center">
        <svg viewBox="0 0 100 100" className="w-36 h-36">
          {/* 缓慢旋转的虚线装饰环 */}
          <circle cx="50" cy="50" r="42" fill="none" stroke="#FFB800" strokeWidth="1.6" strokeOpacity="0.75"
            strokeDasharray="3 4" className="animate-spin-slow" />
          <circle cx="50" cy="50" r="33" fill="none" stroke="#2A3342" strokeWidth="0.5" />
          {ARCS.map((d) => {
            const isCur = d.phase === sentiment.phase
            return (
              <g key={d.phase} opacity={isCur ? 1 : 0.25}>
                {isCur && (
                  <path d={d.arc} stroke={COLORS[d.phase]} strokeWidth="13" fill="none"
                    strokeLinecap="round" opacity="0.22" />
                )}
                <path d={d.arc} stroke={COLORS[d.phase]} strokeWidth={isCur ? 7 : 5} fill="none" strokeLinecap="round" />
                <polygon points={d.arrow} fill={COLORS[d.phase]} opacity={isCur ? 1 : 0.5} />
              </g>
            )
          })}
          {/* 当前相位发光圆点 */}
          <circle cx={curArc.dot[0]} cy={curArc.dot[1]} r="3.5" fill={curColor} className="animate-breath" />
          <circle cx={curArc.dot[0]} cy={curArc.dot[1]} r="6" fill="none" stroke={curColor} strokeWidth="1" opacity="0.5" className="animate-breath" />
          <text x="50" y="53" textAnchor="middle" dominantBaseline="middle"
            fill={curColor} fontSize="15" fontWeight="bold">
            {sentiment.phase}
          </text>
        </svg>
        <div className="mt-2 px-3 py-2 rounded-lg border-2 text-sm font-bold text-center leading-snug"
          style={{ color: curColor, borderColor: curColor, background: `${curColor}22`, boxShadow: `0 0 20px ${curColor}66` }}>
          {sentiment.advice}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1 mt-3">
        <div className="text-xs">涨停 <span className="tabular text-red">{stats.limit_up_stock_count}</span></div>
        <div className="text-xs">炸板 <span className="tabular text-amber">{stats.open_stock_count}</span></div>
        <div className="text-xs">跌停 <span className="tabular text-green">{stats.limit_down_stock_count}</span></div>
        <div className="text-xs">封板率 <span className="tabular text-red">{formatPct(stats.seal_rate)}</span></div>
      </div>
      <div className="flex flex-wrap gap-1 mt-2">
        {promos.map((p) => {
          const v = p.v ?? 0
          const cls = v >= 0.4 ? 'text-red animate-breath' : v < 0.2 ? 'text-gray' : 'text-amber'
          return <span key={p.label} className={`px-1.5 py-0.5 rounded-full bg-panel text-[10px] ${cls}`}>{p.label} <span className="tabular">{formatPct(v)}</span></span>
        })}
      </div>
    </div>
  )
}
