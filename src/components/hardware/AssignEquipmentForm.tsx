'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { saveClassShipmentLine } from '@/lib/hardware-class-shipment-actions'
import { KIND_LABELS, type DeviceKind, type HardwareDevice } from '@/lib/hardware'
import { WIFI_LABELS, type WifiChoice } from '@/lib/hardware-shipping'
import { DEFAULT_HOTSPOT_VENDOR, wifiKindToSend, type ClassShipmentLine, type WifiSource } from '@/lib/hardware-class-shipments'
import DevicePicker from './DevicePicker'
import Card from './Card'
import { inputCls, labelCls } from './DeviceForm'

/** One student's screen in the walkthrough: laptop, wifi and a note. */
export default function AssignEquipmentForm({ line, studentId, wifi, heldKinds, devices, nextHref, overviewHref }: {
  line: ClassShipmentLine
  studentId: string
  /** From the student's record; changed there, not here */
  wifi: WifiChoice
  heldKinds: DeviceKind[]
  /** Free in-stock devices, plus the ones already picked here */
  devices: HardwareDevice[]
  nextHref: string | null
  overviewHref: string
}) {
  const router = useRouter()
  const laptopShipped = !!line.laptop_shipment_id
  const wifiShipped = !!line.wifi_shipment_id
  const [sendLaptop, setSendLaptop] = useState(line.send_laptop)
  const [laptop, setLaptop] = useState(line.laptop_device_id)
  const [charger, setCharger] = useState(line.charger_included)
  const sending = wifiShipped ? 'none' : wifiKindToSend(wifi, heldKinds)
  const [source, setSource] = useState<WifiSource>(line.wifi_source)
  const [vendor, setVendor] = useState(line.wifi_vendor ?? (wifi === 'hotspot' ? DEFAULT_HOTSPOT_VENDOR : ''))
  const [wifiDevice, setWifiDevice] = useState(line.wifi_source === 'us' && line.wifi_kind === sending ? line.wifi_device_id : null)
  const [separate, setSeparate] = useState(line.wifi_separate_box)
  const [notes, setNotes] = useState(line.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ofKind = (kind: DeviceKind) => devices.filter(d => d.kind === kind)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await saveClassShipmentLine(line.id, {
      sendLaptop, laptopDeviceId: laptop, chargerIncluded: charger,
      wifiSource: source, wifiVendor: vendor, wifiDeviceId: wifiDevice, wifiSeparateBox: separate, notes,
    })
    if (!res.ok) { setBusy(false); setError(res.error); router.refresh(); return }
    router.push(nextHref ?? overviewHref)
    router.refresh()
  }

  const radio = 'flex items-center gap-2 text-sm text-dark-text'
  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <Card title="Laptop">
        {laptopShipped ? <p className="text-sm text-muted-text">Already shipped.</p> : (
          <div className="flex flex-col gap-3">
            <label className={radio}>
              <input type="checkbox" checked={sendLaptop} onChange={e => setSendLaptop(e.target.checked)} />
              Send a laptop
            </label>
            {sendLaptop && (
              <>
                <DevicePicker kind="laptop" devices={ofKind('laptop')} value={laptop} onChange={setLaptop} />
                <label className={radio}>
                  <input type="checkbox" checked={charger} onChange={e => setCharger(e.target.checked)} />
                  Charger included
                </label>
              </>
            )}
          </div>
        )}
      </Card>

      <Card title="Wifi">
        {wifiShipped ? <p className="text-sm text-muted-text">{WIFI_LABELS[wifi]} already shipped.</p> : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <span className="font-semibold text-dark-text">{wifi === 'none' ? 'No wifi equipment needed' : WIFI_LABELS[wifi]}</span>
              <Link href={`/instructor/hardware/students/${studentId}`} className="text-xs font-semibold text-teal-primary hover:underline">Change on their equipment page</Link>
            </div>
            {wifi === 'comcast_now' && (
              <p className="text-sm text-muted-text">
                Nothing to ship. Record the plan on <Link href={`/instructor/hardware/students/${studentId}`} className="font-semibold text-teal-primary hover:underline">their equipment page</Link>.
              </p>
            )}
            {(wifi === 'hotspot' || wifi === 'booster') && sending === 'none' && (
              <p className="text-sm text-muted-text">They already have a {KIND_LABELS[wifi].toLowerCase()}, so there&apos;s nothing to ship.</p>
            )}
            {sending !== 'none' && (
              <>
                <fieldset>
                  <legend className={labelCls}>Who&apos;s shipping it?</legend>
                  <div className="flex flex-wrap gap-4 mt-2">
                    <label className={radio}><input type="radio" name="wifi-source" checked={source === 'us'} onChange={() => setSource('us')} />We are</label>
                    <label className={radio}><input type="radio" name="wifi-source" checked={source === 'vendor'} onChange={() => setSource('vendor')} />The vendor</label>
                  </div>
                </fieldset>
                {source === 'vendor' ? (
                  <label className={labelCls}>
                    Vendor
                    <input className={`${inputCls} mt-1`} value={vendor} onChange={e => setVendor(e.target.value)} maxLength={120} required />
                    <span className="block text-xs font-normal text-muted-text mt-1">
                      {sending === 'hotspot' ? 'You’ll add its IMEI and tracking number in step 3, once the vendor sends them.' : 'You’ll add its tracking number in step 3. It gets a tag then.'}
                    </span>
                  </label>
                ) : (
                  <>
                    <DevicePicker key={sending} kind={sending} devices={ofKind(sending)} value={wifiDevice} onChange={setWifiDevice} />
                    {sendLaptop && !laptopShipped && (
                      <label className={radio}>
                        <input type="checkbox" checked={separate} onChange={e => setSeparate(e.target.checked)} />
                        In a separate box from the laptop
                      </label>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </Card>

      <label className={labelCls}>
        Note (optional)
        <input className={`${inputCls} mt-1`} value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} />
        <span className="block text-xs font-normal text-muted-text mt-1">Shown on the packing list and saved with the box. Don&apos;t put addresses here; they stay in Airtable.</span>
      </label>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-60">
          {busy ? 'Saving…' : nextHref ? 'Save and next' : 'Save and review'}
        </button>
        <Link href={nextHref ?? overviewHref} className="text-sm font-semibold px-5 py-2 rounded-full border border-border text-dark-text hover:bg-border/20">Skip for now</Link>
      </div>
    </form>
  )
}
