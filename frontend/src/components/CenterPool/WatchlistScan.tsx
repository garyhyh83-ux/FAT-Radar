import { useEffect, useRef, useState } from 'react'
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
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const loadCount = () => axios.get<{ count: number }>('/api/radar/watchlist')
    .then(({ data }) => setCount(data?.count ?? 0))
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

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    setImporting(true)
    try {
      const { data } = await axios.post('/api/radar/watchlist/upload', formData)
      setCount(data?.count ?? 0)
      scan()
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-gray">备选库 <span className="text-amber font-bold">{count}</span> 只</span>
        <span className="text-[10px] text-gray">TSI 前三主线 · 涨幅 5%~9% · 30 秒刷新</span>
        <label className="ml-auto px-3 py-1 rounded bg-amber text-black text-xs font-bold hover:opacity-90 cursor-pointer shrink-0">
          {importing ? '导入中…' : '导入文件'}
          <input ref={fileRef} type="file" accept=".txt,.csv" onChange={onFile} className="hidden" />
        </label>
      </div>

      <PoolTable columns={columns} data={items} />
    </div>
  )
}
