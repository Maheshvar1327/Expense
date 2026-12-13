import React, { useEffect, useState } from 'react'
import { FileText, Loader2, X } from 'lucide-react'
import { api } from '../api/client'

export default function ReceiptPreviewModal({ receipt, onClose }) {
  const [objectUrl, setObjectUrl] = useState(null)
  const [contentType, setContentType] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!receipt?.id) return
    let active = true
    let createdUrl = null

    setLoading(true)
    setError('')
    api
      .fetchReceiptBlob(receipt.id)
      .then(({ blob, contentType: ct }) => {
        if (!active) return
        createdUrl = URL.createObjectURL(blob)
        setObjectUrl(createdUrl)
        setContentType(ct)
      })
      .catch((err) => {
        if (!active) return
        setError(err.message || 'Could not load original receipt.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [receipt?.id])

  if (!receipt) return null

  const isPdf = contentType.includes('pdf') || receipt.file_type === 'application/pdf'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-elevated border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="h-5 w-5 text-violet-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-navy-900 truncate">
                {receipt.filename}
              </h3>
              <p className="text-xs text-slate-500">
                {receipt.detected_language
                  ? `Language: ${receipt.detected_language}`
                  : 'Original Private Receipt'}{' '}
                {receipt.extraction_confidence != null
                  ? `• Confidence: ${Math.round(receipt.extraction_confidence * 100)}%`
                  : ''}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[360px]">
          {loading && (
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin text-violet-600" />
              Loading secured receipt...
            </div>
          )}
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          )}
          {!loading && !error && objectUrl && (
            isPdf ? (
              <iframe
                src={objectUrl}
                title={receipt.filename}
                className="w-full h-[65vh] rounded-xl border border-slate-200 bg-white"
              />
            ) : (
              <img
                src={objectUrl}
                alt={receipt.filename}
                className="max-h-[70vh] w-auto rounded-xl shadow-card object-contain bg-white"
              />
            )
          )}
        </div>
      </div>
    </div>
  )
}
