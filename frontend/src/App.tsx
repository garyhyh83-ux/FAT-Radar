import { useEffect, useState } from 'react'
import axios from 'axios'
import { fetchSnapshot } from './services/api'
import { connectRadarSocket } from './services/socket'
import { initAlerts, alertOnEvents } from './services/alert'
import { useRadarStore } from './store/useRadarStore'
import TopStatusBar from './components/TopStatusBar'
import SectorPanel from './components/LeftPanel/SectorPanel'
import SentimentCycle from './components/SentimentCycle'
import MainlineSurge from './components/LeftPanel/MainlineSurge'
import SkyrocketList from './components/LeftPanel/SkyrocketList'
import NegativeSectors from './components/LeftPanel/NegativeSectors'
import NewsFlash from './components/LeftPanel/NewsFlash'
import PoolTabs from './components/CenterPool/PoolTabs'
import LadderTree from './components/RightInspector/LadderTree'
import StockLens from './components/RightInspector/StockLens'
import AlertToast from './components/AlertToast'

export default function App() {
  const setSnapshot = useRadarStore((s) => s.setSnapshot)
  const applyEvents = useRadarStore((s) => s.applyEvents)
  const applyStats = useRadarStore((s) => s.applyStats)
  const setLastAlert = useRadarStore((s) => s.setLastAlert)
  const [ready, setReady] = useState(true)

  // 后端就绪检测：冷启动期间提示，避免刷新时看到 500
  useEffect(() => {
    const check = () => {
      axios.get('/api/health')
        .then(({ data }) => setReady(data.ready !== false))
        .catch(() => setReady(false))
    }
    check()
    const timer = setInterval(check, 5000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    initAlerts()
  }, [])

  useEffect(() => {
    fetchSnapshot().then(setSnapshot).catch(() => {})
    return connectRadarSocket((events) => {
      applyEvents(events)
      // 事件里只有 thscode，从快照里查股票名称用于提示
      const snap = useRadarStore.getState().snapshot
      const nameByCode = new Map<string, string>()
      for (const it of snap?.limit_up_pool ?? []) nameByCode.set(it.thscode, it.name)
      for (const it of snap?.break_pool ?? []) nameByCode.set(it.thscode, it.name)
      for (const it of snap?.limit_down_pool ?? []) nameByCode.set(it.thscode, it.name)
      for (const it of snap?.skyrocket ?? []) nameByCode.set(it.thscode, it.name)
      for (const it of snap?.hot_rank ?? []) nameByCode.set(it.thscode, it.name)
      const texts = alertOnEvents(events, (code) => nameByCode.get(code))
      if (texts.length > 0) setLastAlert({ text: texts[texts.length - 1], ts: Date.now() })
    }, applyStats)
  }, [setSnapshot, applyEvents, applyStats, setLastAlert])

  // 每 3 秒自动重拉快照，让表格数据随盘中轮询自动刷新
  useEffect(() => {
    const timer = setInterval(() => {
      fetchSnapshot().then(setSnapshot).catch(() => {})
    }, 3000)
    return () => clearInterval(timer)
  }, [setSnapshot])

  return (
    <div className="h-screen bg-bg grid grid-cols-12 grid-rows-[auto_1fr] gap-2 p-2 overflow-hidden scanlines">
      {!ready && (
        <div className="fixed top-1 left-1/2 -translate-x-1/2 z-[70] px-4 py-1.5 rounded bg-amber text-black text-sm font-bold shadow-lg">
          后端启动中，正在加载数据…
        </div>
      )}
      <div className="col-span-12"><TopStatusBar /></div>
      <div className="col-span-3 flex flex-col gap-2 min-h-0 overflow-y-auto">
        <div className="flex gap-2 items-stretch">
          <SentimentCycle />
          <div className="flex-1 min-w-0"><SectorPanel /></div>
        </div>
        <div className="grid grid-cols-2 gap-2"><SkyrocketList /><MainlineSurge /></div>
        <NegativeSectors />
      </div>
      <div className="col-span-6 min-h-0"><PoolTabs /></div>
      <div className="col-span-3 flex flex-col gap-2 min-h-0 overflow-y-auto"><LadderTree /><NewsFlash /></div>
      <AlertToast />
      <StockLens />
    </div>
  )
}
