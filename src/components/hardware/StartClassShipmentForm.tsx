'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClassShipment } from '@/lib/hardware-class-shipment-actions'
import type { Person } from '@/lib/hardware-server'
import StudentPicker from './StudentPicker'
import Card from './Card'
import { inputCls, labelCls } from './DeviceForm'

export type Candidate = { id: string; name: string; email: string; note: string; checked: boolean; blocked: boolean }

/** Pick the class and the students, then start the walkthrough. */
export default function StartClassShipmentForm({ courses, courseId, courseName, students, others }: {
  courses: { id: string; name: string }[]
  courseId: string | null
  courseName: string
  students: Candidate[]
  /** On the waitlist but not in this course */
  others: Candidate[]
}) {
  const router = useRouter()
  const [name, setName] = useState(courseName)
  const [chosen, setChosen] = useState(() => new Set(students.filter(s => s.checked).map(s => s.id)))
  const [added, setAdded] = useState<Candidate[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = (id: string, on: boolean) => setChosen(prev => {
    const next = new Set(prev)
    if (on) next.add(id); else next.delete(id)
    return next
  })

  function addPerson(p: Person | null) {
    if (!p) return
    const known = [...students, ...others, ...added].find(c => c.id === p.id)
    if (known?.blocked) { setError(`${known.name}: ${known.note}`); return }
    setError(null)
    if (!known) setAdded(a => [...a, { id: p.id, name: p.name ?? p.email, email: p.email, note: 'Added by you', checked: true, blocked: false }])
    toggle(p.id, true)
  }

  async function start(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await createClassShipment({ name, courseId, studentIds: [...chosen] })
    if (!res.ok) { setBusy(false); setError(res.error); return }
    router.push(`/instructor/hardware/class-shipments/${res.id}`)
  }

  const list = (people: Candidate[]) => (
    <ul className="flex flex-col divide-y divide-border">
      {people.map(s => (
        <li key={s.id} className="py-2 first:pt-0 last:pb-0">
          <label className={`flex flex-wrap items-center gap-x-3 text-sm ${s.blocked ? 'opacity-60' : ''}`}>
            <input type="checkbox" checked={chosen.has(s.id)} disabled={s.blocked} onChange={e => toggle(s.id, e.target.checked)} />
            <span className="font-medium text-dark-text">{s.name}</span>
            <span className="text-xs text-muted-text">{s.note}</span>
          </label>
        </li>
      ))}
    </ul>
  )

  return (
    <form onSubmit={start} className="flex flex-col gap-6">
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
      <Card title={`Students in this course · ${students.length}`}>
        {students.length === 0 ? <p className="text-sm text-muted-text">No students in this course.</p> : list(students)}
      </Card>
      {others.length > 0 && <Card title={`Also on the waitlist · ${others.length}`}>{list(others)}</Card>}
      <Card title="Add someone else">
        {added.length > 0 && <div className="mb-4">{list(added)}</div>}
        <StudentPicker key={added.length} value={null} onChange={addPerson} />
      </Card>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div>
        <button type="submit" disabled={busy || chosen.size === 0 || !name.trim()} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-60">
          {busy ? 'Starting…' : `Start with ${chosen.size} ${chosen.size === 1 ? 'student' : 'students'}`}
        </button>
      </div>
    </form>
  )
}
