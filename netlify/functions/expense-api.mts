import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Config } from '@netlify/functions'
import { getStore } from '@netlify/blobs'
import { getDatabase } from '@netlify/database'
import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/netlify-db'
import { z } from 'zod'
import { alerts, expenses, receipts, workspaces } from '../../db/schema.js'
import { ApiError, categories, convert, createReport, currencies, dateField, exchangeRates, expenseInput,
  expenseWarnings, makeCsv, makePdf, maxReceiptBytes, receiptType, summarize, targetCurrency,
  type Expense, type ExpenseInput } from '../lib/domain.js'
import { extractReceipt, geminiModel, interpretQuestion } from '../lib/intelligence.js'

const createDatabase = () => drizzle({ client: getDatabase() })
type Database = ReturnType<typeof createDatabase>
let database: Database | undefined
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]
type Db = Database | Transaction
type Receipt = typeof receipts.$inferSelect
type Workspace = typeof workspaces.$inferSelect
const cookies = 'expensemate_workspace'
const defaults = { name: 'ExpenseMate Workspace', email: '', reporting_currency: 'INR' }
const storage = () => getStore({ name: 'expensemate-receipts', consistency: 'strong' })
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const json = (data: unknown, status = 200) => Response.json(data, { status })
const noContent = () => new Response(null, { status: 204 })
const notFound = (item: string) => new ApiError(404, `${item} not found.`)
const now = () => new Date().toISOString()

function workspaceCookie(request: Request) {
  return (request.headers.get('cookie') ?? '').match(/(?:^|;\s*)expensemate_workspace=([a-f0-9]{64})(?:;|$)/)?.[1]
}

function session(request: Request) {
  if (workspaceCookie(request)) return noContent()
  const token = randomBytes(32).toString('hex')
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return new Response(null, { status: 204, headers: {
    'Set-Cookie': `${cookies}=${token}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`,
  } })
}

async function input<T extends z.ZodType>(request: Request, schema: T) {
  const raw = await request.json().catch(() => { throw new ApiError(400, 'Send a valid JSON request.') })
  return schema.parse(raw)
}

function publicWorkspace(workspace: Workspace) {
  return {
    name: workspace.name, email: workspace.email, reporting_currency: workspace.reporting_currency,
    supported_currencies: currencies, gemini_configured: Boolean(process.env.GEMINI_API_KEY), gemini_model: geminiModel,
    tesseract_available: false,
    mvp_limitations: ['This workspace is tied to this browser. Clearing its cookies removes access to its records.',
      'Receipt uploads are limited to 4 MB per file. Review AI-extracted details before reporting.',
      'If a currency rate is unavailable, the original amount is retained and the conversion remains pending.'],
  }
}

function publicReceipt(receipt: Receipt) {
  const { workspace_id, blob_key, ...data } = receipt
  return data
}

function publicAlert(alert: typeof alerts.$inferSelect) {
  const { workspace_id, ...data } = alert
  return data
}

function publicExpense(expense: Expense) {
  const { workspace_id, ...data } = expense
  return { ...data, items: expense.items.map((item, index) => ({ ...item, id: index + 1, expense_id: expense.id })) }
}

async function ownedReceipt(db: Db, workspace: string, id: number) {
  const [receipt] = await db.select().from(receipts).where(and(eq(receipts.workspace_id, workspace), eq(receipts.id, id)))
  if (!receipt) throw notFound('Receipt')
  return receipt
}

async function ownedExpense(db: Db, workspace: string, id: number) {
  const [expense] = await db.select().from(expenses).where(and(eq(expenses.workspace_id, workspace), eq(expenses.id, id)))
  if (!expense) throw notFound('Expense')
  return expense
}

async function attachDetails(db: Db, workspace: string, rows: Expense[]) {
  if (!rows.length) return []
  const receiptIds = rows.flatMap((expense) => expense.receipt_id ? [expense.receipt_id] : [])
  const [files, warnings] = await Promise.all([
    receiptIds.length ? db.select().from(receipts).where(and(eq(receipts.workspace_id, workspace), inArray(receipts.id, receiptIds))) : [],
    db.select().from(alerts).where(and(eq(alerts.workspace_id, workspace), inArray(alerts.expense_id, rows.map((row) => row.id)))),
  ])
  const fileLookup = new Map(files.map((file) => [file.id, publicReceipt(file)]))
  const byExpense = new Map<number, ReturnType<typeof publicAlert>[]>()
  for (const warning of warnings) {
    if (warning.expense_id == null) continue
    const group = byExpense.get(warning.expense_id) ?? []
    group.push(publicAlert(warning))
    byExpense.set(warning.expense_id, group)
  }
  return rows.map((expense) => ({ ...publicExpense(expense),
    receipt: expense.receipt_id == null ? null : fileLookup.get(expense.receipt_id) ?? null,
    alerts: byExpense.get(expense.id) ?? [],
  }))
}

function filters(query: URLSearchParams) {
  const value = (key: string) => {
    const raw = query.get(key)?.trim()
    return raw && raw.toLowerCase() !== 'all' ? raw : undefined
  }
  const amount = (key: string) => value(key) ? z.coerce.number().parse(value(key)) : undefined
  const start = value('start_date'), end = value('end_date')
  if (start && end && start > end) throw new ApiError(400, 'The start date must be on or before the end date.')
  return {
    start_date: start ? dateField.parse(start) : undefined, end_date: end ? dateField.parse(end) : undefined,
    search: value('search'), merchant: value('merchant'), category: value('category'), currency: value('currency')?.toUpperCase(),
    validation_status: value('validation_status'), min_amount: amount('min_amount'), max_amount: amount('max_amount'),
    sort_by: value('sort_by'), sort_order: value('sort_order'),
  }
}

const escapeLike = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`

async function expenseRows(db: Db, workspace: string, query: ReturnType<typeof filters>) {
  const clauses: (SQL | undefined)[] = [eq(expenses.workspace_id, workspace)]
  if (query.start_date) clauses.push(gte(expenses.transaction_date, query.start_date))
  if (query.end_date) clauses.push(lte(expenses.transaction_date, query.end_date))
  if (query.search) {
    const search = escapeLike(query.search)
    clauses.push(or(ilike(expenses.merchant, search), ilike(expenses.receipt_number, search), ilike(expenses.notes, search)))
  }
  if (query.merchant) clauses.push(ilike(expenses.merchant, escapeLike(query.merchant)))
  if (query.category) clauses.push(eq(expenses.category, query.category))
  if (query.currency) clauses.push(eq(expenses.original_currency, query.currency))
  if (query.validation_status) clauses.push(eq(expenses.validation_status, query.validation_status))
  if (query.min_amount != null) clauses.push(gte(expenses.total, query.min_amount))
  if (query.max_amount != null) clauses.push(lte(expenses.total, query.max_amount))
  const order = query.sort_order === 'asc' ? asc : desc
  const columns = { transaction_date: expenses.transaction_date, created_at: expenses.created_at, total: expenses.total,
    converted_amount: expenses.converted_amount, merchant: expenses.merchant }
  const sortCol = query.sort_by && Object.hasOwn(columns, query.sort_by) ? columns[query.sort_by as keyof typeof columns] : expenses.transaction_date
  return db.select().from(expenses).where(and(...clauses)).orderBy(sql`${order(sortCol)} NULLS LAST`, desc(expenses.id))
}

async function writeExpense(db: Transaction, workspace: Workspace, fields: ExpenseInput, current?: Expense, receiptOverride?: Receipt) {
  const { receipt_id, recheck_validation, validation_status, ...updates } = fields
  const receiptId = receiptOverride?.id ?? current?.receipt_id ?? receipt_id
  const receipt = receiptOverride ?? (receiptId ? await ownedReceipt(db, workspace.id, receiptId) : null)
  if (!current && receipt && !receiptOverride) {
    const [linked] = await db.select({ id: expenses.id }).from(expenses)
      .where(and(eq(expenses.workspace_id, workspace.id), eq(expenses.receipt_id, receipt.id)))
    if (linked) throw new ApiError(409, 'This receipt is already linked to an expense.')
  }
  const original = updates.original_currency === undefined ? current?.original_currency : updates.original_currency
  const total = updates.total === undefined ? current?.total : updates.total
  const target = updates.reporting_currency ?? current?.reporting_currency ?? workspace.reporting_currency
  const uncertain = !original || (updates.currency_needs_confirmation ?? current?.currency_needs_confirmation ?? false)
  const sameConversion = current && total === current.total && original === current.original_currency &&
    target === current.reporting_currency && uncertain === current.currency_needs_confirmation && current.conversion_status === 'converted'
  const conversion = sameConversion ? {} : await convert(total, original, target, uncertain, exchangeRates())
  const values = { ...updates, ...conversion, reporting_currency: target, currency_needs_confirmation: uncertain,
    updated_at: now(), has_missing_receipt: updates.has_missing_receipt ?? current?.has_missing_receipt ?? !receipt }
  const [saved] = current ? await db.update(expenses).set(values).where(and(eq(expenses.workspace_id, workspace.id), eq(expenses.id, current.id))).returning() :
    await db.insert(expenses).values({ ...values, workspace_id: workspace.id, receipt_id: receipt?.id }).returning()

  if (recheck_validation === false && current) {
    if (!validation_status) return saved
    const [updated] = await db.update(expenses).set({ validation_status }).where(eq(expenses.id, saved.id)).returning()
    return updated
  }
  const duplicateKeys: (SQL | undefined)[] = []
  if (saved.merchant && saved.total != null && saved.transaction_date && saved.original_currency) {
    duplicateKeys.push(and(sql`lower(${expenses.merchant}) = ${saved.merchant.toLowerCase()}`, eq(expenses.transaction_date, saved.transaction_date),
      eq(expenses.original_currency, saved.original_currency), sql`abs(${expenses.total} - ${saved.total}) <= 0.01`))
  }
  if (receipt) {
    duplicateKeys.push(eq(receipts.file_hash, receipt.file_hash))
  }
  const [duplicate] = duplicateKeys.length ? await db.select({ expense: expenses }).from(expenses)
    .leftJoin(receipts, and(eq(receipts.id, expenses.receipt_id), eq(receipts.workspace_id, workspace.id)))
    .where(and(eq(expenses.workspace_id, workspace.id), ne(expenses.id, saved.id), or(...duplicateKeys)))
    .orderBy(asc(expenses.id)).limit(1) : []
  const history = saved.converted_amount == null ? [] : await db.select({ amount: expenses.converted_amount, category: expenses.category })
    .from(expenses).where(and(eq(expenses.workspace_id, workspace.id), ne(expenses.id, saved.id),
      eq(expenses.reporting_currency, saved.reporting_currency))).orderBy(desc(expenses.id)).limit(30)
  const checks = expenseWarnings(saved, receipt, duplicate?.expense, history)
  await db.delete(alerts).where(and(eq(alerts.workspace_id, workspace.id), eq(alerts.expense_id, saved.id), eq(alerts.status, 'open')))
  if (checks.warnings.length) await db.insert(alerts).values(checks.warnings.map((warning) => ({
    ...warning, workspace_id: workspace.id, expense_id: saved.id, receipt_id: receipt?.id,
  })))
  const [verified] = await db.update(expenses).set({ validation_status: validation_status ?? checks.validation_status })
    .where(eq(expenses.id, saved.id)).returning()
  return verified
}

async function uploadReceipt(db: Database, workspace: string, request: Request) {
  const form = await request.formData().catch(() => { throw new ApiError(400, 'Send the receipt as multipart form data.') })
  const [file, ...extra] = form.getAll('files')
  if (!(file instanceof File) || extra.length) throw new ApiError(400, 'Upload one receipt at a time.')
  if (!file.size || file.size > maxReceiptBytes) throw new ApiError(413, 'Each receipt must be nonempty and no more than 4 MB.')
  const data = await file.arrayBuffer()
  const bytes = new Uint8Array(data)
  const fileType = receiptType(bytes)
  const store = storage()
  const blobKey = randomUUID()
  await store.set(blobKey, data)
  try {
    const [receipt] = await db.insert(receipts).values({ workspace_id: workspace, blob_key: blobKey,
      filename: (file.name.split(/[\\/]/).at(-1) || 'receipt').slice(0, 200), file_hash: hash(bytes),
      file_type: fileType, file_size_bytes: file.size,
    }).returning()
    return json([publicReceipt(receipt)], 201)
  } catch (error) {
    await store.delete(blobKey).catch(() => undefined)
    throw error
  }
}

async function analyzeReceipt(db: Database, workspace: Workspace, receipt: Receipt, target: string) {
  const findExpense = (queryDb: Db) => queryDb.select().from(expenses)
    .where(and(eq(expenses.workspace_id, workspace.id), eq(expenses.receipt_id, receipt.id))).limit(1)
  const [linked] = await findExpense(db)
  if (linked) {
    const [result] = await attachDetails(db, workspace.id, [linked])
    return analysisResponse(receipt, result)
  }
  const bytes = await storage().get(receipt.blob_key, { type: 'arrayBuffer' })
  if (!bytes) throw notFound('Receipt file')
  const detected = await extractReceipt(bytes, receipt.file_type)
  const result = await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(receipts).where(and(eq(receipts.workspace_id, workspace.id), eq(receipts.id, receipt.id))).for('update')
    if (!locked) throw notFound('Receipt')
    const [saved] = await findExpense(tx)
    if (saved) return { receipt: locked, expense: saved }
    const [processed] = await tx.update(receipts).set({ ...detected.receipt, processing_status: 'analyzed', error_message: null })
      .where(eq(receipts.id, receipt.id)).returning()
    const expense = await writeExpense(tx, workspace, { ...detected.expense, reporting_currency: target }, undefined, processed)
    return { receipt: processed, expense }
  })
  const [expense] = await attachDetails(db, workspace.id, [result.expense])
  return analysisResponse(result.receipt, expense)
}

function analysisResponse(receipt: Receipt, expense: Awaited<ReturnType<typeof attachDetails>>[number]) {
  return json({ receipt: publicReceipt(receipt), extracted_expense: expense, alerts: expense.alerts,
    needs_currency_confirmation: expense.currency_needs_confirmation, ai_provider: 'gemini',
    message: 'Receipt analyzed. Confirm the extracted details before reporting.',
  })
}

async function listAlerts(db: Db, workspace: string, status?: string | null, type?: string | null) {
  return db.select().from(alerts).where(and(eq(alerts.workspace_id, workspace),
    status && status !== 'all' ? eq(alerts.status, status) : undefined,
    type && type !== 'all' ? eq(alerts.alert_type, type) : undefined)).orderBy(desc(alerts.id))
}

async function assistant(db: Database, workspace: Workspace, request: Request) {
  const { question, reporting_currency } = await input(request, z.object({ question: z.string().trim().min(2).max(1000), reporting_currency: z.string().optional() }))
  const currency = targetCurrency(reporting_currency, workspace.reporting_currency)
  const plan = await interpretQuestion(question)
  const base = { reporting_currency: currency, matched_count: 0, supporting_expenses: [], ai_grounded: true }
  if (!plan.supported) return json({ ...base, answer: 'I can answer questions about expenses, totals, dates, merchants, categories, and review statuses in this workspace.' })
  const rows = await expenseRows(db, workspace.id, { ...filters(new URLSearchParams()), ...plan,
    merchant: plan.merchant ?? undefined, category: plan.category ?? undefined,
    currency: plan.currency?.toUpperCase() ?? undefined, validation_status: plan.validation_status ?? undefined,
  })
  const stats = await summarize(rows, [], currency)
  const pending = stats.summary.pending_conversion_count
  const dateRange = plan.start_date || plan.end_date ? `${plan.start_date ?? 'First record'} to ${plan.end_date ?? 'Today'}` : null
  const period = dateRange ? ` (${dateRange})` : ''
  const total = stats.summary.converted_count ? stats.summary.total_expenditure : null
  const money = (amount: number) => new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount)
  const ranked = stats.records.filter((record): record is typeof record & { amount: number } => record.amount != null)
    .sort((left, right) => plan.intent === 'smallest' ? left.amount - right.amount : right.amount - left.amount)
  const first = ranked[0]
  let answer = rows.length ? `I found ${rows.length} matching expense${rows.length === 1 ? '' : 's'}${period}.` : `No matching expenses${period}.`
  if (rows.length && total != null && ['total', 'breakdown'].includes(plan.intent)) answer += ` Their converted total is ${money(total)}.`
  if (['largest', 'smallest'].includes(plan.intent) && first) answer += ` The ${plan.intent} converted expense is ${first.expense.merchant ?? 'Unknown merchant'} at ${money(first.amount)}.`
  if (plan.intent === 'breakdown' && stats.charts.category_breakdown.length) {
    answer += ' ' + stats.charts.category_breakdown.slice(0, 8).map((group) => `${group.category}: ${money(group.amount)}`).join('; ') + '.'
  }
  if (pending) answer += ` ${pending} matched expense${pending === 1 ? ' is' : 's are'} excluded from monetary totals because the amount or conversion is incomplete.`
  const supporting = ['largest', 'smallest'].includes(plan.intent) ? ranked.map((record) => record.expense) : rows
  return json({ ...base, answer, date_range: dateRange, total_matched_amount: total, matched_count: rows.length,
    includes_incomplete_or_pending: pending > 0, supporting_expenses: await attachDetails(db, workspace.id, supporting.slice(0, 12)),
    query_summary: plan,
  })
}

function reportFilters(query: URLSearchParams) {
  const values = filters(query)
  const kind = z.enum(['daily', 'weekly', 'monthly', 'custom', 'category', 'currency']).parse(query.get('report_type') ?? 'monthly')
  if (!values.start_date && ['daily', 'weekly', 'monthly'].includes(kind)) {
    const end = new Date(`${values.end_date ?? now().slice(0, 10)}T00:00:00Z`)
    values.end_date = end.toISOString().slice(0, 10)
    if (kind === 'weekly') end.setUTCDate(end.getUTCDate() - 6)
    if (kind === 'monthly') end.setUTCDate(1)
    values.start_date = end.toISOString().slice(0, 10)
  }
  return values
}

async function report(db: Database, workspace: Workspace, url: URL, format: string) {
  const query = reportFilters(url.searchParams)
  const currency = targetCurrency(url.searchParams.get('reporting_currency'), workspace.reporting_currency)
  const [rows, open] = await Promise.all([expenseRows(db, workspace.id, query), listAlerts(db, workspace.id, 'open')])
  const ids = new Set(rows.map((row) => row.id))
  const warnings = open.filter((alert) => alert.expense_id != null && ids.has(alert.expense_id))
  const stats = await summarize(rows, warnings, currency)
  const output = createReport(stats, warnings, currency, query.start_date ?? null, query.end_date ?? null)
  if (format === 'preview') return json(output)
  const body = format === 'csv' ? makeCsv(output) : new Uint8Array(await makePdf(output))
  return new Response(body, { headers: { 'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf',
    'Content-Disposition': `attachment; filename="ExpenseMate_report_${currency}.${format}"`,
  } })
}

async function route(request: Request) {
  const url = new URL(request.url)
  const method = request.method
  const path = url.pathname.replace(/\/$/, '')
  const query = url.searchParams
  const origin = request.headers.get('origin')
  if (method !== 'GET' && origin && origin !== url.origin) throw new ApiError(403, 'This request must come from the ExpenseMate website.')
  if (method === 'POST' && path === '/api/session') return session(request)
  if (method === 'GET' && path === '/api/health') return json({ status: 'ok', supported_currencies: currencies, categories,
    gemini_configured: Boolean(process.env.GEMINI_API_KEY) })

  const token = workspaceCookie(request)
  if (!token) throw new ApiError(401, 'The workspace session is unavailable. Enable first-party cookies and reload the page.')
  const id = hash(token)
  const db = database ??= createDatabase()
  if (method !== 'GET') await db.insert(workspaces).values({ id }).onConflictDoNothing()
  const [stored] = await db.select().from(workspaces).where(eq(workspaces.id, id))
  const workspace = stored ?? { id, ...defaults }

  if (path === '/api/settings') {
    if (method === 'GET') return json(publicWorkspace(workspace))
    if (method === 'PUT') {
      const changes = await input(request, z.object({ name: z.string().trim().min(1).max(120).optional(),
        email: z.union([z.email(), z.literal('')]).optional(), reporting_currency: z.enum(currencies).optional() }))
      if (!Object.keys(changes).length) return json(publicWorkspace(workspace))
      const [updated] = await db.update(workspaces).set(changes).where(eq(workspaces.id, id)).returning()
      return json(publicWorkspace(updated))
    }
  }
  if (method === 'GET' && path === '/api/receipts') {
    const files = await db.select().from(receipts).where(eq(receipts.workspace_id, id)).orderBy(desc(receipts.id))
    return json(files.map(publicReceipt))
  }
  if (method === 'POST' && path === '/api/receipts/upload') return uploadReceipt(db, id, request)
  const receiptMatch = path.match(/^\/api\/receipts\/(\d+)(?:\/(file|analyze))?$/)
  if (receiptMatch) {
    const receipt = await ownedReceipt(db, id, parseId(receiptMatch[1]))
    if (method === 'GET' && receiptMatch[2] === 'file') {
      const resource = await storage().get(receipt.blob_key, { type: 'arrayBuffer' })
      if (!resource) throw notFound('Receipt file')
      return new Response(resource, { headers: { 'Content-Type': receipt.file_type } })
    }
    if (method === 'POST' && receiptMatch[2] === 'analyze') return analyzeReceipt(db, workspace, receipt, targetCurrency(query.get('reporting_currency'), workspace.reporting_currency))
    if (method === 'DELETE' && !receiptMatch[2]) {
      await db.transaction(async (tx) => {
        await tx.update(expenses).set({ has_missing_receipt: true, validation_status: 'Missing Receipt', updated_at: now() })
          .where(and(eq(expenses.workspace_id, id), eq(expenses.receipt_id, receipt.id)))
        await tx.delete(receipts).where(and(eq(receipts.workspace_id, id), eq(receipts.id, receipt.id)))
      })
      await storage().delete(receipt.blob_key)
      return noContent()
    }
  }
  if (path === '/api/expenses') {
    if (method === 'GET') return json(await attachDetails(db, id, await expenseRows(db, id, filters(query))))
    if (method === 'POST') {
      const fields = await input(request, expenseInput)
      const expense = await db.transaction((tx) => writeExpense(tx, workspace, fields))
      const [created] = await attachDetails(db, id, [expense])
      return json(created, 201)
    }
  }
  const expenseMatch = path.match(/^\/api\/expenses\/(\d+)$/)
  if (expenseMatch) {
    const expenseId = parseId(expenseMatch[1])
    if (method === 'GET') {
      const [expense] = await attachDetails(db, id, [await ownedExpense(db, id, expenseId)])
      return json(expense)
    }
    if (method === 'PUT') {
      const fields = await input(request, expenseInput)
      const result = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(expenses).where(and(eq(expenses.workspace_id, id), eq(expenses.id, expenseId))).for('update')
        if (!current) throw notFound('Expense')
        return writeExpense(tx, workspace, fields, current)
      })
      const [expense] = await attachDetails(db, id, [result])
      return json(expense)
    }
    if (method === 'DELETE') {
      const [removed] = await db.delete(expenses).where(and(eq(expenses.workspace_id, id), eq(expenses.id, expenseId))).returning({ id: expenses.id })
      if (!removed) throw notFound('Expense')
      return noContent()
    }
  }
  if (method === 'GET' && path === '/api/review/alerts') return json((await listAlerts(db, id, query.get('status'), query.get('alert_type'))).map(publicAlert))
  const alertMatch = path.match(/^\/api\/review\/alerts\/(\d+)$/)
  if (method === 'PUT' && alertMatch) {
    const alertId = parseId(alertMatch[1])
    const { status } = await input(request, z.object({ status: z.enum(['open', 'resolved', 'dismissed']) }))
    const updated = await db.transaction(async (tx) => {
      const [alert] = await tx.update(alerts).set({ status, resolved_at: status === 'open' ? null : now() })
        .where(and(eq(alerts.workspace_id, id), eq(alerts.id, alertId))).returning()
      if (!alert) throw notFound('Review alert')
      if (status === 'resolved' && alert.expense_id != null && query.get('mark_expense_verified') === 'true') {
        await tx.update(expenses).set({ validation_status: 'Verified', updated_at: now() })
          .where(and(eq(expenses.workspace_id, id), eq(expenses.id, alert.expense_id)))
      }
      return alert
    })
    return json(publicAlert(updated))
  }
  if (method === 'GET' && path === '/api/analytics') {
    const dateRange = filters(query)
    const currency = targetCurrency(query.get('reporting_currency'), workspace.reporting_currency)
    const [rows, warnings] = await Promise.all([expenseRows(db, id, dateRange), listAlerts(db, id, 'open')])
    const { summary, charts } = await summarize(rows, warnings, currency)
    return json({ summary, charts, reporting_currency: currency, date_range: { start_date: dateRange.start_date ?? null, end_date: dateRange.end_date ?? null } })
  }
  if (method === 'POST' && path === '/api/assistant/query') return assistant(db, workspace, request)
  const reportMatch = path.match(/^\/api\/reports\/(preview|csv|pdf)$/)
  if (method === 'GET' && reportMatch) return report(db, workspace, url, reportMatch[1])
  throw notFound('API route')
}

function parseId(value: string) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw notFound('Record')
  return id
}

export default async (request: Request) => {
  let response: Response
  try {
    response = await route(request)
  } catch (error) {
    if (error instanceof ApiError) response = json({ detail: error.message }, error.status)
    else if (error instanceof z.ZodError) {
      const issue = error.issues[0]
      response = json({ detail: `${issue?.path.join('.') || 'Request'}: ${issue?.message ?? 'Invalid value.'}` }, 400)
    } else {
      const cause = error instanceof Error ? error.cause : null
      const code = cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string' && /^[A-Z0-9]{5}$/.test(cause.code) ? cause.code : undefined
      console.error('Expense API request failed', code ?? (error instanceof Error ? error.name : 'UnknownError'))
      response = json({ detail: 'The workspace is temporarily unavailable. Try again shortly.' }, 500)
    }
  }
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  return response
}

export const config: Config = { path: '/api/*' }
