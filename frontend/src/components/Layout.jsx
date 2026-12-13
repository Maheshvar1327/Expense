import React, { useState } from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import {
  BarChart3,
  Bot,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  Menu,
  Receipt,
  ScanLine,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react'
import { SUPPORTED_CURRENCIES, useApp } from '../context/AppContext'

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/scanner', label: 'Receipt Scanner', icon: ScanLine },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/review', label: 'Review Center', icon: ShieldAlert, showBadge: true },
  { to: '/assistant', label: 'AI Assistant', icon: Bot },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/reports', label: 'Report Center', icon: FileSpreadsheet },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export default function Layout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { reportingCurrency, changeReportingCurrency, openAlertsCount, settings } = useApp()
  const location = useLocation()

  const activeNav = NAV_ITEMS.find((item) => location.pathname.startsWith(item.to))

  return (
    <div className="min-h-screen flex text-slate-900">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-navy-950/60 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Vibrant Executive Navy-Indigo Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-gradient-to-b from-navy-950 via-navy-900 to-[#16133a] text-white flex flex-col border-r border-white/10 transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
          <Link to="/" className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-violet-500 via-indigo-500 to-sky-400 flex items-center justify-center shadow-glow">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-white">
                ExpenseMate{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet-300 to-sky-300">
                  AI
                </span>
              </div>
              <div className="text-[11px] font-medium text-sky-200/70 leading-tight">
                Autonomous Expense OS
              </div>
            </div>
          </Link>
          <button
            className="lg:hidden text-slate-400 hover:text-white"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-500 text-white shadow-lg shadow-violet-600/30 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </span>
                {item.showBadge && openAlertsCount > 0 && (
                  <span className="ml-2 rounded-full bg-amber-400 text-navy-950 px-2 py-0.5 text-[11px] font-extrabold shadow-sm">
                    {openAlertsCount}
                  </span>
                )}
              </NavLink>
            )
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="rounded-xl bg-gradient-to-br from-white/10 to-violet-500/10 border border-white/15 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium">Gemini Vision</span>
              <span
                className={`inline-flex items-center gap-1.5 font-bold ${
                  !settings
                    ? 'text-rose-300'
                    : settings.gemini_configured
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full animate-pulse ${
                    !settings
                      ? 'bg-rose-400'
                      : settings.gemini_configured
                      ? 'bg-emerald-400'
                      : 'bg-amber-300'
                  }`}
                />
                {!settings ? 'Backend Offline' : settings.gemini_configured ? 'Live' : 'Key Needed'}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-300/80 leading-relaxed">
              Encrypted local SQLite & private receipt vault active.
            </p>
          </div>
          <Link
            to="/"
            className="flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-sky-300 px-2 py-1 transition-colors"
          >
            <Home className="h-3.5 w-3.5" />
            Back to Landing Page
          </Link>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation */}
        <header className="sticky top-0 z-20 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2.5 truncate">
              <span className="hidden sm:inline-block h-2.5 w-2.5 rounded-full bg-gradient-to-r from-violet-600 to-sky-500" />
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-navy-900 truncate">
                {activeNav?.label || 'ExpenseMate AI'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-violet-200/80 bg-gradient-to-r from-violet-50/80 to-sky-50/80 px-3 py-1.5">
              <span className="text-xs font-semibold text-violet-700">Reporting:</span>
              <select
                value={reportingCurrency}
                onChange={(e) => changeReportingCurrency(e.target.value)}
                aria-label="Reporting currency"
                className="bg-transparent text-xs font-extrabold text-navy-900 focus:outline-none cursor-pointer"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <Link
              to="/review"
              className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:border-violet-300 hover:text-violet-700 transition-colors"
              title="Review Center Alerts"
            >
              <ShieldAlert className="h-4 w-4" />
              {openAlertsCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 h-5 min-w-[20px] px-1 rounded-full bg-gradient-to-r from-rose-500 to-amber-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm">
                  {openAlertsCount}
                </span>
              )}
            </Link>

            <Link to="/scanner" className="btn-violet text-xs sm:text-sm py-2 px-4">
              <ScanLine className="h-4 w-4" />
              <span className="hidden sm:inline">Scan Receipt</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
