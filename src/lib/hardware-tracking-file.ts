// Reads a Pirate Ship export into the Add tracking page. Pure rules, no database access: the file
// stays in the browser, and nothing but the name, email, carrier, number and date is picked out of it.
import { parseCsvDate } from './hardware-purchase-csv'
import { normalizeTracking, type Carrier } from './hardware-shipping'

export type TrackingFileRow = { recipient: string; email: string; carrier: Carrier; tracking: string }
export type TrackingFileResult =
  | { ok: true; rows: TrackingFileRow[]; shippedOn: string | null; mixedDates: boolean; skipped: number }
  | { ok: false; error: string }

const HEADERS = {
  recipient: ['recipient', 'recipient name', 'name', 'full name', 'student'],
  email: ['email', 'recipient email'],
  tracking: ['tracking number', 'tracking', 'tracking no'],
  carrier: ['carrier'],
  status: ['status'],
  shipDate: ['ship date', 'shipped on', 'date shipped'],
}

const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** Tracking numbers compared without spaces or case. */
export const trackingKey = (n: string) => normalizeTracking(n).toUpperCase()

function carrierFrom(text: string, tracking: string): Carrier {
  const t = words(text)
  if (t.includes('usps')) return 'usps'
  if (t.includes('ups')) return 'ups'
  if (t.includes('fedex')) return 'fedex'
  if (!t && /^1Z/i.test(tracking)) return 'ups'
  if (!t && /^9\d{19,21}$/.test(tracking)) return 'usps'
  return 'other'
}

/** A date as text, or as the day number Excel stores (46384 = 2026-12-28). */
function readDate(text: string): string | null {
  if (/^\d{5}(\.\d+)?$/.test(text)) return new Date((Math.floor(Number(text)) - 25569) * 86400000).toISOString().slice(0, 10)
  return parseCsvDate(text)
}

/** The outgoing boxes in a file. Return labels and refunded or cancelled ones are left out. */
export function readTrackingRows(sheets: string[][][]): TrackingFileResult {
  const isTracking = (cell: string) => HEADERS.tracking.includes(words(cell))
  const isRecipient = (cell: string) => HEADERS.recipient.includes(words(cell))
  const sheet = sheets.find(rows => rows.some(r => r.some(isTracking) && r.some(isRecipient)))
  if (!sheet) return { ok: false, error: 'Could not find the "Recipient" and "Tracking Number" columns. Use the spreadsheet exported from Pirate Ship.' }
  const headerAt = sheet.findIndex(r => r.some(isTracking) && r.some(isRecipient))
  const headers = Array.from(sheet[headerAt], h => words(h ?? ''))
  const column = (names: string[]) => headers.indexOf(names.find(n => headers.includes(n)) ?? '\0')
  const cols = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, column(names)])) as Record<keyof typeof HEADERS, number>

  const rows: TrackingFileRow[] = []
  const dates = new Set<string>()
  const seen = new Set<string>()
  let skipped = 0
  for (const r of sheet.slice(headerAt + 1)) {
    const cell = (k: keyof typeof HEADERS) => (cols[k] === -1 ? '' : (r[cols[k]] ?? '').trim())
    const tracking = normalizeTracking(cell('tracking'))
    if (!tracking) continue
    if (/^(return|refund|void|cancel)/i.test(cell('status'))) { skipped++; continue }
    if (/^\d(\.\d+)?e\+?\d+$/i.test(tracking)) {
      return { ok: false, error: 'The spreadsheet shortened the tracking numbers (like 9.33E+21), so digits are missing. Export it from Pirate Ship again and upload that file without editing it.' }
    }
    if (seen.has(trackingKey(tracking))) continue
    seen.add(trackingKey(tracking))
    rows.push({ recipient: cell('recipient'), email: cell('email').toLowerCase(), carrier: carrierFrom(cell('carrier'), tracking), tracking })
    const date = readDate(cell('shipDate'))
    if (date) dates.add(date)
  }
  if (rows.length === 0) return { ok: false, error: 'No outgoing boxes with tracking numbers found in this file.' }
  return { ok: true, rows, shippedOn: dates.size === 1 ? [...dates][0] : null, mixedDates: dates.size > 1, skipped }
}

export type MatchBox = { key: string; studentId: string; name: string; email: string }
export type TrackingMatch = { row: number; key: string; firstNameOnly: boolean }

/** How sure we are that a label is for a student: 4 email, 3 full name, 2 first name and surname in their email, 1 first name only, 0 no. */
function matchScore(row: TrackingFileRow, box: MatchBox): number {
  if (row.email && row.email === box.email.toLowerCase()) return 4
  const label = words(row.recipient).replace(/^c o /, '').split(' ')
  const student = words(box.name).split(' ')
  if (!label[0]) return 0
  if (label.join(' ') === student.join(' ')) return 3
  if (label[0] !== student[0]) return 0
  const surname = label.length > 1 ? label[label.length - 1] : ''
  if (surname.length > 2 && words(box.email.split('@')[0]).replace(/ /g, '').includes(surname)) return 2
  // Many students only have a first name in the LMS. A different surname is not a match.
  return student.length === 1 || !surname ? 1 : 0
}

/**
 * Pairs labels with students, surest first. Anything that could be two people (or two boxes for
 * one person) is left for staff to choose, since the student is told as soon as it's saved.
 */
export function matchTracking(rows: TrackingFileRow[], boxes: MatchBox[]): TrackingMatch[] {
  const out: TrackingMatch[] = []
  const doneRows = new Set<number>()
  const doneStudents = new Set<string>()
  const students = [...new Map(boxes.map(b => [b.studentId, b])).values()]
  for (const score of [4, 3, 2, 1]) {
    const pairs = rows.flatMap((row, i) => (doneRows.has(i) ? [] : students
      .filter(s => !doneStudents.has(s.studentId) && matchScore(row, s) === score).map(s => ({ i, s }))))
    for (const { i, s } of pairs) {
      doneRows.add(i)
      doneStudents.add(s.studentId)
      const alone = pairs.filter(p => p.i === i || p.s === s).length === 1
      const theirs = boxes.filter(b => b.studentId === s.studentId)
      if (alone && theirs.length === 1) out.push({ row: i, key: theirs[0].key, firstNameOnly: score === 1 })
    }
  }
  return out
}
