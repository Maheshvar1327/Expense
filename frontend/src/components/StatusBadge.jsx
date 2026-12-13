import React from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  EyeOff,
  FileWarning,
} from 'lucide-react'

const STATUS_STYLES = {
  Verified: {
    bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  },
  'Needs Review': {
    bg: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: AlertTriangle,
  },
  'Potential Duplicate': {
    bg: 'bg-violet-50 text-violet-700 border-violet-200',
    icon: Copy,
  },
  Unreadable: {
    bg: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: EyeOff,
  },
  'Missing Receipt': {
    bg: 'bg-sky-50 text-sky-700 border-sky-200',
    icon: FileWarning,
  },
}

export default function StatusBadge({ status }) {
  const cfg = STATUS_STYLES[status] || STATUS_STYLES['Needs Review']
  const Icon = cfg.icon
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.bg}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{status || 'Needs Review'}</span>
    </span>
  )
}
