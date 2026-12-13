import React, { useCallback, useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Calendar, Filter } from 'lucide-react'
import { api } from '../api/client'
import { SUPPORTED_CURRENCIES, formatMoney, useApp } from '../context/AppContext'

const CHART_COLORS = ['#7c3aed', '#0284c7', '#10b981', '#f59e0b', '#ec4899', '#6366f1', '#0f172a']

export default function AnalyticsPage() {
  const { reportingCurrency, notify } = useApp()
  const [selectedCurrency, setSelectedCurrency] = useState(reportingCurrency)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setSelectedCurrency(reportingCurrency)
  }, [reportingCurrency])

  const loadAnalytics = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.getAnalytics({
        reporting_currency: selectedCurrency,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      })
      setData(res)
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [selectedCurrency, startDate, endDate, notify])

  useEffect(() => {
    loadAnalytics()
  }, [loadAnalytics])

  const s = data?.summary || {}
  const c = data?.charts || {}

  const summaryCards = [
    { label: 'Total Expenditure', value: formatMoney(s.total_expenditure ?? 0, selectedCurrency), bar: 'from-violet-600 to-indigo-600' },
    { label: 'Number of Receipts', value: s.number_of_receipts ?? 0, bar: 'from-sky-500 to-cyan-500' },
    { label: 'Average Transaction', value: formatMoney(s.average_transaction ?? 0, selectedCurrency), bar: 'from-emerald-500 to-teal-500' },
    { label: 'Awaiting Review', value: s.receipts_awaiting_review ?? 0, bar: 'from-amber-500 to-orange-500' },
    { label: 'Possible Duplicates', value: s.possible_duplicates ?? 0, bar: 'from-purple-600 to-pink-500' },
    { label: 'Missing Receipts', value: s.missing_receipts ?? 0, bar: 'from-rose-500 to-red-500' },
  ]

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="saas-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm font-bold text-navy-900">
          <span className="h-8 w-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center">
            <Filter className="h-4 w-4" />
          </span>
          Real-Time Financial Analytics
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-field py-1.5"
              title="Start Date"
            />
            <span className="text-slate-400 text-xs">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input-field py-1.5"
              title="End Date"
            />
          </div>

          <select
            value={selectedCurrency}
            onChange={(e) => setSelectedCurrency(e.target.value)}
            className="input-field w-28 py-1.5 font-bold"
          >
            {SUPPORTED_CURRENCIES.map((cur) => (
              <option key={cur} value={cur}>
                {cur}
              </option>
            ))}
          </select>

          {(startDate || endDate) && (
            <button
              onClick={() => {
                setStartDate('')
                setEndDate('')
              }}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Clear Dates
            </button>
          )}
        </div>
      </div>

      {/* 6 Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {summaryCards.map((card) => (
          <div key={card.label} className="saas-card-interactive overflow-hidden">
            <div className={`h-1 w-full bg-gradient-to-r ${card.bar}`} />
            <div className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {card.label}
              </p>
              <p className="mt-2 text-xl font-extrabold text-navy-900 num-tabular">
                {loading ? '...' : card.value}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Spending Trend */}
        <div className="saas-card p-6">
          <h3 className="text-base font-bold text-navy-900 mb-1">Monthly Spending Trend</h3>
          <p className="text-xs text-slate-500 mb-4">Calculated monthly totals ({selectedCurrency})</p>
          <div className="h-64">
            {c.monthly_trend?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={c.monthly_trend}>
                  <defs>
                    <linearGradient id="anaMonth" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                    formatter={(val) => formatMoney(val, selectedCurrency)}
                  />
                  <Area type="monotone" dataKey="amount" stroke="#7c3aed" strokeWidth={3} fill="url(#anaMonth)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </div>
        </div>

        {/* Category-wise Expenses */}
        <div className="saas-card p-6">
          <h3 className="text-base font-bold text-navy-900 mb-1">Category-wise Expenses</h3>
          <p className="text-xs text-slate-500 mb-4">Spend breakdown by category ({selectedCurrency})</p>
          <div className="h-64">
            {c.category_breakdown?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={c.category_breakdown}>
                  <defs>
                    <linearGradient id="anaCatGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7c3aed" />
                      <stop offset="100%" stopColor="#0284c7" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                    formatter={(val) => formatMoney(val, selectedCurrency)}
                  />
                  <Bar dataKey="amount" fill="url(#anaCatGrad)" radius={[8, 8, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </div>
        </div>

        {/* Daily Expense Distribution */}
        <div className="saas-card p-6">
          <h3 className="text-base font-bold text-navy-900 mb-1">Daily Expense Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Up to last 30 active days ({selectedCurrency})</p>
          <div className="h-64">
            {c.daily_distribution?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={c.daily_distribution}>
                  <defs>
                    <linearGradient id="anaDailyGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0ea5e9" />
                      <stop offset="100%" stopColor="#10b981" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                    formatter={(val) => formatMoney(val, selectedCurrency)}
                  />
                  <Bar dataKey="amount" fill="url(#anaDailyGrad)" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </div>
        </div>

        {/* Currency & Review Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="saas-card p-6">
            <h3 className="text-sm font-bold text-navy-900 mb-1">Currency Distribution</h3>
            <p className="text-xs text-slate-500 mb-3">Receipts by original currency</p>
            <div className="h-56">
              {c.currency_distribution?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={c.currency_distribution}
                      dataKey="count"
                      nameKey="currency"
                      innerRadius={42}
                      outerRadius={72}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {c.currency_distribution.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart />
              )}
            </div>
          </div>

          <div className="saas-card p-6">
            <h3 className="text-sm font-bold text-navy-900 mb-1">Reviewed vs Pending</h3>
            <p className="text-xs text-slate-500 mb-3">Validation readiness</p>
            <div className="h-56">
              {(c.reviewed_vs_pending || []).some((x) => x.value > 0) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={c.reviewed_vs_pending}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={42}
                      outerRadius={72}
                      paddingAngle={4}
                      isAnimationActive={false}
                    >
                      <Cell fill="#10b981" />
                      <Cell fill="#f59e0b" />
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function EmptyChart() {
  return (
    <div className="h-full flex items-center justify-center text-xs text-slate-400">
      No data available for the selected range.
    </div>
  )
}
