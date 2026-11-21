import { useRadarStore } from '../../store/useRadarStore'
import type { AbnormalMonitorItem } from '../../types/market'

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

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-lg border border-[#2A2F3A] bg-panel px-4 py-3">
      <div className="text-[11px] text-gray">{label}</div>
      <div className="text-2xl font-bold tabular mt-1" style={{ color }}>{value}</div>
    </div>
  )
}

export default function AbnormalMonitor() {
  const items = useRadarStore((s) => s.snapshot?.abnormal_monitor) ?? []

  if (items.length === 0) {
    return (
      <div className="text-gray text-sm p-2">暂无异动监控记录</div>
    )
  }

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
          <div className="text-xs text-gray">交易所严重异动与重点监控记录 · 当前区间</div>
        </div>
        <div className="text-[11px] text-gray">严重异动 <span className="tabular" style={{ color: RED }}>{severeCount}</span> · 重点监控 <span className="tabular" style={{ color: AMBER }}>{keyCount}</span></div>
      </div>

      {/* 汇总 */}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="严重异动" value={severeCount} color={RED} />
        <Stat label="重点监控" value={keyCount} color={AMBER} />
        <Stat label="监控中" value={ongoingCount} color={GREEN} />
      </div>

      {/* 列表 */}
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
                  className="border-b border-[#1A1F2A] last:border-0 hover:bg-[#0F141D]">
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

      <div className="text-[10px] text-gray leading-snug">
        类型码 1/2 为严重异动，其余为重点监控；开始/结束日期保留原监控区间，结束为空表示仍在监控中。数据源：同花顺金融数据 API · 非投资建议。
      </div>
    </div>
  )
}
