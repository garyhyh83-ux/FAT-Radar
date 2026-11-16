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
      <div className="flex-1 rounded border border-[#2A2F3A] bg-panel p-3">
        <div className="text-sm mb-2" style={{ color }}>{title}</div>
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
    <div className="flex-1 rounded border border-[#2A2F3A] bg-panel p-3">
      <div className="text-sm mb-2" style={{ color }}>{title}</div>
      <div className="flex flex-col gap-1">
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

export default function BacktestV2Cards() {
  const [data, setData] = useState<BacktestV2Response | null>(null)

  useEffect(() => {
    let cancelled = false
    axios.get<BacktestV2Response>('/api/radar/backtest-v2')
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  return (
    <div className="flex gap-2 mt-2">
      <Card title="主线前排连板" color={RED} group={data?.mainline ?? null} />
      <Card title="杂毛首板" color={GREEN} group={data?.noise ?? null} />
    </div>
  )
}
