'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClassShipment } from '@/lib/hardware-class-shipment-actions'
import type { Person } from '@/lib/hardware-server'
import StudentPicker from './StudentPicker'
import Card from './Card'
import { inputCls, labelCls } from './DeviceForm'

export type Candidate = { id: string; name: string; note: string }

/**
 * Pick the class, then start the walkthrough. Who's in it follows from who finished, so there
 * are no checkboxes: nothing here can look like (or work as) passing a student.
 */
export default function StartClassShipmentForm({ courses, courseId, courseName, ready, optional, notReady, skipped, openShipments }: {
  courses: { id: string; name: string }[]
  courseId: string | null
  courseName: string
  /** Finished and waiting for equipment: always included */
  ready: Candidate[]
  /** Allowed, but only if staff add them */
  optional: Candidate[]
  /** Haven't finished: shown, never addable */
  notReady: Candidate[]
  /** Already have what they need, or are in another shipment */
  skipped: Candidate[]
  /** Unfinished shipments this course's students are already in */
  openShipments: { id: string; name: string }[]
}) {
  const router = useRouter()
  const [name, setName] = useState(courseName)
  const [added, setAdded] = useState<Candidate[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blockedBy, setBlockedBy] = useState<{ id: string; name: string } | null>(null)
  const included = [...ready, ...added]
  const offered = optional.filter(o => !added.some(a => a.id === o.id))

  function addPerson(p: Person | null) {
    if (!p) return
    setError(null)
    const who = p.name ?? p.email
    if (included.some(c => c.id === p.id)) { setError(`${who} is already included.`); return }
    if (notReady.some(c => c.id === p.id)) { setError(`${who} hasn’t finished Enrollment Readiness, so they can’t be added yet.`); return }
    const skip = skipped.find(c => c.id === p.id && c.note.startsWith('Already in'))
    if (skip) { setError(`${who}: ${skip.note}`); return }
    setAdded(a => [...a, { id: p.id, name: who, note: 'Added by you' }])
  }

  async function start(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setBlockedBy(null)
    const res = await createClassShipment({ name, courseId, studentIds: included.map(c => c.id) })
    if (!res.ok) { setBusy(false); setError(res.error); setBlockedBy(res.openShipment ?? null); return }
    // Replace, so Back goes to the list instead of a form that was already used
    router.replace(`/instructor/hardware/class-shipments/${res.id}`)
  }

  const list = (people: Candidate[], action?: (c: Candidate) => React.ReactNode) => (
    <ul className="flex flex-col divide-y divide-border">
      {people.map(s => (
        <li key={s.id} className="flex flex-wrap items-center gap-x-3 py-2 first:pt-0 last:pb-0 text-sm">
          <span className="font-medium text-dark-text">{s.name}</span>
          <span className="text-xs text-muted-text">{s.note}</span>
          {action && <span className="ml-auto">{action(s)}</span>}
        </li>
      ))}
    </ul>
  )
  const textBtn = 'text-xs font-semibold text-teal-primary hover:underline'

  return (
    <form onSubmit={start} className="flex flex-col gap-6">
      {openShipments.map(s => (
        <p key={s.id} className="badge-amber border rounded-xl px-4 py-3 text-sm">
          You already started <strong>{s.name}</strong> and it isn&apos;t finished.{' '}
          <Link href={`/instructor/hardware/class-shipments/${s.id}`} className="underline font-semibold">Continue it</Link>
        </p>
      ))}
      <Card title="Class">
        <div className="grid sm:grid-cols-2 gap-4">
          {courses.length > 0 && (
            <label className={labelCls}>
              Enrollment Readiness course
              <select className={`${inputCls} mt-1`} value={courseId ?? ''} onChange={e => router.push(`/instructor/hardware/class-shipments/new?course=${e.target.value}`)}>
                {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <label className={labelCls}>
            Shipment name
            <input className={`${inputCls} mt-1`} value={name} onChange={e => setName(e.target.value)} maxLength={120} required />
          </label>
        </div>
      </Card>
      <Card title={`In this shipment · ${included.length}`}>
        {included.length === 0
          ? <p className="text-sm text-muted-text">No one in this course has finished and is waiting for equipment.</p>
          : list(included, c => added.some(a => a.id === c.id) && (
            <button type="button" onClick={() => setAdded(list => list.filter(a => a.id !== c.id))} className={textBtn}>Take out<span className="sr-only"> {c.name}</span></button>
          ))}
      </Card>
      {notReady.length > 0 && (
        <Card title={`Not finished yet · ${notReady.length}`}>
          <p className="text-xs text-muted-text mb-3">They can&apos;t be sent equipment until their Enrollment Readiness work is marked Complete. They&apos;re added to this shipment automatically after that.</p>
          {list(notReady, c => courseId && (
            <Link href={`/instructor/onboarding/${courseId}/students/${c.id}`} className={textBtn}>See what&apos;s left<span className="sr-only"> for {c.name}</span></Link>
          ))}
        </Card>
      )}
      {skipped.length > 0 && <Card title={`Not included · ${skipped.length}`}>{list(skipped)}</Card>}
      <Card title="Add someone else">
        {offered.length > 0 && (
          <div className="mb-4">
            {list(offered, c => <button type="button" onClick={() => setAdded(a => [...a, c])} className={textBtn}>Add<span className="sr-only"> {c.name}</span></button>)}
          </div>
        )}
        <StudentPicker key={added.length} value={null} onChange={addPerson} />
      </Card>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}{blockedBy && <> <Link href={`/instructor/hardware/class-shipments/${blockedBy.id}`} className="underline font-semibold">Continue it</Link></>}
        </p>
      )}
      <div>
        <button type="submit" disabled={busy || included.length === 0 || !name.trim()} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-60">
          {busy ? 'Starting…' : `Start with ${included.length} ${included.length === 1 ? 'student' : 'students'}`}
        </button>
      </div>
    </form>
  )
}
