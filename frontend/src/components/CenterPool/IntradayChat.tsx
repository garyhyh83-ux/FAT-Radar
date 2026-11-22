import { useState } from 'react'
import axios from 'axios'

interface ChatMsg {
  role: 'user' | 'ai'
  text: string
}

export default function IntradayChat() {
  const [msgs, setMsgs] = useState<ChatMsg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)

  const send = async () => {
    const text = input.trim()
    if (!text || sending) return
    setMsgs((m) => [...m, { role: 'user', text }])
    setInput('')
    setSending(true)
    try {
      const { data } = await axios.post('/api/radar/intraday-chat', { message: text })
      setMsgs((m) => [...m, { role: 'ai', text: data?.reply ?? '(无回复)' }])
    } catch {
      setMsgs((m) => [...m, { role: 'ai', text: '(请求失败)' }])
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="rounded-lg border border-[#4A6488] bg-panel p-3 flex flex-col" style={{ height: 'calc(100vh - 220px)', minHeight: 320 }}>
      <div className="flex items-center gap-2 mb-2">
        <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
        <span className="text-sm font-bold text-amber">盘中实时参谋（模式二）</span>
      </div>
      <div className="flex-1 overflow-auto space-y-2">
        {msgs.length === 0 && (
          <div className="text-gray text-xs leading-relaxed">
            盘中发来盘口现象、分时走势、封单变化或问财选股结果，我按极简电报风格回复：
            一票否决筛查 → 封单定性 → 可执行动作建议。
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`text-xs ${m.role === 'user' ? 'text-right' : 'text-left'}`}>
            <span className={`inline-block rounded px-2 py-1.5 max-w-[85%] whitespace-pre-wrap text-left ${m.role === 'user' ? 'bg-amber/20 text-amber' : 'bg-panel text-[#E5E7EB]'}`}>
              {m.text}
            </span>
          </div>
        ))}
        {sending && <div className="text-gray text-xs">思考中…</div>}
      </div>
      <div className="flex gap-2 mt-2">
        <input value={input} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') send() }}
          className="flex-1 bg-[#0D1117] border border-[#4A6488] rounded px-2 py-1.5 text-xs text-[#E5E7EB] outline-none"
          placeholder="如：600xxx 冲板后炸板，换手8%，能打二封吗？" />
        <button onClick={send} disabled={sending}
          className="px-3 py-1.5 rounded bg-amber text-black text-xs font-bold hover:opacity-90 disabled:opacity-40">发送</button>
      </div>
    </div>
  )
}
