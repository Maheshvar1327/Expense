import React, { useEffect, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { EXPENSE_CATEGORIES, SUPPORTED_CURRENCIES } from '../context/AppContext'

const EMPTY_FORM = {
  merchant: '',
  merchant_address: '',
  transaction_date: '',
  transaction_time: '',
  receipt_number: '',
  subtotal: '',
  tax: '',
  discount: '',
  total: '',
  original_currency: 'INR',
  category: 'Uncategorized',
  payment_method: '',
  notes: '',
  validation_status: 'Needs Review',
  has_missing_receipt: false,
  items: [],
}

function toNumOrNull(v) {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export default function ExpenseFormModal({
  open,
  initialExpense,
  defaultCurrency = 'INR',
  onSave,
  onClose,
  saving = false,
}) {
  const [form, setForm] = useState(EMPTY_FORM)

  useEffect(() => {
    if (!open) return
    if (initialExpense) {
      setForm({
        merchant: initialExpense.merchant || '',
        merchant_address: initialExpense.merchant_address || '',
        transaction_date: initialExpense.transaction_date || '',
        transaction_time: initialExpense.transaction_time || '',
        receipt_number: initialExpense.receipt_number || '',
        subtotal: initialExpense.subtotal ?? '',
        tax: initialExpense.tax ?? '',
        discount: initialExpense.discount ?? '',
        total: initialExpense.total ?? '',
        original_currency: initialExpense.original_currency || '',
        category: initialExpense.category || 'Uncategorized',
        payment_method: initialExpense.payment_method || '',
        notes: initialExpense.notes || '',
        validation_status: initialExpense.validation_status || 'Needs Review',
        has_missing_receipt: initialExpense.validation_status === 'Missing Receipt',
        items: (initialExpense.items || []).map((it) => ({
          description: it.description || '',
          quantity: it.quantity ?? '',
          unit_price: it.unit_price ?? '',
          total: it.total ?? '',
          category: it.category || '',
        })),
      })
    } else {
      setForm({
        ...EMPTY_FORM,
        original_currency: defaultCurrency,
        transaction_date: new Date().toISOString().slice(0, 10),
      })
    }
  }, [open, initialExpense, defaultCurrency])

  if (!open) return null

  const updateField = (key, val) => setForm((prev) => ({ ...prev, [key]: val }))

  const addItem = () => {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, { description: '', quantity: 1, unit_price: '', total: '', category: prev.category }],
    }))
  }

  const updateItem = (idx, key, val) => {
    setForm((prev) => {
      const next = [...prev.items]
      next[idx] = { ...next[idx], [key]: val }
      return { ...prev, items: next }
    })
  }

  const removeItem = (idx) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== idx),
    }))
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    const payload = {
      merchant: form.merchant.trim() || null,
      merchant_address: form.merchant_address.trim() || null,
      transaction_date: form.transaction_date || null,
      transaction_time: form.transaction_time.trim() || null,
      receipt_number: form.receipt_number.trim() || null,
      subtotal: toNumOrNull(form.subtotal),
      tax: toNumOrNull(form.tax),
      discount: toNumOrNull(form.discount),
      total: toNumOrNull(form.total),
      original_currency: form.original_currency || null,
      currency_needs_confirmation: !form.original_currency,
      reporting_currency: defaultCurrency,
      category: form.category,
      payment_method: form.payment_method.trim() || null,
      notes: form.notes.trim() || null,
      has_missing_receipt: Boolean(form.has_missing_receipt),
      validation_status: form.has_missing_receipt
        ? 'Missing Receipt'
        : initialExpense
        ? form.validation_status
        : undefined,
      items: form.items
        .filter((it) => it.description.trim())
        .map((it) => ({
          description: it.description.trim(),
          quantity: toNumOrNull(it.quantity),
          unit_price: toNumOrNull(it.unit_price),
          total: toNumOrNull(it.total),
          category: it.category || form.category,
        })),
    }
    onSave(payload)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-elevated border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-navy-900">
            {initialExpense ? `Edit Expense #${initialExpense.id}` : 'Add Manual Expense'}
          </h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Merchant Name
              </label>
              <input
                type="text"
                value={form.merchant}
                onChange={(e) => updateField('merchant', e.target.value)}
                placeholder="e.g. Blue Tokai Coffee"
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Category
              </label>
              <select
                value={form.category}
                onChange={(e) => updateField('category', e.target.value)}
                className="input-field"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Transaction Date
              </label>
              <input
                type="date"
                value={form.transaction_date}
                onChange={(e) => updateField('transaction_date', e.target.value)}
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Receipt Number
              </label>
              <input
                type="text"
                value={form.receipt_number}
                onChange={(e) => updateField('receipt_number', e.target.value)}
                placeholder="Optional invoice / receipt #"
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Original Currency
              </label>
              <select
                value={form.original_currency}
                onChange={(e) => updateField('original_currency', e.target.value)}
                className="input-field"
              >
                <option value="">Unknown / Needs Confirmation</option>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Payment Method
              </label>
              <input
                type="text"
                value={form.payment_method}
                onChange={(e) => updateField('payment_method', e.target.value)}
                placeholder="Card, UPI, Cash, Bank Transfer"
                className="input-field"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Subtotal</label>
              <input
                type="number"
                step="0.01"
                value={form.subtotal}
                onChange={(e) => updateField('subtotal', e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tax</label>
              <input
                type="number"
                step="0.01"
                value={form.tax}
                onChange={(e) => updateField('tax', e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Discount</label>
              <input
                type="number"
                step="0.01"
                value={form.discount}
                onChange={(e) => updateField('discount', e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Final Total
              </label>
              <input
                type="number"
                step="0.01"
                value={form.total}
                onChange={(e) => updateField('total', e.target.value)}
                className="input-field font-semibold"
              />
            </div>
          </div>

          {!initialExpense && (
            <label className="flex items-center gap-2.5 text-sm text-slate-700 bg-sky-50 border border-sky-200 rounded-xl px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.has_missing_receipt}
                onChange={(e) => updateField('has_missing_receipt', e.target.checked)}
                className="rounded border-slate-300 text-violet-600 focus:ring-violet-500"
              />
              <span>Flag this manual entry as <strong>Missing Receipt</strong> (no supporting document)</span>
            </label>
          )}

          {/* Line Items */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                Line Items ({form.items.length})
              </label>
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 hover:text-violet-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Item
              </button>
            </div>
            {form.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Description"
                  value={it.description}
                  onChange={(e) => updateItem(idx, 'description', e.target.value)}
                  className="input-field col-span-5"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Qty"
                  value={it.quantity}
                  onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                  className="input-field col-span-2"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Unit"
                  value={it.unit_price}
                  onChange={(e) => updateItem(idx, 'unit_price', e.target.value)}
                  className="input-field col-span-2"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Total"
                  value={it.total}
                  onChange={(e) => updateItem(idx, 'total', e.target.value)}
                  className="input-field col-span-2"
                />
                <button
                  type="button"
                  onClick={() => removeItem(idx)}
                  className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              placeholder="Context for event, client, or team reimbursement..."
              className="input-field"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : initialExpense ? 'Save Changes' : 'Create Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
