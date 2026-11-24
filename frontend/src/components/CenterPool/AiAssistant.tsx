import { useEffect, useState } from 'react'
import axios from 'axios'
import ReviewReport from './ReviewReport'
import MarkdownContent from './MarkdownContent'
import IntradayChat from './IntradayChat'
import FirstBoardTable from './FirstBoardTable'

export default function AiAssistant() {
  const [mode, setMode] = useState<'premarket' | 'afterhours' | 'history' | 'chat'>('premarket')
  const [dates, setDates] = useState<string[]>([])
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [reports, setReports] = useState<Record<string, string>>({})

  useEffect(() => {
    axios.get<string[]>('/api/radar/review-dates')
      .then(({ data }) => {
        setDates(data || [])
        if (data && data.length > 0) setSelectedDate(data[0])
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!selectedDate) { setReports({}); return }
    axios.get<{ date: string; reports: Record<string, string> }>(`/api/radar/reviews?date=${selectedDate}`)
      .then(({ data }) => setReports(data?.reports ?? {}))
      .catch(() => {})
  }, [selectedDate])

  const btn = (active: boolean) =>
    `px-3 py-1 rounded text-sm ${active ? 'bg-red text-white' : 'bg-panel text-gray'}`

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-[3px] h-4 bg-amber rounded-sm shrink-0" />
        <button onClick={() => setMode('premarket')} className={btn(mode === 'premarket')}>盘前简报</button>
        <button onClick={() => setMode('afterhours')} className={btn(mode === 'afterhours')}>盘后复盘</button>
        <button onClick={() => setMode('chat')} className={btn(mode === 'chat')}>盘中参谋</button>
        <button onClick={() => setMode('history')} className={btn(mode === 'history')}>历史</button>
      </div>

      {mode === 'chat' ? (
        <IntradayChat />
      ) : mode !== 'history' ? (
        <div className="space-y-3">
          <ReviewReport type={mode as 'premarket' | 'afterhours'} />
          {mode === 'afterhours' && <FirstBoardTable />}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray">选择日期</span>
            <select value={selectedDate ?? ''} onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-[#0D1117] border border-[#4A6488] rounded px-2 py-1 text-xs text-[#E5E7EB] outline-none">
              {dates.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            {dates.length === 0 && <span className="text-xs text-gray">暂无历史报告</span>}
          </div>

          {Object.keys(reports).length === 0 && (
            <div className="text-gray text-xs">该日期暂无报告</div>
          )}

          {reports.premarket && (
            <div className="rounded-lg border border-[#4A6488] bg-panel p-3">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
                <span className="text-sm font-bold text-amber">盘前简报</span>
              </div>
              <MarkdownContent content={reports.premarket} />
            </div>
          )}
          {reports.afterhours && (
            <div className="rounded-lg border border-[#4A6488] bg-panel p-3">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
                <span className="text-sm font-bold text-amber">盘后复盘</span>
              </div>
              <MarkdownContent content={reports.afterhours} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
