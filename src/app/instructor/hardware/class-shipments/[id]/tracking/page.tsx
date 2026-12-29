import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipment } from '@/lib/hardware-class-shipments-server'
import { kindList, shipmentLabel } from '@/lib/hardware-shipping'
import { formatDateOnly } from '@/lib/hardware'
import { pacificToday } from '@/lib/hardware-reminders'
import HardwareShell from '@/components/hardware/HardwareShell'
import Card from '@/components/hardware/Card'
import ClassShipmentHeader from '@/components/hardware/ClassShipmentHeader'
import TrackingForm, { type TrackingBox } from '@/components/hardware/TrackingForm'

export const dynamic = 'force-dynamic'

export default async function TrackingPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getHardwareViewer({ manage: true })
  const { id } = await params
  const admin = createServiceSupabaseClient()
  const [view, { data: numbers }] = await Promise.all([
    loadClassShipment(admin, id),
    // So a label that's already saved (here or on a student's page) isn't filled in again
    admin.from('hardware_shipments').select('tracking_number').neq('tracking_number', '').order('created_at', { ascending: false }).limit(1000),
  ])
  if (!view) notFound()
  const { shipment, rows, devices } = view
  const base = `/instructor/hardware/class-shipments/${id}`

  const all = rows.flatMap(r => r.boxes.map(box => ({ row: r, box, name: r.student.name ?? r.student.email })))
  const open = all.filter(b => !b.box.shipmentId && b.row.line.wifi_kind !== null)
  const toForm = ({ row, box, name }: (typeof all)[number]): TrackingBox => ({
    lineId: row.line.id,
    boxKey: box.key,
    studentId: row.student.id,
    name,
    email: row.student.email,
    contents: box.vendor
      ? `${kindList(box.kinds)} from ${row.line.wifi_vendor}`
      : box.deviceIds.map(d => devices.get(d)?.asset_tag ?? '').filter(Boolean).join(' + '),
    needsDevice: box.vendor && !row.line.wifi_device_id ? row.line.wifi_kind as 'hotspot' | 'booster' : null,
  })
  const ours = open.filter(b => !b.box.vendor && b.box.issues.length === 0).map(toForm)
  const vendor = open.filter(b => b.box.vendor).map(toForm)
  const notReady = rows.filter(r => r.state === 'to_do' || r.state === 'missing')
  const shipped = all.filter(b => b.box.shipmentId)
  const start = notReady[0] ?? rows[0]

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Class shipments', href: '/instructor/hardware/class-shipments' }, { label: shipment.name, href: base }, { label: 'Tracking' }]}>
      <ClassShipmentHeader id={id} name={shipment.name} step="tracking" assignHref={start ? `${base}/students/${start.line.id}` : null} progress={`${ours.length + vendor.length} ${ours.length + vendor.length === 1 ? 'box' : 'boxes'} waiting for tracking · ${shipped.length} shipped`} />
      <div className="flex flex-col gap-6">
        <TrackingForm ours={ours} vendor={vendor} today={pacificToday()} recorded={((numbers ?? []) as { tracking_number: string }[]).map(n => n.tracking_number)} />
        {notReady.length > 0 && (
          <Card title={`Not ready yet · ${notReady.length}`}>
            <ul className="flex flex-col gap-2 text-sm">
              {notReady.map(r => (
                <li key={r.line.id}>
                  <Link href={`${base}/students/${r.line.id}`} className="font-semibold text-teal-primary hover:underline">{r.student.name ?? r.student.email}</Link>
                  <span className="text-muted-text"> · {r.issues.join(' · ') || 'Not gone through yet'}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {shipped.length > 0 && (
          <Card title={`Shipped · ${shipped.length}`} action={<Link href={`/instructor/hardware/tracking-numbers?shipment=${id}`} className="text-xs font-semibold text-teal-primary hover:underline">Copy tracking numbers</Link>}>
            <ul className="flex flex-col gap-2 text-sm">
              {shipped.map(({ row, box, name }) => (
                <li key={`${row.line.id}-${box.key}`} className="flex flex-wrap gap-x-3">
                  <Link href={`/instructor/hardware/students/${row.student.id}`} className="font-semibold text-dark-text hover:text-teal-primary">{name}</Link>
                  <span className="text-muted-text">{box.deviceIds.map(d => devices.get(d)?.asset_tag ?? '').filter(Boolean).join(' + ')}</span>
                  {box.shipment && <span className="text-muted-text"><span className="font-mono">{shipmentLabel(box.shipment)}</span> · {formatDateOnly(box.shipment.shipped_on)}{box.shipment.received_at ? ' · arrived' : ''}</span>}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-text mt-3">Typed a tracking number wrong? Open the student and click Edit shipment.</p>
          </Card>
        )}
      </div>
    </HardwareShell>
  )
}
