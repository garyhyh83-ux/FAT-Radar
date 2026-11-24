import { useEffect, useState } from 'react'
import axios from 'axios'
import { useRadarStore } from '../../store/useRadarStore'

interface SurgeItem {
  thscode: string
  ticker: string
  name: string | null
  price_change_ratio_pct: number | null
  last_price: number | null
}

export default function MainlineSurge() {
  const [list, setList] = useState<SurgeItem[]>([])
  const setLensTarget = useRadarStore((s) => s.setLensTarget)

  useEffect(() => {
    const load = () => axios.get<SurgeItem[]>('/api/radar/watchlist-scan')
      .then(({ data }) => setList(data || []))
      .catch(() => {})
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">主线强势（5%~9%）</h2>
      {list.length === 0 ? (
        <div className="text-gray text-xs">无</div>
      ) : (
        <div className="space-y-1">
          {list.map((it) => (
            <div key={it.thscode} onClick={() => setLensTarget(it.thscode, it.name ?? it.ticker)}
              className="flex justify-between text-xs border-t border-panel pt-1 cursor-pointer hover:bg-panel/70">
              <span>{it.name ?? it.ticker}</span>
              <span className="tabular text-red">+{it.price_change_ratio_pct?.toFixed(2)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
