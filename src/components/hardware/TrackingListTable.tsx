'use client'

import { useState } from 'react'
import { TRACKING_LIST_COLUMNS, toCsv, toTsv } from '@/lib/hardware-class-shipments'

/** The tracking list as a table, with one click to copy it or download it for a spreadsheet. */
export default function TrackingListTable({ rows, fileName }: { rows: string[][]; fileName: string }) {
  const [message, setMessage] = useState<string | null>(null)
  const table = [[...TRACKING_LIST_COLUMNS], ...rows]

  async function copy() {
    try {
      await navigator.clipboard.writeText(toTsv(table))
      setMessage('Copied. Paste it into a spreadsheet.')
    } catch {
      setMessage('Your browser blocked copying. Select the table and copy it, or download it.')
    }
  }

  function download() {
    // The BOM makes Excel read accented names correctly
    const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(table)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${fileName.replace(/[\\/:*?"<>|]+/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (rows.length === 0) return <p className="text-sm text-muted-text">No students in this shipment yet.</p>
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={copy} className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90">Copy table</button>
        <button type="button" onClick={download} className="text-sm font-semibold px-5 py-2 rounded-full border border-border text-dark-text hover:bg-border/20">Download spreadsheet</button>
        <span role="status" className="text-sm text-muted-text">{message}</span>
      </div>
      <div className="overflow-x-auto bg-surface rounded-2xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-text border-b border-border">
              {TRACKING_LIST_COLUMNS.map(c => <th key={c} scope="col" className="px-4 py-3 font-semibold">{c}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(([name, ...cells], i) => (
              <tr key={i}>
                <th scope="row" className="px-4 py-2.5 text-left font-medium text-dark-text">{name}</th>
                {cells.map((c, j) => <td key={j} className="px-4 py-2.5 text-dark-text whitespace-nowrap">{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
