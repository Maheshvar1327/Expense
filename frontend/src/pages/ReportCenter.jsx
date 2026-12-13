import React, { useCallback, useEffect, useState } from 'react'
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { api } from '../api/client'
import StatusBadge from '../components/StatusBadge'
import {
  EXPENSE_CATEGORIES,
  SUPPORTED_CURRENCIES,
  formatMoney,
  useApp,
} from '../context/AppContext'

const REPORT_TYPES = [
  { value: 'daily', label: 'Daily Report' },
  { value: 'weekly', label: 'Weekly Report' },
  { value: 'monthly', label: 'Monthly Report' },
  { value: 'custom', label: 'Custom Date Range' },
  { value: 'category', label: 'Category-wise Report' },
  { value: 'currency', label: 'Currency-wise Report' },
]

export default function ReportCenter() {
  const { reportingCurrency, notify } = useApp()
  const [reportType, setReportType] = useState('monthly')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [category, setCategory] = useState('all')
  const [currency, setCurrency] = useState('all')
  const [targetCurrency, setTargetCurrency] = useState(reportingCurrency)

  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState('')

  useEffect(() => {
    setTargetCurrency(reportingCurrency)
  }, [reportingCurrency])

  const buildParams = useCallback(() => {
    const p = {
      report_type: reportType,
      reporting_currency: targetCurrency,
    }
    if (startDate) p.start_date = startDate
    if (endDate) p.end_date = endDate
    if (category !== 'all') p.category = category
    if (currency !== 'all') p.currency = currency
    return p
  }, [reportType, targetCurrency, startDate, endDate, category, currency])

  const loadPreview = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.previewReport(buildParams())
      setPreview(res)
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [buildParams, notify])

  useEffect(() => {
    loadPreview()
  }, [loadPreview])

  const handleDownload = async (format) => {
    setDownloading(format)
    try {
      await api.downloadReport(format, buildParams())
      notify(`${format.toUpperCase()} report downloaded.`, 'success')
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setDownloading('')
    }
  }

  const summary = preview?.summary || {}
  const rows = preview?.rows || []

  return (
    <div className="space-y-6">
      {/* Configuration Card */}
      <div className="saas-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-navy-900">Automated Report Center</h2>
            <p className="text-sm text-slate-500">
              Export audit-ready PDF & CSV expense reports directly from stored database transactions.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => handleDownload('csv')}
              disabled={Boolean(downloading)}
              className="btn-secondary"
            >
              {downloading === 'csv' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              )}
              Download CSV
            </button>
            <button
              onClick={() => handleDownload('pdf')}
              disabled={Boolean(downloading)}
              className="btn-violet"
            >
              {downloading === 'pdf' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Download PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Report Type
            </label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="input-field"
            >
              {REPORT_TYPES.map((rt) => (
                <option key={rt.value} value={rt.value}>
                  {rt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Reporting Currency
            </label>
            <select
              value={targetCurrency}
              onChange={(e) => setTargetCurrency(e.target.value)}
              className="input-field"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              End Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Category Filter
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-field"
            >
              <option value="all">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Original Currency
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="input-field"
            >
              <option value="all">All Currencies</option>
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Report Summary Preview */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="saas-card p-4">
          <p className="text-xs text-slate-500 font-semibold">Total Expenditure</p>
          <p className="mt-1.5 text-xl font-extrabold text-navy-900">
            {formatMoney(summary.total_expenditure ?? 0, targetCurrency)}
          </p>
        </div>
        <div className="saas-card p-4">
          <p className="text-xs text-slate-500 font-semibold">Transactions</p>
          <p className="mt-1.5 text-xl font-extrabold text-navy-900">
            {summary.transaction_count ?? 0}
          </p>
        </div>
        <div className="saas-card p-4">
          <p className="text-xs text-slate-500 font-semibold">Total Tax (Est.)</p>
          <p className="mt-1.5 text-xl font-extrabold text-navy-900">
            {formatMoney(summary.total_tax_converted ?? 0, targetCurrency)}
          </p>
        </div>
        <div className="saas-card p-4">
          <p className="text-xs text-slate-500 font-semibold">Missing Receipts</p>
          <p className="mt-1.5 text-xl font-extrabold text-sky-600">
            {summary.missing_receipt_count ?? 0}
          </p>
        </div>
        <div className="saas-card p-4">
          <p className="text-xs text-slate-500 font-semibold">Open Warnings</p>
          <p className="mt-1.5 text-xl font-extrabold text-amber-600">
            {summary.open_warnings_count ?? 0}
          </p>
        </div>
      </div>

      {/* Preview Table */}
      <div className="saas-card overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-violet-600" />
            <h3 className="text-sm font-bold text-navy-900">
              Report Preview ({summary.start_date || 'All'} to {summary.end_date || 'All'})
            </h3>
          </div>
          <span className="text-xs text-slate-500">{rows.length} row(s)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Merchant</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Original</th>
                <th className="px-4 py-3 font-semibold">Tax</th>
                <th className="px-4 py-3 font-semibold">Converted ({targetCurrency})</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Warnings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                    Generating report preview...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                    No records match this report filter. Try switching to Custom Date Range without dates to view all records.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{r.date}</td>
                    <td className="px-4 py-3 font-semibold text-navy-900">{r.merchant}</td>
                    <td className="px-4 py-3 text-slate-600">{r.category}</td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      {r.original_currency} {r.original_amount}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{r.tax}</td>
                    <td className="px-4 py-3 font-semibold text-navy-900 whitespace-nowrap">
                      {r.converted_amount === 'Pending'
                        ? 'Pending'
                        : `${r.reporting_currency} ${r.converted_amount}`}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.validation_status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 max-w-xs truncate">
                      {r.warnings}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
