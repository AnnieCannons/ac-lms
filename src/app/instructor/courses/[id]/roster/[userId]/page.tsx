import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getInstructorOrTaAccess } from '@/lib/instructor-access'
import { redirect } from 'next/navigation'
import SmartBackLink from '@/components/ui/SmartBackLink'
import InstructorTopNav from '@/components/ui/InstructorTopNav'
import InstructorSidebar from '@/components/ui/InstructorSidebar'
import StudentDetailView, { type CategorizedAssignment } from '@/components/ui/StudentDetailView'
import ViewAsStudentButton from '@/components/ui/ViewAsStudentButton'
import { localDate, todayLocal } from '@/lib/date-utils'
import { pacificDate } from '@/lib/cutting-edge'
import { getReadinessHistory, getEscalationHistory, getPriorCourseMissing } from '@/lib/readiness-actions'
import { isLive, livePostgrestFilter } from '@/lib/publish-schedule'

export default async function StudentDetailPage({
  params,
}: {
  params: Promise<{ id: string; userId: string }>
}) {
  const { id: courseId, userId } = await params

  const { profile } = await getInstructorOrTaAccess(courseId, `/student/courses/${courseId}`)

  const admin = createServiceSupabaseClient()

  const { data: course } = await admin
    .from('courses')
    .select('id, name')
    .eq('id', courseId)
    .single()

  if (!course) redirect('/instructor/courses')

  const { data: student } = await admin
    .from('users')
    .select('id, name, email, role, avatar_url')
    .eq('id', userId)
    .single()

  if (!student) redirect(`/instructor/courses/${courseId}/roster`)

  // Verify this user is enrolled in the course
  const { data: enrollment } = await admin
    .from('course_enrollments')
    .select('role')
    .eq('course_id', courseId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!enrollment) redirect(`/instructor/courses/${courseId}/roster`)

  // Parallel fetches
  const [
    { data: accommodation },
    authResult,
    { data: rawModules },
  ] = await Promise.all([
    admin.from('accommodations').select('camera_off, notes').eq('user_id', userId).maybeSingle(),
    admin.auth.admin.getUserById(userId).catch(() => ({ data: { user: null }, error: null })),
    admin
      .from('modules')
      .select('id, title, week_number, order, module_days(id, order, assignments!module_day_id(id, title, due_date, published, publish_at, is_optional, canvas_assignment_id, deleted_at))')
      .eq('course_id', courseId)
      .or(livePostgrestFilter())
      .eq('category', 'syllabus')
      .is('deleted_at', null)
      .not('title', 'ilike', '%DO NOT PUBLISH%')
      .order('order', { ascending: true }),
  ])

  const lastSignInAt: string | null =
    (authResult as { data: { user: { last_sign_in_at?: string } | null } }).data?.user?.last_sign_in_at ?? null

  // Flatten to all published assignments with module context
  type RawAssignment = { id: string; title: string; due_date: string | null; published: boolean; publish_at?: string | null; is_optional: boolean | null; canvas_assignment_id: number | null; deleted_at: string | null }
  const allAssignments: (Omit<CategorizedAssignment, 'isLate'> & { canvasAssignmentId: number | null })[] = (rawModules ?? []).flatMap(m => {
    const days = (m.module_days ?? []) as { id: string; assignments: RawAssignment[] }[]
    return days.flatMap(d =>
      (d.assignments ?? [])
        .filter(a => isLive(a) && !a.deleted_at)
        .map(a => ({
          id: a.id,
          title: a.title,
          due_date: a.due_date,
          moduleTitle: m.title ?? '',
          weekNumber: m.week_number ?? null,
          submissionId: null as string | null,
          canvasAssignmentId: a.canvas_assignment_id ?? null,
        }))
    )
  })

  const assignmentIds = allAssignments.map(a => a.id)
  // Optional assignments are never missing or late
  const optionalIds = new Set(
    (rawModules ?? []).flatMap(m => ((m.module_days ?? []) as { assignments: RawAssignment[] }[])
      .flatMap(d => (d.assignments ?? []).filter(a => a.is_optional).map(a => a.id)))
  )

  const [
    { data: submissions },
    { data: quizzes },
    { data: overrideRows },
  ] = await Promise.all([
    assignmentIds.length > 0
      ? admin
          .from('submissions')
          .select('id, assignment_id, status, grade, submitted_at, is_late')
          .eq('student_id', userId)
          .in('assignment_id', assignmentIds)
      : Promise.resolve({ data: [] }),
    admin
      .from('quizzes')
      .select('id, title, module_title, due_at')
      .eq('course_id', courseId)
      .eq('published', true)
      // Practice quizzes are ungraded, so never missing or incomplete
      .eq('is_practice', false)
      .is('deleted_at', null),
    assignmentIds.length > 0
      ? admin
          .from('assignment_overrides')
          .select('assignment_id, due_date, excused')
          .eq('student_id', userId)
          .in('assignment_id', assignmentIds)
      : Promise.resolve({ data: [] }),
  ])

  const quizIds = (quizzes ?? []).map(q => q.id)
  const [{ data: quizSubmissions }, readinessHistory, escalationHistory, priorCourseMissing] = await Promise.all([
    quizIds.length > 0
      ? admin
          .from('quiz_submissions')
          .select('quiz_id, submitted_at, score_percent')
          .eq('student_id', userId)
          .in('quiz_id', quizIds)
      : Promise.resolve({ data: [] }),
    getReadinessHistory(userId, courseId),
    getEscalationHistory(userId, courseId),
    getPriorCourseMissing(userId, courseId),
  ])

  // Comment counts per submission, for the expandable comments toggle
  const submissionIds = (submissions ?? []).map(s => s.id)
  const commentCountMap = new Map<string, number>()
  if (submissionIds.length > 0) {
    const { data: commentRows } = await admin
      .from('submission_comments')
      .select('submission_id')
      .in('submission_id', submissionIds)
    for (const c of (commentRows as { submission_id: string }[] ?? [])) {
      commentCountMap.set(c.submission_id, (commentCountMap.get(c.submission_id) ?? 0) + 1)
    }
  }

  // Categorize assignments
  const subMap = new Map((submissions ?? []).map(s => [s.assignment_id, s as { id: string; assignment_id: string; status: string; grade: string | null; submitted_at: string | null; is_late: boolean }]))
  const overrideMap = new Map((overrideRows ?? []).map(o => [o.assignment_id, o as { assignment_id: string; due_date: string | null; excused: boolean }]))

  const missing: CategorizedAssignment[] = []
  const late: CategorizedAssignment[] = []
  const submitted: CategorizedAssignment[] = []
  const complete: CategorizedAssignment[] = []
  const incomplete: CategorizedAssignment[] = []
  const extended: CategorizedAssignment[] = []

  for (const a of allAssignments) {
    const sub = subMap.get(a.id)
    const override = overrideMap.get(a.id)
    if (override?.excused) continue
    const effectiveDueDate = override?.due_date ?? a.due_date
    const duePassed = effectiveDueDate ? localDate(effectiveDueDate) < todayLocal() : false
    const isOptional = optionalIds.has(a.id)
    const isLate = !isOptional && (sub?.is_late ?? false)
    let lateCurrentStatus: CategorizedAssignment['lateCurrentStatus']
    if (isLate) {
      if (sub?.status === 'submitted') lateCurrentStatus = 'needsGrading'
      else if (sub?.status === 'graded') lateCurrentStatus = sub.grade === 'complete' ? 'complete' : 'needsRevision'
    }
    const entry: CategorizedAssignment = { ...a, isLate, lateCurrentStatus, submissionId: sub?.id ?? null, commentCount: sub ? (commentCountMap.get(sub.id) ?? 0) : 0, type: 'assignment', extendedTo: override?.due_date ?? null }

    if (!sub || sub.status === 'draft') {
      // Extension still waiting on a submission — same rule as the gradebook's Extended count
      if (override?.due_date && !duePassed) extended.push(entry)
      else if (duePassed && !isOptional) missing.push(entry)
    } else if (sub.status === 'submitted') {
      submitted.push(entry)
      if (isLate) late.push(entry)
    } else if (sub.status === 'graded') {
      if (sub.grade === 'complete') complete.push(entry)
      else if (sub.grade === 'incomplete') incomplete.push(entry)
      if (isLate) late.push(entry)
    }
  }

  // Categorize quizzes
  const quizSubMap = new Map((quizSubmissions ?? []).map(s => [s.quiz_id, s]))
  for (const q of (quizzes ?? [])) {
    const sub = quizSubMap.get(q.id)
    // quizzes.due_at is a UTC instant; compare Pacific calendar days (07:59Z is 11:59pm Pacific the day before)
    const duePassed = q.due_at ? pacificDate(q.due_at) < pacificDate(new Date()) : false
    const displayTitle = q.title?.startsWith('Quiz: ') ? q.title.slice(6) : q.title
    const isLate = !!(sub?.submitted_at && q.due_at && sub.submitted_at > q.due_at)
    let lateCurrentStatus: CategorizedAssignment['lateCurrentStatus']
    if (isLate && sub) {
      const score = sub.score_percent ?? 0
      lateCurrentStatus = score >= 100 ? 'complete' : 'needsRevision'
    }
    const entry: CategorizedAssignment = {
      id: q.id,
      title: displayTitle ?? '',
      due_date: q.due_at ? pacificDate(q.due_at) : null,
      moduleTitle: q.module_title ?? '',
      weekNumber: null,
      isLate,
      lateCurrentStatus,
      submissionId: null,
      type: 'quiz',
      score: sub?.score_percent ?? null,
    }
    if (!sub) {
      if (duePassed) missing.push(entry)
    } else {
      const score = sub.score_percent ?? 0
      if (score >= 100) complete.push(entry)
      else incomplete.push(entry)
      if (isLate) late.push(entry)
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <InstructorTopNav name={profile?.name} role={profile?.role} breadcrumbs={[{ label: 'Courses', href: '/instructor/courses' }, { label: course.name, href: `/instructor/courses/${courseId}` }, { label: 'Roster', href: `/instructor/courses/${courseId}/roster` }, { label: student.name ?? '' }]} />

      <div className="flex">
        <InstructorSidebar courseId={courseId} courseName={course.name} />

        <div className="flex-1 min-w-0">
          <main id="main-content" tabIndex={-1} className="max-w-3xl mx-auto px-4 py-8 sm:px-8 sm:py-10 focus:outline-none">
            <div className="mb-6 flex items-center justify-between gap-4">
              <SmartBackLink fallbackHref={`/instructor/courses/${courseId}/roster`} fallbackLabel="Roster" className="text-sm text-muted-text hover:text-teal-primary" />
              {profile?.role === 'admin' && (
                <ViewAsStudentButton
                  studentId={student.id}
                  studentName={student.name ?? student.email ?? 'Student'}
                  courseId={courseId}
                />
              )}
            </div>

            <StudentDetailView
              courseId={courseId}
              student={{
                id: student.id,
                name: student.name ?? '',
                email: student.email ?? '',
                role: student.role ?? 'student',
                avatarUrl: student.avatar_url ?? null,
              }}
              accommodation={
                accommodation
                  ? { cameraOff: accommodation.camera_off ?? false, notes: accommodation.notes ?? '' }
                  : null
              }
              lastSignInAt={lastSignInAt}
              missing={missing}
              late={late}
              submitted={submitted}
              complete={complete}
              incomplete={incomplete}
              extended={extended}
              totalPublished={missing.length + submitted.length + complete.length + incomplete.length + extended.length}
              readinessHistory={readinessHistory}
              escalationHistory={escalationHistory}
              priorCourseMissing={priorCourseMissing}
            />
          </main>
        </div>
      </div>
    </div>
  )
}
