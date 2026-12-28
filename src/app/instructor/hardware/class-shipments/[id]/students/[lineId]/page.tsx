import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipment } from '@/lib/hardware-class-shipments-server'
import { KIND_LABELS } from '@/lib/hardware'
import HardwareShell from '@/components/hardware/HardwareShell'
import ClassShipmentHeader from '@/components/hardware/ClassShipmentHeader'
import AssignEquipmentForm from '@/components/hardware/AssignEquipmentForm'

export const dynamic = 'force-dynamic'

export default async function AssignStudentPage({ params }: { params: Promise<{ id: string; lineId: string }> }) {
  const viewer = await getHardwareViewer({ manage: true })
  const { id, lineId } = await params
  const view = await loadClassShipment(createServiceSupabaseClient(), id)
  const index = view?.rows.findIndex(r => r.line.id === lineId) ?? -1
  if (!view || index < 0) notFound()

  const { rows, devices, available, shipment } = view
  const row = rows[index]
  const base = `/instructor/hardware/class-shipments/${id}`
  const next = rows.slice(index + 1).find(r => r.state === 'to_do' || r.state === 'missing')
  const own = [row.line.laptop_device_id, row.line.wifi_device_id]
    .map(d => (d ? devices.get(d) : undefined)).filter(d => !!d)
    .filter(d => !available.some(a => a.id === d.id))
  const previous = rows[index - 1]

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Class shipments', href: '/instructor/hardware/class-shipments' }, { label: shipment.name, href: base }, { label: row.student.name ?? row.student.email }]}>
      <div className="max-w-3xl mx-auto">
        <ClassShipmentHeader id={id} name={shipment.name} step="assign" assignHref={`${base}/students/${lineId}`} progress={`Student ${index + 1} of ${rows.length}`} />
        <div className="mb-6">
          <h2 className="text-3xl font-bold text-dark-text">{row.student.name ?? row.student.email}</h2>
          <p className="text-sm text-muted-text">{row.student.email}</p>
          {row.held.length > 0 && (
            <p className="text-sm text-dark-text mt-2">
              Already has: {row.held.map(d => `${KIND_LABELS[d.kind].toLowerCase()} ${d.asset_tag}`).join(', ')}
            </p>
          )}
          {row.issues.length > 0 && <p className="text-sm text-amber-700 mt-2">{row.issues.join(' · ')}</p>}
        </div>
        <AssignEquipmentForm
          key={lineId}
          line={row.line}
          studentId={row.student.id}
          wifi={row.wifi}
          heldKinds={row.heldKinds}
          devices={[...own, ...available]}
          nextHref={next ? `${base}/students/${next.line.id}` : null}
          overviewHref={base}
        />
        {previous && (
          <p className="mt-6 text-sm"><Link href={`${base}/students/${previous.line.id}`} className="text-teal-primary hover:underline">← {previous.student.name ?? previous.student.email}</Link></p>
        )}
      </div>
    </HardwareShell>
  )
}
