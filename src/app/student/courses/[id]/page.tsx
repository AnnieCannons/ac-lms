import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import StudentTopNav from '@/components/ui/StudentTopNav'
import StudentCourseNav from '@/components/ui/StudentCourseNav'
import ResizableSidebar from '@/components/ui/ResizableSidebar'
import CourseOutlineAccordion from '@/components/ui/CourseOutlineAccordion'
import { getStudentOverrides } from '@/lib/student-overrides'
import PageRefresher from '@/components/ui/PageRefresher'
import StudentPageBanner from '@/components/ui/StudentPageBanner'
import { getStudentCourseViewer } from '@/lib/student-course-viewer'
import { getCourseWeekNumber } from '@/lib/date-utils'
import ReadinessPreviewCard from '@/components/ui/ReadinessPreviewCard'
import OnboardingProgressCard from '@/components/onboarding/OnboardingProgressCard'
import { loadCohortEquipment, loadStudentOnboarding, needsFor } from '@/lib/onboarding-server'
import { deviceKindsNeeded, kindList, shippingStage } from '@/lib/hardware-shipping'
import { lastTasks } from '@/lib/onboarding'
import { isLive, livePostgrestFilter } from '@/lib/publish-schedule'

export const dynamic = 'force-dynamic'

export default async function StudentCourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const viewer = await getStudentCourseViewer(id)
  const { supabase, studentDb, readOnly } = viewer

  const { data: course } = await supabase
    .from('courses')
    .select('id, name, code, start_date, end_date, paid_learners, readiness_enabled, is_enrollment_readiness')
    .eq('id', id)
    .single()

  if (!course) redirect('/student/courses')

  const { data: rawModules } = await supabase
    .from('modules')
    .select('*, module_days(id, day_name, order, deleted_at, assignments!module_day_id(id, title, due_date, published, publish_at, order, skill_tags, is_bonus, is_optional, submission_required, deleted_at), resources!module_day_id(id, type, title, content, description, order, deleted_at, instructor_only, published))')
    .eq('course_id', id)
    .is('deleted_at', null)
    .not('title', 'ilike', '%DO NOT PUBLISH%')
    .order('order', { ascending: true })

  const modules = (rawModules ?? [])
    .filter(m => m.category === 'syllabus' && isLive(m))
    .map(m => ({
      ...m,
      module_days: (m.module_days ?? [])
        .filter((d: { deleted_at: string | null }) => !d.deleted_at)
        .map((d: { assignments?: Array<{ deleted_at: string | null }>; resources?: Array<{ deleted_at: string | null }> }) => ({
          ...d,
          // Unpublished assignments are dropped here, not just hidden by the client accordion,
          // so their titles/due dates never reach the student's page payload.
          assignments: (d.assignments ?? []).filter((a: { deleted_at: string | null; published?: boolean; publish_at?: string | null }) => !a.deleted_at && isLive(a)),
          resources: (d.resources ?? []).filter((r: { deleted_at: string | null; instructor_only?: boolean; published?: boolean }) => !r.deleted_at && !r.instructor_only && r.published !== false),
        })),
    }))

  const dayIds = modules.flatMap(m => (m.module_days ?? []).map((d: { id: string }) => d.id))

  const admin = createServiceSupabaseClient()
  const moduleIds = modules.map(m => m.id)

  const [{ data: submissions }, { data: stars }, { data: completions }, { data: quizData }, { data: crossAssignments }, { data: crossResources }, { data: moduleWikisData }, { data: dayWikisData }] = await Promise.all([
    studentDb.from('submissions').select('assignment_id, status, grade, submitted_at, is_late').eq('student_id', viewer.viewerId),
    studentDb.from('resource_stars').select('resource_id').eq('user_id', viewer.viewerId),
    studentDb.from('resource_completions').select('resource_id').eq('user_id', viewer.viewerId),
    admin.from('quizzes').select('id, title, module_title, day_title, linked_day_id, max_attempts, due_at').eq('course_id', id).eq('published', true).eq('is_practice', false).is('deleted_at', null).or('day_title.not.is.null,linked_day_id.not.is.null'),
    dayIds.length > 0
      ? supabase.from('assignments').select('id, title, due_date, published, publish_at, is_optional, submission_required, module_day_id, linked_day_id').in('linked_day_id', dayIds).or(livePostgrestFilter()).is('deleted_at', null)
      : Promise.resolve({ data: [] }),
    dayIds.length > 0
      ? supabase.from('resources').select('id, type, title, content, description, order, linked_day_id').in('linked_day_id', dayIds).is('deleted_at', null).eq('instructor_only', false).eq('published', true)
      : Promise.resolve({ data: [] }),
    moduleIds.length > 0
      ? admin.from('wikis').select('id, title, content, module_id').in('module_id', moduleIds).eq('published', true).order('order', { ascending: true })
      : Promise.resolve({ data: [] }),
    dayIds.length > 0
      ? admin.from('wikis').select('id, title, content, module_day_id').in('module_day_id', dayIds).eq('published', true).order('order', { ascending: true })
      : Promise.resolve({ data: [] }),
  ])

  type CourseQuiz = { id: string; title: string; module_title: string; day_title: string | null; linked_day_id: string | null; max_attempts: number | null; due_at: string | null }
  const quizzes = (quizData ?? []) as CourseQuiz[]

  // Inject cross-posted assignments and resources into the module day structure
  const crossAssignmentsArr = (crossAssignments ?? []) as Array<{ id: string; title: string; due_date: string | null; published: boolean; is_optional?: boolean; module_day_id: string; linked_day_id: string | null }>
  const crossResourcesArr = (crossResources ?? []) as Array<{ id: string; type: string; title: string; content: string | null; description: string | null; order: number; linked_day_id: string | null }>

  type ModuleWikiRow = { id: string; title: string; content: string; module_id: string | null }
  type DayWikiRow = { id: string; title: string; content: string; module_day_id: string | null }
  const moduleWikis = (moduleWikisData ?? []) as ModuleWikiRow[]
  const dayWikis = (dayWikisData ?? []) as DayWikiRow[]

  const overrides = await getStudentOverrides(viewer.viewerId, [
    ...modules.flatMap(m => (m.module_days ?? []).flatMap((d: { assignments?: Array<{ id: string }> }) => (d.assignments ?? []).map(a => a.id))),
    ...crossAssignmentsArr.map(a => a.id),
  ])
  // Show the student's own (extended) due date so Late uses it
  const withOverrideDue = <T extends { id: string; due_date?: string | null }>(a: T): T =>
    overrides.get(a.id)?.due_date ? { ...a, due_date: overrides.get(a.id)!.due_date } : a

  // Build a mutable copy of modules to inject cross-posted data and wikis
  const modulesWithCross = modules.map(m => ({
    ...m,
    wikis: moduleWikis.filter(w => w.module_id === m.id),
    module_days: (m.module_days ?? []).map((d: { id: string; day_name: string; order: number; assignments?: unknown[]; resources?: unknown[] }) => {
      const extraAssignments = crossAssignmentsArr
        .filter(a => a.linked_day_id === d.id)
        .map(a => ({ ...a, careerDev: true }))
      const extraResources = crossResourcesArr
        .filter(r => r.linked_day_id === d.id)
        .map(r => ({ ...r, careerDev: true }))
      return {
        ...d,
        assignments: [...(d.assignments ?? []), ...extraAssignments].map(a => withOverrideDue(a as { id: string; due_date?: string | null })),
        resources: [...(d.resources ?? []), ...extraResources],
        wikis: dayWikis.filter(w => w.module_day_id === d.id),
      }
    }),
  }))

  const submissionMap: Record<string, { status: 'draft' | 'submitted' | 'graded'; grade: 'complete' | 'incomplete' | null; submitted_at?: string | null; is_late?: boolean | null; excused?: boolean }> = Object.fromEntries(
    (submissions ?? []).map(s => [s.assignment_id, { status: s.status, grade: s.grade ?? null, submitted_at: s.submitted_at ?? null, is_late: s.is_late ?? null, excused: !!overrides.get(s.assignment_id)?.excused }])
  )
  // Excused assignments with no submission row still need an entry so they render as Excused
  for (const [assignmentId, o] of overrides) {
    if (o.excused && !submissionMap[assignmentId]) submissionMap[assignmentId] = { status: 'draft', grade: null, excused: true }
  }
  const starredIds = (stars ?? []).map(s => s.resource_id)
  const completedIds = (completions ?? []).map(c => c.resource_id)

  const currentWeek = getCourseWeekNumber(course.start_date, course.end_date ?? null)

  // Enrollment Readiness: how far the student has got (nothing to show in preview, which has no student)
  const enrollmentReadiness = !!course.is_enrollment_readiness
  const onboarding = enrollmentReadiness && !viewer.preview && viewer.enrollmentRole === 'student'
    ? await Promise.all([loadStudentOnboarding(admin, id, viewer.viewerId), loadCohortEquipment(admin, [viewer.viewerId])])
    : null
  const needs = onboarding ? needsFor(onboarding[1].needs, viewer.viewerId) : null
  const toShip = needs ? deviceKindsNeeded(needs) : []
  const shipping = onboarding && needs
    ? shippingStage({ needs, held: onboarding[1].held.get(viewer.viewerId) ?? [], shipments: onboarding[1].shipments.get(viewer.viewerId) ?? [] })
    : 'nothing'

  return (
    <div className="min-h-screen bg-background">
      <StudentTopNav name={viewer.viewerName} role={viewer.viewerRole} />
      <StudentPageBanner viewer={viewer} courseId={id} />

      <div className="flex">
        {/* Left sidebar */}
        <ResizableSidebar>
          <StudentCourseNav courseId={id} courseName={course.name} paidLearners={course.paid_learners ?? false} enrollmentReadiness={enrollmentReadiness} />
        </ResizableSidebar>

        {/* Main content */}
        <div className="flex-1 min-w-0">
          <main id="main-content" tabIndex={-1} className="max-w-3xl mx-auto px-4 py-8 sm:px-6 sm:py-10 focus:outline-none">
            <div className="flex items-center gap-3 mb-2">
              <Link href="/student/courses" className="text-muted-text hover:text-teal-primary text-sm">
                ← My Courses
              </Link>
            </div>

            <div className="flex items-center justify-between gap-4 mb-8">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-dark-text mb-1">Course Outline</h1>
                <div className="flex items-center gap-4 flex-wrap">
                  <p className="text-muted-text text-sm">
                    {course.code}
                    {course.start_date && (
                      <>
                        {' · '}
                        {new Date(course.start_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        {course.end_date && ` – ${new Date(course.end_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
                      </>
                    )}
                  </p>
                  {currentWeek && (
                    <a href={`#week-${currentWeek}`} className="bg-teal-light text-teal-primary text-xs font-semibold px-3 py-1 rounded-full hover:opacity-80 transition-opacity">
                      Week {currentWeek} this week
                    </a>
                  )}
                </div>
              </div>
              {!enrollmentReadiness && (
                <a
                  href={`/student/courses/${id}/info#syllabus`}
                  className="text-sm font-medium text-teal-primary border border-teal-primary/40 px-4 py-2 rounded-lg hover:bg-teal-light transition-colors shrink-0"
                >
                  Syllabus
                </a>
              )}
            </div>

            <PageRefresher />
            {course.readiness_enabled && !readOnly && <ReadinessPreviewCard courseId={id} />}
            {onboarding && (
              <OnboardingProgressCard
                courseId={id}
                done={onboarding[0].progress.done}
                total={onboarding[0].progress.total}
                finished={onboarding[0].finished}
                waitingOnStaff={onboarding[0].progress.toMark}
                needsRevision={onboarding[0].progress.needsRevision}
                equipmentToShip={toShip.length ? kindList(toShip) : null}
                shipping={shipping}
                lastTasks={lastTasks(onboarding[0].progress).map(a => ({ id: a.id, title: a.title }))}
              />
            )}
            {enrollmentReadiness && viewer.preview && (
              <p className="mb-8 rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted-text">
                Students see their Enrollment Readiness progress here, and a congratulations card with Codecademy links once everything is marked Complete.
              </p>
            )}
            {modules.length > 0 ? (
              <CourseOutlineAccordion
                modules={modulesWithCross as Parameters<typeof CourseOutlineAccordion>[0]['modules']}
                courseId={id}
                currentWeek={currentWeek}
                submissionMap={submissionMap}
                initialStarredIds={starredIds}
                initialCompletedIds={completedIds}
                quizzes={quizzes}
                showBonusAssignments
                hideLevelUpBanner={enrollmentReadiness}
                readOnly={readOnly}
              />
            ) : (
              <div className="bg-surface rounded-2xl border border-border p-12 text-center">
                <p className="text-muted-text">No modules available yet.</p>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
