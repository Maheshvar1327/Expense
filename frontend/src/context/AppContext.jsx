import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from '../api/client'

const AppContext = createContext(null)

export const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Transportation',
  'Lodging & Travel',
  'Office Supplies',
  'Software & Subscriptions',
  'Utilities & Telecom',
  'Events & Marketing',
  'Equipment & Hardware',
  'Healthcare',
  'Professional Services',
  'Shopping & Retail',
  'Uncategorized',
]

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED']

export const CURRENCY_SYMBOLS = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  SGD: 'S$',
  AED: 'AED ',
}

export function formatMoney(amount, currency = 'INR') {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return '—'
  }
  const sym = CURRENCY_SYMBOLS[currency] || `${currency} `
  return `${sym}${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function AppProvider({ children }) {
  const [settings, setSettings] = useState(null)
  const [reportingCurrency, setReportingCurrency] = useState('INR')
  const [openAlertsCount, setOpenAlertsCount] = useState(0)
  const [toasts, setToasts] = useState([])

  const notify = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4500)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const refreshGlobalState = useCallback(async () => {
    try {
      const [s, alerts] = await Promise.all([
        api.getSettings(),
        api.listAlerts({ status: 'open' }),
      ])
      setSettings(s)
      setReportingCurrency(s.reporting_currency || 'INR')
      setOpenAlertsCount(Array.isArray(alerts) ? alerts.length : 0)
    } catch {
      // Backend may still be starting up; keep graceful defaults
    }
  }, [])

  useEffect(() => {
    refreshGlobalState()
  }, [refreshGlobalState])

  const changeReportingCurrency = useCallback(
    async (newCurrency) => {
      setReportingCurrency(newCurrency)
      try {
        const updated = await api.updateSettings({ reporting_currency: newCurrency })
        setSettings(updated)
        notify(`Default reporting currency set to ${newCurrency}`, 'success')
      } catch (err) {
        notify(err.message, 'error')
      }
    },
    [notify]
  )

  return (
    <AppContext.Provider
      value={{
        settings,
        reportingCurrency,
        setReportingCurrency,
        changeReportingCurrency,
        openAlertsCount,
        refreshGlobalState,
        notify,
      }}
    >
      {children}
      {/* Toast Notification Stack */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`cursor-pointer rounded-xl px-4 py-3 text-sm font-medium shadow-elevated border backdrop-blur-sm transition-all ${
              t.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : t.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-navy-900 border-navy-700 text-white'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  )
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
