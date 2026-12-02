import { useEffect, useState } from 'react'
import axios from 'axios'

interface AppSettings {
  ths_api_key: string
  ths_base_url: string
  llm_api_key: string
  llm_base_url: string
  llm_model: string
  features: Record<string, boolean>
}

type FeatureLabels = Record<string, string>

function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${on ? 'bg-amber' : 'bg-[#2A2F3A]'}`}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`}
      />
    </button>
  )
}

function Field({ label, value, onChange, placeholder, type = 'text' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string
}) {
  return (
    <label className="block">
      <span className="text-xs text-gray">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full bg-[#0B0E14] border border-[#2A2F3A] rounded px-2 py-1.5 text-xs text-[#E5E7EB] outline-none focus:border-amber tabular"
      />
    </label>
  )
}

export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [featureLabels, setFeatureLabels] = useState<FeatureLabels>({})
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    axios.get('/api/radar/settings')
      .then(({ data }) => {
        setSettings(data.settings)
        setFeatureLabels(data.features ?? {})
      })
      .catch(() => setMsg('加载设置失败'))
  }, [])

  if (!settings) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60" onClick={onClose}>
        <div className="bg-[#11151F] border border-[#4A6488] rounded-lg p-6 text-sm text-gray" onClick={(e) => e.stopPropagation()}>
          {msg ?? '加载中…'}
        </div>
      </div>
    )
  }

  const setField = (k: keyof AppSettings, v: string) => setSettings((s) => (s ? { ...s, [k]: v } : s))
  const setFeature = (k: string, v: boolean) => setSettings((s) => (s ? { ...s, features: { ...s.features, [k]: v } } : s))
  const setAll = (v: boolean) => setSettings((s) => {
    if (!s) return s
    const f: Record<string, boolean> = {}
    for (const k of Object.keys(s.features)) f[k] = v
    return { ...s, features: f }
  })

  const save = async () => {
    setSaving(true)
    setMsg(null)
    try {
      const { data } = await axios.post('/api/radar/settings', settings)
      setSettings(data.settings)
      setMsg('已保存 ✓')
    } catch {
      setMsg('保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="bg-[#11151F] border border-[#4A6488] rounded-lg w-[600px] max-h-[86vh] overflow-y-auto p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
            <span className="text-sm font-bold text-[#E5E7EB]">系统设置</span>
          </div>
          <button onClick={onClose} className="text-gray hover:text-white text-lg leading-none">✕</button>
        </div>

        {/* API 配置 */}
        <div className="mb-5">
          <div className="text-xs font-bold text-amber mb-2">API 配置</div>
          <div className="space-y-3">
            <Field label="同花顺 API Key" value={settings.ths_api_key} onChange={(v) => setField('ths_api_key', v)} placeholder="输入新的 Key 覆盖" />
            <Field label="同花顺 Base URL" value={settings.ths_base_url} onChange={(v) => setField('ths_base_url', v)} />
            <div className="border-t border-panel my-3" />
            <Field label="LLM API Key（DeepSeek）" value={settings.llm_api_key} onChange={(v) => setField('llm_api_key', v)} placeholder="输入新的 Key 覆盖" />
            <Field label="LLM Base URL" value={settings.llm_base_url} onChange={(v) => setField('llm_base_url', v)} />
            <Field label="LLM 模型" value={settings.llm_model} onChange={(v) => setField('llm_model', v)} />
          </div>
          <div className="text-[10px] text-gray/70 mt-2">Key 已脱敏显示（sk-****），不修改则保持原值；Base URL / 模型修改后立即生效。</div>
        </div>

        {/* LLM 功能开关 */}
        <div className="mb-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-amber">LLM 功能开关</span>
            <div className="flex gap-2">
              <button onClick={() => setAll(true)} className="text-[10px] px-2 py-0.5 rounded border border-[#2A2F3A] text-gray hover:text-amber">全部开启</button>
              <button onClick={() => setAll(false)} className="text-[10px] px-2 py-0.5 rounded border border-[#2A2F3A] text-gray hover:text-amber">全部关闭</button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {Object.entries(featureLabels).map(([k, label]) => (
              <div key={k} className="flex items-center justify-between bg-panel/40 rounded px-3 py-2">
                <span className="text-xs text-[#E5E7EB]">{label}</span>
                <Switch on={!!settings.features[k]} onChange={(v) => setFeature(k, v)} />
              </div>
            ))}
          </div>
          <div className="text-[10px] text-gray/70 mt-2">
            关闭后：定时类跳过 LLM 调用；按需类前端不调 AI；主线题材关闭后回退关键词聚类。
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          {msg && <span className={`text-xs ${msg.includes('失败') || msg.includes('加载') ? 'text-red' : 'text-green'}`}>{msg}</span>}
          <button onClick={onClose} className="px-3 py-1.5 rounded border border-[#2A2F3A] text-xs text-gray hover:text-white">取消</button>
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-1.5 rounded bg-amber text-black text-xs font-bold hover:bg-amber/90 disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
