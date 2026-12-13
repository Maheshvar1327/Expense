import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Copy,
  FileWarning,
  Receipt,
  ScanLine,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../api/client'
import StatusBadge from '../components/StatusBadge'
import { formatMoney, useApp } from '../context/AppContext'

export default function Dashboard() {
  const { reportingCurrency, notify } = useApp()
  const [analytics, setAnalytics] = useState(null)
  const [recentExpenses, setRecentExpenses] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([
      api.getAnalytics({ reporting_currency: reportingCurrency }),
      api.listExpenses({ sort_by: 'created_at', sort_order: 'desc' }),
    ])
      .then(([ana, exps]) => {
        if (!active) return
        setAnalytics(ana)
        setRecentExpenses((exps || []).slice(0, 6))
      })
      .catch((err) => {
        if (active) notify(err.message, 'error')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [reportingCurrency, notify])

  const s = analytics?.summary || {}
  const charts = analytics?.charts || {}

  const kpis = [
    {
      label: 'Total Expenditure',
      value: formatMoney(s.total_expenditure ?? 0, reportingCurrency),
      sub: `${s.converted_count ?? 0} converted expense(s)`,
      icon: Wallet,
      topBar: 'from-violet-600 via-indigo-600 to-sky-500',
      iconStyle: 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-600/25',
    },
    {
      label: 'Total Transactions',
      value: String(s.number_of_receipts ?? 0),
      sub: `Avg: ${formatMoney(s.average_transaction ?? 0, reportingCurrency)}`,
      icon: Receipt,
      topBar: 'from-sky-500 to-cyan-400',
      iconStyle: 'bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-500/25',
    },
    {
      label: 'Awaiting Review',
      value: String(s.receipts_awaiting_review ?? 0),
      sub: `${s.open_alerts_count ?? 0} open alert(s)`,
      icon: AlertTriangle,
      topBar: 'from-amber-500 to-orange-500',
      iconStyle: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/25',
    },
    {
      label: 'Possible Duplicates',
      value: String(s.possible_duplicates ?? 0),
      sub: `${s.missing_receipts ?? 0} missing receipt(s)`,
      icon: Copy,
      topBar: 'from-rose-500 to-pink-500',
      iconStyle: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md shadow-rose-500/25',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Vibrant Executive Banner */}
      <div className="relative overflow-hidden rounded-2xl p-6 sm:p-7 bg-gradient-to-r from-navy-950 via-[#181648] to-indigo-950 text-white shadow-elevated flex flex-col md:flex-row md:items-center md:justify-between gap-5">
        <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-violet-500/25 blur-2xl pointer-events-none" />
        <div className="absolute left-1/3 -bottom-16 h-40 w-40 rounded-full bg-sky-400/20 blur-2xl pointer-events-none" />
        <div className="relative">
          <p className="text-xs font-bold uppercase tracking-widest text-sky-300">
            ExpenseMate AI Command Center
          </p>
          <h2 className="mt-1.5 text-xl sm:text-2xl font-extrabold tracking-tight">
            Every Receipt Has a Story. Let AI Organize It.
          </h2>
          <p className="mt-1.5 text-sm text-slate-300">
            Live financial intelligence computed directly from your SQLite database in{' '}
            <span className="inline-flex items-center rounded-md bg-white/15 px-2 py-0.5 text-xs font-bold text-white">
              {reportingCurrency}
            </span>
          </p>
        </div>
        <div className="relative flex flex-wrap gap-3">
          <Link to="/scanner" className="btn-violet shadow-glow">
            <ScanLine className="h-4 w-4" />
            Upload & Scan Receipts
          </Link>
          <Link
            to="/assistant"
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-sm transition-all"
          >
            <Bot className="h-4 w-4 text-sky-300" />
            Ask AI Assistant
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <div key={kpi.label} className="saas-card-interactive overflow-hidden">
              <div className={`h-1.5 w-full bg-gradient-to-r ${kpi.topBar}`} />
              <div className="p-5 flex items-start justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {kpi.label}
                  </p>
                  <p className="mt-2 text-2xl font-extrabold text-navy-900 num-tabular">
                    {loading ? '...' : kpi.value}
                  </p>
                  <p className="mt-1 text-xs font-medium text-slate-500">{kpi.sub}</p>
                </div>
                <div className={`h-11 w-11 rounded-xl flex items-center justify-center ${kpi.iconStyle}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="saas-card p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-navy-900">Monthly Spending Trend</h3>
              <p className="text-xs text-slate-500">Aggregated in {reportingCurrency}</p>
            </div>
            <span className="h-8 w-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          {charts.monthly_trend?.length ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={charts.monthly_trend}>
                  <defs>
                    <linearGradient id="dashTrend" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                    formatter={(val) => formatMoney(val, reportingCurrency)}
                  />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    stroke="#6d28d9"
                    strokeWidth={3}
                    fill="url(#dashTrend)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-slate-500">
              <FileWarning className="h-8 w-8 text-violet-300 mb-2" />
              No converted expense data yet. Upload a receipt or add an expense to populate charts.
            </div>
          )}
        </div>

        <div className="saas-card p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-navy-900">Top Categories</h3>
              <p className="text-xs text-slate-500">Spend distribution by category</p>
            </div>
            <Link
              to="/analytics"
              className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 hover:text-violet-700"
            >
              Full Analytics <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {charts.category_breakdown?.length ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.category_breakdown.slice(0, 6)}>
                  <defs>
                    <linearGradient id="catBarGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6d28d9" />
                      <stop offset="100%" stopColor="#0284c7" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                    formatter={(val) => formatMoney(val, reportingCurrency)}
                  />
                  <Bar dataKey="amount" fill="url(#catBarGrad)" radius={[8, 8, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-slate-500">
              No category expenses recorded yet.
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="saas-card overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-white to-slate-50">
          <div>
            <h3 className="text-base font-bold text-navy-900">Recent Transactions</h3>
            <p className="text-xs text-slate-500">Latest extracted and manual expense records</p>
          </div>
          <Link
            to="/expenses"
            className="text-xs font-bold text-violet-600 hover:text-violet-700 inline-flex items-center gap-1"
          >
            View All <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentExpenses.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-500">No expenses recorded yet.</p>
            <Link to="/scanner" className="btn-violet mt-4 inline-flex">
              <ScanLine className="h-4 w-4" />
              Scan Your First Receipt
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/90 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 font-semibold">Merchant</th>
                  <th className="px-6 py-3 font-semibold">Date</th>
                  <th className="px-6 py-3 font-semibold">Category</th>
                  <th className="px-6 py-3 font-semibold">Original</th>
                  <th className="px-6 py-3 font-semibold">Converted ({reportingCurrency})</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-violet-50/30 transition-colors">
                    <td className="px-6 py-3.5 font-semibold text-navy-900">
                      {exp.merchant || 'Unknown Merchant'}
                    </td>
                    <td className="px-6 py-3.5 text-slate-600 num-tabular">
                      {exp.transaction_date || 'N/A'}
                    </td>
                    <td className="px-6 py-3.5">
                      <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {exp.category}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-slate-600 num-tabular">
                      {exp.total != null
                        ? `${exp.original_currency || '?'} ${Number(exp.total).toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="px-6 py-3.5 font-bold text-navy-900 num-tabular">
                      {exp.converted_amount != null
                        ? formatMoney(exp.converted_amount, exp.reporting_currency)
                        : 'Pending'}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge status={exp.validation_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
