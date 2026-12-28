'use client'

import { Fragment, useState } from 'react'
import { TRACKING_EMAIL_SUBJECT, TRACKING_LIST_COLUMNS, toCsv, toTsv } from '@/lib/hardware-class-shipments'

/** One student's email: the text to check, change if needed, and copy into Gmail. */
function EmailDraft({ name, email, text, onCopied, onClose }: { name: string; email: string; text: string; onCopied: () => void; onClose: () => void }) {
  const [body, setBody] = useState(text)
  const [message, setMessage] = useState<string | null>(null)

  async function copy(what: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setMessage(`${what} copied.`)
      if (value === body) onCopied()
    } catch {
      setMessage('Your browser blocked copying. Select the text and copy it.')
    }
  }

  const small = 'text-xs font-semibold text-teal-primary hover:underline'
  return (
    <div className="max-w-2xl flex flex-col gap-3 whitespace-normal">
      <dl className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-text">To</dt>
        <dd className="text-dark-text break-all">{email}</dd>
        <dd><button type="button" onClick={() => copy('Email address', email)} className={small}>Copy{' '}<span className="sr-only">email address</span></button></dd>
        <dt className="text-muted-text">Subject</dt>
        <dd className="text-dark-text">{TRACKING_EMAIL_SUBJECT}</dd>
        <dd><button type="button" onClick={() => copy('Subject', TRACKING_EMAIL_SUBJECT)} className={small}>Copy{' '}<span className="sr-only">subject</span></button></dd>
      </dl>
      <textarea
        aria-label={`Email to ${name}`}
        value={body}
        onChange={e => setBody(e.target.value)}
        rows={Math.min(16, body.split('\n').length + 1)}
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-dark-text text-sm focus:outline-none focus:border-teal-primary"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => copy('Email', body)} className="bg-teal-primary text-white text-sm font-semibold px-4 py-2 rounded-full hover:opacity-90">Copy email</button>
        <button type="button" onClick={onClose} className="text-sm font-semibold px-4 py-2 rounded-full border border-border text-dark-text hover:bg-border/20">Close</button>
        <span role="status" className="text-sm text-muted-text">{message}</span>
      </div>
    </div>
  )
}

/** The tracking list as a table, with one click to copy it or download it for a spreadsheet. */
export default function TrackingListTable({ rows, emails, fileName }: {
  rows: string[][]
  /** Each row's email text, or null when nothing has shipped */
  emails: (string | null)[]
  fileName: string
}) {
  const [message, setMessage] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  // Which ones were copied, until the page is reloaded, to keep your place in the list
  const [copied, setCopied] = useState<Set<number>>(new Set())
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
              <th scope="col" className="px-4 py-3 font-semibold">Email</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(([name, ...cells], i) => (
              <Fragment key={i}>
              <tr>
                <th scope="row" className="px-4 py-2.5 text-left font-medium text-dark-text">{name}</th>
                {cells.map((c, j) => <td key={j} className="px-4 py-2.5 text-dark-text whitespace-nowrap">{c}</td>)}
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {emails[i] ? (
                    <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="text-xs font-semibold text-teal-primary hover:underline">
                      Write email{' '}<span className="sr-only">to {name}</span>
                    </button>
                  ) : <span className="text-xs text-muted-text">Not shipped yet</span>}
                  {copied.has(i) && <span className="ml-2 text-xs font-semibold text-green-700">Copied</span>}
                </td>
              </tr>
              {open === i && emails[i] && (
                <tr>
                  <td colSpan={TRACKING_LIST_COLUMNS.length + 1} className="px-4 py-4 bg-background">
                    <EmailDraft name={name} email={cells[0]} text={emails[i]} onCopied={() => setCopied(prev => new Set(prev).add(i))} onClose={() => setOpen(null)} />
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
