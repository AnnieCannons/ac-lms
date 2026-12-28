'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { addToClassShipment, deleteClassShipment, removeFromClassShipment } from '@/lib/hardware-class-shipment-actions'
import type { Person } from '@/lib/hardware-server'
import StudentPicker from './StudentPicker'

export function AddStudentButton({ classShipmentId }: { classShipmentId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add(p: Person | null) {
    if (!p) return
    setError(null)
    const res = await addToClassShipment(classShipmentId, p.id)
    if (!res.ok) { setError(res.error); return }
    setOpen(false)
    router.refresh()
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-xs font-semibold text-teal-primary hover:underline">+ Add a student</button>
  return (
    <div className="basis-full py-3">
      <StudentPicker value={null} onChange={add} />
      {error && <p role="alert" className="text-sm text-red-600 mt-1">{error}</p>}
      <button type="button" onClick={() => { setOpen(false); setError(null) }} className="mt-2 text-xs font-semibold text-muted-text hover:text-dark-text">Cancel</button>
    </div>
  )
}

export function RemoveStudentButton({ lineId, name }: { lineId: string; name: string }) {
  const router = useRouter()
  async function remove() {
    if (!window.confirm(`Take ${name} out of this shipment? Any equipment assigned to them becomes available again.`)) return
    const res = await removeFromClassShipment(lineId)
    if (!res.ok) window.alert(res.error)
    router.refresh()
  }
  return <button type="button" onClick={remove} className="ml-4 text-xs font-semibold text-muted-text hover:text-red-600">Remove<span className="sr-only"> {name}</span></button>
}

export function CancelShipmentButton({ classShipmentId }: { classShipmentId: string }) {
  const router = useRouter()
  async function cancel() {
    if (!window.confirm('Cancel this class shipment? The choices you made here are deleted and the equipment becomes available again. Wifi choices stay on each student.')) return
    const res = await deleteClassShipment(classShipmentId)
    if (!res.ok) { window.alert(res.error); router.refresh(); return }
    router.push('/instructor/hardware/class-shipments')
    router.refresh()
  }
  return <button type="button" onClick={cancel} className="text-xs font-semibold text-muted-text hover:text-red-600">Cancel this shipment</button>
}
