import { useEffect, useRef, useState } from 'react'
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
  const [count, setCount] = useState(0)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const setLensTarget = useRadarStore((s) => s.setLensTarget)

  useEffect(() => {
    const load = () => axios.get<SurgeItem[]>('/api/radar/watchlist-scan')
      .then(({ data }) => setList(data || []))
      .catch(() => {})
    const loadCount = () => axios.get<{ count: number }>('/api/radar/watchlist')
      .then(({ data }) => setCount(data?.count ?? 0))
      .catch(() => {})
    load()
    loadCount()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [])

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    setImporting(true)
    try {
      const { data } = await axios.post('/api/radar/watchlist/upload', formData)
      setCount(data?.count ?? 0)
      const { data: scanData } = await axios.get('/api/radar/watchlist-scan')
      setList(scanData || [])
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="bg-panel rounded p-3">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-bold text-red">主线强势（5%~9%）</h2>
        <div className="flex items-center gap-1">
          {count > 0 && <span className="text-[10px] text-gray tabular">{count}</span>}
          <button onClick={() => fileRef.current?.click()}
            className="w-5 h-5 flex items-center justify-center rounded border border-red text-red text-sm leading-none hover:bg-red/10 transition-colors"
            title="导入备选库">{importing ? '…' : '+'}</button>
          <input ref={fileRef} type="file" accept=".txt,.csv" onChange={onFile} className="hidden" />
        </div>
      </div>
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
