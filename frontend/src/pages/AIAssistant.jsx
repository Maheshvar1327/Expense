import React, { useState } from 'react'
import { Bot, Database, Loader2, Send, Sparkles, User } from 'lucide-react'
import { api } from '../api/client'
import StatusBadge from '../components/StatusBadge'
import { formatMoney, useApp } from '../context/AppContext'

const EXAMPLE_QUESTIONS = [
  'How much did I spend this month?',
  'Which category has the highest expenses?',
  'Show my restaurant expenses.',
  'What is my largest transaction?',
  'Compare this month with last month.',
  'Show all expenses above ₹1,000.',
  'How much did I spend on transportation?',
  'Which receipts need review?',
  'Are there any possible duplicate transactions?',
  'Generate a summary of my event expenses.',
]

function renderFormattedText(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>
  })
}

export default function AIAssistant() {
  const { reportingCurrency, notify } = useApp()
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: `Hello! I am your database-grounded ExpenseMate AI Assistant. Every answer I give is calculated directly from your stored SQLite transactions in **${reportingCurrency}**. Ask me anything about your expenses!`,
      meta: null,
    },
  ])

  const sendQuestion = async (qText) => {
    const trimmed = (qText ?? question).trim()
    if (!trimmed || loading) return

    setMessages((prev) => [...prev, { role: 'user', text: trimmed }])
    if (!qText) setQuestion('')
    setLoading(true)

    try {
      const res = await api.queryAssistant(trimmed, reportingCurrency)
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          meta: {
            date_range: res.date_range,
            reporting_currency: res.reporting_currency,
            total_matched_amount: res.total_matched_amount,
            matched_count: res.matched_count,
            includes_incomplete_or_pending: res.includes_incomplete_or_pending,
            supporting_expenses: res.supporting_expenses || [],
          },
        },
      ])
    } catch (err) {
      notify(err.message, 'error')
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Could not complete query: ${err.message}`,
          meta: null,
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-9rem)] min-h-[560px]">
      {/* Suggested Prompts Sidebar */}
      <div className="lg:col-span-4 saas-card p-5 flex flex-col overflow-y-auto">
        <div className="flex items-center gap-2 text-sm font-bold text-navy-900">
          <Database className="h-4 w-4 text-violet-600" />
          Database-Grounded Queries
        </div>
        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
          Questions are converted into structured database queries, calculated with Python/SQL, and returned with supporting records.
        </p>

        <div className="mt-4 space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Try Asking
          </span>
          {EXAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              onClick={() => sendQuestion(q)}
              disabled={loading}
              className="w-full text-left rounded-xl border border-slate-200 bg-slate-50 hover:bg-violet-50 hover:border-violet-200 px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:text-violet-900 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Area */}
      <div className="lg:col-span-8 saas-card flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-600" />
            <span className="text-sm font-bold text-navy-900">
              ExpenseMate Financial Assistant
            </span>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            Currency: <strong className="text-navy-900">{reportingCurrency}</strong>
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="h-8 w-8 rounded-xl bg-navy-900 text-white flex items-center justify-center shrink-0">
                  <Bot className="h-4 w-4" />
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-violet-600 text-white'
                    : 'bg-slate-100 text-slate-800'
                }`}
              >
                <div className="whitespace-pre-line">{renderFormattedText(msg.text)}</div>

                {msg.meta && (
                  <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-3">
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {msg.meta.date_range && (
                        <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 font-semibold text-slate-600">
                          Range: {msg.meta.date_range}
                        </span>
                      )}
                      <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 font-semibold text-slate-600">
                        Matched: {msg.meta.matched_count} record(s)
                      </span>
                      {msg.meta.total_matched_amount != null && (
                        <span className="rounded-full bg-violet-50 border border-violet-200 px-2.5 py-0.5 font-bold text-violet-700">
                          Total: {formatMoney(msg.meta.total_matched_amount, msg.meta.reporting_currency)}
                        </span>
                      )}
                    </div>

                    {msg.meta.supporting_expenses?.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Merchant</th>
                              <th className="px-3 py-2 font-semibold">Date</th>
                              <th className="px-3 py-2 font-semibold">Category</th>
                              <th className="px-3 py-2 font-semibold">Amount</th>
                              <th className="px-3 py-2 font-semibold">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {msg.meta.supporting_expenses.map((exp) => (
                              <tr key={exp.id}>
                                <td className="px-3 py-2 font-medium text-navy-900">
                                  {exp.merchant || 'Unknown'}
                                </td>
                                <td className="px-3 py-2 text-slate-500">
                                  {exp.transaction_date || 'N/A'}
                                </td>
                                <td className="px-3 py-2 text-slate-600">{exp.category}</td>
                                <td className="px-3 py-2 font-semibold text-navy-900">
                                  {exp.converted_amount != null
                                    ? formatMoney(exp.converted_amount, exp.reporting_currency)
                                    : `${exp.original_currency || '?'} ${exp.total ?? '—'}`}
                                </td>
                                <td className="px-3 py-2">
                                  <StatusBadge status={exp.validation_status} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {msg.role === 'user' && (
                <div className="h-8 w-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
              Querying database and computing figures...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            sendQuestion()
          }}
          className="p-4 border-t border-slate-200 bg-white flex items-center gap-2.5"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about monthly spend, top category, duplicates, or expenses above ₹1,000..."
            className="input-field flex-1"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="btn-violet"
          >
            <Send className="h-4 w-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  )
}
