import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipment } from '@/lib/hardware-class-shipments-server'
import { LINE_STATE_LABELS, stockCheck, type LineState } from '@/lib/hardware-class-shipments'
import { KIND_LABELS } from '@/lib/hardware'
import { WIFI_LABELS } from '@/lib/hardware-shipping'
import HardwareShell from '@/components/hardware/HardwareShell'
import Card from '@/components/hardware/Card'
import ClassShipmentHeader from '@/components/hardware/ClassShipmentHeader'
import { AddStudentButton, CancelShipmentButton, RemoveStudentButton } from '@/components/hardware/ClassShipmentButtons'

export const dynamic = 'force-dynamic'

const STATE_CLS: Record<LineState, string> = {
  to_do: 'text-muted-text',
  missing: 'text-amber-700',
  ready: 'text-teal-primary',
  waiting_vendor: 'text-amber-700',
  shipped: 'text-green-700',
  nothing: 'text-muted-text',
}

export default async function ClassShipmentPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getHardwareViewer({ manage: true })
  const { id } = await params
  const view = await loadClassShipment(createServiceSupabaseClient(), id)
  if (!view) notFound()
  const { shipment, rows, devices, available } = view
  const base = `/instructor/hardware/class-shipments/${id}`
  const count = (s: LineState) => rows.filter(r => r.state === s).length
  const first = rows.find(r => r.state === 'to_do') ?? rows.find(r => r.state === 'missing')
  const left = count('to_do') + count('missing')
  const stock = stockCheck(rows, available)
  const short = stock.some(s => s.available < s.needed)
  const anyShipped = rows.some(r => r.boxes.some(b => b.shipmentId))
  const tag = (deviceId: string | null) => (deviceId ? devices.get(deviceId)?.asset_tag : null)

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Class shipments', href: '/instructor/hardware/class-shipments' }, { label: shipment.name }]}>
      <ClassShipmentHeader
        id={id} name={shipment.name} step="review"
        assignHref={first ? `${base}/students/${first.line.id}` : rows[0] ? `${base}/students/${rows[0].line.id}` : null}
        progress={[`${rows.length} ${rows.length === 1 ? 'student' : 'students'}`, left && `${left} to assign`, count('ready') && `${count('ready')} ready to ship`, count('waiting_vendor') && `${count('waiting_vendor')} waiting on a vendor`, count('shipped') && `${count('shipped')} shipped`].filter(Boolean).join(' · ')}
      />
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-3">
          {first && (
            <Link href={`${base}/students/${first.line.id}`} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90">
              {left === rows.length ? 'Start assigning' : `Continue assigning (${left} left)`}
            </Link>
          )}
          {count('ready') + count('waiting_vendor') > 0 && (
            <Link href={`${base}/tracking`} className={`text-sm font-semibold px-5 py-2 rounded-full ${first ? 'border border-border text-dark-text hover:bg-border/20' : 'bg-teal-primary text-white hover:opacity-90'}`}>Add tracking numbers</Link>
          )}
          <Link href={`${base}/packing-list`} className="text-sm font-semibold px-5 py-2 rounded-full border border-border text-dark-text hover:bg-border/20">Print packing list</Link>
          {anyShipped && <Link href={`/instructor/hardware/tracking-numbers?shipment=${id}`} className="text-sm font-semibold px-5 py-2 rounded-full border border-border text-dark-text hover:bg-border/20">Copy tracking numbers</Link>}
        </div>

        {stock.length > 0 && (
          <Card
            title="Inventory for this shipment"
            action={short ? <Link href="/instructor/hardware/purchases/new" className="text-xs font-semibold text-teal-primary hover:underline">+ Add a purchase</Link> : undefined}
          >
            <p className="text-sm text-dark-text mb-3">
              {short ? 'There isn’t enough equipment in stock for every student yet. Add the new inventory before assigning the rest.' : 'There’s enough equipment in stock for every student.'}
            </p>
            <table className="w-full max-w-lg text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-text">
                  <th scope="col" className="py-2 pr-4 font-semibold">Equipment</th>
                  <th scope="col" className="py-2 pr-4 font-semibold text-right">Needed</th>
                  <th scope="col" className="py-2 pr-4 font-semibold text-right">Available</th>
                  <th scope="col" className="py-2 font-semibold text-right">Short by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {stock.map(s => {
                  const missing = Math.max(0, s.needed - s.available)
                  return (
                    <tr key={s.kind} className="text-dark-text">
                      <th scope="row" className="py-2 pr-4 text-left font-medium">{KIND_LABELS[s.kind]}s</th>
                      <td className="py-2 pr-4 text-right">{s.needed}</td>
                      <td className="py-2 pr-4 text-right">{s.available}</td>
                      <td className={`py-2 text-right ${missing ? 'font-semibold text-amber-700' : 'text-muted-text'}`}>{missing || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="text-xs text-muted-text mt-3">Needed counts students who haven&apos;t been assigned one yet. Equipment shipped by a vendor isn&apos;t counted.</p>
          </Card>
        )}

        <Card title="Students" action={<AddStudentButton classShipmentId={id} />}>
          {shipment.course_id && <p className="text-xs text-muted-text mb-3">Students who finish Enrollment Readiness later are added here automatically if they need equipment.</p>}
          {rows.length === 0 ? <p className="text-sm text-muted-text">No students yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-text">
                    <th scope="col" className="py-2 pr-4 font-semibold">Student</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Laptop</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Wifi</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Status</th>
                    <th scope="col" className="py-2"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map(r => {
                    const name = r.student.name ?? r.student.email
                    const device = r.line.wifi_kind === 'hotspot' || r.line.wifi_kind === 'booster'
                    return (
                      <tr key={r.line.id} className="align-top">
                        <th scope="row" className="py-3 pr-4 text-left font-semibold text-dark-text">{name}</th>
                        <td className="py-3 pr-4 text-dark-text">
                          {r.line.send_laptop
                            ? <>{tag(r.line.laptop_device_id) ?? '—'}{r.line.laptop_device_id && !r.line.charger_included && <span className="block text-xs text-muted-text">no charger</span>}</>
                            : <span className="text-muted-text">Not sending</span>}
                        </td>
                        <td className="py-3 pr-4 text-dark-text">
                          {WIFI_LABELS[r.wifi]}{device && r.line.wifi_device_id ? ` ${tag(r.line.wifi_device_id) ?? ''}` : ''}
                          {device && r.line.wifi_source === 'vendor' && <span className="block text-xs text-muted-text">from {r.line.wifi_vendor}</span>}
                          {device && r.line.wifi_source === 'us' && r.line.wifi_separate_box && <span className="block text-xs text-muted-text">separate box</span>}
                        </td>
                        <td className="py-3 pr-4">
                          <span className={`font-semibold ${STATE_CLS[r.state]}`}>{LINE_STATE_LABELS[r.state]}</span>
                          {r.issues.map(i => <span key={i} className="block text-xs text-muted-text">{i}</span>)}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {r.state !== 'shipped' && <Link href={`${base}/students/${r.line.id}`} className="text-xs font-semibold text-teal-primary hover:underline">Edit<span className="sr-only"> {name}</span></Link>}
                          {!r.line.laptop_shipment_id && !r.line.wifi_shipment_id && <RemoveStudentButton lineId={r.line.id} name={name} />}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {!anyShipped && <div><CancelShipmentButton classShipmentId={id} /></div>}
      </div>
    </HardwareShell>
  )
}
