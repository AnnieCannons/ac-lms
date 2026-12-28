import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipment } from '@/lib/hardware-class-shipments-server'
import { KIND_LABELS, primaryIdentifier } from '@/lib/hardware'
import PrintButton from '@/components/hardware/PrintButton'

export const dynamic = 'force-dynamic'

/** What goes in each box we're packing (vendor boxes and shipped ones are left out). */
export default async function PackingListPage({ params }: { params: Promise<{ id: string }> }) {
  await getHardwareViewer({ manage: true })
  const { id } = await params
  const view = await loadClassShipment(createServiceSupabaseClient(), id)
  if (!view) notFound()
  const boxes = view.rows.flatMap(r => r.boxes
    .filter(b => !b.vendor && !b.shipmentId && b.issues.length === 0)
    .map(b => ({ row: r, box: b })))
  const left = view.rows.filter(r => r.state === 'to_do' || r.state === 'missing').length

  return (
    <main id="main-content" className="min-h-screen bg-background p-6 print:bg-white print:p-0">
      <div className="max-w-3xl mx-auto">
        <div className="print:hidden flex items-center gap-4 mb-6">
          <Link href={`/instructor/hardware/class-shipments/${id}`} className="text-sm text-teal-primary hover:underline">← Back</Link>
          <div className="ml-auto"><PrintButton /></div>
        </div>
        <h1 className="text-xl font-bold text-dark-text print:text-black">Packing list: {view.shipment.name}</h1>
        <p className="text-sm text-muted-text print:text-black mt-1 mb-4">
          {boxes.length} {boxes.length === 1 ? 'box' : 'boxes'} to pack.
          {left > 0 && ` ${left} ${left === 1 ? 'student isn’t' : 'students aren’t'} ready and ${left === 1 ? 'isn’t' : 'aren’t'} fully listed.`}
        </p>
        <ul className="divide-y divide-border border-y border-border">
          {boxes.map(({ row, box }) => (
            <li key={`${row.line.id}-${box.key}`} className="py-3 text-sm text-dark-text print:text-black break-inside-avoid">
              <p className="font-bold">{row.student.name ?? row.student.email}{row.boxes.length > 1 && box.key === 'wifi' ? ' (separate box)' : ''}</p>
              <ul className="mt-1">
                {box.deviceIds.map(d => view.devices.get(d)).filter(d => !!d).map(d => (
                  <li key={d.id}>☐ {KIND_LABELS[d.kind]} <strong>{d.asset_tag}</strong> {d.make_model} <span className="font-mono text-xs">{primaryIdentifier(d)}</span></li>
                ))}
                {box.kinds.includes('laptop') && <li>{row.line.charger_included ? '☐ Charger' : 'No charger'}</li>}
              </ul>
              {row.line.notes && <p className="mt-1">Note: {row.line.notes}</p>}
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
