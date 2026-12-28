import Link from 'next/link'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareViewer } from '@/lib/hardware-access'
import { loadClassShipments } from '@/lib/hardware-class-shipments-server'
import { formatPacific } from '@/lib/hardware'
import HardwareShell from '@/components/hardware/HardwareShell'
import Card from '@/components/hardware/Card'

export const dynamic = 'force-dynamic'

export default async function ClassShipmentsPage() {
  const viewer = await getHardwareViewer({ manage: true })
  const shipments = await loadClassShipments(createServiceSupabaseClient())

  return (
    <HardwareShell viewer={viewer} active="class-shipments" breadcrumbs={[{ label: 'Hardware', href: '/instructor/hardware' }, { label: 'Class shipments' }]}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-dark-text">Class shipments</h1>
          <p className="text-sm text-muted-text mt-1">Send a whole class their equipment, one student at a time.</p>
        </div>
        <Link href="/instructor/hardware/class-shipments/new" className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 transition-opacity">
          Start a class shipment
        </Link>
      </div>
      <Card title={`Shipments · ${shipments.length}`}>
        {shipments.length === 0 ? <p className="text-sm text-muted-text">No class shipments yet.</p> : (
          <ul className="flex flex-col divide-y divide-border">
            {shipments.map(s => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0 text-sm">
                <Link href={`/instructor/hardware/class-shipments/${s.id}`} className="font-semibold text-dark-text hover:text-teal-primary">{s.name}</Link>
                <span className="text-muted-text">{s.students} {s.students === 1 ? 'student' : 'students'} · started {formatPacific(s.created_at)}</span>
                <span className={`ml-auto text-xs font-semibold ${s.open ? 'text-amber-700' : 'text-green-700'}`}>
                  {s.open ? `${s.open} still to finish` : 'Done'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </HardwareShell>
  )
}
