'use client'
import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import HtmlContent from './HtmlContent'
import AssignmentEditor from './AssignmentEditor'
import InlineDueDatePicker from './InlineDueDatePicker'
import { formatDueDate } from '@/lib/date-utils'
import AssignmentSeriesPanel from './AssignmentSeriesPanel'
import type { SeriesInfo } from '@/lib/assignment-series-actions'
import { isLive, isScheduled, formatPublishAt } from '@/lib/publish-schedule'

interface ChecklistItem {
  id: string
  text: string
  description: string | null
  order: number
  required: boolean
}

interface Override {
  id: string
  student_id: string
  student_name: string
  due_date: string | null
  excused: boolean
}

interface Assignment {
  id: string
  title: string
  description: string | null
  how_to_turn_in: string | null
  due_date: string | null
  published: boolean
  publish_at?: string | null
  answer_key_url: string | null
  submission_required: boolean
  skill_tags: string[] | null
  is_bonus: boolean
  is_optional: boolean
  series_id?: string | null
  goal_checkoff_label?: string | null
  counts_toward_onboarding?: boolean | null
}

interface Props {
  courseId: string
  assignment: Assignment
  initialChecklist: ChecklistItem[]
  enrolledStudents: { id: string; name: string }[]
  initialOverrides: Override[]
  prevAssignment?: { id: string; title: string } | null
  nextAssignment?: { id: string; title: string } | null
  seriesInfo?: SeriesInfo | null
  /** The course is an Enrollment Readiness course (offers "Counts toward finishing") */
  enrollmentReadiness?: boolean
}

const HTML_CLASSES = `text-sm text-dark-text leading-relaxed
  [&_h2]:font-bold [&_h2]:text-base [&_h2]:mt-4 [&_h2]:mb-2
  [&_h3]:font-semibold [&_h3]:text-sm [&_h3]:mt-3 [&_h3]:mb-1
  [&_p]:mb-2 [&_p:last-child]:mb-0
  [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2
  [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2
  [&_li]:mb-0.5
  [&_a]:text-teal-primary [&_a]:underline
  [&_strong]:font-semibold`

function decodeHtml(str: string) {
  return str.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
}

export default function AssignmentViewEdit({ courseId, assignment: initialAssignment, initialChecklist, enrolledStudents, initialOverrides, prevAssignment, nextAssignment, seriesInfo, enrollmentReadiness = false }: Props) {
  const searchParams = useSearchParams()
  const [editing, setEditing] = useState(searchParams.get('edit') === '1')
  const [assignment, setAssignment] = useState(initialAssignment)
  const [checklist, setChecklist] = useState(initialChecklist)
  const [justSaved, setJustSaved] = useState(false)

  // Previous/Next replace the history entry, so "← Back" (and the browser back
  // button) return to wherever the instructor opened the first assignment from.
  const navBar = (prevAssignment || nextAssignment) && (
    <div className="flex items-center justify-between gap-8 pt-6 mt-6 border-t border-border">
      <div className="w-[45%] min-w-0">
        {prevAssignment && (
          <Link
            replace
            href={`/instructor/courses/${courseId}/assignments/${prevAssignment.id}${editing ? '?edit=1' : ''}`}
            className="group flex flex-col gap-0.5"
          >
            <span className="text-xs text-muted-text group-hover:text-teal-primary transition-colors">← Previous</span>
            <span className="text-sm font-medium text-dark-text group-hover:text-teal-primary transition-colors truncate block">{decodeHtml(prevAssignment.title)}</span>
          </Link>
        )}
      </div>
      <div className="w-[45%] min-w-0 text-right">
        {nextAssignment && (
          <Link
            replace
            href={`/instructor/courses/${courseId}/assignments/${nextAssignment.id}${editing ? '?edit=1' : ''}`}
            className="group flex flex-col gap-0.5 items-end"
          >
            <span className="text-xs text-muted-text group-hover:text-teal-primary transition-colors">Next →</span>
            <span className="text-sm font-medium text-dark-text group-hover:text-teal-primary transition-colors truncate block w-full">{decodeHtml(nextAssignment.title)}</span>
          </Link>
        )}
      </div>
    </div>
  )

  if (editing) {
    return (
      <>
        <AssignmentEditor
          courseId={courseId}
          enrollmentReadiness={enrollmentReadiness}
          assignment={assignment}
          initialChecklist={checklist}
          enrolledStudents={enrolledStudents}
          initialOverrides={initialOverrides}
          onSaved={(updated, updatedChecklist) => {
            if (updated) setAssignment(prev => ({ ...prev, ...updated }))
            if (updatedChecklist) setChecklist(updatedChecklist)
            setEditing(false)
            setJustSaved(true)
          }}
        />
        {navBar}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      {/* Header row */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold text-dark-text">{decodeHtml(assignment.title)}</h1>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full border ${isLive(assignment) ? 'border-teal-primary text-teal-primary' : 'border-border text-muted-text'}`}>
              {isLive(assignment) ? '● Published' : isScheduled(assignment) ? `◔ Goes live ${formatPublishAt(assignment.publish_at!)}` : '○ Draft'}
            </span>
            {assignment.submission_required && (
              <span className="badge-amber text-xs font-medium px-2.5 py-1 rounded-full border">Submission required</span>
            )}
            {assignment.is_bonus && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-purple-primary/40 text-purple-primary bg-purple-light">★ Bonus</span>
            )}
            {assignment.is_optional && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-teal-primary/30 text-teal-primary bg-teal-light">Optional</span>
            )}
            {enrollmentReadiness && assignment.counts_toward_onboarding === false && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-border text-muted-text" title="Students can finish Enrollment Readiness without this one">
                Doesn&apos;t count toward finishing
              </span>
            )}
            {assignment.goal_checkoff_label && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-teal-primary/30 text-teal-primary bg-teal-light" title={assignment.goal_checkoff_label}>
                <span aria-hidden="true">🎯 </span>Goal checkbox
              </span>
            )}
            <InlineDueDatePicker
              assignmentId={assignment.id}
              courseId={courseId}
              dueDate={assignment.due_date}
              onSaved={(d) => setAssignment(prev => ({ ...prev, due_date: d }))}
            />
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            href={`/instructor/courses/${courseId}/assignments/${assignment.id}/submissions`}
            className="text-sm text-muted-text hover:text-teal-primary transition-colors"
          >
            View Submissions →
          </Link>
          <button
            onClick={() => setEditing(true)}
            className="text-sm font-semibold px-4 py-1.5 rounded-full border border-teal-primary text-teal-primary hover:bg-teal-primary hover:[color:var(--color-background)] transition-colors"
          >
            Edit
          </button>
        </div>
      </div>

      {seriesInfo && (
        <AssignmentSeriesPanel
          courseId={courseId}
          assignmentId={assignment.id}
          info={seriesInfo}
          justSaved={justSaved}
          onDismissSaved={() => setJustSaved(false)}
        />
      )}

      {/* Skill tags */}
      {assignment.skill_tags && assignment.skill_tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {assignment.skill_tags.map(tag => (
            <span key={tag} className="text-xs px-2.5 py-1 rounded-full border border-teal-primary bg-teal-primary text-white">{tag}</span>
          ))}
        </div>
      )}

      {/* Student overrides (extensions / excused), read-only — managed in Edit */}
      {initialOverrides.length > 0 && (
        <div className="bg-surface rounded-2xl border border-border p-6">
          <p className="text-xs font-bold text-muted-text uppercase tracking-wide mb-3">
            Extensions &amp; Excused ({initialOverrides.length})
          </p>
          <div className="flex flex-col gap-2">
            {[...initialOverrides].sort((a, b) => a.student_name.localeCompare(b.student_name)).map(o => (
              <div key={o.id} className="flex items-center gap-3 text-sm">
                <span className="font-medium text-dark-text flex-1">{o.student_name}</span>
                {o.excused ? (
                  <span className="badge-amber text-xs font-medium border rounded-full px-2 py-0.5">Excused</span>
                ) : o.due_date ? (
                  <span className="text-xs text-muted-text">Extended to {formatDueDate(o.due_date)}</span>
                ) : (
                  <span className="text-xs text-muted-text">No due date</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Instructions */}
      {assignment.description && (
        <div className="bg-surface rounded-2xl border border-border p-6">
          <p className="text-xs font-bold text-muted-text uppercase tracking-wide mb-3">Instructions</p>
          <HtmlContent html={assignment.description} className={HTML_CLASSES} />
        </div>
      )}

      {/* How to turn in */}
      {assignment.how_to_turn_in && (
        <div className="bg-surface rounded-2xl border border-border p-6">
          <p className="text-xs font-bold text-muted-text uppercase tracking-wide mb-3">How to Turn In</p>
          <HtmlContent html={assignment.how_to_turn_in} className={HTML_CLASSES} />
        </div>
      )}

      {/* Answer key */}
      {assignment.answer_key_url && (
        <div className="flex items-center gap-3 px-4 py-3 badge-amber border rounded-xl">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>
          </svg>
          <a href={assignment.answer_key_url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold hover:underline flex items-center gap-1.5">
            Answer Key
            <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
          </a>
        </div>
      )}

      {/* Checklist */}
      {checklist.length > 0 && (
        <div className="bg-surface rounded-2xl border border-border p-6">
          <p className="text-xs font-bold text-muted-text uppercase tracking-wide mb-4">Grading Checklist</p>
          <div className="flex flex-col gap-3">
            {[...checklist].sort((a, b) => a.order - b.order).map(item => (
              <div key={item.id}>
                <div className="flex items-center gap-2">
                  <span className="text-muted-text shrink-0 text-sm">☐</span>
                  <p className="text-sm font-medium text-dark-text">{item.text}</p>
                  {!item.required && (
                    <span className="badge-amber text-xs font-medium px-1.5 py-0.5 rounded-full border">Bonus</span>
                  )}
                </div>
                {item.description && <p className="pl-5 text-xs text-muted-text mt-0.5">{item.description}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {navBar}
    </div>
  )
}
