/**
 * Student Outcomes (admin-only, /instructor/student-outcomes): how many students completed
 * each class, all time, per cohort and per year. Pure rules only; loading lives in the page.
 *
 * A "class" is a course name without its run tag: "Intro to Programming (Jan 2026)" and
 * "Intro to Programming (May 2026)" are both "Intro to Programming". A completion is a
 * `course_completions` row (the Completed checkbox on a course's Users page).
 */

export interface OutcomeCourse {
  id: string
  name: string
  start_date: string | null
  is_template: boolean | null
}

export interface ClassCount {
  className: string
  /** Students marked Completed. */
  completed: number
  /** Students enrolled with the student role. */
  enrolled: number
  /** How many runs (course rows) of the class are in this group. */
  runs: number
}

export interface OutcomeGroup {
  /** Stable key, e.g. "2026-january", "2026" or "none". */
  key: string
  label: string
  classes: ClassCount[]
  completed: number
  enrolled: number
}

export const COHORT_TERMS = ['january', 'may', 'september'] as const
export type CohortTerm = (typeof COHORT_TERMS)[number]
const TERM_LABELS: Record<CohortTerm, string> = { january: 'January', may: 'May', september: 'September' }

const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?\\.?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const SEASONS = '(?:winter|spring|summer|fall|autumn)'
const TRAILING_RUN_TAG = new RegExp(`\\s+(?:${MONTHS}|${SEASONS})?\\s*\\d{4}\\s*$`, 'i')

/** "Intro to Programming (Jan 2026)" → "Intro to Programming"; "Practicum Fall 2026" → "Practicum". */
export function className(name: string): string {
  let n = name.trim().replace(/\s*\([^)]*\)\s*$/, '')
  n = n.replace(TRAILING_RUN_TAG, '')
  n = n.replace(/\s+/g, ' ').trim()
  return n || name.trim()
}

/** Test courses ("Tech Career Foundations (TEST)") are left out of every count. */
export function isTestCourse(name: string): boolean {
  return /\btest\b/i.test(name)
}

/**
 * The cohort a course run belongs to, from its start date. Cohorts start in January, May and
 * September; runs that start in the months before (prework, a second phase) belong to the
 * nearest one: Nov–Feb → January (Nov/Dec count toward next year), Mar–Jun → May, Jul–Oct → September.
 */
export function cohortFor(startDate: string | null): { term: CohortTerm; year: number } | null {
  if (!startDate) return null
  const [year, month] = startDate.split('-').map(Number)
  if (!year || !month) return null
  if (month >= 11) return { term: 'january', year: year + 1 }
  if (month <= 2) return { term: 'january', year }
  if (month <= 6) return { term: 'may', year }
  return { term: 'september', year }
}

export function cohortLabel(c: { term: CohortTerm; year: number }): string {
  return `${TERM_LABELS[c.term]} ${c.year}`
}

type GroupKey = { key: string; label: string; sort: number }

function summarize(
  courses: OutcomeCourse[],
  completedByCourse: Map<string, number>,
  enrolledByCourse: Map<string, number>,
  groupOf: (c: OutcomeCourse) => GroupKey,
): OutcomeGroup[] {
  const groups = new Map<string, GroupKey & { classes: Map<string, ClassCount> }>()
  for (const course of courses) {
    if (course.is_template || isTestCourse(course.name)) continue
    const g = groupOf(course)
    let group = groups.get(g.key)
    if (!group) groups.set(g.key, (group = { ...g, classes: new Map() }))
    const cls = className(course.name)
    let row = group.classes.get(cls)
    if (!row) group.classes.set(cls, (row = { className: cls, completed: 0, enrolled: 0, runs: 0 }))
    row.completed += completedByCourse.get(course.id) ?? 0
    row.enrolled += enrolledByCourse.get(course.id) ?? 0
    row.runs += 1
  }
  return [...groups.values()]
    .sort((a, b) => b.sort - a.sort)
    .map(g => {
      const classes = [...g.classes.values()].sort((a, b) => b.completed - a.completed || a.className.localeCompare(b.className))
      return {
        key: g.key,
        label: g.label,
        classes,
        completed: classes.reduce((s, c) => s + c.completed, 0),
        enrolled: classes.reduce((s, c) => s + c.enrolled, 0),
      }
    })
}

const NO_DATE: GroupKey = { key: 'none', label: 'No start date', sort: -Infinity }

export function outcomesAllTime(courses: OutcomeCourse[], completed: Map<string, number>, enrolled: Map<string, number>): OutcomeGroup[] {
  return summarize(courses, completed, enrolled, () => ({ key: 'all', label: 'All time', sort: 0 }))
}

/** Newest cohort first. */
export function outcomesPerCohort(courses: OutcomeCourse[], completed: Map<string, number>, enrolled: Map<string, number>): OutcomeGroup[] {
  return summarize(courses, completed, enrolled, c => {
    const cohort = cohortFor(c.start_date)
    if (!cohort) return NO_DATE
    return { key: `${cohort.year}-${cohort.term}`, label: cohortLabel(cohort), sort: cohort.year * 10 + COHORT_TERMS.indexOf(cohort.term) }
  })
}

/** By the cohort's year (so a November prework run counts toward the next year's January cohort). Newest first. */
export function outcomesPerYear(courses: OutcomeCourse[], completed: Map<string, number>, enrolled: Map<string, number>): OutcomeGroup[] {
  return summarize(courses, completed, enrolled, c => {
    const cohort = cohortFor(c.start_date)
    if (!cohort) return NO_DATE
    return { key: String(cohort.year), label: String(cohort.year), sort: cohort.year }
  })
}

/** Counts rows per course_id. */
export function countByCourse(rows: { course_id: string }[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rows) m.set(r.course_id, (m.get(r.course_id) ?? 0) + 1)
  return m
}

// ─── Impact metrics ───────────────────────────────────────────────────────────
//
// Every metric is bucketed into the same groups as the class tables: one "all" group, a
// cohort ("2026-may"), or a year ("2026"). Records tied to a course use that course's cohort;
// apprenticeship rows carry their own term; everything else uses the term its date falls in.

export type OutcomeTab = 'all-time' | 'cohort' | 'year'
export type When = { term: CohortTerm; year: number } | null
export type KeyOf = (when: When) => string

export function keyOfFor(tab: OutcomeTab): KeyOf {
  if (tab === 'all-time') return () => 'all'
  if (tab === 'year') return w => (w ? String(w.year) : 'none')
  return w => (w ? `${w.year}-${w.term}` : 'none')
}

/** Label and sort order for a group key made by keyOfFor. */
export function groupMeta(key: string): { label: string; sort: number } {
  if (key === 'all') return { label: 'All time', sort: 0 }
  if (key === 'none') return { label: 'No date', sort: -Infinity }
  const [y, term] = key.split('-')
  const year = Number(y)
  if (!term) return { label: y, sort: year }
  const t = term as CohortTerm
  return { label: cohortLabel({ term: t, year }), sort: year * 10 + COHORT_TERMS.indexOf(t) }
}

/** Newest first, undated last. */
export function sortGroupKeys(keys: Iterable<string>): string[] {
  return [...new Set(keys)].sort((a, b) => groupMeta(b).sort - groupMeta(a).sort)
}

/** The term a day falls in: Jan–Apr → January, May–Aug → May, Sep–Dec → September. */
export function termForDate(date: string | null | undefined): When {
  if (!date) return null
  const [year, month] = date.slice(0, 10).split('-').map(Number)
  if (!year || !month) return null
  return { term: month <= 4 ? 'january' : month <= 8 ? 'may' : 'september', year }
}

export function isPlacementTerm(t: string): t is CohortTerm {
  return (COHORT_TERMS as readonly string[]).includes(t)
}

/** Courses that count: not templates, not test courses. Maps course id → its cohort. */
export function countedCourseCohorts(courses: OutcomeCourse[]): Map<string, When> {
  const m = new Map<string, When>()
  for (const c of courses) if (!c.is_template && !isTestCourse(c.name)) m.set(c.id, cohortFor(c.start_date))
  return m
}

function bucket<T>(map: Map<string, T>, key: string, make: () => T): T {
  let v = map.get(key)
  if (!v) map.set(key, (v = make()))
  return v
}

export function rate(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null
}

// ── Progression through the program ──

export const STAGES = ['readiness', 'tcf', 'itp', 'advanced'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_LABELS: Record<Stage, string> = {
  readiness: 'Enrollment Readiness',
  tcf: 'Tech Career Foundations',
  itp: 'Intro to Programming',
  advanced: 'Advanced Frontend or Backend',
}

export function stageOf(courseName: string): Stage | null {
  const n = className(courseName).toLowerCase()
  if (n.startsWith('enrollment readiness')) return 'readiness'
  if (n.startsWith('tech career foundations')) return 'tcf'
  if (n.startsWith('intro to programming')) return 'itp'
  if (n.startsWith('advanced frontend') || n.startsWith('backend')) return 'advanced'
  return null
}

export type StageCounts = { students: number; completed: number; wentOn: number }
export type Progression = Record<Stage, StageCounts>

/**
 * For each stage: students enrolled in it, how many were marked Completed, and how many went
 * on to enroll in the next stage in a class that starts later. Each student counts once per
 * stage per group.
 */
export function progressionByGroup(
  courses: OutcomeCourse[],
  enrollments: { course_id: string; user_id: string }[],
  completions: { course_id: string; user_id: string }[],
  keyOf: KeyOf,
): Map<string, Progression> {
  const counted = countedCourseCohorts(courses)
  const courseInfo = new Map<string, { stage: Stage; start: string | null }>()
  for (const c of courses) {
    const stage = stageOf(c.name)
    if (stage && counted.has(c.id)) courseInfo.set(c.id, { stage, start: c.start_date })
  }
  const done = new Set(completions.map(c => `${c.course_id}:${c.user_id}`))
  // Latest start date of each student's enrollment in each stage, to test "went on".
  const latestStart = new Map<string, string>()
  for (const e of enrollments) {
    const info = courseInfo.get(e.course_id)
    if (!info?.start) continue
    const k = `${e.user_id}:${info.stage}`
    if (!latestStart.has(k) || latestStart.get(k)! < info.start) latestStart.set(k, info.start)
  }
  const seen = new Set<string>()
  const out = new Map<string, Progression>()
  for (const e of enrollments) {
    const info = courseInfo.get(e.course_id)
    if (!info) continue
    const key = keyOf(counted.get(e.course_id) ?? null)
    const once = `${key}:${info.stage}:${e.user_id}`
    const p = bucket(out, key, () => Object.fromEntries(STAGES.map(s => [s, { students: 0, completed: 0, wentOn: 0 }])) as Progression)
    const row = p[info.stage]
    const completedHere = done.has(`${e.course_id}:${e.user_id}`)
    if (!seen.has(once)) {
      seen.add(once)
      row.students++
      const next = STAGES[STAGES.indexOf(info.stage) + 1]
      const nextStart = next ? latestStart.get(`${e.user_id}:${next}`) : undefined
      if (nextStart && info.start && nextStart > info.start) row.wentOn++
    }
    // Count a completion once even if the student repeated the stage within the group.
    if (completedHere && !seen.has(`${once}:done`)) {
      seen.add(`${once}:done`)
      row.completed++
    }
  }
  return out
}

// ── Apprenticeships ──

export type PlacementRow = { partner_id: string; term: string; year: number; count: number; converted_count: number }
export type Placements = { placed: number; hired: number; companies: number; finishedPlaced: number; finishedHired: number }

/** A placement runs 4 months from the 1st of its term's month; hire rate only counts finished ones. */
export function placementFinished(term: CohortTerm, year: number, today: string): boolean {
  const start = { january: 1, may: 5, september: 9 }[term]
  const endIndex = start - 1 + 4
  const end = `${year + Math.floor(endIndex / 12)}-${String((endIndex % 12) + 1).padStart(2, '0')}-01`
  return today >= end
}

export function placementsByGroup(rows: PlacementRow[], today: string, keyOf: KeyOf): Map<string, Placements> {
  const out = new Map<string, Placements & { partners: Set<string> }>()
  for (const r of rows) {
    if (!isPlacementTerm(r.term)) continue
    const p = bucket(out, keyOf({ term: r.term, year: r.year }), () => ({ placed: 0, hired: 0, companies: 0, finishedPlaced: 0, finishedHired: 0, partners: new Set<string>() }))
    p.placed += r.count
    p.hired += r.converted_count
    p.partners.add(r.partner_id)
    if (placementFinished(r.term, r.year, today)) {
      p.finishedPlaced += r.count
      p.finishedHired += r.converted_count
    }
  }
  return new Map([...out].map(([k, { partners, ...p }]) => [k, { ...p, companies: partners.size }]))
}

export type MatchRow = { student_id: string; partner_id: string; term: string; year: number; shared: boolean; interviewed: boolean; placed: boolean }
export type Matching = { students: number; companies: number; shared: number; interviewed: number; placed: number }

/** Distinct students at each step of Apprenticeship Matching (staff-only data). */
export function matchingByGroup(rows: MatchRow[], keyOf: KeyOf): Map<string, Matching> {
  const out = new Map<string, Record<'students' | 'companies' | 'shared' | 'interviewed' | 'placed', Set<string>>>()
  for (const r of rows) {
    if (!isPlacementTerm(r.term)) continue
    const m = bucket(out, keyOf({ term: r.term, year: r.year }), () => ({ students: new Set(), companies: new Set(), shared: new Set(), interviewed: new Set(), placed: new Set() }))
    m.students.add(r.student_id)
    m.companies.add(r.partner_id)
    if (r.shared) m.shared.add(r.student_id)
    if (r.interviewed) m.interviewed.add(r.student_id)
    if (r.placed) m.placed.add(r.student_id)
  }
  return new Map([...out].map(([k, m]) => [k, { students: m.students.size, companies: m.companies.size, shared: m.shared.size, interviewed: m.interviewed.size, placed: m.placed.size }]))
}

// ── Coursework ──

export type AssignmentInfo = { courseId: string }
export type SubmissionRow = { assignment_id: string; student_id: string; status: string; grade: string | null; is_late: boolean | null }
export type QuizScoreRow = { quiz_id: string; score_percent: number | string | null }
export type Coursework = { submitted: number; graded: number; complete: number; onTime: number; quizzes: number; quizScoreTotal: number }

/**
 * Submissions (drafts left out) and graded quiz scores, by the course they belong to. On time uses
 * the submission's stored `is_late`, worked out when it was turned in, in the student's timezone.
 */
export function courseworkByGroup(
  submissions: SubmissionRow[],
  assignments: Map<string, AssignmentInfo>,
  quizScores: QuizScoreRow[],
  quizCourse: Map<string, string>,
  courseCohort: Map<string, When>,
  keyOf: KeyOf,
): Map<string, Coursework> {
  const out = new Map<string, Coursework>()
  const make = () => ({ submitted: 0, graded: 0, complete: 0, onTime: 0, quizzes: 0, quizScoreTotal: 0 })
  for (const s of submissions) {
    if (s.status === 'draft') continue
    const a = assignments.get(s.assignment_id)
    if (!a || !courseCohort.has(a.courseId)) continue
    const c = bucket(out, keyOf(courseCohort.get(a.courseId) ?? null), make)
    c.submitted++
    if (s.status === 'graded') {
      c.graded++
      if (s.grade === 'complete') c.complete++
    }
    if (!s.is_late) c.onTime++
  }
  for (const q of quizScores) {
    const courseId = quizCourse.get(q.quiz_id)
    const score = q.score_percent === null ? NaN : Number(q.score_percent)
    if (!courseId || !courseCohort.has(courseId) || Number.isNaN(score)) continue
    const c = bucket(out, keyOf(courseCohort.get(courseId) ?? null), make)
    c.quizzes++
    c.quizScoreTotal += score
  }
  return out
}

// ── Skill confidence ──

export type RatingRow = { student_id: string; skill_id: string; assignment_id: string; rating: number; created_at: string }
export type GoalMetRow = { met_assignment_id: string | null; met_at: string }
export type Confidence = { students: number; pairs: number; reRated: number; gainTotal: number; reachedTen: number; goalsMet: number }

/**
 * Per student and skill: first rating vs latest. Each pair counts in the group of the course
 * where it was first rated. "Reached 10" = latest is 10 and the first was lower.
 */
export function confidenceByGroup(
  ratings: RatingRow[],
  goalsMet: GoalMetRow[],
  assignmentCourse: Map<string, string>,
  courseCohort: Map<string, When>,
  keyOf: KeyOf,
): Map<string, Confidence> {
  const pairs = new Map<string, RatingRow[]>()
  for (const r of ratings) bucket(pairs, `${r.student_id}:${r.skill_id}`, () => [] as RatingRow[]).push(r)
  const out = new Map<string, Confidence & { studentSet: Set<string> }>()
  const make = () => ({ students: 0, pairs: 0, reRated: 0, gainTotal: 0, reachedTen: 0, goalsMet: 0, studentSet: new Set<string>() })
  for (const list of pairs.values()) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at))
    const first = list[0]
    const last = list[list.length - 1]
    const courseId = assignmentCourse.get(first.assignment_id)
    const when = courseId && courseCohort.has(courseId) ? courseCohort.get(courseId)! : termForDate(first.created_at)
    const c = bucket(out, keyOf(when), make)
    c.studentSet.add(first.student_id)
    c.pairs++
    if (list.length > 1) {
      c.reRated++
      c.gainTotal += last.rating - first.rating
      if (last.rating === 10 && first.rating < 10) c.reachedTen++
    }
  }
  for (const g of goalsMet) {
    const courseId = g.met_assignment_id ? assignmentCourse.get(g.met_assignment_id) : undefined
    const when = courseId && courseCohort.has(courseId) ? courseCohort.get(courseId)! : termForDate(g.met_at)
    bucket(out, keyOf(when), make).goalsMet++
  }
  return new Map([...out].map(([k, { studentSet, ...c }]) => [k, { ...c, students: studentSet.size }]))
}

// ── Equipment and internet ──

export type LoanRow = { student_id: string | null; created_at: string; kind: string | null }
export type Support = { students: number; laptops: number; hotspots: number; boosters: number; laptopsOwned: number; internetPlans: number }

export function supportByGroup(
  loans: LoanRow[],
  transfers: { created_at: string }[],
  internetPlans: { student_id: string; starts_on: string }[],
  keyOf: KeyOf,
): Map<string, Support> {
  const out = new Map<string, Support & { studentSet: Set<string> }>()
  const make = () => ({ students: 0, laptops: 0, hotspots: 0, boosters: 0, laptopsOwned: 0, internetPlans: 0, studentSet: new Set<string>() })
  for (const l of loans) {
    const s = bucket(out, keyOf(termForDate(l.created_at)), make)
    if (l.student_id) s.studentSet.add(l.student_id)
    if (l.kind === 'laptop') s.laptops++
    else if (l.kind === 'hotspot') s.hotspots++
    else if (l.kind === 'booster') s.boosters++
  }
  for (const t of transfers) bucket(out, keyOf(termForDate(t.created_at)), make).laptopsOwned++
  for (const p of internetPlans) {
    const s = bucket(out, keyOf(termForDate(p.starts_on)), make)
    s.internetPlans++
    s.studentSet.add(p.student_id)
  }
  return new Map([...out].map(([k, { studentSet, ...s }]) => [k, { ...s, students: studentSet.size }]))
}

// ── Engagement ──

export type TalkRow = { id: string; starts_at: string }
export type RsvpRow = { event_id: string; response: string | null; question_done_at: string | null; thanks_done_at: string | null }
export type Engagement = { talks: number; rsvpYes: number; questions: number; thanks: number; studiers: number; flashcardSessions: number; cardsStudied: number; practiceQuizzes: number }

/** Cutting Edge Talks by the talk's date; studying (students only) by the day it happened. */
export function engagementByGroup(
  talks: TalkRow[],
  rsvps: RsvpRow[],
  sessions: { user_id: string; started_at: string; cards_studied: number | null }[],
  practiceAttempts: { student_id: string; submitted_at: string }[],
  isStudent: (id: string) => boolean,
  keyOf: KeyOf,
): Map<string, Engagement> {
  const out = new Map<string, Engagement & { studentSet: Set<string> }>()
  const make = () => ({ talks: 0, rsvpYes: 0, questions: 0, thanks: 0, studiers: 0, flashcardSessions: 0, cardsStudied: 0, practiceQuizzes: 0, studentSet: new Set<string>() })
  const talkKey = new Map<string, string>()
  for (const t of talks) {
    const key = keyOf(termForDate(t.starts_at))
    talkKey.set(t.id, key)
    bucket(out, key, make).talks++
  }
  for (const r of rsvps) {
    const key = talkKey.get(r.event_id)
    if (!key) continue
    const e = bucket(out, key, make)
    if (r.response === 'yes') e.rsvpYes++
    if (r.question_done_at) e.questions++
    if (r.thanks_done_at) e.thanks++
  }
  for (const s of sessions) {
    if (!isStudent(s.user_id)) continue
    const e = bucket(out, keyOf(termForDate(s.started_at)), make)
    e.flashcardSessions++
    e.cardsStudied += s.cards_studied ?? 0
    e.studentSet.add(s.user_id)
  }
  for (const a of practiceAttempts) {
    if (!isStudent(a.student_id)) continue
    const e = bucket(out, keyOf(termForDate(a.submitted_at)), make)
    e.practiceQuizzes++
    e.studentSet.add(a.student_id)
  }
  return new Map([...out].map(([k, { studentSet, ...e }]) => [k, { ...e, studiers: studentSet.size }]))
}
