import React, { useEffect, useState } from 'react'
import { CheckCircle2, Info, Save, Shield, Sparkles } from 'lucide-react'
import { api } from '../api/client'
import { SUPPORTED_CURRENCIES, useApp } from '../context/AppContext'

export default function SettingsPage() {
  const { settings, refreshGlobalState, notify } = useApp()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [reportingCurrency, setReportingCurrency] = useState('INR')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (settings) {
      setName(settings.name || '')
      setEmail(settings.email || '')
      setReportingCurrency(settings.reporting_currency || 'INR')
    }
  }, [settings])

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api.updateSettings({
        name,
        email,
        reporting_currency: reportingCurrency,
      })
      await refreshGlobalState()
      notify('Workspace settings saved.', 'success')
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="saas-card p-6">
        <h2 className="text-lg font-bold text-navy-900">Workspace Preferences</h2>
        <p className="text-sm text-slate-500 mt-1">
          Configure your profile and default reporting currency used for historical conversions.
        </p>

        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Workspace / User Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Notification / Report Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="input-field"
              />
            </div>
          </div>

          <div className="max-w-xs">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Default Reporting Currency
            </label>
            <select
              value={reportingCurrency}
              onChange={(e) => setReportingCurrency(e.target.value)}
              className="input-field"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2">
            <button type="submit" disabled={saving} className="btn-primary">
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      </div>

      {/* Backend AI & Reliability Status */}
      <div className="saas-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-violet-600" />
          <h3 className="text-base font-bold text-navy-900">
            AI & Backend Engine Diagnostics
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500">Gemini Vision API</div>
            <div className="mt-1 font-bold flex items-center gap-1.5">
              <CheckCircle2
                className={`h-4 w-4 ${
                  settings?.gemini_configured ? 'text-emerald-600' : 'text-amber-500'
                }`}
              />
              {settings?.gemini_configured ? 'Configured' : 'Key Missing in backend/.env'}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Model: {settings?.gemini_model || 'gemini-3.1-flash-lite'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500">Tesseract OCR Fallback</div>
            <div className="mt-1 font-bold">
              {settings?.tesseract_available ? 'Installed & Ready' : 'Not Installed (Optional)'}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Used only if Gemini Vision fails
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500">Supported Currencies</div>
            <div className="mt-1 font-bold text-navy-900">
              {(settings?.supported_currencies || SUPPORTED_CURRENCIES).join(', ')}
            </div>
            <div className="mt-1 text-xs text-slate-400">Live rate API + history</div>
          </div>
        </div>
      </div>

      {/* Security & MVP Isolation Documentation */}
      <div className="saas-card p-6 space-y-3 border-sky-200 bg-sky-50/40">
        <div className="flex items-center gap-2 text-navy-900 font-bold text-sm">
          <Shield className="h-4 w-4 text-sky-600" />
          Security & Hackathon MVP Isolation Notes
        </div>
        <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
          {(settings?.mvp_limitations || []).map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <Info className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
