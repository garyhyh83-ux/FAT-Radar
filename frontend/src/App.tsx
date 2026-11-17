import { useEffect } from 'react'
import { fetchSnapshot } from './services/api'
import { connectRadarSocket } from './services/socket'
import { initAlerts, alertOnEvents } from './services/alert'
import { demoAnimate } from './services/demo'
import { useRadarStore } from './store/useRadarStore'
import TopStatusBar from './components/TopStatusBar'
import MarketIndexPanel from './components/MarketIndexPanel'
import RetreatBanner from './components/RetreatBanner'
import SectorPanel from './components/LeftPanel/SectorPanel'
import SentimentCycle from './components/SentimentCycle'
import MainlineSurge from './components/LeftPanel/MainlineSurge'
import SkyrocketList from './components/LeftPanel/SkyrocketList'
import DragonTigerChart from './components/LeftPanel/DragonTigerChart'
import NewsFlash from './components/LeftPanel/NewsFlash'
import PoolTabs from './components/CenterPool/PoolTabs'
import LadderTree from './components/RightInspector/LadderTree'
import StockLens from './components/RightInspector/StockLens'

export default function App() {
  const setSnapshot = useRadarStore((s) => s.setSnapshot)
  const applyEvents = useRadarStore((s) => s.applyEvents)
  const applyStats = useRadarStore((s) => s.applyStats)

  useEffect(() => {
    initAlerts()
  }, [])

  useEffect(() => {
    fetchSnapshot().then(setSnapshot).catch(() => {})
    return connectRadarSocket((events) => {
      applyEvents(events)
      alertOnEvents(events)
    }, applyStats)
  }, [setSnapshot, applyEvents, applyStats])

  // 每 3 秒自动重拉快照，让表格数据随盘中轮询自动刷新
  useEffect(() => {
    const timer = setInterval(() => {
      fetchSnapshot().then(setSnapshot).catch(() => {})
    }, 3000)
    return () => clearInterval(timer)
  }, [setSnapshot])

  return (
    <div className="min-h-screen bg-bg grid grid-cols-12 gap-2 p-2 scanlines">
      <div className="col-span-12"><TopStatusBar /></div>
      <div className="col-span-12"><MarketIndexPanel /></div>
      <RetreatBanner />
      <div className="col-span-3 flex flex-col gap-2">
        <div className="flex gap-2 items-stretch">
          <SentimentCycle />
          <div className="flex-1 min-w-0"><SectorPanel /></div>
        </div>
        <div className="grid grid-cols-2 gap-2"><MainlineSurge /><SkyrocketList /></div>
        <DragonTigerChart />
      </div>
      <div className="col-span-5"><PoolTabs /></div>
      <div className="col-span-4 flex flex-col gap-2"><LadderTree /><NewsFlash /></div>
      <button onClick={demoAnimate}
        className="fixed bottom-4 right-4 z-50 bg-panel border border-amber text-amber px-3 py-1.5 rounded text-sm hover:bg-amber/10">
        ▶ 演示动画
      </button>
      <StockLens />
    </div>
  )
}
