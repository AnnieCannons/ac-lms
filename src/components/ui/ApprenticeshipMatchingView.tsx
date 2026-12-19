'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  addApprenticeshipMatch, setApprenticeshipMatchStep, updateApprenticeshipMatchNotes, deleteApprenticeshipMatch,
} from '@/lib/apprenticeship-matching-actions'
import {
  applyStepChange, countMatches, formatTerm, furthestStep, groupByStudent, searchStudents, summarizeTerm, termKey,
  MATCH_STEPS, MATCH_STEP_LABELS, MATCH_NOTES_MAX_LENGTH,
  type ApprenticeshipMatch, type MatchingCompany, type MatchingStudent, type MatchStep, type StudentMatches, type TermRef,
} from '@/lib/apprenticeship-matching'

export type MatchingViewMode = 'companies' | 'students'

const VIEW_MODES: { id: MatchingViewMode; label: string }[] = [
  { id: 'companies', label: 'By company' },
  { id: 'students', label: 'By student' },
]

const STEP_BADGE: Record<MatchStep | 'tagged', string> = {
  tagged: 'bg-gray-100 text-gray-700',
  shared: 'bg-blue-100 text-blue-800',
  interviewed: 'bg-purple-100 text-purple-800',
  placed: 'bg-green-100 text-green-800',
}

export default function ApprenticeshipMatchingView({ selected, terms, companies, initialMatches, students, initialView }: {
  initialView: MatchingViewMode
  selected: TermRef
  terms: TermRef[]
  companies: MatchingCompany[]
  initialMatches: ApprenticeshipMatch[]
  students: MatchingStudent[]
}) {
  const router = useRouter()
  const [matches, setMatches] = useState(initialMatches)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<MatchingViewMode>(initialView)

  function selectView(next: MatchingViewMode) {
    setView(next)
    const url = new URL(window.location.href)
    if (next === 'companies') url.searchParams.delete('view')
    else url.searchParams.set('view', next)
    window.history.replaceState(null, '', url)
  }

  const summary = summarizeTerm(companies, matches)
  const companyNames = useMemo(() => new Map(companies.map(c => [c.partnerId, c.partnerName])), [companies])

  async function addMatch(partnerId: string, student: MatchingStudent) {
    setError(null)
    const result = await addApprenticeshipMatch({ ...selected, partnerId, studentId: student.id })
    if (result.error || !result.match) return setError(result.error ?? 'Couldn’t tag the student')
    const added = result.match
    setMatches(ms => [...ms, added])
  }

  async function toggleStep(match: ApprenticeshipMatch, step: MatchStep, value: boolean) {
    setError(null)
    const previous = matches
    setMatches(ms => ms.map(m => m.id === match.id ? { ...m, ...applyStepChange(m, step, value) } : m))
    const result = await setApprenticeshipMatchStep(match.id, step, value)
    if (result.error || !result.match) {
      setMatches(previous)
      setError(result.error ?? 'Couldn’t save the change')
    }
  }

  async function saveNotes(match: ApprenticeshipMatch, notes: string) {
    if ((match.notes ?? '') === notes.trim()) return
    setError(null)
    const result = await updateApprenticeshipMatchNotes(match.id, notes)
    if (result.error) return setError(result.error)
    setMatches(ms => ms.map(m => m.id === match.id ? { ...m, notes: notes.trim() || null } : m))
  }

  async function removeMatch(match: ApprenticeshipMatch) {
    if (!confirm(`Remove ${match.studentName} from ${companyNames.get(match.partnerId) ?? 'this company'} for ${formatTerm(selected)}?`)) return
    setError(null)
    const previous = matches
    setMatches(ms => ms.filter(m => m.id !== match.id))
    const result = await deleteApprenticeshipMatch(match.id)
    if (result.error) {
      setMatches(previous)
      setError(result.error)
    }
  }

  const placedTwiceNames = summary.placedTwice
    .map(id => matches.find(m => m.studentId === id)?.studentName)
    .filter(Boolean)

  const kpis = [
    { label: 'Confirmed companies', value: summary.companies, detail: `${summary.seats} apprentice seat${summary.seats === 1 ? '' : 's'}`, accent: 'border-teal-300' },
    { label: 'Students tagged', value: summary.students, detail: `${summary.tagged} match${summary.tagged === 1 ? '' : 'es'}`, accent: 'border-gray-300' },
    { label: 'Shared', value: summary.shared, detail: null, accent: 'border-blue-300' },
    { label: 'Interviewed', value: summary.interviewed, detail: null, accent: 'border-purple-300' },
    { label: 'Placed', value: summary.placed, detail: summary.seats > 0 ? `of ${summary.seats} seats` : null, accent: 'border-green-300' },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end gap-3 flex-wrap">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-text">
          Term
          <select
            value={termKey(selected)}
            onChange={e => router.push(`/instructor/partnerships/matching?term=${e.target.value}${view === 'students' ? '&view=students' : ''}`)}
            className="px-3 py-2 rounded-lg border border-border bg-surface text-sm text-dark-text"
          >
            {terms.map(t => <option key={termKey(t)} value={termKey(t)}>{formatTerm(t)}</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-text pb-2">
          Companies appear here once they have apprentices confirmed for the term on the{' '}
          <Link href="/instructor/partnerships/pipeline" className="text-teal-primary hover:underline">Sales Pipeline</Link>.
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <section aria-label={`${formatTerm(selected)} summary`} className="rounded-xl border border-border bg-surface p-5">
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {kpis.map(k => (
            <div key={k.label} className={`rounded-lg bg-background px-4 py-3 border-l-4 ${k.accent}`}>
              <dt className="text-xs text-muted-text">{k.label}</dt>
              <dd className="text-2xl font-bold text-dark-text">{k.value}</dd>
              {k.detail && <dd className="text-xs text-muted-text mt-0.5">{k.detail}</dd>}
            </div>
          ))}
        </dl>
        {placedTwiceNames.length > 0 && (
          <p className="text-xs text-amber-800 mt-3">
            Marked placed with more than one company: {placedTwiceNames.join(', ')}
          </p>
        )}
      </section>

      <div role="tablist" aria-label="Group matches" className="flex gap-1 border-b border-border">
        {VIEW_MODES.map(m => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={view === m.id}
            onClick={() => selectView(m.id)}
            className={`px-4 py-2 text-sm -mb-px border-b-2 transition-colors ${
              view === m.id
                ? 'border-teal-primary text-teal-primary font-medium'
                : 'border-transparent text-muted-text hover:text-dark-text'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {view === 'students' ? (
        <StudentsView
          groups={groupByStudent(matches)}
          companies={companies}
          companyNames={companyNames}
          onAdd={(partnerId, student) => addMatch(partnerId, student)}
          onToggle={toggleStep}
          onNotes={saveNotes}
          onRemove={removeMatch}
        />
      ) : companies.length === 0 ? (
        <p className="text-sm text-muted-text">
          No companies are confirmed for {formatTerm(selected)} yet. Add apprentices for this term to a company on the Sales Pipeline, and it will show up here.
        </p>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {companies.map(company => (
            <CompanyCard
              key={company.partnerId}
              company={company}
              matches={matches.filter(m => m.partnerId === company.partnerId)}
              allMatches={matches}
              companyNames={companyNames}
              students={students}
              onAdd={student => addMatch(company.partnerId, student)}
              onToggle={toggleStep}
              onNotes={saveNotes}
              onRemove={removeMatch}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function CompanyCard({ company, matches, allMatches, companyNames, students, onAdd, onToggle, onNotes, onRemove }: {
  company: MatchingCompany
  matches: ApprenticeshipMatch[]
  allMatches: ApprenticeshipMatch[]
  companyNames: Map<string, string>
  students: MatchingStudent[]
  onAdd: (student: MatchingStudent) => Promise<void>
  onToggle: (match: ApprenticeshipMatch, step: MatchStep, value: boolean) => void
  onNotes: (match: ApprenticeshipMatch, notes: string) => void
  onRemove: (match: ApprenticeshipMatch) => void
}) {
  const counts = countMatches(matches)
  const headingId = `company-${company.partnerId}`

  return (
    <section aria-labelledby={headingId} className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-semibold text-dark-text">
            <Link href={`/instructor/partnerships/${company.partnerId}`} className="hover:underline">{company.partnerName}</Link>
          </h2>
          <p className="text-xs text-muted-text mt-0.5">
            {company.seats != null
              ? `${counts.placed} of ${company.seats} seat${company.seats === 1 ? '' : 's'} placed`
              : 'No longer confirmed for this term on the Sales Pipeline'}
            {' · '}{counts.tagged} tagged · {counts.shared} shared · {counts.interviewed} interviewed
          </p>
        </div>
        {company.seats != null && counts.placed > company.seats && (
          <span className="text-xs font-medium text-amber-800 bg-amber-50 rounded px-2 py-0.5 shrink-0">More placed than seats</span>
        )}
      </div>

      {matches.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-text text-left">
              <th scope="col" className="font-medium py-1">Student</th>
              {MATCH_STEPS.map(step => (
                <th key={step} scope="col" className="font-medium py-1 text-center w-20">{MATCH_STEP_LABELS[step]}</th>
              ))}
              <th scope="col" className="w-8"><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {matches.map(match => (
              <MatchRow
                key={match.id}
                match={match}
                name={match.studentName}
                rowLabel={match.studentName}
                otherCompanies={allMatches
                  .filter(m => m.studentId === match.studentId && m.partnerId !== match.partnerId)
                  .map(m => `${companyNames.get(m.partnerId) ?? 'another company'}${m.placed ? ' (placed)' : ''}`)}
                onToggle={onToggle}
                onNotes={onNotes}
                onRemove={onRemove}
              />
            ))}
          </tbody>
        </table>
      )}

      <StudentPicker
        label={`Tag a student with ${company.partnerName}`}
        students={students}
        exclude={new Set(matches.map(m => m.studentId))}
        onPick={onAdd}
      />
    </section>
  )
}

function MatchRow({ match, name, rowLabel, otherCompanies = [], onToggle, onNotes, onRemove }: {
  match: ApprenticeshipMatch
  /** What the row is about: the student on a company card, the company on a student card. */
  name: string
  /** Names the row for screen readers, e.g. "Ana at Acme". */
  rowLabel: string
  otherCompanies?: string[]
  onToggle: (match: ApprenticeshipMatch, step: MatchStep, value: boolean) => void
  onNotes: (match: ApprenticeshipMatch, notes: string) => void
  onRemove: (match: ApprenticeshipMatch) => void
}) {
  const [showNotes, setShowNotes] = useState(Boolean(match.notes))
  const step = furthestStep(match) ?? 'tagged'

  return (
    <>
      <tr className="border-t border-border align-top">
        <td className="py-2 pr-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-dark-text">{name}</span>
            <span className={`text-[11px] rounded px-1.5 py-0.5 ${STEP_BADGE[step]}`}>
              {step === 'tagged' ? 'Tagged' : MATCH_STEP_LABELS[step]}
            </span>
          </div>
          {otherCompanies.length > 0 && (
            <p className="text-xs text-muted-text mt-0.5">Also with {otherCompanies.join(', ')}</p>
          )}
          <button
            type="button"
            onClick={() => setShowNotes(s => !s)}
            className="text-xs text-teal-primary hover:underline mt-0.5"
            aria-expanded={showNotes}
          >
            {showNotes ? 'Hide notes' : match.notes ? 'Notes' : 'Add notes'}
          </button>
        </td>
        {MATCH_STEPS.map(s => (
          <td key={s} className="py-2 text-center">
            <input
              type="checkbox"
              checked={match[s]}
              onChange={e => onToggle(match, s, e.target.checked)}
              aria-label={`${rowLabel}: ${MATCH_STEP_LABELS[s]}`}
              className="w-4 h-4 accent-teal-600 cursor-pointer"
            />
          </td>
        ))}
        <td className="py-2 text-right">
          <button
            type="button"
            onClick={() => onRemove(match)}
            aria-label={`Remove ${rowLabel}`}
            className="p-1 rounded text-muted-text hover:text-red-700 hover:bg-red-50"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </td>
      </tr>
      {showNotes && (
        <tr>
          <td colSpan={MATCH_STEPS.length + 2} className="pb-2">
            <textarea
              defaultValue={match.notes ?? ''}
              onBlur={e => onNotes(match, e.target.value)}
              maxLength={MATCH_NOTES_MAX_LENGTH}
              rows={2}
              aria-label={`Notes for ${rowLabel}`}
              placeholder="Interview date, feedback, next steps…"
              className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-sm text-dark-text"
            />
          </td>
        </tr>
      )}
    </>
  )
}

function StudentPicker({ label, students, exclude, onPick }: {
  label: string
  students: MatchingStudent[]
  exclude: Set<string>
  onPick: (student: MatchingStudent) => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const results = searchStudents(students, query, exclude)

  async function pick(student: MatchingStudent) {
    setBusy(true)
    await onPick(student)
    setBusy(false)
    setQuery('')
  }

  return (
    <div className="relative">
      <input
        type="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        disabled={busy}
        aria-label={label}
        placeholder="+ Tag a student (search by name or email)"
        className="w-full px-3 py-1.5 rounded-lg border border-dashed border-border bg-background text-sm text-dark-text placeholder:text-muted-text"
      />
      {query.trim() && (
        <ul className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg max-h-64 overflow-y-auto">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-text">No matching students</li>
          ) : results.map(s => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => pick(s)}
                disabled={busy}
                className="w-full text-left px-3 py-2 text-sm hover:bg-background"
              >
                <span className="text-dark-text">{s.name}</span>
                <span className="text-xs text-muted-text ml-2">{s.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function StudentsView({ groups, companies, companyNames, onAdd, onToggle, onNotes, onRemove }: {
  groups: StudentMatches[]
  companies: MatchingCompany[]
  companyNames: Map<string, string>
  onAdd: (partnerId: string, student: MatchingStudent) => Promise<void>
  onToggle: (match: ApprenticeshipMatch, step: MatchStep, value: boolean) => void
  onNotes: (match: ApprenticeshipMatch, notes: string) => void
  onRemove: (match: ApprenticeshipMatch) => void
}) {
  if (groups.length === 0) {
    return (
      <p className="text-sm text-muted-text">
        No students are tagged for this term yet. Tag students from a company in the By company view.
      </p>
    )
  }
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {groups.map(group => (
        <StudentCard
          key={group.studentId}
          group={group}
          companies={companies}
          companyNames={companyNames}
          onAdd={onAdd}
          onToggle={onToggle}
          onNotes={onNotes}
          onRemove={onRemove}
        />
      ))}
    </div>
  )
}

function StudentCard({ group, companies, companyNames, onAdd, onToggle, onNotes, onRemove }: {
  group: StudentMatches
  companies: MatchingCompany[]
  companyNames: Map<string, string>
  onAdd: (partnerId: string, student: MatchingStudent) => Promise<void>
  onToggle: (match: ApprenticeshipMatch, step: MatchStep, value: boolean) => void
  onNotes: (match: ApprenticeshipMatch, notes: string) => void
  onRemove: (match: ApprenticeshipMatch) => void
}) {
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const headingId = `student-${group.studentId}`
  const companyName = (id: string) => companyNames.get(id) ?? 'Unknown company'
  const sharedWith = group.matches.filter(m => m.shared).map(m => companyName(m.partnerId))
  const taggedIds = new Set(group.matches.map(m => m.partnerId))
  const available = companies.filter(c => c.seats != null && !taggedIds.has(c.partnerId))

  async function add() {
    if (!adding) return
    setBusy(true)
    await onAdd(adding, { id: group.studentId, name: group.studentName, email: group.studentEmail })
    setBusy(false)
    setAdding('')
  }

  return (
    <section aria-labelledby={headingId} className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-3">
      <div>
        <h2 id={headingId} className="font-semibold text-dark-text">{group.studentName}</h2>
        {group.studentEmail && <p className="text-xs text-muted-text">{group.studentEmail}</p>}
        <p className="text-xs text-dark-text mt-1">
          {sharedWith.length > 0
            ? <>Information shared with <strong>{sharedWith.join(', ')}</strong></>
            : <span className="text-muted-text">Not shared with any company yet</span>}
        </p>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-text text-left">
            <th scope="col" className="font-medium py-1">Company</th>
            {MATCH_STEPS.map(step => (
              <th key={step} scope="col" className="font-medium py-1 text-center w-20">{MATCH_STEP_LABELS[step]}</th>
            ))}
            <th scope="col" className="w-8"><span className="sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {group.matches.map(match => (
            <MatchRow
              key={match.id}
              match={match}
              name={companyName(match.partnerId)}
              rowLabel={`${group.studentName} at ${companyName(match.partnerId)}`}
              onToggle={onToggle}
              onNotes={onNotes}
              onRemove={onRemove}
            />
          ))}
        </tbody>
      </table>

      {available.length > 0 && (
        <div className="flex gap-2">
          <select
            value={adding}
            onChange={e => setAdding(e.target.value)}
            disabled={busy}
            aria-label={`Tag ${group.studentName} with another company`}
            className="flex-1 px-3 py-1.5 rounded-lg border border-dashed border-border bg-background text-sm text-dark-text"
          >
            <option value="">+ Tag with another company…</option>
            {available.map(c => <option key={c.partnerId} value={c.partnerId}>{c.partnerName}</option>)}
          </select>
          <button
            type="button"
            onClick={add}
            disabled={!adding || busy}
            className="px-3 py-1.5 rounded-lg bg-teal-primary text-white text-sm font-medium disabled:opacity-50"
          >
            Add
          </button>
        </div>
      )}
    </section>
  )
}
