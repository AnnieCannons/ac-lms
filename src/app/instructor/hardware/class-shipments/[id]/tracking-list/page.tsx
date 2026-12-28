import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipment } from '@/lib/hardware-class-shipments-server'
import { trackingList } from '@/lib/hardware-class-shipments'
import HardwareShell from '@/components/hardware/HardwareShell'
import TrackingListTable from '@/components/hardware/TrackingListTable'

export const dynamic = 'force-dynamic'

/** Names and tracking numbers to copy into a spreadsheet or an email. */
export default async function TrackingListPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getHardwareViewer({ manage: true })
  const { id } = await params
  const view = await loadClassShipment(createServiceSupabaseClient(), id)
  if (!view) notFound()
  const base = `/instructor/hardware/class-shipments/${id}`
  const rows = trackingList(view.rows.map(r => ({ name: r.student.name ?? r.student.email, email: r.student.email, boxes: r.boxes })))

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Class shipments', href: '/instructor/hardware/class-shipments' }, { label: view.shipment.name, href: base }, { label: 'Tracking list' }]}>
      <h1 className="text-2xl font-bold text-dark-text">Tracking list</h1>
      <p className="text-sm text-muted-text mt-1 mb-6">
        Every student in {view.shipment.name}. Tracking numbers appear once a box is marked shipped in <Link href={`${base}/tracking`} className="font-semibold text-teal-primary hover:underline">Add tracking</Link>.
      </p>
      <TrackingListTable rows={rows} fileName={`${view.shipment.name} tracking`} />
    </HardwareShell>
  )
}
