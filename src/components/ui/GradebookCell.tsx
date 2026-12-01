'use client'
import { useState } from 'react'
import { localDate, todayLocal, formatDueDateWithTime } from '@/lib/date-utils'
import { markCompleteNoSubmission } from '@/lib/grade-actions'

interface Submission {
  status: string
  grade: string | null
}

interface Props {
  courseId: string
  assignmentId: string
  studentId: string
  submission: Submission | null
  dueDate: string | null
  submissionRequired?: boolean
  isOptional?: boolean
  excused?: boolean
  /** The student's extended due date, when they have an extension (dueDate is already this date) */
  extendedTo?: string | null
  currentUserId?: string
}

export default function GradebookCell({ courseId, assignmentId, studentId, submission, dueDate, submissionRequired, isOptional, excused, extendedTo, currentUserId }: Props) {
  const isPastDue = dueDate ? localDate(dueDate) < todayLocal() : false
  const isComplete = submission?.grade === 'complete'
  const [optimisticComplete, setOptimisticComplete] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)

  // No-submission assignment: show checkbox toggle
  if (submissionRequired === false) {
    const checked = optimisticComplete ?? isComplete

    const toggle = async () => {
      if (loading || !currentUserId) return
      const next = !checked
      setOptimisticComplete(next)
      setLoading(true)
      const { error } = await markCompleteNoSubmission(
        assignmentId,
        studentId,
        next ? 'complete' : null,
        courseId,
      )
      setLoading(false)
      if (error) {
        setOptimisticComplete(checked)
        console.error('Failed to mark complete:', error)
      }
    }

    return (
      <td
        className={`relative p-0 border-r border-b border-border overflow-hidden ${checked ? 'status-complete-btn' : ''}`}
        title={checked ? 'Complete — click to unmark' : 'Not started — click to mark complete'}
        aria-label={checked ? 'Complete' : 'Not started'}
      >
        <button
          type="button"
          onClick={toggle}
          disabled={loading}
          className="w-full h-full min-h-[44px] flex items-center justify-center text-sm font-bold disabled:opacity-50 transition-opacity"
          aria-pressed={checked}
        >
          {loading ? (
            <span className="text-xs opacity-60">…</span>
          ) : checked ? (
            <span aria-hidden="true">✓</span>
          ) : (
            <span aria-hidden="true" className="text-border text-base leading-none">○</span>
          )}
        </button>
      </td>
    )
  }

  const hasSubmission = !!submission && submission.status !== 'draft'

  let icon = ''
  let cellClass = ''
  let cellLabel = 'Not submitted'

  if (hasSubmission) {
    if (submission!.status === 'graded' && submission!.grade === 'complete') {
      icon = '✓'
      cellClass = 'status-complete-btn'
      cellLabel = 'Complete'
    } else if (submission!.status === 'graded' && submission!.grade === 'incomplete') {
      icon = '✗'
      cellClass = 'status-revision-btn'
      cellLabel = 'Needs Revision'
    } else if (submission!.status === 'submitted') {
      icon = '●'
      cellClass = 'status-needs-grading-btn'
      cellLabel = 'Submitted – needs grading'
    }
  } else if (extendedTo && !isPastDue && !excused) {
    icon = 'EXT'
    cellClass = 'status-extended-card'
    cellLabel = `Extended to ${formatDueDateWithTime(extendedTo)}`
  } else if (excused) {
    icon = 'EX'
    cellClass = 'status-excused-badge'
    cellLabel = 'Excused'
  } else if (isOptional) {
    cellLabel = isPastDue ? 'Optional — closed, not submitted' : 'Optional — not submitted'
  } else if (isPastDue) {
    icon = '–'
    cellClass = 'status-late-badge'
    cellLabel = extendedTo ? `Missing — extended to ${formatDueDateWithTime(extendedTo)}, now past due` : 'Missing / past due'
  }
  // Already turned in: the grade still shows, with a note that they had an extension
  if (hasSubmission && extendedTo) cellLabel += ` (extended to ${formatDueDateWithTime(extendedTo)})`

  const graderUrl = hasSubmission
    ? `/instructor/courses/${courseId}/assignments/${assignmentId}/submissions/${studentId}?by=student`
    : null

  return (
    <td className={`relative group p-0 border-r border-b border-border overflow-hidden ${cellClass}`} title={cellLabel} aria-label={cellLabel}>
      <div className="w-full h-full min-h-[44px] flex items-center justify-center text-sm font-bold">
        <span aria-hidden="true" className={(excused || icon === 'EXT') && !hasSubmission ? 'text-[9px] tracking-wide' : undefined}>{icon}</span>
        {extendedTo && icon !== 'EXT' && (
          <span aria-hidden="true" className="absolute top-0.5 right-0.5 text-[8px] leading-none font-bold px-1 py-0.5 rounded status-extended-card border">EXT</span>
        )}
      </div>
      {graderUrl && (
        <a
          href={graderUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute inset-0 opacity-0 group-hover:opacity-100 flex items-center justify-center bg-black/10 dark:bg-white/10 text-[9px] font-bold text-dark-text transition-opacity"
        >
          Open
        </a>
      )}
    </td>
  )
}
