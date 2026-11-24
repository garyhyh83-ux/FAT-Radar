import { useEffect, useState } from 'react'
import axios from 'axios'
import { createColumnHelper } from '@tanstack/react-table'
import PoolTable from './PoolTable'

interface WatchlistItem {
  thscode: string
  ticker: string
  name: string | null
  price_change_ratio_pct: number | null
  last_price: number | null
}

const col = createColumnHelper<WatchlistItem>()

const columns = [
  col.accessor('name', {
    header: '名称',
    cell: (c) => <span className="text-red font-medium">{c.getValue() ?? c.row.original.ticker}</span>,
  }),
  col.accessor('ticker', { header: '代码' }),
  col.accessor('price_change_ratio_pct', {
    header: '涨幅',
    cell: (c) => {
      const v = c.getValue()
      return v != null ? <span className="tabular text-red font-bold">+{v.toFixed(2)}%</span> : '-'
    },
  }),
  col.accessor('last_price', { header: '现价', cell: (c) => c.getValue()?.toFixed(2) ?? '-' }),
]

export default function WatchlistScan() {
  const [items, setItems] = useState<WatchlistItem[]>([])
  const [count, setCount] = useState(0)
  const [text, setText] = useState('')
  const [importing, setImporting] = useState(false)

  const loadCount = () => axios.get<string[]>('/api/radar/watchlist')
    .then(({ data }) => setCount((data || []).length))
    .catch(() => {})

  const scan = () => axios.get<WatchlistItem[]>('/api/radar/watchlist-scan')
    .then(({ data }) => setItems(data || []))
    .catch(() => {})

  useEffect(() => {
    loadCount()
    scan()
    const t = setInterval(scan, 30000)
    return () => clearInterval(t)
  }, [])

  const importCodes = async () => {
    const codes = text.split(/[\s,，;；]+/).map((c) => c.trim()).filter(Boolean)
    if (codes.length === 0) return
    setImporting(true)
    try {
      await axios.post('/api/radar/watchlist', { codes })
      setText('')
      loadCount()
      scan()
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-gray">备选库 <span className="text-amber font-bold">{count}</span> 只</span>
        <span className="text-[10px] text-gray">TSI 前三主线 · 涨幅 5%~9% · 30 秒刷新</span>
      </div>

      <div className="flex gap-2 items-end">
        <textarea value={text} onChange={(e) => setText(e.target.value)}
          className="flex-1 h-16 bg-[#0D1117] border border-[#4A6488] rounded p-2 text-xs text-[#E5E7EB] font-mono resize-none outline-none"
          placeholder={'粘贴备选库代码（逗号/换行/空格分隔）\n如：002148 603931 600770 ...'} />
        <button onClick={importCodes} disabled={importing}
          className="px-3 py-1.5 rounded bg-amber text-black text-xs font-bold hover:opacity-90 disabled:opacity-40 shrink-0">
          {importing ? '导入中…' : '导入'}
        </button>
      </div>

      <PoolTable columns={columns} data={items} />
    </div>
  )
}
