import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadWaitlist, type Person } from '@/lib/hardware-server'
import { loadOpenLineStudents, loadUnfinishedStudents } from '@/lib/hardware-class-shipments-server'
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

  const unfinished = await loadUnfinishedStudents(admin, others.map(s => s.id), today)

  const openHere = [...new Map(students.map(s => open.get(s.id)).filter(o => !!o).map(o => [o.id, o])).values()]

  const person = (s: Person, note: string): Candidate => ({ id: s.id, name: s.name ?? s.email, note })
  const ready: Candidate[] = []
  const optional: Candidate[] = []
  const notReady: Candidate[] = []
  const skipped: Candidate[] = []
  for (const s of students) {
    const kinds = waiting.get(s.id) ?? []
    const busy = open.get(s.id)
    const laptop = equipment.held.get(s.id)?.find(d => d.kind === 'laptop' && d.status !== 'awaiting_return')
    if (busy) skipped.push(person(s, `Already in ${busy.name}`))
    else if (!finishedAt.has(s.id)) notReady.push(person(s, ''))
    else if (kinds.length) ready.push(person(s, `Needs a ${kindList(kinds)}`))
    else if (laptop) skipped.push(person(s, `Already has ${laptop.asset_tag}`))
    else optional.push(person(s, 'Finished, but not on the waitlist'))
  }
  for (const s of others) {
    if (open.has(s.id) || unfinished.has(s.id)) continue
    optional.push(person(s, `Not in this course. Waiting for a ${kindList(waiting.get(s.id) ?? [])}`))
  }

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Hardware', href: '/instructor/hardware' }, { label: 'Class shipments', href: '/instructor/hardware/class-shipments' }, { label: 'Start' }]}>
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold text-dark-text">Start a class shipment</h1>
        <p className="text-sm text-muted-text mt-1 mb-6">Everyone who finished Enrollment Readiness and is waiting for equipment is included. Next you&apos;ll go through them one at a time.</p>
        <StartClassShipmentForm
          key={course?.id ?? 'none'}
          courses={cohorts.map(c => ({ id: c.id, name: c.name }))}
          courseId={course?.id ?? null}
          courseName={course?.name ?? ''}
          ready={ready}
          optional={optional}
          notReady={notReady}
          skipped={skipped}
          openShipments={openHere}
        />
      </div>
    </HardwareShell>
  )
}
