import { useEffect, useState } from 'react'
import { useRadarStore } from '../../store/useRadarStore'
import { fetchStockLens } from '../../services/api'

export default function StockLens() {
  const [code, setCode] = useState('')
  const [lens, setLens] = useState<any>(null)
  const lensTarget = useRadarStore((s) => s.lensTarget)

  async function query(c: string) {
    if (!c) return
    try {
      setLens(await fetchStockLens(c))
    } catch {
      setLens(null)
    }
  }

  useEffect(() => {
    if (lensTarget) {
      setCode(lensTarget)
      void query(lensTarget)
    }
  }, [lensTarget])

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">个股透视镜</h2>
      <div className="flex gap-2 mb-2">
        <input value={code} onChange={(e) => setCode(e.target.value)}
          placeholder="如 600519.SH" className="bg-bg border border-panel rounded px-2 py-1 text-sm flex-1" />
        <button onClick={() => query(code)} className="bg-red text-white px-3 py-1 rounded text-sm">查询</button>
      </div>
      {lens && <pre className="text-xs text-gray overflow-auto max-h-64">{JSON.stringify(lens, null, 2)}</pre>}
    </div>
  )
}
