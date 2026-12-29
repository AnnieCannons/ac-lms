'use client'

import { useRef, useState } from 'react'
import { KIND_LABELS, type BatchInput } from '@/lib/hardware'
import { PURCHASE_CSV_TEMPLATE, readPurchaseCsv, type PurchaseCsvResult } from '@/lib/hardware-purchase-csv'

type Loaded = Extract<PurchaseCsvResult, { ok: true }>

const MAX_BYTES = 1024 * 1024

/**
 * Fills in the purchase form from a CSV. The file is read in the browser and nothing is saved:
 * staff check the form and use Review as usual. One purchase is one model, so a file with
 * several asks which to fill in.
 */
export default function PurchaseCsvUpload({ onFill }: { onFill: (values: Partial<BatchInput>) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so the same file can be chosen again after fixing it
    if (!file) return
    setFileName(file.name)
    setLoaded(null)
    setChosen(null)
    setError(null)
    if (/\.(xlsx?|numbers)$/i.test(file.name)) { setError('Save or download the spreadsheet as a CSV first, then upload that file.'); return }
    if (file.size > MAX_BYTES) { setError('That file is too large. Upload a CSV under 1 MB.'); return }
    let text: string
    try { text = await file.text() } catch { setError('Could not read that file. Try again.'); return }
    const res = readPurchaseCsv(text)
    if (!res.ok) { setError(res.error); return }
    setLoaded(res)
    if (res.groups.length === 1) choose(res, 0)
  }

  function choose(res: Loaded, i: number) {
    setChosen(i)
    onFill(res.groups[i].values)
  }

  const devices = (n: number) => `${n} ${KIND_LABELS[loaded!.kind].toLowerCase()}${n === 1 ? '' : 's'}`

  return (
    <section className="bg-surface rounded-2xl border border-border p-6 flex flex-col gap-3">
      <h2 className="text-lg font-bold text-dark-text">Upload a CSV (optional)</h2>
      <p className="text-sm text-muted-text -mt-1">
        Fills in the form below for you to check. The only column you need is <strong>Serial number</strong> (or <strong>IMEI</strong> for hotspots).
        It also reads Make and model, Year, Condition, Vendor, Purchase date, Cost and Warranty ends.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".csv,text/csv" onChange={onFile} className="hidden" aria-label="Purchase CSV file" />
        <button type="button" onClick={() => input.current?.click()} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90">
          Choose CSV file
        </button>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(PURCHASE_CSV_TEMPLATE)}`} download="purchase-template.csv" className="text-sm font-semibold text-teal-primary hover:underline">
          Download a template
        </a>
        {fileName && <span className="text-sm text-muted-text break-all">{fileName}</span>}
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {loaded && loaded.groups.length > 1 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-dark-text mb-2">
            This file has {loaded.groups.length} sets of devices with different details. Each one is its own purchase: choose one, add it, then come back and upload the file again for the next.
          </legend>
          {loaded.groups.map((g, i) => (
            <label key={i} className="flex items-center gap-2 text-sm text-dark-text">
              <input type="radio" name="csv-group" checked={chosen === i} onChange={() => choose(loaded, i)} />
              {g.label} ({devices(g.count)})
            </label>
          ))}
        </fieldset>
      )}

      <div role="status" className="text-sm text-dark-text flex flex-col gap-1 empty:hidden">
        {loaded && chosen !== null && <p>Filled in {devices(loaded.groups[chosen].count)}. Check the details below and add anything missing.</p>}
        {loaded?.warnings.map(w => <p key={w} className="text-muted-text">{w}</p>)}
      </div>
    </section>
  )
}
