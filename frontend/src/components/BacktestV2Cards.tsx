import { useEffect, useState } from 'react'
import axios from 'axios'
import type { BacktestV2Group, BacktestV2Response } from '../types/market'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const TEXT = '#E5E7EB'
const GRAY = '#6B7280'

function pct(v: number): string {
  return `${(v * 100).toFixed(2)}%`
}
function sign(v: number): string {
  if (v > 0) return `+${(v * 100).toFixed(2)}%`
  return `${(v * 100).toFixed(2)}%`
}
function num(v: number | undefined): string {
  return v == null ? '—' : String(v)
}

function Cell({ group }: { group: BacktestV2Group | null | undefined }) {
  if (!group) return <span className="text-gray">—</span>
  return (
    <span>
      <span style={{ color: TEXT }}>{group.sample_count} 样本</span>
      <span className="text-gray"> · 收盘 </span>
      <span style={{ color: TEXT }}>{sign(group.avg_close_return)}</span>
      <span className="text-gray"> · 收阴 </span>
      <span style={{ color: TEXT }}>{pct(group.down_ratio)}</span>
    </span>
  )
}

export default function BacktestV2Cards() {
  const [source, setSource] = useState<'api' | 'local'>('api')
  const [data, setData] = useState<BacktestV2Response | null>(null)

  useEffect(() => {
    let cancelled = false
    const url = source === 'api' ? '/api/radar/backtest-v2' : '/api/radar/backtest-v2/local'
    setData(null)
    axios.get<BacktestV2Response>(url)
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => { if (!cancelled) setData(null) })
    return () => { cancelled = true }
  }, [source])

  const mainline = data?.mainline ?? null
  const noise = data?.noise ?? null
  const segments = data?.by_seal
  const isEmptyLocal = source === 'local' && data != null &&
    (data.mainline?.sample_count ?? 0) === 0 && (data.noise?.sample_count ?? 0) === 0

  const rows: [string, string, string][] = [
    ['样本数', num(mainline?.sample_count), num(noise?.sample_count)],
    ['平均竞价收益', mainline ? sign(mainline.avg_open_return) : '—', noise ? sign(noise.avg_open_return) : '—'],
    ['平均收盘收益', mainline ? sign(mainline.avg_close_return) : '—', noise ? sign(noise.avg_close_return) : '—'],
    ['低开率', mainline ? pct(mainline.gap_down_ratio) : '—', noise ? pct(noise.gap_down_ratio) : '—'],
    ['收阴率', mainline ? pct(mainline.down_ratio) : '—', noise ? pct(noise.down_ratio) : '—'],
  ]

  return (
    <div>
      <div className="flex items-center justify-between mt-2">
        <div className="flex rounded border border-[#2A2F3A] overflow-hidden text-xs">
          <button type="button" onClick={() => setSource('api')}
            className={`px-3 py-1 transition-colors ${source === 'api' ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>实时 API</button>
          <button type="button" onClick={() => setSource('local')}
            className={`px-3 py-1 transition-colors ${source === 'local' ? 'bg-panel text-white' : 'text-gray hover:text-white'}`}>本地归档</button>
        </div>
      </div>

      {isEmptyLocal && (
        <div className="mt-2 rounded border border-amber/40 bg-amber/10 px-3 py-1.5 text-xs text-amber">
          归档历史积累中（部署后每日 15:10 盘后自动归档）…
        </div>
      )}

      {/* 汇总表：指标 × 主线前排/杂毛首板 */}
      <div className="mt-2 rounded border border-[#2A2F3A] bg-panel p-2">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="text-left text-gray font-normal py-0.5">指标</th>
              <th className="text-right font-normal py-0.5" style={{ color: RED }}>主线前排连板</th>
              <th className="text-right font-normal py-0.5" style={{ color: GREEN }}>杂毛首板</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, m, n]) => (
              <tr key={label} className="border-t border-[#2A2F3A]">
                <td className="py-0.5" style={{ color: GRAY }}>{label}</td>
                <td className="py-0.5 text-right tabular" style={{ color: TEXT }}>{m}</td>
                <td className="py-0.5 text-right tabular" style={{ color: TEXT }}>{n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 按次日封板率分段 */}
      <div className="mt-2 rounded border border-[#2A2F3A] bg-panel p-2">
        <div className="text-xs mb-1" style={{ color: TEXT }}>按次日封板率分段</div>
        {!segments ? (
          <div className="text-gray text-xs">计算中…</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="text-left text-gray font-normal py-0.5">分段</th>
                <th className="text-left text-gray font-normal py-0.5">主线前排</th>
                <th className="text-left text-gray font-normal py-0.5">杂毛首板</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((seg) => (
                <tr key={seg.label} className="border-t border-[#2A2F3A]">
                  <td className="py-1 pr-2 align-top" style={{ color: TEXT }}>{seg.label}</td>
                  <td className="py-1 pr-2 align-top"><Cell group={seg.mainline} /></td>
                  <td className="py-1 align-top"><Cell group={seg.noise} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
