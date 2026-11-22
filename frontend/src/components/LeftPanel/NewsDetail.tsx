import { useEffect, useState } from 'react'
import axios from 'axios'
import type { NewsDetail as NewsDetailType } from '../../types/market'

const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

export default function NewsDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [detail, setDetail] = useState<NewsDetailType | null>(null)
  const [empty, setEmpty] = useState(false)

  useEffect(() => {
    let cancelled = false
    axios.get<NewsDetailType>(`/api/radar/news-detail?seq=${id}`)
      .then(({ data }) => {
        if (cancelled) return
        setDetail(data && (data.title || data.summary || data.monthly_report_interpretation) ? data : null)
        setEmpty(!data || (!data.title && !data.summary && !data.monthly_report_interpretation))
      })
      .catch(() => { if (!cancelled) setEmpty(true) })
    return () => { cancelled = true }
  }, [id])

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/60 animate-fade-in" onClick={onClose} />
      <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[71] w-[min(640px,92vw)] max-h-[82vh] overflow-auto bg-panel rounded-xl border-2 border-amber/50 shadow-[0_0_24px_rgba(255,184,0,0.3)] p-4 animate-pop-in">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
            <span className="text-sm font-bold text-amber">公告详情与解读</span>
          </div>
          <button onClick={onClose} className="text-gray hover:text-red hover:scale-125 transition-transform text-xl leading-none font-bold">×</button>
        </div>

        {empty ? (
          <div className="text-gray text-sm p-4 text-center">该快讯无公告详情或解读</div>
        ) : !detail ? (
          <div className="text-gray text-sm p-4 text-center">加载中…</div>
        ) : (
          <div className="text-sm">
            <div className="text-base font-bold" style={{ color: TEXT }}>{detail.title || '（无标题）'}</div>
            {detail.report_period && <div className="text-xs text-gray mt-1">报告期：{detail.report_period}</div>}

            {detail.summary && (
              <div className="mt-3 border-t border-panel pt-2">
                <div className="text-xs font-bold" style={{ color: AMBER }}>{detail.summary.notice_type || '公告解读'}</div>
                {detail.summary.items?.map((it, i) => (
                  <div key={i} className="mt-2">
                    <div className="text-xs font-medium" style={{ color: TEXT }}>{it.title}</div>
                    {it.content && <div className="text-xs text-gray mt-1 leading-relaxed" dangerouslySetInnerHTML={{ __html: it.content }} />}
                  </div>
                ))}
              </div>
            )}

            {detail.monthly_report_interpretation && detail.monthly_report_interpretation.has_findings && (
              <div className="mt-3 border-t border-panel pt-2">
                <div className="text-xs font-bold" style={{ color: AMBER }}>{detail.monthly_report_interpretation.notice_type || '月度解读'}</div>
                {detail.monthly_report_interpretation.findings?.map((f, i) => (
                  <div key={i} className="mt-2">
                    <div className="text-xs font-medium" style={{ color: TEXT }}>{f.title}</div>
                    {f.blocks?.map((b, j) => (
                      <div key={j} className="mt-1">
                        {b.sub_title && <div className="text-xs text-gray">{b.sub_title}</div>}
                        {b.content_html && <div className="text-xs text-gray leading-relaxed" dangerouslySetInnerHTML={{ __html: b.content_html }} />}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
