import React from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  FileSpreadsheet,
  Globe2,
  LayoutDashboard,
  Lock,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'

const FEATURES = [
  {
    icon: ScanLine,
    gradient: 'from-violet-600 to-indigo-600',
    ring: 'bg-violet-50 text-violet-600 border-violet-200',
    title: 'Smart Receipt Intelligence',
    desc: 'Upload JPG, PNG, or PDF receipts in batches. Gemini Vision extracts merchant, date, line items, taxes, and confidence scores into editable records.',
  },
  {
    icon: Globe2,
    gradient: 'from-sky-500 to-cyan-500',
    ring: 'bg-sky-50 text-sky-600 border-sky-200',
    title: 'Multilingual & Multi-Currency',
    desc: 'Reads receipts across languages without manual translation, disambiguates symbols using context, and locks live historical conversion rates.',
  },
  {
    icon: ShieldCheck,
    gradient: 'from-amber-500 to-rose-500',
    ring: 'bg-amber-50 text-amber-600 border-amber-200',
    title: 'Intelligent Validation Center',
    desc: 'Detects blurry photos, missing fields, SHA-256 & metadata duplicates, arithmetic mismatches, and unusual spend—for human review, never auto-rejection.',
  },
  {
    icon: Bot,
    gradient: 'from-indigo-600 to-purple-600',
    ring: 'bg-indigo-50 text-indigo-600 border-indigo-200',
    title: 'Database-Grounded AI Assistant',
    desc: 'Ask natural-language questions about your spending and receive exact totals computed from your SQLite database with supporting transactions.',
  },
  {
    icon: FileSpreadsheet,
    gradient: 'from-emerald-500 to-teal-500',
    ring: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    title: 'Automated PDF & CSV Reports',
    desc: 'Generate daily, weekly, monthly, custom, category-wise, and currency-wise reports with tax breakdowns and validation warnings.',
  },
  {
    icon: Lock,
    gradient: 'from-navy-900 to-indigo-900',
    ring: 'bg-slate-100 text-navy-900 border-slate-200',
    title: 'Private & Reliable Architecture',
    desc: 'API keys stay on the backend, receipt files are served through validated routes (never public URLs), and offline rate outages flag conversions pending.',
  },
]

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#f1f4fb] text-slate-900">
      {/* Top Bar */}
      <header className="bg-navy-950/95 backdrop-blur-md text-white border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-violet-500 via-indigo-500 to-sky-400 flex items-center justify-center shadow-glow">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <span className="text-lg font-extrabold tracking-tight">
              ExpenseMate{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet-300 to-sky-300">
                AI
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/scanner"
              className="hidden sm:inline-flex text-sm font-medium text-slate-300 hover:text-white px-3 py-2 transition-colors"
            >
              Scan Receipt
            </Link>
            <Link to="/dashboard" className="btn-violet text-sm py-2 px-4">
              Open Workspace
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="bg-gradient-to-b from-navy-950 via-[#0e1535] to-[#1a1446] text-white pt-16 pb-28 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(124,58,237,0.34),transparent_42%),radial-gradient(circle_at_85%_15%,rgba(14,165,233,0.28),transparent_40%),radial-gradient(circle_at_50%_90%,rgba(99,102,241,0.25),transparent_50%)]" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/40 bg-gradient-to-r from-violet-500/20 to-sky-500/20 px-4 py-1.5 text-xs font-semibold text-violet-100 shadow-sm mb-6">
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              Track 2 — Expense Reports • Powered by Google Gemini Multimodal AI
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight max-w-4xl mx-auto leading-[1.12]">
              Every Receipt Has a Story.{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet-300 via-sky-300 to-emerald-300">
                Let AI Organize It.
              </span>
            </h1>

            <p className="mt-6 text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
              Built for freelancers, startups, small teams, and student clubs. Eliminate manual spreadsheet entry, parse multilingual & multi-currency invoices, catch duplicates early, and export audit-ready reports in seconds.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
              <Link to="/scanner" className="btn-violet px-6 py-3.5 text-sm font-bold shadow-glow">
                <ScanLine className="h-4 w-4" />
                Scan Your First Receipt
              </Link>
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 px-6 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition-all"
              >
                <LayoutDashboard className="h-4 w-4 text-sky-300" />
                Explore Live Dashboard
              </Link>
            </div>

            {/* Supported Stack Pills */}
            <div className="mt-10 flex flex-wrap items-center justify-center gap-2.5 text-xs text-slate-200">
              {[
                'JPG / PNG / PDF',
                'INR • USD • EUR • GBP • SGD • AED',
                'Duplicate Detection',
                'ReportLab PDF & CSV',
                'Database-Grounded AI Chat',
              ].map((pill) => (
                <span
                  key={pill}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3.5 py-1.5 backdrop-blur-sm"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  {pill}
                </span>
              ))}
            </div>
          </div>

          {/* Executive Workflow Preview Strip */}
          <div className="mt-14 max-w-5xl mx-auto rounded-2xl border border-white/15 bg-white/[0.06] backdrop-blur-md p-5 sm:p-6 shadow-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-left">
              {[
                { step: '01', title: 'Multimodal Scan', desc: 'Gemini Vision reads JPG, PNG & PDF receipts in any language', color: 'text-violet-300' },
                { step: '02', title: 'Live FX Lock', desc: 'Disambiguates currency symbols & saves historical rates', color: 'text-sky-300' },
                { step: '03', title: 'Smart Validation', desc: 'Flags blurry shots, math mismatches & SHA-256 duplicates', color: 'text-amber-300' },
                { step: '04', title: 'Audit & Export', desc: 'Query SQLite via AI Chat & download PDF / CSV reports', color: 'text-emerald-300' },
              ].map((s) => (
                <div key={s.step} className="rounded-xl bg-navy-950/50 border border-white/10 p-4">
                  <div className={`text-xs font-extrabold tracking-widest ${s.color}`}>
                    STEP {s.step}
                  </div>
                  <div className="mt-1 text-sm font-bold text-white flex items-center gap-1.5">
                    {s.title}
                  </div>
                  <p className="mt-1 text-xs text-slate-300 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-14 pb-20 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((feat) => {
            const Icon = feat.icon
            return (
              <div key={feat.title} className="saas-card-interactive overflow-hidden">
                <div className={`h-1.5 w-full bg-gradient-to-r ${feat.gradient}`} />
                <div className="p-6">
                  <div
                    className={`h-11 w-11 rounded-xl border flex items-center justify-center mb-4 ${feat.ring}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-navy-900">{feat.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{feat.desc}</p>
                </div>
              </div>
            )
          })}
        </div>

        <div className="mt-12 saas-card p-6 sm:p-8 bg-gradient-to-r from-navy-900 via-[#161b48] to-violet-950 text-white border-0 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <TrendingUp className="h-6 w-6 text-sky-300" />
            </div>
            <div>
              <h3 className="text-lg font-bold">Ready to automate your expense workflow?</h3>
              <p className="text-sm text-slate-300">
                Launch the live dashboard or drop your first receipt into the AI Scanner.
              </p>
            </div>
          </div>
          <Link to="/dashboard" className="btn-violet shrink-0">
            Launch ExpenseMate AI <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </div>
  )
}
