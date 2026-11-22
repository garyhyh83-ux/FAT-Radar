import { useState } from 'react'
import ReviewReport from './ReviewReport'

export default function AiAssistant() {
  const [type, setType] = useState<'premarket' | 'afterhours'>('premarket')

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-[3px] h-4 bg-amber rounded-sm shrink-0" />
        <button onClick={() => setType('premarket')}
          className={`px-3 py-1 rounded text-sm ${type === 'premarket' ? 'bg-red text-white' : 'bg-panel text-gray'}`}>
          盘前简报
        </button>
        <button onClick={() => setType('afterhours')}
          className={`px-3 py-1 rounded text-sm ${type === 'afterhours' ? 'bg-red text-white' : 'bg-panel text-gray'}`}>
          盘后复盘
        </button>
      </div>
      <ReviewReport type={type} />
    </div>
  )
}
