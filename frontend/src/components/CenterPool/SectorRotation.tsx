import { useEffect, useState } from 'react'
import axios from 'axios'

interface ThemeTop {
  rank: number
  name: string
  score: number
  lu: number
}

interface ThemeRotationRow {
  date: string
  top: ThemeTop[]
}

export default function SectorRotation() {
  const [rows, setRows] = useState<ThemeRotationRow[]>([])

  useEffect(() => {
    axios.get<ThemeRotationRow[]>('/api/radar/theme-rotation?days=20')
      .then(({ data }) => setRows(data || []))
      .catch(() => {})
  }, [])

  return (
    <div className="bg-panel rounded p-3 h-full overflow-y-auto">
      <div className="text-sm font-bold text-amber mb-2">题材轮动（近20日）</div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-gray border-b border-panel">
            <th className="py-1.5 font-normal">日期</th>
            <th className="py-1.5 font-normal">主线</th>
            <th className="py-1.5 font-normal">第二</th>
            <th className="py-1.5 font-normal">第三</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const t1 = r.top[0]
            const t2 = r.top[1]
            const t3 = r.top[2]
            return (
              <tr key={r.date} className="border-b border-panel">
                <td className="py-1.5 text-gray tabular">{r.date.slice(5)}</td>
                <td className="py-1.5 text-red font-medium">{t1?.name ?? '-'}</td>
                <td className="py-1.5 text-amber">{t2?.name ?? '-'}</td>
                <td className="py-1.5 text-cyan-300">{t3?.name ?? '-'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <div className="text-gray text-xs mt-2">暂无历史（盘后归档后生成，累积到 20 个交易日）</div>
      )}
    </div>
  )
}
