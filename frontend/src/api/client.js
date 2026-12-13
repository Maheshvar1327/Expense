const DEFAULT_BASE =
  typeof window !== 'undefined' && window.location.port === '5173' ? '/api' : ''
const BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_BASE).replace(/\/$/, '')

async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`
  const isFormData = options.body instanceof FormData
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  }

  const res = await fetch(url, {
    ...options,
    headers,
  })

  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const errJson = await res.json()
      message = errJson.detail || errJson.message || message
    } catch {
      const txt = await res.text().catch(() => '')
      if (txt) message = txt
    }
    throw new Error(message)
  }

  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return res.json()
  }
  return res
}

function buildQuery(params = {}) {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      qs.append(k, String(v))
    }
  })
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export const api = {
  baseUrl: BASE_URL,

  getHealth: () => request('/health'),

  getSettings: () => request('/settings'),
  updateSettings: (data) =>
    request('/settings', { method: 'PUT', body: JSON.stringify(data) }),

  uploadReceipts: (files) => {
    const fd = new FormData()
    files.forEach((file) => fd.append('files', file))
    return request('/receipts/upload', { method: 'POST', body: fd })
  },
  listReceipts: () => request('/receipts'),
  analyzeReceipt: (receiptId, reportingCurrency) =>
    request(
      `/receipts/${receiptId}/analyze${buildQuery({
        reporting_currency: reportingCurrency,
      })}`,
      { method: 'POST' }
    ),
  deleteReceipt: (receiptId) =>
    request(`/receipts/${receiptId}`, { method: 'DELETE' }),
  fetchReceiptBlob: async (receiptId) => {
    const res = await request(`/receipts/${receiptId}/file`)
    return {
      blob: await res.blob(),
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    }
  },

  listExpenses: (params = {}) => request(`/expenses${buildQuery(params)}`),
  getExpense: (id) => request(`/expenses/${id}`),
  createExpense: (data) =>
    request('/expenses', { method: 'POST', body: JSON.stringify(data) }),
  updateExpense: (id, data) =>
    request(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteExpense: (id) => request(`/expenses/${id}`, { method: 'DELETE' }),

  getAnalytics: (params = {}) => request(`/analytics${buildQuery(params)}`),

  queryAssistant: (question, reportingCurrency) =>
    request('/assistant/query', {
      method: 'POST',
      body: JSON.stringify({
        question,
        reporting_currency: reportingCurrency,
      }),
    }),

  listAlerts: (params = {}) => request(`/review/alerts${buildQuery(params)}`),
  updateAlert: (alertId, status, markExpenseVerified = false) =>
    request(
      `/review/alerts/${alertId}${buildQuery({
        mark_expense_verified: markExpenseVerified,
      })}`,
      { method: 'PUT', body: JSON.stringify({ status }) }
    ),

  previewReport: (params = {}) => request(`/reports/preview${buildQuery(params)}`),
  downloadReport: async (format, params = {}) => {
    const res = await request(`/reports/${format}${buildQuery(params)}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ExpenseMate_${params.report_type || 'report'}.${format}`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },
}
