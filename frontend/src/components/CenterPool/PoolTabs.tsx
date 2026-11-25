import { Fragment, useState } from 'react'
import LimitUpTable from './LimitUpTable'
import AuctionCompare from './AuctionCompare'
import SectorRotation from './SectorRotation'
import BreakPoolTable from './BreakPoolTable'
import LimitDownTable from './LimitDownTable'
import BacktestPanel from '../BacktestPanel'
import DragonTigerChart from '../LeftPanel/DragonTigerChart'
import AbnormalMonitor from './AbnormalMonitor'
import ConceptRank from './ConceptRank'
import SimTrade from './SimTrade'
import AiAssistant from './AiAssistant'
import { useRadarStore } from '../../store/useRadarStore'

const tabs = [
  { key: 'concept', label: '概念板块', C: ConceptRank },
  { key: 'limitup', label: '涨停', C: LimitUpTable },
  { key: 'auction', label: '竞价', C: AuctionCompare },
  { key: 'rotation', label: '题材轮动', C: SectorRotation },
  { key: 'break', label: '炸板', C: BreakPoolTable },
  { key: 'limitdown', label: '跌停', C: LimitDownTable },
  { key: 'backtest', label: '复盘', C: BacktestPanel },
  { key: 'ai', label: 'AI助手', C: AiAssistant },
  { key: 'sim', label: '模拟盘', C: SimTrade },
  { key: 'lhb', label: '龙虎榜', C: DragonTigerChart },
  { key: 'abnormal', label: '严重异动', C: AbnormalMonitor },
]

export default function PoolTabs() {
  const now = new Date()
  const before930 = now.getHours() < 9 || (now.getHours() === 9 && now.getMinutes() < 30)
  const [active, setActive] = useState(before930 ? 'auction' : 'limitup')
  const selectedSector = useRadarStore((s) => s.selectedSector)
  const setSelectedSector = useRadarStore((s) => s.setSelectedSector)
  const setSelectedThemeCodes = useRadarStore((s) => s.setSelectedThemeCodes)
  const C = tabs.find((t) => t.key === active)!.C
  return (
    <div className="bg-panel rounded p-3 flex flex-col h-full">
      <div className="flex items-center gap-2 mb-2">
        {tabs.map((t, i) => (
          <Fragment key={t.key}>
            {i > 0 ? (
              <span className="w-px h-4 bg-[#4A6488] shrink-0" />
            ) : (
              <span className="w-[3px] h-4 bg-amber rounded-sm shrink-0" />
            )}
            <button onClick={() => setActive(t.key)}
              className={`px-3 py-1 rounded text-sm ${active === t.key ? 'bg-red text-white' : 'bg-panel text-gray'}`}>
              {t.label}
            </button>
          </Fragment>
        ))}
      </div>
      {selectedSector && (
        <div className="flex items-center gap-2 mb-2 px-3 py-1 rounded bg-amber/20 border border-amber text-amber text-sm">
          <span>题材：{selectedSector}</span>
          <button onClick={() => { setSelectedSector(null); setSelectedThemeCodes(null) }} className="ml-auto text-amber hover:text-white">×</button>
        </div>
      )}
      <div className="flex-1 overflow-auto"><C /></div>
    </div>
  )
}
