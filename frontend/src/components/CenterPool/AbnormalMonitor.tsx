import { useState } from 'react'
import { useRadarStore } from '../../store/useRadarStore'
import type { AbnormalMonitorItem, AnomalyAnalysisItem } from '../../types/market'

const RED = '#FF3B5C'
const AMBER = '#FFB800'
const GREEN = '#00D084'
const TEXT = '#E5E7EB'

function fmtMs(ms: number | null): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function isSevere(it: AbnormalMonitorItem): boolean {
  return it.monitor_type === 1 || it.monitor_type === 2
}

function isConvertibleBond(it: AbnormalMonitorItem): boolean {
  const ticker = (it.thscode || '').split('.')[0]
  return ticker.startsWith('11') || ticker.startsWith('12') || (it.name || '').includes('转债')
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-lg border border-[#2A2F3A] bg-panel px-4 py-3">
      <div className="text-[11px] text-gray">{label}</div>
      <div className="text-2xl font-bold tabular mt-1" style={{ color }}>{value}</div>
    </div>
  )
}

function tagColor(tag: string): string {
  if (['涨停', '大涨', '快速拉升'].includes(tag)) return RED
  if (['跌停', '大跌', '快速下挫'].includes(tag)) return GREEN
  return AMBER
}

function MonitorTable({ items }: { items: AbnormalMonitorItem[] }) {
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  return (
    <div className="rounded-lg border border-[#2A2F3A] bg-panel overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#2A2F3A] text-left text-[11px] text-gray">
            <th className="px-4 py-2.5 font-normal">股票</th>
            <th className="px-4 py-2.5 font-normal">类型</th>
            <th className="px-4 py-2.5 font-normal">监控区间</th>
            <th className="px-4 py-2.5 font-normal text-right">状态</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const severe = isSevere(it)
            const ongoing = it.end_date_ms == null
            return (
              <tr key={it.thscode ?? `${it.name}-${it.start_date_ms}`}
                onClick={() => it.thscode && setLensTarget(it.thscode, it.name)}
                className="border-b border-[#1A1F2A] last:border-0 hover:bg-[#0F141D] cursor-pointer">
                <td className="px-4 py-2.5">
                  <div className="font-medium" style={{ color: TEXT }}>{it.name ?? '—'}</div>
                  <div className="text-[10px] text-gray tabular">{it.thscode ?? ''}</div>
                </td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium"
                    style={{
                      color: severe ? RED : AMBER,
                      background: severe ? 'rgba(255,59,92,0.12)' : 'rgba(255,184,0,0.12)',
                      border: `1px solid ${severe ? 'rgba(255,59,92,0.3)' : 'rgba(255,184,0,0.3)'}`,
                    }}>
                    {it.monitor_label || (severe ? '严重异动' : '重点监控')}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-xs text-gray tabular">
                  {fmtMs(it.start_date_ms)} → {it.end_date_ms ? fmtMs(it.end_date_ms) : '至今'}
                </td>
                <td className="px-4 py-2.5 text-right text-xs">
                  <span className="inline-flex items-center gap-1.5" style={{ color: ongoing ? GREEN : '#6B7280' }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: ongoing ? GREEN : '#6B7280' }} />
                    {ongoing ? '监控中' : '已结束'}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function AnomalySection({ items }: { items: AnomalyAnalysisItem[] }) {
  const setLensTarget = useRadarStore((s) => s.setLensTarget)
  if (items.length === 0) return null
  return (
    <div className="rounded-lg border border-[#2A2F3A] bg-panel overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#2A2F3A] flex items-center justify-between">
        <div>
          <div className="text-sm font-medium" style={{ color: TEXT }}>当日异动解读</div>
          <div className="text-[11px] text-gray">快速拉升 / 大涨等 · 接近异动领先信号</div>
        </div>
        <span className="text-[11px] text-gray tabular">{items.length} 条</span>
      </div>
      <div className="divide-y divide-[#1A1F2A]">
        {items.map((it, i) => {
          const c = tagColor(it.tag_name)
          return (
            <div key={it.thscode ?? i} onClick={() => it.thscode && setLensTarget(it.thscode, it.stock_name)}
              className="px-4 py-2.5 flex items-start gap-3 hover:bg-[#0F141D] cursor-pointer">
              <div className="min-w-0 shrink-0" style={{ width: 90 }}>
                <div className="text-[13px] font-medium truncate" style={{ color: TEXT }}>{it.stock_name}</div>
                <div className="text-[10px] text-gray tabular truncate">{it.thscode}</div>
              </div>
              <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium"
                style={{ color: c, background: `${c}1F`, border: `1px solid ${c}4D` }}>
                {it.tag_name}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[11px] text-gray truncate">
                  {it.keyword_list.length > 0 && (
                    <span className="text-gray">关键词：{it.keyword_list.join('、')} · </span>
                  )}
                  <span className="text-gray">{it.analysis_content}</span>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function AbnormalMonitor() {
  const current = useRadarStore((s) => s.snapshot?.abnormal_monitor) ?? []
  const history = useRadarStore((s) => s.snapshot?.abnormal_monitor_history) ?? []
  const analysis = useRadarStore((s) => s.snapshot?.anomaly_analysis) ?? []
  const [view, setView] = useState<'current' | 'month'>('current')

  const monthAgo = Date.now() - 30 * 24 * 3600 * 1000
  const monthItems = history
    .filter((it) => it.start_date_ms >= monthAgo)
    .sort((a, b) => b.start_date_ms - a.start_date_ms)

  const items = (view === 'current' ? current : monthItems).filter((it) => !isConvertibleBond(it))

  const severeCount = items.filter(isSevere).length
  const keyCount = items.length - severeCount
  const ongoingCount = items.filter((i) => i.end_date_ms == null).length

  return (
    <div className="space-y-3">
      {/* 标题 */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] tracking-[0.18em] uppercase" style={{ color: AMBER }}>Abnormal Monitor</div>
          <div className="text-lg font-bold" style={{ color: TEXT }}>异动监控</div>
          <div className="text-xs text-gray">交易所严重异动与重点监控记录</div>
        </div>
        <div className="flex rounded border border-[#2A2F3A] overflow-hidden text-xs">
          <button type="button" onClick={() => setView('current')}
            className={`px-3 py-1 transition-colors ${view === 'current' ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>当前监控</button>
          <button type="button" onClick={() => setView('month')}
            className={`px-3 py-1 transition-colors ${view === 'month' ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>近一月异动</button>
        </div>
      </div>

      {/* 汇总 */}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="严重异动" value={severeCount} color={RED} />
        <Stat label="重点监控" value={keyCount} color={AMBER} />
        <Stat label="监控中" value={ongoingCount} color={GREEN} />
      </div>

      {/* 列表 */}
      {items.length === 0 ? (
        <div className="text-gray text-sm p-2">{view === 'current' ? '暂无异动监控记录' : '近一月暂无异动记录'}</div>
      ) : (
        <MonitorTable items={items} />
      )}

      {/* 当日异动解读（接近异动信号） */}
      <AnomalySection items={analysis} />

      <div className="text-[10px] text-gray leading-snug">
        类型码 1/2 为严重异动，其余为重点监控；开始/结束日期保留原监控区间，结束为空表示仍在监控中。近一月按监控开始日过滤。数据源：同花顺金融数据 API · 非投资建议。
      </div>
    </div>
  )
}
