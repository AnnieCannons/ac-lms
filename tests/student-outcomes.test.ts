import { describe, expect, it } from 'vitest'
import { className, cohortFor, isTestCourse, outcomesAllTime, outcomesPerCohort, outcomesPerYear } from '@/lib/student-outcomes'

describe('className', () => {
  it('drops the run tag', () => {
    expect(className('Intro to Programming (Jan 2026)')).toBe('Intro to Programming')
    expect(className('Advanced Frontend (January 2027)')).toBe('Advanced Frontend')
    expect(className('Practicum Fall 2026')).toBe('Practicum')
    expect(className('Winter Break ITP Exercises 2026')).toBe('Winter Break ITP Exercises')
    expect(className('Career Development ')).toBe('Career Development')
    expect(className('Enrollment Readiness')).toBe('Enrollment Readiness')
  })
})

describe('isTestCourse', () => {
  it('spots test courses', () => {
    expect(isTestCourse('Tech Career Foundations (TEST)')).toBe(true)
    expect(isTestCourse('Tech Career Foundations (Jan 2027)')).toBe(false)
  })
})

describe('cohortFor', () => {
  it('maps start months to the nearest cohort', () => {
    expect(cohortFor('2026-11-27')).toEqual({ term: 'january', year: 2027 })
    expect(cohortFor('2026-02-09')).toEqual({ term: 'january', year: 2026 })
    expect(cohortFor('2026-06-08')).toEqual({ term: 'may', year: 2026 })
    expect(cohortFor('2026-10-05')).toEqual({ term: 'september', year: 2026 })
    expect(cohortFor(null)).toBeNull()
  })
})

describe('outcomes', () => {
  const courses = [
    { id: 'a', name: 'Intro to Programming (Jan 2026)', start_date: '2026-02-09', is_template: false },
    { id: 'b', name: 'Intro to Programming (May 2026)', start_date: '2026-06-08', is_template: false },
    { id: 'c', name: 'Tech Career Foundations (Jan 2027)', start_date: '2027-01-11', is_template: false },
    { id: 'd', name: 'Tech Career Foundations (TEST)', start_date: '2027-01-11', is_template: false },
    { id: 'e', name: 'Template', start_date: null, is_template: true },
    { id: 'f', name: 'Career Development', start_date: null, is_template: false },
  ]
  const completed = new Map([['a', 3], ['b', 2], ['c', 5], ['d', 9], ['e', 1]])
  const enrolled = new Map([['a', 4], ['b', 3], ['c', 6], ['d', 9], ['f', 2]])

  it('totals each class across runs, leaving out tests and templates', () => {
    const [all] = outcomesAllTime(courses, completed, enrolled)
    expect(all.completed).toBe(10)
    expect(all.classes.find(c => c.className === 'Intro to Programming')).toEqual({ className: 'Intro to Programming', completed: 5, enrolled: 7, runs: 2 })
    expect(all.classes.find(c => c.className === 'Career Development')?.completed).toBe(0)
  })

  it('groups by cohort, newest first, undated last', () => {
    expect(outcomesPerCohort(courses, completed, enrolled).map(g => g.label)).toEqual(['January 2027', 'May 2026', 'January 2026', 'No start date'])
  })

  it('groups by year', () => {
    const years = outcomesPerYear(courses, completed, enrolled)
    expect(years.map(g => [g.label, g.completed])).toEqual([['2027', 5], ['2026', 5], ['No start date', 0]])
  })
})
