import { useState } from 'react'
import { useRadarStore } from '../../store/useRadarStore'
import NewsDetail from './NewsDetail'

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

export default function NewsTabs() {
  const [tab, setTab] = useState<'news' | 'hot'>('news')
  const [detailId, setDetailId] = useState<string | null>(null)
  const flash = useRadarStore((s) => s.snapshot?.news_flash) ?? []
  const topics = useRadarStore((s) => s.snapshot?.hot_topics) ?? []

  return (
    <div className="bg-panel rounded p-3">
      <div className="flex items-center gap-2 mb-2">
        <span className="w-[3px] h-[14px] bg-amber rounded-sm shrink-0" />
        <div className="flex rounded border border-[#2A2F3A] overflow-hidden text-xs">
          <button onClick={() => setTab('news')}
            className={`px-3 py-1 transition-colors ${tab === 'news' ? 'bg-panel text-red font-bold' : 'text-gray hover:text-white'}`}>财经快讯</button>
          <button onClick={() => setTab('hot')}
            className={`px-3 py-1 transition-colors ${tab === 'hot' ? 'bg-panel text-amber font-bold' : 'text-gray hover:text-white'}`}>一眼热点</button>
        </div>
      </div>

      <div className="overflow-y-auto max-h-[320px]">
        {tab === 'news' ? (
          flash.length === 0 ? (
            <div className="text-gray text-xs">暂无快讯</div>
          ) : (
            flash.slice(0, 10).map((f) => (
              <div key={f.id} onClick={() => setDetailId(f.id)}
                className="block border-t border-panel py-1.5 cursor-pointer hover:opacity-80">
                <div className="text-xs leading-snug">{f.title}</div>
                <div className="text-[10px] text-gray tabular mt-0.5">{fmtMs(f.create_time_ms)}</div>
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

      {detailId && <NewsDetail id={detailId} onClose={() => setDetailId(null)} />}
    </div>
  )
}
