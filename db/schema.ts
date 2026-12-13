import {
  boolean, date, doublePrecision, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core'

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' })

export type LineItem = {
  description: string
  quantity?: number | null
  unit_price?: number | null
  total?: number | null
  category?: string | null
}

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull().default('ExpenseMate Workspace'),
  email: text('email').notNull().default(''),
  reporting_currency: text('reporting_currency').notNull().default('INR'),
})

export const receipts = pgTable('receipts', {
  id: serial('id').primaryKey(),
  workspace_id: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  blob_key: text('blob_key').notNull(),
  filename: text('filename').notNull(),
  file_hash: text('file_hash').notNull(),
  file_type: text('file_type').notNull(),
  file_size_bytes: integer('file_size_bytes').notNull(),
  processing_status: text('processing_status').notNull().default('uploaded'),
  detected_language: text('detected_language'),
  extraction_confidence: doublePrecision('extraction_confidence'),
  readability_status: text('readability_status'),
  error_message: text('error_message'),
  created_at: time('created_at').notNull().defaultNow(),
}, (table) => [index('receipts_workspace_hash').on(table.workspace_id, table.file_hash)])

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  workspace_id: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  receipt_id: integer('receipt_id').references(() => receipts.id, { onDelete: 'set null' }),
  merchant: text('merchant'),
  merchant_address: text('merchant_address'),
  transaction_date: date('transaction_date'),
  transaction_time: text('transaction_time'),
  receipt_number: text('receipt_number'),
  subtotal: doublePrecision('subtotal'),
  tax: doublePrecision('tax'),
  discount: doublePrecision('discount'),
  total: doublePrecision('total'),
  original_currency: text('original_currency'),
  currency_needs_confirmation: boolean('currency_needs_confirmation').notNull().default(false),
  reporting_currency: text('reporting_currency').notNull(),
  converted_amount: doublePrecision('converted_amount'),
  exchange_rate: doublePrecision('exchange_rate'),
  conversion_date: time('conversion_date'),
  conversion_status: text('conversion_status').notNull().default('pending'),
  category: text('category').notNull().default('Uncategorized'),
  payment_method: text('payment_method'),
  notes: text('notes'),
  validation_status: text('validation_status').notNull().default('Needs Review'),
  has_missing_receipt: boolean('has_missing_receipt').notNull().default(false),
  items: jsonb('items').$type<LineItem[]>().notNull().default([]),
  created_at: time('created_at').notNull().defaultNow(),
  updated_at: time('updated_at').notNull().defaultNow(),
}, (table) => [
  index('expenses_workspace_date').on(table.workspace_id, table.transaction_date),
  uniqueIndex('expenses_receipt').on(table.receipt_id),
])

export const alerts = pgTable('alerts', {
  id: serial('id').primaryKey(),
  workspace_id: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  expense_id: integer('expense_id').references(() => expenses.id, { onDelete: 'cascade' }),
  receipt_id: integer('receipt_id').references(() => receipts.id, { onDelete: 'set null' }),
  related_expense_id: integer('related_expense_id').references(() => expenses.id, { onDelete: 'set null' }),
  alert_type: text('alert_type').notNull(),
  severity: text('severity').notNull(),
  explanation: text('explanation').notNull(),
  status: text('status').notNull().default('open'),
  created_at: time('created_at').notNull().defaultNow(),
  resolved_at: time('resolved_at'),
}, (table) => [index('alerts_workspace_status').on(table.workspace_id, table.status)])
