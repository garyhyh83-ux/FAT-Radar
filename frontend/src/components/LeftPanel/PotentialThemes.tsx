import { useEffect, useState } from 'react'
import axios from 'axios'

interface PotentialTheme {
  name: string
  reason: string
}

export default function PotentialThemes() {
  const [themes, setThemes] = useState<PotentialTheme[]>([])

  useEffect(() => {
    const load = () => axios.get<PotentialTheme[]>('/api/radar/potential-themes')
      .then(({ data }) => setThemes(data || []))
      .catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">今日潜力题材</h2>
      {themes.length === 0 ? (
        <div className="text-gray text-xs">暂无（盘前 8:30 生成）</div>
      ) : (
        <div className="space-y-1.5">
          {themes.map((t, i) => (
            <div key={i} className="border-t border-panel pt-1.5 first:border-t-0 first:pt-0">
              <div className="text-xs font-bold text-red">{i + 1}. {t.name}</div>
              <div className="text-[10px] text-gray leading-snug mt-0.5">{t.reason}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
