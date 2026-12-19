// Server-side loading for the admin-only Student Outcomes page. The page checks the admin role
// before calling this; the service client is needed for cross-user counts.
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/supabase/paginate'
import {
  countedCourseCohorts,
  type AssignmentInfo,
  type GoalMetRow,
  type LoanRow,
  type MatchRow,
  type OutcomeCourse,
  type PlacementRow,
  type QuizScoreRow,
  type RatingRow,
  type RsvpRow,
  type SubmissionRow,
  type TalkRow,
  type When,
} from '@/lib/student-outcomes'

type Admin = ReturnType<typeof createServiceSupabaseClient>

function all<T>(admin: Admin, table: string, select: string, filter?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return fetchAllRows<T>((from, to) => {
    let q = admin.from(table).select(select)
    if (filter) q = filter(q)
    return q.range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: { message: string } | null }>
  })
}

/** Missing tables (e.g. a migration not applied on this project) load as empty instead of failing the page. */
async function optional<T>(p: Promise<T[]>): Promise<T[]> {
  try {
    return await p
  } catch {
    return []
  }
}

export interface OutcomesData {
  courses: OutcomeCourse[]
  courseCohort: Map<string, When>
  completions: { course_id: string; user_id: string }[]
  enrollments: { course_id: string; user_id: string }[]
  placements: PlacementRow[]
  matches: MatchRow[]
  submissions: SubmissionRow[]
  assignments: Map<string, AssignmentInfo>
  assignmentCourse: Map<string, string>
  quizScores: QuizScoreRow[]
  quizCourse: Map<string, string>
  practiceAttempts: { student_id: string; submitted_at: string }[]
  ratings: RatingRow[]
  goalsMet: GoalMetRow[]
  loans: LoanRow[]
  transfers: { created_at: string }[]
  internetPlans: { student_id: string; starts_on: string }[]
  talks: TalkRow[]
  rsvps: RsvpRow[]
  sessions: { user_id: string; started_at: string; cards_studied: number | null }[]
  studentIds: Set<string>
}

export async function loadOutcomesData(): Promise<OutcomesData> {
  const admin = createServiceSupabaseClient()
  const [
    courses, completions, enrollments, placements, matches, modules, days, assignmentRows,
    submissions, quizzes, quizSubs, ratings, goalsMet, loanEvents, devices, transfers,
    internetPlans, talks, rsvps, sessions, students,
  ] = await Promise.all([
    all<OutcomeCourse>(admin, 'courses', 'id, name, start_date, is_template'),
    all<{ course_id: string; user_id: string }>(admin, 'course_completions', 'course_id, user_id'),
    all<{ course_id: string; user_id: string }>(admin, 'course_enrollments', 'course_id, user_id', q => q.eq('role', 'student')),
    optional(all<PlacementRow>(admin, 'partner_apprentice_placements', 'partner_id, term, year, count, converted_count')),
    optional(all<MatchRow>(admin, 'apprenticeship_matches', 'student_id, partner_id, term, year, shared, interviewed, placed')),
    all<{ id: string; course_id: string }>(admin, 'modules', 'id, course_id'),
    all<{ id: string; module_id: string }>(admin, 'module_days', 'id, module_id'),
    all<{ id: string; module_day_id: string | null }>(admin, 'assignments', 'id, module_day_id', q => q.is('deleted_at', null)),
    all<SubmissionRow>(admin, 'submissions', 'assignment_id, student_id, status, grade, is_late'),
    all<{ id: string; course_id: string; is_practice: boolean }>(admin, 'quizzes', 'id, course_id, is_practice', q => q.is('deleted_at', null)),
    all<{ quiz_id: string; student_id: string; score_percent: number | string | null; submitted_at: string }>(admin, 'quiz_submissions', 'quiz_id, student_id, score_percent, submitted_at'),
    optional(all<RatingRow>(admin, 'confidence_tracker_ratings', 'student_id, skill_id, assignment_id, rating, created_at')),
    optional(all<GoalMetRow>(admin, 'confidence_tracker_goal_outcomes', 'met_assignment_id, met_at')),
    optional(all<{ device_id: string | null; student_id: string | null; created_at: string }>(admin, 'hardware_events', 'device_id, student_id, created_at', q => q.eq('type', 'loaned'))),
    optional(all<{ id: string; kind: string }>(admin, 'hardware_devices', 'id, kind')),
    optional(all<{ created_at: string }>(admin, 'hardware_events', 'created_at', q => q.eq('type', 'ownership_transferred'))),
    optional(all<{ student_id: string; starts_on: string }>(admin, 'hardware_internet_plans', 'student_id, starts_on')),
    optional(all<TalkRow>(admin, 'cutting_edge_events', 'id, starts_at', q => q.eq('status', 'published').is('deleted_at', null))),
    optional(all<RsvpRow>(admin, 'cutting_edge_rsvps', 'event_id, response, question_done_at, thanks_done_at')),
    optional(all<{ user_id: string; started_at: string; cards_studied: number | null }>(admin, 'study_sessions', 'user_id, started_at, cards_studied')),
    all<{ id: string }>(admin, 'users', 'id', q => q.eq('role', 'student')),
  ])

  const moduleCourse = new Map(modules.map(m => [m.id, m.course_id]))
  const dayCourse = new Map(days.map(d => [d.id, moduleCourse.get(d.module_id)]))
  const assignments = new Map<string, AssignmentInfo>()
  const assignmentCourse = new Map<string, string>()
  for (const a of assignmentRows) {
    const courseId = a.module_day_id ? dayCourse.get(a.module_day_id) : undefined
    if (!courseId) continue
    assignments.set(a.id, { courseId })
    assignmentCourse.set(a.id, courseId)
  }

  const practice = new Set(quizzes.filter(q => q.is_practice).map(q => q.id))
  const quizCourse = new Map(quizzes.filter(q => !q.is_practice).map(q => [q.id, q.course_id]))
  const deviceKind = new Map(devices.map(d => [d.id, d.kind]))

  return {
    courses,
    courseCohort: countedCourseCohorts(courses),
    completions,
    enrollments,
    placements,
    matches,
    submissions,
    assignments,
    assignmentCourse,
    quizScores: quizSubs.filter(q => !practice.has(q.quiz_id)),
    quizCourse,
    practiceAttempts: quizSubs.filter(q => practice.has(q.quiz_id)),
    ratings,
    goalsMet,
    loans: loanEvents.map(e => ({ student_id: e.student_id, created_at: e.created_at, kind: e.device_id ? deviceKind.get(e.device_id) ?? null : null })),
    transfers,
    internetPlans,
    talks,
    rsvps,
    sessions,
    studentIds: new Set(students.map(s => s.id)),
  }
}
