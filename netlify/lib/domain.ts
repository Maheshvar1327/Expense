import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { z } from 'zod'
import { alerts, expenses } from '../../db/schema.js'

export const currencies = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED']
export const categories = [
  'Food & Dining', 'Transportation', 'Lodging & Travel', 'Office Supplies', 'Software & Subscriptions',
  'Utilities & Telecom', 'Events & Marketing', 'Equipment & Hardware', 'Healthcare', 'Professional Services',
  'Shopping & Retail', 'Uncategorized',
]
export const validationStatuses = ['Verified', 'Needs Review', 'Potential Duplicate', 'Unreadable', 'Missing Receipt'] as const
export const maxReceiptBytes = 4 * 1024 * 1024

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const text = z.string().trim().max(255).nullish()
const money = z.number().min(-1e12).max(1e12).nullish()
const currencyCode = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/)
export const dateField = z.iso.date()
export const expenseInput = z.object({
  merchant: text, merchant_address: text, transaction_date: dateField.nullish(), transaction_time: text,
  receipt_number: text, subtotal: money, tax: money, discount: money, total: money,
  original_currency: currencyCode.nullish(), reporting_currency: currencyCode.optional(),
  currency_needs_confirmation: z.boolean().optional(), category: z.string().trim().min(1).max(100).optional(),
  payment_method: text, notes: z.string().trim().max(5000).nullish(), validation_status: z.enum(validationStatuses).nullish(),
  has_missing_receipt: z.boolean().optional(), receipt_id: z.number().int().positive().nullish(),
  items: z.array(z.object({ description: z.string().trim().min(1).max(255), quantity: money,
    unit_price: money, total: money, category: text })).max(200).optional(),
  recheck_validation: z.boolean().optional(),
})
export type ExpenseInput = z.infer<typeof expenseInput>
export type Expense = typeof expenses.$inferSelect
export type Alert = typeof alerts.$inferSelect

export function targetCurrency(value: string | null | undefined, fallback: string) {
  return value ? currencyCode.parse(value) : fallback
}

export function round(amount: number) { return Math.round((amount + Number.EPSILON) * 100) / 100 }

export function receiptType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (Buffer.from(bytes.subarray(0, 5)).toString('ascii') === '%PDF-') return 'application/pdf'
  throw new ApiError(415, 'Choose a valid JPG, PNG or PDF receipt.')
}

export function exchangeRates() {
  const requests = new Map<string, Promise<Record<string, number>>>()
  return async (original: string, target: string) => {
    if (original === target) return 1
    if (!requests.has(original)) {
      requests.set(original, fetch(`https://open.er-api.com/v6/latest/${original}`, { signal: AbortSignal.timeout(4000) })
        .then(async (response) => response.ok ? (await response.json()).rates ?? {} : {})
        .catch(() => ({})))
    }
    const rate = (await requests.get(original))?.[target]
    return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null
  }
}

type GetRate = ReturnType<typeof exchangeRates>

export async function convert(total: number | null | undefined, currency: string | null | undefined, target: string, uncertain: boolean, rateFor: GetRate) {
  const rate = total != null && currency && !uncertain ? await rateFor(currency, target) : null
  return {
    converted_amount: rate == null || total == null ? null : round(total * rate),
    exchange_rate: rate,
    conversion_date: rate == null ? null : new Date().toISOString(),
    conversion_status: rate == null ? 'pending' : 'converted',
  }
}

export async function effectiveRate(expense: Expense, target: string, rateFor: GetRate) {
  if (expense.currency_needs_confirmation || !expense.original_currency) return null
  if (expense.reporting_currency === target && expense.exchange_rate != null) return expense.exchange_rate
  return rateFor(expense.original_currency, target)
}

export function expenseWarnings(expense: Expense, receipt: { readability_status: string | null } | null, duplicate: Expense | undefined,
  history: { amount: number | null; category: string }[] = []) {
  const warnings: Pick<typeof alerts.$inferInsert, 'alert_type' | 'severity' | 'explanation' | 'related_expense_id'>[] = []
  if (receipt?.readability_status && receipt.readability_status !== 'clear') {
    warnings.push({ alert_type: 'blurry_receipt', severity: 'high', explanation: 'Check the extracted fields or upload a clearer receipt.' })
  }
  if (!receipt || expense.has_missing_receipt) warnings.push({ alert_type: 'missing_receipt', severity: 'medium', explanation: 'No receipt is attached to this expense.' })
  const missing = [!expense.merchant && 'merchant', !expense.transaction_date && 'date', expense.total == null && 'amount'].filter(Boolean)
  if (missing.length) warnings.push({ alert_type: 'missing_info', severity: 'medium', explanation: `Check the missing ${missing.join(', ')}.` })
  if (!expense.original_currency || expense.currency_needs_confirmation) {
    warnings.push({ alert_type: 'currency_confirmation', severity: 'medium', explanation: 'Confirm the original currency before conversion.' })
  } else if (expense.total != null && expense.converted_amount == null) {
    warnings.push({ alert_type: 'conversion_pending', severity: 'low', explanation: 'An exchange rate was unavailable. The original amount is preserved.' })
  }
  if (duplicate) warnings.push({ alert_type: 'potential_duplicate', severity: 'high', related_expense_id: duplicate.id, explanation: 'Another expense has the same receipt file or matching transaction details. Verify before reporting.' })
  if (expense.total != null && expense.subtotal != null && (expense.tax != null || expense.discount != null) &&
    Math.abs(expense.subtotal + (expense.tax ?? 0) - (expense.discount ?? 0) - expense.total) > 0.05) {
    warnings.push({ alert_type: 'financial_inconsistency', severity: 'medium', explanation: 'Subtotal plus tax minus discount does not match the total.' })
  }
  const originalItems = expense.items.map((item) => item.total)
  if (expense.subtotal != null && originalItems.length > 0 && originalItems.every((item) => item != null) &&
    Math.abs(originalItems.reduce((sum, item) => sum + item, 0) - expense.subtotal) > 0.05) {
    warnings.push({ alert_type: 'financial_inconsistency', severity: 'medium', explanation: 'The sum of the line items does not match the subtotal.' })
  }
  const historical = history.filter((item) => item.amount != null)
  const similar = historical.filter((item) => item.category === expense.category)
  const baseline = similar.length >= 3 ? similar : historical
  if (baseline.length >= 3 && expense.converted_amount != null) {
    const average = baseline.reduce((sum, item) => sum + (item.amount ?? 0), 0) / baseline.length
    if (average > 0 && expense.converted_amount > Math.max(average * 3, average + 500)) {
      warnings.push({ alert_type: 'unusual_expense', severity: 'medium', explanation: 'This amount is unusually high compared with recent expenses. Review it before reporting.' })
    }
  }
  const validation_status = receipt?.readability_status === 'unreadable' ? 'Unreadable' : duplicate ? 'Potential Duplicate' :
    !receipt || expense.has_missing_receipt ? 'Missing Receipt' : warnings.length ? 'Needs Review' : 'Verified'
  return { warnings, validation_status }
}

function accumulate(totals: Map<string, number>, key: string, value: number) {
  totals.set(key, (totals.get(key) ?? 0) + value)
}

export async function summarize(rows: Expense[], openAlerts: Alert[], currency: string) {
  const rateFor = exchangeRates()
  const records = await Promise.all(rows.map(async (expense) => {
    const rate = await effectiveRate(expense, currency, rateFor)
    return { expense, rate, amount: expense.total == null || rate == null ? null : round(expense.total * rate) }
  }))
  const daily = new Map<string, number>(), monthly = new Map<string, number>()
  const category = new Map<string, number>(), categoryCount = new Map<string, number>()
  const original = new Map<string, number>(), originalCount = new Map<string, number>(), statuses = new Map<string, number>()
  let total = 0, tax = 0, converted = 0
  for (const { expense, rate, amount } of records) {
    const originalCurrency = expense.original_currency ?? 'UNKNOWN'
    accumulate(original, originalCurrency, expense.total ?? 0)
    accumulate(originalCount, originalCurrency, 1)
    accumulate(statuses, expense.validation_status, 1)
    if (amount == null || rate == null) continue
    converted += 1
    total += amount
    tax += (expense.tax ?? 0) * rate
    const date = expense.transaction_date ?? expense.created_at.slice(0, 10)
    accumulate(daily, date, amount)
    accumulate(monthly, date.slice(0, 7), amount)
    accumulate(category, expense.category, amount)
    accumulate(categoryCount, expense.category, 1)
  }
  const verified = statuses.get('Verified') ?? 0
  const missing = rows.filter((row) => !row.receipt_id || row.has_missing_receipt).length
  return {
    records,
    summary: {
      total_expenditure: round(total), number_of_receipts: rows.length, converted_count: converted,
      pending_conversion_count: rows.length - converted, average_transaction: converted ? round(total / converted) : 0,
      receipts_awaiting_review: (statuses.get('Needs Review') ?? 0) + (statuses.get('Unreadable') ?? 0),
      possible_duplicates: statuses.get('Potential Duplicate') ?? 0, missing_receipts: missing,
      verified_count: verified, open_alerts_count: openAlerts.length, total_tax_converted: round(tax),
    },
    charts: {
      monthly_trend: [...monthly].sort().map(([month, amount]) => ({ month, amount: round(amount) })),
      category_breakdown: [...category].sort((left, right) => right[1] - left[1]).map(([name, amount]) => ({ category: name, amount: round(amount), count: categoryCount.get(name) })),
      daily_distribution: [...daily].sort().slice(-30).map(([date, amount]) => ({ date, amount: round(amount) })),
      currency_distribution: [...originalCount].sort((left, right) => right[1] - left[1]).map(([currency, count]) => ({ currency, count, original_total: round(original.get(currency) ?? 0) })),
      reviewed_vs_pending: [{ name: 'Verified', value: verified }, { name: 'Pending / Flagged', value: rows.length - verified }],
      status_breakdown: [...statuses].map(([status, count]) => ({ status, count })),
    },
  }
}

export type Report = ReturnType<typeof createReport>

export function createReport(stats: Awaited<ReturnType<typeof summarize>>, warnings: Alert[], currency: string, start_date: string | null, end_date: string | null) {
  const byExpense = new Map<number, string[]>()
  for (const alert of warnings) {
    if (alert.expense_id != null) byExpense.set(alert.expense_id, [...(byExpense.get(alert.expense_id) ?? []), alert.explanation])
  }
  return {
    summary: { ...stats.summary, reporting_currency: currency, transaction_count: stats.records.length,
      start_date, end_date, missing_receipt_count: stats.summary.missing_receipts, open_warnings_count: warnings.length },
    rows: stats.records.map(({ expense, rate, amount }) => ({
      id: expense.id, date: expense.transaction_date ?? 'N/A', merchant: expense.merchant ?? 'Unknown Merchant',
      category: expense.category, original_amount: expense.total?.toFixed(2) ?? 'N/A', original_currency: expense.original_currency ?? 'N/A',
      tax: expense.tax?.toFixed(2) ?? 'N/A', converted_amount: amount?.toFixed(2) ?? 'Pending', reporting_currency: currency,
      exchange_rate: rate?.toFixed(4) ?? 'N/A', payment_method: expense.payment_method ?? 'N/A',
      validation_status: expense.validation_status, warnings: byExpense.get(expense.id)?.join('; ') ?? 'None',
    })),
  }
}

export function makeCsv(report: Report) {
  const fields = ['date', 'merchant', 'category', 'original_amount', 'original_currency', 'tax', 'converted_amount',
    'reporting_currency', 'exchange_rate', 'payment_method', 'validation_status', 'warnings'] as const
  const escape = (value: string, field: typeof fields[number]) => {
    const numeric = ['original_amount', 'tax', 'converted_amount', 'exchange_rate'].includes(field)
    const safe = !numeric && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(value) ? `'${value}` : value
    return `"${safe.replaceAll('"', '""')}"`
  }
  return [fields.join(','), ...report.rows.map((row) => fields.map((field) => escape(row[field], field)).join(','))].join('\r\n') + '\r\n'
}

export async function makePdf(report: Report) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  let page = pdf.addPage([595, 842])
  let cursor = 795
  const write = (line: string, size = 10, heading = false) => {
    if (cursor < 48) { page = pdf.addPage([595, 842]); cursor = 795 }
    const safe = line.normalize('NFKD').replace(/\p{Mark}/gu, '').replace(/[^\u0020-\u007e]/g, '?')
    page.drawText(safe, { x: 42, y: cursor, size, font: heading ? bold : font, color: rgb(0.09, 0.13, 0.23), maxWidth: 510 })
    cursor -= (size + 3) * Math.max(1, Math.ceil(font.widthOfTextAtSize(safe, size) / 490)) + 3
  }
  const summary = report.summary
  write('ExpenseMate | Expense report', 22, true)
  write(`Period: ${summary.start_date ?? 'All dates'} to ${summary.end_date ?? 'All dates'}`)
  write(`Total: ${summary.reporting_currency} ${summary.total_expenditure.toFixed(2)} | Transactions: ${summary.transaction_count} | Open warnings: ${summary.open_warnings_count}`)
  write('Transactions', 14, true)
  if (!report.rows.length) write('No matching expenses.')
  for (const row of report.rows) {
    if (cursor < 105) { page = pdf.addPage([595, 842]); cursor = 795 }
    write(`${row.date} | ${row.merchant} | ${row.category}`, 10, true)
    write(`${row.original_currency} ${row.original_amount} | Reporting: ${row.reporting_currency} ${row.converted_amount} | ${row.validation_status}`)
    if (row.warnings !== 'None') write(`Review: ${row.warnings}`, 9)
  }
  return pdf.save()
}
