import React, { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Globe2,
  Loader2,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import { api } from '../api/client'
import ReceiptPreviewModal from '../components/ReceiptPreviewModal'
import StatusBadge from '../components/StatusBadge'
import {
  EXPENSE_CATEGORIES,
  SUPPORTED_CURRENCIES,
  formatMoney,
  useApp,
} from '../context/AppContext'

function toNumOrNull(v) {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export default function ReceiptScanner() {
  const { reportingCurrency, notify, refreshGlobalState } = useApp()
  const [selectedFiles, setSelectedFiles] = useState([])
  const [processing, setProcessing] = useState(false)
  const [results, setResults] = useState([]) // [{ receipt, expense, alerts, ai_provider, error }]
  const [activeIndex, setActiveIndex] = useState(0)
  const [savingId, setSavingId] = useState(null)
  const [retryingId, setRetryingId] = useState(null)
  const [previewReceipt, setPreviewReceipt] = useState(null)

  const handleFilePick = (e) => {
    const picked = Array.from(e.target.files || [])
    if (picked.length) {
      setSelectedFiles((prev) => [...prev, ...picked])
    }
  }

  const handleDrop = (e) => {
    e.preventDefault()
    const dropped = Array.from(e.dataTransfer.files || [])
    if (dropped.length) {
      setSelectedFiles((prev) => [...prev, ...dropped])
    }
  }

  const removeQueuedFile = (idx) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleUploadAndAnalyze = async () => {
    if (!selectedFiles.length) return
    setProcessing(true)
    try {
      const analyzed = []
      const failedUploads = []
      for (const file of selectedFiles) {
        let rec
        try {
          if (!file.size || file.size > api.maxReceiptSizeMb * 1024 * 1024) {
            throw new Error(`Receipts must be nonempty and no more than ${api.maxReceiptSizeMb} MB.`)
          }
          rec = await api.uploadReceipt(file)
          const res = await api.analyzeReceipt(rec.id, reportingCurrency)
          analyzed.push({
            receipt: res.receipt,
            expense: res.extracted_expense,
            alerts: res.alerts || [],
            ai_provider: res.ai_provider,
            needs_currency_confirmation: res.needs_currency_confirmation,
            message: res.message,
            error: null,
          })
        } catch (err) {
          if (!rec) {
            failedUploads.push(file)
            notify(`${file.name}: ${err.message}`, 'error')
            continue
          }
          analyzed.push({
            receipt: rec,
            expense: null,
            alerts: [],
            ai_provider: 'error',
            error: err.message,
          })
        }
      }

      if (analyzed.length) {
        setResults(analyzed)
        setActiveIndex(0)
      }
      setSelectedFiles(failedUploads)
      await refreshGlobalState()
      if (analyzed.some((item) => !item.error)) {
        notify('Receipt analysis completed. Review and save the extracted records.', 'success')
      }
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setProcessing(false)
    }
  }

  const activeItem = results[activeIndex] || null
  const activeExpense = activeItem?.expense || null

  const updateActiveExpenseField = (field, value) => {
    setResults((prev) =>
      prev.map((item, idx) => {
        if (idx !== activeIndex || !item.expense) return item
        return {
          ...item,
          expense: {
            ...item.expense,
            [field]: value,
          },
        }
      })
    )
  }

  const updateActiveLineItem = (itemIdx, field, value) => {
    setResults((prev) =>
      prev.map((entry, idx) => {
        if (idx !== activeIndex || !entry.expense) return entry
        const nextItems = [...(entry.expense.items || [])]
        nextItems[itemIdx] = { ...nextItems[itemIdx], [field]: value }
        return { ...entry, expense: { ...entry.expense, items: nextItems } }
      })
    )
  }

  const addLineItem = () => {
    setResults((prev) =>
      prev.map((entry, idx) => {
        if (idx !== activeIndex || !entry.expense) return entry
        return {
          ...entry,
          expense: {
            ...entry.expense,
            items: [
              ...(entry.expense.items || []),
              { description: '', quantity: 1, unit_price: '', total: '', category: entry.expense.category },
            ],
          },
        }
      })
    )
  }

  const removeLineItem = (itemIdx) => {
    setResults((prev) =>
      prev.map((entry, idx) => {
        if (idx !== activeIndex || !entry.expense) return entry
        return {
          ...entry,
          expense: {
            ...entry.expense,
            items: (entry.expense.items || []).filter((_, i) => i !== itemIdx),
          },
        }
      })
    )
  }

  const handleRetryAnalyze = async (receiptId) => {
    setRetryingId(receiptId)
    try {
      const res = await api.analyzeReceipt(receiptId, reportingCurrency)
      setResults((prev) =>
        prev.map((entry) =>
          entry.receipt.id === receiptId
            ? {
                receipt: res.receipt,
                expense: res.extracted_expense,
                alerts: res.alerts || [],
                ai_provider: res.ai_provider,
                needs_currency_confirmation: res.needs_currency_confirmation,
                message: res.message,
                error: null,
              }
            : entry
        )
      )
      await refreshGlobalState()
      notify('Receipt analyzed successfully.', 'success')
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setRetryingId(null)
    }
  }

  const handleSaveReviewedExpense = async (markVerified = false) => {
    if (!activeExpense) return
    setSavingId(activeExpense.id)
    try {
      const payload = {
        merchant: activeExpense.merchant || null,
        merchant_address: activeExpense.merchant_address || null,
        transaction_date: activeExpense.transaction_date || null,
        transaction_time: activeExpense.transaction_time || null,
        receipt_number: activeExpense.receipt_number || null,
        subtotal: toNumOrNull(activeExpense.subtotal),
        tax: toNumOrNull(activeExpense.tax),
        discount: toNumOrNull(activeExpense.discount),
        total: toNumOrNull(activeExpense.total),
        original_currency: activeExpense.original_currency || null,
        currency_needs_confirmation: !activeExpense.original_currency,
        reporting_currency: reportingCurrency,
        category: activeExpense.category || 'Uncategorized',
        payment_method: activeExpense.payment_method || null,
        notes: activeExpense.notes || null,
        validation_status: markVerified ? 'Verified' : undefined,
        recheck_validation: true,
        items: (activeExpense.items || [])
          .filter((it) => (it.description || '').trim())
          .map((it) => ({
            description: it.description.trim(),
            quantity: toNumOrNull(it.quantity),
            unit_price: toNumOrNull(it.unit_price),
            total: toNumOrNull(it.total),
            category: it.category || activeExpense.category,
          })),
      }
      const updated = await api.updateExpense(activeExpense.id, payload)
      setResults((prev) =>
        prev.map((entry, idx) =>
          idx === activeIndex
            ? {
                ...entry,
                expense: updated,
                alerts: updated.alerts || [],
                needs_currency_confirmation: updated.currency_needs_confirmation,
              }
            : entry
        )
      )
      await refreshGlobalState()
      notify('Expense changes saved and re-validated.', 'success')
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Upload Dropzone */}
      <div className="saas-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-navy-900">
              Smart Receipt Intelligence Scanner
            </h2>
            <p className="text-sm text-slate-500">
              Upload one or multiple receipts (JPG, JPEG, PNG, PDF). AI extracts structured JSON in the original language and checks for duplicates or errors.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 border border-violet-200 px-3 py-1 text-xs font-semibold text-violet-700">
            <Sparkles className="h-3.5 w-3.5" />
            Reporting in {reportingCurrency}
          </span>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="rounded-2xl border-2 border-dashed border-slate-300 hover:border-violet-400 bg-slate-50/70 p-8 text-center transition-colors"
        >
          <UploadCloud className="h-10 w-10 text-violet-600 mx-auto" />
          <p className="mt-3 text-sm font-semibold text-navy-900">
            Drag & drop receipts here, or browse files
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Supports JPG, JPEG, PNG, and PDF up to {api.maxReceiptSizeMb} MB each
          </p>
          <label className="btn-primary mt-4 cursor-pointer">
            <Plus className="h-4 w-4" />
            Select Receipt Files
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              onChange={handleFilePick}
              className="hidden"
            />
          </label>
        </div>

        {selectedFiles.length > 0 && (
          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Queued Files ({selectedFiles.length})
              </span>
              <button
                onClick={handleUploadAndAnalyze}
                disabled={processing}
                className="btn-violet"
              >
                {processing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing with Gemini Vision...
                  </>
                ) : (
                  <>
                    <ScanLine className="h-4 w-4" />
                    Upload & Analyze All ({selectedFiles.length})
                  </>
                )}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {selectedFiles.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 text-violet-600 shrink-0" />
                    <span className="truncate font-medium text-slate-700">{f.name}</span>
                  </div>
                  <button
                    onClick={() => removeQueuedFile(idx)}
                    className="text-slate-400 hover:text-rose-600 ml-2"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Extraction & Editable Review Workspace */}
      {results.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Batch List */}
          <div className="lg:col-span-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
              Analyzed Receipts ({results.length})
            </h3>
            {results.map((item, idx) => (
              <button
                key={item.receipt.id}
                onClick={() => setActiveIndex(idx)}
                className={`w-full text-left saas-card p-4 transition-all ${
                  idx === activeIndex
                    ? 'ring-2 ring-violet-600 border-violet-300'
                    : 'hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-navy-900 truncate">
                      {item.expense?.merchant || item.receipt.filename}
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {item.receipt.filename}
                    </p>
                  </div>
                  {item.expense ? (
                    <StatusBadge status={item.expense.validation_status} />
                  ) : (
                    <span className="rounded-full bg-rose-50 text-rose-700 px-2.5 py-0.5 text-xs font-semibold">
                      Error
                    </span>
                  )}
                </div>
                {item.expense && (
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                    <span>{item.expense.transaction_date || 'No date'}</span>
                    <span className="font-bold text-navy-900">
                      {item.expense.total != null
                        ? `${item.expense.original_currency || '?'} ${Number(item.expense.total).toFixed(2)}`
                        : 'Amount missing'}
                    </span>
                  </div>
                )}
              </button>
            ))}
          </div>

          {/* Right Editable Review Form */}
          <div className="lg:col-span-8">
            {activeItem?.error && !activeExpense ? (
              <div className="saas-card p-6 border-rose-200 bg-rose-50/50">
                <h3 className="text-base font-bold text-rose-800">
                  Extraction Error for {activeItem.receipt.filename}
                </h3>
                <p className="mt-2 text-sm text-rose-700">{activeItem.error}</p>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    onClick={() => handleRetryAnalyze(activeItem.receipt.id)}
                    disabled={retryingId === activeItem.receipt.id}
                    className="btn-violet"
                  >
                    {retryingId === activeItem.receipt.id ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Retrying...
                      </>
                    ) : (
                      <>
                        <ScanLine className="h-4 w-4" /> Retry AI Extraction
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => setPreviewReceipt(activeItem.receipt)}
                    className="btn-secondary"
                  >
                    <Eye className="h-4 w-4" /> View Uploaded File
                  </button>
                </div>
              </div>
            ) : activeExpense ? (
              <div className="saas-card p-6 space-y-6">
                {/* Header & Document Info */}
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="text-lg font-bold text-navy-900">
                        Review & Edit Extracted Data
                      </h3>
                      <StatusBadge status={activeExpense.validation_status} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Globe2 className="h-3.5 w-3.5 text-violet-600" />
                        Language: <strong>{activeItem.receipt.detected_language || 'Unknown'}</strong>
                      </span>
                      <span>
                        Readability: <strong>{activeItem.receipt.readability_status || 'N/A'}</strong>
                      </span>
                      <span>
                        Confidence:{' '}
                        <strong>
                          {activeItem.receipt.extraction_confidence != null
                            ? `${Math.round(activeItem.receipt.extraction_confidence * 100)}%`
                            : 'N/A'}
                        </strong>
                      </span>
                      <span>
                        Engine: <strong>{activeItem.ai_provider}</strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewReceipt(activeItem.receipt)}
                    className="btn-secondary text-xs py-2"
                  >
                    <Eye className="h-4 w-4" />
                    View Original Receipt
                  </button>
                </div>

                {/* Validation Alerts Banner */}
                {activeItem.alerts?.length > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                      <AlertTriangle className="h-4 w-4" />
                      AI Validation Indicators ({activeItem.alerts.length}) — Review Required
                    </div>
                    <ul className="space-y-1.5 text-xs text-amber-900">
                      {activeItem.alerts.map((al) => (
                        <li key={al.id} className="flex items-start gap-2">
                          <span className="font-bold uppercase text-[10px] mt-0.5 px-1.5 py-0.5 rounded bg-amber-200/70">
                            {al.alert_type.replace(/_/g, ' ')}
                          </span>
                          <span>{al.explanation}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Currency Confirmation Prompt if needed */}
                {(activeExpense.currency_needs_confirmation || !activeExpense.original_currency) && (
                  <div className="rounded-xl bg-sky-50 border border-sky-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="text-xs text-sky-900">
                      <strong>Currency Confirmation Needed:</strong> The currency symbol could not be confirmed with high confidence. Please select the exact original currency below.
                    </div>
                  </div>
                )}

                {/* Transaction & Financial Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Merchant Name
                    </label>
                    <input
                      type="text"
                      value={activeExpense.merchant || ''}
                      onChange={(e) => updateActiveExpenseField('merchant', e.target.value)}
                      placeholder="Unavailable (null)"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Expense Category
                    </label>
                    <select
                      value={activeExpense.category || 'Uncategorized'}
                      onChange={(e) => updateActiveExpenseField('category', e.target.value)}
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
                      value={activeExpense.transaction_date || ''}
                      onChange={(e) => updateActiveExpenseField('transaction_date', e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Transaction Time
                    </label>
                    <input
                      type="text"
                      value={activeExpense.transaction_time || ''}
                      onChange={(e) => updateActiveExpenseField('transaction_time', e.target.value)}
                      placeholder="HH:MM (if available)"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Receipt Number
                    </label>
                    <input
                      type="text"
                      value={activeExpense.receipt_number || ''}
                      onChange={(e) => updateActiveExpenseField('receipt_number', e.target.value)}
                      placeholder="Unavailable"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Payment Method
                    </label>
                    <input
                      type="text"
                      value={activeExpense.payment_method || ''}
                      onChange={(e) => updateActiveExpenseField('payment_method', e.target.value)}
                      placeholder="Card, Cash, UPI..."
                      className="input-field"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Merchant Address
                    </label>
                    <input
                      type="text"
                      value={activeExpense.merchant_address || ''}
                      onChange={(e) => updateActiveExpenseField('merchant_address', e.target.value)}
                      placeholder="Unavailable"
                      className="input-field"
                    />
                  </div>
                </div>

                {/* Amounts & Conversion */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Original Currency
                    </label>
                    <select
                      value={activeExpense.original_currency || ''}
                      onChange={(e) => updateActiveExpenseField('original_currency', e.target.value)}
                      className="input-field"
                    >
                      <option value="">Select...</option>
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Subtotal</label>
                    <input
                      type="number"
                      step="0.01"
                      value={activeExpense.subtotal ?? ''}
                      onChange={(e) => updateActiveExpenseField('subtotal', e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Tax</label>
                    <input
                      type="number"
                      step="0.01"
                      value={activeExpense.tax ?? ''}
                      onChange={(e) => updateActiveExpenseField('tax', e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Discount</label>
                    <input
                      type="number"
                      step="0.01"
                      value={activeExpense.discount ?? ''}
                      onChange={(e) => updateActiveExpenseField('discount', e.target.value)}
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
                      value={activeExpense.total ?? ''}
                      onChange={(e) => updateActiveExpenseField('total', e.target.value)}
                      className="input-field font-bold"
                    />
                  </div>
                </div>

                {/* Live Conversion Box */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="text-slate-500">Converted Total ({reportingCurrency}): </span>
                    <strong className="text-sm text-navy-900">
                      {activeExpense.converted_amount != null
                        ? formatMoney(activeExpense.converted_amount, activeExpense.reporting_currency)
                        : 'Pending Conversion'}
                    </strong>
                  </div>
                  <div className="text-slate-500">
                    {activeExpense.exchange_rate != null
                      ? `Historical Rate: 1 ${activeExpense.original_currency} = ${activeExpense.exchange_rate} ${activeExpense.reporting_currency}`
                      : `Conversion Status: ${activeExpense.conversion_status}`}
                  </div>
                </div>

                {/* Line Items */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Extracted Line Items ({(activeExpense.items || []).length})
                    </span>
                    <button
                      type="button"
                      onClick={addLineItem}
                      className="text-xs font-semibold text-violet-600 hover:text-violet-700 inline-flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Item
                    </button>
                  </div>
                  {(activeExpense.items || []).map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Item description"
                        value={it.description || ''}
                        onChange={(e) => updateActiveLineItem(idx, 'description', e.target.value)}
                        className="input-field col-span-5"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Qty"
                        value={it.quantity ?? ''}
                        onChange={(e) => updateActiveLineItem(idx, 'quantity', e.target.value)}
                        className="input-field col-span-2"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Unit"
                        value={it.unit_price ?? ''}
                        onChange={(e) => updateActiveLineItem(idx, 'unit_price', e.target.value)}
                        className="input-field col-span-2"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Total"
                        value={it.total ?? ''}
                        onChange={(e) => updateActiveLineItem(idx, 'total', e.target.value)}
                        className="input-field col-span-2"
                      />
                      <button
                        type="button"
                        onClick={() => removeLineItem(idx)}
                        className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Save Actions */}
                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={savingId === activeExpense.id}
                    onClick={() => handleSaveReviewedExpense(false)}
                    className="btn-primary"
                  >
                    {savingId === activeExpense.id ? 'Saving...' : 'Save & Re-Validate'}
                  </button>
                  <button
                    type="button"
                    disabled={savingId === activeExpense.id}
                    onClick={() => handleSaveReviewedExpense(true)}
                    className="btn-violet"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm & Mark Verified
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <ReceiptPreviewModal
        receipt={previewReceipt}
        onClose={() => setPreviewReceipt(null)}
      />
    </div>
  )
}
