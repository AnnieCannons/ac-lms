'use client'

import { useRouter } from 'next/navigation'
import { inputCls, labelCls } from './DeviceForm'

/** Which class shipment's tracking numbers to show. */
export default function ClassShipmentPicker({ shipments, selected }: { shipments: { id: string; name: string }[]; selected: string }) {
  const router = useRouter()
  return (
    <label className={`${labelCls} max-w-sm`}>
      Class shipment
      <select className={`${inputCls} mt-1`} value={selected} onChange={e => router.push(`/instructor/hardware/tracking-numbers?shipment=${e.target.value}`)}>
        {shipments.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  )
}
