# ExpenseMate AI

> **"Every Receipt Has a Story. Let AI Organize It."**

Built for the **Advinci 48-Hour Solo AI Hackathon — Track 2: Expense Reports**.

ExpenseMate AI is a full-stack, database-grounded AI expense automation platform built for **freelancers, startups, small teams, and student clubs/events**. It replaces manual spreadsheet entry with multimodal receipt intelligence, multilingual & multi-currency normalization, AI-assisted validation, conversational financial querying, and audit-ready PDF/CSV reporting.

---

## 1. Problem Statement

Freelancers, small teams, and student event organizers receive expense records in inconsistent formats:
- Photographs of paper receipts (sometimes blurry or folded)
- Digital PDF invoices and online order screenshots
- Receipts in multiple languages and date formats
- Multi-currency transactions with ambiguous symbols (such as `$` for USD vs. SGD)
- Different tax structures (GST, VAT, Sales Tax)

Manually transcribing receipts into spreadsheets causes errors, missed duplicates, missing-receipt gaps, and lost hours.

---

## 2. Solution

ExpenseMate AI automates the complete **Receipt → Validation → Ledger → Analytics → Report** lifecycle:
1. **Smart Receipt Intelligence Engine**: Upload single or multiple JPG, JPEG, PNG, or PDF receipts. Google Gemini Vision extracts structured transaction, financial, line-item, and document-readability metadata without inventing missing fields (`null` when unreadable).
2. **Multilingual & Multi-Currency Engine**: Detects receipt language, preserves original merchant/item descriptions, disambiguates currency symbols using receipt context, and converts expenses to your reporting currency (`INR`, `USD`, `EUR`, `GBP`, `SGD`, `AED`) using live exchange rates—storing historical conversion rates per transaction and flagging offline conversions as `pending`.
3. **Intelligent Expense Validation Center**: Flags blurry/unreadable receipts, missing fields, duplicate files/transactions (SHA-256 hash + metadata matching), arithmetic mismatches, unusual spend spikes, and missing receipts. **All flags are human review indicators, never automatic fraud rejections.**
4. **Database-Grounded AI Expense Assistant**: Converts natural-language questions into structured database queries, computes exact totals in Python/SQL over SQLite records, and displays supporting transactions alongside the active date range and reporting currency.
5. **Analytics & Automated Reports**: Real-time Recharts dashboards and ReportLab PDF / UTF-8 CSV exports matching actual database records.

---

## 3. Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│                   React.js + Vite + Tailwind CSS                     │
│  Landing • Dashboard • Scanner • Ledger • Review • AI Chat • Reports │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ REST API (JSON / Multipart / Blob)
┌───────────────────────────────▼──────────────────────────────────────┐
│                       FastAPI Backend (Python)                       │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────────────────┐  │
│  │ File Guard   │  │ Gemini Vision    │  │ Live Currency Service  │  │
│  │ Magic bytes  │  │ Structured JSON  │  │ open.er-api.com +      │  │
│  │ SHA-256 hash │  │ PyMuPDF + Pillow │  │ Frankfurter fallback   │  │
│  │ Blur check   │  │ Tesseract (opt.) │  │ Historical rate lock   │  │
│  └──────────────┘  └──────────────────┘  └────────────────────────┘  │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────────────────┐  │
│  │ Validation   │  │ Grounded AI Chat │  │ ReportLab PDF & CSV    │  │
│  │ Engine       │  │ Intent -> SQL    │  │ Exact DB Export        │  │
│  └──────────────┘  └──────────────────┘  └────────────────────────┘  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ SQLAlchemy ORM
┌───────────────────────────────▼──────────────────────────────────────┐
│          SQLite Database + Private Local Receipt Storage             │
│  users • receipts • expenses • expense_items • review_alerts • cache │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 4. AI Workflow

1. **Upload & Security Check**: Validates extension + magic bytes + file size (max 10 MB), computes SHA-256 hash, inspects image sharpness via Pillow edge-variance, and stores files in a private directory (never served via public static URLs).
2. **Multimodal Extraction**: Sends the image or rendered PDF pages (via PyMuPDF) + embedded PDF text to Gemini (`gemini-3.1-flash-lite` by default) with a strict Pydantic `response_schema`. Missing/unreadable fields stay `null`.
3. **Currency Resolution**: Checks currency confidence; requests user confirmation when ambiguous, otherwise fetches live exchange rate and locks historical rate + timestamp on the transaction.
4. **Validation & Human Review**: Runs 5 validation modules (`blurry_receipt`, `missing_info`, `potential_duplicate`, `financial_inconsistency`, `unusual_expense`) and presents an editable review form before finalizing.

---

## 5. Technology Stack

- **Frontend**: React 18, Vite, Tailwind CSS, React Router, Lucide React, Recharts
- **Backend**: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Uvicorn
- **AI & Document Processing**: Google Gemini (`google-genai`), PyMuPDF (`fitz`), Pillow, PyTesseract (optional local OCR fallback)
- **Database**: SQLite
- **Reports & Currency**: ReportLab (PDF), Python `csv`, `httpx` + `open.er-api.com` / `frankfurter.app`

---

## 6. Beginner-Friendly Installation & Local Setup

### Prerequisites
- **Node.js** (v18 or newer) and **npm**
- **Python 3.11 or 3.12** (or `uv`)
- A **Google Gemini API Key** from Google AI Studio (`https://aistudio.google.com/`)
- *(Optional)* Tesseract OCR installed on your system if you want local OCR fallback when offline

### Step 1: Configure & Start the Backend
Open a terminal in the project root folder:

```powershell
cd backend
```

Create a virtual environment and install Python packages:

```powershell
# Using standard Python:
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt

# OR using uv (if installed):
uv venv .venv --python 3.12
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
```

Create your backend `.env` file from the example:

```powershell
copy .env.example .env
```

Open `backend\.env` and paste your real Gemini API key:
```env
GEMINI_API_KEY=your_actual_gemini_api_key
```

Start the FastAPI backend server:

```powershell
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

You can inspect interactive API docs at `http://127.0.0.1:8000/docs`.

### Step 2: Start the Frontend
Open a **second terminal** in the project root folder:

```powershell
cd frontend
npm install
copy .env.example .env
npm run dev
```

Open your browser to `http://localhost:5173`.

---

## 7. Environment Variables

### Backend (`backend/.env`)
| Variable | Description | Default |
|---|---|---|
| `GEMINI_API_KEY` | Google Gemini API key (required for Vision & Assistant) | `""` |
| `GEMINI_MODEL` | Gemini model ID | `gemini-3.1-flash-lite` |
| `DATABASE_URL` | SQLAlchemy database connection URL | `sqlite:///./expensemate.db` |
| `DEFAULT_REPORTING_CURRENCY` | Default workspace reporting currency | `INR` |
| `MAX_UPLOAD_SIZE_MB` | Maximum receipt upload size in MB | `10` |
| `UPLOAD_DIR` | Private local upload folder | `./uploads` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:5173,http://127.0.0.1:5173` |
| `TESSERACT_CMD` | Optional path to `tesseract.exe` fallback | `""` |
| `EXCHANGE_RATE_API_URL` | Live currency API base URL | `https://open.er-api.com/v6/latest` |

### Frontend (`frontend/.env`)
| Variable | Description | Default |
|---|---|---|
| `VITE_API_URL` | Optional alternate backend base URL | Same-origin API on Netlify; Vite proxy for local development |

---

## 8. Testing

Run `npm test` from the repository root to check the Netlify API's workspace guard, receipt validation, totals, and exports.

Run the automated backend API & validation test suite:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

Build the frontend production bundle to verify there are no bundling/syntax errors:

```powershell
cd frontend
npm run build
```

---

## 9. Deployment

**Netlify:** Connect the repository root. `netlify.toml` builds the React app from `frontend/`, publishes `frontend/dist`, and serves the API under `/api`. The API uses Netlify Database for workspace records, Netlify Blobs for files, and Netlify AI Gateway for Gemini. No separate Python host or Gemini key is needed. Database migrations are tracked in `netlify/database/migrations/`.

Netlify workspaces are browser-specific. Records on another browser or in the legacy Python/SQLite app are not imported automatically. Netlify supports JPG, PNG, and PDF receipts up to 4 MB each; the standalone backend retains its own upload and OCR configuration.

**Standalone (optional):** The original FastAPI backend can still run locally or on Render via `backend/render.yaml`. For a separately hosted Vercel frontend using `frontend/vercel.json`, set `VITE_API_URL` to the backend origin and allow the frontend origin in the backend `CORS_ORIGINS`.

---

## 10. Known Limitations (Hackathon MVP)

- **Single-Workspace Isolation**: This MVP operates as a single workspace without multi-user login or per-user RBAC isolation.
- **Local File Storage**: Uploaded receipts are stored on the backend server's local disk (`backend/uploads/`) and accessed only via `/receipts/{id}/file`; on ephemeral cloud hosts like Render free tier, disk storage resets on redeploy unless an object store (e.g., S3/GCS) or persistent disk is attached.
- **Exchange-Rate Availability**: Live rates require outbound internet; if offline, transactions are preserved and flagged as `pending`.
- **Advisory Alerts**: Validation warnings are review indicators for human verification and never automated fraud rulings.

---

## 11. 3-Minute Hackathon Demo Script

1. **Problem**: Explain receipt chaos for freelancers/student clubs across languages & currencies.
2. **Upload Receipt**: Open **Receipt Scanner**, upload a receipt image/PDF, and run AI extraction.
3. **Structured Extraction & Edit**: Show extracted merchant, date, line items, language, and editable review form.
4. **Multi-Currency Conversion**: Show original currency converted to reporting currency with historical rate saved.
5. **Duplicate Detection**: Upload the same receipt again and show `Potential Duplicate` alert explaining the SHA-256 hash match.
6. **Unreadable Receipt Warning**: Upload a blurry image or inspect the **Review Center** warning requesting a clearer photo.
7. **AI Assistant**: Open **AI Assistant** and ask *"How much did I spend this month?"* or *"Are there any possible duplicate transactions?"*.
8. **Analytics**: Open **Analytics** to show live database-computed KPIs and Recharts graphs.
9. **Report Export**: Open **Report Center** and download the generated PDF & CSV reports.

---

## 12. AI Coding Assistant Usage

AI coding assistance was used during this hackathon to accelerate boilerplate scaffolding, Pydantic schema design, Tailwind SaaS layout creation, and automated test authoring. All business logic, API endpoints, database models, and validation rules were verified and tested directly against the running codebase.
