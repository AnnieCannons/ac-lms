// Pure rules for the Apprenticeship Matching page (no database access).

import {
  sortPlacements, upcomingPlacementTerm, isPlacementTerm,
  type PlacementTerm,
} from '@/lib/sales-pipeline'

export const MATCH_STEPS = ['shared', 'interviewed', 'placed'] as const

export type MatchStep = (typeof MATCH_STEPS)[number]

export const MATCH_STEP_LABELS: Record<MatchStep, string> = {
  shared: 'Shared',
  interviewed: 'Interviewed',
  placed: 'Placed',
}

export const MATCH_NOTES_MAX_LENGTH = 1000

export interface TermRef {
  term: PlacementTerm
  year: number
}

export type MatchSteps = Record<MatchStep, boolean>

export interface ApprenticeshipMatch extends TermRef, MatchSteps {
  id: string
  partnerId: string
  studentId: string
  studentName: string
  studentEmail: string
  notes: string | null
}

/** A company on the page: confirmed for the term (seats > 0), or holding matches from before it stopped being confirmed. */
export interface MatchingCompany {
  partnerId: string
  partnerName: string
  /** Apprentices confirmed for the term on the Sales Pipeline; null if the company has no placement row for it any more. */
  seats: number | null
}

export interface MatchingStudent {
  id: string
  name: string
  email: string
}

/**
 * Applies a checkbox change, keeping the steps in order: checking a step also checks
 * the ones before it (you can't place someone you never shared), and unchecking one
 * also unchecks the ones after it.
 */
export function applyStepChange(steps: MatchSteps, step: MatchStep, value: boolean): MatchSteps {
  const index = MATCH_STEPS.indexOf(step)
  const next = { ...steps }
  MATCH_STEPS.forEach((s, i) => {
    if (value && i <= index) next[s] = true
    if (!value && i >= index) next[s] = false
  })
  return next
}

/** The furthest step a match has reached, or null if it's only tagged. */
export function furthestStep(steps: MatchSteps): MatchStep | null {
  for (let i = MATCH_STEPS.length - 1; i >= 0; i--) {
    if (steps[MATCH_STEPS[i]]) return MATCH_STEPS[i]
  }
  return null
}

export interface MatchCounts {
  tagged: number
  shared: number
  interviewed: number
  placed: number
}

export function countMatches(matches: MatchSteps[]): MatchCounts {
  return {
    tagged: matches.length,
    shared: matches.filter(m => m.shared).length,
    interviewed: matches.filter(m => m.interviewed).length,
    placed: matches.filter(m => m.placed).length,
  }
}

export interface TermSummary extends MatchCounts {
  companies: number
  seats: number
  /** Distinct students tagged with at least one company. */
  students: number
  /** Students marked placed with more than one company that term. */
  placedTwice: string[]
}

export function summarizeTerm(companies: MatchingCompany[], matches: ApprenticeshipMatch[]): TermSummary {
  const placedBy = new Map<string, number>()
  for (const m of matches) {
    if (m.placed) placedBy.set(m.studentId, (placedBy.get(m.studentId) ?? 0) + 1)
  }
  return {
    ...countMatches(matches),
    companies: companies.filter(c => c.seats != null).length,
    seats: companies.reduce((sum, c) => sum + (c.seats ?? 0), 0),
    students: new Set(matches.map(m => m.studentId)).size,
    placedTwice: [...placedBy].filter(([, n]) => n > 1).map(([id]) => id),
  }
}

/**
 * The terms to offer in the picker: every term with a confirmed company or a match,
 * plus the current/upcoming term, newest first.
 */
export function termOptions(known: TermRef[], today: string): TermRef[] {
  const seen = new Map<string, TermRef>()
  for (const t of [...known, upcomingPlacementTerm(today)]) {
    seen.set(termKey(t), { term: t.term, year: t.year })
  }
  return sortPlacements([...seen.values()]).reverse()
}

export function termKey(t: TermRef): string {
  return `${t.term}-${t.year}`
}

/** Parses "may-2027" (the page's ?term= value); returns null if it isn't one. */
export function parseTermKey(value: string | undefined | null): TermRef | null {
  if (!value) return null
  const match = /^([a-z]+)-(\d{4})$/.exec(value)
  if (!match || !isPlacementTerm(match[1])) return null
  const year = Number(match[2])
  if (year < 2000 || year > 2100) return null
  return { term: match[1], year }
}

/** Full month names for this page; the pipeline's short labels ("Jan") read oddly as a heading. */
export const TERM_NAMES: Record<PlacementTerm, string> = {
  january: 'January',
  may: 'May',
  september: 'September',
}

export function formatTerm(t: TermRef): string {
  return `${TERM_NAMES[t.term]} ${t.year}`
}

/** Case-insensitive name/email search for the "tag a student" picker. */
export function searchStudents(students: MatchingStudent[], query: string, exclude: Set<string>, limit = 8): MatchingStudent[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return students
    .filter(s => !exclude.has(s.id))
    .filter(s => s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q))
    .slice(0, limit)
}

export interface StudentMatches {
  studentId: string
  studentName: string
  studentEmail: string
  matches: ApprenticeshipMatch[]
}

/** Matches grouped per student (alphabetical), each student's companies in the order given. */
export function groupByStudent(matches: ApprenticeshipMatch[]): StudentMatches[] {
  const groups = new Map<string, StudentMatches>()
  for (const m of matches) {
    const group = groups.get(m.studentId)
      ?? { studentId: m.studentId, studentName: m.studentName, studentEmail: m.studentEmail, matches: [] }
    group.matches.push(m)
    groups.set(m.studentId, group)
  }
  return [...groups.values()].sort((a, b) => a.studentName.localeCompare(b.studentName))
}
