import { useEffect, useState } from 'react'
import axios from 'axios'
import { useRadarStore } from '../../store/useRadarStore'

function fmtMs(ms: number | null | undefined): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function fmtTopicTime(s: string | null): string {
  if (!s) return ''
  const m = s.match(/^\d{4}-(\d{2}-\d{2}) (\d{2}:\d{2})/)
  return m ? `${m[1]} ${m[2]}` : s
}

interface Summary {
  time: string
  content: string
}

export default function NewsTabs() {
  const [tab, setTab] = useState<'news' | 'hot' | 'summary'>('news')
  const flash = useRadarStore((s) => s.snapshot?.news_flash) ?? []
  const topics = useRadarStore((s) => s.snapshot?.hot_topics) ?? []
  const [summaries, setSummaries] = useState<Summary[]>([])

  useEffect(() => {
    const load = () => axios.get<Summary[]>('/api/radar/intraday-summaries')
      .then(({ data }) => setSummaries(data || []))
      .catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  const tabBtn = (active: boolean) =>
    `px-3 py-1 transition-colors ${active ? 'bg-panel font-bold' : 'text-gray hover:text-white'}`

  return (
    <div className="bg-panel rounded p-3 shrink-0">
      <div className="flex items-center gap-2 mb-2">
        <span className="w-[3px] h-[14px] bg-amber rounded-sm shrink-0" />
        <div className="flex rounded border border-[#2A2F3A] overflow-hidden text-xs">
          <button onClick={() => setTab('news')}
            className={`${tabBtn(tab === 'news')} ${tab === 'news' ? 'text-red' : ''}`}>财经快讯</button>
          <button onClick={() => setTab('hot')}
            className={`${tabBtn(tab === 'hot')} ${tab === 'hot' ? 'text-amber' : ''}`}>一眼热点</button>
          <button onClick={() => setTab('summary')}
            className={`${tabBtn(tab === 'summary')} ${tab === 'summary' ? 'text-amber' : ''}`}>盘面综述</button>
        </div>
      </div>

      <div className="overflow-y-auto max-h-[320px]">
        {tab === 'news' ? (
          flash.length === 0 ? (
            <div className="text-gray text-xs">暂无快讯</div>
          ) : (
            flash.slice(0, 10).map((f) => (
              <a key={f.id} href={f.url} target="_blank" rel="noreferrer"
                className="block border-t border-panel py-1.5 hover:opacity-80">
                <div className="text-xs leading-snug">{f.title}</div>
                <div className="text-[10px] text-gray tabular mt-0.5">{fmtMs(f.create_time_ms)}</div>
              </a>
            ))
          )
        ) : tab === 'summary' ? (
          summaries.length === 0 ? (
            <div className="text-gray text-xs">暂无盘中综述（盘中每 5 分钟生成，数据变化时记录）</div>
          ) : (
            summaries.map((s, i) => (
              <div key={i} className="border-t border-panel py-2">
                <div className="text-[10px] text-amber tabular mb-0.5">📡 {s.time}</div>
                <div className="text-xs leading-snug text-gray">{s.content}</div>
              </div>
            ))
          )
        ) : (
          topics.length === 0 ? (
            <div className="text-gray text-xs">暂无热点</div>
          ) : (
            topics.map((it) => (
              <a key={it.id} href={it.url} target="_blank" rel="noreferrer"
                className="block border-t border-panel py-2 hover:opacity-80">
                <div className="flex items-center gap-1.5 mb-0.5">
                  {it.pin_label && (
                    <span className="px-1.5 py-0.5 rounded bg-amber/20 text-amber text-[10px] leading-none">{it.pin_label}</span>
                  )}
                  {it.important_flag ? (
                    <span className="px-1.5 py-0.5 rounded bg-red/20 text-red text-[10px] leading-none">重要</span>
                  ) : null}
                </div>
                <div className="text-xs leading-snug">{it.title}</div>
                <div className="text-[10px] text-gray tabular mt-0.5">{fmtTopicTime(it.source_created_at)}</div>
              </a>
            ))
          )
        )}
      </div>
    </div>
  )
}
