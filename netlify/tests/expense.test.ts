import assert from 'node:assert/strict'
import { test } from 'node:test'
import handler from '../functions/expense-api.mts'
import { convert, createReport, expenseWarnings, makeCsv, makePdf, receiptType, summarize, type Expense } from '../lib/domain.js'

const expense: Expense = {
  id: 1, workspace_id: 'test-workspace', receipt_id: 2, merchant: 'Example Cafe', merchant_address: null,
  transaction_date: '2026-12-12', transaction_time: null, receipt_number: null, subtotal: 12, tax: 0.25,
  discount: null, total: 12.25, original_currency: 'USD', currency_needs_confirmation: false,
  reporting_currency: 'USD', converted_amount: 12.25, exchange_rate: 1, conversion_date: '2026-12-12T12:00:00Z',
  conversion_status: 'converted', category: 'Food & Dining', payment_method: null, notes: null,
  validation_status: 'Verified', has_missing_receipt: false, items: [],
  created_at: '2026-12-12T12:00:00Z', updated_at: '2026-12-12T12:00:00Z',
}

test('health and workspace sessions do not initialize the database', async () => {
  const health = await handler(new Request('https://expense.example/api/health'))
  assert.equal(health.status, 200)
  assert.equal((await health.json()).status, 'ok')
  const session = await handler(new Request('https://expense.example/api/session', { method: 'POST' }))
  assert.equal(session.status, 204)
  assert.match(session.headers.get('set-cookie') ?? '', /^expensemate_workspace=[0-9a-f]{64}; Path=\/api; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/)
  assert.equal(session.headers.get('cache-control'), 'private, no-store')
})

test('workspace data requires a session and rejects cross-origin writes', async () => {
  const unauthorized = await handler(new Request('https://expense.example/api/expenses'))
  assert.equal(unauthorized.status, 401)
  const forbidden = await handler(new Request('https://expense.example/api/expenses', {
    method: 'POST', headers: { Origin: 'https://another.example' },
  }))
  assert.equal(forbidden.status, 403)
})

test('receipt formats are checked by file signatures', () => {
  assert.equal(receiptType(Buffer.from('%PDF-1.7')), 'application/pdf')
  assert.equal(receiptType(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])), 'image/png')
  assert.equal(receiptType(Uint8Array.from([255, 216, 255, 224])), 'image/jpeg')
  assert.throws(() => receiptType(Buffer.from('<html>')), /valid JPG, PNG or PDF/)
})

test('unconfirmed currency stays pending while valid converted amounts are rounded', async () => {
  const rate = async () => 1.3
  assert.equal((await convert(12.25, 'USD', 'CAD', false, rate)).converted_amount, 15.93)
  assert.equal((await convert(12.25, 'USD', 'CAD', true, rate)).converted_amount, null)
})

test('receipt and financial inconsistencies produce review warnings', () => {
  const checks = expenseWarnings({ ...expense, subtotal: 50 }, { readability_status: 'clear' }, expense)
  assert.equal(checks.validation_status, 'Potential Duplicate')
  assert.deepEqual(checks.warnings.map((warning) => warning.alert_type), ['potential_duplicate', 'financial_inconsistency'])
})

test('analytics and report exports share totals and keep pending amounts separate', async () => {
  const rows = [expense, { ...expense, id: 2, merchant: '=UNSAFE()', currency_needs_confirmation: true }]
  const stats = await summarize(rows, [], 'USD')
  assert.equal(stats.summary.total_expenditure, 12.25)
  assert.equal(stats.summary.pending_conversion_count, 1)
  assert.deepEqual(stats.charts.daily_distribution, [{ date: '2026-12-12', amount: 12.25 }])
  const report = createReport(stats, [], 'USD', null, null)
  assert.equal(report.rows[1].converted_amount, 'Pending')
  assert.match(makeCsv(report), /"'=UNSAFE\(\)"/)
  assert.match(Buffer.from(await makePdf(report)).subarray(0, 8).toString(), /^%PDF-/)
})
