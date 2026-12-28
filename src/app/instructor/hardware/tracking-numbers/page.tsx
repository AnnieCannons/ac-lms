import Link from 'next/link'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipment, loadClassShipments } from '@/lib/hardware-class-shipments-server'
import { trackingEmail, trackingList } from '@/lib/hardware-class-shipments'
import HardwareShell from '@/components/hardware/HardwareShell'
import ClassShipmentPicker from '@/components/hardware/ClassShipmentPicker'
import TrackingListTable from '@/components/hardware/TrackingListTable'

export const dynamic = 'force-dynamic'

/** A class shipment's names, emails and tracking numbers, to copy into a spreadsheet or email. */
export default async function TrackingNumbersPage({ searchParams }: { searchParams: Promise<{ shipment?: string }> }) {
  const viewer = await getHardwareViewer({ manage: true })
  const params = await searchParams
  const admin = createServiceSupabaseClient()
  const shipments = await loadClassShipments(admin)
  const selected = shipments.find(s => s.id === params.shipment) ?? shipments[0]
  const view = selected ? await loadClassShipment(admin, selected.id) : null
  const rows = trackingList((view?.rows ?? []).map(r => ({ name: r.student.name ?? r.student.email, email: r.student.email, boxes: r.boxes })))

  const emails = (view?.rows ?? []).map(r => trackingEmail(r.student.name, r.boxes))

  return (
    <HardwareShell viewer={viewer} active="tracking-numbers" breadcrumbs={[{ label: 'Hardware', href: '/instructor/hardware' }, { label: 'Tracking numbers' }]}>
      <h1 className="text-2xl font-bold text-dark-text">Tracking numbers</h1>
      <p className="text-sm text-muted-text mt-1 mb-6">Names and tracking numbers for a class shipment, ready to copy when you email students. Write email makes the message for you.</p>
      {!view ? (
        <p className="text-sm text-muted-text">
          No class shipments yet. <Link href="/instructor/hardware/class-shipments/new" className="font-semibold text-teal-primary hover:underline">Start a class shipment</Link>
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          <div>
            <ClassShipmentPicker shipments={shipments.map(s => ({ id: s.id, name: s.name }))} selected={view.shipment.id} />
            <p className="text-xs text-muted-text mt-2">
              A number appears once its box is marked shipped. <Link href={`/instructor/hardware/class-shipments/${view.shipment.id}/tracking`} className="font-semibold text-teal-primary hover:underline">Add tracking</Link>
            </p>
          </div>
          <TrackingListTable key={view.shipment.id} rows={rows} emails={emails} fileName={`${view.shipment.name} tracking`} />
        </div>
      )}
    </HardwareShell>
  )
}
