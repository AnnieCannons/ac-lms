// Reads a purchase spreadsheet (CSV) into the "Add a purchase" form. Pure rules, no database access.
import { DEVICE_CONDITIONS, serialKey, type BatchInput, type DeviceCondition, type DeviceKind } from './hardware'

/** The purchase details a file can fill in. */
const SHARED_FIELDS = ['makeModel', 'modelYear', 'condition', 'vendor', 'purchasedOn', 'unitCost', 'warrantyEndsOn'] as const
type SharedField = (typeof SHARED_FIELDS)[number]
type Shared = Record<SharedField, string>

/** One set of devices with the same details: what goes in the form as a single purchase. */
export type PurchaseCsvGroup = { label: string; count: number; values: Partial<BatchInput> }
export type PurchaseCsvResult =
  | { ok: true; kind: DeviceKind; groups: PurchaseCsvGroup[]; warnings: string[] }
  | { ok: false; error: string }

export const PURCHASE_CSV_TEMPLATE =
  'Serial number,Make and model,Year,Condition,Vendor,Purchase date,Cost,Warranty ends\r\n'

/** Accepted headers, compared without case or punctuation. Earlier names win when a file has several. */
const HEADERS: Record<SharedField | 'serial' | 'imei', string[]> = {
  serial: ['serial number', 'serial numbers', 'serial', 'serial no', 'serial num', 'sn', 's n'],
  imei: ['imei', 'imeis', 'imei number'],
  // "Model" is last: in many files it is Apple's model number (A2681) and the name is in "Description".
  makeModel: ['make and model', 'make model', 'model name', 'description', 'device', 'product', 'model'],
  modelYear: ['year', 'model year'],
  condition: ['condition'],
  vendor: ['vendor', 'seller', 'supplier'],
  purchasedOn: ['purchase date', 'purchased on', 'date purchased', 'order date'],
  unitCost: ['cost', 'cost per device', 'unit cost', 'price', 'unit price'],
  warrantyEndsOn: ['warranty ends', 'warranty end', 'warranty end date', 'warranty ends on'],
}

const headerKey = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()

/** Splits CSV text into rows of trimmed cells. Handles quoted cells and comma, tab or semicolon files. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/).find(l => l.trim()) ?? ''
  const delimiter = [',', '\t', ';'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best))
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => { row.push(cell.trim()); cell = '' }
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = [] }
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (src[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = '' }
    else if (ch === delimiter) endCell()
    else if (ch === '\n' || ch === '\r') endRow()
    else cell += ch
  }
  endRow()
  return rows
}

/** "MacBook Air M2, 2022" → name and year. Text without a year at the end is left alone. */
export function splitModelAndYear(text: string): { makeModel: string; modelYear: string } {
  const m = text.trim().match(/^(.*\S)[\s,]+\(?(20\d{2})\)?$/)
  return m ? { makeModel: m[1].replace(/[\s,(-]+$/, ''), modelYear: m[2] } : { makeModel: text.trim(), modelYear: '' }
}

/** 2026-12-01 or 12/1/2026 (or 12/1/26) → 2026-12-01. Null when it isn't a real date. */
export function parseCsvDate(text: string): string | null {
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/)
  if (!iso && !us) return null
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : [us![3].padStart(4, '20'), us![1], us![2]]
  const value = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

function parseCondition(text: string): DeviceCondition | null {
  const t = text.toLowerCase()
  if (t.startsWith('refurb')) return 'refurbished'
  return DEVICE_CONDITIONS.find(c => c === t) ?? null
}

/**
 * Turns a file into form values. Devices are grouped by their details, because one purchase
 * is one model at one price; a file with several gives several groups to add one at a time.
 */
export function readPurchaseCsv(text: string): PurchaseCsvResult {
  const rows = parseCsv(text)
  const isIdHeader = (cell: string) => [...HEADERS.serial, ...HEADERS.imei].includes(headerKey(cell))
  // Allow a title or two above the headers.
  const headerAt = rows.findIndex(r => r.some(isIdHeader))
  if (headerAt === -1) return { ok: false, error: 'Could not find a "Serial number" or "IMEI" column. Add a header row with one of those names.' }

  const headers = rows[headerAt].map(headerKey)
  const body = rows.slice(headerAt + 1)
  const column = (field: keyof typeof HEADERS) => {
    const name = HEADERS[field].find(h => headers.includes(h))
    return name === undefined ? -1 : headers.indexOf(name)
  }
  const cellOf = (r: string[], i: number) => (i === -1 ? '' : r[i] ?? '')

  const imeiCol = column('imei')
  const kind: DeviceKind = body.some(r => cellOf(r, imeiCol)) ? 'hotspot' : 'laptop'
  const idCol = kind === 'hotspot' ? imeiCol : column('serial')
  const idName = kind === 'hotspot' ? 'IMEI' : 'serial number'
  const cols = Object.fromEntries(SHARED_FIELDS.map(f => [f, column(f)])) as Record<SharedField, number>

  const unreadable = new Set<string>()
  const read = <T extends string>(raw: string, parse: (s: string) => T | null): string => {
    if (!raw) return ''
    const value = parse(raw)
    if (value === null) unreadable.add(raw)
    return value ?? ''
  }

  const devices: { id: string; shared: Shared }[] = []
  let missingId = 0
  for (const r of body) {
    const id = cellOf(r, idCol)
    if (!id) { missingId++; continue }
    // Spreadsheets turn long numbers into 3.55E+14, which loses digits for good.
    if (/^\d(\.\d+)?e\+\d+$/i.test(id)) {
      return { ok: false, error: `The spreadsheet shortened an ${idName} to "${id}". Format that column as plain text, enter the full numbers again and export a new CSV.` }
    }
    const model = splitModelAndYear(cellOf(r, cols.makeModel))
    const year = cellOf(r, cols.modelYear)
    devices.push({
      id,
      shared: {
        // Only take the year out of the name when there is no year of its own to disagree with.
        makeModel: !year || year === model.modelYear ? model.makeModel : cellOf(r, cols.makeModel),
        modelYear: year || model.modelYear,
        condition: read(cellOf(r, cols.condition), parseCondition),
        vendor: cellOf(r, cols.vendor),
        purchasedOn: read(cellOf(r, cols.purchasedOn), parseCsvDate),
        unitCost: read(cellOf(r, cols.unitCost), s => {
          const n = s.replace(/[$,\s]/g, '')
          return /^\d+(\.\d+)?$/.test(n) ? n : null
        }),
        warrantyEndsOn: read(cellOf(r, cols.warrantyEndsOn), parseCsvDate),
      },
    })
  }
  if (devices.length === 0) return { ok: false, error: `No ${idName}s found in this file.` }

  // Details the file says nothing about are left as they are in the form.
  const provided = SHARED_FIELDS.filter(f => devices.some(d => d.shared[f]))
  const grouped = new Map<string, typeof devices>()
  for (const d of devices) {
    const key = JSON.stringify(provided.map(f => serialKey(d.shared[f])))
    grouped.set(key, [...(grouped.get(key) ?? []), d])
  }
  const groups = [...grouped.values()].map(items => {
    const { shared } = items[0]
    const label = provided.filter(f => shared[f]).map(f =>
      f === 'unitCost' ? `$${shared[f]}` : f === 'warrantyEndsOn' ? `warranty to ${shared[f]}` : shared[f]).join(', ')
    return {
      label: label || 'No details',
      count: items.length,
      values: {
        kind,
        ...Object.fromEntries(provided.map(f => [f, shared[f]])),
        identifiers: items.map(d => d.id).join('\n'),
      } as Partial<BatchInput>,
    }
  })

  const warnings: string[] = []
  if (missingId) warnings.push(`${missingId} ${missingId === 1 ? 'row has' : 'rows have'} no ${idName} and ${missingId === 1 ? 'was' : 'were'} skipped.`)
  if (unreadable.size) warnings.push(`Could not read: ${[...unreadable].join(', ')}. Fill those in below.`)
  const used = new Set([idCol, ...Object.values(cols)])
  const ignored = rows[headerAt].filter((h, i) => h && !used.has(i) && !['', 'no', 'number'].includes(headers[i]))
  if (ignored.length) warnings.push(`Not used: ${ignored.join(', ')}.`)
  return { ok: true, kind, groups, warnings }
}
