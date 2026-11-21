import { useEffect, useState } from 'react'
import axios from 'axios'
import type { BacktestV2Group, BacktestV2Response } from '../types/market'

const RED = '#FF3B5C'
const GREEN = '#00D084'
const TEXT = '#E5E7EB'

function pct(v: number): string {
  return `${(v * 100).toFixed(2)}%`
}

function sign(v: number): string {
  if (v > 0) return `+${(v * 100).toFixed(2)}%`
  return `${(v * 100).toFixed(2)}%`
}

function Card({ title, color, group }: { title: string; color: string; group: BacktestV2Group | null }) {
  if (!group) {
    return (
      <div className="flex-1 rounded border border-[#2A2F3A] bg-panel p-2">
        <div className="text-xs mb-1.5" style={{ color }}>{title}</div>
        <div className="text-gray text-sm">计算中…</div>
      </div>
    )
  }
  const rows = [
    { label: '样本数', value: String(group.sample_count) },
    { label: '平均竞价收益', value: sign(group.avg_open_return) },
    { label: '平均收盘收益', value: sign(group.avg_close_return) },
    { label: '低开率', value: pct(group.gap_down_ratio) },
    { label: '收阴率', value: pct(group.down_ratio) },
  ]
  return (
    <div className="flex-1 rounded border border-[#2A2F3A] bg-panel p-2">
      <div className="text-xs mb-1.5" style={{ color }}>{title}</div>
      <div className="flex flex-col gap-0.5">
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between text-xs">
            <span style={{ color: TEXT }}>{r.label}</span>
            <span style={{ color: TEXT }}>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Cell({ group }: { group: BacktestV2Group | null | undefined }) {
  if (!group) {
    return <span className="text-gray">—</span>
  }
  return (
    <div className="flex flex-col gap-0.5">
      <span style={{ color: TEXT }}>{group.sample_count} 样本</span>
      <span style={{ color: TEXT }}>收盘 {sign(group.avg_close_return)}</span>
      <span style={{ color: TEXT }}>收阴 {pct(group.down_ratio)}</span>
    </div>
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

  const segments = data?.by_seal
  const isEmptyLocal = source === 'local' && data != null &&
    (data.mainline?.sample_count ?? 0) === 0 && (data.noise?.sample_count ?? 0) === 0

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
        <div className="mt-2 rounded border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-amber">
          归档历史积累中（部署后每日 15:10 盘后自动归档）…
        </div>
      )}

      <div className="flex gap-2 mt-2">
        <Card title="主线前排连板" color={RED} group={data?.mainline ?? null} />
        <Card title="杂毛首板" color={GREEN} group={data?.noise ?? null} />
      </div>
      <div className="mt-2 rounded border border-[#2A2F3A] bg-panel p-2">
        <div className="text-xs mb-1.5" style={{ color: TEXT }}>按次日封板率分段</div>
        {!segments ? (
          <div className="text-gray text-sm">计算中…</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="text-left text-gray font-normal py-1">分段</th>
                <th className="text-left text-gray font-normal py-1">主线前排</th>
                <th className="text-left text-gray font-normal py-1">杂毛首板</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((seg) => (
                <tr key={seg.label} className="border-t border-[#2A2F3A]">
                  <td className="py-2 pr-2 align-top" style={{ color: TEXT }}>{seg.label}</td>
                  <td className="py-2 pr-2 align-top"><Cell group={seg.mainline} /></td>
                  <td className="py-2 align-top"><Cell group={seg.noise} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
