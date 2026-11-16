import { useEffect } from 'react'
import { fetchSnapshot } from './services/api'
import { connectRadarSocket } from './services/socket'
import { useRadarStore } from './store/useRadarStore'
import TopStatusBar from './components/TopStatusBar'
import SectorPanel from './components/LeftPanel/SectorPanel'
import SkyrocketList from './components/LeftPanel/SkyrocketList'
import PoolTabs from './components/CenterPool/PoolTabs'
import LadderTree from './components/RightInspector/LadderTree'
import StockLens from './components/RightInspector/StockLens'

export default function App() {
  const setSnapshot = useRadarStore((s) => s.setSnapshot)
  const applyEvents = useRadarStore((s) => s.applyEvents)

  useEffect(() => {
    fetchSnapshot().then(setSnapshot).catch(() => {})
    return connectRadarSocket(applyEvents)
  }, [setSnapshot, applyEvents])

  return (
    <div className="min-h-screen bg-bg grid grid-cols-12 gap-2 p-2">
      <div className="col-span-12"><TopStatusBar /></div>
      <div className="col-span-3 flex flex-col gap-2"><SectorPanel /><SkyrocketList /></div>
      <div className="col-span-5"><PoolTabs /></div>
      <div className="col-span-4 flex flex-col gap-2"><LadderTree /><StockLens /></div>
    </div>
  )
}
