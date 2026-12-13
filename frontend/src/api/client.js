const useNetlifyApi = import.meta.env.VITE_NETLIFY_API === 'true' && !import.meta.env.VITE_API_URL
const defaultBase = useNetlifyApi || import.meta.env.DEV ? '/api' : ''
const BASE_URL = (import.meta.env.VITE_API_URL || defaultBase).replace(/\/$/, '')
let sessionPromise

function startSession() {
  sessionPromise ??= fetch(`${BASE_URL}/session`, { method: 'POST' })
    .then((response) => {
      if (!response.ok || response.status !== 204) throw new Error('Could not start the workspace. Reload the page and try again.')
    })
    .catch((error) => {
      sessionPromise = undefined
      throw error
    })
  return sessionPromise
}

async function request(path, options = {}, binary = false) {
  const isFormData = options.body instanceof FormData
  const headers = {
    ...(!isFormData && options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  }

  let res
  try {
    if (useNetlifyApi && path !== '/health') await startSession()
    res = await fetch(`${BASE_URL}${path}`, { ...options, headers })
  } catch {
    throw new Error('Could not reach the ExpenseMate API. Reload the page and try again.')
  }

  const contentType = res.headers.get('content-type') || ''
  const isJson = contentType.includes('application/json')

  if (!res.ok) {
    const errJson = isJson ? await res.json().catch(() => null) : null
    const detail = errJson?.detail || errJson?.message
    const message = typeof detail === 'string' ? detail : `ExpenseMate API request failed (${res.status}).`
    throw new Error(message)
  }

  if (res.status === 204) return null
  if (binary ? !contentType || contentType.includes('text/html') : !isJson) {
    throw new Error('The ExpenseMate API returned an unexpected response. Reload the page or check the backend configuration.')
  }
  return binary ? res : res.json()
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
  maxReceiptSizeMb: useNetlifyApi ? 4 : 10,

  getHealth: () => request('/health'),

  getSettings: () => request('/settings'),
  updateSettings: (data) =>
    request('/settings', { method: 'PUT', body: JSON.stringify(data) }),

  uploadReceipt: async (file) => {
    const fd = new FormData()
    fd.append('files', file)
    const [receipt] = await request('/receipts/upload', { method: 'POST', body: fd })
    return receipt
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
    const res = await request(`/receipts/${receiptId}/file`, {}, true)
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
    const res = await request(`/reports/${format}${buildQuery(params)}`, {}, true)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ExpenseMate_${params.report_type || 'report'}.${format}`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}
