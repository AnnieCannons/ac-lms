'use client'
import { useState } from 'react'
import Link from 'next/link'
import { saveGrade } from '@/lib/grade-actions'
import HtmlContent from '@/components/ui/HtmlContent'
import { CommentsPreview } from '@/components/ui/StudentStatsWidgets'
import UserAvatar from '@/components/ui/UserAvatar'
import { localDate, formatDueDateWithTime } from '@/lib/date-utils'
import { ReadinessTrendChart, ReadinessZoneBadge, HowThisWorksSection, PriorCourseMissingNote } from '@/components/ui/ReadinessWidgets'
import type { ReadinessHistoryPoint, EscalationEventRecord, PriorCourseMissing } from '@/lib/readiness-actions'
import ReadinessNotesSection from '@/components/ui/ReadinessNotesSection'

export type CategorizedAssignment = {
  id: string
  title: string
  due_date: string | null
  moduleTitle: string
  weekNumber: number | null
  isLate: boolean
  lateCurrentStatus?: 'needsGrading' | 'needsRevision' | 'complete'
  submissionId: string | null
  commentCount?: number
  type?: 'assignment' | 'quiz'
  score?: number | null
  /** The student's extended due date, when they have an extension on this assignment */
  extendedTo?: string | null
}

type StatCategory = 'missing' | 'submitted' | 'incomplete' | 'complete' | 'extended'

interface Props {
  courseId: string
  student: { id: string; name: string; email: string; role: string; avatarUrl?: string | null }
  accommodation: { cameraOff: boolean; notes: string } | null
  lastSignInAt: string | null
  missing: CategorizedAssignment[]
  late: CategorizedAssignment[]
  submitted: CategorizedAssignment[]
  complete: CategorizedAssignment[]
  incomplete: CategorizedAssignment[]
  /** Extensions still waiting on a submission (not yet turned in, extended date not passed) */
  extended?: CategorizedAssignment[]
  totalPublished: number
  readinessHistory?: ReadinessHistoryPoint[]
  escalationHistory?: EscalationEventRecord[]
  priorCourseMissing?: PriorCourseMissing | null
}

const STAT_CONFIG: Record<StatCategory, {
  label: string
  cardClass: string
  ringColor: string
}> = {
  missing:    { label: 'Missing',       cardClass: 'status-missing-card',  ringColor: 'ring-red-400' },
  submitted:  { label: 'Needs Grading', cardClass: 'status-grading-card',  ringColor: 'ring-teal-primary' },
  incomplete: { label: 'Needs Revision',cardClass: 'status-revision-card', ringColor: 'ring-orange-400' },
  complete:   { label: 'Complete',      cardClass: 'status-complete-card', ringColor: 'ring-green-500' },
  extended:   { label: 'Extended',      cardClass: 'status-extended-card', ringColor: 'ring-blue-400' },
}

const LATE_STATUS_LABEL: Record<string, string> = {
  needsGrading:  'Needs Grading',
  needsRevision: 'Needs Revision',
  complete:      'Complete',
}
const LATE_STATUS_CLASS: Record<string, string> = {
  needsGrading:  'bg-teal-light text-teal-primary',
  needsRevision: 'bg-orange-100 text-orange-700',
  complete:      'bg-green-100 text-green-700',
}

function CommentsToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex items-center gap-1 text-xs text-teal-primary hover:underline"
    >
      {count} comment{count === 1 ? '' : 's'}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  )
}

function formatDate(iso: string) {
  return localDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

export default function StudentDetailView({
  courseId,
  student,
  accommodation,
  lastSignInAt,
  missing,
  late,
  submitted,
  complete,
  incomplete,
  extended = [],
  totalPublished,
  readinessHistory = [],
  escalationHistory = [],
  priorCourseMissing = null,
}: Props) {
  const [activeCategory, setActiveCategory] = useState<StatCategory | null>(null)
  const [lateOpen, setLateOpen] = useState(false)
  // Keyed by `${list}:${assignmentId}` so the same assignment can be expanded independently in each list
  const [openComments, setOpenComments] = useState<Set<string>>(new Set())
  const toggleComments = (key: string) => setOpenComments(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  // Mutable local state for speed grading
  const [lists, setLists] = useState<Record<StatCategory, CategorizedAssignment[]>>({
    missing,
    submitted,
    incomplete,
    complete,
    extended,
  })
  const [grading, setGrading] = useState<Record<string, boolean>>({})

  const grade = async (assignment: CategorizedAssignment, result: 'complete' | 'incomplete') => {
    if (!assignment.submissionId || grading[assignment.id]) return
    if (result === 'incomplete' && !confirm(
      "Mark this as Needs Revisions? Every time a submission is returned this way counts toward the student's weekly readiness score, so only use it when you actually want the student to redo the work."
    )) return
    setGrading(prev => ({ ...prev, [assignment.id]: true }))

    const { error } = await saveGrade(assignment.submissionId, result, courseId)
    if (error) { setGrading(prev => ({ ...prev, [assignment.id]: false })); return }

    // Move assignment across lists optimistically
    setLists(prev => {
      const removeFrom = (list: CategorizedAssignment[]) => list.filter(a => a.id !== assignment.id)
      const newComplete = result === 'complete'
        ? [...prev.complete, assignment]
        : prev.complete
      const newIncomplete = result === 'incomplete'
        ? [...prev.incomplete, assignment]
        : removeFrom(prev.incomplete)
      return {
        ...prev,
        submitted: removeFrom(prev.submitted),
        incomplete: newIncomplete,
        complete: newComplete,
      }
    })
    setGrading(prev => ({ ...prev, [assignment.id]: false }))
  }

  const categories: { key: StatCategory; items: CategorizedAssignment[] }[] = [
    { key: 'missing',    items: lists.missing },
    { key: 'submitted',  items: lists.submitted },
    { key: 'incomplete', items: lists.incomplete },
    { key: 'complete',   items: lists.complete },
    { key: 'extended',   items: lists.extended },
  ]

  const activeItems = activeCategory ? (categories.find(c => c.key === activeCategory)?.items ?? []) : []

  const hasAccommodation = accommodation && (accommodation.cameraOff || accommodation.notes)

  return (
    <div className="flex flex-col gap-8">

      {/* ── Student header ── */}
      <div className="bg-surface rounded-2xl border border-border p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <UserAvatar name={student.name} avatarUrl={student.avatarUrl} size="lg" />
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-dark-text">
                {student.name || '(no name)'}
              </h1>
              <p className="text-sm text-muted-text mt-0.5">{student.email}</p>
            </div>
          </div>
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full capitalize shrink-0 ${
            student.role === 'instructor' ? 'bg-purple-100 text-purple-700' :
            student.role === 'admin'      ? 'bg-orange-100 text-orange-700' :
                                            'bg-teal-light text-teal-primary'
          }`}>
            {student.role}
          </span>
        </div>

        <div className="flex flex-col gap-2.5 text-sm border-t border-border pt-4">
          <div className="flex items-start gap-3">
            <span className="text-muted-text shrink-0 w-28">Last login</span>
            <span className="text-dark-text">
              {lastSignInAt ? formatDateTime(lastSignInAt) : <span className="text-muted-text italic">Never logged in</span>}
            </span>
          </div>

          <div className="flex items-start gap-3">
            <span className="text-muted-text shrink-0 w-28">Accommodations</span>
            <div className="flex items-center gap-2 flex-wrap">
              {!hasAccommodation ? (
                <span className="text-muted-text italic">None</span>
              ) : (
                <>
                  {accommodation?.cameraOff && (
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full border status-camera-badge">
                      Camera off
                    </span>
                  )}
                  {accommodation?.notes && (
                    <HtmlContent html={accommodation.notes} className="text-dark-text text-sm [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_strong]:font-semibold" />
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="text-muted-text shrink-0 w-28">Progress</span>
            <span className="text-dark-text">
              {lists.complete.length} / {totalPublished} complete
            </span>
          </div>
        </div>
      </div>

      {/* ── Readiness score + notes + escalation history (always shown so staff can leave notes before a first score) ── */}
        <>
        <HowThisWorksSection audience="staff" />
        <div className="bg-surface rounded-2xl border border-border p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-muted-text uppercase tracking-wide">Weekly Readiness</h2>
            {(() => {
              const latest = readinessHistory[readinessHistory.length - 1]
              return latest?.score != null ? (
                <div className="flex items-center gap-2">
                  <span className="text-lg font-bold" style={{ color: '#6D2B5E' }}>{latest.score.toFixed(1)}<span className="text-xs text-muted-text font-normal">/5</span></span>
                  <ReadinessZoneBadge zone={latest.zone} />
                </div>
              ) : null
            })()}
          </div>
          <PriorCourseMissingNote prior={priorCourseMissing} href={`/instructor/courses/${priorCourseMissing?.courseId}/roster/${student.id}`} />
          {readinessHistory.length > 0
            ? <ReadinessTrendChart history={readinessHistory} />
            : <p className="text-sm text-muted-text py-2">Not scored yet.</p>}

          <div className="mt-4">
            <ReadinessNotesSection studentId={student.id} courseId={courseId} events={escalationHistory} />
          </div>
        </div>
        </>

      {/* ── Stat cards ── */}
      <div>
        <h2 className="text-sm font-semibold text-muted-text uppercase tracking-wide mb-3">Breakdown</h2>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3">
          {categories.map(({ key, items }) => {
            const cfg = STAT_CONFIG[key]
            const isActive = activeCategory === key
            const isEmpty = items.length === 0
            return (
              <button
                key={key}
                type="button"
                onClick={() => !isEmpty && setActiveCategory(isActive ? null : key)}
                disabled={isEmpty}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 sm:p-4 transition-all ${
                  isEmpty
                    ? 'bg-surface border-border opacity-40 cursor-default'
                    : isActive
                      ? `${cfg.cardClass} ring-2 ${cfg.ringColor} shadow-sm`
                      : `${cfg.cardClass} hover:shadow-sm hover:scale-[1.02] cursor-pointer`
                }`}
              >
                <span className={`text-2xl font-bold leading-none ${isEmpty ? 'text-muted-text' : ''}`}>
                  {items.length}
                </span>
                <span className={`text-xs font-medium text-center leading-tight ${isEmpty ? 'text-muted-text' : ''}`}>
                  {cfg.label}
                </span>
              </button>
            )
          })}
        </div>

        {/* Expanded assignment list */}
        {activeCategory && (
          <div className="mt-3 border border-border rounded-xl overflow-hidden">
            <div className={`px-4 py-2 text-xs font-semibold uppercase tracking-wide border-b border-border ${STAT_CONFIG[activeCategory].cardClass}`}>
              {STAT_CONFIG[activeCategory].label} — {activeItems.length} assignment{activeItems.length !== 1 ? 's' : ''}
              {(activeCategory === 'submitted' || activeCategory === 'incomplete') && activeItems.length > 0 && (
                <span className="ml-2 normal-case font-normal text-muted-text">— click to grade inline</span>
              )}
            </div>

            {activeItems.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted-text text-center">None in this category.</p>
            ) : (
              <ul className="divide-y divide-border">
                {activeItems.map(a => {
                  const isGrading = grading[a.id]
                  const isQuiz = a.type === 'quiz'
                  const canSpeedGrade = !isQuiz && (activeCategory === 'submitted' || activeCategory === 'incomplete') && a.submissionId
                  const commentsKey = `cat:${a.id}`
                  const hasComments = !isQuiz && !!a.submissionId && (a.commentCount ?? 0) > 0
                  return (
                    <li key={a.id} className="bg-background hover:bg-surface transition-colors">
                      <div className="flex items-center gap-3 px-4 py-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-medium text-dark-text">{a.title}</p>
                            {isQuiz && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-light text-purple-primary">Quiz</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className="text-xs text-muted-text">
                              {a.moduleTitle}{a.weekNumber != null ? ` · Week ${a.weekNumber}` : ''}
                            </span>
                            {a.due_date && (
                              <span className="text-xs text-muted-text">· {a.extendedTo ? 'Was due' : 'Due'} {formatDueDateWithTime(a.due_date)}</span>
                            )}
                            {a.extendedTo && (
                              <span
                                className="text-xs font-medium px-1.5 py-0.5 rounded-full border status-extended-card"
                                title={`Extended to ${formatDueDateWithTime(a.extendedTo)}`}
                              >
                                {activeCategory === 'extended' ? `Extended to ${formatDueDateWithTime(a.extendedTo)}` : 'Extended'}
                              </span>
                            )}
                            {a.isLate && (
                              <span className="text-xs font-medium px-1.5 py-0.5 rounded-full border status-late-badge">
                                Late
                              </span>
                            )}
                            {isQuiz && a.score != null && (
                              <span className="text-xs font-semibold text-teal-primary">{Math.round(a.score)}%</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {hasComments && (
                            <CommentsToggle count={a.commentCount ?? 0} open={openComments.has(commentsKey)} onToggle={() => toggleComments(commentsKey)} />
                          )}
                          {canSpeedGrade && activeCategory === 'submitted' && (
                            <button
                              type="button"
                              disabled={isGrading}
                              onClick={() => grade(a, 'incomplete')}
                              className="text-xs font-semibold px-3 py-1.5 rounded-lg border status-revision-btn disabled:opacity-50 transition-colors"
                            >
                              {isGrading ? '…' : '✗ Revision'}
                            </button>
                          )}
                          {isQuiz ? (
                            <Link
                              href={`/instructor/courses/${courseId}/quiz-submissions`}
                              className="text-xs font-medium text-teal-primary hover:underline"
                            >
                              View →
                            </Link>
                          ) : (
                            <Link
                              href={
                                activeCategory === 'missing' || activeCategory === 'extended'
                                  ? `/instructor/courses/${courseId}/assignments/${a.id}`
                                  : `/instructor/courses/${courseId}/assignments/${a.id}/submissions/${student.id}`
                              }
                              className="text-xs font-medium text-teal-primary hover:underline"
                            >
                              {canSpeedGrade ? 'View' : activeCategory === 'missing' || activeCategory === 'extended' ? 'View →' : 'Grade →'}
                            </Link>
                          )}
                        </div>
                      </div>
                      {hasComments && openComments.has(commentsKey) && (
                        <CommentsPreview submissionId={a.submissionId!} courseId={courseId} />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        {/* Late submissions accordion */}
        {late.length > 0 && (
          <div className="mt-4 border border-border rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setLateOpen(o => !o)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 status-late-card text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              <span>{late.length} Late Submission{late.length !== 1 ? 's' : ''}</span>
              <span className="text-muted-text text-xs font-normal">{lateOpen ? '▲ Hide' : '▼ Show'}</span>
            </button>

            {lateOpen && (
              <ul className="divide-y divide-border">
                {late.map(a => {
                  const isQuiz = a.type === 'quiz'
                  const statusLabel = a.lateCurrentStatus ? LATE_STATUS_LABEL[a.lateCurrentStatus] : null
                  const statusClass = a.lateCurrentStatus ? LATE_STATUS_CLASS[a.lateCurrentStatus] : ''
                  const commentsKey = `late:${a.id}`
                  const hasComments = !isQuiz && !!a.submissionId && (a.commentCount ?? 0) > 0
                  return (
                    <li key={a.id} className="bg-background hover:bg-surface transition-colors">
                      <div className="flex items-center gap-3 px-4 py-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-medium text-dark-text">{a.title}</p>
                            {isQuiz && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-light text-purple-primary">Quiz</span>
                            )}
                            {statusLabel && (
                              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${statusClass}`}>
                                {statusLabel}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className="text-xs text-muted-text">
                              {a.moduleTitle}{a.weekNumber != null ? ` · Week ${a.weekNumber}` : ''}
                            </span>
                            {a.due_date && (
                              <span className="text-xs text-muted-text">· {a.extendedTo ? 'Was due' : 'Due'} {formatDueDateWithTime(a.due_date)}</span>
                            )}
                            {a.extendedTo && (
                              <span
                                className="text-xs font-medium px-1.5 py-0.5 rounded-full border status-extended-card"
                                title={`Extended to ${formatDueDateWithTime(a.extendedTo)}`}
                              >
                                Extended
                              </span>
                            )}
                            {isQuiz && a.score != null && (
                              <span className="text-xs font-semibold text-teal-primary">{Math.round(a.score)}%</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {hasComments && (
                            <CommentsToggle count={a.commentCount ?? 0} open={openComments.has(commentsKey)} onToggle={() => toggleComments(commentsKey)} />
                          )}
                          {isQuiz ? (
                            <Link
                              href={`/instructor/courses/${courseId}/quiz-submissions`}
                              className="text-xs font-medium text-teal-primary hover:underline"
                            >
                              View →
                            </Link>
                          ) : (
                            <Link
                              href={`/instructor/courses/${courseId}/assignments/${a.id}/submissions/${student.id}`}
                              className="text-xs font-medium text-teal-primary hover:underline"
                            >
                              View →
                            </Link>
                          )}
                        </div>
                      </div>
                      {hasComments && openComments.has(commentsKey) && (
                        <CommentsPreview submissionId={a.submissionId!} courseId={courseId} />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </div>

    </div>
  )
}
