import { describe, expect, it } from 'vitest'
import {
  confidenceByGroup, courseworkByGroup, engagementByGroup, groupMeta, keyOfFor,
  matchingByGroup, placementFinished, placementsByGroup, progressionByGroup, sortGroupKeys, stageOf,
  supportByGroup, termForDate, type When,
} from '@/lib/student-outcomes'

const cohort = keyOfFor('cohort')
const year = keyOfFor('year')
const all = keyOfFor('all-time')

describe('groups', () => {
  it('makes keys and labels per tab', () => {
    const w: When = { term: 'may', year: 2026 }
    expect([all(w), cohort(w), year(w), cohort(null)]).toEqual(['all', '2026-may', '2026', 'none'])
    expect(groupMeta('2026-september').label).toBe('September 2026')
    expect(sortGroupKeys(['none', '2026-january', '2026-september', '2025-may'])).toEqual(['2026-september', '2026-january', '2025-may', 'none'])
  })

  it('maps dates to terms', () => {
    expect(termForDate('2026-04-30')).toEqual({ term: 'january', year: 2026 })
    expect(termForDate('2026-05-01T10:00:00Z')).toEqual({ term: 'may', year: 2026 })
    expect(termForDate('2026-12-31')).toEqual({ term: 'september', year: 2026 })
    expect(termForDate(null)).toBeNull()
  })
})

describe('progression', () => {
  it('finds stages by class name', () => {
    expect(stageOf('Enrollment Readiness (2027)')).toBe('readiness')
    expect(stageOf('Backend & AI (Jan 2027)')).toBe('advanced')
    expect(stageOf('Practicum Fall 2026')).toBeNull()
  })

  it('counts students, completions and who went on to a later class', () => {
    const courses = [
      { id: 'tcf', name: 'Tech Career Foundations (Jan 2026)', start_date: '2026-01-12', is_template: false },
      { id: 'itp', name: 'Intro to Programming (Jan 2026)', start_date: '2026-02-09', is_template: false },
      { id: 'old-itp', name: 'Intro to Programming (Sept 2025)', start_date: '2025-10-05', is_template: false },
    ]
    const enrollments = [
      { course_id: 'tcf', user_id: 'a' }, { course_id: 'tcf', user_id: 'b' }, { course_id: 'tcf', user_id: 'c' },
      { course_id: 'itp', user_id: 'a' }, { course_id: 'old-itp', user_id: 'c' },
    ]
    const p = progressionByGroup(courses, enrollments, [{ course_id: 'tcf', user_id: 'a' }], all).get('all')!
    expect(p.tcf).toEqual({ students: 3, completed: 1, wentOn: 1 }) // c's ITP started earlier, so it doesn't count
    expect(p.itp.students).toBe(2)
  })
})

describe('apprenticeships', () => {
  it('only counts finished placements toward the hire rate', () => {
    expect(placementFinished('may', 2026, '2026-08-31')).toBe(false)
    expect(placementFinished('may', 2026, '2026-09-01')).toBe(true)
    expect(placementFinished('september', 2026, '2027-01-01')).toBe(true)
    const p = placementsByGroup([
      { partner_id: 'x', term: 'january', year: 2026, count: 4, converted_count: 2 },
      { partner_id: 'y', term: 'september', year: 2026, count: 3, converted_count: 0 },
    ], '2026-12-19', all).get('all')!
    expect(p).toEqual({ placed: 7, hired: 2, companies: 2, finishedPlaced: 4, finishedHired: 2 })
  })

  it('counts distinct matched students per step', () => {
    const m = matchingByGroup([
      { student_id: 's', partner_id: 'x', term: 'may', year: 2026, shared: true, interviewed: true, placed: false },
      { student_id: 's', partner_id: 'y', term: 'may', year: 2026, shared: true, interviewed: false, placed: true },
    ], cohort).get('2026-may')!
    expect(m).toEqual({ students: 1, companies: 2, shared: 1, interviewed: 1, placed: 1 })
  })
})

describe('coursework', () => {
  it('leaves out drafts and courses that do not count', () => {
    const assignments = new Map([['a1', { courseId: 'c1' }], ['a2', { courseId: 'test' }]])
    const courseCohort = new Map<string, When>([['c1', { term: 'january', year: 2026 }]])
    const c = courseworkByGroup([
      { assignment_id: 'a1', student_id: 's', status: 'graded', grade: 'complete', is_late: false },
      { assignment_id: 'a1', student_id: 't', status: 'submitted', grade: null, is_late: true },
      { assignment_id: 'a1', student_id: 'u', status: 'draft', grade: null, is_late: false },
      { assignment_id: 'a2', student_id: 's', status: 'graded', grade: 'complete', is_late: false },
    ], assignments, [{ quiz_id: 'q', score_percent: '80.00' }, { quiz_id: 'q', score_percent: 60 }], new Map([['q', 'c1']]), courseCohort, cohort).get('2026-january')!
    expect(c).toEqual({ submitted: 2, graded: 1, complete: 1, onTime: 1, quizzes: 2, quizScoreTotal: 140 })
  })
})

describe('skill confidence', () => {
  it('compares first and latest rating per student and skill', () => {
    const c = confidenceByGroup([
      { student_id: 's', skill_id: 'k', assignment_id: 'a', rating: 4, created_at: '2026-01-10' },
      { student_id: 's', skill_id: 'k', assignment_id: 'a', rating: 10, created_at: '2026-03-10' },
      { student_id: 't', skill_id: 'k', assignment_id: 'a', rating: 7, created_at: '2026-01-10' },
    ], [{ met_assignment_id: null, met_at: '2026-03-10' }], new Map([['a', 'c1']]), new Map<string, When>([['c1', { term: 'january', year: 2026 }]]), all).get('all')!
    expect(c).toEqual({ students: 2, pairs: 2, reRated: 1, gainTotal: 6, reachedTen: 1, goalsMet: 1 })
  })
})

describe('support and engagement', () => {
  it('counts loans by kind and distinct students', () => {
    const s = supportByGroup(
      [{ student_id: 's', created_at: '2026-01-05', kind: 'laptop' }, { student_id: 's', created_at: '2026-01-05', kind: 'hotspot' }],
      [{ created_at: '2026-05-02' }],
      [{ student_id: 't', starts_on: '2026-02-01' }],
      year,
    ).get('2026')!
    expect(s).toEqual({ students: 2, laptops: 1, hotspots: 1, boosters: 0, laptopsOwned: 1, internetPlans: 1 })
  })

  it('counts talks, RSVPs and studying by students only', () => {
    const e = engagementByGroup(
      [{ id: 'e', starts_at: '2026-03-01T18:00:00Z' }],
      [{ event_id: 'e', response: 'yes', question_done_at: 'x', thanks_done_at: null }, { event_id: 'gone', response: 'yes', question_done_at: null, thanks_done_at: null }],
      [{ user_id: 's', started_at: '2026-03-02', cards_studied: 20 }, { user_id: 'staff', started_at: '2026-03-02', cards_studied: 99 }],
      [{ student_id: 's', submitted_at: '2026-03-03' }],
      id => id === 's',
      all,
    ).get('all')!
    expect(e).toEqual({ talks: 1, rsvpYes: 1, questions: 1, thanks: 0, studiers: 1, flashcardSessions: 1, cardsStudied: 20, practiceQuizzes: 1 })
  })
})
