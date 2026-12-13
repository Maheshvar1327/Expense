import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  Info,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { api } from '../api/client'
import ExpenseFormModal from '../components/ExpenseFormModal'
import ReceiptPreviewModal from '../components/ReceiptPreviewModal'
import StatusBadge from '../components/StatusBadge'
import { useApp } from '../context/AppContext'

const ALERT_TYPES = [
  { value: 'all', label: 'All Alert Types' },
  { value: 'blurry_receipt', label: 'Blurry / Unreadable Receipts' },
  { value: 'missing_info', label: 'Missing Information' },
  { value: 'potential_duplicate', label: 'Potential Duplicates' },
  { value: 'financial_inconsistency', label: 'Financial Inconsistencies' },
  { value: 'unusual_expense', label: 'Unusual Expenses' },
  { value: 'missing_receipt', label: 'Missing Receipts' },
  { value: 'currency_confirmation', label: 'Currency Confirmation' },
  { value: 'conversion_pending', label: 'Conversion Pending' },
]

export default function ReviewCenter() {
  const { reportingCurrency, notify, refreshGlobalState } = useApp()
  const [alerts, setAlerts] = useState([])
  const [expensesMap, setExpensesMap] = useState({})
  const [statusFilter, setStatusFilter] = useState('open')
  const [typeFilter, setTypeFilter] = useState('all')
  const [loading, setLoading] = useState(true)

  const [editingExpense, setEditingExpense] = useState(null)
  const [previewReceipt, setPreviewReceipt] = useState(null)
  const [saving, setSaving] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [alertList, expList] = await Promise.all([
        api.listAlerts({ status: statusFilter, alert_type: typeFilter }),
        api.listExpenses(),
      ])
      setAlerts(alertList)
      const map = {}
      expList.forEach((e) => {
        map[e.id] = e
      })
      setExpensesMap(map)
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, typeFilter, notify])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleResolveAlert = async (alertId, newStatus, markVerified = false) => {
    try {
      await api.updateAlert(alertId, newStatus, markVerified)
      notify(
        markVerified
          ? 'Alert resolved and transaction verified.'
          : `Alert marked as ${newStatus}.`,
        'success'
      )
      await Promise.all([loadData(), refreshGlobalState()])
    } catch (err) {
      notify(err.message, 'error')
    }
  }

  const handleSaveExpense = async (payload) => {
    if (!editingExpense) return
    setSaving(true)
    try {
      await api.updateExpense(editingExpense.id, payload)
      notify('Expense corrected and re-validated.', 'success')
      setEditingExpense(null)
      await Promise.all([loadData(), refreshGlobalState()])
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Important Policy Banner */}
      <div className="saas-card p-5 bg-violet-50/70 border-violet-200 flex items-start gap-3">
        <Info className="h-5 w-5 text-violet-600 shrink-0 mt-0.5" />
        <div className="text-sm text-slate-700">
          <strong className="text-navy-900">Human-in-the-Loop Validation Policy:</strong>{' '}
          Alerts below are AI-assisted review indicators—never proof of fraud or automatic rejections. Inspect the receipt, edit fields if needed, or resolve/dismiss once verified.
        </div>
      </div>

      {/* Filters */}
      <div className="saas-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {['open', 'resolved', 'dismissed', 'all'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold capitalize transition-colors ${
                statusFilter === st
                  ? 'bg-navy-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="input-field max-w-xs"
        >
          {ALERT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      {/* Alert Cards */}
      {loading ? (
        <div className="saas-card p-10 text-center text-sm text-slate-500">
          Loading validation alerts...
        </div>
      ) : alerts.length === 0 ? (
        <div className="saas-card p-12 text-center">
          <ShieldAlert className="h-10 w-10 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-base font-bold text-navy-900">
            No {statusFilter === 'all' ? '' : statusFilter} alerts found
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Your expense queue looks clean for this filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {alerts.map((al) => {
            const linkedExpense = al.expense_id ? expensesMap[al.expense_id] : null
            return (
              <div key={al.id} className="saas-card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                        al.severity === 'high'
                          ? 'bg-rose-100 text-rose-700'
                          : al.severity === 'medium'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-sky-100 text-sky-700'
                      }`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {al.severity}
                    </span>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {al.alert_type.replace(/_/g, ' ')}
                    </span>
                    {linkedExpense && <StatusBadge status={linkedExpense.validation_status} />}
                  </div>
                  <span className="text-xs font-medium text-slate-400">
                    Alert #{al.id} • {al.status}
                  </span>
                </div>

                <p className="text-sm text-slate-800 leading-relaxed">{al.explanation}</p>

                {linkedExpense && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-navy-900">
                        Expense #{linkedExpense.id}: {linkedExpense.merchant || 'Unknown Merchant'}
                      </span>
                      <span className="text-slate-500 ml-2">
                        • {linkedExpense.transaction_date || 'No date'} •{' '}
                        {linkedExpense.total != null
                          ? `${linkedExpense.original_currency || '?'} ${Number(linkedExpense.total).toFixed(2)}`
                          : 'Amount missing'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {linkedExpense.receipt && (
                        <button
                          onClick={() => setPreviewReceipt(linkedExpense.receipt)}
                          className="btn-secondary text-xs py-1.5 px-3"
                        >
                          <Eye className="h-3.5 w-3.5" /> View Receipt
                        </button>
                      )}
                      <button
                        onClick={() => setEditingExpense(linkedExpense)}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit & Fix
                      </button>
                      {al.status === 'open' && (
                        <>
                          <button
                            onClick={() => handleResolveAlert(al.id, 'resolved', true)}
                            className="btn-violet text-xs py-1.5 px-3"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Resolve & Verify
                          </button>
                          <button
                            onClick={() => handleResolveAlert(al.id, 'dismissed', false)}
                            className="btn-secondary text-xs py-1.5 px-3 text-slate-500"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Dismiss
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <ExpenseFormModal
        open={Boolean(editingExpense)}
        initialExpense={editingExpense}
        defaultCurrency={reportingCurrency}
        saving={saving}
        onSave={handleSaveExpense}
        onClose={() => setEditingExpense(null)}
      />

      <ReceiptPreviewModal
        receipt={previewReceipt}
        onClose={() => setPreviewReceipt(null)}
      />
    </div>
  )
}
