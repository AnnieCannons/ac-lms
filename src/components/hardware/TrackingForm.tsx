'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { shipClassBox } from '@/lib/hardware-class-shipment-actions'
import { CARRIERS, CARRIER_LABELS, usesArrivalDate, type Carrier } from '@/lib/hardware-shipping'
import { repeatedTracking, type BoxKey } from '@/lib/hardware-class-shipments'
import Card from './Card'
import TrackingFileUpload, { type TrackingFill } from './TrackingFileUpload'
import { inputCls, labelCls } from './DeviceForm'

export type TrackingBox = {
  lineId: string
  boxKey: BoxKey
  studentId: string
  name: string
  email: string
  contents: string
  /** A vendor's device that isn't in the tracker yet */
  needsDevice: 'hotspot' | 'booster' | null
}

/** Amazon boxes take an arrival date, or noDate ticked when there isn't one yet. One or the other is
 *  needed per box, so choosing Amazon for every box can't mark them all shipped by itself. */
/** `from` is the name on the label when a Pirate Ship file filled in the number. */
type Entry = { tracking: string; arrivingBy: string; noDate: boolean; carrier: Carrier | null; imei: string; phone: string; model: string; from: string; firstNameOnly: boolean }
const blank: Entry = { tracking: '', arrivingBy: '', noDate: false, carrier: null, imei: '', phone: '', model: '', from: '', firstNameOnly: false }
const keyOf = (b: TrackingBox) => `${b.lineId}:${b.boxKey}`

/** Type every tracking number on one screen, then mark all the filled-in boxes shipped. */
export default function TrackingForm({ ours, vendor, today, recorded }: {
  ours: TrackingBox[]
  vendor: TrackingBox[]
  today: string
  /** Tracking numbers already saved on a shipment */
  recorded: string[]
}) {
  const router = useRouter()
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const [carrier, setCarrier] = useState<Carrier>('usps')
  const [shippedOn, setShippedOn] = useState(today)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const entry = (b: TrackingBox) => entries[keyOf(b)] ?? blank
  const set = (b: TrackingBox, change: Partial<Entry>) => setEntries(prev => ({ ...prev, [keyOf(b)]: { ...(prev[keyOf(b)] ?? blank), ...change } }))
  const all = [...ours, ...vendor]
  const carrierOf = (b: TrackingBox) => entry(b).carrier ?? carrier
  const filled = all.filter(b => usesArrivalDate(carrierOf(b)) ? entry(b).arrivingBy || entry(b).noDate : entry(b).tracking.trim())

  const cleared = { tracking: '', carrier: null, from: '', firstNameOnly: false }
  const fromRow = (row: TrackingFill['row'], firstNameOnly: boolean) => ({ tracking: row.tracking, carrier: row.carrier, from: row.recipient || 'no name', firstNameOnly })

  function onFile(fills: TrackingFill[], date: string | null) {
    setEntries(prev => {
      const next = Object.fromEntries(Object.entries(prev).map(([k, it]) => [k, it.from ? { ...it, ...cleared } : it]))
      for (const f of fills) next[f.key] = { ...(next[f.key] ?? blank), ...fromRow(f.row, f.firstNameOnly) }
      return next
    })
    if (date) setShippedOn(date)
    setDone(null)
  }

  function onChoose(row: TrackingFill['row'], key: string, before: string) {
    setEntries(prev => {
      const next = { ...prev }
      // Leave the old box alone if its number was changed by hand since
      if (before && next[before]?.from) next[before] = { ...next[before], ...cleared }
      if (key) next[key] = { ...(next[key] ?? blank), ...fromRow(row, false) }
      return next
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setDone(null)
    setErrors({})
    const twice = repeatedTracking(filled.filter(b => !usesArrivalDate(carrierOf(b))).map(b => entry(b).tracking))
    if (twice.length) { setError(`The same tracking number is on more than one box: ${twice.join(', ')}`); return }
    const failed: Record<string, string> = {}
    let sent = 0
    // One box at a time, so one problem doesn't stop the rest
    for (const [i, b] of filled.entries()) {
      setProgress(`Saving ${i + 1} of ${filled.length}…`)
      const it = entry(b)
      try {
        const res = await shipClassBox(b.lineId, b.boxKey, {
          carrier: carrierOf(b),
          trackingNumber: it.tracking,
          shippedOn,
          arrivingBy: it.arrivingBy,
          vendorDevice: b.needsDevice ? { imei: it.imei, phoneNumber: it.phone, makeModel: it.model } : undefined,
        })
        if (res.ok) sent += 1
        else failed[keyOf(b)] = res.error
      } catch {
        failed[keyOf(b)] = 'Couldn’t reach the server. Try this one again.'
      }
    }
    setProgress(null)
    setErrors(failed)
    if (sent) setDone(`${sent} ${sent === 1 ? 'box' : 'boxes'} marked shipped.`)
    if (Object.keys(failed).length) setError(`${Object.keys(failed).length} couldn’t be saved. See below.`)
    router.refresh()
  }

  const row = (b: TrackingBox) => {
    const it = entry(b)
    const problem = errors[keyOf(b)]
    return (
      <li key={keyOf(b)} className="py-4 first:pt-0 last:pb-0">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1.4fr)] gap-3 items-end">
          <div className="text-sm self-center">
            <span className="block font-semibold text-dark-text">{b.name}</span>
            <span className="text-muted-text">{b.contents}</span>
            {it.from && <span className="block text-xs text-muted-text">Label says {it.from}</span>}
            {it.firstNameOnly && <span className="block text-xs font-semibold text-amber-700">Matched by first name only. Check it&apos;s them.</span>}
          </div>
          <label className="text-xs font-semibold text-muted-text">
            Carrier
            <select className={`${inputCls} mt-1`} value={carrierOf(b)} onChange={e => set(b, { carrier: e.target.value as Carrier })}>
              {CARRIERS.map(c => <option key={c} value={c}>{CARRIER_LABELS[c]}</option>)}
            </select>
          </label>
          {usesArrivalDate(carrierOf(b)) ? (
            <label className="text-xs font-semibold text-muted-text">
              Arriving by<span className="sr-only"> for {b.name}</span>
              <input type="date" className={`${inputCls} mt-1`} value={it.arrivingBy} min={shippedOn} onChange={e => set(b, { arrivingBy: e.target.value })} />
            </label>
          ) : (
            <label className="text-xs font-semibold text-muted-text">
              Tracking number<span className="sr-only"> for {b.name}</span>
              <input className={`${inputCls} mt-1 font-mono`} value={it.tracking} onChange={e => set(b, { tracking: e.target.value, from: '', firstNameOnly: false })} autoComplete="off" />
            </label>
          )}
        </div>
        {usesArrivalDate(carrierOf(b)) && !it.arrivingBy && (
          <label className="flex items-center gap-2 text-sm text-dark-text mt-3">
            <input type="checkbox" checked={it.noDate} onChange={e => set(b, { noDate: e.target.checked })} />
            Shipped, no arrival date yet<span className="sr-only"> for {b.name}</span>
          </label>
        )}
        {b.needsDevice && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
            {b.needsDevice === 'hotspot' && (
              <>
                <label className="text-xs font-semibold text-muted-text">IMEI<input className={`${inputCls} mt-1 font-mono`} value={it.imei} onChange={e => set(b, { imei: e.target.value })} autoComplete="off" /></label>
                <label className="text-xs font-semibold text-muted-text">Or phone number<input className={`${inputCls} mt-1`} value={it.phone} onChange={e => set(b, { phone: e.target.value })} autoComplete="off" /></label>
              </>
            )}
            <label className="text-xs font-semibold text-muted-text">Model (optional)<input className={`${inputCls} mt-1`} value={it.model} onChange={e => set(b, { model: e.target.value })} /></label>
          </div>
        )}
        {problem && <p role="alert" className="text-sm text-red-600 mt-2">{problem}</p>}
      </li>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      {done && <p role="status" className="text-sm font-semibold text-green-700">{done}</p>}
      {all.length === 0 && <p className="text-sm text-muted-text">No boxes are waiting for tracking.</p>}
      {ours.length > 0 && (
        <TrackingFileUpload
          boxes={ours.map(b => ({ key: keyOf(b), studentId: b.studentId, name: b.name, email: b.email, label: `${b.name} (${b.contents})` }))}
          recorded={recorded}
          typed={new Map(ours.filter(b => entry(b).tracking.trim() && !entry(b).from).map(b => [keyOf(b), entry(b).tracking]))}
          onLoad={onFile}
          onChoose={onChoose}
        />
      )}
      {all.length > 0 && (
        <Card title="For every box">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md">
            <label className={labelCls}>Carrier
              <select className={`${inputCls} mt-1`} value={carrier} onChange={e => setCarrier(e.target.value as Carrier)}>
                {CARRIERS.map(c => <option key={c} value={c}>{CARRIER_LABELS[c]}</option>)}
              </select>
            </label>
            <label className={labelCls}>Shipped on
              <input type="date" className={`${inputCls} mt-1`} value={shippedOn} onChange={e => setShippedOn(e.target.value)} required />
            </label>
          </div>
        </Card>
      )}
      {ours.length > 0 && <Card title={`Our boxes · ${ours.length}`}><ul className="flex flex-col divide-y divide-border">{ours.map(row)}</ul></Card>}
      {vendor.length > 0 && (
        <Card title={`Waiting on vendor · ${vendor.length}`}>
          <p className="text-xs text-muted-text mb-4">Leave these blank until the vendor sends the details. Coming from Amazon? Choose Amazon and pick the arrival date.</p>
          <ul className="flex flex-col divide-y divide-border">{vendor.map(row)}</ul>
        </Card>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {all.length > 0 && (
        <div>
          <button type="submit" disabled={!!progress || filled.length === 0} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-60">
            {progress ?? (filled.length === 0 ? 'Mark shipped' : `Mark ${filled.length} ${filled.length === 1 ? 'box' : 'boxes'} shipped`)}
          </button>
          <p className="text-xs text-muted-text mt-2">Each student gets a bell, a Slack DM and an email with their tracking number (or arrival date, for Amazon). Boxes left blank aren&apos;t touched.</p>
        </div>
      )}
    </form>
  )
}
