import { useEffect, useState } from 'react'
import axios from 'axios'
import { createColumnHelper } from '@tanstack/react-table'
import PoolTable from './PoolTable'

interface NextDayCandidate {
  thscode: string
  name: string
  reason: string
}

const col = createColumnHelper<NextDayCandidate>()

const columns = [
  col.accessor('name', {
    header: '名称',
    cell: (c) => <span className="text-red font-medium">{c.getValue()}</span>,
  }),
  col.accessor('thscode', { header: '代码', cell: (c) => c.getValue()?.split('.')[0] ?? '-' }),
  col.accessor('reason', { header: '一进二逻辑', cell: (c) => c.getValue() ?? '-' }),
]

export default function FirstBoardTable() {
  const [candidates, setCandidates] = useState<NextDayCandidate[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    axios.get<NextDayCandidate[]>('/api/radar/next-day-candidates')
      .then(({ data }) => setCandidates(data || []))
      .catch(() => setCandidates([]))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="space-y-2">
      <div className="text-[10px] text-gray">AI 复盘筛选 · 次日一进二重点观察（点击看透视镜）</div>
      {loading ? (
        <div className="text-gray text-sm p-3">分析中…（约 10~30 秒）</div>
      ) : (
        <PoolTable columns={columns} data={candidates} />
      )}
    </div>
  )
}
