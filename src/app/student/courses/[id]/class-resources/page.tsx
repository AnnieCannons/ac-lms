import { redirect } from 'next/navigation'
import Link from 'next/link'
import StudentTopNav from '@/components/ui/StudentTopNav'
import StudentCourseNav from '@/components/ui/StudentCourseNav'
import ResizableSidebar from '@/components/ui/ResizableSidebar'
import ResourceOutline from '@/components/ui/ResourceOutline'
import StudentPageBanner from '@/components/ui/StudentPageBanner'
import { getStudentCourseViewer } from '@/lib/student-course-viewer'
import { isLive, livePostgrestFilter } from '@/lib/publish-schedule'

export default async function StudentClassResourcesPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const viewer = await getStudentCourseViewer(id)
  const { supabase, studentDb, readOnly } = viewer

  const { data: course } = await supabase
    .from('courses')
    .select('id, name, code, paid_learners, is_enrollment_readiness')
    .eq('id', id)
    .single()

  if (!course) redirect('/student/courses')

  // Enrollment Readiness courses don't have this section

  if (course.is_enrollment_readiness) redirect(`/student/courses/${id}`)

  const [{ data: rawModules }, { data: stars }, { data: completions }] = await Promise.all([
    supabase
      .from('modules')
      .select('id, title, week_number, order, module_days(id, day_name, order, resources!module_day_id(id, type, title, content, description, order, instructor_only, published))')
      .eq('course_id', id)
      .or(livePostgrestFilter())
      .order('order', { ascending: true }),
    studentDb.from('resource_stars').select('resource_id').eq('user_id', viewer.viewerId),
    studentDb.from('resource_completions').select('resource_id').eq('user_id', viewer.viewerId),
  ])

  const modules = (rawModules ?? [])
    .filter(m => !m.title?.includes('DO NOT PUBLISH'))
    .map(m => ({
      ...m,
      module_days: (m.module_days ?? []).map(d => ({
        ...d,
        resources: (d.resources ?? []).filter((r: { instructor_only?: boolean; published?: boolean }) => !r.instructor_only && r.published !== false),
      })),
    }))
  const starredIds = (stars ?? []).map(s => s.resource_id)
  const completedIds = (completions ?? []).map(c => c.resource_id)

  return (
    <div className="min-h-screen bg-background">
      <StudentTopNav name={viewer.viewerName} role={viewer.viewerRole} />
      <StudentPageBanner viewer={viewer} courseId={id} />

      <div className="flex">
        <ResizableSidebar>
          <StudentCourseNav courseId={id} courseName={course.name} paidLearners={course.paid_learners ?? false} enrollmentReadiness={course.is_enrollment_readiness ?? false} />
        </ResizableSidebar>

        <div className="flex-1 min-w-0">
          <main id="main-content" tabIndex={-1} className="max-w-3xl mx-auto px-8 py-10 focus:outline-none">
            <div className="flex items-center gap-3 mb-2">
              <Link href="/student/courses" className="text-muted-text hover:text-teal-primary text-sm">
                ← My Courses
              </Link>
            </div>

            <div className="mb-8">
              <h1 className="text-2xl font-bold text-dark-text mb-1">Class Resources</h1>
              <p className="text-muted-text text-sm">{course.code}</p>
            </div>

            <ResourceOutline
              modules={modules as Parameters<typeof ResourceOutline>[0]['modules']}
              courseId={id}
              mode="resources"
              initialStarredIds={starredIds}
              initialCompletedIds={completedIds}
              readOnly={readOnly}
            />
          </main>
        </div>
      </div>
    </div>
  )
}
