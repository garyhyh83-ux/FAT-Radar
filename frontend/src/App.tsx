import { useEffect, useState } from 'react'
import axios from 'axios'
import { fetchSnapshot } from './services/api'
import { connectRadarSocket } from './services/socket'
import { initAlerts, alertOnEvents } from './services/alert'
import { useRadarStore } from './store/useRadarStore'
import TopStatusBar from './components/TopStatusBar'
import SectorPanel from './components/LeftPanel/SectorPanel'
import SentimentCycle from './components/SentimentCycle'
import SkyrocketList from './components/LeftPanel/SkyrocketList'
import PotentialThemes from './components/LeftPanel/PotentialThemes'
import NegativeSectors from './components/LeftPanel/NegativeSectors'
import HoldingsPanel from './components/LeftPanel/HoldingsPanel'
import NewsTabs from './components/LeftPanel/NewsTabs'
import PoolTabs from './components/CenterPool/PoolTabs'
import LadderTree from './components/RightInspector/LadderTree'
import StockLens from './components/RightInspector/StockLens'
import AlertToast from './components/AlertToast'

export default function App() {
  const setSnapshot = useRadarStore((s) => s.setSnapshot)
  const applyEvents = useRadarStore((s) => s.applyEvents)
  const applyStats = useRadarStore((s) => s.applyStats)
  const setLastAlert = useRadarStore((s) => s.setLastAlert)
  const setNetworkStatus = useRadarStore((s) => s.setNetworkStatus)
  const snapshot = useRadarStore((s) => s.snapshot)
  const [ready, setReady] = useState(true)
  const [progress, setProgress] = useState(0)
  const [stepIdx, setStepIdx] = useState(0)
  const LOADING_STEPS = ['加载涨停池…', '加载概念目录…', '加载龙虎榜…', '加载市场情绪…', '初始化雷达…']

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

  // 启动画面：模拟进度 + 加载状态轮播
  useEffect(() => {
    const t1 = setInterval(() => setProgress((p) => (p >= 92 ? 92 : p + Math.random() * 2.5 + 0.8)), 180)
    const t2 = setInterval(() => setStepIdx((i) => (i + 1) % LOADING_STEPS.length), 700)
    return () => { clearInterval(t1); clearInterval(t2) }
  }, [])

  useEffect(() => {
    initAlerts()
  }, [])

  useEffect(() => {
    fetchSnapshot().then(setSnapshot).catch(() => setNetworkStatus('offline'))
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
    }, applyStats, setNetworkStatus)
  }, [setSnapshot, applyEvents, applyStats, setLastAlert, setNetworkStatus])

  // 每 3 秒自动重拉快照，让表格数据随盘中轮询自动刷新；顺带判断网络状态
  useEffect(() => {
    const poll = () => {
      const start = Date.now()
      fetchSnapshot()
        .then((d) => { setSnapshot(d); setNetworkStatus(Date.now() - start > 2000 ? 'poor' : 'online') })
        .catch(() => setNetworkStatus('offline'))
    }
    const timer = setInterval(poll, 3000)
    return () => clearInterval(timer)
  }, [setSnapshot, setNetworkStatus])

  return (
    <div className="h-screen bg-bg grid grid-cols-12 grid-rows-[auto_1fr] gap-2 p-2 overflow-hidden scanlines">
      {(!ready || !snapshot) && (
        <div className="fixed inset-0 z-[80] bg-[#0B0E14] flex flex-col items-center justify-center overflow-hidden scanlines">
          {/* 径向光晕背景 */}
          <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 46%, rgba(255,184,0,0.12) 0%, transparent 55%)' }} />

          {/* 旋转雷达 + 目标点 */}
          <div className="relative w-44 h-44 mb-8">
            <div className="absolute inset-0 rounded-full border border-amber/40" />
            <div className="absolute inset-5 rounded-full border border-amber/25" />
            <div className="absolute inset-10 rounded-full border border-amber/15" />
            {/* 雷达目标点 */}
            <div className="absolute left-[24%] top-[32%] w-1.5 h-1.5 rounded-full bg-amber animate-ping" />
            <div className="absolute left-[68%] top-[45%] w-1.5 h-1.5 rounded-full bg-amber/80 animate-ping" style={{ animationDelay: '0.4s' }} />
            <div className="absolute left-[40%] top-[70%] w-1.5 h-1.5 rounded-full bg-amber/70 animate-ping" style={{ animationDelay: '0.8s' }} />
            <div className="absolute left-[62%] top-[22%] w-1.5 h-1.5 rounded-full bg-amber/60 animate-ping" style={{ animationDelay: '1.2s' }} />
            <div className="absolute inset-0 rounded-full overflow-hidden animate-radar-spin"
              style={{ background: 'conic-gradient(from 0deg, rgba(255,184,0,0.55), transparent 70deg, transparent 360deg)' }} />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-amber shadow-[0_0_12px_rgba(255,184,0,0.9)]" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-amber/30 animate-ping" />
          </div>

          {/* 标题 */}
          <div className="text-3xl font-bold tracking-[0.3em] text-amber animate-title-glow">FAT-Radar</div>
          <div className="text-gray text-sm mt-3 tracking-[0.2em]">同花顺短线模式看盘系统</div>

          {/* 进度数字跳动 */}
          <div className="mt-6 text-4xl font-bold tabular text-amber/90">{Math.floor(progress)}<span className="text-base text-gray">%</span></div>

          {/* 流动加载条 */}
          <div className="mt-3 w-56 h-1 bg-[#1A1F2A] rounded-full overflow-hidden relative">
            <div className="absolute top-0 left-0 h-full bg-amber rounded-full" style={{ width: `${Math.max(8, progress)}%`, transition: 'width 0.3s' }} />
          </div>

          {/* 加载状态轮播 */}
          <div className="text-gray text-xs mt-3 tracking-widest tabular">{LOADING_STEPS[stepIdx]}</div>
        </div>
      )}
      <div className="col-span-12"><TopStatusBar /></div>
      <div className="col-span-3 flex flex-col gap-2 min-h-0 overflow-y-auto">
        <div className="flex gap-2 items-stretch">
          <SentimentCycle />
          <div className="flex-1 min-w-0"><SectorPanel /></div>
        </div>
        <div className="grid grid-cols-2 gap-2 items-stretch">
          <SkyrocketList />
          <div className="flex flex-col gap-2 min-h-0">
            <PotentialThemes />
            <HoldingsPanel />
          </div>
        </div>
        <NegativeSectors />
      </div>
      <div className="col-span-6 min-h-0"><PoolTabs /></div>
      <div className="col-span-3 flex flex-col gap-2 min-h-0 overflow-hidden"><LadderTree /><NewsTabs /></div>
      <AlertToast />
      <StockLens />
    </div>
  )
}
