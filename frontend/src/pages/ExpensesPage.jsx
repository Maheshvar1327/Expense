import React, { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpDown,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import ConfirmDialog from '../components/ConfirmDialog'
import ExpenseFormModal from '../components/ExpenseFormModal'
import ReceiptPreviewModal from '../components/ReceiptPreviewModal'
import StatusBadge from '../components/StatusBadge'
import {
  EXPENSE_CATEGORIES,
  SUPPORTED_CURRENCIES,
  formatMoney,
  useApp,
} from '../context/AppContext'

const VALIDATION_STATUSES = [
  'Verified',
  'Needs Review',
  'Potential Duplicate',
  'Unreadable',
  'Missing Receipt',
]

export default function ExpensesPage() {
  const { reportingCurrency, notify, refreshGlobalState } = useApp()
  const [expenses, setExpenses] = useState([])
  const [loading, setLoading] = useState(true)

  const [filters, setFilters] = useState({
    search: '',
    start_date: '',
    end_date: '',
    category: 'all',
    currency: 'all',
    validation_status: 'all',
    min_amount: '',
    max_amount: '',
    sort_by: 'transaction_date',
    sort_order: 'desc',
  })

  const [formModalOpen, setFormModalOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState(null)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [previewReceipt, setPreviewReceipt] = useState(null)

  const loadExpenses = useCallback(async () => {
    setLoading(true)
    try {
      const params = { ...filters }
      Object.keys(params).forEach((k) => {
        if (params[k] === 'all' || params[k] === '') delete params[k]
      })
      const data = await api.listExpenses(params)
      setExpenses(data)
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [filters, notify])

  useEffect(() => {
    const t = setTimeout(loadExpenses, 180)
    return () => clearTimeout(t)
  }, [loadExpenses])

  const resetFilters = () => {
    setFilters({
      search: '',
      start_date: '',
      end_date: '',
      category: 'all',
      currency: 'all',
      validation_status: 'all',
      min_amount: '',
      max_amount: '',
      sort_by: 'transaction_date',
      sort_order: 'desc',
    })
  }

  const handleSaveExpense = async (payload) => {
    setSaving(true)
    try {
      if (editingExpense) {
        await api.updateExpense(editingExpense.id, payload)
        notify('Expense updated and re-validated.', 'success')
      } else {
        await api.createExpense(payload)
        notify('Manual expense created.', 'success')
      }
      setFormModalOpen(false)
      setEditingExpense(null)
      await Promise.all([loadExpenses(), refreshGlobalState()])
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    try {
      await api.deleteExpense(deleteTarget.id)
      notify(`Deleted expense #${deleteTarget.id}`, 'success')
      setDeleteTarget(null)
      await Promise.all([loadExpenses(), refreshGlobalState()])
    } catch (err) {
      notify(err.message, 'error')
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Expense Ledger</h2>
          <p className="text-sm text-slate-500">
            Search, filter, audit, edit, or add manual expense transactions.
          </p>
        </div>
        <button
          onClick={() => {
            setEditingExpense(null)
            setFormModalOpen(true)
          }}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" />
          Add Manual Expense
        </button>
      </div>

      {/* Filters Card */}
      <div className="saas-card p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search merchant, receipt #, notes..."
              value={filters.search}
              onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
              className="input-field pl-9"
            />
          </div>

          <select
            value={filters.category}
            onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))}
            className="input-field"
          >
            <option value="all">All Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={filters.currency}
            onChange={(e) => setFilters((p) => ({ ...p, currency: e.target.value }))}
            className="input-field"
          >
            <option value="all">All Original Currencies</option>
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={filters.validation_status}
            onChange={(e) => setFilters((p) => ({ ...p, validation_status: e.target.value }))}
            className="input-field"
          >
            <option value="all">All Validation Statuses</option>
            {VALIDATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-center">
          <input
            type="date"
            value={filters.start_date}
            onChange={(e) => setFilters((p) => ({ ...p, start_date: e.target.value }))}
            className="input-field"
            title="Start Date"
          />
          <input
            type="date"
            value={filters.end_date}
            onChange={(e) => setFilters((p) => ({ ...p, end_date: e.target.value }))}
            className="input-field"
            title="End Date"
          />
          <input
            type="number"
            placeholder="Min Amount"
            value={filters.min_amount}
            onChange={(e) => setFilters((p) => ({ ...p, min_amount: e.target.value }))}
            className="input-field"
          />
          <input
            type="number"
            placeholder="Max Amount"
            value={filters.max_amount}
            onChange={(e) => setFilters((p) => ({ ...p, max_amount: e.target.value }))}
            className="input-field"
          />
          <div className="flex items-center gap-1.5">
            <select
              value={filters.sort_by}
              onChange={(e) => setFilters((p) => ({ ...p, sort_by: e.target.value }))}
              className="input-field"
            >
              <option value="transaction_date">Sort: Date</option>
              <option value="converted_amount">Sort: Converted</option>
              <option value="total">Sort: Original</option>
              <option value="merchant">Sort: Merchant</option>
            </select>
            <button
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  sort_order: p.sort_order === 'desc' ? 'asc' : 'desc',
                }))
              }
              className="btn-secondary px-2.5 py-2"
              title={`Order: ${filters.sort_order.toUpperCase()}`}
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>
          <button onClick={resetFilters} className="btn-secondary text-xs">
            <X className="h-3.5 w-3.5" /> Reset
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="saas-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5 font-semibold">ID</th>
                <th className="px-5 py-3.5 font-semibold">Merchant</th>
                <th className="px-5 py-3.5 font-semibold">Date</th>
                <th className="px-5 py-3.5 font-semibold">Category</th>
                <th className="px-5 py-3.5 font-semibold">Original</th>
                <th className="px-5 py-3.5 font-semibold">Converted</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                    Loading transactions...
                  </td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                    No transactions match your current filters.
                  </td>
                </tr>
              ) : (
                expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 text-xs font-mono text-slate-500">
                      #{exp.id}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-navy-900">
                        {exp.merchant || 'Unknown Merchant'}
                      </div>
                      {exp.receipt_number && (
                        <div className="text-xs text-slate-400">#{exp.receipt_number}</div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {exp.transaction_date || 'N/A'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{exp.category}</td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {exp.total != null
                        ? `${exp.original_currency || '?'} ${Number(exp.total).toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-navy-900">
                      {exp.converted_amount != null ? (
                        <div>
                          <div>{formatMoney(exp.converted_amount, exp.reporting_currency)}</div>
                          {exp.exchange_rate != null && exp.original_currency !== exp.reporting_currency && (
                            <div className="text-[11px] font-normal text-slate-400">
                              Rate: {exp.exchange_rate}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-amber-600">Pending</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={exp.validation_status} />
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        {exp.receipt && (
                          <button
                            onClick={() => setPreviewReceipt(exp.receipt)}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-violet-50 hover:text-violet-600"
                            title="View Original Receipt"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setEditingExpense(exp)
                            setFormModalOpen(true)
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                          title="Edit Transaction"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(exp)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete Transaction"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ExpenseFormModal
        open={formModalOpen}
        initialExpense={editingExpense}
        defaultCurrency={reportingCurrency}
        saving={saving}
        onSave={handleSaveExpense}
        onClose={() => {
          setFormModalOpen(false)
          setEditingExpense(null)
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Expense Transaction"
        message={`Are you sure you want to permanently delete expense #${deleteTarget?.id} (${
          deleteTarget?.merchant || 'Unknown Merchant'
        })? This action cannot be undone.`}
        confirmLabel="Delete Expense"
        danger
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />

      <ReceiptPreviewModal
        receipt={previewReceipt}
        onClose={() => setPreviewReceipt(null)}
      />
    </div>
  )
}
