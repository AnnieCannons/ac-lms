import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadWaitlist } from '@/lib/hardware-server'
import { loadOpenLineStudents } from '@/lib/hardware-class-shipments-server'
import { loadCohortEquipment, loadCohortStudents, loadCohorts, loadFinishedAt } from '@/lib/onboarding-server'
import { pickDefaultCohort, sortCohorts } from '@/lib/onboarding'
import { pacificToday } from '@/lib/hardware-reminders'
import { kindList } from '@/lib/hardware-shipping'
import type { DeviceKind } from '@/lib/hardware'
import HardwareShell from '@/components/hardware/HardwareShell'
import StartClassShipmentForm, { type Candidate } from '@/components/hardware/StartClassShipmentForm'

export const dynamic = 'force-dynamic'

export default async function NewClassShipmentPage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const viewer = await getHardwareViewer({ manage: true })
  const params = await searchParams
  const admin = createServiceSupabaseClient()
  const today = pacificToday()
  const cohorts = sortCohorts(await loadCohorts(admin), today)
  const course = cohorts.find(c => c.id === params.course) ?? pickDefaultCohort(cohorts, today)

  const [students, finishedAt, waitlist, open] = await Promise.all([
    course ? loadCohortStudents(admin, course.id) : Promise.resolve([]),
    course ? loadFinishedAt(admin, course.id) : Promise.resolve(new Map<string, string>()),
    loadWaitlist(admin),
    loadOpenLineStudents(admin),
  ])
  const waiting = new Map<string, DeviceKind[]>()
  for (const w of waitlist) waiting.set(w.student.id, [...(waiting.get(w.student.id) ?? []), w.kind])
  const inCourse = new Set(students.map(s => s.id))
  const others = [...new Map(waitlist.filter(w => !inCourse.has(w.student.id)).map(w => [w.student.id, w.student])).values()]
  const equipment = await loadCohortEquipment(admin, students.map(s => s.id))

  const candidate = (s: { id: string; name: string | null; email: string }, fromCourse: boolean): Candidate => {
    const kinds = waiting.get(s.id) ?? []
    const busy = open.get(s.id)
    const laptop = equipment.held.get(s.id)?.find(d => d.kind === 'laptop' && d.status !== 'awaiting_return')
    return {
      id: s.id,
      name: s.name ?? s.email,
      email: s.email,
      blocked: !!busy,
      checked: fromCourse && !busy && kinds.includes('laptop'),
      note: busy ? `Already in ${busy}`
        : kinds.length ? `Waiting for a ${kindList(kinds)}`
        : laptop ? `Has ${laptop.asset_tag}`
        : finishedAt.has(s.id) ? 'Finished, not on the waitlist' : 'Hasn’t finished Enrollment Readiness',
    }
  }

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Hardware', href: '/instructor/hardware' }, { label: 'Class shipments', href: '/instructor/hardware/class-shipments' }, { label: 'Start' }]}>
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold text-dark-text">Start a class shipment</h1>
        <p className="text-sm text-muted-text mt-1 mb-6">Choose who&apos;s getting equipment. Students waiting for a laptop are already ticked. Next you&apos;ll go through them one at a time.</p>
        <StartClassShipmentForm
          key={course?.id ?? 'none'}
          courses={cohorts.map(c => ({ id: c.id, name: c.name }))}
          courseId={course?.id ?? null}
          courseName={course?.name ?? ''}
          students={students.map(s => candidate(s, true))}
          others={others.map(s => candidate(s, false))}
        />
      </div>
    </HardwareShell>
  )
}
