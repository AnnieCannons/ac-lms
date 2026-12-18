import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import StudentTopNav from '@/components/ui/StudentTopNav'
import HtmlContent from '@/components/ui/HtmlContent'
import SubmissionForm from '@/components/ui/SubmissionForm'
import { type CommentEntry } from '@/components/ui/SubmissionComments'
import StudentPageBanner from '@/components/ui/StudentPageBanner'
import { getStudentCourseViewer } from '@/lib/student-course-viewer'
import ResizableSidebar from '@/components/ui/ResizableSidebar'
import StudentCourseNav from '@/components/ui/StudentCourseNav'
import { LateBadge, DueDatePill, ExcusedBadge } from '@/components/ui/AssignmentDueStatus'
import GradeHistoryList, { type GradeHistoryEntry } from '@/components/ui/GradeHistoryList'
import RequestExtensionButton from '@/components/ui/RequestExtensionButton'
import { getExtensionRequestForStudent } from '@/lib/extension-actions'
import { getAssignmentSkillsForStudent } from '@/lib/confidence-tracker-actions'
import { isConfidenceRatingsEnabled } from '@/lib/feature-flags'
import GoalCheckoff from '@/components/ui/GoalCheckoff'
import { isLive, livePostgrestFilter } from '@/lib/publish-schedule'

export default async function StudentAssignmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; assignmentId: string }>
  searchParams: Promise<{ filter?: string }>
}) {
  const { id, assignmentId } = await params
  const { filter: backFilter } = await searchParams
  const viewer = await getStudentCourseViewer(id)
  const { supabase, studentDb, profile, preview, readOnly } = viewer

  const isObserver = viewer.enrollmentRole === 'observer'

  const { data: assignment } = await supabase
    .from('assignments')
    .select('id, title, description, how_to_turn_in, due_date, module_day_id, published, publish_at, submission_required, skill_tags, is_bonus, is_optional, goal_checkoff_label')
    .eq('id', assignmentId)
    .or(livePostgrestFilter())
    .single()

  if (!assignment) redirect(`/student/courses/${id}`)

  const { data: day } = await supabase
    .from('module_days')
    .select('id, day_name, module_id, modules(id, title, week_number, course_id)')
    .eq('id', assignment.module_day_id)
    .single()

  // Verify the assignment actually belongs to this course
  const dayModule = Array.isArray(day?.modules) ? day?.modules[0] : day?.modules
  if (!day || (dayModule as { course_id: string } | null)?.course_id !== id) {
    redirect(`/student/courses/${id}`)
  }

  let admin: ReturnType<typeof createServiceSupabaseClient> | null = null
  try { admin = createServiceSupabaseClient() } catch { /* service role key not configured */ }

  // checklist_items: RLS may restrict student reads, so use service role
  const { data: checklistItems } = admin
    ? await admin
        .from('checklist_items')
        .select('id, text, description, order, required')
        .eq('assignment_id', assignmentId)
        .order('order', { ascending: true })
    : await supabase
        .from('checklist_items')
        .select('id, text, description, order, required')
        .eq('assignment_id', assignmentId)
        .order('order', { ascending: true })

  const { data: course } = await supabase
    .from('courses')
    .select('id, name, code, paid_learners, is_enrollment_readiness')
    .eq('id', id)
    .single()

  const { data: existingSubmission } = admin
    ? await admin
        .from('submissions')
        .select('id, submission_type, content, status, grade, submitted_at, student_comment')
        .eq('assignment_id', assignmentId)
        .eq('student_id', viewer.viewerId)
        .maybeSingle()
    : await supabase
        .from('submissions')
        .select('id, submission_type, content, status, grade, submitted_at')
        .eq('assignment_id', assignmentId)
        .eq('student_id', viewer.viewerId)
        .maybeSingle()

  const { data: submissionHistory } = await studentDb
    .from('submission_history')
    .select('id, submission_type, content, submitted_at')
    .eq('assignment_id', assignmentId)
    .eq('student_id', viewer.viewerId)
    .order('submitted_at', { ascending: false })

  // Confidence Tracker v2, Phase 2+: gated behind a flag until the full feature (through
  // Phase 6) is ready, so students never see a partial rollout. Phase 1's tagging stays
  // live regardless — this only controls whether tagged skills are ever surfaced here.
  // Read-only viewing never rates anything, and these reads are scoped to the logged-in user
  const { skills: confidenceSkills } = isConfidenceRatingsEnabled() && !readOnly
    ? await getAssignmentSkillsForStudent(assignmentId)
    : { skills: [] }

  const { data: gradeHistory } = (admin && existingSubmission)
    ? await admin
        .from('grade_history')
        .select('id, grade, graded_at')
        .eq('submission_id', existingSubmission.id)
        .order('graded_at', { ascending: false })
    : { data: [] }

  const { data: override } = admin
    ? await admin
        .from('assignment_overrides')
        .select('due_date, excused')
        .eq('assignment_id', assignmentId)
        .eq('student_id', viewer.viewerId)
        .maybeSingle()
    : { data: null }

  const effectiveDueDate = (override?.due_date ?? null) ? override!.due_date : assignment.due_date
  const isExcused = override?.excused ?? false

  const isStudent = !preview && !readOnly && viewer.enrollmentRole === 'student'

  // "I met my goal" check-off, when the instructor turned it on for this assignment
  const { data: goalClaim } = (admin && assignment.goal_checkoff_label)
    ? await admin
        .from('assignment_goal_claims')
        .select('confirmed_at, excused_assignment_ids')
        .eq('assignment_id', assignmentId)
        .eq('student_id', viewer.viewerId)
        .maybeSingle()
    : { data: null }
  const existingExtensionRequest = isStudent && admin
    ? await getExtensionRequestForStudent(assignmentId, viewer.viewerId)
    : null

  // Instructor's checklist responses (read-only for student)
  const { data: instructorResponses } = (admin && existingSubmission)
    ? await admin
        .from('checklist_responses')
        .select('checklist_item_id, checked')
        .eq('submission_id', existingSubmission.id)
    : { data: [] }

  // Student's own checklist progress (use service role to bypass RLS)
  const { data: studentProgress } = admin
    ? await admin
        .from('student_checklist_progress')
        .select('checklist_item_id, checked')
        .eq('student_id', viewer.viewerId)
        .in('checklist_item_id', (checklistItems ?? []).map(i => i.id))
    : { data: [] }

  const initialChecked: Record<string, boolean> = {}
  ;(checklistItems ?? []).forEach(i => { initialChecked[i.id] = false })
  ;(studentProgress ?? []).forEach(r => { initialChecked[r.checklist_item_id] = r.checked })

  const instructorResponseMap = new Map(
    (instructorResponses ?? []).map(r => [r.checklist_item_id, r.checked])
  )
  const hasInstructorReview = (instructorResponses ?? []).length > 0

  const { data: rawComments } = (admin && existingSubmission)
    ? await admin
        .from('submission_comments')
        .select('id, content, created_at, author_id, users(name, role)')
        .eq('submission_id', existingSubmission.id)
        .order('created_at', { ascending: true })
    : { data: [] }

  const initialComments: CommentEntry[] = (rawComments ?? []).map(c => {
    const u = Array.isArray(c.users) ? c.users[0] : c.users
    return {
      id: c.id,
      content: c.content,
      created_at: c.created_at,
      author_id: c.author_id,
      author_name: (u as { name: string; role: string } | null)?.name ?? 'Unknown',
      author_role: (u as { name: string; role: string } | null)?.role ?? 'instructor',
    }
  })

  const parentModule = Array.isArray(day?.modules) ? day?.modules[0] : day?.modules

  return (
    <div className="min-h-screen bg-background">
      <StudentTopNav name={viewer.viewerName} role={viewer.viewerRole} />
      <StudentPageBanner viewer={viewer} courseId={id} />
      <div className="flex">
        <ResizableSidebar>
          <StudentCourseNav courseId={id} courseName={course?.name ?? ''} paidLearners={course?.paid_learners ?? false} enrollmentReadiness={course?.is_enrollment_readiness ?? false} />
        </ResizableSidebar>
        <div className="flex-1 min-w-0">
      <main id="main-content" tabIndex={-1} className="max-w-3xl mx-auto px-4 py-8 sm:px-6 sm:py-12 focus:outline-none">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-muted-text mb-6 flex-wrap">
          <Link href="/student/courses" className="hover:text-teal-primary">My Courses</Link>
          <span className="text-border">/</span>
          <Link href={`/student/courses/${id}`} className="hover:text-teal-primary">{course?.name}</Link>
          {backFilter ? (
            <>
              <span className="text-border">/</span>
              <Link href={`/student/courses/${id}/assignments?filter=${backFilter}`} className="hover:text-teal-primary">
                Grades
              </Link>
            </>
          ) : day ? (
            <>
              <span className="text-border">/</span>
              <Link href={`/student/courses/${id}/days/${day.id}`} className="hover:text-teal-primary">
                {day.day_name}
              </Link>
            </>
          ) : null}
          <span className="text-border">/</span>
          <span className="text-dark-text font-medium truncate max-w-[200px]">{assignment.title}</span>
        </div>

        <div className="flex items-start justify-between gap-4 mb-1 flex-wrap">
          <div className="flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-dark-text mb-2">{assignment.title}</h1>
            {((assignment.skill_tags ?? []).length > 0 || assignment.is_bonus || assignment.is_optional) && (
              <div className="flex flex-wrap gap-1.5 mb-1">
                {assignment.is_bonus && (
                  <span className="text-xs font-medium bg-purple-light text-purple-primary border border-purple-primary/30 rounded-full px-2.5 py-1">Bonus</span>
                )}
                {assignment.is_optional && (
                  <span className="text-xs font-medium bg-teal-light text-teal-primary border border-teal-primary/30 rounded-full px-2.5 py-1">Optional</span>
                )}
                {(assignment.skill_tags ?? []).map((tag: string) => (
                  <span key={tag} className="text-xs font-medium bg-teal-light text-teal-primary border border-teal-primary/30 rounded-full px-2.5 py-1">{tag}</span>
                ))}
              </div>
            )}
          </div>
          {existingSubmission?.grade === 'complete' && (
            <span className="status-complete-btn shrink-0 text-sm font-semibold px-4 py-1.5 rounded-full border">
              Complete ✓
            </span>
          )}
          {existingSubmission?.grade === 'incomplete' && (
            <span className="status-revision-btn shrink-0 text-sm font-semibold px-4 py-1.5 rounded-full border">
              Needs Revision
            </span>
          )}
          <LateBadge dueDate={effectiveDueDate} isExcused={isExcused || !!assignment.is_optional} hasSubmission={!!existingSubmission} />
          {isExcused && <ExcusedBadge size="md" />}
        </div>
        <div className="flex items-center gap-3 mb-8 flex-wrap">
          {parentModule && (
            <p className="text-muted-text text-sm">{parentModule.title}</p>
          )}
          {effectiveDueDate && (
            <DueDatePill
              dueDate={effectiveDueDate}
              isExcused={isExcused || !!assignment.is_optional}
              isResolved={existingSubmission?.grade === 'complete' || existingSubmission?.grade === 'incomplete' || existingSubmission?.status === 'submitted'}
            />
          )}
        </div>

        {/* Extension request button — students, plus a non-submitting preview in Student View; not observers */}
        {(isStudent || (preview && !readOnly)) && (
          <div className="mb-6">
            <RequestExtensionButton
              preview={!isStudent}
              assignmentId={assignmentId}
              courseId={id}
              existingRequest={existingExtensionRequest}
              assignmentTitle={assignment.title}
              dueDate={effectiveDueDate}
              hasSubmitted={!!existingSubmission && existingSubmission.status !== 'draft'}
            />
          </div>
        )}

        <div className="flex flex-col gap-6">
          {/* Instructions */}
          {assignment.description && (
            <div className="bg-surface rounded-2xl border border-border p-6">
              <p className="text-xs font-semibold text-muted-text uppercase tracking-wide mb-4">Instructions</p>
              <HtmlContent
                html={assignment.description}
                className="text-sm text-dark-text leading-relaxed [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h2]:font-bold [&_h2]:text-base [&_h2]:mb-2 [&_h3]:font-semibold [&_h3]:mb-1 [&_strong]:font-bold [&_a]:text-teal-primary [&_a]:underline [&_p]:mb-3 [&_li]:mb-1"
              />
            </div>
          )}

          {/* No checklist message */}
          {checklistItems && checklistItems.length === 0 && (
            <div className="bg-surface rounded-2xl border border-border p-6">
              <p className="text-xs font-semibold text-muted-text uppercase tracking-wide mb-1">Checklist</p>
              <p className="text-sm text-muted-text">There is no checklist for this assignment.</p>
            </div>
          )}

          {/* How to turn in */}
          {assignment.how_to_turn_in && (
            <div className="bg-surface rounded-2xl border border-border p-6">
              <p className="text-xs font-semibold text-muted-text uppercase tracking-wide mb-4">How to turn this in</p>
              <HtmlContent
                html={assignment.how_to_turn_in}
                className="text-sm text-dark-text leading-relaxed [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-bold [&_a]:text-teal-primary [&_a]:underline [&_p]:mb-3"
              />
            </div>
          )}

          {/* Submission form (includes student checklist when items exist) */}
          {assignment.submission_required !== false ? (
            <SubmissionForm
              assignmentId={assignmentId}
              studentId={viewer.viewerId}
              courseId={id}
              existingSubmission={existingSubmission ?? null}
              initialHistory={submissionHistory ?? []}
              confidenceSkills={confidenceSkills}
              checklistItems={checklistItems ?? undefined}
              initialChecked={initialChecked}
              instructorResponseMap={hasInstructorReview ? instructorResponseMap : undefined}
              isObserver={isObserver}
              isStudentPreview={preview}
              viewingAs={viewer.impersonation?.studentName}
              initialComments={initialComments}
              currentUserName={profile?.name ?? 'Student'}
              currentUserRole={profile?.role ?? 'student'}
              optionalClosesOn={assignment.is_optional ? effectiveDueDate : null}
            />
          ) : (
            <div className="bg-surface rounded-2xl border border-border p-6">
              <p className="text-xs font-semibold text-muted-text uppercase tracking-wide mb-2">Submission</p>
              <p className="text-sm text-muted-text">No submission needed — your instructor will check this off directly.</p>
            </div>
          )}

          {assignment.goal_checkoff_label && (
            <GoalCheckoff
              assignmentId={assignmentId}
              courseId={id}
              label={assignment.goal_checkoff_label}
              initialClaimed={!!goalClaim}
              confirmed={!!goalClaim?.confirmed_at}
              excusedCount={goalClaim?.excused_assignment_ids?.length ?? 0}
              disabled={!isStudent}
            />
          )}

          {/* Grade history */}
          {gradeHistory && gradeHistory.length > 0 && (
            <GradeHistoryList entries={gradeHistory as GradeHistoryEntry[]} />
          )}

        </div>
      </main>
        </div>
      </div>
    </div>
  )
}
