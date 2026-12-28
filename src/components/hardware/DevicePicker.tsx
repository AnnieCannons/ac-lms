'use client'

import { useId, useState } from 'react'
import { KIND_LABELS, primaryIdentifier, type DeviceKind, type HardwareDevice } from '@/lib/hardware'
import { matchScan, searchDevices } from '@/lib/hardware-class-shipments'
import { inputCls, labelCls } from './DeviceForm'

const SHOWN = 8

/** Type or scan a tag or serial number, or pick from the in-stock list. */
export default function DevicePicker({ kind, devices, value, onChange }: {
  kind: DeviceKind
  /** What can be picked, including the current choice */
  devices: HardwareDevice[]
  value: string | null
  onChange: (id: string | null) => void
}) {
  const [q, setQ] = useState('')
  const [miss, setMiss] = useState(false)
  const id = useId()
  const label = KIND_LABELS[kind]
  const picked = devices.find(d => d.id === value)

  if (picked) {
    return (
      <div>
        <p className={labelCls}>{label}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-teal-primary px-3 py-2 text-sm">
          <span className="font-bold text-dark-text">{picked.asset_tag}</span>
          <span className="text-dark-text">{[picked.make_model, picked.model_year].filter(Boolean).join(' · ')}</span>
          <span className="font-mono text-xs text-muted-text break-all">{primaryIdentifier(picked)}</span>
          <button type="button" onClick={() => { onChange(null); setQ('') }} className="ml-auto text-xs font-semibold text-teal-primary hover:underline">Change</button>
        </div>
      </div>
    )
  }

  const matches = searchDevices(q, devices)
  const pick = (d: HardwareDevice) => { onChange(d.id); setQ(''); setMiss(false) }

  // Scanners type the code and press Enter; that must pick the device, not save the form
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (!q.trim()) return
    const hit = matchScan(q, devices) ?? (matches.length === 1 ? matches[0] : null)
    if (hit) pick(hit); else setMiss(true)
  }

  if (devices.length === 0) {
    return (
      <div>
        <p className={labelCls}>{label}</p>
        <p className="mt-1 text-sm text-muted-text">No {label.toLowerCase()}s are available. Add the new inventory, then return to this student.</p>
      </div>
    )
  }
  return (
    <div>
      <label className={labelCls}>
        {label}
        <input className={`${inputCls} mt-1`} value={q} onChange={e => { setQ(e.target.value); setMiss(false) }} onKeyDown={onKeyDown} placeholder={kind === 'booster' ? 'Type or scan the tag' : 'Type or scan the tag or serial number'} autoComplete="off" aria-controls={id} />
      </label>
      {(miss || (q.trim() && matches.length === 0)) && (
        <p role="alert" className="text-xs text-red-600 mt-1">No available {label.toLowerCase()} matches. It may not be in the inventory yet, or it may be assigned to another student.</p>
      )}
      <ul id={id} className="mt-1 rounded-lg border border-border divide-y divide-border overflow-hidden empty:hidden">
        {matches.slice(0, SHOWN).map(d => (
          <li key={d.id}>
            <button type="button" onClick={() => pick(d)} className="w-full text-left px-3 py-2 text-sm hover:bg-border/20 focus:bg-border/20 focus:outline-none">
              <span className="font-semibold text-dark-text">{d.asset_tag}</span>
              <span className="text-muted-text"> · {[d.make_model, d.model_year, primaryIdentifier(d)].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length > SHOWN && <p className="text-xs text-muted-text mt-1">{matches.length - SHOWN} more. Type to narrow it down.</p>}
    </div>
  )
}
