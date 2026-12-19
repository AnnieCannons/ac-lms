import { describe, it, expect } from 'vitest'
import {
  applyStepChange, furthestStep, summarizeTerm, termOptions, parseTermKey, termKey, formatTerm, searchStudents, groupByStudent,
  type ApprenticeshipMatch, type MatchingCompany, type MatchSteps,
} from '@/lib/apprenticeship-matching'

const none: MatchSteps = { shared: false, interviewed: false, placed: false }

const match = (overrides: Partial<ApprenticeshipMatch> = {}): ApprenticeshipMatch => ({
  id: 'm1', partnerId: 'p1', studentId: 's1', studentName: 'Ana', studentEmail: 'ana@example.com',
  term: 'may', year: 2027, notes: null, ...none, ...overrides,
})

describe('applyStepChange', () => {
  it('ticks earlier steps when a later one is ticked', () => {
    expect(applyStepChange(none, 'placed', true)).toEqual({ shared: true, interviewed: true, placed: true })
    expect(applyStepChange(none, 'interviewed', true)).toEqual({ shared: true, interviewed: true, placed: false })
  })

  it('unticks later steps when an earlier one is unticked', () => {
    const all = { shared: true, interviewed: true, placed: true }
    expect(applyStepChange(all, 'shared', false)).toEqual(none)
    expect(applyStepChange(all, 'placed', false)).toEqual({ shared: true, interviewed: true, placed: false })
  })
})

describe('furthestStep', () => {
  it('is null when only tagged, otherwise the last ticked step', () => {
    expect(furthestStep(none)).toBeNull()
    expect(furthestStep({ shared: true, interviewed: true, placed: false })).toBe('interviewed')
  })
})

describe('summarizeTerm', () => {
  const companies: MatchingCompany[] = [
    { partnerId: 'p1', partnerName: 'Acme', seats: 2 },
    { partnerId: 'p2', partnerName: 'Beta', seats: 1 },
    { partnerId: 'p3', partnerName: 'Gone', seats: null },
  ]

  it('counts seats and confirmed companies, skipping ones no longer confirmed', () => {
    const summary = summarizeTerm(companies, [])
    expect(summary.companies).toBe(2)
    expect(summary.seats).toBe(3)
    expect(summary.tagged).toBe(0)
  })

  it('counts distinct students and flags anyone placed twice', () => {
    const summary = summarizeTerm(companies, [
      match({ id: 'a', partnerId: 'p1', studentId: 's1', shared: true, interviewed: true, placed: true }),
      match({ id: 'b', partnerId: 'p2', studentId: 's1', shared: true, interviewed: true, placed: true }),
      match({ id: 'c', partnerId: 'p1', studentId: 's2', shared: true }),
    ])
    expect(summary.tagged).toBe(3)
    expect(summary.students).toBe(2)
    expect(summary.shared).toBe(3)
    expect(summary.placed).toBe(2)
    expect(summary.placedTwice).toEqual(['s1'])
  })
})

describe('terms', () => {
  it('lists known terms plus the upcoming one, newest first, without duplicates', () => {
    const options = termOptions([{ term: 'may', year: 2026 }, { term: 'may', year: 2026 }, { term: 'september', year: 2026 }], '2026-12-19')
    expect(options.map(formatTerm)).toEqual(['January 2027', 'September 2026', 'May 2026'])
  })

  it('round-trips term keys and rejects junk', () => {
    expect(parseTermKey(termKey({ term: 'september', year: 2027 }))).toEqual({ term: 'september', year: 2027 })
    expect(parseTermKey('march-2027')).toBeNull()
    expect(parseTermKey('may-1999')).toBeNull()
    expect(parseTermKey(undefined)).toBeNull()
  })
})

describe('searchStudents', () => {
  const students = [
    { id: 's1', name: 'Ana Lopez', email: 'ana@example.com' },
    { id: 's2', name: 'Bea Kim', email: 'bkim@example.com' },
  ]

  it('matches name or email, ignoring case and excluded students', () => {
    expect(searchStudents(students, 'KIM', new Set()).map(s => s.id)).toEqual(['s2'])
    expect(searchStudents(students, 'example', new Set(['s1'])).map(s => s.id)).toEqual(['s2'])
    expect(searchStudents(students, '  ', new Set())).toEqual([])
  })
})

describe('groupByStudent', () => {
  it('groups each student’s companies together, students alphabetical', () => {
    const groups = groupByStudent([
      match({ id: 'a', studentId: 's2', studentName: 'Zoe', partnerId: 'p1' }),
      match({ id: 'b', studentId: 's1', studentName: 'Ana', partnerId: 'p1' }),
      match({ id: 'c', studentId: 's2', studentName: 'Zoe', partnerId: 'p2' }),
    ])
    expect(groups.map(g => g.studentName)).toEqual(['Ana', 'Zoe'])
    expect(groups[1].matches.map(m => m.partnerId)).toEqual(['p1', 'p2'])
  })
})
