'use client'

import { useRef, useState } from 'react'
import { CARRIER_LABELS } from '@/lib/hardware-shipping'
import { parseCsv } from '@/lib/hardware-purchase-csv'
import { matchTracking, readTrackingRows, trackingKey, type MatchBox, type TrackingFileResult, type TrackingFileRow } from '@/lib/hardware-tracking-file'
import { readXlsx } from '@/lib/read-xlsx'
import Card from './Card'
import { inputCls } from './DeviceForm'

type Loaded = Extract<TrackingFileResult, { ok: true }>
export type TrackingFill = { key: string; row: TrackingFileRow; firstNameOnly: boolean }

const MAX_BYTES = 5 * 1024 * 1024

/**
 * Fills in tracking numbers from a Pirate Ship export. The file (which has addresses in it) is
 * read in the browser and never uploaded; staff check the numbers, then mark the boxes shipped.
 */
export default function TrackingFileUpload({ boxes, recorded, typed, onLoad, onChoose }: {
  /** Our boxes still waiting for a number */
  boxes: (MatchBox & { label: string })[]
  /** Numbers already saved on a shipment */
  recorded: string[]
  /** Numbers on the page now that didn't come from a file, by box */
  typed: Map<string, string>
  /** A new file: replaces whatever the last one filled in */
  onLoad: (fills: TrackingFill[], shippedOn: string | null) => void
  /** Staff chose who a label is for (or nobody), instead of the box it was on before */
  onChoose: (row: TrackingFileRow, key: string, before: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [filled, setFilled] = useState(0)
  /** Labels nobody was matched to, by position in the file, and the box staff chose ('' = none) */
  const [chosen, setChosen] = useState<Record<number, string>>({})
  /** Boxes the file filled in by itself */
  const [taken, setTaken] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const saved = new Set(recorded.map(trackingKey))

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so the same file can be chosen again
    if (!file) return
    setFileName(file.name)
    setLoaded(null)
    setChosen({})
    setError(null)
    onLoad([], null)
    if (file.size > MAX_BYTES) { setError('That file is too large. Upload the spreadsheet exported from Pirate Ship.'); return }
    let sheets: string[][][]
    try {
      sheets = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : [parseCsv(await file.text())]
    } catch { setError('Could not read that file. Upload the .xlsx or .csv exported from Pirate Ship.'); return }
    const res = readTrackingRows(sheets)
    if (!res.ok) { setError(res.error); return }

    const known = new Set([...saved, ...[...typed.values()].map(trackingKey)])
    const open = boxes.filter(b => !typed.has(b.key))
    const rows = res.rows.map((row, i) => ({ row, i })).filter(({ row }) => !known.has(trackingKey(row.tracking)))
    const fills = matchTracking(rows.map(r => r.row), open).map(m => ({ key: m.key, row: rows[m.row].row, firstNameOnly: m.firstNameOnly, i: rows[m.row].i }))
    const matched = new Set(fills.map(f => f.i))
    setLoaded(res)
    setFilled(fills.length)
    setChosen(Object.fromEntries(rows.filter(r => !matched.has(r.i)).map(r => [r.i, ''])))
    setTaken(new Set(fills.map(f => f.key)))
    onLoad(fills, res.shippedOn)
  }

  function choose(i: number, key: string) {
    onChoose(loaded!.rows[i], key, chosen[i])
    setChosen(c => ({ ...c, [i]: key }))
  }

  const unmatched = loaded ? Object.keys(chosen).map(Number).filter(i => !saved.has(trackingKey(loaded.rows[i].tracking))) : []
  const already = loaded ? loaded.rows.filter(r => saved.has(trackingKey(r.tracking))).length : 0
  const labels = (n: number) => `${n} ${n === 1 ? 'label' : 'labels'}`

  return (
    <Card title="Upload from Pirate Ship (optional)">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-text">
          Fills in the tracking numbers below for you to check. Return labels are skipped. The file is read on your computer, so the addresses in it are never saved in the LMS.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept=".xlsx,.csv,text/csv" onChange={onFile} className="hidden" aria-label="Pirate Ship file" />
          <button type="button" onClick={() => input.current?.click()} className="text-sm font-semibold px-5 py-2 rounded-full border border-border text-dark-text hover:bg-border/20">Choose file</button>
          {fileName && <span className="text-sm text-muted-text break-all">{fileName}</span>}
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div role="status" className="flex flex-col gap-1 text-sm text-muted-text empty:hidden">
          {loaded && (
            <>
              <p className="font-semibold text-dark-text">Filled in {filled} of {labels(loaded.rows.length)}. Check each name below before marking them shipped.</p>
              {already > 0 && <p>{labels(already)} already saved in the LMS.</p>}
              {loaded.skipped > 0 && <p>{labels(loaded.skipped)} skipped (returns, refunds or cancelled).</p>}
              {loaded.mixedDates && <p>The labels have different ship dates. Check the date below.</p>}
            </>
          )}
        </div>
        {unmatched.length > 0 && (
          <fieldset>
            <legend className="text-sm font-semibold text-dark-text">Who are these for?</legend>
            <p className="text-xs text-muted-text mt-1 mb-3">We couldn&apos;t tell from the name. Choose the student, or leave it if the box isn&apos;t part of this shipment.</p>
            <ul className="flex flex-col gap-3">
              {unmatched.map(i => {
                const row = loaded!.rows[i]
                const others = new Set(Object.entries(chosen).filter(([j]) => Number(j) !== i).map(([, k]) => k))
                return (
                  <li key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <span className="text-sm">
                      <span className="block font-semibold text-dark-text">{row.recipient || 'No name'}</span>
                      <span className="text-muted-text break-all">{CARRIER_LABELS[row.carrier]} {row.tracking}</span>
                    </span>
                    <select className={inputCls} value={chosen[i]} onChange={e => choose(i, e.target.value)} aria-label={`Student for ${row.recipient || row.tracking}`}>
                      <option value="">Not in this shipment</option>
                      {boxes.filter(b => b.key === chosen[i] || (!taken.has(b.key) && !typed.has(b.key) && !others.has(b.key))).map(b => <option key={b.key} value={b.key}>{b.label}</option>)}
                    </select>
                  </li>
                )
              })}
            </ul>
          </fieldset>
        )}
      </div>
    </Card>
  )
}
