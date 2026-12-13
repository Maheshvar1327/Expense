CREATE TABLE "alerts" (
	"id" serial PRIMARY KEY,
	"workspace_id" text NOT NULL,
	"expense_id" integer,
	"receipt_id" integer,
	"related_expense_id" integer,
	"alert_type" text NOT NULL,
	"severity" text NOT NULL,
	"explanation" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" serial PRIMARY KEY,
	"workspace_id" text NOT NULL,
	"receipt_id" integer,
	"merchant" text,
	"merchant_address" text,
	"transaction_date" date,
	"transaction_time" text,
	"receipt_number" text,
	"subtotal" double precision,
	"tax" double precision,
	"discount" double precision,
	"total" double precision,
	"original_currency" text,
	"currency_needs_confirmation" boolean DEFAULT false NOT NULL,
	"reporting_currency" text NOT NULL,
	"converted_amount" double precision,
	"exchange_rate" double precision,
	"conversion_date" timestamp with time zone,
	"conversion_status" text DEFAULT 'pending' NOT NULL,
	"category" text DEFAULT 'Uncategorized' NOT NULL,
	"payment_method" text,
	"notes" text,
	"validation_status" text DEFAULT 'Needs Review' NOT NULL,
	"has_missing_receipt" boolean DEFAULT false NOT NULL,
	"items" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" serial PRIMARY KEY,
	"workspace_id" text NOT NULL,
	"blob_key" text NOT NULL,
	"filename" text NOT NULL,
	"file_hash" text NOT NULL,
	"file_type" text NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"processing_status" text DEFAULT 'uploaded' NOT NULL,
	"detected_language" text,
	"extraction_confidence" double precision,
	"readability_status" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" text PRIMARY KEY,
	"name" text DEFAULT 'ExpenseMate Workspace' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"reporting_currency" text DEFAULT 'INR' NOT NULL
);
--> statement-breakpoint
CREATE INDEX "alerts_workspace_status" ON "alerts" ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "expenses_workspace_date" ON "expenses" ("workspace_id","transaction_date");--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_receipt" ON "expenses" ("receipt_id");--> statement-breakpoint
CREATE INDEX "receipts_workspace_hash" ON "receipts" ("workspace_id","file_hash");--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_workspace_id_workspaces_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_expense_id_expenses_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_receipt_id_receipts_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipts"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_related_expense_id_expenses_id_fkey" FOREIGN KEY ("related_expense_id") REFERENCES "expenses"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_workspace_id_workspaces_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_receipt_id_receipts_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipts"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_workspace_id_workspaces_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE;