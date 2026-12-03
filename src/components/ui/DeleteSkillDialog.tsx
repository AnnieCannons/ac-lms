'use client'

import { useEffect, useId, useState } from 'react'
import Modal from '@/components/ui/Modal'
import { getSkillUsage, deleteSkill, type ConfidenceSkill, type SkillUsage } from '@/lib/skill-actions'

const SHOWN_ASSIGNMENTS = 8

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// Confirms deleting a confidence skill. What it can do depends on where the skill is used, which the server
// reports and checks again on delete: a skill students have rated can't be deleted (it would erase their ratings
// and goals), and a skill tagged on assignments is removed from them, or swapped for another skill on them.
export default function DeleteSkillDialog({ skill, otherSkills, onClose, onDeleted }: {
  skill: ConfidenceSkill
  // Every other skill, for "use this one instead".
  otherSkills: ConfidenceSkill[]
  onClose: () => void
  onDeleted: (skillId: string) => void
}) {
  const selectId = useId()
  const [usage, setUsage] = useState<SkillUsage | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [replacement, setReplacement] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    getSkillUsage(skill.id).then(({ error: err, usage: u }) => {
      if (cancelled) return
      if (err || !u) setLoadError(err ?? "We couldn't check where this skill is used.")
      else setUsage(u)
    })
    return () => { cancelled = true }
  }, [skill.id])

  async function confirm() {
    if (busy) return
    setBusy(true)
    setError(null)
    const { error: err } = await deleteSkill(skill.id, replacement || null)
    setBusy(false)
    if (err) { setError(err); return }
    onDeleted(skill.id)
  }

  const closeButton = (label: string) => (
    <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-text hover:text-dark-text">
      {label}
    </button>
  )

  let body: React.ReactNode
  let canDelete = false

  if (loadError) {
    body = <p role="alert" className="alert-error rounded-lg p-3 text-sm">{loadError}</p>
  } else if (!usage) {
    body = <p className="text-sm text-muted-text">Checking where &ldquo;{skill.name}&rdquo; is used&hellip;</p>
  } else if (usage.inUse) {
    body = (
      <div className="flex flex-col gap-2 text-sm text-dark-text">
        <p>
          {usage.studentCount > 0
            ? `${plural(usage.studentCount, 'student')} ${usage.studentCount === 1 ? 'has' : 'have'} rated this skill, so it can't be deleted. Deleting it would erase their ratings and goals.`
            : "Ratings, goals or answers are saved for this skill, so it can't be deleted."}
        </p>
        <p className="text-muted-text">If the name has a typo or needs changing, you can rename it instead. A rename applies everywhere the skill is used.</p>
      </div>
    )
  } else {
    canDelete = true
    const shown = usage.assignments.slice(0, SHOWN_ASSIGNMENTS)
    const more = usage.assignments.length - shown.length
    const tagged = usage.assignments.length > 0 || usage.trashedAssignments > 0
    body = tagged ? (
      <div className="flex flex-col gap-3 text-sm text-dark-text">
        <p>
          No student has rated this skill. It is tagged on {plural(usage.assignments.length, 'assignment')}
          {usage.trashedAssignments > 0 ? `, and on ${plural(usage.trashedAssignments, 'assignment')} in the trash` : ''}:
        </p>
        {shown.length > 0 && (
          <ul className="list-disc pl-5 text-muted-text">
            {shown.map(a => (
              <li key={a.id}>{a.title}{a.courseName ? ` (${a.courseName})` : ''}</li>
            ))}
            {more > 0 && <li>and {plural(more, 'more assignment')}</li>}
          </ul>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={selectId} className="font-medium">On these assignments, use this skill instead:</label>
          <select
            id={selectId}
            value={replacement}
            onChange={e => setReplacement(e.target.value)}
            disabled={busy}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-primary"
          >
            <option value="">None, just delete this skill</option>
            {otherSkills.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
    ) : (
      <p className="text-sm text-dark-text">This skill isn&apos;t tagged on any assignment and nobody has rated it. It will be deleted for good.</p>
    )
  }

  return (
    <Modal title={`Delete "${skill.name}"?`} onClose={onClose} maxWidth="max-w-md">
      {body}
      {error && <p role="alert" className="alert-error rounded-lg p-3 text-sm">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {/* "Got it", not "Close": the dialog already has a Close button, and two with one name are hard to tell apart. */}
        {closeButton(canDelete ? 'Cancel' : 'Got it')}
        {canDelete && (
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? 'Deleting…' : 'Delete skill'}
          </button>
        )}
      </div>
    </Modal>
  )
}
